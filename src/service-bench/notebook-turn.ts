export type PageTurnDirection = "forward" | "backward";

const timing = { duration: 580, easing: "cubic-bezier(.35, .06, .2, 1)" };
const fadeTiming = { duration: 160, easing: "ease-out" };

function removeIds(element: HTMLElement) {
  for (const node of element.querySelectorAll("[id]")) node.removeAttribute("id");
}

function layer(className: string) {
  const node = document.createElement("div");
  node.className = className;
  return node;
}

export function mountNotebookTurn(stage: HTMLElement, spread: HTMLElement, setTurning: (turning: boolean) => void) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  let active: { board: HTMLElement; animations: Animation[]; commit: () => void } | undefined;

  function settle(commit: boolean) {
    const turn = active;
    if (!turn) return;
    active = undefined;
    for (const animation of turn.animations) animation.cancel();
    turn.board.remove();
    stage.style.removeProperty("--notebook-start-height");
    stage.style.removeProperty("--turn-duration");
    stage.style.removeProperty("--turn-easing");
    stage.removeAttribute("data-turning");
    stage.removeAttribute("data-turn-direction");
    spread.inert = false;
    setTurning(false);
    if (commit) turn.commit();
  }

  let viewportWidth = window.innerWidth;
  window.addEventListener("resize", () => {
    if (viewportWidth === window.innerWidth) return;
    viewportWidth = window.innerWidth;
    settle(stage.getClientRects().length > 0);
  });
  reduced.addEventListener("change", () => settle(true));

  return {
    get turning() { return active !== undefined; },
    cancel() { settle(false); },
    start(incoming: HTMLElement, direction: PageTurnDirection, commit: () => void) {
      const { height, width: startWidth } = spread.getBoundingClientRect();
      if (!height || !startWidth || active) return false;

      removeIds(incoming);
      incoming.inert = true;
      incoming.setAttribute("aria-hidden", "true");
      incoming.classList.add("notebook-turn-measure");
      stage.append(incoming);
      incoming.remove();

      const useFade = reduced.matches;
      const isSpread = getComputedStyle(spread).getPropertyValue("--notebook-turn-columns").trim() === "2";
      const mode = useFade ? "fade" : isSpread ? "spread" : "single";
      const transition = useFade ? fadeTiming : timing;
      const board = layer("notebook-turn-board");
      board.dataset.mode = mode;
      board.dataset.direction = direction;
      board.inert = true;
      board.setAttribute("aria-hidden", "true");
      const turn = { board, animations: [] as Animation[], commit };
      active = turn;
      setTurning(true);

      let sheet: HTMLElement;
      if (mode === "spread") {
        const frontSide = direction === "forward" ? "right" : "left";
        const backSide = direction === "forward" ? "left" : "right";
        const oldFront = spread.querySelector<HTMLElement>(`.notebook-leaf--${frontSide}`)!.cloneNode(true) as HTMLElement;
        const oldScroll = spread.querySelector<HTMLElement>(`.notebook-leaf--${frontSide}`)!.scrollTop;
        const newBack = incoming.querySelector<HTMLElement>(`.notebook-leaf--${backSide}`)!;
        const underlay = incoming.querySelector<HTMLElement>(`.notebook-leaf--${frontSide}`)!;
        removeIds(oldFront);
        underlay.classList.add("notebook-turn-paper", "notebook-turn-revealed");
        oldFront.classList.add("notebook-turn-paper", "notebook-turn-face");
        newBack.classList.add("notebook-turn-paper", "notebook-turn-face", "notebook-turn-back");
        sheet = layer("notebook-turn-sheet");
        sheet.append(oldFront, newBack);
        board.append(underlay, layer("notebook-turn-shadow"), sheet);
        // Preserve the visible outgoing page when the player has scrolled it.
        oldFront.dataset.turnScroll = String(oldScroll);
      } else {
        incoming.classList.remove("notebook-turn-measure");
        incoming.classList.add("notebook-turn-incoming");
        sheet = incoming;
        board.append(sheet);
      }

      stage.style.setProperty("--notebook-start-height", `${height}px`);
      stage.style.setProperty("--turn-duration", `${transition.duration}ms`);
      stage.style.setProperty("--turn-easing", transition.easing);
      stage.dataset.turning = mode;
      stage.dataset.turnDirection = direction;
      spread.inert = true;
      stage.append(board);
      for (const page of board.querySelectorAll<HTMLElement>("[data-turn-scroll]")) page.scrollTop = Number(page.dataset.turnScroll);
      // Both faces are populated before requesting the first animated frame.
      const motion = sheet.getAnimations()[0];
      if (motion) turn.animations.push(motion);
      const outgoing = mode === "single" && spread.getAnimations()[0];
      if (outgoing) turn.animations.push(outgoing);
      const shadow = board.querySelector(".notebook-turn-shadow")?.getAnimations()[0];
      if (shadow) turn.animations.push(shadow);
      void Promise.all(turn.animations.map((animation) => animation.finished)).then(
        () => { if (active === turn) settle(stage.getClientRects().length > 0); },
        () => { if (active === turn) settle(false); },
      );
      return true;
    },
  };
}
