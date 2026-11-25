import { getElement } from "./dom";

type View = "workshop" | "radio";

function inViewport(rect: DOMRect): boolean {
  return rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < window.innerHeight;
}

export function mountWorkshop(cancelGestures: () => void) {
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

  function settleCamera() {
    if (!cameraMove) return;
    cameraMove.cancel();
    cameraMove = undefined;
    panel.inert = workshop.dataset.view !== "radio";
    if (!panel.inert && document.activeElement === back) radioTitle.focus({ preventScroll: true });
  }

  function show(view: View, animate = true) {
    // Measure the current frame before canceling so quick reversals pick it up.
    const before = animate && !reducedMotion.matches ? radio.getBoundingClientRect() : undefined;
    cameraMove?.cancel();
    cameraMove = undefined;
    cancelGestures();

    const closeUp = view === "radio";
    workshop.dataset.view = view;
    panel.inert = !closeUp;
    inspect.hidden = closeUp;
    deskNote.hidden = closeUp;
    back.hidden = recallNote.hidden = !closeUp;

    if (!animate) return;
    const navigation = closeUp ? back : inspect;
    if (!inViewport(navigation.getBoundingClientRect())) navigation.scrollIntoView({ block: "nearest" });
    const after = radio.getBoundingClientRect();
    if (!before || !inViewport(before) || !inViewport(after)) {
      (closeUp ? radioTitle : inspect).focus({ preventScroll: true });
      return;
    }

    if (closeUp) panel.inert = true;
    navigation.focus({ preventScroll: true });
    const move = radio.animate(
      [
        { transform: `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${before.width / after.width}, ${before.height / after.height})` },
        { transform: "none" },
      ],
      { duration: 340, easing: "cubic-bezier(.2,.75,.28,1)" },
    );
    cameraMove = move;
    move.onfinish = () => {
      if (move === cameraMove) settleCamera();
    };
  }

  inspect.addEventListener("click", () => show("radio"));
  back.addEventListener("click", () => show("workshop"));
  window.addEventListener("resize", () => {
    cancelGestures();
    settleCamera();
  });
  reducedMotion.addEventListener("change", settleCamera);

  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.key !== "Escape" || workshop.hidden || workshop.dataset.view !== "radio") return;
    if (event.target instanceof Element && event.target.closest("dialog[open]")) return;
    show("workshop");
  });

  return { reset: () => show("workshop", false) };
}
