import type { RadioSettings } from "./radio-settings";

export const moonlightFrequencyKhz = 1080;

export type ChapterId = "intro" | "tune" | "bobo" | "broadcast" | "ending";
export type Speaker = "player" | "bobo" | "host";

export interface Line {
  readonly speaker: Speaker;
  readonly text: string;
}

interface Chapter {
  readonly kicker: string;
  readonly title: string;
  readonly lines: readonly Line[];
  readonly action?: string;
  readonly next: ChapterId;
}

export const chapters: Record<ChapterId, Chapter> = {
  intro: {
    kicker: "Prologue",
    title: "The last repair",
    lines: [
      { speaker: "player", text: "The key is mine now. Granddad left his lamp on and his last receiver on the bench." },
    ],
    next: "tune",
  },
  tune: {
    kicker: "Tuning",
    title: "A station after dark",
    lines: [
      { speaker: "player", text: "Granddad always left himself a place to start." },
    ],
    next: "bobo",
  },
  bobo: {
    kicker: "Filtering",
    title: "A little listener",
    lines: [
      { speaker: "player", text: "I’ll call you Bobo. Granddad wrote that the host said good night to you every night, until a storm cut her farewell short." },
      { speaker: "bobo", text: "Bobo turns both ears toward the speaker." },
    ],
    next: "broadcast",
  },
  broadcast: {
    kicker: "The farewell",
    title: "One more good night",
    lines: [
      { speaker: "player", text: "The host mailed Granddad a recording after the storm. He marked it “For the little one in the yard.”" },
      { speaker: "host", text: "“To the little cat who listens every night, your friend at the repair shop wrote to tell me about you. I’m glad you’re here. Curl up somewhere warm. Good night, little one.”" },
    ],
    action: "Stay with Bobo",
    next: "ending",
  },
  ending: {
    kicker: "Epilogue",
    title: "A place to stay",
    lines: [
      { speaker: "player", text: "I thought Bobo might leave. They settle by the receiver, so I pull up a chair and leave the lamp on." },
      { speaker: "bobo", text: "Bobo tucks in their paws and closes their eyes." },
    ],
    action: "Play again",
    next: "intro",
  },
};

export function canAdvance(chapter: ChapterId, radio: RadioSettings): boolean {
  return storyAdjustment(chapter, radio) === undefined;
}

export function storyAdjustment(chapter: ChapterId, radio: RadioSettings): "station" | "bandwidth" | undefined {
  if ((chapter === "tune" || chapter === "bobo") && radio.frequencyKhz !== moonlightFrequencyKhz) {
    return "station";
  }
  if (chapter === "bobo" && radio.bandwidth !== "narrow") {
    return "bandwidth";
  }
  return undefined;
}
