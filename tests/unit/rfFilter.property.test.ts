import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FS, NYQUIST_HZ, bpfEdgesHz } from "../../src/config/frequencyPlan";
import { designButterworthBandpass, maxPoleRadius, type Sos } from "../../src/dsp/sos";
import {
  EDGE_MARGIN_HZ,
  RF_FILTER_TABLE,
  bpfSosForSetting,
  effectiveBandwidthHz,
} from "../../src/receiver/rfFilter";
import type { RfBandwidthSetting } from "../../src/receiver/state";
import { mapDialToScaled } from "../../src/receiver/tuningMapper";

// Feature: receiver-mvp-dsp, Property 2: RF_Filter legality and Nyquist margin for every dial position and setting
// **Validates: Requirements 5.1, 5.2, 5.3, 5.10**

const SETTINGS: RfBandwidthSetting[] = ["wide", "medium", "narrow"];
const NUM_RUNS = 200;
const SEED = 20260402;

/** The functions under test, parameterised so test-local broken variants can be checked against the property. */
interface Impl {
  effectiveBw: (centreHz: number, nominalHz: number) => number;
  sos: (centreHz: number, setting: RfBandwidthSetting) => Sos;
}

const realImpl: Impl = { effectiveBw: effectiveBandwidthHz, sos: bpfSosForSetting };

function brokenImpl(effectiveBw: Impl["effectiveBw"]): Impl {
  return {
    effectiveBw,
    sos: (c, s) => {
      const rf = RF_FILTER_TABLE[s];
      const [f1, f2] = bpfEdgesHz(c, effectiveBw(c, rf.bandwidthHz));
      return designButterworthBandpass(FS, f1, f2, rf.sections);
    },
  };
}

/** Variant: no clamp, the nominal bandwidth is always used. */
const noClampImpl = brokenImpl((_c, nominal) => nominal);
/** Variant: edge margin 100 Hz instead of 500 Hz. */
const smallMarginImpl = brokenImpl((c, nominal) => Math.min(nominal, 2 * (c - 100), 2 * (NYQUIST_HZ - 100 - c)));

/** Checks one (centre, setting) pair; throws (via expect) on any violation. */
function checkLegal(impl: Impl, centreHz: number, setting: RfBandwidthSetting): void {
  const nominal = RF_FILTER_TABLE[setting].bandwidthHz;
  let bw = 0;
  let sos: Sos | undefined;
  expect(() => {
    bw = impl.effectiveBw(centreHz, nominal);
    sos = impl.sos(centreHz, setting);
  }).not.toThrow();
  expect(bw).toBeGreaterThan(0);
  expect(bw).toBeLessThanOrEqual(nominal);
  const [f1, f2] = bpfEdgesHz(centreHz, bw);
  expect(f1).toBeGreaterThanOrEqual(EDGE_MARGIN_HZ);
  expect(f2).toBeLessThanOrEqual(NYQUIST_HZ - EDGE_MARGIN_HZ);
  expect(maxPoleRadius(sos as Sos)).toBeLessThan(1);
}

const gridDial = fc.integer({ min: 600, max: 1600 });
// Non-integer dial values and NaN / infinities go through the mapper, which holds them at a window edge.
const oddDial = fc.oneof(
  fc.double({ min: 500, max: 1700, noNaN: true }),
  fc.constantFrom(NaN, Infinity, -Infinity),
);
// Legal centre range of the mapper: 6000 .. 18000 Hz.
const legalCentre = fc.double({ min: 6000, max: 18000, noNaN: true });
const setting = fc.constantFrom(...SETTINGS);

function property2(impl: Impl) {
  return fc.property(fc.oneof(gridDial, oddDial), legalCentre, setting, (dial, centre, s) => {
    checkLegal(impl, mapDialToScaled(dial).centreHz, s);
    checkLegal(impl, centre, s);
    // Nominal ordering is unconditional; WIDE effective never falls below MEDIUM at one centre.
    expect(RF_FILTER_TABLE.wide.bandwidthHz).toBeGreaterThan(RF_FILTER_TABLE.medium.bandwidthHz);
    expect(RF_FILTER_TABLE.medium.bandwidthHz).toBeGreaterThan(RF_FILTER_TABLE.narrow.bandwidthHz);
    expect(impl.effectiveBw(centre, 14000)).toBeGreaterThanOrEqual(impl.effectiveBw(centre, 5000));
  });
}

describe("Feature: receiver-mvp-dsp, Property 2: RF_Filter legality and Nyquist margin for every dial position and setting", () => {
  it("holds exhaustively for all 1001 dial positions x 3 settings (3003 cases)", () => {
    let n = 0;
    for (let dial = 600; dial <= 1600; dial++) {
      const centre = mapDialToScaled(dial).centreHz;
      for (const s of SETTINGS) {
        checkLegal(realImpl, centre, s);
        n++;
      }
    }
    expect(n).toBe(3003);
  });

  it("holds as a fast-check property (grid, odd dials, arbitrary legal centres)", () => {
    const details = fc.check(property2(realImpl), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(`P2 real: failed=${details.failed} seed=${details.seed} runs=${details.numRuns}`);
    if (details.failed) throw new Error(fc.defaultReportMessage(details) ?? "property failed");
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  });

  it("detects a variant with no clamp (mutant check)", () => {
    const details = fc.check(property2(noClampImpl), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(`P2 mutant noClamp: failed=${details.failed} seed=${details.seed} counterexample=${JSON.stringify(details.counterexample)} error=${String(details.errorInstance)}`);
    expect(details.failed).toBe(true);
  });

  it("detects a variant with a 100 Hz edge margin (mutant check)", () => {
    const details = fc.check(property2(smallMarginImpl), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(`P2 mutant margin100: failed=${details.failed} seed=${details.seed} counterexample=${JSON.stringify(details.counterexample)} error=${String(details.errorInstance)}`);
    expect(details.failed).toBe(true);
  });
});
