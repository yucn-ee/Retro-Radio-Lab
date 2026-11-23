import { describe, it, expect, vi, type Mock } from "vitest";
import { ConfigError, StageError } from "../../src/audio/offline";
import {
  PlaybackBusyError,
  createPlayer,
  toPlaybackBuffer,
  type PlaybackBufferLike,
  type PlayerContext,
  type PlayerGainNode,
  type PlayerSourceNode,
} from "../../src/audio/player";

// Stubs check wiring and control flow only. They are not a listening test.

function stubBuffer(sampleRate = 48000, length = 4800): PlaybackBufferLike {
  const data = new Float32Array(length);
  return { sampleRate, length, duration: length / sampleRate, getChannelData: () => data };
}

interface Rig {
  ctx: PlayerContext & { resume: ReturnType<typeof vi.fn> };
  sources: PlayerSourceNode[];
  gains: PlayerGainNode[];
  connections: string[];
  factory: Mock<() => PlayerContext>;
  clock: { t: number };
  now: () => number;
}

function makeRig(state = "running", resume?: () => Promise<void>): Rig {
  const sources: PlayerSourceNode[] = [];
  const gains: PlayerGainNode[] = [];
  const connections: string[] = [];
  const destination = { name: "destination" };
  const ctx = {
    state,
    sampleRate: 44100,
    destination,
    resume: vi.fn(resume ?? (async () => {})),
    createBufferSource(): PlayerSourceNode {
      const s: PlayerSourceNode = {
        buffer: null,
        onended: null,
        connect: (d: unknown) => {
          connections.push(d === gainRef(gains) ? "source->gain" : "source->?");
        },
        disconnect: vi.fn(),
        start: vi.fn(),
      };
      sources.push(s);
      return s;
    },
    createGain(): PlayerGainNode {
      const g: PlayerGainNode = {
        gain: { value: 1 },
        connect: (d: unknown) => {
          connections.push(d === destination ? "gain->destination" : "gain->?");
        },
        disconnect: vi.fn(),
      };
      gains.push(g);
      return g;
    },
  };
  const clock = { t: 1000 };
  return {
    ctx: ctx as unknown as Rig["ctx"],
    sources,
    gains,
    connections,
    factory: vi.fn<() => PlayerContext>(() => ctx as unknown as PlayerContext),
    clock,
    now: () => clock.t,
  };
}

function gainRef(gains: PlayerGainNode[]): PlayerGainNode | undefined {
  return gains[gains.length - 1];
}

/** Lets the pending async play() reach source.start(). */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe("createPlayer", () => {
  it("creates the context lazily, once, with no arguments", async () => {
    const rig = makeRig();
    const player = createPlayer({ createContext: rig.factory, now: rig.now });
    expect(rig.factory).not.toHaveBeenCalled();
    for (let i = 0; i < 2; i++) {
      const p = player.play(stubBuffer(), 1, "x");
      await flush();
      rig.sources[i].onended?.();
      await p;
    }
    expect(rig.factory).toHaveBeenCalledTimes(1);
    expect(rig.factory.mock.calls[0]).toHaveLength(0);
  });

  it("resumes a suspended context before start, and not a running one", async () => {
    const suspended = makeRig("suspended");
    const p1 = createPlayer({ createContext: suspended.factory, now: suspended.now });
    const run1 = p1.play(stubBuffer(), 1, "a");
    await flush();
    expect(suspended.ctx.resume).toHaveBeenCalledTimes(1);
    expect(suspended.sources[0].start).toHaveBeenCalled();
    suspended.sources[0].onended?.();
    await run1;

    const running = makeRig("running");
    const p2 = createPlayer({ createContext: running.factory, now: running.now });
    const run2 = p2.play(stubBuffer(), 1, "b");
    await flush();
    expect(running.ctx.resume).not.toHaveBeenCalled();
    running.sources[0].onended?.();
    await run2;
  });

  it("wires source -> gain -> destination with gain = outputGain", async () => {
    const rig = makeRig();
    const buf = stubBuffer();
    const player = createPlayer({ createContext: rig.factory, now: rig.now });
    const run = player.play(buf, 0.5, "tuned A");
    await flush();
    expect(rig.sources[0].buffer).toBe(buf);
    expect(rig.gains[0].gain.value).toBe(0.5);
    expect(rig.connections).toEqual(["source->gain", "gain->destination"]);
    rig.sources[0].onended?.();
    await run;
    expect(rig.sources[0].disconnect).toHaveBeenCalled();
    expect(rig.gains[0].disconnect).toHaveBeenCalled();
  });

  it("reports both sample rates, expected and measured ms, and logs them", async () => {
    const rig = makeRig();
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const buf = stubBuffer(48000, 24000);
    const player = createPlayer({ createContext: rig.factory, now: rig.now });
    const run = player.play(buf, 1, "tuned A");
    await flush();
    rig.clock.t += 512;
    rig.sources[0].onended?.();
    const result = await run;
    expect(result).toEqual({
      label: "tuned A",
      audioBufferSampleRate: 48000,
      audioContextSampleRate: 44100,
      expectedMs: 500,
      measuredMs: 512,
    });
    expect(buf.sampleRate).toBe(48000);
    const tags = info.mock.calls.map((c) => c[0]);
    expect(tags).toEqual(["[playback] start", "[playback] ended"]);
    expect(info.mock.calls[0][1]).toMatchObject({
      audioBufferSampleRate: 48000,
      audioContextSampleRate: 44100,
      durationExpectedMs: 500,
    });
    info.mockRestore();
  });

  it("rejects a second play while busy and allows play after ended", async () => {
    const rig = makeRig();
    vi.spyOn(console, "info").mockImplementation(() => {});
    const player = createPlayer({ createContext: rig.factory, now: rig.now });
    const first = player.play(stubBuffer(), 1, "a");
    await flush();
    await expect(player.play(stubBuffer(), 1, "b")).rejects.toBeInstanceOf(PlaybackBusyError);
    expect(rig.sources).toHaveLength(1);
    rig.sources[0].onended?.();
    await first;
    const again = player.play(stubBuffer(), 1, "c");
    await flush();
    expect(rig.sources).toHaveLength(2);
    rig.sources[1].onended?.();
    await again;
    vi.restoreAllMocks();
  });

  it.each([-0.1, 1.1, Number.NaN])("rejects outputGain %s with ConfigError", async (g) => {
    const rig = makeRig();
    const player = createPlayer({ createContext: rig.factory, now: rig.now });
    await expect(player.play(stubBuffer(), g, "x")).rejects.toBeInstanceOf(ConfigError);
    expect(rig.sources).toHaveLength(0);
  });

  it("rejects a 44100 Hz buffer with ConfigError", async () => {
    const rig = makeRig();
    const player = createPlayer({ createContext: rig.factory, now: rig.now });
    await expect(player.play(stubBuffer(44100), 1, "x")).rejects.toBeInstanceOf(ConfigError);
    expect(rig.sources).toHaveLength(0);
  });

  it("wraps a resume rejection in StageError('playback') and clears busy", async () => {
    const rig = makeRig("suspended", async () => {
      throw new Error("blocked");
    });
    vi.spyOn(console, "info").mockImplementation(() => {});
    const player = createPlayer({ createContext: rig.factory, now: rig.now });
    const err = await player.play(stubBuffer(), 1, "x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StageError);
    expect((err as StageError).stage).toBe("playback");
    // Not busy any more: the next call fails again with StageError, not the busy error.
    const err2 = await player.play(stubBuffer(), 1, "x").catch((e: unknown) => e);
    expect(err2).toBeInstanceOf(StageError);
    vi.restoreAllMocks();
  });
});

describe("toPlaybackBuffer", () => {
  const factory = (opts: { numberOfChannels: number; length: number; sampleRate: number }) => {
    const data = new Float32Array(opts.length);
    return {
      sampleRate: opts.sampleRate,
      length: opts.length,
      duration: opts.length / opts.sampleRate,
      getChannelData: () => data,
    };
  };

  it("creates a 48 kHz mono buffer and copies samples", () => {
    const samples = Float32Array.from([0, 0.5, -0.5, 1]);
    const buf = toPlaybackBuffer(samples, factory);
    expect(buf.sampleRate).toBe(48000);
    expect(buf.length).toBe(4);
    expect(Array.from(buf.getChannelData(0))).toEqual([0, 0.5, -0.5, 1]);
  });

  it("rejects NaN, |x| > 1 and empty input with StageError('playback')", () => {
    for (const bad of [
      Float32Array.from([0, Number.NaN]),
      Float32Array.from([0, 1.5]),
      new Float32Array(0),
    ]) {
      let caught: unknown;
      try {
        toPlaybackBuffer(bad, factory);
      } catch (e) {
        caught = e;
      }
      expect(caught).toBeInstanceOf(StageError);
      expect((caught as StageError).stage).toBe("playback");
    }
  });
});
