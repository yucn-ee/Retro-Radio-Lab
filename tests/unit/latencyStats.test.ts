import { describe, expect, it } from "vitest";
import { MEDIAN_BUDGET_MS, formatLatencySummary, median, summarizeLatency, worst } from "../../src/verify/latencyStats";

describe("latencyStats", () => {
  it("median handles odd, even and unsorted input without mutating it", () => {
    const xs = [30, 10, 20];
    expect(median(xs)).toBe(20);
    expect(xs).toEqual([30, 10, 20]);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([7])).toBe(7);
  });

  it("worst is the maximum", () => {
    expect(worst([5, 900, 12])).toBe(900);
  });

  it("summarizeLatency excludes the warm-up sample", () => {
    const s = summarizeLatency([5000, 100, 200, 300], 1);
    expect(s.count).toBe(3);
    expect(s.medianMs).toBe(200);
    expect(s.worstMs).toBe(300);
    expect(s.bestMs).toBe(100);
    expect(s.meanMs).toBeCloseTo(200, 10);
    expect(s.medianExceedsBudget).toBe(false);
  });

  it("flags a median strictly above the 1500 ms budget", () => {
    expect(MEDIAN_BUDGET_MS).toBe(1500);
    expect(summarizeLatency([0, 1500, 1500, 1500]).medianExceedsBudget).toBe(false);
    expect(summarizeLatency([0, 1501, 1501, 1501]).medianExceedsBudget).toBe(true);
  });

  it("rejects empty, too-short, negative and non-finite input", () => {
    expect(() => median([])).toThrow(RangeError);
    expect(() => summarizeLatency([1], 1)).toThrow(RangeError);
    expect(() => summarizeLatency([1, 2], -1)).toThrow(RangeError);
    expect(() => summarizeLatency([1, -2, 3], 1)).toThrow(RangeError);
    expect(() => summarizeLatency([1, Number.NaN, 3], 1)).toThrow(RangeError);
  });

  it("formats a summary line", () => {
    const line = formatLatencySummary("1080 MED", summarizeLatency([0, 2000, 2100, 2200]));
    expect(line).toContain("1080 MED");
    expect(line).toContain("median 2100 ms");
    expect(line).toContain("worst 2200 ms");
    expect(line).toContain("EXCEEDS");
  });
});
