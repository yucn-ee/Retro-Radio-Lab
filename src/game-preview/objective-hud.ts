import { getElement } from "./dom";
import { chapters, type ChapterId } from "./story";
import type { Guidance } from "./story-guidance";

const chapterTime = 1800;
const objectiveTime = 4700;
const completionTime = 1100;
const fadeTime = 220;
type Announcement = "chapter" | "objective" | "complete";

export function mountObjectiveHud(onClue: () => void) {
  const hud = getElement("objective-hud");
  const announcement = getElement("hud-announcement");
  const toggle = getElement<HTMLButtonElement>("objective-toggle");
  const detail = getElement("objective-detail");
  const objective = getElement("objective-text");
  const clue = getElement("story-clue");
  const showClue = getElement<HTMLButtonElement>("show-clue");
  let guidance: Guidance | undefined;
  let timer: number | undefined;

  function clearAnnouncement() {
    window.clearTimeout(timer);
    announcement.textContent = "";
    delete announcement.dataset.kind;
    delete announcement.dataset.fading;
  }

  function display(kind: Announcement, text: string, duration: number, next = clearAnnouncement) {
    clearAnnouncement();
    announcement.dataset.kind = kind;
    announcement.textContent = text;
    timer = window.setTimeout(() => {
      announcement.dataset.fading = "";
      timer = window.setTimeout(next, fadeTime);
    }, duration - fadeTime);
  }

  function setExpanded(expanded: boolean) {
    detail.hidden = !expanded;
    toggle.setAttribute("aria-expanded", String(expanded));
  }

  function announceObjective() {
    if (guidance && detail.hidden) display("objective", guidance.objective, objectiveTime);
    else clearAnnouncement();
  }

  toggle.addEventListener("click", () => {
    if (detail.hidden && announcement.dataset.kind === "objective") clearAnnouncement();
    setExpanded(detail.hidden);
  });
  hud.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || detail.hidden) return;
    event.preventDefault();
    setExpanded(false);
    toggle.focus();
  });
  showClue.addEventListener("click", onClue);

  return {
    enterChapter(chapter: ChapterId | undefined, completed = false) {
      clearAnnouncement();
      setExpanded(false);
      guidance = undefined;
      hud.hidden = !chapter;
      if (!chapter) return;

      const { kicker, title } = chapters[chapter];
      const announceChapter = () => display("chapter", `${kicker} · ${title}`, chapterTime, announceObjective);
      if (completed) display("complete", "✓ Objective complete", completionTime, announceChapter);
      else announceChapter();
    },
    render(next: Guidance | undefined) {
      const changed = guidance?.objective !== next?.objective;
      guidance = next;
      toggle.hidden = !next;
      if (!next) setExpanded(false);
      if (objective.textContent !== (next?.objective ?? "")) objective.textContent = next?.objective ?? "";
      if (clue.textContent !== (next?.clue ?? "")) clue.textContent = next?.clue ?? "";
      const hadFocus = document.activeElement === showClue;
      showClue.hidden = !next?.canReveal;
      showClue.textContent = next?.clue ? "Show another clue" : "Show a clue";
      if (showClue.hidden && hadFocus && next?.clue) clue.focus();
      const kind = announcement.dataset.kind;
      if (changed && kind !== "chapter" && kind !== "complete") announceObjective();
    },
  };
}
