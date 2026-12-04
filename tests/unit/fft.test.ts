import { describe, expect, it } from "vitest";
import { StageError } from "../../src/audio/offline";
import { fftHann } from "../../src/dsp/fft";
import { dftBins } from "../../src/dsp/dft";
import { FS, ANALYSIS_WINDOW_START, ANALYSIS_WINDOW_LENGTH } from "../../src/config/frequencyPlan";

describe("Task 9.1: FFT and DFT", () => {
  it("measures a 0.5-amplitude coherent tone at its bin as -6.02 dBFS", () => {
    const n = 16384;
    const bin = 512;
    const x = Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin(2 * Math.PI * bin * i / n));
    const original = x.slice();
    const { freqHz, dbfs } = fftHann(x, n);
    expect(dbfs.length).toBe(n / 2 + 1);
    expect(freqHz[bin]).toBe(bin * FS / n);
    expect(freqHz[n / 2]).toBe(FS / 2);
    expect(dbfs.indexOf(Math.max(...dbfs))).toBe(bin);
    expect(Math.abs(dbfs[bin] - 20 * Math.log10(0.5))).toBeLessThan(1e-5);
    expect(x).toEqual(original);
  });

  it("matches an independent direct Hann DFT for every one-sided bin", () => {
    const n = 32;
    const x = Float32Array.from({ length: n + 4 }, (_, i) => Math.sin(i * 0.71) + 0.2 * Math.cos(i * 1.3));
    const { dbfs } = fftHann(x, n);
    const weights = Array.from({ length: n }, (_, i) => 0.5 * (1 - Math.cos(2 * Math.PI * i / (n - 1))));
    const sum = weights.reduce((a, b) => a + b, 0);
    for (let k = 0; k <= n / 2; k++) {
      let re = 0;
      let im = 0;
      for (let i = 0; i < n; i++) {
        re += x[i] * weights[i] * Math.cos(2 * Math.PI * k * i / n);
        im -= x[i] * weights[i] * Math.sin(2 * Math.PI * k * i / n);
      }
      expect(dbfs[k]).toBeCloseTo(20 * Math.log10(2 * Math.hypot(re, im) / sum), 8);
    }
  });

  it("reports silence as -Infinity", () => {
    expect(Array.from(fftHann(new Float32Array(16), 16).dbfs)).toEqual(Array(9).fill(-Infinity));
  });

  it("recovers coherent 1000/1400 Hz amplitudes and phase from the MC-1 window", () => {
    const start = ANALYSIS_WINDOW_START;
    const len = ANALYSIS_WINDOW_LENGTH;
    const x = Float32Array.from({ length: start + len + 5 }, (_, i) =>
      0.5 * Math.cos(2 * Math.PI * 1000 * (i - start) / FS + 0.3) +
      0.2 * Math.sin(2 * Math.PI * 1400 * (i - start) / FS) + 0.1);
    x[0] = NaN; // Samples outside the selected window are not read.
    const original = x.slice();
    const { re, im } = dftBins(x, start, len, [700, 500, 0, len - 500, 500]);
    expect(2 * Math.hypot(re[0], im[0]) / len).toBeCloseTo(0.2, 7);
    expect(2 * Math.hypot(re[1], im[1]) / len).toBeCloseTo(0.5, 7);
    expect(Math.atan2(im[1], re[1])).toBeCloseTo(0.3, 7);
    expect(re[2] / len).toBeCloseTo(0.1, 7);
    expect(im[2]).toBe(0);
    expect(re[3]).toBeCloseTo(re[1], 6);
    expect(im[3]).toBeCloseTo(-im[1], 6);
    expect(re[4]).toBe(re[1]);
    expect(x).toEqual(original);
  });

  it("returns empty coefficient arrays for no selected bins", () => {
    const result = dftBins(new Float32Array(8), 0, 8, []);
    expect(result.re.length).toBe(0);
    expect(result.im.length).toBe(0);
  });

  it("rejects invalid FFT sizes and non-finite analysed samples", () => {
    for (const n of [0, 1, 2, 3, 12, 64, NaN, Infinity, 4.5]) {
      expect(() => fftHann(new Float32Array(32), n)).toThrow(RangeError);
    }
    for (const bad of [NaN, Infinity, -Infinity]) {
      const x = new Float32Array(8);
      x[3] = bad;
      expect(() => fftHann(x, 8)).toThrow(StageError);
      expect(() => dftBins(x, 0, 8, [1])).toThrow(StageError);
    }
  });

  it("rejects invalid DFT windows and bins", () => {
    const x = new Float32Array(16);
    for (const [start, len] of [[-1, 8], [0, 0], [9, 8], [0.5, 8], [0, NaN], [0, 4.5]]) {
      expect(() => dftBins(x, start, len, [1])).toThrow(RangeError);
    }
    for (const bin of [-1, 16, 1.5, NaN, Infinity]) {
      expect(() => dftBins(x, 0, 16, [bin])).toThrow(RangeError);
    }
  });
});
