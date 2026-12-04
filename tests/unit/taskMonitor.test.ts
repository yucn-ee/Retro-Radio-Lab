import { describe, expect, it } from "vitest";
import {
  disposeRenderScheduler,
  getTaskResults,
  notifyPowerChanged,
  onTaskResults,
  requestRender,
  type DetectorMetrics,
  type ReceptionMetrics,
  type RenderResult,
} from "../../src/receiver/dataInterface";
import { createReceiverState, type ControlPatch } from "../../src/receiver/state";
import {
  BEAT_TASK_GATES,
  MVP_TASK_IDS,
  createTaskMonitor,
  evaluateMvpTask,
  type RenderRequestContext,
} from "../../src/receiver/taskMonitor";

// Task 15: MVP task results (B to E), context checks and the two-consecutive-pass protection.
// The RenderResults are minimal hand-built objects holding only the fields the evaluators read; the
// numbers are chosen on either side of the thresholds (no DSP claim is made by these fixtures).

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

function result(
  generation: number,
  rm: Partial<ReceptionMetrics> = {},
  det: Partial<DetectorMetrics> | null = {},
  stale = false,
): RenderResult {
  return {
    renderGeneration: generation,
    stale,
    receptionMetrics: { data: { ...goodReception, ...rm }, tag: "measured", unit: "dB", axis: null },
    detectorMetrics: det === null ? null : { data: { ...goodDetector, ...det }, tag: "measured", unit: "ratio", axis: null },
  } as unknown as RenderResult;
}

function ctx(patch: ControlPatch, broadcastIncludesAudioLpf = false): RenderRequestContext {
  return { state: createReceiverState({ power: true, ...patch }).get(), broadcastIncludesAudioLpf };
}

const STATION_A = { tuningKhz: 1080, rfBandwidthSetting: "medium" } as const;
const SERVICE_RC = { serviceMode: true, detectorMode: "rc", detectorTauUs: 200, audioLpfCutoffHz: 2000 } as const;

describe("MVP task set", () => {
  it("is B, C, D, E; static waits for B only; farewell for B to E", () => {
    expect(MVP_TASK_IDS).toEqual(["B", "C", "D", "E"]);
    expect(BEAT_TASK_GATES.static).toEqual(["B"]);
    expect(BEAT_TASK_GATES.storm).toEqual(["C"]);
    expect(BEAT_TASK_GATES.wait).toEqual(["D", "E"]);
    expect(BEAT_TASK_GATES.farewell).toEqual(["B", "C", "D", "E"]);
    expect(JSON.stringify(BEAT_TASK_GATES)).not.toContain('"A"');
  });
});

describe("evaluateMvpTask context checks", () => {
  it("Task B and C need Station A tuning outside Service_Mode", () => {
    expect(evaluateMvpTask("B", result(1), ctx(STATION_A)).status).toBe("PASS");
    expect(evaluateMvpTask("C", result(1), ctx(STATION_A)).status).toBe("PASS");
    for (const patch of [{ tuningKhz: 1090 }, { tuningKhz: 1085 }, { tuningKhz: 820 }, { ...STATION_A, serviceMode: true }]) {
      expect(evaluateMvpTask("B", result(1), ctx(patch)).reasonKey).toBe("taskB.offStation");
      expect(evaluateMvpTask("C", result(1), ctx(patch)).reasonKey).toBe("taskC.offStation");
    }
  });

  it("Task B and C use the measured numbers: failing values give the evaluator reason", () => {
    expect(evaluateMvpTask("B", result(1, { levelLossDb1000: 4 }), ctx(STATION_A)).reasonKey).toBe("taskB.levelLoss");
    expect(evaluateMvpTask("C", result(1, { dirDb: 20 }), ctx(STATION_A)).reasonKey).toBe("taskC.interference");
    expect(evaluateMvpTask("C", result(1, { fidelity1700Db: -6.6 }), ctx(STATION_A)).reasonKey).toBe("taskC.fidelityLoss");
    expect(evaluateMvpTask("B", result(1, { levelLossDb1000: null }), ctx(STATION_A)).reasonKey).toBe("taskB.unavailable");
  });

  it("Task D needs Service_Mode with the RC detector", () => {
    expect(evaluateMvpTask("D", result(1), ctx(SERVICE_RC)).status).toBe("PASS");
    expect(evaluateMvpTask("D", result(1), ctx({ serviceMode: true })).reasonKey).toBe("taskD.notServiceMode");
    expect(evaluateMvpTask("D", result(1), ctx({ ...STATION_A, detectorMode: "rc" })).reasonKey).toBe("taskD.notServiceMode");
    expect(evaluateMvpTask("D", result(1, {}, null), ctx(SERVICE_RC)).reasonKey).toBe("taskD.unavailable");
    expect(evaluateMvpTask("D", result(1, {}, { efficiency: 0.64 }), ctx(SERVICE_RC)).reasonKey).toBe("taskD.tooSmallWeak");
  });

  it("Task E needs the RC detector, the service signal or Station A, and the broadcast check with the Audio_LPF", () => {
    expect(evaluateMvpTask("E", result(1), ctx(SERVICE_RC, true)).status).toBe("PASS");
    expect(evaluateMvpTask("E", result(1), ctx({ ...STATION_A, detectorMode: "rc" }, true)).status).toBe("PASS");
    expect(evaluateMvpTask("E", result(1), ctx(STATION_A)).reasonKey).toBe("taskE.notRcMode");
    expect(evaluateMvpTask("E", result(1), ctx({ tuningKhz: 1090, detectorMode: "rc" })).reasonKey).toBe("taskE.offStation");
    expect(
      evaluateMvpTask("E", result(1, {}, { broadcastIncludesAudioLpf: false }), ctx(SERVICE_RC)).reasonKey,
    ).toBe("taskE.unavailable");
    expect(evaluateMvpTask("E", result(1, { voiceLossDb1700: 4 }), ctx(SERVICE_RC, true)).reasonKey).toBe("taskE.tooDull");
  });

  it("an illustrative receptionMetrics tag is never judged", () => {
    const r = result(1);
    const illustrative = {
      ...r,
      receptionMetrics: { ...r.receptionMetrics, tag: "illustrative" },
    } as unknown as RenderResult;
    expect(evaluateMvpTask("B", illustrative, ctx(STATION_A)).reasonKey).toBe("taskB.unavailable");
  });
});

describe("createTaskMonitor: two consecutive valid renders", () => {
  it("one pass is only `confirming`; the second consecutive pass confirms", () => {
    const m = createTaskMonitor();
    m.noteRequest(1, ctx(STATION_A));
    m.noteRequest(2, ctx(STATION_A));
    const u1 = m.ingest(result(1))!;
    expect(u1.single.B.status).toBe("PASS");
    expect(u1.confirmed.B).toMatchObject({ status: "NOT_YET", reasonKey: "taskB.confirming" });
    const u2 = m.ingest(result(2))!;
    expect(u2.confirmed.B.status).toBe("PASS");
    expect(u2.confirmed.C.status).toBe("PASS");
    expect(u2.confirmed.D.reasonKey).toBe("taskD.notServiceMode");
    expect(Object.keys(u2.confirmed)).toEqual(["B", "C", "D", "E"]);
  });

  it("a NOT_YET render in between breaks the streak", () => {
    const m = createTaskMonitor();
    for (const g of [1, 2, 3, 4]) m.noteRequest(g, ctx(STATION_A));
    m.ingest(result(1));
    expect(m.ingest(result(2, { dirDb: 10 }))!.confirmed.C.reasonKey).toBe("taskC.interference");
    expect(m.ingest(result(3))!.confirmed.C.reasonKey).toBe("taskC.confirming");
    expect(m.ingest(result(4))!.confirmed.C.status).toBe("PASS");
  });

  it("a duplicate or older generation is ignored and cannot confirm a pass", () => {
    const m = createTaskMonitor();
    m.noteRequest(5, ctx(STATION_A));
    m.noteRequest(4, ctx(STATION_A));
    expect(m.ingest(result(5))).not.toBeNull();
    expect(m.ingest(result(5))).toBeNull(); // duplicate event
    expect(m.ingest(result(4))).toBeNull(); // late older render
    expect(m.latest()!.confirmed.B.reasonKey).toBe("taskB.confirming");
  });

  it("a stale copy is never counted and clears the streak", () => {
    const m = createTaskMonitor();
    for (const g of [1, 2, 3]) m.noteRequest(g, ctx(STATION_A));
    m.ingest(result(1));
    expect(m.ingest(result(1, {}, {}, true))).toBeNull();
    expect(m.latest()).toBeNull();
    expect(m.ingest(result(2))!.confirmed.B.reasonKey).toBe("taskB.confirming");
    expect(m.ingest(result(3))!.confirmed.B.status).toBe("PASS");
  });

  it("a result without a recorded request context is ignored", () => {
    const m = createTaskMonitor();
    expect(m.ingest(result(1))).toBeNull();
    expect(m.latest()).toBeNull();
  });

  it("power off: reset clears the streak and ignores renders requested before it", () => {
    const m = createTaskMonitor();
    m.noteRequest(1, ctx(STATION_A));
    m.noteRequest(2, ctx(STATION_A));
    m.ingest(result(1));
    m.reset();
    expect(m.ingest(result(2))).toBeNull(); // finished after power off
    expect(m.latest()).toBeNull();
    m.noteRequest(3, ctx(STATION_A));
    m.noteRequest(4, ctx(STATION_A));
    expect(m.ingest(result(3))!.confirmed.B.reasonKey).toBe("taskB.confirming");
    expect(m.ingest(result(4))!.confirmed.B.status).toBe("PASS");
  });

  it("a render requested with power off never counts", () => {
    const m = createTaskMonitor();
    m.noteRequest(1, ctx(STATION_A));
    m.noteRequest(2, { state: createReceiverState({ ...STATION_A, power: false }).get(), broadcastIncludesAudioLpf: false });
    m.noteRequest(3, ctx(STATION_A));
    m.ingest(result(1));
    expect(m.ingest(result(2))).toBeNull();
    expect(m.ingest(result(3))!.confirmed.B.reasonKey).toBe("taskB.confirming");
  });

  it("Task D and E confirm on two service renders; Task A never appears", () => {
    const m = createTaskMonitor();
    m.noteRequest(1, ctx(SERVICE_RC, true));
    m.noteRequest(2, ctx(SERVICE_RC, true));
    m.ingest(result(1));
    const u = m.ingest(result(2))!;
    expect(u.confirmed.D.status).toBe("PASS");
    expect(u.confirmed.E.status).toBe("PASS");
    expect(u.confirmed.B.reasonKey).toBe("taskB.offStation");
    expect("A" in u.confirmed).toBe(false);
  });

  it("subscribers get every update; a throwing subscriber does not stop the others; unsubscribe works", () => {
    const m = createTaskMonitor();
    const seen: number[] = [];
    m.subscribe(() => {
      throw new Error("boom");
    });
    const off = m.subscribe((u) => seen.push(u.generation));
    for (const g of [1, 2, 3]) m.noteRequest(g, ctx(STATION_A));
    m.ingest(result(1));
    m.ingest(result(2));
    off();
    m.ingest(result(3));
    expect(seen).toEqual([1, 2]);
  });

  it("shared wiring: onTaskResults returns an unsubscribe; power off leaves no task result", () => {
    disposeRenderScheduler();
    const off = onTaskResults(() => undefined);
    expect(typeof off).toBe("function");
    expect(requestRender(createReceiverState().get())).toBe(0); // power off: nothing scheduled
    notifyPowerChanged(false);
    expect(getTaskResults()).toBeNull();
    off();
    disposeRenderScheduler();
  });

  it("noteRequest rejects an invalid generation", () => {
    const m = createTaskMonitor();
    expect(() => m.noteRequest(-1, ctx(STATION_A))).toThrow(RangeError);
    expect(() => m.noteRequest(1.5, ctx(STATION_A))).toThrow(RangeError);
  });
});

// story-progression-p0 task 6.1: task epochs (`beginEpoch`) and `TaskMonitorUpdate.state`.
describe("createTaskMonitor: beginEpoch", () => {
  it("clears the history, raises the floor and clears the contexts", () => {
    const m = createTaskMonitor();
    m.noteRequest(1, ctx(STATION_A));
    m.noteRequest(2, ctx(STATION_A));
    m.ingest(result(1));
    expect(m.latest()).not.toBeNull();
    expect(m.contextOf(2)).not.toBeNull();
    m.beginEpoch();
    expect(m.latest()).toBeNull(); // history cleared
    expect(m.contextOf(1)).toBeNull(); // contexts cleared
    expect(m.contextOf(2)).toBeNull();
    expect(m.ingest(result(2))).toBeNull(); // floor covers the newest requested generation
    m.noteRequest(3, ctx(STATION_A));
    expect(m.ingest(result(3))).not.toBeNull(); // a later generation is accepted
  });

  it("the floor also covers the last ingested generation", () => {
    const m = createTaskMonitor();
    m.noteRequest(7, ctx(STATION_A));
    m.ingest(result(7));
    m.beginEpoch();
    m.noteRequest(7, ctx(STATION_A)); // re-registered context cannot revive the old generation
    expect(m.ingest(result(7))).toBeNull();
  });

  it("results of earlier generations are ignored, even with a context noted afterwards", () => {
    const m = createTaskMonitor();
    for (const g of [1, 2, 3]) m.noteRequest(g, ctx(STATION_A));
    m.beginEpoch();
    for (const g of [1, 2, 3]) expect(m.ingest(result(g))).toBeNull();
    expect(m.latest()).toBeNull();
  });

  it("a confirmed PASS needs two renders requested after the epoch", () => {
    const m = createTaskMonitor();
    m.noteRequest(1, ctx(STATION_A));
    m.noteRequest(2, ctx(STATION_A));
    expect(m.ingest(result(1))!.confirmed.B.reasonKey).toBe("taskB.confirming");
    m.beginEpoch();
    m.noteRequest(3, ctx(STATION_A));
    // The pre-epoch pass does not count towards the pair.
    expect(m.ingest(result(2))).toBeNull();
    expect(m.ingest(result(3))!.confirmed.B).toMatchObject({ status: "NOT_YET", reasonKey: "taskB.confirming" });
    m.noteRequest(4, ctx(STATION_A));
    expect(m.ingest(result(4))!.confirmed.B.status).toBe("PASS");
  });

  it("is idempotent and keeps the two-consecutive-valid-render rule", () => {
    const m = createTaskMonitor();
    m.beginEpoch();
    m.beginEpoch();
    for (const g of [1, 2, 3, 4]) m.noteRequest(g, ctx(STATION_A));
    expect(m.ingest(result(1))!.confirmed.C.reasonKey).toBe("taskC.confirming");
    expect(m.ingest(result(2, { dirDb: 10 }))!.confirmed.C.reasonKey).toBe("taskC.interference");
    expect(m.ingest(result(3))!.confirmed.C.reasonKey).toBe("taskC.confirming");
    expect(m.ingest(result(4))!.confirmed.C.status).toBe("PASS");
  });

  it("does not touch receiver controls or the recorded request snapshots", () => {
    const m = createTaskMonitor();
    const receiver = createReceiverState({ power: true, ...STATION_A });
    const before = JSON.stringify(receiver.get());
    const requested = receiver.get();
    m.noteRequest(1, { state: requested, broadcastIncludesAudioLpf: false });
    m.beginEpoch();
    expect(JSON.stringify(receiver.get())).toBe(before);
    expect(JSON.stringify(requested)).toBe(before);
  });
});

describe("TaskMonitorUpdate.state", () => {
  it("is present on every update and equals the request snapshot", () => {
    const m = createTaskMonitor();
    const first = ctx(STATION_A);
    const second = ctx({ ...STATION_A, rfBandwidthSetting: "narrow" });
    m.noteRequest(1, first);
    m.noteRequest(2, second);
    const u1 = m.ingest(result(1))!;
    const u2 = m.ingest(result(2))!;
    expect(u1.state).toEqual(first.state);
    expect(u2.state).toEqual(second.state);
    expect(u1.state).not.toEqual(u2.state);
    expect(m.latest()!.state).toEqual(second.state);
  });

  it("stays present after an epoch", () => {
    const m = createTaskMonitor();
    m.beginEpoch();
    const c = ctx(SERVICE_RC, true);
    m.noteRequest(1, c);
    expect(m.ingest(result(1))!.state).toEqual(c.state);
  });
});
