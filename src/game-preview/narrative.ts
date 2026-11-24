import { getElement } from "./dom";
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

export function mountNarrative(onAdvance: () => void) {
  const free = getElement("free-narration");
  const dialogue = getElement("dialogue");
  const dialogueSheet = getElement("dialogue-sheet");
  const dialogueToggle = getElement<HTMLButtonElement>("dialogue-toggle");
  const action = getElement<HTMLButtonElement>("chapter-action");
  const actionLabel = getElement("action-label");
  const boboResponse = getElement("bobo-response");
  const transcript = getElement<HTMLDialogElement>("transcript-reader");
  const transcriptOpen = getElement<HTMLButtonElement>("transcript-open");
  const transcriptCopy = getElement("transcript-copy");

  function showDialogue(open: boolean) {
    dialogueSheet.hidden = !open;
    dialogueToggle.setAttribute("aria-expanded", String(open));
    dialogueToggle.textContent = open ? "Hide dialogue" : "Read dialogue";
  }

  action.addEventListener("click", onAdvance);
  dialogueToggle.addEventListener("click", () => showDialogue(dialogueSheet.hidden));
  transcriptOpen.addEventListener("click", () => {
    transcriptCopy.scrollTop = 0;
    transcript.showModal();
  });

  return {
    renderStory(chapter: ChapterId) {
      const entry = chapters[chapter];
      free.hidden = true;
      dialogue.replaceChildren(...entry.lines.filter(({ speaker }) => speaker === "player").map(renderLine));
      const hostLines = entry.lines.filter(({ speaker }) => speaker === "host");
      transcriptCopy.replaceChildren(...hostLines.map(renderLine));
      transcriptOpen.hidden = hostLines.length === 0;
      actionLabel.textContent = entry.action ?? "";
      action.hidden = !entry.action;
      showDialogue(true);
    },
    renderFree() {
      free.hidden = false;
      action.hidden = transcriptOpen.hidden = true;
      dialogue.replaceChildren();
      showDialogue(false);
    },
    renderBobo(greeted: boolean, chapter?: ChapterId) {
      const idle = chapter && chapters[chapter].lines.find(({ speaker }) => speaker === "bobo");
      const reaction = chapter === "ending" ? "Bobo twitches an ear and stays curled up." : "Bobo lifts a paw and smiles.";
      const text = greeted ? reaction : idle?.text;
      boboResponse.replaceChildren(...(text ? [renderLine({ speaker: "bobo", text })] : []));
      if (greeted) showDialogue(true);
    },
  };
}
