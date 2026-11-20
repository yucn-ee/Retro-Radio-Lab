import { describe, expect, it } from "vitest";
import { ConfigError, StageError } from "../../src/audio/offline";
import { TARGET_PEAK, normalizeDetectorOutput } from "../../src/audio/receiver";

const FS = 48000;
const SETTLE = 4800;

function tone(n: number, amp = 0.3, f = 1000): Float32Array {
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = amp * Math.sin((2 * Math.PI * f * i) / FS);
  return x;
}

function stageOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (e) {
    return e instanceof StageError ? e.stage : `other:${String(e)}`;
  }
  return undefined;
}

describe("normalizeDetectorOutput", () => {
  it("sets the steady-state peak to -3 dBFS (float32 target, within 1e-6)", () => {
    const x = tone(48000);
    const y = normalizeDetectorOutput(x, FS);
    let peak = 0;
    for (let n = SETTLE; n < y.length; n++) peak = Math.max(peak, Math.abs(y[n]));
    expect(Math.abs(peak - TARGET_PEAK)).toBeLessThan(1e-6);
  });

  it("scales the steady part linearly (shape unchanged)", () => {
    const x = tone(48000);
    const y = normalizeDetectorOutput(x, FS);
    const g = y[SETTLE + 7] / x[SETTLE + 7];
    for (let n = SETTLE; n < x.length; n++) {
      if (Math.abs(x[n]) > 1e-3) expect(Math.abs(y[n] / x[n] / g - 1)).toBeLessThan(1e-6);
    }
  });

  it("fades in: y[0] = 0, monotonic rise on DC, below 0 dBFS with a 1.3x transient", () => {
    const dc = new Float32Array(48000).fill(0.2);
    const yd = normalizeDetectorOutput(dc, FS);
    expect(yd[0]).toBe(0);
    for (let n = 1; n < SETTLE; n++) expect(yd[n]).toBeGreaterThanOrEqual(yd[n - 1]);
    expect(yd[SETTLE - 1] / yd[SETTLE]).toBeGreaterThan(0.999);

    const x = tone(48000);
    for (let n = 0; n < SETTLE; n++) x[n] += 0.39 * Math.exp(-n / 480);
    const y = normalizeDetectorOutput(x, FS);
    expect(y[0]).toBe(0);
    for (let n = 0; n < SETTLE; n++) expect(Math.abs(y[n])).toBeLessThan(1);
    const gain = TARGET_PEAK / 0.3;
    expect(Math.abs(y[SETTLE - 1] - gain * x[SETTLE - 1])).toBeLessThan(1e-3);
  });

  it("does not modify the input and returns a new array of the same length", () => {
    const x = tone(10000);
    const copy = x.slice();
    const y = normalizeDetectorOutput(x, FS);
    expect(y).not.toBe(x);
    expect(y.length).toBe(x.length);
    expect(Array.from(x)).toEqual(Array.from(copy));
  });

  it("is invariant to input scaling", () => {
    const x = tone(20000);
    const x5 = x.map((v) => v * 5);
    const a = normalizeDetectorOutput(x, FS);
    const b = normalizeDetectorOutput(x5, FS);
    for (let n = 0; n < a.length; n++) expect(Math.abs(a[n] - b[n])).toBeLessThan(1e-6);
  });

  it("throws ConfigError for a bad fs or too short a buffer", () => {
    const x = tone(48000);
    for (const fs of [44100, 0, Number.NaN]) {
      expect(() => normalizeDetectorOutput(x, fs)).toThrow(ConfigError);
    }
    expect(() => normalizeDetectorOutput(tone(4800), FS)).toThrow(ConfigError);
    expect(() => normalizeDetectorOutput(tone(100), FS)).toThrow(ConfigError);
  });

  it("throws StageError(normalize) for non-finite samples", () => {
    for (const bad of [Number.NaN, Infinity]) {
      const x = tone(48000);
      x[100] = bad;
      expect(stageOf(() => normalizeDetectorOutput(x, FS))).toBe("normalize");
    }
  });

  it("throws StageError(normalize) for a silent steady state", () => {
    const x = new Float32Array(48000);
    x[100] = 0.5;
    expect(stageOf(() => normalizeDetectorOutput(x, FS))).toBe("normalize");
  });

  it("throws StageError(normalize) instead of clipping a fade-region spike", () => {
    const x = tone(48000);
    x[4000] = 30;
    expect(stageOf(() => normalizeDetectorOutput(x, FS))).toBe("normalize");
  });
});
