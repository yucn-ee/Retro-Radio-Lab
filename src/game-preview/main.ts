import { mountDeskNote } from "./desk-note";
import { getElement } from "./dom";
import { mountIllustrations } from "./illustrations";
import { mountModeSelection, type Mode } from "./mode";
import { mountNarrative } from "./narrative";
import { mountRadio } from "./radio";
import { defaultRadioSettings, type RadioSettings } from "./radio-settings";
import { canAdvance, chapters, moonlightFrequencyKhz, storyAdjustment, type ChapterId } from "./story";
import { attemptsPerClue, getGuidance, idleClueDelayMs, lastClue } from "./story-guidance";
import { previewTuningFeedback } from "./tuning-feedback";
import { mountWorkshop } from "./workshop";
import "./styles.css";

type Session = {
  readonly radio: RadioSettings;
  readonly powered: boolean;
  readonly greetedBobo: boolean;
  readonly noteRead: boolean;
} & ({ readonly mode: "story"; readonly chapter: ChapterId } | { readonly mode: "free" });

const workshop = getElement("workshop");
const bobo = getElement<HTMLButtonElement>("bobo");
const powerSwitch = getElement<HTMLButtonElement>("receiver-power");
const farewell = getElement<HTMLButtonElement>("read-farewell");
const noteReader = getElement<HTMLDialogElement>("note-reader");
let session: Session | undefined;
let clueLevel = 0;
let attempts = 0;
let clueTimer: number | undefined;

const modeSelection = mountModeSelection(enterMode);
const narrative = mountNarrative(advanceChapter, revealClue);
const artwork = mountIllustrations();
const radio = mountRadio({
  onChange(settings) {
    if (!session) return;

    session = { ...session, radio: { ...session.radio, ...settings } };
    radio.render(session.radio, session.powered);
    scheduleClue();
  },
  onCommit(kind) {
    if (session?.mode !== "story") return;
    const { chapter } = session;
    if (chapter !== "bobo" && (chapter !== "tune" || kind !== "tuning")) return;

    if (canAdvance(chapter, session.radio)) {
      advanceChapter();
      return;
    }
    attempts += 1;
    if (attempts >= attemptsPerClue && clueLevel < lastClue) revealClue();
    else renderGuidance();
  },
  readTuning: (dialKhz, selectedKhz) => previewTuningFeedback(dialKhz, selectedKhz, moonlightFrequencyKhz),
}, artwork);
const workshopView = mountWorkshop(radio.cancelGestures);
mountDeskNote(() => {
  if (session && !session.noteRead) session = { ...session, noteRead: true };
  renderGuidance();
});

noteReader.addEventListener("close", scheduleClue);
document.addEventListener("visibilitychange", scheduleClue);
powerSwitch.addEventListener("click", () => {
  if (!session) return;
  if (session.mode === "story" && session.chapter === "intro") {
    advanceChapter();
    return;
  }
  radio.cancelGestures();
  session = { ...session, powered: !session.powered };
  radio.render(session.radio, session.powered);
  renderGuidance();
});
farewell.addEventListener("click", () => {
  if (session?.mode === "story" && session.chapter === "bobo") advanceChapter();
});

function canRevealClue(): boolean {
  return session?.mode === "story" && clueLevel < lastClue
    && storyAdjustment(session.chapter, session.radio) !== undefined
    && !document.hidden && !noteReader.open;
}

function scheduleClue() {
  window.clearTimeout(clueTimer);
  if (canRevealClue()) clueTimer = window.setTimeout(revealClue, idleClueDelayMs);
}

function resetGuidance() {
  window.clearTimeout(clueTimer);
  clueLevel = 0;
  attempts = 0;
}

function revealClue() {
  if (!canRevealClue()) return;
  clueLevel += 1;
  attempts = 0;
  renderGuidance();
}

function renderGuidance() {
  const active = session?.mode === "story" ? session : undefined;
  const guidance = active && getGuidance(active.chapter, active.radio, active.noteRead, clueLevel);
  narrative.renderGuidance(guidance);
  workshop.dataset.objective = guidance?.target ?? "";

  // A player who tuned with Narrow already selected can read the farewell at the set.
  farewell.hidden = active?.chapter !== "bobo" || !active.powered || !canAdvance(active.chapter, active.radio);
  scheduleClue();
}

function enterMode(mode: Mode | undefined) {
  resetGuidance();
  workshopView.reset();
  const initial = { radio: defaultRadioSettings, greetedBobo: false, noteRead: false } as const;
  switch (mode) {
    case "story":
      session = { ...initial, mode, chapter: "intro", powered: false };
      break;
    case "free":
      session = { ...initial, mode, powered: true };
      break;
    default:
      session = undefined;
  }

  if (session) renderScene(session);
  modeSelection.show(mode);
}

function renderScene(active: Session) {
  const chapter = active.mode === "story" ? active.chapter : undefined;
  workshop.dataset.chapter = chapter ?? "free";
  bobo.hidden = chapter === "intro" || chapter === "tune";
  radio.render(active.radio, active.powered);

  if (chapter) narrative.renderStory(chapter);
  else narrative.renderFree();
  renderGuidance();
  renderBobo(active);
}

function renderBobo(active: Session) {
  bobo.setAttribute("aria-pressed", String(active.greetedBobo));
  narrative.renderBobo(active.greetedBobo, active.mode === "story" ? active.chapter : undefined);
}

function advanceChapter() {
  if (session?.mode !== "story" || !canAdvance(session.chapter, session.radio)) return;

  const chapter = chapters[session.chapter].next;
  const settings = chapter === "intro" ? defaultRadioSettings : session.radio;
  resetGuidance();
  if (chapter === "intro") workshopView.reset();
  const powered = chapter === "tune" || (chapter !== "intro" && session.powered);
  session = { ...session, chapter, powered, radio: settings, greetedBobo: false, noteRead: chapter !== "intro" && session.noteRead };
  renderScene(session);
  if (chapter === "tune") {
    radio.focusDial();
  } else if (chapter === "bobo") {
    bobo.focus({ preventScroll: true });
    bobo.scrollIntoView({ block: "nearest" });
  } else {
    narrative.focusChapter();
  }
}

bobo.addEventListener("click", () => {
  if (!session || bobo.hidden) return;
  session = { ...session, greetedBobo: !session.greetedBobo };
  renderBobo(session);
});
