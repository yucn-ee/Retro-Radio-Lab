import { describe, expect, it } from "vitest";
import type { ReceiverTaps } from "../../src/audio/receiver";
import { summarizeTaps } from "../../src/verify/receiverCheck";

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
