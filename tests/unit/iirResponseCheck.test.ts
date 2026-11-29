import { describe, expect, it } from "vitest";
import { FS } from "../../src/config/frequencyPlan";
import { sosResponse } from "../../src/dsp/sos";
import { bpfSosForSetting } from "../../src/receiver/rfFilter";
import {
  IIR_CHECK_CASES,
  RESPONSE_FLOOR_DB,
  RESPONSE_TOLERANCE_DB,
  cascadeMagnitude,
  compareResponses,
  frequencyGridHz,
  magnitudeToDb,
} from "../../src/verify/iirResponseCheck";

/** Stand-in for the browser: per-section linear magnitude from the analytic response of one row. */
function sectionMagnitudes(centreHz: number, setting: "wide" | "medium" | "narrow", grid: Float32Array): number[][] {
  const f = Float64Array.from(grid);
  return bpfSosForSetting(centreHz, setting).map((row) =>
    Array.from(sosResponse([row], FS, f).magDb, (db) => Math.pow(10, db / 20)),
  );
}

describe("frequencyGridHz", () => {
  it("is a 5 Hz grid from 5 to 23995 Hz, strictly inside (0, Nyquist)", () => {
    const g = frequencyGridHz();
    expect(g.length).toBe(4799);
    expect(g[0]).toBe(5);
    expect(g[g.length - 1]).toBe(23995);
    for (let i = 1; i < g.length; i++) expect(g[i]! - g[i - 1]!).toBe(5);
  });
  it("rejects a bad step", () => {
    expect(() => frequencyGridHz(0)).toThrow(RangeError);
  });
});

describe("cascadeMagnitude / magnitudeToDb", () => {
  it("multiplies sections and rejects empty or unequal input", () => {
    expect(Array.from(cascadeMagnitude([[2, 3], [4, 0.5]]))).toEqual([8, 1.5]);
    expect(() => cascadeMagnitude([])).toThrow(RangeError);
    expect(() => cascadeMagnitude([[1], [1, 2]])).toThrow(RangeError);
  });
  it("converts to dB and keeps NaN", () => {
    const db = magnitudeToDb([1, 0.1, Number.NaN]);
    expect(db[0]).toBeCloseTo(0, 12);
    expect(db[1]).toBeCloseTo(-20, 12);
    expect(Number.isNaN(db[2])).toBe(true);
  });
});

describe("compareResponses", () => {
  it("ignores points below the floor and reports the largest difference", () => {
    const r = compareResponses([1, 2, 3, 4], [0, -50, -120, -10], [0.05, -50.2, 40, -10.01]);
    expect(r.ignoredPoints).toBe(1);
    expect(r.comparedPoints).toBe(3);
    expect(r.maxDiffDb).toBeCloseTo(0.2, 12);
    expect(r.maxDiffAtHz).toBe(2);
    expect(r.pass).toBe(false);
  });
  it("passes within tolerance and fails on a non-finite measured value", () => {
    expect(compareResponses([1, 2], [0, -3], [0.05, -3.05]).pass).toBe(true);
    const nf = compareResponses([1, 2], [0, -3], [0, Number.NaN]);
    expect(nf.nonFinitePoints).toBe(1);
    expect(nf.pass).toBe(false);
  });
  it("fails when nothing is compared and rejects unequal lengths", () => {
    expect(compareResponses([1], [-200], [-200]).pass).toBe(false);
    expect(() => compareResponses([1], [0, 0], [0])).toThrow(RangeError);
  });
});

describe("IIR_CHECK_CASES against the analytic response", () => {
  const grid = frequencyGridHz();
  const f = Float64Array.from(grid);

  it("lists WIDE/MED/NARROW at 8000 and 16000 plus clamped WIDE at 6000 and 18000", () => {
    expect(IIR_CHECK_CASES.map((c) => c.label)).toEqual([
      "wide @ 8000 Hz",
      "medium @ 8000 Hz",
      "narrow @ 8000 Hz",
      "wide @ 16000 Hz",
      "medium @ 16000 Hz",
      "narrow @ 16000 Hz",
      "wide @ 6000 Hz",
      "wide @ 18000 Hz",
    ]);
  });

  for (const c of IIR_CHECK_CASES) {
    it(`${c.label}: product of section responses matches the analytic cascade within ${RESPONSE_TOLERANCE_DB} dB`, () => {
      const measured = magnitudeToDb(cascadeMagnitude(sectionMagnitudes(c.centreHz, c.setting, grid)));
      const analytic = sosResponse(bpfSosForSetting(c.centreHz, c.setting), FS, f).magDb;
      const r = compareResponses(f, analytic, measured);
      expect(r.floorDb).toBe(RESPONSE_FLOOR_DB);
      expect(r.comparedPoints).toBeGreaterThan(100);
      expect(r.maxDiffDb).toBeLessThan(1e-6);
      expect(r.pass).toBe(true);
    });
  }

  it("detects a 0.5 dB gain error", () => {
    const c = IIR_CHECK_CASES[1]!;
    const measured = magnitudeToDb(cascadeMagnitude(sectionMagnitudes(c.centreHz, c.setting, grid))).map((v) => v + 0.5);
    const analytic = sosResponse(bpfSosForSetting(c.centreHz, c.setting), FS, f).magDb;
    expect(compareResponses(f, analytic, measured).pass).toBe(false);
  });
});
