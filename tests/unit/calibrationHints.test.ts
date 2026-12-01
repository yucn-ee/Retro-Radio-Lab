import { describe, expect, it } from "vitest";
import { bpfSosFor, type ReceiverTaps } from "../../src/audio/receiver";
import { defaultStations } from "../../src/audio/synthesis";
import { FS } from "../../src/config/frequencyPlan";
import {
  RENDER_LENGTH_SAMPLES,
  applySosFloat64,
  assembleRenderResult,
  createReceiverState,
  generateNoise,
  planRender,
  type RenderChainOutput,
  type RenderResult,
} from "../../src/receiver";
import type { DetectorMetrics, ReceptionMetrics } from "../../src/receiver/dataInterface";
import {
  CALIBRATION_HINT_RULES,
  calibrationHint,
  type CalibrationHintInput,
  type CalibrationHintResult,
  type CalibrationHintState,
} from "../../src/receiver/calibrationHints";
import { BROADCAST_UNAVAILABLE_REASON } from "../../src/receiver/serviceSignal";
import {
  evaluateTaskB,
  evaluateTaskC,
  evaluateTaskD,
  evaluateTaskE,
  withConsecutivePass,
} from "../../src/receiver/taskEvaluators";
import type { MvpTaskId } from "../../src/receiver/taskMonitor";

// Task 13.5 (story-progression-p0, Req 13.16, 13.17). Fixtures are hand-built numbers on either side of
// the evaluator thresholds; no DSP claim is made here.

const goodReception: ReceptionMetrics = {
  levelLossDb1000: 0.2,
  fidelity1700Db: -0.5,
  fidelityDeltaDb: -0.1,
  dirDb: 45,
  qualityDb: 26,
  whistleLevelDb: -45,
  hissReductionDb: 25,
  voiceLossDb1000: 0.1,
  voiceLossDb1700: 1.5,
};
const goodDetector: DetectorMetrics = {
  rippleRaw: 0.8,
  trackingErrorRaw: 0.37,
  efficiency: 0.74,
  trackingErrorPost: 0.01,
  broadcastTrackingErrorPost: 0.05,
  broadcastEfficiency: 0.74,
  broadcastIncludesAudioLpf: true,
};

function res(
  rm: Partial<ReceptionMetrics> = {},
  det: Partial<DetectorMetrics> = {},
  offsetDialKhz = 0,
  stale = false,
): CalibrationHintResult {
  return {
    stale,
    receptionMetrics: { data: { ...goodReception, ...rm }, tag: "measured", unit: "dB", axis: null },
    detectorMetrics: { data: { ...goodDetector, ...det }, tag: "measured", unit: "ratio", axis: null },
    tuningOffsetDialKhz: { data: offsetDialKhz, tag: "measured", unit: "dial kHz", axis: null },
  };
}

const baseState: CalibrationHintState = {
  tuningKhz: 1078,
  serviceMode: false,
  rfBandwidthSetting: "medium",
  detectorTauUs: 500,
  audioLpfCutoffHz: 3000,
};

function input(
  reasonKey: string,
  result: CalibrationHintResult | null,
  state: Partial<CalibrationHintState> = {},
): CalibrationHintInput {
  return { reasonKey, status: "NOT_YET", result, state: { ...baseState, ...state } };
}

describe("calibrationHint: Task B", () => {
  // tuningOffsetDialKhz = carrier minus filter centre: positive means the dial is BELOW the station.
  it("positive offset (dial below the station) -> increase, measured", () => {
    const h = calibrationHint("B", input("taskB.levelLoss", res({}, {}, 2)));
    expect(h).toMatchObject({ parameter: "tuningKhz", direction: "increase", basis: "measured" });
  });
  it("negative offset (dial above the station) -> decrease, for both B reason keys", () => {
    for (const key of ["taskB.levelLoss", "taskB.fidelityLoss"]) {
      expect(calibrationHint("B", input(key, res({}, {}, -3))).direction).toBe("decrease");
    }
  });
  it("zero offset -> none-clear (on station)", () => {
    const h = calibrationHint("B", input("taskB.levelLoss", res({}, {}, 0)));
    expect(h.direction).toBe("none-clear");
    expect(h.basis).toBeNull();
  });
  it("off-band and the guard dial 1085 -> none-clear search, even with a non-zero offset", () => {
    for (const tuningKhz of [900, 1085, 1500]) {
      const h = calibrationHint("B", input("taskB.levelLoss", res({}, {}, 5), { tuningKhz }));
      expect(h.direction).toBe("none-clear");
      expect(h.messageKey).toBe("calibrationHint.B.search");
    }
  });
  it("non-finite or non-measured offset -> none-clear search", () => {
    expect(calibrationHint("B", input("taskB.levelLoss", res({}, {}, Number.NaN))).direction).toBe("none-clear");
    const r = res({}, {}, 2);
    const illustrative: CalibrationHintResult = {
      ...r,
      tuningOffsetDialKhz: { ...r.tuningOffsetDialKhz, tag: "illustrative" },
    };
    expect(calibrationHint("B", input("taskB.levelLoss", illustrative)).direction).toBe("none-clear");
  });
});

describe("calibrationHint: Task C", () => {
  it("interference -> narrower from WIDE; none at NARROW or when fidelity also fails", () => {
    expect(calibrationHint("C", input("taskC.interference", res({ dirDb: 10 }), { rfBandwidthSetting: "wide" })))
      .toMatchObject({ parameter: "rfBandwidthSetting", direction: "decrease", basis: "reasonKey" });
    expect(calibrationHint("C", input("taskC.interference", res({ dirDb: 10 }), { rfBandwidthSetting: "narrow" })).direction)
      .toBe("none-clear");
    expect(calibrationHint("C", input("taskC.interference", res({ dirDb: 10, fidelity1700Db: -6 }), { rfBandwidthSetting: "wide" })).direction)
      .toBe("none-clear");
  });
  it("fidelityLoss -> wider from NARROW; none at WIDE", () => {
    expect(calibrationHint("C", input("taskC.fidelityLoss", res({ fidelity1700Db: -6 }), { rfBandwidthSetting: "narrow" })))
      .toMatchObject({ direction: "increase", basis: "reasonKey" });
    expect(calibrationHint("C", input("taskC.fidelityLoss", res({ fidelity1700Db: -6 }), { rfBandwidthSetting: "wide" })).direction)
      .toBe("none-clear");
  });
  it("at MEDIUM both C keys give none-clear with the neutral message; WIDE and NARROW keep their directions", () => {
    const medium = { rfBandwidthSetting: "medium" } as const;
    for (const [key, rm] of [
      ["taskC.interference", res({ dirDb: 10 })],
      ["taskC.fidelityLoss", res({ fidelity1700Db: -6 })],
    ] as const) {
      expect(calibrationHint("C", input(key, rm, medium)))
        .toMatchObject({ direction: "none-clear", basis: null, messageKey: "calibrationHint.C.adjust" });
    }
    expect(calibrationHint("C", input("taskC.interference", res({ dirDb: 10 }), { rfBandwidthSetting: "wide" })).direction)
      .toBe("decrease");
    expect(calibrationHint("C", input("taskC.fidelityLoss", res({ fidelity1700Db: -6 }), { rfBandwidthSetting: "narrow" })).direction)
      .toBe("increase");
  });
});

describe("calibrationHint: Task D", () => {
  it("tooSmallWeak -> increase tau; none if tracking error also fails or tau is at its maximum", () => {
    expect(calibrationHint("D", input("taskD.tooSmallWeak", res({}, { efficiency: 0.5 }))))
      .toMatchObject({ parameter: "detectorTauUs", direction: "increase", basis: "reasonKey" });
    expect(calibrationHint("D", input("taskD.tooSmallWeak", res({}, { efficiency: 0.5, trackingErrorPost: 0.2 }))).direction)
      .toBe("none-clear");
    expect(calibrationHint("D", input("taskD.tooSmallWeak", res({}, { efficiency: 0.5 }), { detectorTauUs: 2000 })).direction)
      .toBe("none-clear");
  });
  it("tooLargeClipping -> decrease tau; none if efficiency also fails or tau is at its minimum", () => {
    expect(calibrationHint("D", input("taskD.tooLargeClipping", res({}, { trackingErrorPost: 0.2 }))))
      .toMatchObject({ direction: "decrease", basis: "reasonKey" });
    expect(calibrationHint("D", input("taskD.tooLargeClipping", res({}, { trackingErrorPost: 0.2, efficiency: 0.5 }))).direction)
      .toBe("none-clear");
    expect(calibrationHint("D", input("taskD.tooLargeClipping", res({}, { trackingErrorPost: 0.2 }), { detectorTauUs: 20 })).direction)
      .toBe("none-clear");
  });
  it("broadcastDistorted gives no direction", () => {
    expect(calibrationHint("D", input("taskD.broadcastDistorted", res({}, { broadcastEfficiency: 0.4 }))).direction)
      .toBe("none-clear");
  });
  it("ripple never gives a direction and never changes a hint", () => {
    const quiet = calibrationHint("D", input("taskD.tooSmallWeak", res({}, { efficiency: 0.5, rippleRaw: 0 })));
    const rippling = calibrationHint("D", input("taskD.tooSmallWeak", res({}, { efficiency: 0.5, rippleRaw: 9 })));
    expect(rippling).toEqual(quiet);
    // With every judged metric passing there is nothing to hint, however large the ripple.
    const pass: CalibrationHintInput = { ...input("", res({}, { rippleRaw: 9 })), status: "PASS" };
    expect(calibrationHint("D", pass).direction).toBe("none-clear");
  });
});

describe("calibrationHint: Task E", () => {
  it("tooMuchHiss -> lower cutoff; none if the voice is also too dull or the cutoff is at its minimum", () => {
    expect(calibrationHint("E", input("taskE.tooMuchHiss", res({ hissReductionDb: 10 }))))
      .toMatchObject({ parameter: "audioLpfCutoffHz", direction: "decrease", basis: "reasonKey" });
    expect(calibrationHint("E", input("taskE.tooMuchHiss", res({ hissReductionDb: 10, voiceLossDb1700: 5 }))).direction)
      .toBe("none-clear");
    expect(calibrationHint("E", input("taskE.tooMuchHiss", res({ hissReductionDb: 10 }), { audioLpfCutoffHz: 1200 })).direction)
      .toBe("none-clear");
  });
  it("tooDull -> raise cutoff; none at the maximum", () => {
    expect(calibrationHint("E", input("taskE.tooDull", res({ voiceLossDb1700: 5 }))))
      .toMatchObject({ direction: "increase", basis: "reasonKey" });
    expect(calibrationHint("E", input("taskE.tooDull", res({ voiceLossDb1700: 5 }), { audioLpfCutoffHz: 6000 })).direction)
      .toBe("none-clear");
  });
  it("broadcastDistorted gives no direction", () => {
    expect(calibrationHint("E", input("taskE.broadcastDistorted", res())).direction).toBe("none-clear");
  });
});

describe("calibrationHint: general", () => {
  it("PASS gives no direction and the hold message", () => {
    const h = calibrationHint("C", { ...input("", res()), status: "PASS" });
    expect(h).toMatchObject({ direction: "none-clear", basis: null, parameter: null, messageKey: "calibrationHint.hold" });
  });
  it("a confirming key gives the confirming message", () => {
    expect(calibrationHint("B", input("taskB.confirming", res({}, {}, 3))))
      .toMatchObject({ direction: "none-clear", messageKey: "calibrationHint.confirming" });
  });
  it("missing or stale result gives none-clear for a direction-bearing key", () => {
    expect(calibrationHint("D", input("taskD.tooSmallWeak", null)).direction).toBe("none-clear");
    expect(calibrationHint("D", input("taskD.tooSmallWeak", res({}, { efficiency: 0.5 }, 0, true))).direction)
      .toBe("none-clear");
  });
  it("unknown keys and keys of another task give none-clear", () => {
    expect(calibrationHint("B", input("taskB.somethingNew", res({}, {}, 3))).direction).toBe("none-clear");
    expect(calibrationHint("B", input("taskD.tooSmallWeak", res({}, { efficiency: 0.5 }))).direction).toBe("none-clear");
  });
});

describe("calibrationHint: reason-key coverage", () => {
  const confirming = (id: MvpTaskId): string => `task${id}.confirming`;
  const emitted = new Set<string>([
    // Evaluator-emitted keys, produced by the real evaluators.
    evaluateTaskB(null, null).reasonKey,
    evaluateTaskB(5, 0).reasonKey,
    evaluateTaskB(0, -5).reasonKey,
    evaluateTaskC(null, null).reasonKey,
    evaluateTaskC(10, 0).reasonKey,
    evaluateTaskC(40, -5).reasonKey,
    evaluateTaskD(null).reasonKey,
    evaluateTaskD({ ...goodDetector, efficiency: 0.5 }).reasonKey,
    evaluateTaskD({ ...goodDetector, trackingErrorPost: 0.2 }).reasonKey,
    evaluateTaskD({ ...goodDetector, broadcastEfficiency: 0.5 }).reasonKey,
    evaluateTaskE(null, null, null, null).reasonKey,
    evaluateTaskE(10, 0, 0, goodDetector).reasonKey,
    evaluateTaskE(25, 5, 0, goodDetector).reasonKey,
    evaluateTaskE(25, 0, 0, { ...goodDetector, broadcastEfficiency: 0.5 }).reasonKey,
    // Pending key of each task, from the real wrapper with the taskMonitor naming.
    ...(["B", "C", "D", "E"] as const).map((id) => withConsecutivePass(() => evaluateTaskB(0, 0), confirming(id))([]).reasonKey),
    // Context keys of `evaluateMvpTask` (taskMonitor.ts) and the broadcast-unavailable reason (serviceSignal.ts).
    "taskB.offStation",
    "taskC.offStation",
    "taskD.notServiceMode",
    "taskE.notRcMode",
    "taskE.offStation",
    "taskB.powerOff",
    "taskC.powerOff",
    "taskD.powerOff",
    "taskE.powerOff",
    BROADCAST_UNAVAILABLE_REASON,
  ]);

  it("the table covers exactly the emittable reason keys", () => {
    expect([...CALIBRATION_HINT_RULES.keys()].sort()).toEqual([...emitted].sort());
  });

  it("every key maps to a defined hint; only documented direction-bearing keys give a direction", () => {
    // A state and result generous enough that every direction-bearing guard can pass.
    const result = res({ dirDb: 10, fidelity1700Db: -0.5, hissReductionDb: 10, voiceLossDb1700: 1 }, {}, 2);
    for (const [key, rule] of CALIBRATION_HINT_RULES) {
      const h = calibrationHint(rule.task, input(key, result));
      expect(h.reasonKey).toBe(key);
      expect(h.messageKey).toMatch(/^calibrationHint\.[A-Za-z.]+$/);
      if (rule.nominal === "none-clear") {
        expect(h.direction, key).toBe("none-clear");
      } else if (rule.nominal !== "by-offset") {
        expect(["none-clear", rule.nominal], key).toContain(h.direction);
      }
      expect(h.basis === null, key).toBe(h.direction === "none-clear");
    }
  });
});

// Regression for the Task B direction sign: the offset is NOT hand-written. It comes from a real
// `assembleRenderResult` on the pure-TS chain (same construction as carrierLoss.test.ts).
describe("calibrationHint: Task B direction from a real render result", () => {
  type State = ReturnType<ReturnType<typeof createReceiverState>["get"]>;

  function compositeRf(state: State): Float32Array {
    const plan = planRender(state);
    if (plan.kind !== "stations") throw new Error("on-band expected");
    const x = new Float32Array(RENDER_LENGTH_SAMPLES);
    for (const st of defaultStations()) {
      if (st.modulator.kind !== "tone") throw new Error("tone expected");
      for (let n = 0; n < x.length; n++) {
        const t = n / FS;
        x[n] +=
          st.carrierAmplitude *
          plan.antennaGains[st.id] *
          (1 + st.modIndex * Math.sin(2 * Math.PI * st.modulator.hz * t)) *
          Math.sin(2 * Math.PI * st.carrierHz * t);
      }
    }
    const noise = generateNoise(RENDER_LENGTH_SAMPLES, plan.noise.seed, plan.noise.sigma);
    for (let i = 0; i < x.length; i++) x[i] += noise[i]!;
    return x;
  }

  function realResult(dial: number): RenderResult {
    const s = createReceiverState({ power: true, tuningKhz: dial, rfBandwidthSetting: "medium" } as never).get();
    const plan = planRender(s);
    if (plan.kind === "silent") throw new Error("power on expected");
    const rf = compositeRf(s);
    const bpf = applySosFloat64(bpfSosFor(s), rf);
    const rectifier = bpf.map(Math.abs);
    const taps = { bpf, rectifier, lpf: rectifier, hpf: rectifier, sampleRate: 48000 } as unknown as ReceiverTaps;
    const out: RenderChainOutput = { plan, rf, taps, normalized: rectifier };
    const audio = { length: RENDER_LENGTH_SAMPLES } as unknown as AudioBuffer;
    return assembleRenderResult(s, 1, out, audio);
  }

  function hintAt(dial: number): ReturnType<typeof calibrationHint> {
    const result = realResult(dial);
    const rm = result.receptionMetrics.data;
    const evaluated = evaluateTaskB(rm.levelLossDb1000, rm.fidelityDeltaDb);
    // Use the evaluator's own direction-bearing key; when it emits another key here (for example
    // `taskB.unavailable` because the pure-TS chain lacks a metric), use the documented key.
    const reasonKey = evaluated.reasonKey === "taskB.fidelityLoss" ? "taskB.fidelityLoss" : "taskB.levelLoss";
    return calibrationHint("B", input(reasonKey, result, { tuningKhz: dial }));
  }

  it("dial 1082 (above Station A at 1080) -> decrease", () => {
    expect(hintAt(1082)).toMatchObject({ parameter: "tuningKhz", direction: "decrease", basis: "measured" });
  });
  it("dial 1078 (below Station A at 1080) -> increase", () => {
    expect(hintAt(1078)).toMatchObject({ parameter: "tuningKhz", direction: "increase", basis: "measured" });
  });
});
