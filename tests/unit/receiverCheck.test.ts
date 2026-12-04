import { describe, expect, it } from "vitest";
import type { ReceiverTaps } from "../../src/audio/receiver";
import { summarizeNormalized, summarizeTaps, toDbfs } from "../../src/verify/receiverCheck";

const N = 48000;

function taps(over: Partial<ReceiverTaps> = {}): ReceiverTaps {
  return {
    bpf: new Float32Array(N).fill(0.4),
    rectifier: new Float32Array(N).fill(0.3),
    lpf: new Float32Array(N).fill(0.2),
    hpf: new Float32Array(N).fill(0.001),
    sampleRate: 48000,
    ...over,
  };
}

describe("summarizeTaps", () => {
  it("passes for finite, non-silent, correctly sized taps", () => {
    const s = summarizeTaps(taps(), N);
    expect(s.pass).toBe(true);
    expect(s.reasons).toEqual([]);
    expect(s.lpfMeanSteady).toBeCloseTo(0.2);
    expect(s.hpfMeanSteady).toBeCloseTo(0.001);
  });

  it("fails on wrong length", () => {
    const s = summarizeTaps(taps({ lpf: new Float32Array(10).fill(0.1) }), N);
    expect(s.pass).toBe(false);
    expect(s.reasons.join()).toContain("lpf length");
  });

  it("fails on NaN", () => {
    const t = taps();
    t.hpf[3] = Number.NaN;
    const s = summarizeTaps(t, N);
    expect(s.pass).toBe(false);
    expect(s.hpf.finite).toBe(false);
  });

  it("fails on a silent tap", () => {
    const s = summarizeTaps(taps({ rectifier: new Float32Array(N) }), N);
    expect(s.pass).toBe(false);
    expect(s.reasons.join()).toContain("rectifier is silent");
  });

  it("fails when BPF peak >= 1 or rectifier is negative", () => {
    const b = taps();
    b.bpf[0] = 1;
    expect(summarizeTaps(b, N).pass).toBe(false);
    const r = taps();
    r.rectifier[5] = -0.01;
    const s = summarizeTaps(r, N);
    expect(s.pass).toBe(false);
    expect(s.reasons.join()).toContain("rectifier min");
  });
});

describe("summarizeNormalized", () => {
  it("passes at -3 dBFS steady peak with a quieter fade region", () => {
    const y = new Float32Array(N).fill(0.1);
    y[10000] = Math.fround(10 ** (-3 / 20));
    y[100] = 0.5;
    const x = y.map((v) => v / 2);
    const s = summarizeNormalized(y, 4800, x);
    expect(s.pass).toBe(true);
    expect(s.steadyPeakDbfs).toBeCloseTo(-3, 5);
    expect(s.fadePeak).toBeCloseTo(0.5);
    expect(s.gain).toBeCloseTo(2);
  });

  it("fails when the steady peak is off target or the fade peak reaches 1", () => {
    const y = new Float32Array(N).fill(0.1);
    const s = summarizeNormalized(y, 4800);
    expect(s.pass).toBe(false);
    expect(s.reasons.join()).toContain("steady peak");
    const z = new Float32Array(N).fill(0.1);
    z[10000] = Math.fround(10 ** (-3 / 20));
    z[5] = 1;
    expect(summarizeNormalized(z, 4800).reasons.join()).toContain("fade peak");
    expect(toDbfs(0)).toBe(-Infinity);
  });
});
