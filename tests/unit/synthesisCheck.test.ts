import { describe, expect, it } from "vitest";
import { PEAK_LIMIT, summarizeSynthesis } from "../../src/verify/synthesisCheck";

function fake(
  opts: { sampleRate?: number; length?: number; channels?: number; data?: Float32Array } = {},
) {
  const length = opts.length ?? 48000;
  const data =
    opts.data ?? Float32Array.from({ length }, (_, i) => PEAK_LIMIT * Math.sin(i * 0.01));
  return {
    sampleRate: opts.sampleRate ?? 48000,
    length,
    numberOfChannels: opts.channels ?? 1,
    getChannelData: () => data,
  };
}

function withSample(value: number, index = 10): Float32Array {
  const d = new Float32Array(48000);
  d[index] = value;
  return d;
}

describe("summarizeSynthesis", () => {
  it("passes a valid buffer", () => {
    const s = summarizeSynthesis(fake());
    expect(s.pass).toBe(true);
    expect(s.finite).toBe(true);
    expect(s.firstNonFiniteIndex).toBeNull();
    expect(s.reasons).toEqual([]);
    expect(s.peak).toBeLessThanOrEqual(0.9 + 1e-6);
  });

  it("accepts a peak within tolerance and rejects one clearly above", () => {
    expect(summarizeSynthesis(fake({ data: withSample(0.9 + 1e-7) })).pass).toBe(true);
    const s = summarizeSynthesis(fake({ data: withSample(0.9 + 1e-3) }));
    expect(s.pass).toBe(false);
    expect(s.reasons.some((r) => r.includes("peak"))).toBe(true);
  });

  it("reports NaN and Infinity with the first bad index", () => {
    for (const bad of [NaN, Infinity]) {
      const s = summarizeSynthesis(fake({ data: withSample(bad, 123) }));
      expect(s.finite).toBe(false);
      expect(s.firstNonFiniteIndex).toBe(123);
      expect(s.pass).toBe(false);
    }
  });

  it("fails wrong sampleRate, length and channel count", () => {
    const rate = summarizeSynthesis(fake({ sampleRate: 44100 }));
    const len = summarizeSynthesis(fake({ length: 47999, data: new Float32Array(47999) }));
    const ch = summarizeSynthesis(fake({ channels: 2 }));
    for (const s of [rate, len, ch]) {
      expect(s.pass).toBe(false);
      expect(s.reasons.length).toBeGreaterThan(0);
    }
    expect(rate.reasons[0]).toContain("sampleRate");
    expect(len.reasons[0]).toContain("length");
    expect(ch.reasons[0]).toContain("numberOfChannels");
  });
});
