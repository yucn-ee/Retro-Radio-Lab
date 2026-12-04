/**
 * Unit tests for src/receiver/detectorMetrics.ts (task 13.2, Req 10.8, 10.10, 10.15).
 * The regression block reproduces the feasibility numbers of scripts/feasibility/detector.mjs
 * (service tone 8000 Hz carrier, 1200 Hz modulation, m 0.6, Ac 0.25, window 4800..28800).
 */
import { describe, expect, it } from "vitest";
import { FS } from "../../src/config/frequencyPlan";
import {
  ALIGN_MAX_LAG,
  alignedTrackingError,
  detectorEfficiency,
  rawRippleRatio,
  unalignedTrackingError,
} from "../../src/receiver/detectorMetrics";
import { detectorChain, rcDetect } from "../../src/receiver/rcDetector";

const TWO_PI = 2 * Math.PI;
const N = 48000;
const S0 = 4800;
const S1 = 28800;
const AC = 0.25;

/** Band-limited reference: sum of sinusoids, evaluated at t - delay (samples). */
function multiTone(n: number, delay: number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = (i - delay) / FS;
    out[i] =
      Math.sin(TWO_PI * 200 * t) + 0.5 * Math.sin(TWO_PI * 450 * t + 1) + 0.3 * Math.sin(TWO_PI * 700 * t + 2);
  }
  return out;
}

function service(fc: number, fm: number, m: number): { x: Float32Array; env: Float32Array } {
  const x = new Float32Array(N);
  const env = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const t = i / FS;
    env[i] = AC * (1 + m * Math.sin(TWO_PI * fm * t));
    x[i] = env[i] * Math.sin(TWO_PI * fc * t);
  }
  return { x, env };
}

describe("alignedTrackingError", () => {
  it("is ~0 for a delayed, scaled and offset copy", () => {
    const ref = multiTone(4000, 0);
    for (const d of [-8, -3.4, 0, 2.5, 7.9, 8]) {
      const y = multiTone(4000, d);
      for (let i = 0; i < y.length; i++) y[i] = 2.5 * y[i] + 0.3;
      const r = alignedTrackingError(y, ref, 100, 3900);
      expect(r.te).toBeLessThan(0.02);
      // y is read at i + lag, so y delayed by d is matched at lag = d.
      expect(Math.abs(r.lag - d)).toBeLessThanOrEqual(0.5);
      expect(r.gain).toBeCloseTo(2.5, 1);
    }
  });

  it("keeps the lag inside +-ALIGN_MAX_LAG and rejects invalid windows", () => {
    const ref = multiTone(2000, 0);
    const r = alignedTrackingError(multiTone(2000, 20), ref, 100, 1900);
    // The fractional refinement runs +-0.9 sample around the best integer lag (feasibility port).
    expect(Math.abs(r.lag)).toBeLessThanOrEqual(ALIGN_MAX_LAG + 0.9 + 1e-9);
    expect(() => alignedTrackingError(ref, ref, -1, 1000)).toThrow(RangeError);
    expect(() => alignedTrackingError(ref, ref, 0, 2001)).toThrow(RangeError);
    expect(() => alignedTrackingError(ref, ref, 100, 110)).toThrow(RangeError);
  });

  it("returns Infinity for a silent output or a silent reference", () => {
    const ref = multiTone(2000, 0);
    const silent = new Float32Array(2000);
    expect(alignedTrackingError(silent, ref, 100, 1900).te).toBe(Infinity);
    expect(alignedTrackingError(silent.fill(0.4), ref, 100, 1900).te).toBe(Infinity); // DC only
    expect(alignedTrackingError(ref, new Float32Array(2000), 100, 1900).te).toBe(Infinity);
  });

  it("unaligned error shows the historical delay problem; aligned removes it", () => {
    const ref = multiTone(4000, 0);
    const y = multiTone(4000, 5);
    const un = unalignedTrackingError(y, ref, 100, 3900);
    const al = alignedTrackingError(y, ref, 100, 3900).te;
    expect(un).toBeGreaterThan(0.2);
    expect(al).toBeLessThan(0.02);
  });
});

describe("detectorEfficiency", () => {
  it("is 1 for an ideal constant envelope and scales with the mean", () => {
    const y = new Float32Array(1000).fill(0.25);
    expect(detectorEfficiency(y, 0.25, 100, 900)).toBeCloseTo(1, 6);
    expect(detectorEfficiency(y, 0.5, 100, 900)).toBeCloseTo(0.5, 6);
  });

  it("decreases for small tau on a test tone", () => {
    const { x } = service(8000, 1200, 0.6);
    const etas = [20, 100, 400, 1500].map((tau) => detectorEfficiency(rcDetect(x, tau), AC, S0, S1));
    for (let i = 1; i < etas.length; i++) expect(etas[i]).toBeGreaterThan(etas[i - 1]);
    expect(etas[0]).toBeLessThan(0.6);
  });

  it("rejects a bad carrier amplitude or window", () => {
    const y = new Float32Array(100);
    expect(() => detectorEfficiency(y, 0, 0, 50)).toThrow(RangeError);
    expect(() => detectorEfficiency(y, NaN, 0, 50)).toThrow(RangeError);
    expect(() => detectorEfficiency(y, 1, 0, 101)).toThrow(RangeError);
  });
});

describe("rawRippleRatio", () => {
  it("measures a known carrier-frequency ripple", () => {
    // 8000 Hz carrier: period 6 samples. y = 1 + 0.1 sin(carrier + 30 deg): the samples hit the
    // sine peaks (phase 30 deg grid), so peak-to-peak is 0.2 and the mean is 1.
    const y = new Float32Array(4000);
    for (let i = 0; i < y.length; i++) y[i] = 1 + 0.1 * Math.sin((TWO_PI * 8000 * i) / FS + Math.PI / 6);
    expect(rawRippleRatio(y, 8000, 100, 3900)).toBeCloseTo(0.2, 2);
  });

  it("is ~0 for a constant, Infinity for a silent trace, and rejects bad arguments", () => {
    expect(rawRippleRatio(new Float32Array(2000).fill(0.3), 8000, 0, 2000)).toBeCloseTo(0, 6);
    expect(rawRippleRatio(new Float32Array(2000), 8000, 0, 2000)).toBe(Infinity);
    expect(() => rawRippleRatio(new Float32Array(2000), 0, 0, 2000)).toThrow(RangeError);
    expect(() => rawRippleRatio(new Float32Array(2000), 30000, 0, 2000)).toThrow(RangeError);
    expect(() => rawRippleRatio(new Float32Array(10), 8000, 0, 10)).toThrow(RangeError);
  });
});

describe("feasibility regression: service tone 8000 / 1200 Hz / m 0.6", () => {
  const { x, env } = service(8000, 1200, 0.6);
  const envPost = detectorChain(env);

  function measure(tau: number) {
    const y = rcDetect(x, tau);
    const post = detectorChain(y);
    return {
      eta: detectorEfficiency(y, AC, S0, S1),
      postTe: alignedTrackingError(post, envPost, S0, S1).te,
      rawAligned: alignedTrackingError(y, env, S0, S1).te,
      rawUnaligned: unalignedTrackingError(y, env, S0, S1),
      ripple: rawRippleRatio(y, 8000, S0, S1),
    };
  }

  it("tau 200 us passes post-chain TE <= 0.08 and eta >= 0.708", () => {
    const r = measure(200);
    expect(r.postTe).toBeLessThanOrEqual(0.08);
    expect(r.eta).toBeGreaterThanOrEqual(0.708);
    // Feasibility table (detector-optb-final-1200-06): ripple 0.819, raw TE 0.370, eta 0.738, post TE 0.0093.
    expect(r.ripple).toBeCloseTo(0.819, 2);
    expect(r.rawAligned).toBeCloseTo(0.37, 2);
    expect(r.eta).toBeCloseTo(0.738, 3);
    expect(r.postTe).toBeCloseTo(0.0093, 3);
  });

  it("tau 100 us fails the efficiency criterion (eta ~ 0.64) while post-chain TE stays small", () => {
    const r = measure(100);
    expect(r.eta).toBeLessThan(0.708);
    // Feasibility table: ripple 1.320, raw TE 0.645, eta 0.641, post TE 0.0065.
    expect(r.eta).toBeCloseTo(0.641, 3);
    expect(r.ripple).toBeCloseTo(1.32, 2);
    expect(r.rawAligned).toBeCloseTo(0.645, 2);
    expect(r.postTe).toBeCloseTo(0.0065, 3);
  });

  it("raw trace: aligned error is below the unaligned (historical) error", () => {
    const r = measure(200);
    expect(r.rawAligned).toBeLessThan(r.rawUnaligned);
  });
});
