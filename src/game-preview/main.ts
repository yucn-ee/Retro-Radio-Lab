import { mountBobo } from "./bobo";
import { mountDeskNote } from "./desk-note";
import { getElement } from "./dom";
import { mountIllustrations } from "./illustrations";
import { mountModeSelection, type Mode } from "./mode";
import { mountNarrative } from "./narrative";
import { mountObjectiveHud } from "./objective-hud";
import { mountPrologue } from "./prologue";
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
  readonly noteRead: boolean;
} & ({ readonly mode: "story"; readonly chapter: ChapterId } | { readonly mode: "free" });

const workshop = getElement("workshop");
const powerSwitch = getElement<HTMLButtonElement>("receiver-power");
const farewell = getElement<HTMLButtonElement>("read-farewell");
const noteReader = getElement<HTMLDialogElement>("note-reader");
let session: Session | undefined;
let clueLevel = 0;
let attempts = 0;
let clueTimer: number | undefined;
let idleNoteHint = false;

const modeSelection = mountModeSelection(enterMode);
const prologue = mountPrologue();
const narrative = mountNarrative(advanceChapter);
const objective = mountObjectiveHud(revealClue);
const bobo = mountBobo((greeted) => {
  if (session) narrative.renderBobo(greeted, session.mode === "story" ? session.chapter : undefined);
});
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
powerSwitch.addEventListener("click", (event) => {
  if (!session) return;
  if (session.mode === "story" && session.chapter === "intro") {
    advanceChapter();
    if (event.detail === 0) radio.focusDial();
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
  if (canRevealClue()) {
    clueTimer = window.setTimeout(() => {
      idleNoteHint = true;
      revealClue();
    }, idleClueDelayMs);
  }
}

function resetGuidance() {
  window.clearTimeout(clueTimer);
  clueLevel = 0;
  attempts = 0;
  idleNoteHint = false;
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
  objective.render(guidance);
  workshop.dataset.objective = guidance?.target ?? "";
  workshopView.setNoteDiscovered(session?.noteRead ?? false);
  const lookingForNote = active?.chapter === "tune" && !active.noteRead;
  workshop.dataset.noteCue = lookingForNote ? (idleNoteHint ? "hint" : "subtle") : "";

  // A player who tuned with Narrow already selected can read the farewell at the set.
  farewell.hidden = active?.chapter !== "bobo" || !active.powered || !canAdvance(active.chapter, active.radio);
  scheduleClue();
}

// The mode menu is the public entry (index.html on GitHub Pages). Story Mode opens the formal game;
// Free Mode opens the real-DSP Service Bench without story gating. Relative URLs keep the Pages base.
// `?preview=1` keeps the original prototype workshop for reference.
const prototype = new URLSearchParams(location.search).has("preview");
const modeTargets: Record<Mode, string> = { story: "./game.html", free: "./service-bench.html?mode=free" };

function enterMode(mode: Mode | undefined) {
  if (mode && !prototype) { location.assign(modeTargets[mode]); return; }
  resetGuidance();
  workshopView.reset();
  const initial = { radio: defaultRadioSettings, noteRead: false } as const;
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

  modeSelection.show(mode);
  if (session?.mode === "story" && prologue.showOnce(() => {
    if (session?.mode === "story") renderScene(session);
  })) return;

  if (session) renderScene(session);
  else {
    objective.enterChapter(undefined);
    narrative.reset();
    bobo.show(undefined);
  }
}

function renderScene(active: Session, completedObjective = false) {
  const chapter = active.mode === "story" ? active.chapter : undefined;
  workshop.dataset.chapter = chapter ?? "free";
  radio.render(active.radio, active.powered);
  objective.enterChapter(chapter, completedObjective);

  if (chapter) narrative.renderStory(chapter);
  else narrative.renderFree();
  renderGuidance();
  narrative.renderBobo(false, chapter);
  bobo.show(chapter ?? "free");
}

function advanceChapter() {
  if (session?.mode !== "story" || !canAdvance(session.chapter, session.radio)) return;

  const chapter = chapters[session.chapter].next;
  const settings = chapter === "intro" ? defaultRadioSettings : session.radio;
  resetGuidance();
  if (chapter === "intro") workshopView.reset();
  const powered = chapter === "tune" || (chapter !== "intro" && session.powered);
  session = { ...session, chapter, powered, radio: settings, noteRead: chapter !== "intro" && session.noteRead };
  renderScene(session, chapter === "tune" || chapter === "bobo" || chapter === "broadcast");
}
