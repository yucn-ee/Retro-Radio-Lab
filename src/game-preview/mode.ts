import { getElement } from "./dom";

export type Mode = "story" | "free";

export function mountModeSelection(onSelect: (mode: Mode | undefined) => void) {
  const menu = getElement("mode-menu");
  const workshop = getElement("workshop");
  const workshopTitle = getElement("workshop-title");
  const storyButton = getElement<HTMLButtonElement>("story-mode");
  const freeButton = getElement<HTMLButtonElement>("free-mode");
  const back = getElement<HTMLButtonElement>("back-to-modes");

  storyButton.addEventListener("click", () => onSelect("story"));
  freeButton.addEventListener("click", () => onSelect("free"));
  back.addEventListener("click", () => onSelect(undefined));

  let previousMode: Mode | undefined;

  return {
    show(mode: Mode | undefined) {
      menu.hidden = mode !== undefined;
      workshop.hidden = mode === undefined;
      window.scrollTo(0, 0);
      if (mode) workshopTitle.focus({ preventScroll: true });
      else if (previousMode) (previousMode === "story" ? storyButton : freeButton).focus();
      previousMode = mode;
    },
  };
}
