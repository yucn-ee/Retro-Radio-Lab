import { getElement } from "./dom";
import { chapters, type ChapterId } from "./story";
import type { Guidance } from "./story-guidance";

const chapterTime = 1800;
const completionTime = 1100;

export function mountObjectiveHud(onClue: () => void) {
  const hud = getElement("objective-hud");
  const chapterTitle = getElement("chapter-announcement");
  const toggle = getElement<HTMLButtonElement>("objective-toggle");
  const toggleLabel = getElement("objective-toggle-label");
  const copy = getElement("objective-copy");
  const detail = getElement("objective-detail");
  const cluesToggle = getElement<HTMLButtonElement>("objective-clues-toggle");
  const objective = getElement("objective-text");
  const clue = getElement("story-clue");
  const showClue = getElement<HTMLButtonElement>("show-clue");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let guidance: Guidance | undefined;
  let collapsed = false;
  let completing = false;
  let chapterTimer: number | undefined;
  let completionTimer: number | undefined;
  let fade: Animation | undefined;
  let targetText = "";

  function setText(text: string) {
    if (targetText === text) return;
    targetText = text;
    fade?.cancel();
    const animate = !reducedMotion.matches && !collapsed && !hud.hidden;
    function reveal() {
      objective.textContent = text;
      if (animate) fade = objective.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 170, easing: "ease-out" });
    }
    if (animate && objective.textContent && text) {
      const outgoing = objective.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, fill: "forwards" });
      fade = outgoing;
      outgoing.onfinish = () => {
        outgoing.cancel();
        if (fade === outgoing) reveal();
      };
    } else reveal();
  }

  function showClues(open: boolean) {
    detail.hidden = !open;
    cluesToggle.setAttribute("aria-expanded", String(open));
  }

  function renderObjective() {
    hud.hidden = !guidance && !completing;
    hud.toggleAttribute("data-complete", completing);
    copy.hidden = collapsed;
    toggle.setAttribute("aria-expanded", String(!collapsed));
    toggle.setAttribute("aria-label", collapsed ? "Show current objective" : "Collapse current objective");
    toggleLabel.textContent = collapsed ? (completing ? "✓ Complete" : "◎ Objective") : "−";
    const hasClues = Boolean(guidance?.clue || guidance?.canReveal);
    cluesToggle.hidden = completing || collapsed || !hasClues;
    if (cluesToggle.hidden) showClues(false);

    setText(completing ? "✓ Objective complete" : guidance?.objective ?? "");
    if (clue.textContent !== (guidance?.clue ?? "")) clue.textContent = guidance?.clue ?? "";
    const hadFocus = document.activeElement === showClue;
    showClue.hidden = !guidance?.canReveal;
    showClue.textContent = guidance?.clue ? "Show another clue" : "Show a clue";
    if (showClue.hidden && hadFocus && guidance?.clue) clue.focus();
  }

  function announceChapter(chapter: ChapterId | undefined) {
    window.clearTimeout(chapterTimer);
    chapterTitle.getAnimations().forEach((animation) => animation.cancel());
    chapterTitle.textContent = "";
    if (!chapter) return;

    const { kicker, title } = chapters[chapter];
    chapterTitle.textContent = `${kicker} · ${title}`;
    if (!reducedMotion.matches) {
      chapterTitle.animate([{ opacity: 0 }, { opacity: 1, offset: .12 }, { opacity: 1, offset: .85 }, { opacity: 0 }], chapterTime);
    }
    chapterTimer = window.setTimeout(() => { chapterTitle.textContent = ""; }, chapterTime);
  }

  toggle.addEventListener("click", () => {
    collapsed = !collapsed;
    renderObjective();
  });
  cluesToggle.addEventListener("click", () => showClues(detail.hidden));
  hud.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || detail.hidden) return;
    event.preventDefault();
    showClues(false);
    cluesToggle.focus();
  });
  showClue.addEventListener("click", onClue);

  return {
    enterChapter(chapter: ChapterId | undefined, completed = false) {
      window.clearTimeout(completionTimer);
      showClues(false);
      if (!chapter || chapter === "intro") collapsed = false;
      guidance = undefined;
      completing = completed;
      announceChapter(chapter === "intro" ? undefined : chapter);
      renderObjective();
      if (completing) {
        completionTimer = window.setTimeout(() => {
          completing = false;
          renderObjective();
        }, completionTime);
      }
    },
    render(next: Guidance | undefined) {
      guidance = next;
      renderObjective();
    },
  };
}
