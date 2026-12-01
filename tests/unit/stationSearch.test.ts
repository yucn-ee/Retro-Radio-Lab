import { describe, expect, it } from "vitest";
import { stationSearchFrame } from "../../src/service-bench/station-search";

describe("illustrative dial search lens", () => {
  it("retains separate 1080 and 1090 station positions without inventing traces", () => {
    const frame = stationSearchFrame(1085);
    expect(frame.searchDialKhz).toBe(1085);
    expect(frame.stations?.map(s => s.dialKhz)).toEqual([1080, 1090]);
    expect(frame.xAxis.min).toBeLessThan(1080);
    expect(frame.xAxis.max).toBeGreaterThan(1090);
    expect(frame.traces).toEqual([]);
    expect(frame.xAxis.ticks).toContain(1080);
    expect(frame.xAxis.ticks).toContain(1090);
  });
  it.each([590, 600, 601, 1081, 1599, 1600, 1610])("keeps the lens inside the full band at %i", dial => {
    const frame = stationSearchFrame(dial);
    expect(frame.xAxis.min).toBeGreaterThanOrEqual(600);
    expect(frame.xAxis.max).toBeLessThanOrEqual(1600);
    expect(frame.xAxis.max - frame.xAxis.min).toBe(60);
    expect(frame.searchDialKhz).toBeGreaterThanOrEqual(frame.xAxis.min);
    expect(frame.searchDialKhz).toBeLessThanOrEqual(frame.xAxis.max);
  });
});
