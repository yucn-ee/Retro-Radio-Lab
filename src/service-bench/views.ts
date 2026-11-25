import { getElement } from "../game-preview/dom";
import { applyAssetLayout, type DeskLayout } from "./asset-layout";
import { mountNotebook } from "./notebook";

const viewNames = ["radio", "analyzer", "notebook"] as const;
type ViewName = typeof viewNames[number];

export function mountBenchViews(onLayoutChange: () => void) {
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
  const layoutInputs = document.querySelectorAll<HTMLInputElement>('input[name="desk-layout"]');
  const dialog = getElement<HTMLDialogElement>("notebook-dialog");
  const notebook = mountNotebook();
  const compact = window.matchMedia("(max-width: 1199px)");
  const compactFace = window.matchMedia("(max-width: 680px)");
  let active: ViewName = "radio";
  let deskLayout: DeskLayout = new URL(location.href).searchParams.get("layout") === "b" ? "b" : "a";
  let switchingNotebook = false;

  function selectTab(name: ViewName, focusTab = false) {
    active = name;
    viewNames.forEach((view, index) => {
      const selected = active === view;
      tabs[index].tabIndex = selected ? 0 : -1;
      tabs[index].setAttribute("aria-selected", String(selected));
      panels[index].hidden = !selected;
      if (selected && focusTab) tabs[index].focus();
    });
  }

  function layoutFaces() {
    bench.toggleAttribute("data-compact-face", compactFace.matches);
    applyAssetLayout(compactFace.matches, deskLayout);
    onLayoutChange();
  }

  function layout() {
    const wasNotebookOpen = dialog.open;
    const previousFocus = document.activeElement;
    bench.toggleAttribute("data-compact", compact.matches);
    tabList.hidden = shortcuts.hidden = !compact.matches;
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
    } else {
      const readingNotebook = notebookPanel.contains(previousFocus);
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
    tab.addEventListener("click", () => selectTab(viewNames[index]));
    tab.addEventListener("keydown", (event) => {
      let next = index;
      if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") next = (index + tabs.length - 1) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      else return;
      event.preventDefault();
      selectTab(viewNames[next], true);
    });
  });

  notebookButton.addEventListener("click", () => {
    caseNote.close();
    if (compact.matches) selectTab("notebook");
    else dialog.showModal();
    notebook.heading.focus();
  });
  caseNoteButton.addEventListener("click", () => {
    switchingNotebook = dialog.open;
    if (switchingNotebook) dialog.close();
    noteShortcut.click();
  });
  dialog.addEventListener("close", () => {
    if (switchingNotebook) {
      switchingNotebook = false;
    } else if (!compact.matches && !caseNote.open) {
      noteShortcut.focus({ preventScroll: true });
    }
  });
  for (const input of layoutInputs) {
    input.checked = input.value === deskLayout;
    input.addEventListener("change", () => {
      deskLayout = input.value === "b" ? "b" : "a";
      const url = new URL(location.href);
      url.searchParams.set("layout", deskLayout);
      history.replaceState(null, "", url);
      layoutFaces();
    });
  }
  debug.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !debug.open) return;
    debug.open = false;
    debug.querySelector("summary")?.focus();
  });
  compact.addEventListener("change", layout);
  compactFace.addEventListener("change", layoutFaces);
  layout();
}
