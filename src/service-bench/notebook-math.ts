import katex from "katex";
import type { NotebookLesson } from "./notebook-pages";

export function renderNotebookMath(sticky: HTMLElement, container: HTMLElement, page: NotebookLesson) {
  container.replaceChildren(...page.mathematics.map((source) => {
    const formula = document.createElement("div");
    formula.className = "notebook-equation";
    katex.render(source, formula, { displayMode: true, output: "mathml" });
    return formula;
  }));
  for (const term of sticky.querySelectorAll<HTMLElement>("[data-tex]")) {
    katex.render(term.dataset.tex!, term, { output: "mathml" });
  }
}
