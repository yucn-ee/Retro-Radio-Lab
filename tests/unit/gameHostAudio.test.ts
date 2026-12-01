import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createGameAudio } from "../../src/game-host/audio";
import { createReceiverState } from "../../src/receiver";
import { sameReceiverSettings } from "../../src/service-bench/bench-state";

const device = vi.hoisted(() => ({
  play: vi.fn(() => true), stop: vi.fn(), setVolume: vi.fn(), unlock: vi.fn(),
}));
vi.mock("../../src/service-bench/playback", () => ({ createBenchPlayback: () => device }));
vi.mock("../../src/storybook/media", () => ({ audioUrl: (stem: string) => `/assets/${stem}.ogg` }));
const receiverRender = {} as AudioBuffer;
const signoffRender = {} as AudioBuffer;

beforeEach(() => vi.clearAllMocks());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("game host audio ownership", () => {
  it("plays a sign-off run once and holds the receiver loop until the program is released", async () => {
    const emit = vi.fn();
    const audio = createGameAudio(emit);
    audio.receiver.play(receiverRender, .5);
    const prepare = vi.fn(async () => signoffRender);
    const request = { cueId: "vo.nov4.signoff", runId: "signoff-1", prepare } as const;

    const start = audio.playCue(request);
    expect(audio.playCue(request)).toBe(start);
    await expect(start).resolves.toBe("playing");
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(device.play).toHaveBeenNthCalledWith(2, signoffRender, .5, { loop: false, ended: expect.any(Function) });

    const options = (device.play.mock.calls as unknown[][])[1][2] as { ended: () => void };
    options.ended();
    expect(emit).toHaveBeenCalledWith({ type: "cue.ended", cueId: request.cueId, runId: request.runId });
    audio.receiver.play(receiverRender, .5);
    expect(device.play).toHaveBeenCalledTimes(2);
    audio.stopCue(request.cueId);
    expect(device.play).toHaveBeenLastCalledWith(receiverRender, .5);
  });

  it("settles immediately on cleanup and ignores a render delivered after a new power cycle", async () => {
    const emit = vi.fn();
    const audio = createGameAudio(emit);
    let resolve!: (buffer: AudioBuffer) => void;
    const prepared = new Promise<AudioBuffer>((done) => { resolve = done; });
    const prepare = vi.fn((_signal: AbortSignal) => prepared);
    const start = audio.playCue({ cueId: "vo.nov4.signoff", runId: "old", prepare });
    audio.clear();
    expect(prepare.mock.calls[0][0].aborted).toBe(true);
    await expect(start).resolves.toBe("interrupted");

    audio.receiver.play(receiverRender, .5);
    resolve(signoffRender);
    await prepared;
    expect(device.play).toHaveBeenCalledExactlyOnceWith(receiverRender, .5);
    expect(emit).not.toHaveBeenCalled();
  });

  it("ducks the single music/rain owners during a program, restores them on end and cancels faded tracks on cleanup", async () => {
    const elements = fakeAssets();
    const audio = createGameAudio(vi.fn());
    await audio.playCue({ cueId: "music.storybook", runId: "memory" });
    await audio.playCue({ cueId: "amb.rain.loop", runId: "storm" });
    await vi.advanceTimersByTimeAsync(1100);
    expect(elements[0].volume).toBeCloseTo(.18);
    expect(elements[1].volume).toBeCloseTo(.45);
    await audio.playCue({ cueId: "vo.nov4.signoff", runId: "voice", prepare: async () => signoffRender });
    expect(elements[0].volume).toBeCloseTo(.045);
    expect(elements[1].volume).toBeCloseTo(.2025);
    const options = (device.play.mock.calls as unknown[][]).at(-1)![2] as { ended(): void };
    options.ended();
    expect(elements[0].volume).toBeCloseTo(.18);
    audio.stopCue("amb.rain.loop");
    await vi.advanceTimersByTimeAsync(500);
    expect(elements[1].volume).toBeGreaterThan(0);
    expect(elements[1].volume).toBeLessThan(.45);
    audio.clear();
    await vi.advanceTimersByTimeAsync(1500);
    expect(elements.every((element) => element.paused)).toBe(true);
  });

  it("deduplicates a cue, ignores stale tape end events and enforces the meow cooldown", async () => {
    const elements = fakeAssets();
    const emit = vi.fn();
    const audio = createGameAudio(emit);
    const request = { cueId: "vo.nov3.signoff", runId: "old" } as const;
    const start = audio.playCue(request);
    expect(audio.playCue(request)).toBe(start);
    await start;
    audio.clear();
    await audio.playCue({ ...request, runId: "current" });
    elements[0].dispatchEvent(new Event("ended"));
    expect(emit).not.toHaveBeenCalled();
    elements[1].dispatchEvent(new Event("ended"));
    expect(emit).toHaveBeenCalledWith(
      { type: "cue.marker", cueId: request.cueId, runId: "current", marker: "cut" },
      { type: "cue.ended", cueId: request.cueId, runId: "current" },
    );
    await expect(audio.effect("bobo-meow", "tap-1")).resolves.toBe("playing");
    await expect(audio.effect("bobo-meow", "tap-2")).resolves.toBe("interrupted");
    await vi.advanceTimersByTimeAsync(1500);
    await expect(audio.effect("bobo-meow", "tap-3")).resolves.toBe("playing");
    expect(elements.filter((element) => element.originalSrc.includes("bobo-meow"))).toHaveLength(2);
    audio.clear();
  });
});

function fakeAssets() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16));
  vi.stubGlobal("cancelAnimationFrame", clearTimeout);
  const elements: FakeAsset[] = [];
  class FakeAsset extends EventTarget {
    volume = 1; loop = false; paused = true;
    readonly originalSrc: string;
    constructor(public src: string) { super(); this.originalSrc = src; elements.push(this); }
    async play() { this.paused = false; }
    pause() { this.paused = true; }
    removeAttribute(name: string) { if (name === "src") this.src = ""; }
    load() {}
  }
  vi.stubGlobal("Audio", FakeAsset);
  return elements;
}

it("keeps a committed reading current after a volume change, while invalidating it after service settings change", () => {
  const receiver = createReceiverState();
  const before = receiver.get();
  receiver.set({ volume: .8 });
  expect(sameReceiverSettings(before, receiver.get())).toBe(true);
  receiver.set({ serviceMode: true });
  expect(sameReceiverSettings(before, receiver.get())).toBe(false);
});
