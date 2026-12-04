import { beforeEach, expect, it, vi } from "vitest";
import type { StoryPort } from "../../src/receiver";

const core = vi.hoisted(() => ({
  create: vi.fn(), connect: vi.fn(), cancel: vi.fn(), dispose: vi.fn(),
  beat: "wait", factory: undefined as undefined | ((get: () => unknown) => unknown),
}));
// Partial mock: real constants (e.g. FINAL_BROADCAST_LOW_NOISE_RECEPTION) and other exports stay intact.
vi.mock("../../src/receiver", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/receiver")>()),
  createFinalBroadcastPrerender: core.create,
  connectStoryDirector: core.connect,
}));
import { FINAL_BROADCAST_LOW_NOISE_RECEPTION } from "../../src/receiver";
import { connectGameStory } from "../../src/game-host/story-connection";

beforeEach(() => {
  vi.clearAllMocks();
  core.beat = "wait";
  core.create.mockReturnValue({ cancel: core.cancel });
  core.connect.mockImplementation((_port, options) => {
    core.factory = options.createPrerender;
    return { getSnapshot: () => ({ beat: core.beat }), dispose: core.dispose, onEvent: vi.fn() };
  });
});

it("uses the public prerender cache and cancels ready as well as loading data on power off and abort", () => {
  const abort = new AbortController();
  const port = { signal: abort.signal } as StoryPort;
  const connection = connectGameStory(port);
  const get = vi.fn();
  core.factory!(get);
  expect(core.create).toHaveBeenCalledWith(get, expect.any(Object));
  // The farewell prerender receives the documented low-noise reception condition.
  expect(core.create.mock.calls[0][1]).toMatchObject({ reception: FINAL_BROADCAST_LOW_NOISE_RECEPTION });
  connection.onEvent({ type: "power.changed", on: false });
  expect(core.cancel).toHaveBeenCalledOnce();
  abort.abort();
  expect(core.cancel).toHaveBeenCalledTimes(2);
  connection.dispose();
  expect(core.dispose).toHaveBeenCalledOnce();
});

it("discards the final render after leaving farewell without replacing the Director's gate", () => {
  const connection = connectGameStory({ signal: new AbortController().signal } as StoryPort);
  core.factory!(vi.fn());
  const director = core.connect.mock.results[0].value;
  director.onEvent.mockImplementation(() => { core.beat = "ending"; });
  core.beat = "farewell";
  connection.onEvent({ type: "chapter.actionPressed", beat: "farewell", action: "Stay with Bobo" });
  expect(director.onEvent).toHaveBeenCalledOnce();
  expect(core.cancel).toHaveBeenCalledOnce();
});

it("stops and invalidates preparation when the formal Director accepts transcript completion", async () => {
  let resolve!: (value: null) => void;
  core.create.mockReturnValue({ cancel: core.cancel, ready: () => new Promise<null>(done => { resolve = done; }) });
  const stopCue = vi.fn();
  const connection = connectGameStory({ signal: new AbortController().signal, stopCue } as unknown as StoryPort);
  const owned = core.factory!(vi.fn()) as { ready(): Promise<unknown> };
  const ready = owned.ready();
  const director = core.connect.mock.results[0].value;
  director.getSnapshot = () => ({ beat: "farewell", farewellPhase: "complete" });
  connection.onEvent({ type: "transcript.completed", cueId: "vo.nov4.signoff" });
  resolve(null);
  await expect(ready).rejects.toThrow("cancelled");
  expect(stopCue).toHaveBeenCalledWith("vo.nov4.signoff");
  expect(core.cancel).toHaveBeenCalledOnce();
});
