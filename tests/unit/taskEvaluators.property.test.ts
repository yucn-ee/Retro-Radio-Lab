import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { DetectorMetrics, TaskResult } from "../../src/receiver/dataInterface";
import {
  TASK_A,
  TASK_B,
  TASK_C,
  TASK_D,
  TASK_E,
  evaluateTaskA,
  evaluateTaskB,
  evaluateTaskC,
  evaluateTaskD,
  evaluateTaskE,
  withConsecutivePass,
} from "../../src/receiver/taskEvaluators";

// Feature: receiver-mvp-dsp, Property 13: Task_Evaluator threshold boundaries
// **Validates: Requirements 10.8, 10.12, 11.13, 12.2, 12.3, 12.4, 12.5, 12.6, 12.10**
// Feature: receiver-mvp-dsp, Property 14: Two consecutive passes required
// **Validates: Requirements 12.11**
//
// Task A is not part of the competition MVP but its evaluator is kept, so its boundary is still checked.

const NUM_RUNS = 200;
const SEED_13 = 20260413;
const SEED_14 = 20260414;

/** A value near a threshold: exactly on it, just either side, or anywhere in [lo, hi]. */
const around = (t: number, lo: number, hi: number): fc.Arbitrary<number> =>
  fc.oneof(
    fc.constant(t),
    fc.constant(t + 1e-9),
    fc.constant(t - 1e-9),
    fc.double({ min: lo, max: hi, noNaN: true, noDefaultInfinity: true }),
  );

const detectorArb = (includesLpf: fc.Arbitrary<boolean>): fc.Arbitrary<DetectorMetrics> =>
  fc.record({
    rippleRaw: fc.double({ min: 0, max: 5, noNaN: true }),
    trackingErrorRaw: fc.double({ min: 0, max: 5, noNaN: true }),
    efficiency: around(TASK_D.etaMin, 0.3, 1.2),
    trackingErrorPost: around(TASK_D.serviceTeMax, 0, 0.3),
    broadcastTrackingErrorPost: around(TASK_D.broadcastTeMax, 0, 0.3),
    broadcastEfficiency: around(TASK_D.etaMin, 0.3, 1.2),
    broadcastIncludesAudioLpf: includesLpf,
  });

function checkResult(r: TaskResult, expectPass: boolean, prefix: string): void {
  expect(r.status).toBe(expectPass ? "PASS" : "NOT_YET");
  if (expectPass) {
    expect(r.reasonKey).toBe("");
  } else {
    expect(r.reasonKey.startsWith(`${prefix}.`), r.reasonKey).toBe(true);
    expect(r.reasonKey.length).toBeGreaterThan(prefix.length + 1);
    if (!r.reasonKey.endsWith(".unavailable")) {
      expect(Number.isFinite(r.metrics.shortfall), "shortfall").toBe(true);
      expect(r.metrics.shortfall).toBeGreaterThan(0);
    }
  }
}

type Evaluators = {
  a: typeof evaluateTaskA;
  b: typeof evaluateTaskB;
  c: typeof evaluateTaskC;
  d: typeof evaluateTaskD;
  e: typeof evaluateTaskE;
};

const REAL: Evaluators = { a: evaluateTaskA, b: evaluateTaskB, c: evaluateTaskC, d: evaluateTaskD, e: evaluateTaskE };

function property13(ev: Evaluators) {
  return fc.property(
    around(TASK_A.snrMinDb, -10, 60),
    around(TASK_B.levelLossMaxDb, 0, 20),
    around(TASK_B.fidelityDeltaMinDb, -20, 5),
    around(TASK_C.dirMinDb, -10, 120),
    around(TASK_C.fidelity1700MinDb, -20, 2),
    detectorArb(fc.boolean()),
    around(TASK_E.hissReductionMinDb, 0, 60),
    around(TASK_E.voiceLossMaxDb, 0, 20),
    around(TASK_E.voiceLossMaxDb, 0, 20),
    fc.double({ min: 0, max: 5, noNaN: true }),
    (snr, loss, fidDelta, dir, fid1700, det, hiss, vl1000, vl1700, rawOther) => {
      checkResult(ev.a(snr), snr >= TASK_A.snrMinDb, "taskA");
      checkResult(
        ev.b(loss, fidDelta),
        loss <= TASK_B.levelLossMaxDb && fidDelta >= TASK_B.fidelityDeltaMinDb,
        "taskB",
      );
      checkResult(ev.c(dir, fid1700), dir >= TASK_C.dirMinDb && fid1700 >= TASK_C.fidelity1700MinDb, "taskC");

      const dPass =
        det.trackingErrorPost <= TASK_D.serviceTeMax &&
        det.efficiency >= TASK_D.etaMin &&
        det.broadcastTrackingErrorPost <= TASK_D.broadcastTeMax &&
        det.broadcastEfficiency >= TASK_D.etaMin;
      const d = ev.d(det);
      checkResult(d, dPass, "taskD");
      // Raw metrics never change the Task D judgement.
      expect(ev.d({ ...det, rippleRaw: rawOther, trackingErrorRaw: rawOther + 1 })).toEqual(d);

      const ePass =
        det.broadcastIncludesAudioLpf &&
        hiss >= TASK_E.hissReductionMinDb &&
        vl1000 <= TASK_E.voiceLossMaxDb &&
        vl1700 <= TASK_E.voiceLossMaxDb &&
        det.broadcastTrackingErrorPost <= TASK_E.broadcastTeMax &&
        det.broadcastEfficiency >= TASK_E.etaMin;
      const e = ev.e(hiss, vl1000, vl1700, det);
      checkResult(e, ePass, "taskE");
      if (!det.broadcastIncludesAudioLpf) expect(e.reasonKey).toBe("taskE.unavailable");
    },
  );
}

/** Test-local broken variants (not shipped code). */
const strictDir: Evaluators = { ...REAL, c: (dir, f) => (dir === 30 ? evaluateTaskC(29.9, f) : evaluateTaskC(dir, f)) };
const ignoresBroadcast: Evaluators = {
  ...REAL,
  d: (m) => (m === null ? evaluateTaskD(m) : evaluateTaskD({ ...m, broadcastTrackingErrorPost: 0, broadcastEfficiency: 1 })),
};
const ignores1700: Evaluators = { ...REAL, e: (h, l1, _l2, b) => evaluateTaskE(h, l1, 0, b) };

function run13(label: string, ev: Evaluators) {
  const details = fc.check(property13(ev), { numRuns: NUM_RUNS, seed: SEED_13 });
  // eslint-disable-next-line no-console
  console.log(
    `P13 ${label}: failed=${details.failed} seed=${details.seed} runs=${details.numRuns} counterexample=${JSON.stringify(details.counterexample)} error=${String(details.errorInstance)}`,
  );
  return details;
}

describe("Feature: receiver-mvp-dsp, Property 13: Task_Evaluator threshold boundaries", () => {
  it("holds for the shipped evaluators", () => {
    const details = run13("real", REAL);
    if (details.failed) throw new Error(fc.defaultReportMessage(details) ?? "property failed");
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  });
  it("detects a Task C evaluator that excludes the 30 dB boundary (mutant check)", () => {
    expect(run13("mutant strictDir", strictDir).failed).toBe(true);
  });
  it("detects a Task D evaluator that ignores the Broadcast_Safety_Check (mutant check)", () => {
    expect(run13("mutant ignoresBroadcast", ignoresBroadcast).failed).toBe(true);
  });
  it("detects a Task E evaluator that ignores the 1700 Hz voice loss (mutant check)", () => {
    expect(run13("mutant ignores1700", ignores1700).failed).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// Property 14
// ---------------------------------------------------------------------------------------------

type Pair = readonly [number, number];
const single = (p: Pair): TaskResult => evaluateTaskC(p[0], p[1]);
const pairArb: fc.Arbitrary<Pair> = fc.tuple(around(TASK_C.dirMinDb, 0, 80), around(TASK_C.fidelity1700MinDb, -10, 1));

type Wrapper = (evaluate: (p: Pair) => TaskResult, key: string) => (h: readonly Pair[]) => TaskResult;

function property14(wrap: Wrapper) {
  return fc.property(fc.array(pairArb, { maxLength: 8 }), (history) => {
    const r = wrap(single, "taskC.confirming")(history);
    const n = history.length;
    const expected = n >= 2 && single(history[n - 1]).status === "PASS" && single(history[n - 2]).status === "PASS";
    expect(r.status).toBe(expected ? "PASS" : "NOT_YET");
    if (expected) expect(r).toEqual(single(history[n - 1]));
    if (!expected && n > 0 && single(history[n - 1]).status === "NOT_YET") {
      expect(r).toEqual(single(history[n - 1])); // the latest failing metric is reported unchanged
    }
    if (!expected && (n === 0 || single(history[n - 1]).status === "PASS")) expect(r.reasonKey).toBe("taskC.confirming");
  });
}

const latestOnly: Wrapper = (evaluate) => (h) =>
  h.length === 0 ? { status: "NOT_YET", reasonKey: "x.confirming", metrics: {} } : evaluate(h[h.length - 1]);
const anyTwo: Wrapper = (evaluate, key) => (h) => {
  const passes = h.filter((p) => evaluate(p).status === "PASS");
  return passes.length >= 2 ? evaluate(passes[passes.length - 1]) : { status: "NOT_YET", reasonKey: key, metrics: {} };
};

function run14(label: string, wrap: Wrapper) {
  const details = fc.check(property14(wrap), { numRuns: NUM_RUNS, seed: SEED_14 });
  // eslint-disable-next-line no-console
  console.log(
    `P14 ${label}: failed=${details.failed} seed=${details.seed} runs=${details.numRuns} counterexample=${JSON.stringify(details.counterexample)} error=${String(details.errorInstance)}`,
  );
  return details;
}

describe("Feature: receiver-mvp-dsp, Property 14: Two consecutive passes required", () => {
  it("holds for withConsecutivePass", () => {
    const details = run14("real", withConsecutivePass);
    if (details.failed) throw new Error(fc.defaultReportMessage(details) ?? "property failed");
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  });
  it("detects a wrapper that reports the latest single result (mutant check)", () => {
    expect(run14("mutant latestOnly", latestOnly).failed).toBe(true);
  });
  it("detects a wrapper that counts non-consecutive passes (mutant check)", () => {
    expect(run14("mutant anyTwo", anyTwo).failed).toBe(true);
  });
  it("examples: empty, one pass, pass-fail-pass, two passes", () => {
    const ok: Pair = [40, -0.5];
    const bad: Pair = [10, -0.5];
    const w = withConsecutivePass(single, "taskC.confirming");
    expect(w([])).toMatchObject({ status: "NOT_YET", reasonKey: "taskC.confirming" });
    expect(w([ok])).toMatchObject({ status: "NOT_YET", reasonKey: "taskC.confirming" });
    expect(w([ok, bad])).toMatchObject({ status: "NOT_YET", reasonKey: "taskC.interference" });
    expect(w([ok, bad, ok])).toMatchObject({ status: "NOT_YET", reasonKey: "taskC.confirming" });
    expect(w([bad, ok, ok]).status).toBe("PASS");
  });
});
