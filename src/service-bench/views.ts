import { onBackdropClick } from "../game-preview/backdrop-click";
import { getElement } from "../game-preview/dom";
import { applyAssetLayout } from "./asset-layout";
import { mountNotebook } from "./notebook";
import type { PageTurnDirection } from "./notebook-turn";

const viewNames = ["radio", "analyzer", "notebook"] as const;
type ViewName = typeof viewNames[number];

export function mountBenchViews(onLayoutChange: (compactFace: boolean) => void, options?: {
  openRecordingPhoto: () => void;
  openedNotebookPage: (page: string) => void;
  selectedTab: (tab: ViewName) => void;
  closedNotebook?: () => void;
  playPageTurnSound?: (direction: PageTurnDirection) => void;
}) {
  const bench = getElement("service-bench");
  const tabList = bench.querySelector<HTMLElement>(".bench-tabs")!;
  const shortcuts = bench.querySelector<HTMLElement>(".tuning-shortcuts")!;
  const tabs = viewNames.map((name) => getElement<HTMLButtonElement>(`tab-${name}`));
  const panels = viewNames.map((name) => getElement(`${name}-panel`));
  const notebookButton = getElement<HTMLButtonElement>("notebook-open");
  const debug = getElement<HTMLDetailsElement>("bench-debug");
  const caseNote = getElement<HTMLDialogElement>("note-reader");
  const noteShortcut = getElement("recall-note");
  const caseNoteButton = getElement("case-note-open");
  const dialog = getElement<HTMLDialogElement>("notebook-dialog");
  const notebook = mountNotebook(options);
  const compact = window.matchMedia("(max-width: 1199px)");
  const compactFace = window.matchMedia("(max-width: 680px)");
  let active: ViewName = "radio";
  let switchingNotebook = false;
  let reading = false;
  function closeReading() {
    if (!reading) return;
    reading = false;
    notebook.cancelTurn();
    options?.closedNotebook?.();
  }
  function visit() { reading = true; notebook.visit(); }
  function closeNotebook() {
    notebook.closeSticky();
    if (dialog.open) dialog.close();
    if (compact.matches && active === "notebook") selectTab("radio", true);
    closeReading();
  }
  onBackdropClick(dialog, closeNotebook);
  notebook.reader.querySelector<HTMLFormElement>(".notebook-heading form")!.addEventListener("submit", (event) => {
    event.preventDefault(); closeNotebook();
  });
  notebook.reader.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && compact.matches && !notebook.reader.querySelector("dialog[open]")) {
      event.preventDefault(); event.stopPropagation(); closeNotebook();
    }
  });

  function selectTab(name: ViewName, focusTab = false) {
    if (active === "notebook" && name !== "notebook") closeReading();
    active = name;
    viewNames.forEach((view, index) => {
      const selected = active === view;
      tabs[index].tabIndex = selected ? 0 : -1;
      tabs[index].setAttribute("aria-selected", String(selected));
      panels[index].hidden = !selected;
      if (selected && focusTab) tabs[index].focus();
    });
  }

  function pickTab(name: ViewName, focus = false) {
    const openingNotebook = active !== "notebook" && name === "notebook";
    selectTab(name, focus);
    if (openingNotebook) visit();
    options?.selectedTab(name);
  }

  function layoutFaces() {
    bench.toggleAttribute("data-compact-face", compactFace.matches);
    applyAssetLayout(compactFace.matches);
    onLayoutChange(compactFace.matches);
  }

  function layout() {
    const wasNotebookOpen = dialog.open;
    const previousFocus = document.activeElement;
    const isMovingNotebook = compact.matches === (notebook.reader.parentElement === dialog);
    if (isMovingNotebook) {
      notebook.cancelTurn();
      notebook.closeSticky();
    }
    bench.toggleAttribute("data-compact", compact.matches);
    tabList.hidden = shortcuts.hidden = !compact.matches;
    noteShortcut.hidden = compact.matches;
    const notebookPanel = panels[viewNames.indexOf("notebook")];

    if (compact.matches) {
      if (wasNotebookOpen) {
        active = "notebook";
        dialog.close();
      }
      notebookPanel.append(notebook.reader);
      notebookButton.removeAttribute("aria-haspopup");
      notebookButton.setAttribute("aria-controls", notebookPanel.id);
      panels.forEach((panel, index) => {
        panel.setAttribute("role", "tabpanel");
        panel.setAttribute("aria-labelledby", tabs[index].id);
        panel.tabIndex = 0;
      });
      selectTab(active);
      if (wasNotebookOpen) notebook.heading.focus();
      else if (previousFocus === noteShortcut) tabs[viewNames.indexOf("notebook")].focus();
    } else {
      const readingNotebook = reading || notebookPanel.contains(previousFocus);
      dialog.append(notebook.reader);
      notebookButton.setAttribute("aria-haspopup", "dialog");
      notebookButton.setAttribute("aria-controls", dialog.id);
      panels.forEach((panel, index) => {
        panel.removeAttribute("role");
        panel.removeAttribute("aria-labelledby");
        panel.removeAttribute("tabindex");
        panel.hidden = viewNames[index] === "notebook";
      });
      if (readingNotebook) {
        dialog.showModal();
        notebook.heading.focus();
      } else if (tabList.contains(previousFocus)) notebookButton.focus();
    }
    layoutFaces();
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => pickTab(viewNames[index]));
    tab.addEventListener("keydown", (event) => {
      let next = index;
      if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") next = (index + tabs.length - 1) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      else return;
      event.preventDefault();
      pickTab(viewNames[next], true);
    });
  });

  function openNotebook() {
    caseNote.close();
    if (compact.matches) selectTab("notebook");
    else dialog.showModal();
    notebook.heading.focus();
    visit();
  }

  notebookButton.addEventListener("click", openNotebook);
  caseNoteButton.addEventListener("click", () => {
    switchingNotebook = dialog.open;
    if (switchingNotebook) dialog.close();
    noteShortcut.click();
  });
  dialog.addEventListener("close", () => {
    if (!dialog.open && !(compact.matches && active === "notebook")) closeReading();
    if (switchingNotebook) {
      switchingNotebook = false;
    } else if (!compact.matches && !caseNote.open) {
      noteShortcut.focus({ preventScroll: true });
    }
  });
  debug.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !debug.open) return;
    debug.open = false;
    debug.querySelector("summary")?.focus();
  });
  compact.addEventListener("change", layout);
  compactFace.addEventListener("change", layoutFaces);
  layout();

  return {
    setNotebookUnlocked: notebook.setUnlocked,
    setDeskNoteAvailable(available: boolean) { caseNoteButton.hidden = !available; },
    closeReaders() {
      notebook.closeSticky(); dialog.close();
      if (active === "notebook") selectTab("analyzer");
      closeReading();
    },
    selectTab(name: ViewName) { if (compact.matches) selectTab(name); },
    reset() {
      dialog.close();
      closeReading();
      notebook.reset();
      active = "radio";
      layout();
    },
  };
}
