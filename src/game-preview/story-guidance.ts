import { nominalBandwidthHz, type RadioSettings } from "./radio-settings";
import { moonlightFrequencyKhz, storyAdjustment, type ChapterId } from "./story";

export const lastClue = 2;
export const attemptsPerClue = 3;
export const idleClueDelayMs = 28_000;

export interface Guidance {
  readonly objective: string;
  readonly target: "power" | "note" | "tuning" | "filter" | "farewell";
  readonly clue?: string;
  readonly canReveal: boolean;
}

export function getGuidance(
  chapter: ChapterId,
  radio: RadioSettings,
  noteRead: boolean,
  clueLevel: number,
): Guidance | undefined {
  if (chapter === "intro") return { objective: "Wake Granddad’s receiver.", target: "power", canReveal: false };

  const adjustment = storyAdjustment(chapter, radio);
  const canReveal = clueLevel < lastClue;
  if (adjustment === "station") {
    const nudge = noteRead
      ? "Match the dial to Granddad’s notebook and watch for the tuning light."
      : "Look for the open notebook beside the receiver.";
    return {
      objective: chapter === "tune"
        ? (noteRead ? "Find Moonlight Radio." : "Check Granddad’s notebook.")
        : "Bring Moonlight Radio back into tune.",
      target: clueLevel === 1 && !noteRead ? "note" : "tuning",
      clue: clueLevel === lastClue ? `Set the dial to ${moonlightFrequencyKhz} kHz.` : clueLevel ? nudge : undefined,
      canReveal,
    };
  }
  if (adjustment === "bandwidth") {
    return {
      objective: "Isolate Moonlight Radio’s farewell.",
      target: "filter",
      clue: clueLevel === lastClue
        ? `Set the filter to Narrow (${nominalBandwidthHz.narrow / 1000} kHz).`
        : clueLevel ? "Try a smaller bandwidth to isolate the station." : undefined,
      canReveal,
    };
  }
  if (chapter === "bobo") return { objective: "The farewell is ready at the receiver.", target: "farewell", canReveal: false };
  return undefined;
}
