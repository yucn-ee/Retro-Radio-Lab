/**
 * Cross-check of the RF band-pass against the SciPy reference (spec receiver-mvp-dsp task 10.1,
 * Req 17.2, 17.3, 5.11). The reference JSON is produced by `scripts/reference/bandpass_reference.py`
 * and loaded with `import.meta.glob` (no `node:fs`), so a missing file is tolerated.
 * When the JSON is absent the test is skipped with an explicit "pending" message.
 */
import { describe, expect, it } from "vitest";
import { FS } from "../../src/config/frequencyPlan";
import { sosResponse } from "../../src/dsp/sos";
import { bpfSosForSetting } from "../../src/receiver/rfFilter";
import type { RfBandwidthSetting } from "../../src/receiver/state";

interface BandpassRef {
  fs: number;
  floorDb: number;
  freqsHz: number[];
  cases: Array<{
    setting: RfBandwidthSetting;
    centreHz: number;
    effectiveBandwidthHz: number;
    sections: number;
    magDb: number[];
  }>;
}

const files = import.meta.glob("../reference/bandpass.json", {
  eager: true,
  query: "?raw",
  import: "default",
}) as Record<string, string>;
const raw = Object.values(files)[0];
const ref: BandpassRef | undefined = raw ? (JSON.parse(raw) as BandpassRef) : undefined;

const TOLERANCE_DB = 0.1;

describe("RF band-pass vs SciPy reference (tests/reference/bandpass.json)", () => {
  if (!ref) {
    it.skip("pending: tests/reference/bandpass.json not found; run `py scripts/reference/bandpass_reference.py` (needs numpy and scipy)", () => {});
    return;
  }
  const r = ref;

  it("covers the three settings, station centres and the clamped WIDE cases", () => {
    const wide = r.cases.filter((c) => c.setting === "wide").map((c) => c.centreHz);
    expect(new Set(r.cases.map((c) => c.setting))).toEqual(new Set(["wide", "medium", "narrow"]));
    for (const centre of [6000, 8000, 16000, 18000]) expect(wide).toContain(centre);
    expect(r.fs).toBe(FS);
  });

  for (const c of r.cases) {
    it(`${c.setting} @ ${c.centreHz} Hz matches SciPy within ${TOLERANCE_DB} dB`, () => {
      const freqs = Float64Array.from(r.freqsHz);
      const { magDb } = sosResponse(bpfSosForSetting(c.centreHz, c.setting), FS, freqs);
      let worst = 0;
      let compared = 0;
      for (let i = 0; i < freqs.length; i++) {
        const expected = c.magDb[i] as number;
        if (expected < r.floorDb) continue;
        compared++;
        worst = Math.max(worst, Math.abs((magDb[i] as number) - expected));
      }
      expect(compared).toBeGreaterThan(50);
      expect(worst).toBeLessThanOrEqual(TOLERANCE_DB);
    });
  }
});
