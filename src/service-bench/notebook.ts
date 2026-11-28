import { notebookPages as pages } from "./notebook-pages";
import { mountCarrierLesson } from "./notebook-carrier";
import { mountNotebookTurn, type PageTurnDirection } from "./notebook-turn";
import "./notebook.css";
import "./notebook-turn.css";

const art = import.meta.glob<string>("./assets/notebook/*.png", { eager: true, query: "?url", import: "default" });

function useArt(element: HTMLElement, variable: string, file: string) {
  const image = art[`./assets/notebook/${file}.png`];
  if (image) element.style.setProperty(variable, `url("${image}")`);
}

export function mountNotebook({ openRecordingPhoto, openedNotebookPage, playPageTurnSound }: {
  openRecordingPhoto?: () => void;
  openedNotebookPage?: (page: string) => void;
  playPageTurnSound?: (direction: PageTurnDirection) => void;
} = {}) {
  const reader = document.querySelector<HTMLElement>("#notebook-reader")!;
  const select = document.querySelector<HTMLSelectElement>("#notebook-topic")!;
  const topics = document.querySelector<HTMLElement>("#notebook-topics")!;
  const heading = document.querySelector<HTMLElement>("#notebook-title")!;
  const details = document.querySelector<HTMLDetailsElement>("#notebook-details")!;
  const pageNumber = document.querySelector<HTMLElement>("#notebook-page-number")!;
  const previous = document.querySelector<HTMLButtonElement>("#notebook-previous")!;
  const next = document.querySelector<HTMLButtonElement>("#notebook-next")!;
  const indexMenu = reader.querySelector<HTMLDetailsElement>(".notebook-index")!;
  const waveform = reader.querySelector<HTMLElement>("#notebook-waveform")!;
  const spectrum = reader.querySelector<HTMLElement>("#notebook-spectrum")!;
  const stickyButton = reader.querySelector<HTMLButtonElement>("#notebook-sticky-open")!;
  const sticky = reader.querySelector<HTMLDialogElement>("#notebook-sticky-reader")!;
  const equations = sticky.querySelector<HTMLElement>("#notebook-equations")!;
  const stage = reader.querySelector<HTMLElement>(".notebook-turn-stage")!;
  const spread = stage.querySelector<HTMLElement>(".notebook-spread")!;
  const turn = mountNotebookTurn(stage, spread, (turning) => {
    for (const control of [previous, next]) {
      if (turning) control.setAttribute("aria-disabled", "true");
      else control.removeAttribute("aria-disabled");
    }
  });
  mountCarrierLesson(waveform, spectrum);
  useArt(reader, "--notebook-spread-art", "notebook-open-spread");
  useArt(reader, "--notebook-page-art", "notebook-single-page");
  useArt(reader, "--notebook-sticky-art", "notebook-sticky-note");
  let math: Promise<void> | undefined;
  stickyButton.addEventListener("click", () => {
    if (sticky.open) return;
    sticky.showModal();
    math ??= import("./notebook-math").then(({ renderNotebookMath }) => {
      renderNotebookMath(sticky, equations);
    }).catch(() => {
      equations.textContent = "The formulas are unavailable. The diagrams and explanations are still available.";
      math = undefined;
    });
  });
  const recording = document.createElement("button");
  recording.type = "button";
  recording.className = "ui-button";
  recording.classList.add("notebook-recording-photo");
  recording.setAttribute("aria-haspopup", "dialog");
  recording.textContent = "View Granddad’s recording photograph";
  details.after(recording);
  let player: Promise<ReturnType<typeof import("../storybook/player").mountStorybook>> | undefined;
  recording.addEventListener("click", async () => {
    if (openRecordingPhoto) return openRecordingPhoto();
    player ??= import("../storybook/player").then(({ mountStorybook }) => mountStorybook());
    await (await player).openRecordingPhoto();
  });
  let current = 0;

  const topicButtons = pages.map((page, index) => {
    select.add(new Option(page.title, page.id));
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = page.title;
    button.addEventListener("click", () => {
      jumpTo(index);
      heading.focus();
    });
    topics.append(button);
    return button;
  });

  function paintSpread(destination: HTMLElement, index: number) {
    const page = pages[index];
    function content(id: string) { return destination.querySelector<HTMLElement>(`#${id}`)!; }
    const illustrated = page.id === "carrier-and-sidebands";
    content("notebook-title").textContent = page.title;
    content("notebook-principle").textContent = illustrated
      ? "Picture a steady hum with its volume rising and falling. In AM, a fast carrier does the humming. The slower sound changes its height, leaving a pair of sidebands around the carrier."
      : page.principle;
    content("notebook-tip").textContent = illustrated
      ? "Tune to 1080 kHz and open RF Spectrum. Find the carrier and the peaks on either side. Then switch to AM Waveform and use Compare to reveal the model envelope."
      : page.tip;
    content("notebook-advanced").textContent = page.advanced;
    const note = content("notebook-details") as HTMLDetailsElement;
    note.open = false;
    note.hidden = illustrated;
    for (const id of ["notebook-waveform", "notebook-spectrum", "notebook-handwriting", "notebook-sticky-open"]) {
      content(id).hidden = !illustrated;
    }
    content("notebook-handwritten-note").textContent = illustrated ? "Watch the edges of the wave. That’s where the tune is hiding." : "";
    destination.querySelector<HTMLElement>(".notebook-recording-photo")!.hidden = page.id !== "engineers-reference";
  }

  function show(index: number, notify = true) {
    const changed = current !== index;
    current = index;
    reader.dataset.page = pages[index].id;
    paintSpread(spread, index);
    indexMenu.open = false;
    sticky.close();
    pageNumber.textContent = `${index + 1} / ${pages.length}`;
    select.value = pages[index].id;
    for (let i = 0; i < topicButtons.length; i += 1) {
      if (i === index) topicButtons[i].setAttribute("aria-current", "page");
      else topicButtons[i].removeAttribute("aria-current");
    }
    const focusWasPrevious = document.activeElement === previous;
    const focusWasNext = document.activeElement === next;
    previous.disabled = index === 0;
    next.disabled = index === pages.length - 1;
    if (focusWasPrevious && previous.disabled) next.focus();
    if (focusWasNext && next.disabled) previous.focus();
    if (notify && changed) visit();
  }

  function visit() {
    openedNotebookPage?.(pages[current].id);
  }

  function jumpTo(index: number) {
    turn.cancel();
    if (index === current) indexMenu.open = false;
    else if (pages[index]) show(index);
  }

  function turnBy(offset: 1 | -1) {
    const index = current + offset;
    if (turn.turning || !pages[index] || sticky.open) return;
    const incoming = spread.cloneNode(true) as HTMLElement;
    paintSpread(incoming, index);
    indexMenu.open = false;
    const direction = offset > 0 ? "forward" : "backward";
    if (turn.start(incoming, direction, () => show(index))) playPageTurnSound?.(direction);
  }

  select.addEventListener("change", () => jumpTo(pages.findIndex(({ id }) => select.value === id)));
  previous.addEventListener("click", () => turnBy(-1));
  next.addEventListener("click", () => turnBy(1));
  reader.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    if (event.defaultPrevented || event.repeat || event.altKey || event.ctrlKey || event.metaKey || sticky.open || indexMenu.open) return;
    if (event.target instanceof Element && event.target.closest("input, select, summary, a, textarea, [contenteditable]")) return;
    event.preventDefault();
    turnBy(event.key === "ArrowRight" ? 1 : -1);
  });
  show(0, false);

  return {
    reader, heading, visit, closeSticky: () => sticky.close(), cancelTurn: turn.cancel,
    reset() { turn.cancel(); show(0, false); },
  };
}
