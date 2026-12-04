import { describe, expect, it } from "vitest";
import type { DetectorMetrics } from "../../src/receiver/dataInterface";
import {
  computeSpeechFidelityMetrics,
  evaluateTaskA,
  evaluateTaskB,
  evaluateTaskC,
  evaluateTaskD,
  evaluateTaskE,
} from "../../src/receiver/taskEvaluators";
import { mapDialToScaled } from "../../src/receiver/tuningMapper";
import type { RfBandwidthSetting } from "../../src/receiver/state";

const SETTINGS: RfBandwidthSetting[] = ["wide", "medium", "narrow"];

const goodDetector: DetectorMetrics = {
  rippleRaw: 0.3,
  trackingErrorRaw: 0.3,
  efficiency: 0.8,
  trackingErrorPost: 0.05,
  broadcastTrackingErrorPost: 0.07,
  broadcastEfficiency: 0.8,
  broadcastIncludesAudioLpf: false,
};

describe("evaluateTaskA", () => {
  it("passes at and above 20 dB, fails below with the shortfall", () => {
    expect(evaluateTaskA(20).status).toBe("PASS");
    expect(evaluateTaskA(35).status).toBe("PASS");
    const r = evaluateTaskA(12.5);
    expect(r.status).toBe("NOT_YET");
    expect(r.reasonKey).toBe("taskA.lowSnr");
    expect(r.metrics.shortfall).toBeCloseTo(7.5, 12);
  });
  it("null or NaN is NOT_YET with an .unavailable reason", () => {
    for (const v of [null, NaN]) {
      const r = evaluateTaskA(v);
      expect(r.status).toBe("NOT_YET");
      expect(r.reasonKey.endsWith(".unavailable")).toBe(true);
    }
  });
});

describe("evaluateTaskB", () => {
  it("boundaries: level loss 3 dB and fidelity delta -3 dB pass", () => {
    expect(evaluateTaskB(3, -3).status).toBe("PASS");
    expect(evaluateTaskB(0, 0).status).toBe("PASS");
  });
  it("reports the failing metric and its shortfall", () => {
    const a = evaluateTaskB(4.5, 0);
    expect([a.reasonKey, a.metrics.shortfall]).toEqual(["taskB.levelLoss", 1.5]);
    const b = evaluateTaskB(1, -5);
    expect([b.reasonKey, b.metrics.shortfall]).toEqual(["taskB.fidelityLoss", 2]);
  });
  it("null input is unavailable", () => {
    expect(evaluateTaskB(null, 0).reasonKey).toBe("taskB.unavailable");
    expect(evaluateTaskB(0, null).reasonKey).toBe("taskB.unavailable");
  });
});

describe("evaluateTaskC", () => {
  it("boundaries: DIR 30 dB and fidelity -3 dB pass", () => {
    expect(evaluateTaskC(30, -3).status).toBe("PASS");
  });
  it("reports interference first, then fidelity", () => {
    const a = evaluateTaskC(25.8, -0.2);
    expect([a.reasonKey, a.metrics.shortfall]).toEqual(["taskC.interference", expect.closeTo(4.2, 9)]);
    const b = evaluateTaskC(106, -6.6);
    expect(b.reasonKey).toBe("taskC.fidelityLoss");
    expect(b.metrics.shortfall).toBeCloseTo(3.6, 9);
  });
  it("null input is unavailable", () => {
    expect(evaluateTaskC(null, -1).reasonKey).toBe("taskC.unavailable");
  });
});

describe("evaluateTaskD", () => {
  it("passes on the good metrics and ignores raw metrics", () => {
    expect(evaluateTaskD(goodDetector).status).toBe("PASS");
    expect(evaluateTaskD({ ...goodDetector, rippleRaw: 99, trackingErrorRaw: 99 }).status).toBe("PASS");
  });
  it("weak output, clipping and broadcast failures have distinct reason keys", () => {
    expect(evaluateTaskD({ ...goodDetector, efficiency: 0.64 }).reasonKey).toBe("taskD.tooSmallWeak");
    expect(evaluateTaskD({ ...goodDetector, trackingErrorPost: 0.11 }).reasonKey).toBe("taskD.tooLargeClipping");
    expect(evaluateTaskD({ ...goodDetector, broadcastTrackingErrorPost: 0.11 }).reasonKey).toBe(
      "taskD.broadcastDistorted",
    );
    expect(evaluateTaskD({ ...goodDetector, broadcastEfficiency: 0.7 }).reasonKey).toBe("taskD.broadcastDistorted");
  });
  it("threshold edges are inclusive", () => {
    expect(
      evaluateTaskD({
        ...goodDetector,
        trackingErrorPost: 0.08,
        efficiency: 0.708,
        broadcastTrackingErrorPost: 0.1,
        broadcastEfficiency: 0.708,
      }).status,
    ).toBe("PASS");
  });
  it("null metrics are unavailable", () => {
    expect(evaluateTaskD(null).reasonKey).toBe("taskD.unavailable");
  });
});

describe("evaluateTaskE", () => {
  const bc = { ...goodDetector, broadcastIncludesAudioLpf: true };
  it("passes at the boundaries", () => {
    expect(evaluateTaskE(20, 3, 3, { ...bc, broadcastTrackingErrorPost: 0.1, broadcastEfficiency: 0.708 }).status).toBe(
      "PASS",
    );
  });
  it("reason keys", () => {
    expect(evaluateTaskE(10, 0.1, 1, bc).reasonKey).toBe("taskE.tooMuchHiss");
    expect(evaluateTaskE(25, 0.1, 4.5, bc)).toMatchObject({ reasonKey: "taskE.tooDull" });
    expect(evaluateTaskE(25, 0.1, 4.5, bc).metrics.shortfall).toBeCloseTo(1.5, 9);
    expect(evaluateTaskE(25, 0.1, 1, { ...bc, broadcastTrackingErrorPost: 0.2 }).reasonKey).toBe(
      "taskE.broadcastDistorted",
    );
  });
  it("a broadcast check without the Audio_LPF, or a null input, is unavailable", () => {
    expect(evaluateTaskE(25, 0.1, 1, goodDetector).reasonKey).toBe("taskE.unavailable");
    expect(evaluateTaskE(null, 0.1, 1, bc).reasonKey).toBe("taskE.unavailable");
    expect(evaluateTaskE(25, 0.1, 1, null).reasonKey).toBe("taskE.unavailable");
  });
});

describe("computeSpeechFidelityMetrics (measured, Technical_Review §6a T4/T5)", () => {
  it("perfect tuning: zero loss and delta, fidelity matches the feasibility table", () => {
    const expected = { wide: -0.19, medium: -0.49, narrow: -6.62 };
    for (const s of SETTINGS) {
      const m = computeSpeechFidelityMetrics(s, 8000, 8000);
      expect(m.levelLossDb1000).toBeCloseTo(0, 9);
      expect(m.fidelityDeltaDb).toBeCloseTo(0, 9);
      expect(m.fidelity1700Db!).toBeCloseTo(expected[s], 0);
    }
  });

  it("Task B pass region at Station A (k = dial kHz from perfect tuning)", () => {
    const region: Record<string, number[]> = {};
    for (const s of SETTINGS) {
      region[s] = [];
      for (let k = -5; k <= 4; k++) {
        const centre = mapDialToScaled(1080 + k).centreHz;
        const m = computeSpeechFidelityMetrics(s, centre, 8000);
        if (evaluateTaskB(m.levelLossDb1000, m.fidelityDeltaDb).status === "PASS") region[s].push(k);
      }
    }
    // eslint-disable-next-line no-console
    console.log(`[task 15.3 preview] Task B pass region k: ${JSON.stringify(region)}`);
    for (const s of SETTINGS) expect(region[s]).toContain(0);
    expect(region.narrow.length).toBeLessThanOrEqual(region.medium.length);
    expect(region.medium.length).toBeLessThanOrEqual(region.wide.length);
  });

  it("the Task C Speech_Fidelity gate fails NARROW but not WIDE or MEDIUM at perfect tuning", () => {
    const gate = (s: RfBandwidthSetting) =>
      evaluateTaskC(60, computeSpeechFidelityMetrics(s, 8000, 8000).fidelity1700Db).status;
    expect(gate("wide")).toBe("PASS");
    expect(gate("medium")).toBe("PASS");
    expect(gate("narrow")).toBe("NOT_YET");
  });

  it("evaluators do not depend on any knob: same numbers give the same result", () => {
    expect(evaluateTaskA(25)).toEqual(evaluateTaskA(25));
  });
});
