import { notebookPages as pages, notebookReferences, type NotebookLesson } from "./notebook-pages";
import { paintNotebookDiagrams } from "./notebook-diagrams";
import { mountCarrierLesson } from "./notebook-carrier";
import { mountNotebookTurn, type PageTurnDirection } from "./notebook-turn";
import { onBackdropClick } from "../game-preview/backdrop-click";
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
  const freeMode = !openRecordingPhoto && new URLSearchParams(location.search).get("mode") === "free";
  const reader = document.querySelector<HTMLElement>("#notebook-reader")!;
  const select = document.querySelector<HTMLSelectElement>("#notebook-topic")!;
  const topics = document.querySelector<HTMLElement>("#notebook-topics")!;
  const heading = document.querySelector<HTMLElement>("#notebook-title")!;
  const details = document.querySelector<HTMLDetailsElement>("#notebook-details")!;
  const pageNumber = document.querySelector<HTMLElement>("#notebook-page-number")!;
  const previous = document.querySelector<HTMLButtonElement>("#notebook-previous")!;
  const next = document.querySelector<HTMLButtonElement>("#notebook-next")!;
  const indexMenu = reader.querySelector<HTMLDetailsElement>(".notebook-index")!;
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

  useArt(reader, "--notebook-spread-art", "notebook-open-spread");
  useArt(reader, "--notebook-page-art", "notebook-single-page");
  useArt(reader, "--notebook-sticky-art", "notebook-sticky-note");
  let renderMath: typeof import("./notebook-math").renderNotebookMath | undefined;
  onBackdropClick(sticky, () => sticky.close());
  stickyButton.addEventListener("click", () => {
    if (sticky.open) return;
    sticky.showModal();
    const lesson = pages[current];
    equations.textContent = "Loading formulas…";
    void import("./notebook-math").then((module) => {
      renderMath = module.renderNotebookMath;
      if (sticky.open && pages[current] === lesson) renderMath(sticky, equations, lesson);
    }).catch(() => {
      if (pages[current] === lesson) equations.textContent = "The formulas are unavailable. The diagrams and explanations are still available.";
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
  let unlocked: ReadonlySet<string> | undefined;
  const allowed = (index: number) => pages[index] && (!unlocked || unlocked.has(pages[index].id));
  function adjacent(offset: 1 | -1) {
    let index = current + offset;
    while (pages[index] && !allowed(index)) index += offset;
    return index;
  }
  function updateNavigation() {
    previous.disabled = !pages[adjacent(-1)];
    next.disabled = !pages[adjacent(1)];
  }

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
    content("notebook-title").textContent = page.title;
    content("notebook-principle").textContent = page.principle;
    content("notebook-tip").textContent = page.tip;
    content("notebook-details").hidden = true;
    for (const id of ["notebook-waveform", "notebook-spectrum", "notebook-handwriting", "notebook-sticky-open"]) {
      content(id).hidden = false;
    }
    content("notebook-handwritten-note").textContent = page.note;
    if (page.id === "carrier-and-sidebands") mountCarrierLesson(content("notebook-waveform"), content("notebook-spectrum"));
    else paintNotebookDiagrams(page.id, content("notebook-waveform"), content("notebook-spectrum"));
    // Free Mode unlocks every page, so the story photograph stays hidden there (no ending spoiler).
    destination.querySelector<HTMLElement>(".notebook-recording-photo")!.hidden = page.id !== "engineers-reference" || freeMode;
  }

  function paintSticky(page: NotebookLesson) {
    sticky.querySelector("#notebook-sticky-title")!.textContent = page.title;
    sticky.querySelector("#notebook-in-radio-copy")!.textContent = page.inRadio;
    const symbols = sticky.querySelector(".notebook-symbols")!;
    symbols.replaceChildren(...page.symbols.map(({ tex, meaning }) => {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      term.dataset.tex = tex;
      const description = document.createElement("dd");
      description.textContent = meaning;
      row.append(term, description);
      return row;
    }));
    sticky.querySelector("#notebook-references")!.replaceChildren(...page.references.map((key) => {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = notebookReferences[key].url;
      link.textContent = notebookReferences[key].title;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      item.append(link);
      return item;
    }));
    equations.replaceChildren();
    if (renderMath) renderMath(sticky, equations, page);
  }

  function show(index: number, notify = true) {
    const changed = current !== index;
    current = index;
    reader.dataset.page = pages[index].id;
    paintSpread(spread, index);
    spread.scrollTop = 0;
    for (const leaf of spread.querySelectorAll<HTMLElement>(".notebook-leaf")) leaf.scrollTop = 0;
    paintSticky(pages[index]);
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
    updateNavigation();
    if (focusWasPrevious && previous.disabled) next.focus();
    if (focusWasNext && next.disabled) previous.focus();
    if (notify && changed) visit();
  }

  function visit() {
    openedNotebookPage?.(pages[current].id);
  }

  function jumpTo(index: number) {
    if (!allowed(index)) return;
    turn.cancel();
    if (index === current) indexMenu.open = false;
    else if (pages[index]) show(index);
  }

  function turnBy(offset: 1 | -1) {
    const index = adjacent(offset);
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
    setUnlocked(ids: readonly string[]) {
      if (unlocked && ids.length === unlocked.size && ids.every((id) => unlocked!.has(id))) return;
      unlocked = new Set(ids);
      for (let i = 0; i < pages.length; i++) {
        topicButtons[i].disabled = select.options[i].disabled = !allowed(i);
        topicButtons[i].textContent = select.options[i].textContent = pages[i].title + (allowed(i) ? "" : " · Locked");
      }
      const first = pages.findIndex((_, index) => allowed(index));
      spread.hidden = first === -1;
      if (!allowed(current)) {
        turn.cancel();
        if (first !== -1) show(first, false);
        else previous.disabled = next.disabled = true;
      } else updateNavigation();
    },
    reset() { turn.cancel(); show(0, false); },
  };
}
