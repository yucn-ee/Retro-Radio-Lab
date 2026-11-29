import type { CutsceneOutcome, CutsceneRequest } from "../storybook/scenes";

/** Director events can request two memories, or change views, in the same call stack. */
export function createCutsceneQueue(show: (request: CutsceneRequest) => Promise<CutsceneOutcome>, dismiss: () => void) {
  type Item = { request: CutsceneRequest; resolve(outcome: CutsceneOutcome): void };
  const pending: Item[] = [];
  let active: Item | undefined;
  let epoch = 0;

  async function drain() {
    if (active || !pending.length) return;
    const item = active = pending.shift()!;
    const run = epoch;
    let result: CutsceneOutcome = "interrupted";
    try { result = await show(item.request); } catch { /* A missing scene never blocks cleanup. */ }
    if (epoch !== run) return;
    active = undefined;
    item.resolve(result);
    void Promise.resolve().then(drain);
  }

  return {
    show(request: CutsceneRequest) {
      const result = new Promise<CutsceneOutcome>((resolve) => pending.push({ request, resolve }));
      void Promise.resolve().then(drain);
      return result;
    },
    clear() {
      epoch++;
      active?.resolve("interrupted");
      active = undefined;
      for (const item of pending.splice(0)) item.resolve("interrupted");
      dismiss();
    },
  };
}
