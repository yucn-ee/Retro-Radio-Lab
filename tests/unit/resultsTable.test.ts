import { describe, expect, it } from "vitest";
import { MISSING, formatNumber, reportToRows } from "../../src/ui/resultsTable";
import { parseCenterInput } from "../../src/ui/tuningInput";
import type { CoreTestReport, MetricResult } from "../../src/verify/coreTests";

function metric(name: string, value: number, over: Partial<MetricResult> = {}): MetricResult {
  return { name, value, unit: "dB", threshold: 30, goal: 40, status: "PASS", ...over };
}

// Minimal hand-built report with only the fields reportToRows reads.
const report = {
  coreTest1: {
    peaks: [
      metric("peak 8000", 8000.2, { unit: "Hz", threshold: -60, goal: null }),
      metric("peak 7000", Number.NaN, { unit: "Hz", threshold: null, goal: null, status: "FAIL" }),
    ],
  },
  coreTest2: {
    sinad: metric("sinad", 70.5),
    nre: metric("nre", 0.2, { unit: "%", threshold: 5 }),
    thd: metric("thd", 0.1, { unit: "%", threshold: 5 }),
    dominantFrequency: metric("dominantFrequency", 1000, { unit: "Hz", threshold: null }),
    delayMs: 0.25,
    stationB: [metric("B sinad", 65, { threshold: null, status: "REPORT" })],
  },
  coreTest3: {
    acrA: metric("acrA", 43.5),
    acrB: metric("acrB", 43.4),
    dirA: [1, 2, 3, 4].map((i) => metric(`dirA[${i}]`, 40 + i)),
    dirB: [1, 2, 3, 4].map((i) => metric(`dirB[${i}]`, 40 + i)),
    dirWorstA: metric("dirWorstA", 41),
    dirWorstB: metric("dirWorstB", 41),
  },
  reproducibility: { maxAbsDiff: 0, toleranceUsed: 1e-7, status: "PASS" },
  passband: { widthHz: 5000, rippleDb: 0.01, status: "REPORT" },
} as unknown as CoreTestReport;

describe("reportToRows", () => {
  const rows = reportToRows(report);

  it("emits rows in fixed order with the expected count", () => {
    expect(rows).toHaveLength(2 + 5 + 1 + 12 + 1 + 2);
    expect(rows[0].test).toBe("Core Test 1");
    expect(rows[2].test).toBe("Core Test 2 (Station A)");
    expect(rows[6].metric).toBe("delay");
    expect(rows[7].test).toBe("Core Test 2 (Station B)");
    expect(rows[8].metric).toBe("acrA");
    expect(rows[rows.length - 3].test).toBe("Reproducibility");
    expect(rows[rows.length - 1].metric).toBe("ripple");
  });

  it("carries statuses and units", () => {
    expect(rows[1].status).toBe("FAIL");
    expect(rows[0].unit).toBe("Hz");
    expect(rows[6].unit).toBe("ms");
    expect(rows[6].status).toBe("REPORT");
    expect(rows[rows.length - 2].status).toBe("REPORT");
  });

  it("shows null threshold and NaN value as an em dash", () => {
    expect(rows[1].value).toBe(MISSING);
    expect(rows[1].threshold).toBe(MISSING);
    expect(rows[0].threshold).toBe("-60.000");
  });
});

describe("formatNumber", () => {
  it("formats finite, zero, infinite and missing values", () => {
    expect(formatNumber(8000.2)).toBe("8000.2");
    expect(formatNumber(0)).toBe("0");
    expect(formatNumber(1e-7)).toBe("1.000e-7");
    expect(formatNumber(Infinity)).toBe("\u221E");
    expect(formatNumber(null)).toBe(MISSING);
    expect(formatNumber(Number.NaN)).toBe(MISSING);
  });
});

describe("parseCenterInput", () => {
  it("returns NaN for empty and non-numeric text", () => {
    expect(parseCenterInput("")).toBeNaN();
    expect(parseCenterInput("   ")).toBeNaN();
    expect(parseCenterInput("abc")).toBeNaN();
  });
  it("parses numeric strings", () => {
    expect(parseCenterInput("8000")).toBe(8000);
    expect(parseCenterInput(" 12500.5 ")).toBe(12500.5);
  });
});
