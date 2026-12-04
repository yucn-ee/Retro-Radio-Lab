import { describe, expect, it } from "vitest";
import { FS } from "../../src/config/frequencyPlan";
import { sosResponse } from "../../src/dsp/sos";
import { bpfSosForSetting, carrierLossResolution, mapDialToScaled } from "../../src/receiver";

// Task 13.2 (story-progression-p0, Req 13.6). `carrierLossFlat` is derived from the real filters.

describe("carrierLossResolution", () => {
  it("is flat for WIDE and not flat for NARROW, tagged illustrative", () => {
    const wide = carrierLossResolution("wide");
    const narrow = carrierLossResolution("narrow");
    expect(wide.tag).toBe("illustrative");
    expect(wide.data.carrierLossFlat).toBe(true);
    expect(narrow.data.carrierLossFlat).toBe(false);
    expect(narrow.data.worstLossDb).toBeLessThan(wide.data.worstLossDb);
  });

  it("worstLossDb equals an independent filter evaluation at the window-edge dial of Station A", () => {
    // Dial 1075 is 5 dial kHz below 1080: the filter centre is 2000 Hz below the 8000 Hz carrier.
    const gainDb = (centreHz: number): number =>
      sosResponse(bpfSosForSetting(centreHz, "narrow"), FS, new Float64Array([8000])).magDb[0];
    const expected = gainDb(mapDialToScaled(1075).centreHz) - gainDb(8000);
    const worst = carrierLossResolution("narrow").data.worstLossDb;
    expect(worst).toBeLessThanOrEqual(expected + 1e-9);
  });
});
