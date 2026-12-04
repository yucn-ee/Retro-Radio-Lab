/**
 * Measured spectra, analytic filter response and the render-result assembly (task 8.1;
 * Req 3.4-3.10, 4.14, 7.1-7.7).
 *
 * Everything here is pure TypeScript (no DOM, no Web Audio, no import from `src/game-preview/*`).
 * The only Web Audio object, the playback `AudioBuffer`, is passed in by `publishRenderResult`.
 *
 * Frequency axes are the SCALED simulation plan (48 kHz), never real RF. Every axis built here is
 * labelled "Simulated RF (scaled Hz)" so it cannot be read as a real-world RF measurement; the
 * Game_Dial value is a separate quantity ("Dial kHz", 400 scaled Hz per dial kHz, see
 * `DIAL_HZ_PER_KHZ` and `dialKhzToScaledHz`).
 *
 * Tags: a series is `measured` only when it is computed from the render of the snapshot that
 * produced it. The `filterResponse` is tagged `analytic`: it is the designed filter response, computed
 * from the very coefficients that render ran with but not read from a render output. `referenceEnvelope` comes from the known synthesis parameters, not from the render output,
 * so it is `illustrative` (shown for comparison, it never feeds the detector).
 */
import { assertFinite, StageError } from "../audio/offline";
import { bpfSosFor } from "../audio/receiver";
import { defaultStations } from "../audio/synthesis";
import {
  ANALYSIS_WINDOW_START,
  CARRIER_AMPLITUDE,
  FS,
  NYQUIST_HZ,
  TONE_A_HZ,
  TONE_B_HZ,
} from "../config/frequencyPlan";
import { measureDir } from "../verify/metrics";
import { applySosFloat64, measureSnrFromThreeRenders } from "./snr";
import { sosResponse } from "../dsp/sos";
import { fftHann } from "../dsp/fft";
import { SERVICE_SIGNAL } from "./serviceSignal";
import { computeSpeechFidelityMetrics } from "./taskEvaluators";
import { audioLpfResponse } from "./audioLpf";
import type {
  AudioFilterView,
  DataTag,
  DetectorAlignment,
  DetectorMetrics,
  FilterResponse,
  ReceptionMetrics,
  RenderResult,
  SeriesAxis,
  Spectrum,
  TaggedSeries,
} from "./dataInterface";
import type { RenderChainOutput } from "./renderPipeline";
import type { ReceiverStateData } from "./state";
import { STATION_WINDOWS, mapDialToScaled } from "./tuningMapper";
import { carrierLossDbFromRender, tuningErrorDialKhz } from "./carrierLoss";

/** FFT length: 48000 / 16384 = 2.93 Hz per bin (requirement: at most 5.86 Hz). */
export const SPECTRUM_FFT_SIZE = 16384;
/** First sample of the analysed window: after the 100 ms settling region. */
export const SPECTRUM_START_SAMPLE = ANALYSIS_WINDOW_START;
/** Lowest dBFS value a spectrum bin can hold (requirement: floor at most -100 dBFS). */
export const SPECTRUM_FLOOR_DBFS = -160;
/** Analytic filter-response grid: 0..24000 Hz in 5 Hz steps (4801 points). */
export const FILTER_RESPONSE_STEP_HZ = 5;
/** Time-domain window of amWaveform, referenceEnvelope, detectorOutput and postChainOutput. */
export const WAVEFORM_START_SAMPLE = ANALYSIS_WINDOW_START;
export const WAVEFORM_LENGTH_SAMPLES = 4800;
/** Half-width of the carrier peak search around the tuned window's nominal carrier. */
export const CARRIER_SEARCH_HALF_WIDTH_HZ = 200;
/** Scaled Hz per Game_Dial kHz (Tuning_Mapper, both windows). */
export const DIAL_HZ_PER_KHZ = 400;

/** Axis labels. The scaled plan is distinct from the Game_Dial reading. */
export const SIMULATED_RF_AXIS: Readonly<SeriesAxis> = Object.freeze({
  label: "Simulated RF (scaled Hz)",
  unit: "scaled Hz",
});
export const DIAL_KHZ_AXIS: Readonly<SeriesAxis> = Object.freeze({ label: "Dial kHz", unit: "dial kHz" });
export const TIME_AXIS: Readonly<SeriesAxis> = Object.freeze({ label: "Time", unit: "s" });
/** Post-detector audio frequency axis (task 14.3): audio Hz, not scaled RF. */
export const AUDIO_FREQ_AXIS: Readonly<SeriesAxis> = Object.freeze({ label: "Audio frequency (Hz)", unit: "Hz" });

/** Scaled Hz offset of a dial-kHz offset (`400 * dialKhz`). Inverse of `scaledHzToDialKhz`. */
export function dialKhzToScaledHz(dialKhz: number): number {
  return DIAL_HZ_PER_KHZ * dialKhz;
}
export function scaledHzToDialKhz(scaledHz: number): number {
  return scaledHz / DIAL_HZ_PER_KHZ;
}

function assertFiniteF64(stage: string, v: Float64Array): void {
  for (let i = 0; i < v.length; i++) {
    if (!Number.isFinite(v[i])) throw new StageError(stage, undefined, `non-finite value ${v[i]} at index ${i}`);
  }
}

/**
 * Hann FFT of `SPECTRUM_FFT_SIZE` samples of `x` from `SPECTRUM_START_SAMPLE`.
 * Exact-zero bins (-Infinity dBFS) are held at `SPECTRUM_FLOOR_DBFS`, and so is anything below it,
 * so every returned value is finite. NaN or +Infinity throws `StageError(stage)`.
 */
export function computeSpectrum(x: Float32Array, stage: string): Spectrum {
  const end = SPECTRUM_START_SAMPLE + SPECTRUM_FFT_SIZE;
  if (x.length < end) {
    throw new RangeError(`${stage}: need at least ${end} samples for the spectrum, got ${x.length}`);
  }
  const win = x.subarray(SPECTRUM_START_SAMPLE, end);
  assertFinite(stage, win);
  const { freqHz, dbfs } = fftHann(win, SPECTRUM_FFT_SIZE);
  for (let k = 0; k < dbfs.length; k++) {
    const v = dbfs[k];
    if (Number.isNaN(v) || v === Infinity) {
      throw new StageError(stage, undefined, `non-finite spectrum value ${v} at bin ${k}`);
    }
    if (v < SPECTRUM_FLOOR_DBFS) dbfs[k] = SPECTRUM_FLOOR_DBFS;
  }
  return { freqHz, dbfs };
}

/**
 * Analytic magnitude response of the RF_Filter of `state` (the Milestone 1 fields derived from the
 * controls), from the designed sections via `sosResponse`, on a 5 Hz grid over 0..24000 Hz.
 * Synchronous and render-free: callers may read it on every state change.
 */
export function computeFilterResponse(state: Readonly<ReceiverStateData>): TaggedSeries<FilterResponse> {
  const n = Math.round(NYQUIST_HZ / FILTER_RESPONSE_STEP_HZ) + 1;
  const freqHz = new Float64Array(n);
  for (let i = 0; i < n; i++) freqHz[i] = i * FILTER_RESPONSE_STEP_HZ;
  const { magDb } = sosResponse(bpfSosFor(state), FS, freqHz);
  assertFiniteF64("filterResponse", magDb);
  return {
    data: { freqHz, magDb },
    tag: "analytic",
    unit: "dB",
    axis: SIMULATED_RF_AXIS,
  };
}

export interface SpectrumPeak {
  freqHz: number;
  dbfs: number;
}

/**
 * Peak of a Hann-windowed line spectrum inside `[centreHz - halfWidthHz, centreHz + halfWidthHz]`.
 * The strongest bin is refined with the Hann three-bin estimator
 * `delta = 2 (Y+1 - Y-1) / (Y-1 + 2 Y0 + Y+1)` (linear magnitudes) and the amplitude is divided by the
 * Hann kernel gain `sinc(delta) / (1 - delta^2)`, so a line between two bins is neither misplaced by up
 * to half a bin nor under-read by the up to 1.4 dB scalloping loss. Returns `null` if the range holds no
 * interior bin.
 */
export function findSpectrumPeak(spectrum: Spectrum, centreHz: number, halfWidthHz: number): SpectrumPeak | null {
  const { freqHz, dbfs } = spectrum;
  if (freqHz.length < 3) return null;
  let best = -1;
  for (let k = 1; k < freqHz.length - 1; k++) {
    if (Math.abs(freqHz[k] - centreHz) > halfWidthHz) continue;
    if (best < 0 || dbfs[k] > dbfs[best]) best = k;
  }
  if (best < 0) return null;
  const y = (k: number): number => 10 ** (dbfs[k] / 20);
  const ym = y(best - 1);
  const y0 = y(best);
  const yp = y(best + 1);
  const den = ym + 2 * y0 + yp;
  const delta = den > 0 ? (2 * (yp - ym)) / den : 0;
  const binHz = freqHz[best + 1] - freqHz[best];
  const kernel = delta === 0 ? 1 : Math.sin(Math.PI * delta) / (Math.PI * delta) / (1 - delta * delta);
  return { freqHz: freqHz[best] + delta * binHz, dbfs: 20 * Math.log10(y0 / kernel) };
}

function tagged<T>(data: T, tag: DataTag, unit: string, axis: SeriesAxis | null): TaggedSeries<T> {
  return { data, tag, unit, axis };
}

/** The receptionMetrics object at P0: always present, every member `null` until its task computes it. */
export function emptyReceptionMetrics(): ReceptionMetrics {
  return {
    levelLossDb1000: null,
    fidelity1700Db: null,
    fidelityDeltaDb: null,
    dirDb: null,
    qualityDb: null,
    whistleLevelDb: null,
    hissReductionDb: null,
    voiceLossDb1000: null,
    voiceLossDb1700: null,
  };
}

/**
 * SNR of the tuned station (Req 8.7, 9.3): `10*log10(P_target / P_noise)` of the RF_Filter output over
 * the MC-1 window. The target-only branch and the noise-only branch are the tuned station alone and the
 * Noise_Source, each put through the SOS of the render's own RF_Filter (`applySosFloat64`); the combined
 * branch is the real Web Audio band-pass tap, so the superposition check compares two independent
 * implementations. Returns `null` when the render carries no separated branches (off-band, or a result
 * assembled without them): the SNR is never derived from the gain formula alone.
 * The reported value is the separated one; the other stations' leakage is interference (DIR), not noise.
 */
function measureSnrOf(out: RenderChainOutput): TaggedSeries<number> | null {
  if (!out.rfTarget || !out.rfNoise) return null;
  const sos = bpfSosFor(out.plan.receiverState);
  const m = measureSnrFromThreeRenders(
    applySosFloat64(sos, out.rfTarget),
    applySosFloat64(sos, out.rfNoise),
    out.taps.bpf,
  );
  if (!Number.isFinite(m.snrDb)) throw new StageError("snr", undefined, `non-finite SNR ${m.snrDb}`);
  return tagged(m.snrDb, "measured", "dB", null);
}

/**
 * Task 12.3 members of `receptionMetrics`, measured on the demodulated output (`taps.hpf`, the
 * Milestone 1 Detector_Chain output) of this render, over the MC-1 window with the `am-receiver-prototype`
 * `measureDir` analysis (coherent 3-bin power at 1000 Hz and 1400 Hz):
 * - `dirDb`: demodulated interference ratio `10*log10(P_desired / P_interferer)`; desired is the tone of
 *   the tuned station (A 1000 Hz, B 1400 Hz), the interferer the other station's tone.
 * - `whistleLevelDb`: demodulated 1400 Hz level relative to the 1000 Hz voice level,
 *   `10*log10(P_1400 / P_1000)` (Req 5.7); equals `-dirDb` tuned to A and `+dirDb` tuned to B.
 * - `qualityDb`: informational reception quality (Req 4.13), the smaller of the measured SNR and DIR,
 *   i.e. the worse of the two impairments, in dB. Not a Task_Evaluator input.
 * The detector output holds the noise too, so a very high DIR is bounded by the noise in the 3 bins
 * (noise is measured as part of the render). A non-finite value is reported as `null`, never as 0.
 * Other members stay `null` (tasks 14.3 and 15.1).
 */
function measureReceptionMetrics(
  out: RenderChainOutput,
  stationId: "A" | "B",
  snrDb: number | null,
): ReceptionMetrics {
  // Demodulated output of the detector that ran: the Milestone 1 hpf tap, or the rc-mode Detector_Chain output.
  const demodulated = out.rc ? out.rc.post : out.taps.hpf;
  const metrics = emptyReceptionMetrics();
  const desired = stationId === "A" ? TONE_A_HZ : TONE_B_HZ;
  const interferer = stationId === "A" ? TONE_B_HZ : TONE_A_HZ;
  let dir: number | null = null;
  try {
    const v = measureDir(demodulated, desired, interferer);
    if (Number.isFinite(v)) dir = v;
  } catch (e) {
    if (e instanceof StageError) throw e;
    dir = null; // silent window or similar: no honest measurement
  }
  if (dir === null) return metrics;
  metrics.dirDb = dir;
  metrics.whistleLevelDb = stationId === "A" ? -dir : dir;
  if (snrDb !== null && Number.isFinite(snrDb)) metrics.qualityDb = Math.min(snrDb, dir);
  return metrics;
}

/**
 * Reference envelope `A_c g (1 + m x(t))` of the tuned station (g = its antenna gain, 1 when
 * omitted) over the waveform window, from the known
 * synthesis parameters (never read by the detector). Off-band there is no carrier, so the envelope of
 * an absent station is exactly 0.
 */
function referenceEnvelopeOf(stationId: "A" | "B" | null, antennaGainLinear = 1): Float32Array {
  const out = new Float32Array(WAVEFORM_LENGTH_SAMPLES);
  if (stationId === null) return out;
  const st = defaultStations().find((s) => s.id === stationId);
  if (!st || st.modulator.kind !== "tone") {
    throw new StageError("referenceEnvelope", undefined, `no tone modulator for station ${stationId}`);
  }
  const w = (2 * Math.PI * st.modulator.hz) / FS;
  for (let i = 0; i < out.length; i++) {
    out[i] =
      st.carrierAmplitude * antennaGainLinear * (1 + st.modIndex * Math.sin(w * (WAVEFORM_START_SAMPLE + i)));
  }
  return out;
}

/** Service_Mode reference envelope `A_c (1 + m sin(2 pi fm t))` of the Service_Test_Signal over the waveform window. */
function serviceReferenceEnvelope(): Float32Array {
  const out = new Float32Array(WAVEFORM_LENGTH_SAMPLES);
  const w = (2 * Math.PI * SERVICE_SIGNAL.toneHz) / FS;
  for (let i = 0; i < out.length; i++) {
    out[i] = SERVICE_SIGNAL.carrierAmplitude * (1 + SERVICE_SIGNAL.modIndex * Math.sin(w * (WAVEFORM_START_SAMPLE + i)));
  }
  return out;
}

function windowOf(stage: string, x: Float32Array): Float32Array {
  const end = WAVEFORM_START_SAMPLE + WAVEFORM_LENGTH_SAMPLES;
  if (x.length < end) throw new RangeError(`${stage}: need at least ${end} samples, got ${x.length}`);
  const w = x.slice(WAVEFORM_START_SAMPLE, end);
  assertFinite(stage, w);
  return w;
}

/**
 * Task 14.3: pre- and post-Audio_LPF views of an rc-mode render (`null` in ideal mode). Waveforms are the
 * 4800-sample window from 4800; spectra are Hann FFTs of the same window as every other spectrum; the
 * response is the analytic Audio_LPF magnitude on the 5 Hz grid. Task E numbers go into `metrics`.
 */
function audioFilterViewOf(out: RenderChainOutput, metrics: ReceptionMetrics): AudioFilterView | null {
  const a = out.rc?.audio;
  if (!a) return null;
  metrics.hissReductionDb = Number.isFinite(a.hissReductionDb) ? a.hissReductionDb : null;
  metrics.voiceLossDb1000 = Number.isFinite(a.voiceLossDb1000) ? a.voiceLossDb1000 : null;
  metrics.voiceLossDb1700 = Number.isFinite(a.voiceLossDb1700) ? a.voiceLossDb1700 : null;
  const n = Math.round(NYQUIST_HZ / FILTER_RESPONSE_STEP_HZ) + 1;
  const grid = new Float64Array(n);
  for (let i = 0; i < n; i++) grid[i] = i * FILTER_RESPONSE_STEP_HZ;
  const resp = audioLpfResponse(a.cutoffHz, grid);
  for (let i = 0; i < resp.magDb.length; i++) {
    if (!Number.isFinite(resp.magDb[i])) throw new StageError("audioLpfResponse", undefined, `non-finite value at index ${i}`);
  }
  return {
    cutoffHz: a.cutoffHz,
    hissInjected: a.hissInjected,
    preWaveform: tagged(windowOf("audioPreWaveform", a.pre), "measured", "amplitude", TIME_AXIS),
    postWaveform: tagged(windowOf("audioPostWaveform", a.post), "measured", "amplitude", TIME_AXIS),
    preSpectrum: tagged(computeSpectrum(a.pre, "audioPreSpectrum"), "measured", "dBFS", AUDIO_FREQ_AXIS),
    postSpectrum: tagged(computeSpectrum(a.post, "audioPostSpectrum"), "measured", "dBFS", AUDIO_FREQ_AXIS),
    // Task 13.4: the response comes from the filter design, not from a render tap.
    response: tagged({ freqHz: resp.freqHz, magDb: resp.magDb }, "analytic", "dB", AUDIO_FREQ_AXIS),
  };
}

/**
 * Builds the canonical `RenderResult` of one executed render. `audio` is the playback buffer of
 * `out.normalized`. Throws `StageError(stage)` on NaN or Infinity in any exported array.
 *
 * `tuningOffsetHz` (Req 4.14): on-band it is the measured carrier peak of `rfInputSpectrum` minus
 * `state.bpfCenterHz`, tagged `measured`. Off-band the render holds noise only and there is no carrier
 * peak to measure; the field must still be present, so it holds the plan offset between the nearest
 * station's nominal carrier and the held filter centre, tagged `illustrative` (not a measurement).
 */
export function assembleRenderResult(
  state: Readonly<ReceiverStateData>,
  generation: number,
  out: RenderChainOutput,
  audio: AudioBuffer,
): RenderResult {
  const rfInput = computeSpectrum(out.rf, "rfInputSpectrum");
  const rfFiltered = computeSpectrum(out.taps.bpf, "rfFilteredSpectrum");

  const mapping = mapDialToScaled(state.tuningKhz);
  const isService = out.plan.kind === "service";
  let offsetHz: TaggedSeries<number>;
  let signalStrength: TaggedSeries<number> | null = null;
  let snr: TaggedSeries<number> | null = null;
  let carrierLoss: TaggedSeries<number> | null = null;
  let metrics: ReceptionMetrics = emptyReceptionMetrics();
  if (isService) {
    // Service_Mode (task 13.4): only the Service_Test_Signal. The filter that ran sits at the Station A
    // centre of `plan.receiverState`, not at the player's dial. No antenna, no noise: no signal
    // strength, no SNR and no reception metrics (no interferer), all `null`.
    const peak = findSpectrumPeak(rfInput, SERVICE_SIGNAL.carrierHz, CARRIER_SEARCH_HALF_WIDTH_HZ);
    if (peak === null || !Number.isFinite(peak.freqHz)) {
      throw new StageError("tuningOffset", undefined, `no carrier peak found near ${SERVICE_SIGNAL.carrierHz} Hz`);
    }
    offsetHz = tagged(peak.freqHz - out.plan.receiverState.bpfCenterHz, "measured", "scaled Hz", null);
  } else if (mapping.onBand && mapping.stationId !== null) {
    const nominal = STATION_WINDOWS[mapping.stationId === "A" ? 0 : 1].carrierHz;
    const peak = findSpectrumPeak(rfInput, nominal, CARRIER_SEARCH_HALF_WIDTH_HZ);
    if (peak === null || !Number.isFinite(peak.freqHz)) {
      throw new StageError("tuningOffset", undefined, `no carrier peak found near ${nominal} Hz`);
    }
    offsetHz = tagged(peak.freqHz - state.bpfCenterHz, "measured", "scaled Hz", null);
    // signalStrengthDb: carrier peak of the tuned station in this render's rfInputSpectrum relative to
    // the unscaled carrier amplitude (maximum antenna gain 1). Clamped at 0 dB: the true value is <= 0
    // and the three-bin peak estimator is good to about 0.1 dB, so a reading just above 0 is estimator error.
    const strengthDb = Math.min(0, peak.dbfs - 20 * Math.log10(CARRIER_AMPLITUDE));
    if (!Number.isFinite(strengthDb)) throw new StageError("signalStrength", undefined, "non-finite signal strength");
    signalStrength = tagged(strengthDb, "measured", "dB", null);
    snr = measureSnrOf(out);
    // Task 13.1: carrier level through the RF_Filter of this render against perfect tuning of the same setting.
    const loss = carrierLossDbFromRender(out.rf, out.taps.bpf, nominal, state.rfBandwidthSetting);
    if (loss !== null) carrierLoss = tagged(loss, "measured", "dB", null);
    metrics = measureReceptionMetrics(out, mapping.stationId, snr === null ? null : snr.data);
    // Task 15.1: Speech_Fidelity metrics against the perfect-tuning reference render of the same setting.
    const fid = computeSpeechFidelityMetrics(
      state.rfBandwidthSetting,
      state.bpfCenterHz,
      STATION_WINDOWS[mapping.stationId === "A" ? 0 : 1].carrierHz,
    );
    metrics.levelLossDb1000 = fid.levelLossDb1000;
    metrics.fidelity1700Db = fid.fidelity1700Db;
    metrics.fidelityDeltaDb = fid.fidelityDeltaDb;
  } else {
    const nearest = state.tuningKhz > 1085 ? STATION_WINDOWS[1] : STATION_WINDOWS[0];
    offsetHz = tagged(nearest.carrierHz - mapping.centreHz, "illustrative", "scaled Hz", null);
  }
  if (!Number.isFinite(offsetHz.data)) throw new StageError("tuningOffset", undefined, "non-finite offset");
  // Task 13.1: derived from the mapping (not a render), so `illustrative`; null in Service_Mode (dial ignored).
  const dialError = isService ? null : tuningErrorDialKhz(state.tuningKhz);
  const offsetKhz = tagged(scaledHzToDialKhz(offsetHz.data), offsetHz.tag, "dial kHz", null);

  const amWaveform = windowOf("amWaveform", out.taps.bpf);
  // Detector traces of the detector that ran: M1 rectifier/hpf taps (ideal) or rcDetect/detectorChain (rc).
  const detectorOut = windowOf("detectorOutput", out.rc ? out.rc.raw : out.taps.rectifier);
  const postChain = windowOf("postChainOutput", out.rc ? out.rc.post : out.taps.hpf);
  const reference = isService
    ? serviceReferenceEnvelope()
    : referenceEnvelopeOf(
        mapping.onBand ? mapping.stationId : null,
        out.plan.kind === "stations" ? out.plan.antennaGains[out.plan.stationId] : 1,
      );
  const refFit = out.rc ? out.rc.reference : null;
  const detectorReference: TaggedSeries<Float32Array> | null = refFit
    ? tagged(refFit.curve, "analytic", "amplitude", TIME_AXIS)
    : null;
  const detectorAlignment: TaggedSeries<DetectorAlignment> | null = refFit
    ? tagged(
        { lagSamples: refFit.lagSamples, gain: refFit.gain, meanPost: refFit.meanPost, meanReference: refFit.meanReference },
        "measured",
        "mixed (samples, ratio, amplitude)",
        null,
      )
    : null;
  if (detectorReference) assertFinite("detectorReference", detectorReference.data);
  const detectorMetrics: TaggedSeries<DetectorMetrics> | null =
    out.rc && out.rc.metrics ? tagged(out.rc.metrics, "measured", "ratio", null) : null;
  // The filter that actually ran (Service_Mode: Station A centre; otherwise the state's own).
  const filterState: Readonly<ReceiverStateData> = isService ? { ...state, ...out.plan.receiverState } : state;
  const audioFilter = audioFilterViewOf(out, metrics);
  assertFinite("referenceEnvelope", reference);
  assertFinite("audioOutput", out.normalized);

  return {
    renderGeneration: generation,
    stale: false,
    signalStrengthDb: signalStrength,
    snrDb: snr,
    carrierLossDb: carrierLoss,
    tuningErrorDialKhz: dialError === null ? null : tagged(dialError, "illustrative", "dial kHz", null),
    tuningOffsetHz: offsetHz,
    tuningOffsetDialKhz: offsetKhz,
    rfInputSpectrum: tagged(rfInput, "measured", "dBFS", SIMULATED_RF_AXIS),
    rfFilteredSpectrum: tagged(rfFiltered, "measured", "dBFS", SIMULATED_RF_AXIS),
    filterResponse: computeFilterResponse(filterState),
    // Task 13.4: the centre of the filter that ran (Service_Mode: Station A), never the live dial's centre.
    rfFilterCentreHz: tagged(filterState.bpfCenterHz, "analytic", "scaled Hz", null),
    amWaveform: tagged(
      { samples: amWaveform, startSample: WAVEFORM_START_SAMPLE, sampleRate: 48000 },
      "measured",
      "amplitude",
      TIME_AXIS,
    ),
    referenceEnvelope: tagged(reference, "illustrative", "amplitude", TIME_AXIS),
    detectorOutput: tagged(detectorOut, "measured", "amplitude", TIME_AXIS),
    detectorOutputSource: out.rc ? "rc-raw" : "rectifier",
    postChainOutput: tagged(postChain, "measured", "amplitude", TIME_AXIS),
    detectorReference,
    detectorAlignment,
    detectorMetrics,
    receptionMetrics: tagged(metrics, "measured", "dB", null),
    audioFilter,
    audioOutput: tagged(audio, "measured", "amplitude", TIME_AXIS),
  };
}
