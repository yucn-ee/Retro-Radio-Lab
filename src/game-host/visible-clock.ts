/** Real monotonic game time excluding hidden-page intervals; no extra game timer. */
export function createVisibleClock(page: Document = document, realNow = () => performance.now()) {
  let anchor = realNow(), elapsed = 0;
  let visible = !page.hidden;
  function now() {
    const current = realNow();
    if (visible) elapsed += Math.max(0, current - anchor);
    anchor = current;
    return elapsed;
  }
  function changed() { now(); visible = !page.hidden; }
  page.addEventListener("visibilitychange", changed);
  return { now, dispose: () => page.removeEventListener("visibilitychange", changed) };
}
