import { onBackdropClick } from "./backdrop-click";
import { getElement } from "./dom";

type View = "workshop" | "radio";

export function mountWorkshop(cancelGestures: () => void, { radioId = "radio", recallId = "recall-note", onView }: {
  radioId?: string;
  recallId?: string;
  onView?: (view: View) => void;
} = {}) {
  const workshop = getElement("workshop");
  const room = getElement("workshop-scene");
  const radio = getElement(radioId);
  const background = getElement("radio-background");
  const inspect = getElement("inspect-radio");
  const back = getElement("return-workshop");
  const recallNote = getElement(recallId);
  let noteDiscovered = false;
  const radioTitle = getElement("radio-title");
  const menu = getElement<HTMLDetailsElement>("scene-menu");
  const controls = getElement("receiver-controls");
  const assist = getElement<HTMLButtonElement>("receiver-assist-toggle");
  getElement("receiver-developer").hidden = new URLSearchParams(window.location.search).get("dev") !== "1";

  function showControls(open: boolean) {
    cancelGestures();
    controls.hidden = !open;
    assist.setAttribute("aria-expanded", String(open));
  }

  function show(view: View, focus = true) {
    showControls(false);
    menu.open = false;
    const closeUp = view === "radio";
    workshop.dataset.view = view;
    // The close-up shares the workshop projection and only disables its bench controls.
    room.inert = closeUp;
    radio.hidden = background.hidden = !closeUp;
    back.hidden = assist.hidden = !closeUp;
    recallNote.hidden = !closeUp || !noteDiscovered;
    onView?.(view);
    if (focus) (closeUp ? radioTitle : inspect).focus({ preventScroll: true });
  }

  inspect.addEventListener("click", () => show("radio"));
  back.addEventListener("click", () => show("workshop"));
  assist.addEventListener("click", () => {
    menu.open = false;
    showControls(controls.hidden);
  });
  onBackdropClick(background, () => show("workshop"));
  window.addEventListener("resize", cancelGestures);
  document.addEventListener("keydown", (event) => {
    if (event.defaultPrevented || event.key !== "Escape" || workshop.hidden || document.querySelector("dialog[open]")) return;
    if (menu.open) {
      event.preventDefault();
      menu.open = false;
      menu.querySelector("summary")?.focus();
    } else if (!controls.hidden) {
      event.preventDefault();
      showControls(false);
      assist.focus();
    } else if (workshop.dataset.view === "radio") {
      event.preventDefault();
      show("workshop");
    }
  });

  return {
    show,
    reset() {
      noteDiscovered = false;
      show("workshop", false);
    },
    setNoteDiscovered(discovered: boolean) {
      noteDiscovered = discovered;
      recallNote.hidden = workshop.dataset.view !== "radio" || !discovered;
    },
  };
}
