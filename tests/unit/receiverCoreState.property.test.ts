import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createReceiverState,
  type ControlPatch,
  type ReceiverState,
  type ReceiverStateData,
} from "../../src/receiver";

// Feature: receiver-mvp-dsp, Property 11: Receiver_State extension validation and round trip
// **Validates: Requirements 2.3, 2.4, 2.6, 2.7, 2.8**

type Factory = (init?: ControlPatch) => ReceiverState;

const NUM_RUNS = 100;

/** Maps -0 to +0 (`-0 + 0 === 0`): JSON cannot represent -0, so it is not a meaningful state value. */
const noNegZero = (x: number) => x + 0;

const validPatch: fc.Arbitrary<ControlPatch> = fc.record(
  {
    power: fc.boolean(),
    tuningKhz: fc.integer({ min: 600, max: 1600 }),
    volume: fc.double({ min: 0, max: 1, noNaN: true }).map(noNegZero),
    rfBandwidthSetting: fc.constantFrom("wide", "medium", "narrow") as fc.Arbitrary<"wide" | "medium" | "narrow">,
    antennaAngleDeg: fc.double({ min: 0, max: 180, maxExcluded: true, noNaN: true }).map(noNegZero),
    serviceMode: fc.boolean(),
    detectorMode: fc.constantFrom("ideal", "rc") as fc.Arbitrary<"ideal" | "rc">,
    detectorTauUs: fc.double({ min: 20, max: 2000, noNaN: true }),
    audioLpfCutoffHz: fc.double({ min: 1200, max: 6000, noNaN: true }),
  },
  { requiredKeys: [] },
);

const nonFinite = fc.constantFrom(NaN, Infinity, -Infinity);
const outsideRange = (min: number, max: number) =>
  fc.oneof(
    fc.double({ min: max, max: 1e9, minExcluded: true, noNaN: true }),
    fc.double({ min: -1e9, max: min, maxExcluded: true, noNaN: true }),
    nonFinite,
  ).filter((v) => !(v >= min && v <= max)); // fast-check may emit -0 for "max: 0, maxExcluded", and -0 >= 0 is in range
const notBoolean = fc.oneof(fc.integer(), fc.string(), fc.constant(null));
const notIn = (allowed: string[]) => fc.string().filter((s) => !allowed.includes(s));

/** A single-key patch whose value is outside the documented range of that key. */
const invalidPatch: fc.Arbitrary<Record<string, unknown>> = fc.oneof(
  notBoolean.map((v) => ({ power: v })),
  notBoolean.map((v) => ({ serviceMode: v })),
  fc
    .oneof(
      outsideRange(600, 1600),
      fc.double({ min: 600, max: 1600, noNaN: true }).filter((x) => !Number.isInteger(x)),
    )
    .map((v) => ({ tuningKhz: v })),
  outsideRange(0, 1).map((v) => ({ volume: v })),
  notIn(["wide", "medium", "narrow"]).map((v) => ({ rfBandwidthSetting: v })),
  fc
    .oneof(outsideRange(0, 180), fc.constant(180))
    .map((v) => ({ antennaAngleDeg: v })),
  notIn(["ideal", "rc"]).map((v) => ({ detectorMode: v })),
  outsideRange(20, 2000).map((v) => ({ detectorTauUs: v })),
  outsideRange(1200, 6000).map((v) => ({ audioLpfCutoffHz: v })),
);

const unknownKeys = fc
  .dictionary(fc.string({ minLength: 1, maxLength: 8 }).filter((k) => /^(?!.*(__proto__|constructor|prototype))/.test(k)), fc.anything())
  .map((d) => {
    const known = new Set([
      "power", "tuningKhz", "volume", "rfBandwidthSetting", "antennaAngleDeg", "serviceMode",
      "detectorMode", "detectorTauUs", "audioLpfCutoffHz",
      "bpfCenterHz", "bpfBandwidthHz", "bpfSections", "outputGain",
    ]);
    return Object.fromEntries(Object.entries(d).filter(([k]) => !known.has(k)));
  });

/** The property under test, parameterised by the factory so a mutant can be checked against it. */
function property11(create: Factory) {
  return fc.property(validPatch, validPatch, invalidPatch, unknownKeys, (init, patch, bad, extra) => {
    const st = create(init);

    // Invalid value: RangeError, state unchanged (same snapshot), subscribers not notified.
    let notified = 0;
    const off = st.subscribe(() => notified++);
    const before = st.get();
    let threw: unknown;
    try {
      st.set({ ...patch, ...(bad as ControlPatch) });
    } catch (e) {
      threw = e;
    }
    if (!(threw instanceof RangeError)) throw new Error(`expected RangeError for ${JSON.stringify(bad)}`);
    expect(st.get()).toBe(before);
    expect(notified).toBe(0);

    // Valid patch: get() returns the patched values; unknown keys ignored.
    st.set({ ...patch, ...(extra as ControlPatch) });
    const after = st.get();
    for (const [k, v] of Object.entries(patch)) expect((after as Record<string, unknown>)[k]).toEqual(v);
    for (const k of Object.keys(extra)) expect(Object.prototype.hasOwnProperty.call(after, k)).toBe(false);
    expect(notified).toBe(1);
    off();

    // JSON round trip.
    const parsed = JSON.parse(JSON.stringify(after)) as ReceiverStateData;
    expect(parsed).toEqual(after);
    expect(create(parsed as unknown as ControlPatch).get()).toEqual(after);

    // A throwing subscriber does not stop the others.
    const st2 = create(init);
    let later = 0;
    st2.subscribe(() => {
      throw new Error("boom");
    });
    st2.subscribe(() => later++);
    st2.set(patch);
    expect(later).toBe(1);
  });
}

/** Deliberately broken variant: swallows the RangeError for detectorTauUs patches. */
const mutantFactory: Factory = (init) => {
  const inner = createReceiverState(init);
  return {
    ...inner,
    set(patch) {
      try {
        inner.set(patch);
      } catch (e) {
        if (e instanceof RangeError && "detectorTauUs" in patch) return;
        throw e;
      }
    },
  };
};

describe("Feature: receiver-mvp-dsp, Property 11: Receiver_State extension validation and round trip", () => {
  it("holds for createReceiverState", () => {
    const details = fc.check(property11(createReceiverState), { numRuns: NUM_RUNS });
    // eslint-disable-next-line no-console
    console.log(`P11 real: failed=${details.failed} seed=${details.seed} runs=${details.numRuns}`);
    if (details.failed) throw new Error(fc.defaultReportMessage(details) ?? "property failed");
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  });

  it("is able to detect a validator that swallows RangeError (mutant check)", () => {
    const details = fc.check(property11(mutantFactory), { numRuns: NUM_RUNS });
    // eslint-disable-next-line no-console
    console.log(`P11 mutant: failed=${details.failed} seed=${details.seed} counterexample=${JSON.stringify(details.counterexample)} error=${String(details.errorInstance)}`);
    expect(details.failed).toBe(true);
  });
});
