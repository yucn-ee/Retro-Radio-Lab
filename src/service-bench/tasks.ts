import type { MeasurementMode } from "./measurements";

export const storyBeatOrder = ["intro", "static", "listener", "storm", "wait", "farewell", "ending"] as const;
type StoryBeat = typeof storyBeatOrder[number];

export const benchTasks = {
  intro: {
    beat: "intro",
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
  tuning: {
    beat: "static",
    title: "Task B — Frequency Tuning",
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
    beat: "listener",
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
    beat: "storm",
    title: "Task C — RF Band-pass Filtering",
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
    beat: "wait",
    title: "Task D — Envelope Detector Calibration",
    chapter: "Stage 2 · Filter",
    objective: "Compare the raw RC detector and post-chain traces while adjusting the time constant.",
    shortObjective: "Calibrate the detector time constant.",
    suggestion: "Compare",
    controls: ["compare"],
    bobo: "Bobo stays by the speaker, watching the needle settle.",
    present: true,
    mode: "detector-output",
  },
  audio: {
    beat: "wait",
    title: "Task E — Audio Low-pass Filtering",
    chapter: "Stage 2 · Filter",
    objective: "Compare the audio before and after the low-pass filter.",
    shortObjective: "Reduce hiss while preserving the voice.",
    suggestion: "Audio output",
    controls: ["compare"],
    bobo: "Bobo’s ears turn toward the quieter end of the bench.",
    present: true,
    mode: "audio-output",
  },
  farewell: {
    beat: "farewell",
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
    beat: "ending",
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
  beat: StoryBeat;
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
