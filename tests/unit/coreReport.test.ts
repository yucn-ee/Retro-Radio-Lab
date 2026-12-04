import { describe, expect, it } from "vitest";
import { StageError } from "../../src/audio/offline";
import { createReceiverState } from "../../src/state/receiverState";
import {
  assembleReport,
  assembleReproducibility,
  compareBuffers,
  reproStatus,
  runCoreTests,
  type CoreTest1Result,
  type CoreTest2Result,
  type CoreTest3Result,
  type CoreTestReport,
  type PassbandReport,
  type ReportConfig,
  type RunCoreTestsDeps,
} from "../../src/verify/coreTests";

const FLOAT32_EPS = 1.2e-7;

describe("compareBuffers", () => {
  it("reports identical arrays as identical with zero difference", () => {
    const r = compareBuffers(new Float32Array([1, -2, 3]), new Float32Array([1, -2, 3]));
    expect(r).toEqual({ identical: true, maxAbsDiff: 0, length: 3 });
  });

  it("reports a 1e-7 difference as not identical", () => {
    const a = new Float32Array([0.5, 0.25, 0.125]);
    const b = new Float32Array([0.5, 0.25 + 1e-7, 0.125]);
    const r = compareBuffers(a, b);
    expect(r.identical).toBe(false);
    expect(Math.abs(r.maxAbsDiff - 1e-7)).toBeLessThan(FLOAT32_EPS);
  });

  it("throws RangeError on a length mismatch", () => {
    expect(() => compareBuffers([1, 2], [1, 2, 3])).toThrow(RangeError);
  });

  it("throws RangeError on NaN or Infinity (a NaN would hide a difference)", () => {
    expect(() => compareBuffers([1, NaN], [1, 2])).toThrow(RangeError);
    expect(() => compareBuffers([1, 2], [1, Infinity])).toThrow(RangeError);
  });
});

describe("reproducibility status (Req 10.9 and design Property 14)", () => {
  it("is PASS at 0, PASS within tolerance at 1e-7, FAIL above", () => {
    expect(reproStatus(0)).toBe("PASS");
    expect(reproStatus(5e-8)).toBe("PASS (within 1e-7 tolerance)");
    expect(reproStatus(1e-7)).toBe("PASS (within 1e-7 tolerance)");
    expect(reproStatus(2e-7)).toBe("FAIL");
    expect(reproStatus(0.5)).toBe("FAIL");
  });

  it("rejects negative or non-finite differences", () => {
    expect(() => reproStatus(NaN)).toThrow(RangeError);
    expect(() => reproStatus(-1)).toThrow(RangeError);
  });

  it("aggregates per-buffer comparisons to the overall maximum", () => {
    const r = assembleReproducibility([
      { name: "synthesis", identical: true, maxAbsDiff: 0, length: 10 },
      { name: "bpf", identical: false, maxAbsDiff: 3e-8, length: 10 },
    ]);
    expect(r.identical).toBe(false);
    expect(r.maxAbsDiff).toBe(3e-8);
    expect(r.status).toBe("PASS (within 1e-7 tolerance)");
    expect(r.samplesCompared).toBe(20);
  });
});

// ----- fixtures ---------------------------------------------------------------

const config: ReportConfig = {
  receiverState: createReceiverState().get() as ReportConfig["receiverState"],
  fsHz: 48000,
  carrierAHz: 8000,
  carrierBHz: 16000,
  toneAHz: 1000,
  toneBHz: 1400,
  modIndex: 0.8,
  carrierAmplitude: 0.25,
  toneRenderSamples: 48000,
  analysisWindowStart: 4800,
  analysisWindowEnd: 28799,
};

function ct1(status: "PASS" | "FAIL" = "PASS"): CoreTest1Result {
  return {
    peaks: [],
    details: [],
    status,
    reasons: status === "FAIL" ? ["peak 8000 Hz: missing"] : [],
  };
}

function ct2(status: "PASS" | "FAIL" = "PASS", investigate: string[] = []): CoreTest2Result {
  return {
    status,
    reasons: status === "FAIL" ? ["SINAD 10 dB is below 30 dB"] : [],
    investigate,
    stationBInvestigate: ["THD 2 % > 1 %"],
  } as unknown as CoreTest2Result;
}

function ct3(
  status: CoreTest3Result["status"] = "PASS",
  investigate: string[] = [],
): CoreTest3Result {
  return {
    status,
    reasons: status === "FAIL" ? ["ACR tuned A 20 dB is below 30 dB"] : [],
    goalNotMet: status === "PASS (design goal not met)" ? ["DIR 35 dB is below 40"] : [],
    investigate,
  } as unknown as CoreTest3Result;
}

const passband = { widthHz: 5000 } as unknown as PassbandReport;
const reproOk = assembleReproducibility([
  { name: "synthesis", identical: true, maxAbsDiff: 0, length: 4 },
]);

function build(
  c1: CoreTest1Result,
  c2: CoreTest2Result,
  c3: CoreTest3Result,
  repro = reproOk,
): CoreTestReport {
  return assembleReport({
    coreTest1: c1,
    coreTest2: c2,
    coreTest3: c3,
    passband,
    reproducibility: repro,
    userAgent: "UA",
    config,
    generatedAt: "2026-01-01T00:00:00.000Z",
  });
}

describe("assembleReport", () => {
  it("is PASS when all parts pass and has the fixed header fields", () => {
    const r = build(ct1(), ct2(), ct3());
    expect(r.status).toBe("PASS");
    expect(r.type).toBe("m1-report");
    expect(r.sampleRateOffline).toBe(48000);
    expect(r.sampleRatePlayback).toBeNull();
    expect(r.userAgent).toBe("UA");
    expect(r.reasons).toEqual([]);
  });

  it("reports PASS (design goal not met) when Core Test 3 is in the middle band", () => {
    const r = build(ct1(), ct2(), ct3("PASS (design goal not met)"));
    expect(r.status).toBe("PASS (design goal not met)");
    expect(r.goalNotMet).toHaveLength(1);
  });

  it("is FAIL with aggregated, prefixed reasons when any part fails", () => {
    const r = build(ct1("FAIL"), ct2("FAIL"), ct3("FAIL"));
    expect(r.status).toBe("FAIL");
    expect(r.reasons).toEqual([
      "Core Test 1: peak 8000 Hz: missing",
      "Core Test 2: SINAD 10 dB is below 30 dB",
      "Core Test 3: ACR tuned A 20 dB is below 30 dB",
    ]);
  });

  it("is FAIL when reproducibility exceeds 1e-7", () => {
    const bad = assembleReproducibility([
      { name: "bpf", identical: false, maxAbsDiff: 1e-3, length: 4 },
    ]);
    const r = build(ct1(), ct2(), ct3(), bad);
    expect(r.status).toBe("FAIL");
    expect(r.reasons[0]).toContain("Reproducibility");
  });

  it("aggregates investigate flags without affecting the status", () => {
    const r = build(ct1(), ct2("PASS", ["SINAD 50 dB < 60 dB"]), ct3("PASS", ["DIR tuned A: 35 dB < 40 dB"]));
    expect(r.status).toBe("PASS");
    expect(r.investigate).toEqual([
      "Core Test 2 Station A: SINAD 50 dB < 60 dB",
      "Core Test 2 Station B diagnostic: THD 2 % > 1 %",
      "Core Test 3: DIR tuned A: 35 dB < 40 dB",
    ]);
  });
});

// ----- runCoreTests with stubbed steps ----------------------------------------

interface Recorder {
  events: string[];
  active: number;
  overlap: boolean;
}

function step<T>(rec: Recorder, name: string, value: T): Promise<T> {
  rec.events.push(`start ${name}`);
  rec.active++;
  if (rec.active > 1) rec.overlap = true;
  return new Promise<T>((resolve) => {
    setTimeout(() => {
      rec.active--;
      rec.events.push(`end ${name}`);
      resolve(value);
    }, 1);
  });
}

function fakeBuffer(): AudioBuffer {
  const data = new Float32Array([0.1, -0.2, 0.3]);
  return { getChannelData: () => data } as unknown as AudioBuffer;
}

function makeDeps(rec: Recorder, logged: CoreTestReport[], failCt3 = false): Partial<RunCoreTestsDeps> {
  const taps = {
    bpf: new Float32Array([1, 2]),
    rectifier: new Float32Array([1, 2]),
    lpf: new Float32Array([1, 2]),
    hpf: new Float32Array([1, 2]),
    sampleRate: 48000,
  };
  return {
    renderSynthesis: (async () => step(rec, "synth", fakeBuffer())) as unknown as RunCoreTestsDeps["renderSynthesis"],
    renderReceiver: (async () => step(rec, "receiver", taps)) as unknown as RunCoreTestsDeps["renderReceiver"],
    coreTest1: () => {
      rec.events.push("coreTest1");
      return ct1();
    },
    runCoreTest2: (async () => step(rec, "ct2", ct2())) as unknown as RunCoreTestsDeps["runCoreTest2"],
    runCoreTest3: (async () => {
      if (failCt3) {
        rec.events.push("start ct3");
        throw new StageError("receiver", new Error("boom"));
      }
      return step(rec, "ct3", { passband, coreTest3: ct3() });
    }) as unknown as RunCoreTestsDeps["runCoreTest3"],
    log: (r) => logged.push(r),
    userAgent: () => "UA",
  };
}

describe("runCoreTests", () => {
  it("runs the steps sequentially in the specified order and logs one m1-report", async () => {
    const rec: Recorder = { events: [], active: 0, overlap: false };
    const logged: CoreTestReport[] = [];
    const report = await runCoreTests(createReceiverState(), { deps: makeDeps(rec, logged) });

    const starts = rec.events.filter((e) => e.startsWith("start ") || e === "coreTest1");
    expect(starts).toEqual([
      "start synth",
      "coreTest1",
      "start ct2",
      "start ct3",
      "start synth",
      "start synth",
      "start receiver",
      "start receiver",
    ]);
    expect(rec.overlap).toBe(false);

    expect(logged).toHaveLength(1);
    expect(logged[0]).toBe(report);
    expect(report.type).toBe("m1-report");
    for (const key of ["coreTest1", "coreTest2", "coreTest3", "passband", "reproducibility"] as const) {
      expect(report[key]).toBeDefined();
    }
    expect(report.reproducibility.identical).toBe(true);
    expect(report.reproducibility.maxAbsDiff).toBe(0);
    expect(report.status).toBe("PASS");
  });

  it("propagates a rejected stage and logs no report", async () => {
    const rec: Recorder = { events: [], active: 0, overlap: false };
    const logged: CoreTestReport[] = [];
    const err = await runCoreTests(createReceiverState(), { deps: makeDeps(rec, logged, true) }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(StageError);
    expect((err as StageError).stage).toBe("receiver");
    expect(logged).toHaveLength(0);
  });
});
