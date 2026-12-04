import csvText from "../../docs/data/rf-filter-table.csv?raw";
import { describe, expect, it } from "vitest";
import { FS, NYQUIST_HZ, bpfEdgesHz } from "../../src/config/frequencyPlan";
import { bpfSosFor } from "../../src/audio/receiver";
import { createReceiverState as createM1State } from "../../src/state/receiverState";
import { designButterworthBandpass, maxPoleRadius, sosResponse } from "../../src/dsp/sos";
import {
  EDGE_MARGIN_HZ,
  RF_FILTER_TABLE,
  bpfSosForSetting,
  effectiveBandwidthHz,
  rfFilterResponse,
} from "../../src/receiver/rfFilter";
import { deriveM1State, type RfBandwidthSetting } from "../../src/receiver/state";
import { mapDialToScaled } from "../../src/receiver/tuningMapper";

const SETTINGS: RfBandwidthSetting[] = ["wide", "medium", "narrow"];

/** CSV of every dial value 600..1600 and every setting (data for Technical_Review §6a). */
function buildCsv(): string {
  const lines = [
    "dialKhz,onBand,setting,centreHz,nominalBwHz,effectiveBwHz,lowerEdgeHz,upperEdgeHz,lowerMarginHz,upperMarginHz,clamped,maxPoleRadius",
  ];
  for (let dial = 600; dial <= 1600; dial++) {
    const m = mapDialToScaled(dial);
    for (const setting of SETTINGS) {
      const nominal = RF_FILTER_TABLE[setting].bandwidthHz;
      const bw = effectiveBandwidthHz(m.centreHz, nominal);
      const [f1, f2] = bpfEdgesHz(m.centreHz, bw);
      const radius = maxPoleRadius(bpfSosForSetting(m.centreHz, setting));
      lines.push(
        [dial, m.onBand, setting, m.centreHz, nominal, bw, f1, f2, f1, NYQUIST_HZ - f2, bw < nominal, radius.toFixed(4)].join(","),
      );
    }
  }
  return lines.join("\n") + "\n";
}

describe("RF_Filter set", () => {
  it("table values and edge margin", () => {
    expect(RF_FILTER_TABLE.wide).toEqual({ bandwidthHz: 14000, sections: 3 });
    expect(RF_FILTER_TABLE.medium).toEqual({ bandwidthHz: 5000, sections: 4 });
    expect(RF_FILTER_TABLE.narrow).toEqual({ bandwidthHz: 3000, sections: 4 });
    expect(EDGE_MARGIN_HZ).toBe(500);
  });

  it("medium at 8000 and 16000 Hz equals the Milestone 1 5000 Hz design", () => {
    for (const c of [8000, 16000]) {
      const m1 = bpfSosFor({ bpfCenterHz: c, bpfBandwidthHz: 5000, bpfSections: 4, outputGain: 1 });
      const [f1, f2] = bpfEdgesHz(c, 5000);
      expect(bpfSosForSetting(c, "medium")).toEqual(m1);
      expect(bpfSosForSetting(c, "medium")).toEqual(designButterworthBandpass(FS, f1, f2, 4));
    }
  });

  it("orders wide > medium > narrow at every dial position, never clamping medium/narrow", () => {
    for (let dial = 600; dial <= 1600; dial++) {
      const c = mapDialToScaled(dial).centreHz;
      const w = effectiveBandwidthHz(c, 14000);
      const m = effectiveBandwidthHz(c, 5000);
      const n = effectiveBandwidthHz(c, 3000);
      expect(m).toBe(5000);
      expect(n).toBe(3000);
      expect(w).toBeGreaterThan(m);
    }
  });

  it("WIDE clamps exactly at dial 1075-1078 and 1092-1095 inside the station windows", () => {
    const clamped: number[] = [];
    for (let dial = 1075; dial <= 1095; dial++) {
      if (dial === 1085) continue;
      const c = mapDialToScaled(dial).centreHz;
      if (effectiveBandwidthHz(c, 14000) < 14000) clamped.push(dial);
    }
    expect(clamped).toEqual([1075, 1076, 1077, 1078, 1092, 1093, 1094, 1095]);
    expect(effectiveBandwidthHz(6000, 14000)).toBe(11000);
  });

  it("never throws, keeps edges within margins, and M1 validation accepts every derived state", () => {
    const m1 = createM1State();
    for (let dial = 600; dial <= 1600; dial++) {
      for (const setting of SETTINGS) {
        const d = deriveM1State({ tuningKhz: dial, rfBandwidthSetting: setting, volume: 0.5 });
        expect(d.bpfSections).toBe(RF_FILTER_TABLE[setting].bandwidthHz === 14000 ? 3 : 4);
        const [f1, f2] = bpfEdgesHz(d.bpfCenterHz, d.bpfBandwidthHz);
        expect(f1).toBeGreaterThanOrEqual(EDGE_MARGIN_HZ);
        expect(f2).toBeLessThanOrEqual(NYQUIST_HZ - EDGE_MARGIN_HZ);
        expect(() => m1.set(d)).not.toThrow();
        const sos = bpfSosForSetting(d.bpfCenterHz, setting);
        expect(maxPoleRadius(sos)).toBeLessThan(1);
      }
    }
  });

  it("rfFilterResponse is the analytic response of bpfSosForSetting, ~0 dB at the centre", () => {
    const f = Float64Array.of(5500, 8000, 10500);
    const r = rfFilterResponse(8000, "medium", f);
    expect(r.freqHz).toBe(f);
    expect(r.magDb[1]).toBeCloseTo(0, 3);
    expect(r.magDb[0]).toBeCloseTo(-3.01, 1);
    expect(r.magDb[2]).toBeCloseTo(-3.01, 1);
  });

  it("reports sideband gain at fc +/- 1700 Hz (feasibility: MED -0.08/-0.28, NARROW -6.25/-5.47 dB)", () => {
    const f = Float64Array.of(8000 - 1700, 8000 + 1700);
    const med = rfFilterResponse(8000, "medium", f).magDb;
    const nar = rfFilterResponse(8000, "narrow", f).magDb;
    console.log(
      `RETENTION fc=8000 +/-1700 Hz: MED ${med[0]!.toFixed(3)} / ${med[1]!.toFixed(3)} dB, NARROW ${nar[0]!.toFixed(3)} / ${nar[1]!.toFixed(3)} dB`,
    );
    expect(Math.abs(med[0]! + 0.08)).toBeLessThan(0.05);
    expect(Math.abs(med[1]! + 0.28)).toBeLessThan(0.05);
    expect(Math.abs(nar[0]! + 6.25)).toBeLessThan(0.05);
    expect(Math.abs(nar[1]! + 5.47)).toBeLessThan(0.05);
    // sosResponse agrees with rfFilterResponse
    expect(sosResponse(bpfSosForSetting(8000, "narrow"), FS, f).magDb[0]).toBe(nar[0]);
  });

  it("CSV summary: WIDE clamps at 988 of 1001 positions, MEDIUM/NARROW never; margins >= 500 Hz", () => {
    const rows = csvText.trim().split("\n").slice(1).map((l) => l.split(","));
    const stat = (s: string) => {
      const r = rows.filter((x) => x[2] === s);
      return {
        n: r.length,
        clamped: r.filter((x) => x[10] === "true").length,
        minLower: Math.min(...r.map((x) => Number(x[8]))),
        minUpperMargin: Math.min(...r.map((x) => Number(x[9]))),
        maxPole: Math.max(...r.map((x) => Number(x[11]))),
      };
    };
    const w = stat("wide");
    const m = stat("medium");
    const n = stat("narrow");
    console.log(`CSVSTAT wide ${JSON.stringify(w)} medium ${JSON.stringify(m)} narrow ${JSON.stringify(n)}`);
    expect([w.n, m.n, n.n]).toEqual([1001, 1001, 1001]);
    expect([w.clamped, m.clamped, n.clamped]).toEqual([988, 0, 0]);
    for (const s of [w, m, n]) {
      expect(s.minLower).toBeGreaterThanOrEqual(500);
      expect(s.minUpperMargin).toBeGreaterThanOrEqual(500);
      expect(s.maxPole).toBeLessThan(1);
    }
  });

  it("docs/data/rf-filter-table.csv matches the implementation (regenerate: node scripts/dump-rf-filter-table.mjs)", () => {
    const csv = buildCsv();
    expect(csv.split("\n").length).toBe(1 + 1001 * 3 + 1);
    expect(csvText.replace(/\r\n/g, "\n")).toBe(csv);
  });
});
