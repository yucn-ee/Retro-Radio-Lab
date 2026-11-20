import { getElement } from "./dom";
import { mountRadio } from "./radio";
import { advanceStory, bandwidths, canAdvance, chapters, dial, startGame } from "./story";
import "./styles.css";

const game = getElement("game-preview");
const progress = getElement("chapter-progress");
const count = getElement("chapter-count");
const kicker = getElement("chapter-kicker");
const title = getElement("chapter-title");
const text = getElement("chapter-text");
const transcript = getElement("transcript");
const transcriptLine = getElement("transcript-line");
const objective = getElement("objective");
const objectiveText = getElement("objective-text");
const action = getElement<HTMLButtonElement>("chapter-action");
const actionLabel = getElement("action-label");
const bobo = getElement<HTMLButtonElement>("bobo");
const boboResponse = getElement("bobo-response");

const chapterMarkers = chapters.map((chapter) => {
  const marker = document.createElement("li");
  marker.textContent = chapter.name;
  progress.append(marker);
  return marker;
});

let state = startGame();
const radio = mountRadio((settings) => {
  state = { ...state, radio: { ...state.radio, ...settings } };
  radio.render(state.radio, true);
  renderObjective();
});

function renderObjective() {
  const chapter = chapters.find((entry) => entry.id === state.chapter)!;
  const ready = canAdvance(state);
  const hint = "instruction" in chapter ? chapter.instruction : "";
  let message = hint;
  if (ready && state.chapter === "tune") {
    message = `${dial.station} kHz selected. Follow the signal to search the workshop.`;
  }
  if (ready && state.chapter === "bobo") {
    message = `Narrow (${bandwidths.narrow} kHz) selected. The farewell transcript is ready.`;
  }
  if (objectiveText.textContent !== message) objectiveText.textContent = message;
  objective.hidden = !hint;
  action.disabled = !ready;
}

function renderChapter() {
  const index = chapters.findIndex((chapter) => chapter.id === state.chapter);
  const chapter = chapters[index];

  game.dataset.chapter = chapter.id;
  count.textContent = `${index + 1} / ${chapters.length}`;
  chapterMarkers.forEach((marker, position) => {
    marker.dataset.visited = String(position < index);
    if (position === index) marker.setAttribute("aria-current", "step");
    else marker.removeAttribute("aria-current");
  });

  kicker.textContent = chapter.kicker;
  title.textContent = chapter.title;
  text.textContent = chapter.text;
  transcript.hidden = !("transcript" in chapter);
  transcriptLine.textContent = "transcript" in chapter ? chapter.transcript : "";

  bobo.hidden = chapter.id === "intro" || chapter.id === "tune";
  renderBobo();
  radio.render(state.radio, chapter.id !== "intro");
  actionLabel.textContent = chapter.action;
  renderObjective();
}

function renderBobo() {
  bobo.setAttribute("aria-pressed", String(state.greetedBobo));
  boboResponse.hidden = !state.greetedBobo;
  boboResponse.textContent = state.greetedBobo
    ? "Bobo tips their head toward you and inches closer to the warm light."
    : "";
}

action.addEventListener("click", () => {
  const next = advanceStory(state);
  if (next === state) return;
  state = next;
  renderChapter();
  title.focus();
});

bobo.addEventListener("click", () => {
  state = { ...state, greetedBobo: !state.greetedBobo };
  renderBobo();
});

renderChapter();
