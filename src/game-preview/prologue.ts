import { getElement } from "./dom";
import { chapters } from "./story";

export function mountPrologue() {
  const workshop = getElement("workshop");
  const scene = getElement("workshop-scene");
  const workshopTitle = getElement("workshop-title");
  const prologue = getElement("story-prologue");
  const start = getElement<HTMLButtonElement>("prologue-start");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let shown = false;

  getElement("prologue-kicker").textContent = chapters.intro.kicker;
  getElement("prologue-title").textContent = chapters.intro.title;

  return {
    showOnce(begin: () => void) {
      if (shown) return false;
      shown = true;
      scene.inert = true;
      workshop.dataset.prologue = "";
      prologue.hidden = false;
      start.focus({ preventScroll: true });
      let dismissing = false;

      async function dismiss() {
        if (dismissing) return;
        dismissing = true;
        if (!reducedMotion.matches) {
          const fade = prologue.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 300,
            easing: "ease-in",
          });
          await fade.finished;
        }
        prologue.hidden = true;
        delete workshop.dataset.prologue;
        scene.inert = false;
        begin();
        workshopTitle.focus({ preventScroll: true });
        start.removeEventListener("keydown", confirmWithKey);
      }

      function confirmWithKey(event: KeyboardEvent) {
        if (event.code !== "Space" && event.key !== "Enter") return;
        event.preventDefault();
        if (!event.repeat) void dismiss();
      }

      start.addEventListener("click", dismiss, { once: true });
      start.addEventListener("keydown", confirmWithKey);
      return true;
    },
  };
}
