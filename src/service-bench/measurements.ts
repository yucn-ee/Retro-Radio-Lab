import type { RadioSettings } from "../game-preview/radio-settings";

export const measurementModes = {
  "rf-spectrum": "RF Spectrum",
  "rf-filter": "RF Filter",
  "am-waveform": "AM Waveform",
  "detector-output": "Detector Output",
  "audio-output": "Audio Output",
} as const;

export type MeasurementMode = keyof typeof measurementModes;

export interface BenchReceiver extends RadioSettings {
  readonly powered: boolean;
  readonly antennaDegrees: number;
  readonly detectorRcMs: number;
  readonly audioLpfHz: number;
}

export interface ReceptionReading {
  readonly strengthPercent: number;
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
  /** Samples are evenly spaced over xRange or the full x axis when omitted. */
  readonly samples: ArrayLike<number>;
  readonly xRange?: readonly [number, number];
}

export interface MeasurementFrame {
  readonly mode: MeasurementMode;
  readonly xAxis: Axis;
  readonly yAxis: Axis;
  readonly traces: readonly Trace[];
  readonly markers?: readonly { readonly x: number; readonly label: string }[];
  readonly passband?: readonly [number, number];
}

/** A data source supplies readouts and display-ready traces. The view owns no receiver algorithms. */
export interface MeasurementAdapter {
  readonly sourceLabel: string;
  reception(receiver: Readonly<BenchReceiver>): ReceptionReading;
  frame(receiver: Readonly<BenchReceiver>, mode: MeasurementMode): MeasurementFrame;
}
