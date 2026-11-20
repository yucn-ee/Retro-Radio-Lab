import { getElement } from "./dom";

type View = "workshop" | "radio";

export function mountWorkshop(finishTurn: () => void) {
  const workshop = getElement("workshop");
  const radio = getElement("radio");
  const panel = getElement("radio-panel");
  const inspect = getElement<HTMLButtonElement>("inspect-radio");
  const back = getElement<HTMLButtonElement>("return-workshop");
  const deskNote = getElement("desk-note");
  const recallNote = getElement("recall-note");
  const radioTitle = getElement("radio-title");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let cameraMove: Animation | undefined;

  function show(view: View, animate = true) {
    const before = animate && !reducedMotion.matches ? radio.getBoundingClientRect() : undefined;
    cameraMove?.cancel();
    cameraMove = undefined;
    finishTurn();

    const closeUp = view === "radio";
    workshop.dataset.view = view;
    panel.inert = !closeUp;
    inspect.hidden = closeUp;
    deskNote.hidden = closeUp;
    back.hidden = recallNote.hidden = !closeUp;

    if (!animate) return;
    window.scrollTo(0, 0);
    const after = radio.getBoundingClientRect();
    if (!before || !before.width || !after.width) {
      (closeUp ? radioTitle : inspect).focus({ preventScroll: true });
      return;
    }

    if (closeUp) panel.inert = true;
    (closeUp ? back : inspect).focus({ preventScroll: true });
    const move = radio.animate(
      [
        { transform: `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${before.width / after.width}, ${before.height / after.height})` },
        { transform: "none" },
      ],
      { duration: 380, easing: "cubic-bezier(.2,.75,.28,1)" },
    );
    cameraMove = move;
    move.onfinish = () => {
      if (move !== cameraMove) return;
      cameraMove = undefined;
      if (!closeUp) return;
      panel.inert = false;
      if (document.activeElement === back) radioTitle.focus({ preventScroll: true });
    };
  }

  inspect.addEventListener("click", () => show("radio"));
  back.addEventListener("click", () => show("workshop"));

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || workshop.hidden || workshop.dataset.view !== "radio") return;
    if (event.target instanceof Element && event.target.closest("dialog[open]")) return;
    show("workshop");
  });

  return { reset: () => show("workshop", false) };
}
