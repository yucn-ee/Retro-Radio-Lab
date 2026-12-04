import { describe, expect, it } from "vitest";
import {
  ANALYSIS_WINDOW_END,
  ANALYSIS_WINDOW_LENGTH,
  ANALYSIS_WINDOW_START,
  BPF_DEFAULT_BANDWIDTH_HZ,
  CARRIER_A_HZ,
  CARRIER_B_HZ,
  FS,
  NYQUIST_HZ,
  STATIONS,
  TONE_A_HZ,
  TONE_B_HZ,
  assertBelowNyquist,
  bpfEdgesHz,
  isBelowNyquist,
  sidebandsHz,
} from "../../src/config/frequencyPlan";

describe("frequency plan", () => {
  it("has the planned base values", () => {
    expect(FS).toBe(48000);
    expect(NYQUIST_HZ).toBe(24000);
  });

  it("keeps carriers below Nyquist", () => {
    for (const s of STATIONS) expect(isBelowNyquist(s.carrierHz)).toBe(true);
  });

  it("derives sidebands and keeps them below Nyquist", () => {
    const [a, b] = STATIONS;
    expect(sidebandsHz(a!)).toEqual([7000, 9000]);
    expect(sidebandsHz(b!)).toEqual([14600, 17400]);
    for (const s of STATIONS) {
      for (const f of sidebandsHz(s)) expect(isBelowNyquist(f)).toBe(true);
    }
  });

  it("keeps BPF passband edges below Nyquist for both tunings", () => {
    expect(bpfEdgesHz(CARRIER_A_HZ)).toEqual([5500, 10500]);
    expect(bpfEdgesHz(CARRIER_B_HZ)).toEqual([13500, 18500]);
    for (const c of [CARRIER_A_HZ, CARRIER_B_HZ]) {
      for (const f of bpfEdgesHz(c, BPF_DEFAULT_BANDWIDTH_HZ)) {
        expect(isBelowNyquist(f)).toBe(true);
      }
    }
  });

  it("rejects frequencies at or above Nyquist, negative and NaN", () => {
    expect(isBelowNyquist(24000)).toBe(false);
    expect(isBelowNyquist(30000)).toBe(false);
    expect(isBelowNyquist(-1)).toBe(false);
    expect(isBelowNyquist(Number.NaN)).toBe(false);
    expect(isBelowNyquist(Infinity)).toBe(false);
    expect(() => assertBelowNyquist("bad", 24000)).toThrow(RangeError);
    expect(() => assertBelowNyquist("bad", 24000)).toThrow(/bad/);
    expect(() => assertBelowNyquist("ok", 23999)).not.toThrow();
  });

  it("uses a 24000-sample analysis window starting at 100 ms", () => {
    expect(ANALYSIS_WINDOW_START).toBe(4800);
    expect(ANALYSIS_WINDOW_START / FS).toBeCloseTo(0.1, 12);
    expect(ANALYSIS_WINDOW_END).toBe(28799);
    expect(ANALYSIS_WINDOW_LENGTH).toBe(24000);
  });

  it("holds integer cycles of both tones in the analysis window", () => {
    const seconds = ANALYSIS_WINDOW_LENGTH / FS;
    expect(TONE_A_HZ * seconds).toBe(500);
    expect(TONE_B_HZ * seconds).toBeCloseTo(700, 9);
  });
});
