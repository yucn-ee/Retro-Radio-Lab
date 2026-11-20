import { getElement } from "./dom";
import { mountModeSelection, type Mode } from "./mode";
import { mountNarrative } from "./narrative";
import { mountRadio } from "./radio";
import { defaultRadioSettings, type RadioSettings } from "./radio-settings";
import { canAdvance, chapters, type ChapterId } from "./story";
import "./styles.css";

type Session = {
  readonly radio: RadioSettings;
  readonly greetedBobo: boolean;
} & ({ readonly mode: "story"; readonly chapter: ChapterId } | { readonly mode: "free" });

const workshop = getElement("workshop");
const bobo = getElement<HTMLButtonElement>("bobo");
let session: Session | undefined;

const modeSelection = mountModeSelection(enterMode);
const narrative = mountNarrative(advanceChapter);
const radio = mountRadio((settings) => {
  if (!session) return;

  session = { ...session, radio: { ...session.radio, ...settings } };
  radio.render(session.radio, true);
  if (session.mode === "story") narrative.renderObjective(session.chapter, session.radio);
});

function enterMode(mode: Mode | undefined) {
  radio.finishTurn();
  const initial = { radio: defaultRadioSettings, greetedBobo: false } as const;
  switch (mode) {
    case "story":
      session = { ...initial, mode, chapter: "intro" };
      break;
    case "free":
      session = { ...initial, mode };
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
  radio.render(active.radio, chapter !== "intro");
  renderBobo(active);

  if (chapter) narrative.renderStory(chapter, active.radio);
  else narrative.renderFree();
}

function renderBobo(active: Session) {
  bobo.setAttribute("aria-pressed", String(active.greetedBobo));
  narrative.renderBobo(active.greetedBobo, active.mode === "story" ? active.chapter : undefined);
}

function advanceChapter() {
  if (session?.mode !== "story" || !canAdvance(session.chapter, session.radio)) return;

  const chapter = chapters[session.chapter].next;
  const settings = chapter === "intro" ? defaultRadioSettings : session.radio;
  session = { ...session, chapter, radio: settings, greetedBobo: false };
  renderScene(session);
  narrative.focusChapter();
}

bobo.addEventListener("click", () => {
  if (!session || bobo.hidden) return;
  session = { ...session, greetedBobo: !session.greetedBobo };
  renderBobo(session);
});
