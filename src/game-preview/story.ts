import { bandwidths, type RadioSettings } from "./radio-settings";

const moonlightFrequencyKhz = 1080;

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
  readonly action: string;
  readonly next: ChapterId;
}

export const chapters: Record<ChapterId, Chapter> = {
  intro: {
    kicker: "Prologue",
    title: "The last repair",
    lines: [
      { speaker: "player", text: "Granddad always left the lamp on for me. Now the workshop key is mine. There’s one receiver left on his bench, with a folded note tucked under it." },
    ],
    action: "Power on the receiver",
    next: "tune",
  },
  tune: {
    kicker: "Tuning",
    title: "A station after dark",
    lines: [
      { speaker: "player", text: `Granddad penciled “Moonlight Radio, ${moonlightFrequencyKhz} AM” on the note. Inside is a photo of a kitten asleep beside a radio. He wrote 1978 in the corner.` },
    ],
    action: "Follow the signal",
    next: "bobo",
  },
  bobo: {
    kicker: "Filtering",
    title: "A little listener",
    lines: [
      { speaker: "player", text: "That’s the kitten from the photo. I think I’ll call you Bobo. Granddad wrote that the host said good night to you every night, until a storm cut off her farewell." },
      { speaker: "bobo", text: "Bobo turns both ears toward the speaker and waits." },
    ],
    action: "Recover the farewell",
    next: "broadcast",
  },
  broadcast: {
    kicker: "The farewell",
    title: "One more good night",
    lines: [
      { speaker: "player", text: "Granddad kept a recording the host mailed him after the storm. In the margin he wrote, “For the little one in the yard.”" },
      { speaker: "host", text: "“There’s a little cat out there who listens every night. Your friend from the repair shop wrote to tell me. I’m glad you’re here. Curl up somewhere warm. Good night, little one.”" },
    ],
    action: "Stay with Bobo",
    next: "ending",
  },
  ending: {
    kicker: "Epilogue",
    title: "A place to stay",
    lines: [
      { speaker: "player", text: "I thought Bobo might leave once they heard her. Instead they settle by the receiver. I pull up a chair and leave the lamp on." },
      { speaker: "bobo", text: "Bobo tucks their paws beneath them and closes their eyes." },
    ],
    action: "Play again",
    next: "intro",
  },
};

export function canAdvance(chapter: ChapterId, radio: RadioSettings): boolean {
  const onStation = radio.frequencyKhz === moonlightFrequencyKhz;
  if (chapter === "tune") return onStation;
  if (chapter === "bobo") return onStation && radio.bandwidth === "narrow";
  return true;
}

export function getObjective(chapter: ChapterId, radio: RadioSettings): string {
  if (chapter === "tune") {
    return canAdvance(chapter, radio)
      ? "Moonlight Radio is tuned in."
      : `Tune to ${moonlightFrequencyKhz} kHz.`;
  }
  if (chapter === "bobo") {
    return canAdvance(chapter, radio)
      ? "The farewell transcript is ready."
      : `Tune to ${moonlightFrequencyKhz} kHz and select Narrow (${bandwidths.narrow} kHz).`;
  }
  return "";
}
