import { getElement } from "./dom";

export type Mode = "story" | "free";

export function mountModeSelection(onSelect: (mode: Mode | undefined) => void) {
  const menu = getElement("mode-menu");
  const workshop = getElement("workshop");
  const workshopTitle = getElement("workshop-title");
  const storyButton = getElement<HTMLButtonElement>("story-mode");
  const freeButton = getElement<HTMLButtonElement>("free-mode");
  const back = getElement<HTMLButtonElement>("back-to-modes");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  storyButton.addEventListener("click", () => onSelect("story"));
  freeButton.addEventListener("click", () => onSelect("free"));
  back.addEventListener("click", () => onSelect(undefined));

  menu.addEventListener("keydown", (event) => {
    if (event.target !== storyButton && event.target !== freeButton) return;

    switch (event.key) {
      case "ArrowLeft":
      case "ArrowUp":
      case "Home":
        storyButton.focus();
        break;
      case "ArrowRight":
      case "ArrowDown":
      case "End":
        freeButton.focus();
        break;
      default:
        return;
    }
    event.preventDefault();
  });

  let previousMode: Mode | undefined;
  let fade: Animation | undefined;
  reducedMotion.addEventListener("change", () => fade?.cancel());

  return {
    show(mode: Mode | undefined) {
      fade?.cancel();
      menu.hidden = mode !== undefined;
      workshop.hidden = mode === undefined;
      window.scrollTo(0, 0);
      if (mode) {
        previousMode = mode;
        menu.dataset.lastMode = mode;
        workshopTitle.focus({ preventScroll: true });
      } else if (previousMode) {
        (previousMode === "story" ? storyButton : freeButton).focus();
      }
      fade = reducedMotion.matches
        ? undefined
        : (mode ? workshop : menu).animate([{ opacity: .82 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
    },
  };
}
