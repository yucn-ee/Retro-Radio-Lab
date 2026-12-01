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

/** Provenance of a displayed datum. */
export type DataTag = "measured" | "illustrative";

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
  /** Scaled Hz: measured carrier peak minus `bpfCenterHz` (Req 4.14). */
  tuningOffsetHz: TaggedSeries<number>;
  /** Game_Dial kHz: `tuningOffsetHz / 400`. */
  tuningOffsetDialKhz: TaggedSeries<number>;
  rfInputSpectrum: TaggedSeries<Spectrum>;
  rfFilteredSpectrum: TaggedSeries<Spectrum>;
  filterResponse: TaggedSeries<FilterResponse>;
  amWaveform: TaggedSeries<{ samples: Float32Array; startSample: number; sampleRate: 48000 }>;
  referenceEnvelope: TaggedSeries<Float32Array>;
  /** RAW detector output: shown only. */
  detectorOutput: TaggedSeries<Float32Array>;
  /** Output after the Detector_Chain: the judged trace. */
  postChainOutput: TaggedSeries<Float32Array>;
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
 * Frequencies are post-detector audio Hz, not scaled RF. All members `measured`.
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
