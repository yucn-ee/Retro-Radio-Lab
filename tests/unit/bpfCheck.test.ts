import { describe, expect, it } from "vitest";
import { summarizeBpf } from "../../src/verify/bpfCheck";

function fake(
  opts: { sampleRate?: number; length?: number; channels?: number; data?: Float32Array } = {},
) {
  const length = opts.length ?? 48000;
  const data = opts.data ?? Float32Array.from({ length }, (_, i) => 0.3 * Math.sin(i * 0.01));
  return {
    sampleRate: opts.sampleRate ?? 48000,
    length,
    numberOfChannels: opts.channels ?? 1,
    getChannelData: () => data,
  };
}

describe("summarizeBpf", () => {
  it("passes a valid non-silent buffer and reports peakRatio", () => {
    const s = summarizeBpf(fake(), 0.6);
    expect(s.pass).toBe(true);
    expect(s.reasons).toEqual([]);
    expect(s.peak).toBeGreaterThan(0.29);
    expect(s.peakRatio).toBeCloseTo(s.peak / 0.6, 12);
  });

  it("fails a silent buffer", () => {
    const s = summarizeBpf(fake({ data: new Float32Array(48000) }), 0.6);
    expect(s.pass).toBe(false);
    expect(s.reasons.join(" ")).toMatch(/silent/);
  });

  it("fails on a non-finite sample and reports its index", () => {
    const d = new Float32Array(48000).fill(0.1);
    d[7] = Number.NaN;
    const s = summarizeBpf(fake({ data: d }), 0.6);
    expect(s.pass).toBe(false);
    expect(s.finite).toBe(false);
    expect(s.firstNonFiniteIndex).toBe(7);
  });

  it("fails on wrong sample rate, length and channel count", () => {
    expect(summarizeBpf(fake({ sampleRate: 44100 }), 0.6).pass).toBe(false);
    expect(summarizeBpf(fake({ length: 100 }), 0.6).pass).toBe(false);
    expect(summarizeBpf(fake({ channels: 2 }), 0.6).pass).toBe(false);
  });
});
