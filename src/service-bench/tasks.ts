import { defaultRadioSettings } from "../game-preview/radio-settings";
import type { BenchReceiver, MeasurementMode } from "./measurements";
import { mockCarrierKhz } from "./mock-adapter";

export const benchTasks = {
  intro: {
    title: "Intro",
    chapter: "Prologue",
    objective: "Switch on Granddad’s radio at the bench.",
    shortObjective: "Switch on the radio.",
    suggestion: "Receiver power",
    controls: ["radio-power"],
    bobo: "The space beside the speaker is still empty.",
    present: false,
    mode: "rf-spectrum",
    preset: { powered: false, frequencyKhz: defaultRadioSettings.frequencyKhz },
  },
  antenna: {
    title: "Static — Antenna Alignment",
    chapter: "Stage 1 · Tune",
    objective: "Turn the loop and watch how signal strength and noise change.",
    shortObjective: "Adjust the antenna angle.",
    suggestion: "Loop orientation",
    controls: ["antenna"],
    bobo: "An empty spot by the speaker. The voice is still buried in static.",
    present: false,
    mode: "rf-spectrum",
    preset: { antennaAngleDeg: 145 },
  },
  tuning: {
    title: "Static — Frequency Tuning",
    chapter: "Stage 1 · Tune",
    objective: "Sweep the AM dial until the stronger peak sits under the tuning marker.",
    shortObjective: "Tune to the stronger peak.",
    suggestion: "Tuning dial",
    controls: ["tuning"],
    bobo: "A faint shape seems to form near the speaker.",
    present: true,
    mode: "rf-filter",
    preset: { frequencyKhz: mockCarrierKhz - 3 },
  },
  listener: {
    title: "Listener",
    chapter: "Stage 1 · Tune",
    objective: "Keep the station in view and open Granddad’s notebook.",
    shortObjective: "Open Granddad’s notebook.",
    suggestion: "Notebook",
    controls: ["notebook"],
    bobo: "Bobo tilts one ear toward the speaker.",
    present: true,
    mode: "am-waveform",
    preset: {},
  },
  filtering: {
    title: "Storm — RF Filtering",
    chapter: "Stage 2 · Filter",
    objective: "Compare WIDE, MED and NARROW and watch the nearby peak drop.",
    shortObjective: "Compare the three bandwidths.",
    suggestion: "Bandwidth · Compare",
    controls: ["bandwidth", "compare"],
    bobo: "Bobo flinches at the whistle and leans back in.",
    present: true,
    mode: "rf-filter",
    preset: { bandwidth: "wide" },
  },
  detector: {
    title: "Wait — Envelope Detector Calibration",
    chapter: "Stage 2 · Filter",
    objective: "Turn Detector RC and compare the preview trace with the ideal envelope.",
    shortObjective: "Compare the detector traces.",
    suggestion: "Detector RC · Compare",
    controls: ["detector-rc", "compare"],
    bobo: "Bobo stays by the speaker, watching the needle settle.",
    present: true,
    mode: "detector-output",
    preset: {},
  },
  audio: {
    title: "Wait — Audio Filtering",
    chapter: "Stage 2 · Filter",
    objective: "Sweep the audio cutoff and inspect what changes above it.",
    shortObjective: "Adjust the audio cutoff.",
    suggestion: "Audio LPF cutoff",
    controls: ["audio-lpf"],
    bobo: "Bobo’s ears turn toward the quieter end of the bench.",
    present: true,
    mode: "audio-output",
    preset: {},
  },
  farewell: {
    title: "Farewell",
    chapter: "Ending",
    objective: "Review the output and leave the receiver settings in place.",
    shortObjective: "Review the audio output.",
    suggestion: "Compare · Hold",
    controls: ["compare", "hold"],
    bobo: "Bobo closes its eyes beside the speaker at the end of the sign-off.",
    present: true,
    mode: "audio-output",
    preset: { bandwidth: "narrow", volume: .35 },
  },
  ending: {
    title: "Ending",
    chapter: "Ending",
    objective: "Inspect the receiver in standby and the space Bobo keeps on the bench.",
    shortObjective: "Check the radio in standby.",
    suggestion: "Receiver power",
    controls: ["radio-power"],
    bobo: "Bobo curls up on the stool. The radio stays quiet.",
    present: true,
    mode: "rf-spectrum",
    preset: { powered: false },
  },
} as const satisfies Record<string, {
  title: string;
  chapter: string;
  objective: string;
  shortObjective: string;
  suggestion: string;
  controls: readonly string[];
  bobo: string;
  present: boolean;
  mode: MeasurementMode;
  preset: Partial<BenchReceiver>;
}>;

export type TaskId = keyof typeof benchTasks;
export const taskOrder = Object.keys(benchTasks) as TaskId[];
