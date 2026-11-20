import { getElement } from "./dom";
import type { RadioSettings } from "./radio-settings";
import { chapters, getObjective, type ChapterId, type Line, type Speaker } from "./story";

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

export function mountNarrative(onAdvance: () => void) {
  const story = getElement("story-narration");
  const free = getElement("free-narration");
  const kicker = getElement("chapter-kicker");
  const title = getElement("chapter-title");
  const dialogue = getElement("dialogue");
  const objective = getElement("objective-text");
  const action = getElement<HTMLButtonElement>("chapter-action");
  const actionLabel = getElement("action-label");
  const boboResponse = getElement("bobo-response");

  action.addEventListener("click", onAdvance);

  function renderObjective(chapter: ChapterId, radio: RadioSettings, noteRead: boolean) {
    const instruction = getObjective(chapter, radio);
    const ready = instruction === undefined;
    const message = chapter === "tune" && instruction && !noteRead
      ? "Check Granddad’s note for the station."
      : instruction ?? chapters[chapter].action;
    if (objective.textContent !== message) objective.textContent = message;
    objective.classList.toggle("visually-hidden", ready);
    action.hidden = action.disabled = !ready;
  }

  return {
    renderStory(chapter: ChapterId, radio: RadioSettings, noteRead: boolean) {
      const entry = chapters[chapter];
      free.hidden = true;
      story.hidden = false;
      kicker.textContent = entry.kicker;
      title.textContent = entry.title;
      dialogue.replaceChildren(...entry.lines.filter(({ speaker }) => speaker !== "bobo").map(renderLine));
      actionLabel.textContent = entry.action;
      renderObjective(chapter, radio, noteRead);
    },
    renderFree() {
      free.hidden = false;
      story.hidden = true;
    },
    renderObjective,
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
