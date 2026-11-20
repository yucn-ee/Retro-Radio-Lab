// These are fictional dial values for the preview. DSP uses its own frequency plan.
export const dial = { min: 540, max: 1600, step: 10, station: 1080 } as const;
export const bandwidths = { wide: 10, medium: 6, narrow: 3 } as const;

export interface RadioSettings {
  readonly frequencyKhz: number;
  readonly bandwidth: keyof typeof bandwidths;
}

export const chapters = [
  {
    id: "intro",
    name: "Arrival",
    kicker: "Prologue",
    title: "Grandfather’s workbench",
    text: "In 2026, you inherit your grandfather’s repair shop. An old AM receiver waits under the lamp, with a folded note tucked beneath it. You clean its contacts and find a penciled frequency on the back.",
    instruction: "Switch on the receiver to check the dial.",
    action: "Power on the receiver",
  },
  {
    id: "tune",
    name: "Tuning",
    kicker: "Tuning",
    title: "A station after midnight",
    text: `Your grandfather penciled “Moonlight Radio, ${dial.station} AM” on the note. Beside it is a photograph of a tiny cat asleep beside a radio in a salvage yard. The date on the back is 1978.`,
    instruction: `Turn the dial to ${dial.station} kHz. Use − and + to move in ${dial.step} kHz steps.`,
    action: "Follow the signal",
  },
  {
    id: "bobo",
    name: "Bobo",
    kicker: "Filtering",
    title: "A little listener",
    text: "A small cat appears in the lamplight. You call them Bobo. In 1978, Bobo slept by that radio and waited for the woman on Moonlight Radio to say good night. A storm cut off her final broadcast before she could say it to Bobo.",
    instruction: `Keep the dial at ${dial.station} kHz and switch the filter to Narrow (${bandwidths.narrow} kHz).`,
    action: "Recover the farewell",
  },
  {
    id: "broadcast",
    name: "Broadcast",
    kicker: "The farewell",
    title: "One more good night",
    text: "The host mailed your grandfather her farewell recording. His note marks a message she recorded after he wrote to tell her about her smallest listener.",
    transcript: "“This is for the little cat in the salvage yard. Someone told me you listen every night. I’m glad you’re here. Find a warm place to curl up. Good night, little one.”",
    action: "Stay with Bobo",
  },
  {
    id: "ending",
    name: "Good night",
    kicker: "Epilogue",
    title: "A place to stay",
    text: "Bobo settles beneath the lamp, paws tucked under their chest. They’ve waited since 1978 to hear those words. You leave the lamp on and pull up a chair. Bobo decides to stay.",
    action: "Play again",
  },
] as const;

type ChapterId = (typeof chapters)[number]["id"];

export interface GameState {
  readonly chapter: ChapterId;
  readonly radio: RadioSettings;
  readonly greetedBobo: boolean;
}

export function startGame(): GameState {
  return {
    chapter: "intro",
    radio: { frequencyKhz: 820, bandwidth: "wide" },
    greetedBobo: false,
  };
}

export function isOnStation(radio: RadioSettings): boolean {
  return radio.frequencyKhz === dial.station;
}

export function canAdvance(state: GameState): boolean {
  switch (state.chapter) {
    case "tune":
      return isOnStation(state.radio);
    case "bobo":
      return isOnStation(state.radio) && state.radio.bandwidth === "narrow";
    default:
      return true;
  }
}

export function advanceStory(state: GameState): GameState {
  if (!canAdvance(state)) return state;
  if (state.chapter === "ending") return startGame();

  const current = chapters.findIndex((chapter) => chapter.id === state.chapter);
  return { ...state, chapter: chapters[current + 1].id };
}
