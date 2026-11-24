import { onBackdropClick } from "./backdrop-click";
import { getElement } from "./dom";

type View = "workshop" | "radio";

export function mountWorkshop(cancelGestures: () => void) {
  const workshop = getElement("workshop");
  const room = getElement("workshop-scene");
  const radio = getElement("radio");
  const background = getElement("radio-background");
  const inspect = getElement("inspect-radio");
  const back = getElement("return-workshop");
  const recallNote = getElement("recall-note");
  const radioTitle = getElement("radio-title");

  function show(view: View, focus = true) {
    cancelGestures();
    const closeUp = view === "radio";
    workshop.dataset.view = view;
    room.hidden = closeUp;
    radio.hidden = background.hidden = !closeUp;
    back.hidden = recallNote.hidden = !closeUp;
    if (focus) (closeUp ? radioTitle : inspect).focus({ preventScroll: true });
  }

  inspect.addEventListener("click", () => show("radio"));
  back.addEventListener("click", () => show("workshop"));
  onBackdropClick(background, () => show("workshop"));
  window.addEventListener("resize", cancelGestures);
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.key !== "Escape" || workshop.hidden || workshop.dataset.view !== "radio") return;
    if (event.target instanceof Element && event.target.closest("dialog[open]")) return;
    show("workshop");
  });

  return {
    reset: () => show("workshop", false),
    returnToWorkshop: () => show("workshop"),
  };
}
