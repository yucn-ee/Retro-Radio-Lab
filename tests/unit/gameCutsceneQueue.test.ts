import { describe, expect, it, vi } from "vitest";
import { createCutsceneQueue } from "../../src/game-host/cutscene-queue";
import { NOTEBOOK_UNLOCKS } from "../../src/receiver";
import { notebookPages } from "../../src/service-bench/notebook-pages";
import type { CutsceneOutcome } from "../../src/storybook/scenes";

function deferred() {
  let resolve!: (outcome: CutsceneOutcome) => void;
  const promise = new Promise<CutsceneOutcome>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("Director illustration delivery", () => {
  it("retains both photo and naming memories requested synchronously", async () => {
    const first = deferred();
    const show = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue("finished");
    const queue = createCutsceneQueue(show, vi.fn());
    const a = queue.show({ id: "ill1", captionId: "cap.ill1" });
    const b = queue.show({ id: "ill2", captionId: "cap.ill2" });
    expect(show).not.toHaveBeenCalled(); // A same-stack Director view change can finish first.
    await Promise.resolve();
    expect(show).toHaveBeenCalledTimes(1);
    first.resolve("skipped");
    await expect(a).resolves.toBe("skipped");
    await expect(b).resolves.toBe("finished");
    expect(show.mock.calls.map(([request]) => request.id)).toEqual(["ill1", "ill2"]);
  });

  it("settles pending memories on restart and isolates late completions from the new session", async () => {
    const old = deferred();
    const fresh = deferred();
    const show = vi.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
    const dismiss = vi.fn();
    const queue = createCutsceneQueue(show, dismiss);
    const a = queue.show({ id: "ill1", captionId: "cap.ill1" });
    const b = queue.show({ id: "ill2", captionId: "cap.ill2" });
    await Promise.resolve();
    queue.clear();
    await expect(a).resolves.toBe("interrupted");
    await expect(b).resolves.toBe("interrupted");
    const c = queue.show({ id: "ill4", captionId: "cap.ill4" });
    await Promise.resolve();
    old.resolve("finished");
    await Promise.resolve();
    fresh.resolve("skipped");
    await expect(c).resolves.toBe("skipped");
    expect(show.mock.calls.map(([request]) => request.id)).toEqual(["ill1", "ill4"]);
    expect(dismiss).toHaveBeenCalledOnce();
  });
});

it("has a real Director unlock for every shipped notebook ID, with no antenna topic", () => {
  expect(Object.keys(NOTEBOOK_UNLOCKS).sort()).toEqual(notebookPages.map(p => p.id).sort());
});
