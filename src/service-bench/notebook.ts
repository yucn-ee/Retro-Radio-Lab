import { notebookPages as pages } from "./notebook-pages";
import { mountCarrierLesson } from "./notebook-carrier";
import "./notebook.css";

const art = import.meta.glob<string>("./assets/notebook/*.png", { eager: true, query: "?url", import: "default" });

function useArt(element: HTMLElement, variable: string, file: string) {
  const image = art[`./assets/notebook/${file}.png`];
  if (image) element.style.setProperty(variable, `url("${image}")`);
}

export function mountNotebook({ openRecordingPhoto, openedNotebookPage }: {
  openRecordingPhoto?: () => void;
  openedNotebookPage?: (page: string) => void;
} = {}) {
  const reader = document.querySelector<HTMLElement>("#notebook-reader")!;
  const select = document.querySelector<HTMLSelectElement>("#notebook-topic")!;
  const topics = document.querySelector<HTMLElement>("#notebook-topics")!;
  const heading = document.querySelector<HTMLElement>("#notebook-title")!;
  const principle = document.querySelector<HTMLElement>("#notebook-principle")!;
  const tip = document.querySelector<HTMLElement>("#notebook-tip")!;
  const advanced = document.querySelector<HTMLElement>("#notebook-advanced")!;
  const details = document.querySelector<HTMLDetailsElement>("#notebook-details")!;
  const pageNumber = document.querySelector<HTMLElement>("#notebook-page-number")!;
  const previous = document.querySelector<HTMLButtonElement>("#notebook-previous")!;
  const next = document.querySelector<HTMLButtonElement>("#notebook-next")!;
  const indexMenu = reader.querySelector<HTMLDetailsElement>(".notebook-index")!;
  const waveform = reader.querySelector<HTMLElement>("#notebook-waveform")!;
  const spectrum = reader.querySelector<HTMLElement>("#notebook-spectrum")!;
  const handwriting = reader.querySelector<HTMLElement>("#notebook-handwriting")!;
  const handwrittenNote = reader.querySelector<HTMLElement>("#notebook-handwritten-note")!;
  const stickyButton = reader.querySelector<HTMLButtonElement>("#notebook-sticky-open")!;
  const sticky = reader.querySelector<HTMLDialogElement>("#notebook-sticky-reader")!;
  const equations = sticky.querySelector<HTMLElement>("#notebook-equations")!;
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
      show(index);
      heading.focus();
    });
    topics.append(button);
    return button;
  });

  function show(index: number, notify = true) {
    const page = pages[index];
    if (!page) return;
    current = index;
    const illustrated = page.id === "carrier-and-sidebands";
    reader.dataset.page = page.id;
    heading.textContent = page.title;
    principle.textContent = illustrated
      ? "Picture a steady hum with its volume rising and falling. In AM, a fast carrier does the humming. The slower sound changes its height, leaving a pair of sidebands around the carrier."
      : page.principle;
    tip.textContent = illustrated
      ? "Tune to 1080 kHz and open RF Spectrum. Find the carrier and the peaks on either side. Then switch to AM Waveform and use Compare to reveal the model envelope."
      : page.tip;
    advanced.textContent = page.advanced;
    details.open = false;
    details.hidden = illustrated;
    waveform.hidden = spectrum.hidden = handwriting.hidden = stickyButton.hidden = !illustrated;
    handwrittenNote.textContent = illustrated ? "Watch the edges of the wave. That’s where the tune is hiding." : "";
    recording.hidden = page.id !== "engineers-reference";
    indexMenu.open = false;
    sticky.close();
    pageNumber.textContent = `${index + 1} / ${pages.length}`;
    select.value = page.id;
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
    if (notify) visit();
  }

  function visit() {
    openedNotebookPage?.(pages[current].id);
  }

  select.addEventListener("change", () => show(pages.findIndex(({ id }) => select.value === id)));
  previous.addEventListener("click", () => show(current - 1));
  next.addEventListener("click", () => show(current + 1));
  show(0, false);

  return { reader, heading, visit, closeSticky: () => sticky.close(), reset: () => show(0, false) };
}
