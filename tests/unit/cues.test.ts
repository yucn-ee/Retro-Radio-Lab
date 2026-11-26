import { describe, expect, it } from "vitest";
import {
  CUE_DEFINITIONS,
  CUE_SOURCE_LABELS,
  LOOP_DISCONTINUITY_MAX,
  STATIC_LOOP_MIN_SAMPLES,
  createCueController,
  generateNoise,
  loopDiscontinuity,
  makeLoopCue,
  type CueContext,
  type CueData,
  type CueId,
} from "../../src/receiver";

const FS = 48000;

function tone(n: number): Float32Array {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = 0.7 * Math.sin((2 * Math.PI * 1400 * i) / FS + 0.3);
  return x;
}

describe("loop boundary", () => {
  it("1400 Hz tone loop: first/last jump within 0.01 of peak, input untouched", () => {
    const src = tone(FS);
    const copy = src.slice();
    const cue = makeLoopCue("rx.whistle.1090", src);
    expect(cue.loopDiscontinuity).toBeLessThanOrEqual(LOOP_DISCONTINUITY_MAX);
    expect(loopDiscontinuity(cue.samples)).toBeLessThanOrEqual(LOOP_DISCONTINUITY_MAX);
    expect(src).toEqual(copy);
    expect(cue.samples.length).toBeGreaterThan(FS / 2);
  });

  it("static noise loop: at least 4 s, jump within 0.01 of peak", () => {
    const noise = generateNoise(Math.round(4.5 * FS));
    const cue = makeLoopCue("amb.static.loop", noise, {
      minLoopSamples: STATIC_LOOP_MIN_SAMPLES,
    });
    expect(cue.samples.length).toBeGreaterThanOrEqual(STATIC_LOOP_MIN_SAMPLES);
    expect(cue.loopDiscontinuity).toBeLessThanOrEqual(LOOP_DISCONTINUITY_MAX);
  });

  it("speech-shaped buffer: ends inside the trailing silence, no speech cut", () => {
    const x = new Float32Array(3 * FS);
    for (let i = 5000; i < 2 * FS; i++) x[i] = 0.8 * Math.sin(i * 0.05) * Math.sin(i * 0.0007);
    const cue = makeLoopCue("rx.station.id", x, { settle: 0, minLoopSamples: x.length - Math.round(0.25 * FS) });
    expect(cue.loopDiscontinuity).toBeLessThanOrEqual(LOOP_DISCONTINUITY_MAX);
    expect(cue.samples.length).toBeGreaterThanOrEqual(x.length - Math.round(0.25 * FS));
  });

  it("throws StageError when no loop point exists", () => {
    const ramp = new Float32Array(4000);
    for (let i = 0; i < ramp.length; i++) ramp[i] = i / ramp.length;
    expect(() => makeLoopCue("rx.whistle.1090", ramp, { settle: 0, minLoopSamples: 2000 })).toThrow(/cue/);
  });
});

describe("cue labels", () => {
  it("every cue has a valid source label and playback mix label", () => {
    for (const def of Object.values(CUE_DEFINITIONS)) {
      expect(CUE_SOURCE_LABELS).toContain(def.label);
      expect(def.playbackLabel).toBe("playback mix");
    }
    expect(CUE_DEFINITIONS["rx.whistle.1090"].label).toBe("AM pipeline render");
    expect(CUE_DEFINITIONS["amb.static.loop"].label).toBe("AM pipeline render");
    expect(CUE_DEFINITIONS["rx.station.id"].inputLabel).toBe("pre-recorded audio");
    expect(CUE_SOURCE_LABELS).toHaveLength(4);
  });

  it("makeLoopCue carries the definition labels", () => {
    const cue = makeLoopCue("rx.whistle.1090", tone(FS));
    expect(cue.label).toBe("AM pipeline render");
    expect(cue.playbackLabel).toBe("playback mix");
  });
});

// --- controller with a stub context -------------------------------------------------------------

interface StubSource {
  buffer: unknown;
  loop: boolean;
  onended: (() => void) | null;
  started: boolean;
  stoppedAt: number | null;
  connect(): void;
  disconnect(): void;
  start(): void;
  stop(t?: number): void;
}

function stubContext(state = "suspended") {
  const sources: StubSource[] = [];
  const ramps: number[][] = [];
  let created = 0;
  const ctx = {
    state,
    sampleRate: 48000,
    destination: {},
    currentTime: 1,
    async resume() {
      ctx.state = "running";
    },
    createBufferSource() {
      const s: StubSource = {
        buffer: null,
        loop: false,
        onended: null,
        started: false,
        stoppedAt: null,
        connect() {},
        disconnect() {},
        start() {
          s.started = true;
        },
        stop(t) {
          s.stoppedAt = t ?? 0;
        },
      };
      sources.push(s);
      return s;
    },
    createGain() {
      const g = {
        gain: {
          value: 0,
          cancelScheduledValues() {},
          setValueAtTime(v: number) {
            g.gain.value = v;
          },
          linearRampToValueAtTime(v: number, t: number) {
            ramps.push([v, t]);
          },
        },
        connect() {},
        disconnect() {},
      };
      return g;
    },
  };
  return { ctx: ctx as unknown as CueContext, sources, ramps, made: () => created, bump: () => created++ };
}

const factory = (o: { length: number; sampleRate: number }) => {
  const data = new Float32Array(o.length);
  return { sampleRate: o.sampleRate, length: o.length, duration: o.length / o.sampleRate, getChannelData: () => data };
};

function cue(id: CueId): CueData {
  return { ...makeLoopCue("rx.whistle.1090", tone(FS)), id, channel: CUE_DEFINITIONS[id].channel };
}

describe("cue controller", () => {
  it("creates no AudioContext until start() and loops with fades", async () => {
    const s = stubContext();
    let calls = 0;
    const c = createCueController({
      createContext: () => {
        calls++;
        return s.ctx;
      },
      bufferFactory: factory,
    });
    expect(calls).toBe(0);
    expect(c.contextCreated).toBe(false);
    await c.start(cue("rx.whistle.1090"), 0.5);
    expect(calls).toBe(1);
    expect(s.sources[0].loop).toBe(true);
    expect(s.sources[0].started).toBe(true);
    expect(s.ramps[0][0]).toBe(0.5);
    expect(s.ramps[0][1]).toBeGreaterThan(1);
  });

  it("switching cues on one channel fades the old one out and never stacks", async () => {
    const s = stubContext("running");
    const c = createCueController({ createContext: () => s.ctx, bufferFactory: factory });
    await c.start(cue("rx.whistle.1090"), 0.5);
    await c.start(cue("rx.station.id"), 0.5);
    expect(s.sources).toHaveLength(2);
    expect(s.sources[0].stoppedAt).toBeGreaterThan(1);
    expect(s.sources[1].stoppedAt).toBeNull();
    expect(c.active("rx")).toBe("rx.station.id");
  });

  it("same cue again only changes gain; static runs on its own channel", async () => {
    const s = stubContext("running");
    const c = createCueController({ createContext: () => s.ctx, bufferFactory: factory });
    await c.start(cue("rx.whistle.1090"), 0.5);
    await c.start(cue("rx.whistle.1090"), 0.8);
    await c.start(cue("amb.static.loop"), 0.2);
    expect(s.sources).toHaveLength(2);
    expect(c.active("rx")).toBe("rx.whistle.1090");
    expect(c.active("amb")).toBe("amb.static.loop");
    c.stopAll();
    expect(s.sources[0].stoppedAt).not.toBeNull();
    expect(s.sources[1].stoppedAt).not.toBeNull();
    expect(c.active("rx")).toBeNull();
  });

  it("rejects a gain outside [0, 1]", async () => {
    const s = stubContext("running");
    const c = createCueController({ createContext: () => s.ctx, bufferFactory: factory });
    await expect(c.start(cue("rx.whistle.1090"), 1.5)).rejects.toThrow(/gain/);
  });
});
