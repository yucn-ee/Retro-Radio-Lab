import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FS, bpfEdgesHz } from "../../src/config/frequencyPlan";
import { designButterworthBandpass, sosResponse, type Sos } from "../../src/dsp/sos";
import { generateNoise } from "../../src/receiver/noiseSource";
import { RF_FILTER_TABLE, bpfSosForSetting, rfFilterParams } from "../../src/receiver/rfFilter";
import { applySosFloat64, windowPower } from "../../src/receiver/snr";
import type { RfBandwidthSetting } from "../../src/receiver/state";
import { mapDialToScaled } from "../../src/receiver/tuningMapper";

// Feature: receiver-mvp-dsp, Property 8: Noise power scales with bandwidth
// **Validates: Requirements 9.5**
//
// Definition used: the filtered noise power is the MC-1 window mean square (samples 4800..28799) of the
// seeded white noise after the RF_Filter SOS (float64, same coefficients as the render). The reference ratio
// is the ratio of the EFFECTIVE (clamped) -3 dB bandwidths from `rfFilterParams`. Design.md does not specify a
// noise-equivalent bandwidth, so the -3 dB bandwidth is used and the numeric noise-equivalent bandwidth
// (integral of |H|^2 / peak |H|^2) is logged for information only.

const SETTINGS: RfBandwidthSetting[] = ["wide", "medium", "narrow"];
const NUM_RUNS = 100;
const SEED = 20260408;
const TOLERANCE_DB = 1.5;
const N = 48000;
const ON_BAND_DIALS = [
  ...Array.from({ length: 10 }, (_, i) => 1075 + i),
  ...Array.from({ length: 10 }, (_, i) => 1086 + i),
];

type SosFor = (centreHz: number, setting: RfBandwidthSetting) => Sos;
/** Bandwidth used as the reference ratio and the SOS used for the render. */
interface Impl {
  sosFor: SosFor;
  refBandwidthHz: (centreHz: number, setting: RfBandwidthSetting) => number;
}

const realImpl: Impl = {
  sosFor: bpfSosForSetting,
  refBandwidthHz: (c, s) => rfFilterParams(c, s).bandwidthHz,
};

/** Broken: NARROW is built at half its bandwidth, reference still says 3000 Hz. */
const wrongNarrow: Impl = {
  sosFor: (c, s) => {
    const rf = RF_FILTER_TABLE[s];
    const bw = rfFilterParams(c, s).bandwidthHz * (s === "narrow" ? 0.5 : 1);
    const [f1, f2] = bpfEdgesHz(c, bw);
    return designButterworthBandpass(FS, f1, f2, rf.sections);
  },
  refBandwidthHz: realImpl.refBandwidthHz,
};

/** Broken reference: nominal instead of effective bandwidth (real filter). */
const nominalReference: Impl = {
  sosFor: bpfSosForSetting,
  refBandwidthHz: (_c, s) => RF_FILTER_TABLE[s].bandwidthHz,
};

function noisePowerDb(sos: Sos, seed: number): number {
  const filtered = applySosFloat64(sos, generateNoise(N, seed));
  return 10 * Math.log10(windowPower(filtered));
}

/** measured power ratio (dB, a over b) minus bandwidth ratio (dB, a over b). */
function deviationDb(impl: Impl, dial: number, a: RfBandwidthSetting, b: RfBandwidthSetting, seed: number): number {
  const c = mapDialToScaled(dial).centreHz;
  const measured = noisePowerDb(impl.sosFor(c, a), seed) - noisePowerDb(impl.sosFor(c, b), seed);
  const expected = 10 * Math.log10(impl.refBandwidthHz(c, a) / impl.refBandwidthHz(c, b));
  return measured - expected;
}

/** Numeric noise-equivalent bandwidth (Hz): integral of |H|^2 df divided by the peak |H|^2. */
function noiseEquivalentBandwidthHz(sos: Sos): number {
  const step = 5;
  const freqs = new Float64Array(Math.round(24000 / step) + 1);
  for (let i = 0; i < freqs.length; i++) freqs[i] = i * step;
  const { magDb } = sosResponse(sos, FS, freqs);
  let peak = 0;
  for (const m of magDb) peak = Math.max(peak, 10 ** (m / 10));
  let sum = 0;
  for (const m of magDb) sum += 10 ** (m / 10);
  return (sum * step) / peak;
}

const dialArb = fc.constantFrom(...ON_BAND_DIALS);
const pairArb = fc
  .tuple(fc.constantFrom(...SETTINGS), fc.constantFrom(...SETTINGS))
  .filter(([a, b]) => a !== b);
const seedArb = fc.integer({ min: 1, max: 2 ** 31 - 1 });

function property8(impl: Impl) {
  return fc.property(dialArb, pairArb, seedArb, (dial, [a, b], seed) => {
    const dev = deviationDb(impl, dial, a, b, seed);
    expect(Math.abs(dev), `dial ${dial}, ${a} vs ${b}, seed ${seed}: deviation ${dev.toFixed(3)} dB`).toBeLessThanOrEqual(
      TOLERANCE_DB,
    );
  });
}

describe("Feature: receiver-mvp-dsp, Property 8: Noise power scales with bandwidth", () => {
  it("info only (no assertion): worst deviation per setting pair over every on-band dial, default seed, plus noise-equivalent bandwidth", () => {
    const rows: string[] = [];
    for (const [a, b] of [["wide", "medium"], ["medium", "narrow"], ["wide", "narrow"]] as const) {
      let worst = { dial: 0, dev: 0 };
      for (const dial of ON_BAND_DIALS) {
        const dev = deviationDb(realImpl, dial, a, b, 12345);
        if (Math.abs(dev) > Math.abs(worst.dev)) worst = { dial, dev };
      }
      rows.push(`${a}/${b}: worst dial ${worst.dial}, deviation ${worst.dev.toFixed(3)} dB`);
    }
    for (const dial of [1075, 1080, 1084, 1086, 1090, 1095]) {
      const c = mapDialToScaled(dial).centreHz;
      const parts = SETTINGS.map((s) => {
        const eff = rfFilterParams(c, s).bandwidthHz;
        return `${s} eff ${eff} Hz, NEB ${noiseEquivalentBandwidthHz(bpfSosForSetting(c, s)).toFixed(0)} Hz`;
      });
      rows.push(`dial ${dial} (centre ${c} Hz): ${parts.join("; ")}`);
    }
    // eslint-disable-next-line no-console
    console.log(`P8 info:\n${rows.join("\n")}`);
    expect(rows.length).toBe(9);
  });

  it("holds on the real implementation (effective bandwidth ratio, within 1.5 dB)", () => {
    const details = fc.check(property8(realImpl), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(`P8 real: failed=${details.failed} seed=${details.seed} runs=${details.numRuns}`);
    if (details.failed) throw new Error(fc.defaultReportMessage(details) ?? "property failed");
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  });

  it("detects a NARROW built at half its bandwidth (mutant check)", () => {
    const details = fc.check(property8(wrongNarrow), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(
      `P8 mutant wrongNarrow: failed=${details.failed} seed=${details.seed} counterexample=${JSON.stringify(details.counterexample)} error=${String(details.errorInstance)}`,
    );
    expect(details.failed).toBe(true);
  });

  it("reports whether a nominal (unclamped) reference bandwidth is caught (informational)", () => {
    const details = fc.check(property8(nominalReference), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(
      `P8 variant nominalReference (informational): failed=${details.failed} seed=${details.seed} counterexample=${JSON.stringify(details.counterexample)} error=${String(details.errorInstance)}`,
    );
    expect(typeof details.failed).toBe("boolean");
  });
});
