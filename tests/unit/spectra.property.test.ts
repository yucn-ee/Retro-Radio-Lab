import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FS, NYQUIST_HZ } from "../../src/config/frequencyPlan";
import {
  SPECTRUM_FFT_SIZE,
  SPECTRUM_START_SAMPLE,
  computeSpectrum,
  dialKhzToScaledHz,
  findSpectrumPeak,
  scaledHzToDialKhz,
} from "../../src/receiver/spectra";
import type { Spectrum } from "../../src/receiver/dataInterface";
import { STATION_WINDOWS, mapDialToScaled } from "../../src/receiver/tuningMapper";

// Feature: receiver-mvp-dsp, Property 3: FFT frequency-axis correctness
// **Validates: Requirements 7.1, 7.2, 7.5**

const NUM_RUNS = 100;
const SEED = 20260403;
const N = SPECTRUM_FFT_SIZE;
const BIN_HZ = FS / N;
const LENGTH = SPECTRUM_START_SAMPLE + N;
/** Tolerance of the interpolated peak in bins (measured max is logged by the property run). */
const INTERP_TOL_BINS = 0.05;

function tone(f: number, amp: number, phase: number, out?: Float32Array): Float32Array {
  const x = out ?? new Float32Array(LENGTH);
  const w = (2 * Math.PI * f) / FS;
  for (let i = 0; i < LENGTH; i++) x[i] += amp * Math.sin(w * i + phase);
  return x;
}

/** Test-local broken axis variants (the shipped axis is `k * fs / N`). */
type AxisFn = (k: number) => number;
const offByOneAxis: AxisFn = (k) => ((k + 1) * FS) / N;
const nMinusOneAxis: AxisFn = (k) => (k * FS) / (N - 1);

function withAxis(s: Spectrum, axis: AxisFn | null): Spectrum {
  if (axis === null) return s;
  const freqHz = new Float64Array(s.freqHz.length);
  for (let k = 0; k < freqHz.length; k++) freqHz[k] = axis(k);
  return { freqHz, dbfs: s.dbfs };
}

const stats = { maxInterpBins: 0, maxRawBins: 0, maxAmpDb: 0 };

const toneArb = fc.record({
  f: fc.double({ min: 200, max: 23000, noNaN: true }),
  amp: fc.double({ min: 0.01, max: 0.9, noNaN: true }),
  phase: fc.double({ min: 0, max: 2 * Math.PI, noNaN: true }),
  amp2: fc.double({ min: 0.01, max: 0.9, noNaN: true }),
});

function property3(axis: AxisFn | null) {
  return fc.property(toneArb, ({ f, amp, phase, amp2 }) => {
    const x = tone(f, amp, phase);
    const spec = withAxis(computeSpectrum(x, "rfInputSpectrum"), axis);
    // A second, different signal (stand-in for the filtered tap) must share the identical axis.
    const spec2 = withAxis(computeSpectrum(tone(f, amp2, phase + 1), "rfFilteredSpectrum"), axis);

    const { freqHz, dbfs } = spec;
    // Axis: bin k is k*fs/N, starts at 0, ends at fs/2, monotonic, resolution <= 5.86 Hz.
    expect(freqHz.length).toBe(N / 2 + 1);
    expect(freqHz[0]).toBe(0);
    expect(freqHz[freqHz.length - 1]).toBe(NYQUIST_HZ);
    // Plain loops (one expect per run) keep 8193 bins x 100 runs fast; the first bad bin is reported.
    let badAxis = -1;
    let badShared = -1;
    for (let k = 0; k < freqHz.length; k++) {
      const step = k > 0 ? freqHz[k] - freqHz[k - 1] : 1;
      if (badAxis < 0 && (Math.abs(freqHz[k] - (k * FS) / N) > 1e-9 || step <= 0 || step > 5.86)) badAxis = k;
      if (badShared < 0 && spec2.freqHz[k] !== freqHz[k]) badShared = k;
    }
    expect(badAxis, "first bin whose frequency is not k*fs/N or not monotonic within 5.86 Hz").toBe(-1);
    expect(spec2.freqHz.length).toBe(freqHz.length);
    expect(badShared, "first bin where the two spectra's axes differ").toBe(-1);

    // Raw peak bin within one bin of the true frequency.
    let best = 0;
    for (let k = 1; k < dbfs.length; k++) if (dbfs[k] > dbfs[best]) best = k;
    const rawErr = Math.abs(freqHz[best] - f) / BIN_HZ;
    stats.maxRawBins = Math.max(stats.maxRawBins, rawErr);
    expect(rawErr).toBeLessThanOrEqual(1);

    // Interpolated peak.
    const peak = findSpectrumPeak(spec, f, 200);
    expect(peak).not.toBeNull();
    const interpErr = Math.abs((peak as { freqHz: number }).freqHz - f) / BIN_HZ;
    stats.maxInterpBins = Math.max(stats.maxInterpBins, interpErr);
    expect(interpErr).toBeLessThanOrEqual(INTERP_TOL_BINS);
    const ampErr = Math.abs((peak as { dbfs: number }).dbfs - 20 * Math.log10(amp));
    stats.maxAmpDb = Math.max(stats.maxAmpDb, ampErr);
  });
}

describe("Feature: receiver-mvp-dsp, Property 3: FFT frequency-axis correctness", () => {
  it("holds on the real implementation (axis, raw peak, interpolated peak, shared axis)", () => {
    const details = fc.check(property3(null), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(
      `P3 real: failed=${details.failed} seed=${details.seed} runs=${details.numRuns} ` +
        `maxRawBins=${stats.maxRawBins.toFixed(4)} maxInterpBins=${stats.maxInterpBins.toFixed(6)} ` +
        `(${(stats.maxInterpBins * BIN_HZ).toFixed(5)} Hz) maxAmpDb=${stats.maxAmpDb.toFixed(5)}`,
    );
    if (details.failed) throw new Error(fc.defaultReportMessage(details) ?? "property failed");
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  }, 60000);

  it("detects an off-by-one axis (k+1)*fs/N (mutant check)", () => {
    const details = fc.check(property3(offByOneAxis), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(`P3 mutant offByOne: failed=${details.failed} seed=${details.seed} counterexample=${JSON.stringify(details.counterexample)} error=${String(details.errorInstance)}`);
    expect(details.failed).toBe(true);
  });

  it("detects an axis k*fs/(N-1) (mutant check)", () => {
    const details = fc.check(property3(nMinusOneAxis), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(`P3 mutant nMinusOne: failed=${details.failed} seed=${details.seed} counterexample=${JSON.stringify(details.counterexample)} error=${String(details.errorInstance)}`);
    expect(details.failed).toBe(true);
  });

  it("dial kHz <-> scaled Hz conversion round-trips on-band", () => {
    const details = fc.check(
      fc.property(
        fc.constantFrom(0, 1),
        fc.double({ min: 0, max: 1, noNaN: true }),
        (w, u) => {
          const win = STATION_WINDOWS[w];
          const dial = win.lowerKhz + u * (win.upperKhz - win.lowerKhz);
          const hz = dialKhzToScaledHz(dial - win.dialKhz);
          expect(scaledHzToDialKhz(hz)).toBeCloseTo(dial - win.dialKhz, 9);
          expect(win.carrierHz + hz).toBeGreaterThanOrEqual(6000 - 1e-9);
          expect(win.carrierHz + hz).toBeLessThanOrEqual(18000 + 1e-9);
          // Integer dial: mapper centre equals carrier + 400 * dial offset, and converts back.
          const di = Math.round(dial);
          const m = mapDialToScaled(di);
          expect(m.onBand).toBe(true);
          expect(win.dialKhz + scaledHzToDialKhz(m.centreHz - win.carrierHz)).toBeCloseTo(di, 9);
        },
      ),
      { numRuns: NUM_RUNS, seed: SEED },
    );
    // eslint-disable-next-line no-console
    console.log(`P3 dial round trip: failed=${details.failed} seed=${details.seed} runs=${details.numRuns}`);
    if (details.failed) throw new Error(fc.defaultReportMessage(details) ?? "property failed");
  });
});
