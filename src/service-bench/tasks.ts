import type { MeasurementMode } from "./measurements";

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
  },
  antenna: {
    title: "Static — Antenna Alignment",
    chapter: "Stage 1 · Tune",
    objective: "Turn the loop to set its angle. Signal and SNR measurements arrive in P1.",
    shortObjective: "Set the loop angle · measurements in P1.",
    suggestion: "Loop orientation",
    controls: ["antenna"],
    bobo: "An empty spot by the speaker. The voice is still buried in static.",
    present: false,
    mode: "rf-spectrum",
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
  },
  detector: {
    title: "Wait — Envelope Detector Calibration",
    chapter: "Stage 2 · Filter",
    objective: "Compare the M1 detector and post-chain traces. RC calibration arrives in P1.",
    shortObjective: "Inspect the M1 traces · RC in P1.",
    suggestion: "Compare",
    controls: ["compare"],
    bobo: "Bobo stays by the speaker, watching the needle settle.",
    present: true,
    mode: "detector-output",
  },
  audio: {
    title: "Wait — Audio Filtering",
    chapter: "Stage 2 · Filter",
    objective: "Inspect the receiver’s playback waveform. Audio LPF calibration arrives in P1.",
    shortObjective: "Inspect the waveform · LPF in P1.",
    suggestion: "Audio output",
    controls: ["compare"],
    bobo: "Bobo’s ears turn toward the quieter end of the bench.",
    present: true,
    mode: "audio-output",
  },
  farewell: {
    title: "Farewell",
    chapter: "Ending",
    objective: "Review the output. The farewell broadcast arrives in P1.",
    shortObjective: "Review the audio output.",
    suggestion: "Compare · Hold",
    controls: ["compare", "hold"],
    bobo: "Bobo closes its eyes beside the speaker at the end of the sign-off.",
    present: true,
    mode: "audio-output",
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
}>;

export type TaskId = keyof typeof benchTasks;
export const taskOrder = Object.keys(benchTasks) as TaskId[];
