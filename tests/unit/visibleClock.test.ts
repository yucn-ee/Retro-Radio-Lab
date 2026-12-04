import { expect, it } from "vitest";
import { createVisibleClock } from "../../src/game-host/visible-clock";
it("excludes actual hidden gaps from both interaction and Director clocks", () => {
  let t = 100, hidden = false;
  const page = new EventTarget();
  Object.defineProperty(page, "hidden", { get: () => hidden });
  const clock = createVisibleClock(page as Document, () => t);
  t += 2000; expect(clock.now()).toBe(2000);
  hidden = true; page.dispatchEvent(new Event("visibilitychange"));
  t += 60000; expect(clock.now()).toBe(2000);
  hidden = false; page.dispatchEvent(new Event("visibilitychange"));
  t += 500; expect(clock.now()).toBe(2500);
  clock.dispose();
});
