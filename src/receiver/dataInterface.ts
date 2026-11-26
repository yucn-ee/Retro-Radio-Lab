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
  /** Task C: demodulated interference ratio, dB. */
  dirDb: number | null;
  /** Informational reception quality from measured SNR and DIR, dB. */
  qualityDb: number | null;
  /** Informational: demodulated 1400 Hz whistle relative to the voice, dB. */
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
  /** dB relative to maximum antenna gain, <= 0; `null` until P1 task 12.3. */
  signalStrengthDb: TaggedSeries<number> | null;
  /** dB, from the Noise_Source superposition; `null` until P1 task 12.3. */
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
  /** `null` while `detectorMode === "ideal"`. */
  detectorMetrics: TaggedSeries<DetectorMetrics> | null;
  /** The object is always present at P0; its members are `null` until computed. */
  receptionMetrics: TaggedSeries<ReceptionMetrics>;
  audioOutput: TaggedSeries<AudioBuffer>;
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
): Promise<RenderResult> {
  if (!Number.isInteger(generation) || generation < 0) {
    throw new RangeError(`publishRenderResult: generation must be an integer >= 0, got ${generation}`);
  }
  const out = await runRenderChain(state, options);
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

function scheduler(): Scheduler<RenderResult> {
  if (sharedScheduler === null) {
    sharedScheduler = createRenderScheduler<RenderResult>({
      run: (state, generation) => publishRenderResult(state, generation),
    });
  }
  return sharedScheduler;
}

/**
 * Call on every commit event. Debounced and generation-guarded by the render scheduler; returns the
 * generation assigned. With `power` false nothing is rendered or scheduled (the current generation is
 * returned unchanged).
 */
export function requestRender(state: Readonly<ReceiverStateData>): number {
  const s = scheduler();
  if (!state.power) return s.getGeneration();
  return s.requestRender(state);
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
}
