import { beforeEach, describe, expect, it, vi } from "vitest";
import { createGameAudio } from "../../src/game-host/audio";
import { createReceiverState } from "../../src/receiver";
import { sameReceiverSettings } from "../../src/service-bench/bench-state";

const device = vi.hoisted(() => ({
  play: vi.fn(() => true), stop: vi.fn(), setVolume: vi.fn(), unlock: vi.fn(),
}));
vi.mock("../../src/service-bench/playback", () => ({ createBenchPlayback: () => device }));
const receiverRender = {} as AudioBuffer;
const signoffRender = {} as AudioBuffer;

beforeEach(() => vi.clearAllMocks());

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
});

it("keeps a committed reading current after a volume change, while invalidating it after service settings change", () => {
  const receiver = createReceiverState();
  const before = receiver.get();
  receiver.set({ volume: .8 });
  expect(sameReceiverSettings(before, receiver.get())).toBe(true);
  receiver.set({ serviceMode: true });
  expect(sameReceiverSettings(before, receiver.get())).toBe(false);
});
