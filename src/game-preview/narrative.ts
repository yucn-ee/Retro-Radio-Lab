import { getElement } from "./dom";
import type { Guidance } from "./story-guidance";
import { chapters, type ChapterId, type Line, type Speaker } from "./story";

const speakerNames: Record<Speaker, string> = {
  player: "Inner voice",
  bobo: "Bobo",
  host: "Moonlight Radio · Farewell transcript",
};

function renderLine(line: Line): HTMLElement {
  const block = document.createElement(line.speaker === "host" ? "blockquote" : "div");
  block.className = "line";
  block.dataset.speaker = line.speaker;

  const speaker = document.createElement("span");
  speaker.className = "speaker-name";
  speaker.textContent = speakerNames[line.speaker];

  const text = document.createElement("p");
  text.textContent = line.text;
  block.append(speaker, text);
  return block;
}

export function mountNarrative(onAdvance: () => void, onClue: () => void) {
  const story = getElement("story-narration");
  const free = getElement("free-narration");
  const kicker = getElement("chapter-kicker");
  const title = getElement("chapter-title");
  const dialogue = getElement("dialogue");
  const controls = getElement("story-controls");
  const objective = getElement("objective-text");
  const clue = getElement("story-clue");
  const showClue = getElement<HTMLButtonElement>("show-clue");
  const action = getElement<HTMLButtonElement>("chapter-action");
  const actionLabel = getElement("action-label");
  const boboResponse = getElement("bobo-response");

  action.addEventListener("click", onAdvance);
  showClue.addEventListener("click", onClue);

  function renderGuidance(guidance: Guidance | undefined) {
    controls.hidden = !guidance;
    const objectiveText = guidance?.objective ?? "";
    const clueText = guidance?.clue ?? "";
    if (objective.textContent !== objectiveText) objective.textContent = objectiveText;
    if (clue.textContent !== clueText) clue.textContent = clueText;
    const hadFocus = document.activeElement === showClue;
    showClue.hidden = !guidance?.canReveal;
    showClue.textContent = clueText ? "Show another clue" : "Show a clue";
    if (showClue.hidden && hadFocus && clueText) clue.focus();
  }

  return {
    renderStory(chapter: ChapterId) {
      const entry = chapters[chapter];
      free.hidden = true;
      story.hidden = false;
      kicker.textContent = entry.kicker;
      title.textContent = entry.title;
      dialogue.replaceChildren(...entry.lines.filter(({ speaker }) => speaker !== "bobo").map(renderLine));
      actionLabel.textContent = entry.action ?? "";
      action.hidden = !entry.action;
    },
    renderFree() {
      free.hidden = false;
      story.hidden = true;
      action.hidden = true;
    },
    renderGuidance,
    renderBobo(greeted: boolean, chapter?: ChapterId) {
      const idle = chapter && chapters[chapter].lines.find(({ speaker }) => speaker === "bobo");
      const reaction = chapter === "ending" ? "Bobo twitches an ear and stays curled up." : "Bobo looks up and blinks slowly.";
      const text = greeted ? reaction : idle?.text;
      boboResponse.replaceChildren(...(text ? [renderLine({ speaker: "bobo", text })] : []));
    },
    focusChapter() {
      title.focus();
    },
  };
}
