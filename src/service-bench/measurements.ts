import type { RadioSettings } from "../game-preview/radio-settings";

export const measurementModes = {
  "rf-spectrum": "Station search",
  "rf-filter": "Local RF spectrum",
  "am-waveform": "AM Waveform",
  "detector-output": "Detector Output",
  "audio-output": "Audio Output",
} as const;

export type MeasurementMode = keyof typeof measurementModes;
export type PublishedMode = Exclude<MeasurementMode, "rf-spectrum">;

export interface BenchReceiver extends RadioSettings {
  readonly powered: boolean;
  readonly antennaAngleDeg: number;
  readonly detectorTauUs: number;
  readonly audioLpfCutoffHz: number;
}

export interface ReceptionReading {
  readonly strengthPercent: number;
  readonly signalDb: number;
  readonly snrDb: number | null;
  readonly tuned: boolean;
}

export interface Axis {
  readonly label: string;
  readonly min: number;
  readonly max: number;
}

export interface Trace {
  readonly label: string;
  readonly role: "current" | "reference" | "guide";
  /** Samples without an explicit x coordinate use the frame's linear axis. */
  readonly samples: ArrayLike<number>;
  readonly xValues?: ArrayLike<number>;
}

export interface MeasurementFrame {
  readonly mode: MeasurementMode;
  readonly xAxis: Axis;
  readonly yAxis: Axis;
  readonly traces: readonly Trace[];
  readonly markers?: readonly { readonly x: number; readonly label: string }[];
  readonly passband?: readonly [number, number];
  readonly stations?: readonly { readonly dialKhz: number; readonly label: string; readonly shortLabel: string }[];
}

/** Bench-local chart publication. Receiver_Core's exported result will be adapted at the UI boundary. */
export interface MeasurementPublication {
  readonly tag: "illustrative";
  readonly dialKhz: number;
  readonly reading: ReceptionReading;
  readonly frames: Record<PublishedMode, MeasurementFrame>;
}

export type MeasurementDisplay =
  | { readonly status: "ready" | "stale"; readonly publication: MeasurementPublication }
  | { readonly status: "loading"; readonly publication: MeasurementPublication | null }
  | { readonly status: "unavailable"; readonly publication: null };
