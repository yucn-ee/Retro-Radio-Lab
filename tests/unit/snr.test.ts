import { describe, expect, it } from "vitest";
import { StageError } from "../../src/audio/offline";
import { ANALYSIS_WINDOW_END, ANALYSIS_WINDOW_START, FS } from "../../src/config/frequencyPlan";
import { designButterworthBandpass } from "../../src/dsp/sos";
import { BEARING_TARGET_DEG, antennaGain } from "../../src/receiver/antennaModel";
import {
  NOISE_SEED,
  NOISE_SIGMA,
  RF_PEAK_LIMIT,
  assertRfPeakBelowLimit,
  generateNoise,
} from "../../src/receiver/noiseSource";
import {
  measureSnr,
  measureSnrFromThreeRenders,
  snrDbFromPowers,
  snrDbFromSeparated,
  windowPower,
  type SnrBranch,
} from "../../src/receiver/snr";

const N = 48000;
const SOS = designButterworthBandpass(FS, 5500, 10500, 4); // MED-like band around 8000 Hz

function applySos(sos: ReturnType<typeof designButterworthBandpass>, x: Float32Array): Float32Array {
  let cur = Float64Array.from(x);
  for (const [b0, b1, b2, a1, a2] of sos) {
    const out = new Float64Array(cur.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < cur.length; i++) {
      const xn = cur[i];
      const yn = b0 * xn + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      out[i] = yn;
      x2 = x1; x1 = xn; y2 = y1; y1 = yn;
    }
    cur = out;
  }
  return Float32Array.from(cur);
}

function station(gain: number): Float32Array {
  const x = new Float32Array(N);
  for (let n = 0; n < N; n++) {
    const env = 1 + 0.8 * Math.sin((2 * Math.PI * 1000 * n) / FS);
    x[n] = gain * 0.2 * env * Math.cos((2 * Math.PI * 8000 * n) / FS);
  }
  return x;
}

function add(a: Float32Array, b: Float32Array): Float32Array {
  const o = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) o[i] = a[i] + b[i];
  return o;
}

describe("noiseSource (task 12.2)", () => {
  it("is deterministic for the same seed and parameters", () => {
    const a = generateNoise(5000, NOISE_SEED, NOISE_SIGMA);
    const b = generateNoise(5000, NOISE_SEED, NOISE_SIGMA);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(Array.from(generateNoise(5000, NOISE_SEED + 1))).not.toEqual(Array.from(a));
  });

  it("peak guard throws StageError(bpf) at peak >= 1.0 and passes below", () => {
    expect(RF_PEAK_LIMIT).toBe(1);
    const ok = new Float32Array([0.2, -0.999, 0.5]);
    expect(assertRfPeakBelowLimit(ok)).toBeCloseTo(0.999, 6);
    for (const bad of [[0.1, 1.0], [-1.0], [0.5, -1.5]]) {
      try {
        assertRfPeakBelowLimit(new Float32Array(bad));
        throw new Error("expected throw");
      } catch (e) {
        expect(e).toBeInstanceOf(StageError);
        expect((e as StageError).stage).toBe("bpf");
      }
    }
    expect(() => assertRfPeakBelowLimit(new Float32Array([0.1, NaN]))).toThrow(StageError);
  });

  it("default noise stays far below the peak limit", () => {
    expect(assertRfPeakBelowLimit(generateNoise(N))).toBeLessThan(0.2);
  });
});

describe("snr math", () => {
  it("windowPower is the mean square over 4800..28799 only", () => {
    const x = new Float32Array(30000).fill(100); // outside the window: ignored
    for (let i = ANALYSIS_WINDOW_START; i <= ANALYSIS_WINDOW_END; i++) x[i] = 0.5;
    expect(windowPower(x)).toBeCloseTo(0.25, 9);
    expect(() => windowPower(new Float32Array(100))).toThrow(RangeError);
    const bad = new Float32Array(30000);
    bad[5000] = NaN;
    expect(() => windowPower(bad)).toThrow(StageError);
  });

  it("snrDbFromPowers on known values and edge cases", () => {
    expect(snrDbFromPowers(100, 1)).toBeCloseTo(20, 9);
    expect(snrDbFromPowers(1, 100)).toBeCloseTo(-20, 9);
    expect(snrDbFromPowers(1, 0)).toBe(Infinity);
    expect(snrDbFromPowers(0, 1)).toBe(-Infinity);
    expect(() => snrDbFromPowers(0, 0)).toThrow(RangeError);
    expect(() => snrDbFromPowers(-1, 1)).toThrow(RangeError);
    expect(() => snrDbFromPowers(NaN, 1)).toThrow(RangeError);
  });

  it("known amplitudes: a 0.1 sine over a 0.01 sine is 20 dB", () => {
    const a = new Float32Array(30000);
    const b = new Float32Array(30000);
    for (let n = 0; n < 30000; n++) {
      a[n] = 0.1 * Math.sin((2 * Math.PI * 1200 * n) / FS);
      b[n] = 0.01 * Math.sin((2 * Math.PI * 3000 * n) / FS);
    }
    expect(snrDbFromSeparated(a, b)).toBeCloseTo(20, 1);
  });
});

describe("SNR from three band-limited renders", () => {
  const noiseF = applySos(SOS, generateNoise(N));

  it("matches the noise bandwidth prediction and the superposition within 0.5 dB", () => {
    const targetF = applySos(SOS, station(1));
    const m = measureSnrFromThreeRenders(targetF, noiseF, add(targetF, noiseF));
    // Filtered noise power is about sigma^2 * bandwidth / (FS / 2) = sigma^2 * 5000 / 24000.
    const expectedNoise = NOISE_SIGMA * NOISE_SIGMA * (5000 / (FS / 2));
    expect(10 * Math.log10(m.noisePower / expectedNoise)).toBeGreaterThan(-1);
    expect(10 * Math.log10(m.noisePower / expectedNoise)).toBeLessThan(1);
    expect(m.snrDb).toBeGreaterThan(15);
    expect(m.superpositionSnrDb).not.toBeNull();
    expect(Math.abs(m.linearityDeltaDb as number)).toBeLessThan(0.5);
  });

  it("antenna angle scales the target only and never the noise power", () => {
    const best = antennaGain(BEARING_TARGET_DEG, BEARING_TARGET_DEG);
    const worst = antennaGain(BEARING_TARGET_DEG + 90, BEARING_TARGET_DEG);
    const tb = applySos(SOS, station(best));
    const tw = applySos(SOS, station(worst));
    const mb = measureSnrFromThreeRenders(tb, noiseF, add(tb, noiseF));
    const mw = measureSnrFromThreeRenders(tw, noiseF, add(tw, noiseF));
    expect(mw.noisePower).toBe(mb.noisePower);
    expect(mb.snrDb - mw.snrDb).toBeCloseTo(20 * Math.log10(best / worst), 1);
  });

  it("measureSnr requests target, noise, combined in order", async () => {
    const targetF = applySos(SOS, station(1));
    const calls: SnrBranch[] = [];
    const m = await measureSnr(async (branch) => {
      calls.push(branch);
      return branch === "target" ? targetF : branch === "noise" ? noiseF : add(targetF, noiseF);
    });
    expect(calls).toEqual(["target", "noise", "combined"]);
    expect(m.snrDb).toBeCloseTo(snrDbFromSeparated(targetF, noiseF), 12);
  });

  it("superposition is null when the combined render equals the target render", () => {
    const t = new Float32Array(30000).fill(0.5);
    const n = new Float32Array(30000).fill(0.05);
    const m = measureSnrFromThreeRenders(t, n, t);
    expect(m.superpositionSnrDb).toBeNull();
    expect(m.linearityDeltaDb).toBeNull();
  });
});
