import katex from "katex";

const equations = [
  String.raw`\begin{aligned}
    s(t) &= A_c[1 + m\cos(2\pi f_m t)] \\
         &\quad \cdot\cos(2\pi f_c t)
  \end{aligned}`,
  String.raw`\begin{aligned}
    s(t) &= A_c\cos(2\pi f_c t) \\
         &\quad + \tfrac{mA_c}{2}\cos(2\pi(f_c-f_m)t) \\
         &\quad + \tfrac{mA_c}{2}\cos(2\pi(f_c+f_m)t)
  \end{aligned}`,
] as const;

export function renderNotebookMath(sticky: HTMLElement, container: HTMLElement) {
  container.replaceChildren(...equations.map((source) => {
    const formula = document.createElement("div");
    formula.className = "notebook-equation";
    katex.render(source, formula, { displayMode: true, output: "mathml" });
    return formula;
  }));
  for (const term of sticky.querySelectorAll<HTMLElement>("[data-tex]")) {
    katex.render(term.dataset.tex!, term, { output: "mathml" });
  }
}
