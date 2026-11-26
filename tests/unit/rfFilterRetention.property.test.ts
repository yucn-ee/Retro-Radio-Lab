import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FS, bpfEdgesHz } from "../../src/config/frequencyPlan";
import { designButterworthBandpass, sosResponse, type Sos } from "../../src/dsp/sos";
import { bpfSosFor } from "../../src/audio/receiver";
import { RF_FILTER_TABLE, bpfSosForSetting } from "../../src/receiver/rfFilter";
import { createReceiverState, deriveM1State, type RfBandwidthSetting } from "../../src/receiver/state";
import { createReceiverState as createM1State } from "../../src/state/receiverState";
import { mapDialToScaled } from "../../src/receiver/tuningMapper";

// Feature: receiver-mvp-dsp, Property 4: RF_Filter target retention
// **Validates: Requirements 5.4, 17.4**

const SETTINGS: RfBandwidthSetting[] = ["wide", "medium", "narrow"];
const NUM_RUNS = 200;
const SEED = 20260403;
const STATIONS = [
  { name: "A", dial: 1080, carrierHz: 8000 },
  { name: "B", dial: 1090, carrierHz: 16000 },
] as const;

type SosFor = (centreHz: number, setting: RfBandwidthSetting) => Sos;

function gainDb(sos: Sos, hz: number): number {
  return sosResponse(sos, FS, Float64Array.of(hz)).magDb[0] as number;
}

/** |gain(carrier + offset) - gain(carrier)| in dB, perfect tuning (centre = carrier). */
function lossDb(sosFor: SosFor, carrierHz: number, setting: RfBandwidthSetting, offsetHz: number): number {
  const sos = sosFor(carrierHz, setting);
  return Math.abs(gainDb(sos, carrierHz + offsetHz) - gainDb(sos, carrierHz));
}

/** Test-local broken variant: bandwidth is 40 % of the nominal one, so +-1000 Hz falls outside the pass-band. */
const tooNarrow: SosFor = (c, s) => {
  const rf = RF_FILTER_TABLE[s];
  const [f1, f2] = bpfEdgesHz(c, rf.bandwidthHz * 0.4);
  return designButterworthBandpass(FS, f1, f2, rf.sections);
};

const station = fc.constantFrom(...STATIONS);
const setting = fc.constantFrom(...SETTINGS);
// Offsets inside the stated +-1000 Hz, with the two end points always drawn.
const offset = fc.oneof(fc.constantFrom(-1000, 1000), fc.double({ min: -1000, max: 1000, noNaN: true }));

function property4(sosFor: SosFor) {
  return fc.property(station, setting, offset, (st, s, off) => {
    expect(lossDb(sosFor, st.carrierHz, s, off)).toBeLessThanOrEqual(3);
  });
}

describe("Feature: receiver-mvp-dsp, Property 4: RF_Filter target retention", () => {
  it("mapper gives the carrier as the centre at dial 1080 / 1090 (perfect tuning)", () => {
    for (const st of STATIONS) expect(mapDialToScaled(st.dial).centreHz).toBe(st.carrierHz);
  });

  it("holds exhaustively at the carrier +-1000 Hz for 3 settings x 2 stations", () => {
    const rows: string[] = [];
    for (const st of STATIONS) {
      for (const s of SETTINGS) {
        const lo = lossDb(bpfSosForSetting, st.carrierHz, s, -1000);
        const hi = lossDb(bpfSosForSetting, st.carrierHz, s, 1000);
        rows.push(`${st.name} ${s}: -1000 Hz ${lo.toFixed(4)} dB, +1000 Hz ${hi.toFixed(4)} dB`);
        expect(lo).toBeLessThanOrEqual(3);
        expect(hi).toBeLessThanOrEqual(3);
      }
    }
    // eslint-disable-next-line no-console
    console.log(`P4 table:\n${rows.join("\n")}`);
  });

  it("holds as a fast-check property (any offset within +-1000 Hz)", () => {
    const details = fc.check(property4(bpfSosForSetting), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(`P4 real: failed=${details.failed} seed=${details.seed} runs=${details.numRuns}`);
    if (details.failed) throw new Error(fc.defaultReportMessage(details) ?? "property failed");
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  });

  it("detects a variant whose bandwidth is 40 % of nominal (mutant check)", () => {
    const details = fc.check(property4(tooNarrow), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(
      `P4 mutant tooNarrow: failed=${details.failed} seed=${details.seed} counterexample=${JSON.stringify(details.counterexample)} error=${String(details.errorInstance)}`,
    );
    expect(details.failed).toBe(true);
  });

  it("info only (no assertion): retention at +-1000 Hz for on-band dial positions that are not perfectly tuned", () => {
    const worst: Record<string, { dial: number; lossDb: number }> = {};
    for (const s of SETTINGS) {
      for (const st of STATIONS) {
        let w: { dial: number; lossDb: number } = { dial: st.dial, lossDb: 0 };
        for (let dial = st.dial - 5; dial <= st.dial + 4; dial++) {
          const m = mapDialToScaled(dial);
          if (!m.onBand) continue;
          const sos = bpfSosForSetting(m.centreHz, s);
          for (const off of [-1000, 1000]) {
            const l = Math.abs(gainDb(sos, st.carrierHz + off) - gainDb(sos, st.carrierHz));
            if (l > w.lossDb) w = { dial, lossDb: l };
          }
        }
        worst[`${st.name} ${s}`] = w;
      }
    }
    // eslint-disable-next-line no-console
    console.log(`P4 info, worst |retention loss| over on-band dials (not part of Property 4): ${JSON.stringify(worst)}`);
    expect(Object.keys(worst).length).toBe(6);
  });
});

describe("Milestone 1 regression with rfBandwidthSetting = medium (Req 17.4, Node-checkable part)", () => {
  const M1_ANALYTIC_ACR_DB = 43.4954375073206;

  for (const st of STATIONS) {
    const other = st.carrierHz === 8000 ? 16000 : 8000;

    it(`Station ${st.name}: derived state equals the M1 state (centre ${st.carrierHz}, 5000 Hz, 4 sections)`, () => {
      const d = deriveM1State({ tuningKhz: st.dial, rfBandwidthSetting: "medium", volume: 0.5 });
      expect(d).toEqual({ bpfCenterHz: st.carrierHz, bpfBandwidthHz: 5000, bpfSections: 4, outputGain: 0.5 });
      // The same values are accepted by the unchanged M1 state and give the M1 band-pass design.
      const m1 = createM1State();
      m1.set({ bpfCenterHz: d.bpfCenterHz, bpfBandwidthHz: d.bpfBandwidthHz, bpfSections: d.bpfSections });
      const full = createReceiverState({ tuningKhz: st.dial, rfBandwidthSetting: "medium" }).get();
      expect(bpfSosFor(full)).toEqual(bpfSosFor(m1.get()));
    });

    it(`Station ${st.name}: analytic ACR is 43.5 dB within 1 dB (M1: 43.495 dB)`, () => {
      const full = createReceiverState({ tuningKhz: st.dial, rfBandwidthSetting: "medium" }).get();
      const sos = bpfSosFor(full);
      const g = sosResponse(sos, FS, Float64Array.of(st.carrierHz, other)).magDb;
      const acr = (g[0] as number) - (g[1] as number);
      // eslint-disable-next-line no-console
      console.log(`M1 regression analytic ACR ${st.name}: ${acr.toFixed(6)} dB`);
      expect(Math.abs(acr - 43.5)).toBeLessThanOrEqual(1);
      expect(Math.abs(acr - M1_ANALYTIC_ACR_DB)).toBeLessThan(1e-3);
    });
  }
});
