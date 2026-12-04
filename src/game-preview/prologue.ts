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
  let playback: AbortController | undefined;

  getElement("prologue-kicker").textContent = chapters.intro.kicker;
  getElement("prologue-title").textContent = chapters.intro.title;

  return {
    reset() {
      playback?.abort();
      shown = false;
      prologue.hidden = true;
      delete workshop.dataset.prologue;
      scene.inert = false;
    },
    showOnce(begin: () => void) {
      if (shown) return false;
      shown = true;
      scene.inert = true;
      workshop.dataset.prologue = "";
      prologue.hidden = false;
      start.focus({ preventScroll: true });
      const run = new AbortController();
      playback = run;
      let dismissing = false;

      async function dismiss() {
        if (dismissing) return;
        dismissing = true;
        if (!reducedMotion.matches) {
          const fade = prologue.animate([{ opacity: 1 }, { opacity: 0 }], {
            duration: 300,
            easing: "ease-in",
          });
          run.signal.addEventListener("abort", () => fade.cancel(), { once: true });
          await fade.finished.catch(() => {});
        }
        if (run.signal.aborted) return;
        prologue.hidden = true;
        delete workshop.dataset.prologue;
        scene.inert = false;
        begin();
        workshopTitle.focus({ preventScroll: true });
        run.abort();
      }

      function confirmWithKey(event: KeyboardEvent) {
        if (event.code !== "Space" && event.key !== "Enter") return;
        event.preventDefault();
        if (!event.repeat) void dismiss();
      }

      start.addEventListener("click", dismiss, { once: true, signal: run.signal });
      start.addEventListener("keydown", confirmWithKey, { signal: run.signal });
      return true;
    },
  };
}
