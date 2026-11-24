import { onBackdropClick } from "./backdrop-click";
import { getElement } from "./dom";
import { chapters, type ChapterId, type Line, type Speaker } from "./story";

const speakerNames: Record<Speaker, string> = {
  player: "Inner voice",
  bobo: "Bobo",
  host: "Moonlight Radio",
};

function renderLine(line: Line): HTMLElement {
  const block = document.createElement(line.speaker === "host" ? "blockquote" : "div");
  block.className = "line";
  const speaker = document.createElement("span");
  speaker.className = "speaker-name";
  speaker.textContent = speakerNames[line.speaker];
  const text = document.createElement("p");
  text.textContent = line.text;
  block.append(speaker, text);
  return block;
}

function subtitlePages(line: Line): Line[] {
  const pages: Line[] = [];
  let text = "";
  for (const sentence of line.text.split(/(?<=[.!?])\s+/u)) {
    if (text && text.length + sentence.length + 1 > 104) {
      pages.push({ ...line, text });
      text = "";
    }
    text = text ? `${text} ${sentence}` : sentence;
  }
  if (text) pages.push({ ...line, text });
  return pages;
}

export function mountNarrative(onAdvance: () => void) {
  const workshop = getElement("workshop");
  const reading = getElement("story-reading");
  const dialogue = getElement("dialogue");
  const sheet = getElement("dialogue-sheet");
  const toggle = getElement<HTMLButtonElement>("dialogue-toggle");
  const icon = getElement("dialogue-icon");
  const toggleLabel = getElement("dialogue-toggle-label");
  const next = getElement<HTMLButtonElement>("dialogue-next");
  const action = getElement<HTMLButtonElement>("chapter-action");
  const actionLabel = getElement("action-label");
  const free = getElement("free-narration");
  const response = getElement("bobo-response");
  const captions = document.querySelectorAll<HTMLElement>(".bobo-caption");
  const transcript = getElement<HTMLDialogElement>("transcript-reader");
  const transcriptOpen = getElement<HTMLButtonElement>("transcript-open");
  const transcriptCopy = getElement("transcript-copy");
  let pages: Line[] = [];
  let page = 0;
  let welcomeTimer: number | undefined;

  function showDialogue(open: boolean) {
    sheet.hidden = next.hidden = !open;
    action.hidden = !actionLabel.textContent || (open && page + 1 < pages.length);
    reading.toggleAttribute("data-reading", open);
    workshop.toggleAttribute("data-broadcast", open && pages[page]?.speaker === "host");
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Hide dialogue" : "Read dialogue");
    toggle.title = open ? "Hide dialogue" : "Read dialogue";
    icon.textContent = open ? "−" : "▤";
    toggleLabel.hidden = open;
  }

  function renderPage() {
    const line = pages[page];
    reading.dataset.speaker = line.speaker;
    dialogue.replaceChildren(renderLine(line));
    showDialogue(true);
    sheet.scrollTop = 0;
  }

  function continueReading() {
    if (page + 1 < pages.length) {
      page += 1;
      renderPage();
    } else {
      page = 0;
      const keyboardFocus = document.activeElement === next;
      showDialogue(false);
      if (keyboardFocus) toggle.focus();
    }
  }

  action.addEventListener("click", () => {
    onAdvance();
    if (action.hidden && !next.hidden) next.focus({ preventScroll: true });
  });
  toggle.addEventListener("click", () => {
    if (sheet.hidden) renderPage();
    else showDialogue(false);
  });
  next.addEventListener("click", continueReading);
  sheet.addEventListener("click", () => {
    if (window.getSelection()?.isCollapsed !== false) continueReading();
  });
  document.addEventListener("keydown", (event) => {
    if (event.code !== "Space" || event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey
      || workshop.hidden || sheet.hidden || document.querySelector("dialog[open]")) return;
    if (event.target instanceof Element && event.target.closest("button, input, textarea, select, a[href], [contenteditable], summary")) return;
    event.preventDefault();
    continueReading();
  });
  transcriptOpen.addEventListener("click", () => {
    transcriptCopy.scrollTop = 0;
    transcript.showModal();
  });
  onBackdropClick(transcript, () => transcript.close());

  function reset() {
    window.clearTimeout(welcomeTimer);
    free.hidden = true;
    reading.hidden = true;
    showDialogue(false);
    response.textContent = "";
    for (const caption of captions) caption.hidden = true;
  }

  return {
    reset,
    renderStory(chapter: ChapterId) {
      reset();
      reading.hidden = false;
      const entry = chapters[chapter];
      pages = entry.lines.flatMap((line) => line.speaker === "host" ? subtitlePages(line) : [line]);
      page = 0;
      const hostLines = entry.lines.filter(({ speaker }) => speaker === "host");
      if (hostLines.length) transcriptCopy.replaceChildren(...hostLines.map(renderLine));
      // The recording remains available in the epilogue until a new session begins.
      transcriptOpen.hidden = !hostLines.length && (chapter !== "ending" || !transcriptCopy.hasChildNodes());
      actionLabel.textContent = entry.action ?? "";
      renderPage();
    },
    renderFree() {
      reset();
      free.hidden = false;
      welcomeTimer = window.setTimeout(() => { free.hidden = true; }, 4800);
    },
    renderBobo(greeted: boolean, chapter?: ChapterId) {
      const reaction = chapter === "ending" ? "Bobo twitches an ear and stays curled up." : "Bobo lifts a paw and smiles.";
      response.textContent = greeted ? reaction : "";
      for (const caption of captions) {
        caption.textContent = response.textContent;
        caption.hidden = !greeted;
      }
    },
  };
}
