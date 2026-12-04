/**
 * Public `beginTaskEpoch` of `src/receiver/dataInterface.ts` (Phase 1 stabilization, part C).
 *
 * The real path runs: `requestRender` -> render scheduler (150 ms debounce, fake timers) -> `publishRenderResult`
 * -> shared Task_Monitor -> `onTaskResults` / `getTaskResults`. Only the two steps that need Web Audio are
 * replaced: `runRenderChain` (the offline render, held open by the test so a render can be "in flight") and
 * `assembleRenderResult` (returns a hand-built result with measured-style numbers well inside the Task B
 * thresholds, same values as `GOOD_RECEPTION` in the integration harness). The test makes no DSP claim.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const control = vi.hoisted(() => {
  const pending: Array<() => void> = [];
  return { pending };
});

vi.mock("../../src/receiver/renderPipeline", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/receiver/renderPipeline")>();
  return {
    ...actual,
    runRenderChain: () =>
      new Promise((resolve) => {
        control.pending.push(() => resolve({ normalized: new Float32Array(0) }));
      }),
    toAudioBuffer: () => ({}),
  };
});

vi.mock("../../src/receiver/spectra", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/receiver/spectra")>();
  return {
    ...actual,
    assembleRenderResult: (_state: unknown, generation: number) => ({
      renderGeneration: generation,
      stale: false,
      receptionMetrics: {
        data: {
          levelLossDb1000: 0.2,
          fidelity1700Db: -0.5,
          fidelityDeltaDb: -0.1,
          dirDb: 45,
          qualityDb: 26,
          whistleLevelDb: -45,
          hissReductionDb: 25,
          voiceLossDb1000: 0.1,
          voiceLossDb1700: 1.5,
        },
        tag: "measured",
        unit: "dB",
        axis: null,
      },
      detectorMetrics: null,
    }),
  };
});

import {
  beginTaskEpoch,
  disposeRenderScheduler,
  getTaskResults,
  onTaskResults,
  requestRender,
} from "../../src/receiver/dataInterface";
import { createReceiverState, type ReceiverStateData } from "../../src/receiver/state";
import type { TaskMonitorUpdate } from "../../src/receiver/taskMonitor";

const DEBOUNCE_PLUS_MS = 200;

/** Snapshot of the receiver controls as a plain value. */
function snapshotOf(s: Readonly<ReceiverStateData>): ReceiverStateData {
  return { ...s };
}

/** Lets the render that the scheduler started finish (the test releases `runRenderChain`). */
async function finishNextRender(): Promise<void> {
  const release = control.pending.shift();
  if (release === undefined) throw new Error("no render is in flight");
  release();
  await vi.advanceTimersByTimeAsync(0);
}

/** One complete render for `state`: request, debounce, run, publish. Returns the generation requested. */
async function renderOnce(state: Readonly<ReceiverStateData>): Promise<number> {
  const generation = requestRender(state);
  await vi.advanceTimersByTimeAsync(DEBOUNCE_PLUS_MS);
  await finishNextRender();
  return generation;
}

/** Starts the render of a request (debounce elapsed) but leaves it in flight. */
async function startRender(state: Readonly<ReceiverStateData>): Promise<number> {
  const generation = requestRender(state);
  await vi.advanceTimersByTimeAsync(DEBOUNCE_PLUS_MS);
  return generation;
}

describe("beginTaskEpoch (public data interface, shared Task_Monitor)", () => {
  const receiver = createReceiverState({ power: true, tuningKhz: 1080, rfBandwidthSetting: "wide" });
  let seen: TaskMonitorUpdate[] = [];
  let off: () => void = () => undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    control.pending.length = 0;
    disposeRenderScheduler(); // fresh shared scheduler and monitor per test
    seen = [];
    off = onTaskResults((u) => seen.push(u));
  });

  afterEach(() => {
    off();
    disposeRenderScheduler();
    vi.useRealTimers();
  });

  it("is a precondition: two consecutive passing renders confirm Task B through the real path", async () => {
    const state = snapshotOf(receiver.get());
    await renderOnce(state);
    expect(getTaskResults()?.confirmed.B.status).toBe("NOT_YET");
    await renderOnce(state);
    expect(getTaskResults()?.confirmed.B.status).toBe("PASS");
    expect(seen.length).toBe(2);
  });

  it("clears the history: no latest update after the call", async () => {
    const state = snapshotOf(receiver.get());
    await renderOnce(state);
    await renderOnce(state);
    expect(getTaskResults()).not.toBeNull();

    beginTaskEpoch();
    expect(getTaskResults()).toBeNull();
  });

  it("does not report a result of a generation requested before the call (in flight or still debouncing)", async () => {
    const state = snapshotOf(receiver.get());
    const inFlight = await startRender(state); // render running
    const debouncing = requestRender(state); // newer request waiting behind it
    expect(debouncing).toBeGreaterThan(inFlight);

    beginTaskEpoch();
    const reportedBefore = seen.length;

    await finishNextRender(); // the in-flight render of `inFlight` finishes after the epoch began
    await vi.advanceTimersByTimeAsync(DEBOUNCE_PLUS_MS); // the pending request starts
    while (control.pending.length > 0) await finishNextRender();

    expect(seen.length).toBe(reportedBefore);
    expect(seen.some((u) => u.generation <= debouncing)).toBe(false);
    expect(getTaskResults()).toBeNull();
  });

  it("a confirmed PASS needs two renders requested after the call; earlier passing renders do not count", async () => {
    const state = snapshotOf(receiver.get());
    await renderOnce(state);
    await renderOnce(state);
    expect(getTaskResults()?.confirmed.B.status).toBe("PASS");

    beginTaskEpoch();
    const first = await renderOnce(state);
    const afterOne = getTaskResults();
    expect(afterOne?.generation).toBe(first);
    expect(afterOne?.confirmed.B.status).toBe("NOT_YET");
    expect(afterOne?.confirmed.B.reasonKey).toBe("taskB.confirming");

    const second = await renderOnce(state);
    expect(second).toBeGreaterThan(first);
    expect(getTaskResults()?.confirmed.B.status).toBe("PASS");
  });

  it("leaves the receiver controls and the request snapshot untouched", async () => {
    const before = snapshotOf(receiver.get());
    const state = Object.freeze(snapshotOf(receiver.get()));
    await renderOnce(state);
    beginTaskEpoch();
    await renderOnce(state);
    expect(snapshotOf(receiver.get())).toEqual(before);
    expect(state).toEqual(before);
    expect(getTaskResults()?.state).toEqual(before);
  });

  it("is idempotent: repeated calls change nothing and the pair rule still starts after the last call", async () => {
    const state = snapshotOf(receiver.get());
    await renderOnce(state);
    await renderOnce(state);
    const reportedBefore = seen.length;

    beginTaskEpoch();
    beginTaskEpoch();
    beginTaskEpoch();
    expect(getTaskResults()).toBeNull();
    expect(seen.length).toBe(reportedBefore); // the call itself publishes nothing

    await renderOnce(state);
    expect(getTaskResults()?.confirmed.B.status).toBe("NOT_YET");
    await renderOnce(state);
    expect(getTaskResults()?.confirmed.B.status).toBe("PASS");
  });
});
