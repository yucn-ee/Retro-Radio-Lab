/**
 * DSP_Data_Interface (Req 3). Types, `STATION_SEARCH_VIEW`, `publishRenderResult` (assembly in
 * `spectra.ts`) and the render subscriptions. No DOM access at module load (`AudioBuffer` is a type here).
 * Every `measured` value must come from a render of the Receiver_State snapshot;
 * `illustrative` values are schematic and never written by a render.
 *
 * Missing-value rule (Req 3.10): a field that is not implemented yet or not computed is `null`.
 * Every key is always present; `undefined`, an absent key, `NaN` and a sentinel 0 are never used.
 */
import { createRenderScheduler, type Scheduler } from "./renderScheduler";
import { runRenderChain, toAudioBuffer } from "./renderPipeline";
import { assembleRenderResult } from "./spectra";
import type { RenderOptions } from "../audio/offline";
import type { ReceiverStateData } from "./state";
import type { AntennaPolicy } from "./antennaPolicy";
import { createTaskMonitor, type TaskMonitor, type TaskMonitorUpdate } from "./taskMonitor";

/**
 * Provenance of a displayed datum.
 * - `measured`: computed from the render of the current Receiver_State snapshot.
 * - `analytic` (task 13.3, used only by `detectorReference`): computed from the known source and the
 *   filter/detector math, not read from a render output. Never a measurement.
 * - `illustrative`: schematic.
 */
export type DataTag = "measured" | "analytic" | "illustrative";

/** Independent axis of a series, for example `{ label: "Simulated RF (scaled Hz)", unit: "scaled Hz" }`. */
export interface SeriesAxis {
  label: string;
  unit: string;
}

/**
 * The one wrapper for every exported datum. `unit` is the unit of the values in `data`;
 * `axis` is the independent axis for array-valued data and `null` for a scalar.
 */
export interface TaggedSeries<T> {
  data: T;
  tag: DataTag;
  unit: string;
  axis: SeriesAxis | null;
}

export interface Spectrum {
  freqHz: Float64Array;
  dbfs: Float64Array;
}

export interface FilterResponse {
  freqHz: Float64Array;
  magDb: Float64Array;
}

/**
 * Inputs of the Task_Evaluators. The object is always present; every member is `number | null`
 * (`null` until the task that first computes it).
 */
export interface ReceptionMetrics {
  /** Task B: demodulated 1000 Hz level loss against perfect tuning, dB (>= 0). */
  levelLossDb1000: number | null;
  /** Speech_Fidelity: demodulated 1700 Hz level relative to the 1000 Hz level, dB. */
  fidelity1700Db: number | null;
  /** Task B: `fidelity1700Db` minus the same value at perfect tuning, dB. */
  fidelityDeltaDb: number | null;
  /**
   * Task C: demodulated interference ratio, dB, `10*log10(P_desired / P_interferer)` of the 3-bin tone
   * powers (1000 Hz and 1400 Hz) of the demodulated output; desired is the tuned station's tone.
   * Filled by task 12.3 on-band, `null` off-band.
   */
  dirDb: number | null;
  /**
   * Informational reception quality, dB: the smaller of the measured `snrDb` and `dirDb` (the worse
   * impairment). Filled by task 12.3 on-band, `null` off-band or when either input is missing.
   */
  qualityDb: number | null;
  /**
   * Informational: demodulated 1400 Hz whistle relative to the 1000 Hz voice, dB,
   * `10*log10(P_1400 / P_1000)`. Filled by task 12.3 on-band, `null` off-band.
   */
  whistleLevelDb: number | null;
  /** Task E. */
  hissReductionDb: number | null;
  voiceLossDb1000: number | null;
  voiceLossDb1700: number | null;
}

/** Raw and judged detector numbers (Req 10). */
export interface DetectorMetrics {
  /** Display only (Raw_Metrics): carrier ripple of the raw RC trace. */
  rippleRaw: number;
  /** Display only: tracking error of the raw RC trace. */
  trackingErrorRaw: number;
  /** Judged: Detector_Efficiency eta on the current input (service tone in Service_Mode). */
  efficiency: number;
  /** Judged: delay-aligned tracking error after the Detector_Chain. */
  trackingErrorPost: number;
  /** Judged: Broadcast_Check_Clip tracking error, same tau; includes Audio_LPF once Task E is active. */
  broadcastTrackingErrorPost: number;
  broadcastEfficiency: number;
  /** false during Task D, true during Task E. */
  broadcastIncludesAudioLpf: boolean;
}

/** Which detector produced `RenderResult.detectorOutput` (task 13.3, Req 13.15). */
export type DetectorOutputSource = "rc-raw" | "rectifier";

/** Alignment of the Task D tracking error (`measured`: fitted to this render's post-chain output). */
export interface DetectorAlignment {
  /** Samples; post-chain output is read at `i + lagSamples` against the reference at `i`. */
  lagSamples: number;
  /** Least-squares gain applied to the reference (ratio). */
  gain: number;
  /** Mean of the aligned post-chain output over the fit window (amplitude). */
  meanPost: number;
  /** Mean of the reference after the chain over the fit window (amplitude). */
  meanReference: number;
}

/** Canonical result published for one commit-triggered render (design.md DSP_Data_Interface). */
export interface RenderResult {
  renderGeneration: number;
  /** true only on the previous-result-kept-after-failure path. */
  stale: boolean;
  /**
   * Task 12.3. dB relative to maximum antenna gain, <= 0: the carrier peak of the tuned station in this
   * render's `rfInputSpectrum` against the unscaled carrier amplitude. `measured`, unit "dB", axis `null`.
   * `null` off-band (no carrier to measure).
   */
  signalStrengthDb: TaggedSeries<number> | null;
  /**
   * Task 12.3. dB, `10*log10(P_target / P_noise)` of the RF_Filter output of the tuned station over the
   * MC-1 window, from separate target-only and noise-only branches (never from the gain formula alone).
   * `measured`, unit "dB", axis `null`. `null` off-band (no target signal) and for a result assembled
   * without the separated branches.
   */
  snrDb: TaggedSeries<number> | null;
  /**
   * Story-progression Phase 2 (task 13.1). dB, `20*log10((post/pre) / (post/pre at perfect tuning))` of the
   * tuned station's CARRIER level across the RF_Filter of this render, against the same setting's filter
   * centred on the carrier (dial 1080 for Station A, 1090 for Station B). `0` = as good as perfect tuning;
   * more negative = more carrier lost. Not clamped, not assumed monotonic: it can read a few hundredths of a
   * dB above 0 where the filter's passband peak is not exactly at the carrier. `measured`, unit "dB", axis
   * `null` (computed from `rf` and `taps.bpf` of this render). `null` off-band, in Service_Mode, and when a
   * level is not positive and finite. Independent of `signalStrengthDb` (antenna gain), which is unchanged.
   */
  carrierLossDb: TaggedSeries<number> | null;
  /**
   * Story-progression Phase 2 (task 13.1). Game_Dial kHz, signed: the dial value minus the centre of the
   * nearest station window (1080 for Station A, 1090 for Station B; the guard 1085 counts to A). Positive =
   * dial above the station. Derived from the dial-to-carrier mapping, not from a render, so it is
   * `illustrative` (the only non-render tag), unit "dial kHz", axis `null`; the on-band measured offset is
   * `tuningOffsetDialKhz`. Present off-band too; `null` in Service_Mode (the dial is ignored) and for a
   * non-finite dial. Scaled Hz = `dialKhzToScaledHz(data)`.
   */
  tuningErrorDialKhz: TaggedSeries<number> | null;
  /** Scaled Hz: measured carrier peak minus `bpfCenterHz` (Req 4.14). */
  tuningOffsetHz: TaggedSeries<number>;
  /**
   * Game_Dial kHz: `tuningOffsetHz / 400`.
   *
   * Direction hint note (task 13.2, Req 13.8), for UI wording. The two fields have OPPOSITE signs:
   * - `tuningOffsetDialKhz` = station carrier minus filter centre. Positive = dial BELOW the station, so say
   *   "turn the dial up"; negative = dial above, "turn down" (dial 1082 reads about -2, dial 700 reads +5).
   * - `tuningErrorDialKhz` = dial minus station centre. Positive = dial ABOVE the station, so say
   *   "turn the dial down"; negative = "turn up".
   * - `carrierLossDb` gives magnitude only (<= 0), never direction.
   * - When `carrierLossResolution(setting).data.carrierLossFlat` is true (WIDE), show the offset, not the
   *   meter loss.
   * - Guard dial 1085 and other off-band dials: tell the player to search; no direction claim unless the
   *   mapping-derived `tuningErrorDialKhz` is shown as illustrative (the guard counts to Station A: +5).
   */
  tuningOffsetDialKhz: TaggedSeries<number>;
  rfInputSpectrum: TaggedSeries<Spectrum>;
  rfFilteredSpectrum: TaggedSeries<Spectrum>;
  /**
   * Designed RF_Filter response of this snapshot (`sosResponse` of the same coefficients the render ran
   * with). Tag `analytic`, not `measured`: it is not read from a render output.
   */
  filterResponse: TaggedSeries<FilterResponse>;
  /**
   * Task 13.4 (Req 13.14). Centre of the RF_Filter that THIS render used, scaled Hz (not dial kHz; the dial
   * reading is `tuningKhz` in the state). Normally the dial's mapped centre (`state.bpfCenterHz`); in
   * Service_Mode it is the Station A centre (8000 scaled Hz) whatever the dial says, because the service
   * test signal ignores the dial. Same centre as `filterResponse`. Tag `analytic` (designed filter centre,
   * not read from a render output), unit "scaled Hz", axis `null`. Always present.
   */
  rfFilterCentreHz: TaggedSeries<number>;
  amWaveform: TaggedSeries<{ samples: Float32Array; startSample: number; sampleRate: 48000 }>;
  referenceEnvelope: TaggedSeries<Float32Array>;
  /**
   * RAW detector output: shown only, `measured`. WHAT it is depends on the detector that ran, see
   * `detectorOutputSource`: `"rc-raw"` = the RC_Detector output (carrier ripple visible, the trace Task D's
   * time constant shapes); `"rectifier"` = the Milestone 1 full-wave rectifier tap `|x|` (ideal mode, no RC,
   * no time constant). Label it by `detectorOutputSource`, never call the rectifier trace "RC".
   */
  detectorOutput: TaggedSeries<Float32Array>;
  /** Task 13.3 (Req 13.15): which detector produced `detectorOutput`. `rc-raw` iff `detectorMode === "rc"`. */
  detectorOutputSource: DetectorOutputSource;
  /**
   * Output after the Detector_Chain: the judged trace, `measured`. Task D is judged on this trace (after the
   * fixed post-detector filter). Ripple alone never fails Task D (steering rule 9): `rippleRaw` is display only.
   */
  postChainOutput: TaggedSeries<Float32Array>;
  /**
   * Task 13.3 (Req 13.9, 13.11). `null` in ideal mode, off-band and when no honest fit exists. The
   * Reference_Envelope after the RF_Filter's envelope response and the same Detector_Chain, placed with the
   * lag, gain and means of `trackingErrorPost` (`detectorAlignment`). Window: samples 4800..9599, indexed by
   * reference time. Tag `analytic` (source and filter math, not read from the render); its lag, gain and
   * means are fitted to the measured `postChainOutput`, and are published in `detectorAlignment`. To overlay:
   * draw `data[k]` at the time of `postChainOutput` sample `k + lagSamples`. Unit "amplitude", time axis.
   * `referenceEnvelope` stays the unfiltered theoretical illustration (`illustrative`).
   */
  detectorReference: TaggedSeries<Float32Array> | null;
  /** Task 13.3. The alignment `trackingErrorPost` used; `null` exactly when `detectorReference` is `null`. */
  detectorAlignment: TaggedSeries<DetectorAlignment> | null;
  /**
   * Task 13.4. `null` while `detectorMode === "ideal"`. In `"rc"` mode it is filled from the render
   * (`measured`, unit "ratio", axis `null`), except `null` off-band (no reference envelope) and when
   * the Broadcast_Check_Clip is unavailable (reason `taskD.broadcastUnavailable`; Task D stays NOT_YET).
   */
  detectorMetrics: TaggedSeries<DetectorMetrics> | null;
  /** The object is always present at P0; its members are `null` until computed. */
  receptionMetrics: TaggedSeries<ReceptionMetrics>;
  /**
   * Task 14.3. Pre- and post-Audio_LPF audio views of this render. `null` while `detectorMode === "ideal"`
   * (no hiss, no Audio_LPF in the Milestone 1 chain). `audioOutput` is the post-filter audio in rc mode.
   */
  audioFilter: AudioFilterView | null;
  audioOutput: TaggedSeries<AudioBuffer>;
}

/**
 * Task 14.3 (Req 11.6, 11.10): the audio before and after the Audio_LPF of the same render window.
 * Frequencies are post-detector audio Hz, not scaled RF. Waveforms and spectra are `measured` (render taps);
 * `response` is `analytic` (designed Audio_LPF, task 13.4). All axes are `null` where scalar, otherwise audio
 * Hz (spectra, response) or time (waveforms). Spectra are dBFS, Hann FFT of samples 4800..21183; the response
 * is dB on a 5 Hz grid, 0 to 24000 Hz.
 */
export interface AudioFilterView {
  /** Audio_LPF cutoff that was applied, Hz. */
  cutoffHz: number;
  /** True when a Hiss_Source was injected in this render (needs a station or service signal). */
  hissInjected: boolean;
  /** Normalised audio after hiss injection, before the Audio_LPF (4800-sample window from 4800). */
  preWaveform: TaggedSeries<Float32Array>;
  /** The same window after the Audio_LPF. */
  postWaveform: TaggedSeries<Float32Array>;
  preSpectrum: TaggedSeries<Spectrum>;
  postSpectrum: TaggedSeries<Spectrum>;
  /** Analytic Audio_LPF response (audio Hz, 5 Hz grid, 0 to 24000 Hz). */
  response: TaggedSeries<FilterResponse>;
}

export type TaskStatus = "PASS" | "NOT_YET";

/** Output of a pure Task_Evaluator (Req 12). */
export interface TaskResult {
  status: TaskStatus;
  /** Names the failing metric on NOT_YET. */
  reasonKey: string;
  metrics: Record<string, number>;
}

export interface StationSearchEntry {
  /** Game_Dial kHz. */
  dialKhz: number;
  label: string;
}

/**
 * Full-band station strip (Req 3.8, 4.7-4.8). Hand-authored markers; tagged
 * `illustrative` end to end and never written by a render.
 */
export const STATION_SEARCH_VIEW: ReadonlyArray<TaggedSeries<StationSearchEntry>> = Object.freeze([
  Object.freeze({
    data: Object.freeze({ dialKhz: 1080, label: "Moonlight Radio" }),
    tag: "illustrative" as const,
    unit: "dial kHz",
    axis: null,
  }),
  Object.freeze({
    data: Object.freeze({ dialKhz: 1090, label: "Alignment whistle" }),
    tag: "illustrative" as const,
    unit: "dial kHz",
    axis: null,
  }),
]);

/**
 * Runs one render of `state` and returns the canonical `RenderResult` (browser only: needs Web Audio).
 * `generation` must be a non-negative integer (RangeError otherwise). `power: false` has no render and
 * no audio, so it rejects with RangeError; callers do not request a render while the radio is off.
 * A NaN or Infinity in any exported array rejects with `StageError` naming the stage.
 */
export async function publishRenderResult(
  state: Readonly<ReceiverStateData>,
  generation: number,
  options?: RenderOptions,
  chain?: { broadcastIncludesAudioLpf?: boolean; antenna?: AntennaPolicy },
): Promise<RenderResult> {
  if (!Number.isInteger(generation) || generation < 0) {
    throw new RangeError(`publishRenderResult: generation must be an integer >= 0, got ${generation}`);
  }
  const out = await runRenderChain(state, options, chain);
  if (out === null) {
    throw new RangeError("publishRenderResult: power is off, there is no render to publish");
  }
  return assembleRenderResult(state, generation, out, toAudioBuffer(out.normalized));
}

// ---------------------------------------------------------------------------------------------
// Commit-event entry point and subscriptions (Req 3.6, 18). One shared scheduler; created on first
// use, no timer or DOM access at module load.
// ---------------------------------------------------------------------------------------------

let sharedScheduler: Scheduler<RenderResult> | null = null;
let sharedMonitor: TaskMonitor | null = null;

function monitor(): TaskMonitor {
  if (sharedMonitor === null) sharedMonitor = createTaskMonitor();
  return sharedMonitor;
}

function scheduler(): Scheduler<RenderResult> {
  if (sharedScheduler === null) {
    const m = monitor();
    sharedScheduler = createRenderScheduler<RenderResult>({
      // Story renders use the MVP fixed antenna (runRenderChain default). The Broadcast_Safety_Check
      // includes the Audio_LPF only for generations requested with `broadcastIncludesAudioLpf` (Task E).
      run: (state, generation) =>
        publishRenderResult(state, generation, undefined, {
          broadcastIncludesAudioLpf: m.contextOf(generation)?.broadcastIncludesAudioLpf === true,
        }),
    });
    sharedScheduler.onResult((r) => m.ingest(r));
  }
  return sharedScheduler;
}

/** Per-request options of `requestRender`. */
export interface RenderRequestOptions {
  /**
   * Task E (Req 11.13): re-run the Broadcast_Safety_Check with the player's Audio_LPF. The
   * Story_Director sets it for every request during Task E; default false (Task D and earlier).
   */
  broadcastIncludesAudioLpf?: boolean;
}

/**
 * Call on every commit event. Debounced and generation-guarded by the render scheduler; returns the
 * generation assigned. With `power` false nothing is rendered or scheduled (the current generation is
 * returned unchanged) and the task results are reset.
 */
export function requestRender(state: Readonly<ReceiverStateData>, request: RenderRequestOptions = {}): number {
  const s = scheduler();
  if (!state.power) {
    s.invalidate();
    monitor().reset();
    return s.getGeneration();
  }
  const generation = s.requestRender(state);
  monitor().noteRequest(generation, {
    state,
    broadcastIncludesAudioLpf: request.broadcastIncludesAudioLpf === true,
  });
  return generation;
}

/**
 * Call when power changes (optional; `requestRender` with `power: false` does the same). On `false` it
 * invalidates the shared scheduler: pending request and timer are cleared, an in-flight render's result
 * or failure is dropped, and the latest result is forgotten. The task results are reset too, so no
 * render requested before power off can pass a task. `true` is a no-op. Idempotent.
 */
export function notifyPowerChanged(power: boolean): void {
  if (!power) {
    scheduler().invalidate();
    monitor().reset();
  }
}

/**
 * Subscribe to the MVP task results (Tasks B to E) of every published render. `confirmed` applies the
 * two-consecutive-pass rule and is what the Story_Director acts on; `single` is the one-render result
 * (for hints). Returns unsubscribe.
 */
export function onTaskResults(fn: (u: TaskMonitorUpdate) => void): () => void {
  scheduler(); // make sure results are wired into the monitor
  return monitor().subscribe(fn);
}

/** New task epoch (story-progression-p0): clears the shared Task_Monitor history and context records.
 *  Receiver controls and story records are untouched. Idempotent. */
export function beginTaskEpoch(): void {
  monitor().beginEpoch();
}

/** The latest task update, or `null` (none yet, or reset by power off / a failed render). */
export function getTaskResults(): TaskMonitorUpdate | null {
  return monitor().latest();
}

/** Subscribe to published results (fresh, and the stale copy after a failed render). Returns unsubscribe. */
export function onRenderResult(fn: (r: RenderResult) => void): () => void {
  return scheduler().onResult(fn);
}

/** Subscribe to render failures: the failed stage name and the previous result marked `stale`, or null. */
export function onRenderError(fn: (stage: string, keepingStale: RenderResult | null) => void): () => void {
  return scheduler().onError(fn);
}

/** Disposes the shared scheduler (cancels the pending request, drops listeners). A later call recreates it. */
export function disposeRenderScheduler(): void {
  if (sharedScheduler !== null) sharedScheduler.dispose();
  sharedScheduler = null;
  if (sharedMonitor !== null) sharedMonitor.dispose();
  sharedMonitor = null;
}
