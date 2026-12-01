import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReceiverStateData, RenderResult, TaskMonitorUpdate } from "../../src/receiver";
const core = vi.hoisted(() => ({
  requestRender: vi.fn(() => 1), notifyPowerChanged: vi.fn(), disposeRenderScheduler: vi.fn(),
  getTaskResults: vi.fn(() => null),
  result: undefined as undefined | ((value: RenderResult) => void),
  tasks: undefined as undefined | ((value: TaskMonitorUpdate) => void),
  error: undefined as undefined | (() => void),
}));
vi.mock("../../src/receiver", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/receiver")>()),
  ...core,
  onTaskResults: (fn: typeof core.tasks) => { core.tasks = fn; return () => {}; },
  onRenderResult: (fn: typeof core.result) => { core.result = fn; return () => {}; },
  onRenderError: (fn: typeof core.error) => { core.error = fn; return () => {}; },
}));
vi.mock("../../src/service-bench/measurements", () => ({ receiverFrames: () => ({}) }));
import { createMeasurementFeed } from "../../src/service-bench/measurement-feed";

function setup() {
  vi.useFakeTimers();
  core.requestRender.mockClear();
  const snapshot = { power: true } as ReceiverStateData;
  let current = snapshot;
  const feed = createMeasurementFeed(vi.fn(), { current: () => current, task: () => "E" });
  feed.request(snapshot, { broadcastIncludesAudioLpf: true });
  const update = { generation: 1, confirmed: { E: { reasonKey: "taskE.confirming" } } } as TaskMonitorUpdate;
  core.tasks!(update);
  core.result!({ renderGeneration: 1, stale: false } as RenderResult);
  return {
    feed, snapshot,
    volume() { current = { ...snapshot, volume: .7 }; return current; },
    change() { current = { ...snapshot, detectorTauUs: 300 }; feed.invalidate(); },
  };
}
afterEach(() => vi.useRealTimers());

describe("confirmation render scheduling", () => {
  it("waits beyond debounce and carries the Task E option into a single confirmation request", () => {
    const { feed, snapshot } = setup();
    vi.advanceTimersByTime(150);
    expect(core.requestRender).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30);
    expect(core.requestRender).toHaveBeenCalledTimes(2);
    expect(core.requestRender).toHaveBeenLastCalledWith(snapshot, { broadcastIncludesAudioLpf: true });
    vi.advanceTimersByTime(1000);
    expect(core.requestRender).toHaveBeenCalledTimes(2);
    feed.clear();
  });
  it("cancels the follow-up when controls change", () => {
    const run = setup();
    run.change();
    vi.advanceTimersByTime(1000);
    expect(core.requestRender).toHaveBeenCalledTimes(1);
    run.feed.clear();
  });
  it("does not strand a confirming result after a playback-only volume adjustment", () => {
    const run = setup();
    const current = run.volume();
    vi.advanceTimersByTime(180);
    expect(core.requestRender).toHaveBeenCalledTimes(2);
    expect(core.requestRender).toHaveBeenLastCalledWith(current, { broadcastIncludesAudioLpf: true });
    run.feed.clear();
  });
  it("cancels the follow-up on power off or a stale failure", () => {
    const run = setup();
    core.error!();
    run.feed.clear();
    vi.advanceTimersByTime(1000);
    expect(core.requestRender).toHaveBeenCalledTimes(1);
    expect(core.notifyPowerChanged).toHaveBeenCalledWith(false);
  });
  it("keeps post-power-cycle generations above the live Director's previous evidence floor", () => {
    let generation = 40;
    core.requestRender.mockImplementation(() => ++generation);
    core.disposeRenderScheduler.mockImplementation(() => { generation = 0; });
    try {
      const publish = vi.fn();
      const feed = createMeasurementFeed(publish);
      const settings = { power: true } as ReceiverStateData;
      feed.request(settings);
      const floor = generation;
      core.result!({ renderGeneration: generation, stale: false } as RenderResult);
      feed.clear();
      expect(publish).toHaveBeenLastCalledWith({ status: "unavailable", publication: null });
      feed.request(settings);
      expect(generation).toBeGreaterThan(floor);
      core.result!({ renderGeneration: generation, stale: false } as RenderResult);
      expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({ status: "ready" }));
      feed.clear();
    } finally {
      core.requestRender.mockImplementation(() => 1);
      core.disposeRenderScheduler.mockReset();
    }
  });
});
