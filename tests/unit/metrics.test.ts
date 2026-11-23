import { describe, expect, it } from "vitest";
import { StageError } from "../../src/audio/offline";
import { FS } from "../../src/config/frequencyPlan";
import { measureNre, measureSinad, measureThd } from "../../src/verify/metrics";

const LEN = 48000;
const TWO_PI = 2 * Math.PI;
const SLOW = 60000;

function make(fn: (n: number) => number): Float32Array {
  return Float32Array.from({ length: LEN }, (_, n) => fn(n));
}
const sine = (a: number, f: number, n: number, d = 0) => a * Math.sin((TWO_PI * f * (n - d)) / FS);

/** Deterministic LCG noise in [-1, 1). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 4294967296) * 2 - 1;
  };
}

describe("Task 9.2: SINAD, THD and NRE", () => {
  it("THD equals 100*h for a tone with a known 2nd harmonic", () => {
    for (const h of [0, 0.01, 0.05, 0.2]) {
      const y = make((n) => sine(0.3, 1000, n) + sine(0.3 * h, 2000, n, 0.2));
      expect(measureThd(y, 1000)).toBeCloseTo(100 * h, 3);
    }
  });

  it("NRE is below 0.1 % and the delay is recovered for fractional delays", () => {
    for (const f of [1000, 1400]) {
      const period = FS / f;
      for (const d of [0, 0.37, 13.5, 120.25, -57.8]) {
        const y = make((n) => sine(0.4, f, n, d) + 0.05);
        const r = measureNre(y, f);
        expect(r.nrePct).toBeLessThan(0.1);
        const expected = ((((d % period) + period) % period) / FS) * 1000;
        // Compare on the circle: 0 and the period are the same delay.
        const diff = Math.abs(r.delayMs - expected);
        const circ = Math.min(diff, (period / FS) * 1000 - diff);
        expect(circ).toBeLessThan(1e-3);
      }
    }
  }, SLOW);

  it("is invariant to gain (float32 rounding limits agreement to ~1e-4 dB)", () => {
    const rnd = lcg(12345);
    const base = Array.from({ length: LEN }, (_, n) =>
      sine(0.3, 1000, n) + sine(0.006, 2000, n, 0.3) + 0.002 * rnd());
    const ys = [1, 5, 0.01].map((g) => Float32Array.from(base, (v) => g * v));
    const ref = {
      sinad: measureSinad(ys[0], 1000),
      thd: measureThd(ys[0], 1000),
      nre: measureNre(ys[0], 1000).nrePct,
    };
    for (const y of ys.slice(1)) {
      expect(Math.abs(measureSinad(y, 1000) - ref.sinad)).toBeLessThan(1e-4);
      expect(Math.abs(measureThd(y, 1000) - ref.thd)).toBeLessThan(1e-4);
      expect(Math.abs(measureNre(y, 1000).nrePct - ref.nre)).toBeLessThan(1e-4);
    }
  }, SLOW);

  it("gives a high SINAD for a clean tone and 20*log10(1/r) for an added 1500 Hz tone", () => {
    expect(measureSinad(make((n) => sine(0.3, 1000, n)), 1000)).toBeGreaterThan(90);
    for (const r of [0.1, 0.01]) {
      const y = make((n) => sine(0.3, 1000, n) + sine(0.3 * r, 1500, n, 0.4));
      expect(Math.abs(measureSinad(y, 1000) - 20 * Math.log10(1 / r))).toBeLessThan(0.01);
    }
  }, SLOW);

  it("ignores a DC offset for SINAD", () => {
    const rnd = lcg(7);
    const noise = Array.from({ length: LEN }, () => 0.01 * rnd());
    const a = make((n) => sine(0.3, 1000, n) + noise[n]);
    const b = make((n) => sine(0.3, 1000, n) + noise[n] + 0.2);
    expect(Math.abs(measureSinad(a, 1000) - measureSinad(b, 1000))).toBeLessThan(1e-3);
  }, SLOW);

  it("rejects invalid inputs", () => {
    const ok = make((n) => sine(0.3, 1000, n));
    expect(() => measureSinad(new Float32Array(28799).fill(0.1), 1000)).toThrow(RangeError);
    expect(() => measureThd(ok, 1001)).toThrow(RangeError);
    expect(() => measureNre(ok, 0)).toThrow(RangeError);
    expect(() => measureSinad(ok, NaN)).toThrow(RangeError);
    const bad = ok.slice();
    bad[10000] = NaN;
    try {
      measureThd(bad, 1000);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(StageError);
      expect((e as StageError).stage).toBe("metrics");
    }
    const outside = ok.slice();
    outside[100] = NaN;
    expect(() => measureThd(outside, 1000)).not.toThrow();
    expect(() => measureSinad(new Float32Array(LEN), 1000)).toThrow(RangeError);
    expect(() => measureNre(new Float32Array(LEN).fill(0.3), 1000)).toThrow(RangeError);
  });

  it("uses only samples 4800..28799", () => {
    const rnd = lcg(99);
    const a = make((n) => sine(0.3, 1000, n) + sine(0.01, 2000, n) + 0.002 * rnd());
    const b = a.slice();
    for (let i = 0; i < 4800; i++) b[i] = 0.9;
    for (let i = 28800; i < LEN; i++) b[i] = -0.7;
    expect(measureSinad(b, 1000)).toBe(measureSinad(a, 1000));
    expect(measureThd(b, 1000)).toBe(measureThd(a, 1000));
    expect(measureNre(b, 1000)).toEqual(measureNre(a, 1000));
  }, SLOW);
});
