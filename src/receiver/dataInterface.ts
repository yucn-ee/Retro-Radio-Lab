/**
 * DSP_Data_Interface types (Req 3). Types plus one constant; no behaviour, no DOM
 * access at runtime (`AudioBuffer` is referenced as a type only).
 * Every `measured` value must come from a render of the Receiver_State snapshot;
 * `illustrative` values are schematic and never written by a render.
 */

/** Provenance of a displayed datum. */
export type DataTag = "measured" | "illustrative";

export interface TaggedSeries<T> {
  data: T;
  tag: DataTag;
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

/** Result published for one commit-triggered render. */
export interface RenderResult {
  renderGeneration: number;
  /** dB relative to maximum antenna gain; measured. */
  signalStrengthDb: number;
  /** dB; measured from the Noise_Source superposition. */
  snrDb: number;
  rfInputSpectrum: TaggedSeries<{ freqHz: Float64Array; dbfs: Float64Array }>;
  rfFilteredSpectrum: TaggedSeries<{ freqHz: Float64Array; dbfs: Float64Array }>;
  filterResponse: TaggedSeries<{ freqHz: Float64Array; magDb: Float64Array }>;
  amWaveform: TaggedSeries<{ samples: Float32Array; startSample: number; sampleRate: 48000 }>;
  referenceEnvelope: TaggedSeries<Float32Array>;
  /** RAW detector output: shown only. */
  detectorOutput: TaggedSeries<Float32Array>;
  /** Output after the Detector_Chain: the judged trace. */
  postChainOutput: TaggedSeries<Float32Array>;
  /** Non-null while `detectorMode === "rc"`. */
  detectorMetrics: DetectorMetrics | null;
  audioOutput: TaggedSeries<AudioBuffer>;
  /** Measured carrier peak minus `bpfCenterHz`, Hz (Req 4.12). */
  tuningOffsetHz: number;
  /** true only on the previous-result-kept-after-failure path. */
  stale: boolean;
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
  Object.freeze({ data: Object.freeze({ dialKhz: 1080, label: "Moonlight Radio" }), tag: "illustrative" as const }),
  Object.freeze({ data: Object.freeze({ dialKhz: 1090, label: "Alignment whistle" }), tag: "illustrative" as const }),
]);
