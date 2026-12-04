import { describe, expect, it } from "vitest";
import { StageError } from "../../src/audio/offline";
import {
  DETECTOR_HPF_HZ,
  DETECTOR_HPF_ORDER,
  DETECTOR_LPF_HZ,
  DETECTOR_LPF_ORDER,
} from "../../src/audio/receiver";
import { FS } from "../../src/config/frequencyPlan";
import { designButterworthHighpass, designButterworthLowpass } from "../../src/dsp/sos";
import { detectorChain, rcDecayFactor, rcDetect } from "../../src/receiver/rcDetector";

/** Port of scripts/feasibility/lib.mjs rcDetector (float64), used as the numeric reference. */
function referenceRc(x: Float32Array, tauUs: number): Float64Array {
  const d = Math.exp(-1 / (tauUs * 1e-6 * FS));
  const y = new Float64Array(x.length);
  let h = 0;
  for (let n = 0; n < x.length; n++) {
    const dec = h * d;
    h = x[n] > dec ? x[n] : dec;
    y[n] = h;
  }
  return y;
}

describe("rcDecayFactor", () => {
  it("equals exp(-1/(tau*1e-6*fs))", () => {
    expect(rcDecayFactor(1000, 1000)).toBeCloseTo(Math.exp(-1), 12);
    expect(rcDecayFactor(200, FS)).toBeCloseTo(Math.exp(-1 / (200e-6 * FS)), 12);
  });
  it("is in (0, 1) and grows with tau", () => {
    expect(rcDecayFactor(20, FS)).toBeLessThan(rcDecayFactor(2000, FS));
    expect(rcDecayFactor(2000, FS)).toBeLessThan(1);
    expect(rcDecayFactor(20, FS)).toBeGreaterThan(0);
  });
  it("throws RangeError outside [20, 2000] us or for a bad fs", () => {
    expect(() => rcDecayFactor(19.99, FS)).toThrow(RangeError);
    expect(() => rcDecayFactor(2000.01, FS)).toThrow(RangeError);
    expect(() => rcDecayFactor(100, 0)).toThrow(RangeError);
    expect(() => rcDecayFactor(100, NaN)).toThrow(RangeError);
  });
});

describe("rcDetect", () => {
  it("matches hand-computed values (decay first, then diode comparison)", () => {
    // tau 1000 us at fs 1000 Hz: d = e^-1
    const d = Math.exp(-1);
    const x = Float32Array.from([1, 0, 0.5, 0.1, -3]);
    const y = rcDetect(x, 1000, 1000);
    // n0: dec 0 -> 1 > 0 -> h=1; n1: dec d -> 0 < d -> d; n2: dec d^2 =0.1353 <0.5 -> 0.5;
    // n3: dec 0.5d=0.1839 > 0.1 -> 0.5d; n4: dec 0.5d^2 > -3 -> 0.5d^2
    const expected = [1, d, 0.5, 0.5 * d, 0.5 * d * d];
    expect(Array.from(y)).toHaveLength(5);
    for (let i = 0; i < 5; i++) expect(y[i]).toBeCloseTo(expected[i], 6);
  });

  it("never goes below zero for a non-negative start and ignores negative input", () => {
    const y = rcDetect(Float32Array.from([-1, -2, -3]), 100);
    expect(Array.from(y)).toEqual([0, 0, 0]);
  });

  it("matches the feasibility-script recurrence on a 8000 Hz AM test tone", () => {
    const n = 4800;
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      x[i] = 0.25 * (1 + 0.6 * Math.sin((2 * Math.PI * 1200 * i) / FS)) * Math.sin((2 * Math.PI * 8000 * i) / FS);
    }
    for (const tau of [20, 158, 335, 2000]) {
      const got = rcDetect(x, tau);
      const ref = referenceRc(x, tau);
      let maxDiff = 0;
      for (let i = 0; i < n; i++) maxDiff = Math.max(maxDiff, Math.abs(got[i] - ref[i]));
      expect(maxDiff).toBeLessThan(1e-6);
    }
  });

  it("returns a new array and leaves the input untouched", () => {
    const x = Float32Array.from([0.2, 0.4, 0.1]);
    const copy = Float32Array.from(x);
    const y = rcDetect(x, 100);
    expect(y).not.toBe(x);
    expect(Array.from(x)).toEqual(Array.from(copy));
  });

  it("accepts the tau bounds and rejects values outside them", () => {
    const x = Float32Array.from([0.1, 0.2]);
    expect(() => rcDetect(x, 20)).not.toThrow();
    expect(() => rcDetect(x, 2000)).not.toThrow();
    expect(() => rcDetect(x, 19)).toThrow(RangeError);
    expect(() => rcDetect(x, 2001)).toThrow(RangeError);
    expect(() => rcDetect(x, NaN)).toThrow(RangeError);
    expect(() => rcDetect(x, Infinity)).toThrow(RangeError);
  });

  it("throws StageError('detector') on a non-finite input sample", () => {
    for (const bad of [NaN, Infinity, -Infinity]) {
      let err: unknown;
      try {
        rcDetect(Float32Array.from([0.1, bad, 0.2]), 100);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(StageError);
      expect((err as StageError).stage).toBe("detector");
    }
  });
});

describe("detectorChain", () => {
  it("equals the Milestone 1 LPF then HPF cascade (constants imported, not duplicated)", () => {
    expect(DETECTOR_LPF_HZ).toBe(2500);
    expect(DETECTOR_HPF_HZ).toBe(20);
    const lpf = designButterworthLowpass(FS, DETECTOR_LPF_HZ, DETECTOR_LPF_ORDER);
    const hpf = designButterworthHighpass(FS, DETECTOR_HPF_HZ, DETECTOR_HPF_ORDER);
    expect(lpf).toHaveLength(2);
    expect(hpf).toHaveLength(1);
    const x = new Float32Array(2000);
    for (let i = 0; i < x.length; i++) x[i] = 0.3 + 0.1 * Math.sin((2 * Math.PI * 500 * i) / FS);
    const y = detectorChain(x);
    expect(y).toHaveLength(x.length);
    // DC is blocked and the 500 Hz tone passes: the tail mean is near zero, amplitude near 0.1.
    const tail = Array.from(y.slice(1500));
    const mean = tail.reduce((a, b) => a + b, 0) / tail.length;
    expect(Math.abs(mean)).toBeLessThan(0.02);
    expect(Math.max(...tail)).toBeGreaterThan(0.08);
  });

  it("removes the 8000 Hz carrier ripple of a raw RC trace", () => {
    const n = 9600;
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) x[i] = 0.25 * Math.sin((2 * Math.PI * 8000 * i) / FS);
    const z = detectorChain(rcDetect(x, 20));
    const tail = Array.from(z.slice(4800));
    expect(Math.max(...tail.map(Math.abs))).toBeLessThan(0.01);
  });

  it("throws StageError('detector') on a non-finite sample", () => {
    expect(() => detectorChain(Float32Array.from([0, NaN]))).toThrow(StageError);
  });
});
