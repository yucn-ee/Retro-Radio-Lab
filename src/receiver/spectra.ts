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
 * produced it. The analytic `filterResponse` is computed from the very coefficients that render ran
 * with. `referenceEnvelope` comes from the known synthesis parameters, not from the render output,
 * so it is `illustrative` (shown for comparison, it never feeds the detector).
 */
import { assertFinite, StageError } from "../audio/offline";
import { bpfSosFor } from "../audio/receiver";
import { defaultStations } from "../audio/synthesis";
import {
  ANALYSIS_WINDOW_START,
  FS,
  NYQUIST_HZ,
} from "../config/frequencyPlan";
import { sosResponse } from "../dsp/sos";
import { fftHann } from "../dsp/fft";
import type {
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
    tag: "measured",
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

function tagged<T>(data: T, tag: "measured" | "illustrative", unit: string, axis: SeriesAxis | null): TaggedSeries<T> {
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
 * Reference envelope `A_c (1 + m x(t))` of the tuned station over the waveform window, from the known
 * synthesis parameters (never read by the detector). Off-band there is no carrier, so the envelope of
 * an absent station is exactly 0.
 */
function referenceEnvelopeOf(stationId: "A" | "B" | null): Float32Array {
  const out = new Float32Array(WAVEFORM_LENGTH_SAMPLES);
  if (stationId === null) return out;
  const st = defaultStations().find((s) => s.id === stationId);
  if (!st || st.modulator.kind !== "tone") {
    throw new StageError("referenceEnvelope", undefined, `no tone modulator for station ${stationId}`);
  }
  const w = (2 * Math.PI * st.modulator.hz) / FS;
  for (let i = 0; i < out.length; i++) {
    out[i] = st.carrierAmplitude * (1 + st.modIndex * Math.sin(w * (WAVEFORM_START_SAMPLE + i)));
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
  let offsetHz: TaggedSeries<number>;
  if (mapping.onBand && mapping.stationId !== null) {
    const nominal = STATION_WINDOWS[mapping.stationId === "A" ? 0 : 1].carrierHz;
    const peak = findSpectrumPeak(rfInput, nominal, CARRIER_SEARCH_HALF_WIDTH_HZ);
    if (peak === null || !Number.isFinite(peak.freqHz)) {
      throw new StageError("tuningOffset", undefined, `no carrier peak found near ${nominal} Hz`);
    }
    offsetHz = tagged(peak.freqHz - state.bpfCenterHz, "measured", "scaled Hz", null);
  } else {
    const nearest = state.tuningKhz > 1085 ? STATION_WINDOWS[1] : STATION_WINDOWS[0];
    offsetHz = tagged(nearest.carrierHz - mapping.centreHz, "illustrative", "scaled Hz", null);
  }
  if (!Number.isFinite(offsetHz.data)) throw new StageError("tuningOffset", undefined, "non-finite offset");
  const offsetKhz = tagged(scaledHzToDialKhz(offsetHz.data), offsetHz.tag, "dial kHz", null);

  const amWaveform = windowOf("amWaveform", out.taps.bpf);
  const detectorOut = windowOf("detectorOutput", out.taps.rectifier);
  const postChain = windowOf("postChainOutput", out.taps.hpf);
  const reference = referenceEnvelopeOf(mapping.onBand ? mapping.stationId : null);
  assertFinite("referenceEnvelope", reference);
  assertFinite("audioOutput", out.normalized);

  return {
    renderGeneration: generation,
    stale: false,
    signalStrengthDb: null,
    snrDb: null,
    tuningOffsetHz: offsetHz,
    tuningOffsetDialKhz: offsetKhz,
    rfInputSpectrum: tagged(rfInput, "measured", "dBFS", SIMULATED_RF_AXIS),
    rfFilteredSpectrum: tagged(rfFiltered, "measured", "dBFS", SIMULATED_RF_AXIS),
    filterResponse: computeFilterResponse(state),
    amWaveform: tagged(
      { samples: amWaveform, startSample: WAVEFORM_START_SAMPLE, sampleRate: 48000 },
      "measured",
      "amplitude",
      TIME_AXIS,
    ),
    referenceEnvelope: tagged(reference, "illustrative", "amplitude", TIME_AXIS),
    detectorOutput: tagged(detectorOut, "measured", "amplitude", TIME_AXIS),
    postChainOutput: tagged(postChain, "measured", "amplitude", TIME_AXIS),
    detectorMetrics: null,
    receptionMetrics: tagged(emptyReceptionMetrics(), "measured", "dB", null),
    audioOutput: tagged(audio, "measured", "amplitude", TIME_AXIS),
  };
}
