import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  GUARD_DIAL_KHZ,
  STATION_WINDOWS,
  mapDialToScaled,
  type TuningMapping,
} from "../../src/receiver/tuningMapper";

// Feature: receiver-mvp-dsp, Property 1: Tuning_Mapper linearity and station anchors
// **Validates: Requirements 4.2, 4.3, 4.5, 4.8**

type Mapper = (dialKhz: number) => TuningMapping;

const NUM_RUNS = 100;
const SEED = 20260401;

// Half of the draws are concentrated around the two windows, which hold only 20 of the 1001 grid values.
const dialGrid = fc.oneof(fc.integer({ min: 600, max: 1600 }), fc.integer({ min: 1070, max: 1100 }));
const anyDial = fc.oneof(
  dialGrid,
  fc.double({ min: -1e6, max: 1e6 }),
  fc.constantFrom(NaN, Infinity, -Infinity),
);

/** The property under test, parameterised by the mapper so a mutant can be checked against it. */
function property1(map: Mapper) {
  return fc.property(dialGrid, anyDial, (d, odd) => {
    // Linearity inside a window (Req 4.2, 4.5).
    for (const w of STATION_WINDOWS) {
      if (d >= w.lowerKhz && d <= w.upperKhz) {
        const m = map(d);
        expect(m.onBand).toBe(true);
        expect(m.centreHz).toBe(w.carrierHz + 400 * (d - w.dialKhz));
      }
    }
    // Anchors (Req 4.3).
    expect(map(1080).centreHz).toBe(8000);
    expect(map(1090).centreHz).toBe(16000);
    // Guard and every dial value outside both windows are off-band (Req 4.5, 4.8).
    const inWindow = STATION_WINDOWS.some((w) => d >= w.lowerKhz && d <= w.upperKhz);
    if (!inWindow) expect(map(d).onBand).toBe(false);
    expect(map(GUARD_DIAL_KHZ).onBand).toBe(false);
    // Never throws, for any input.
    expect(() => map(odd)).not.toThrow();
    // Distinct on-band dial values give distinct centres.
    const other = d === 1600 ? 1599 : d + 1;
    const a = map(d);
    const b = map(other);
    if (a.onBand && b.onBand) expect(a.centreHz).not.toBe(b.centreHz);
  });
}

/** Deliberately broken variant (test-local): the guard position is treated as on-band for Station A. */
const guardOnBandMutant: Mapper = (d) => {
  if (d === GUARD_DIAL_KHZ) return { onBand: true, centreHz: 9600 + 400, stationId: "A" };
  return mapDialToScaled(d);
};

/** Deliberately broken variant (test-local): slope of 399 Hz per dial kHz in Station B. */
const slopeMutant: Mapper = (d) => {
  const m = mapDialToScaled(d);
  if (m.stationId === "B") return { ...m, centreHz: m.centreHz - (d - 1090) };
  return m;
};

describe("Feature: receiver-mvp-dsp, Property 1: Tuning_Mapper linearity and station anchors", () => {
  it("holds for mapDialToScaled", () => {
    const details = fc.check(property1(mapDialToScaled), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(`P1 real: failed=${details.failed} seed=${details.seed} runs=${details.numRuns}`);
    if (details.failed) throw new Error(fc.defaultReportMessage(details) ?? "property failed");
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  });

  it("detects a mapper that treats the guard position as on-band (mutant check)", () => {
    const details = fc.check(property1(guardOnBandMutant), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(`P1 mutant guard: failed=${details.failed} seed=${details.seed} counterexample=${JSON.stringify(details.counterexample)} error=${String(details.errorInstance)}`);
    expect(details.failed).toBe(true);
  });

  it("detects a mapper with the wrong Station B slope (mutant check)", () => {
    const details = fc.check(property1(slopeMutant), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(`P1 mutant slope: failed=${details.failed} seed=${details.seed} counterexample=${JSON.stringify(details.counterexample)} error=${String(details.errorInstance)}`);
    expect(details.failed).toBe(true);
  });
});
