/**
 * Task results for the competition MVP (task 15; Req 12.9-12.11, 21.5). Tasks B, C, D and E only;
 * Task A was removed with the loop antenna (developer decision 2026-11-30) and is never reported here.
 *
 * Two layers:
 * - `evaluateMvpTask(id, result, context)`: pure single-render evaluation. It checks that the render
 *   was made in the context the task needs (for example Task B and C tuned inside the Station A
 *   window, Task D in Service_Mode with the RC detector), then calls the pure evaluator of
 *   `taskEvaluators.ts` with measured values from the `RenderResult` only.
 * - `createTaskMonitor()`: stateful. It pairs each published result with the context recorded when
 *   that generation was requested, keeps the history of valid renders and reports a task `PASS` only
 *   after two consecutive valid renders both pass (`withConsecutivePass`).
 *
 * Protection against a false pass:
 * - A stale copy (`stale: true`, the previous result kept after a failed render) is never counted and
 *   clears every history: a failed render breaks the streak.
 * - A result whose generation is not newer than the last one ingested (duplicate event, late older
 *   render) is ignored.
 * - A result with no recorded request context is ignored (nothing honest to judge it against).
 * - `reset()` (power off) clears the histories and ignores every result of a generation requested
 *   before the reset, so a render that finishes after the radio was switched off cannot pass a task.
 *
 * The monitor reports status; it does not latch. Latching a PASS and advancing beats is the
 * Story_Director's job (task 19). Pure TypeScript: no DOM, no Web Audio, no import from
 * `src/game-preview/*`.
 */
import type { RenderResult, TaskResult } from "./dataInterface";
import type { ReceiverStateData } from "./state";
import {
  evaluateTaskB,
  evaluateTaskC,
  evaluateTaskD,
  evaluateTaskE,
  withConsecutivePass,
} from "./taskEvaluators";
import { mapDialToScaled } from "./tuningMapper";

/** Engineering tasks of the competition MVP. Task A is not part of it. */
export type MvpTaskId = "B" | "C" | "D" | "E";
export const MVP_TASK_IDS: ReadonlyArray<MvpTaskId> = Object.freeze(["B", "C", "D", "E"] as const);

/**
 * Engineering tasks each beat waits for (Story_Director input, task 19). `static` waits for Task B
 * only; `farewell` needs B to E plus the story conditions the Story_Director owns (the hidden
 * companionship wait). Beats not listed wait for no engineering task.
 */
export const BEAT_TASK_GATES: Readonly<Record<"static" | "storm" | "wait" | "farewell", ReadonlyArray<MvpTaskId>>> =
  Object.freeze({
    static: Object.freeze(["B"] as const),
    storm: Object.freeze(["C"] as const),
    wait: Object.freeze(["D", "E"] as const),
    farewell: Object.freeze(["B", "C", "D", "E"] as const),
  });

/** What was requested for one render generation. */
export interface RenderRequestContext {
  /** The snapshot handed to `requestRender`. */
  readonly state: Readonly<ReceiverStateData>;
  /** True when the render re-ran the Broadcast_Safety_Check with the Audio_LPF (Task E). */
  readonly broadcastIncludesAudioLpf: boolean;
}

export type MvpTaskResults = Readonly<Record<MvpTaskId, TaskResult>>;

export interface TaskMonitorUpdate {
  /** Generation of the render that produced this update. */
  readonly generation: number;
  /** Single-render result of each task for this render. */
  readonly single: MvpTaskResults;
  /** Result after the two-consecutive-pass rule: the one the Story_Director acts on. */
  readonly confirmed: MvpTaskResults;
  /**
   * The receiver snapshot this generation was requested with (story-progression-p0). The
   * Story_Director accepts a PASS only when it equals the current settings. Optional so existing
   * fakes keep compiling; an update without it never counts as a valid PASS.
   */
  readonly state?: Readonly<ReceiverStateData>;
}

function wrongContext(reasonKey: string): TaskResult {
  return { status: "NOT_YET", reasonKey, metrics: {} };
}

function tunedToStationA(state: Readonly<ReceiverStateData>): boolean {
  return mapDialToScaled(state.tuningKhz).stationId === "A";
}

/**
 * Pure single-render evaluation of one MVP task. Context reason keys (in addition to the evaluator's
 * own keys): `taskB.offStation`, `taskC.offStation` (not tuned inside the Station A window, or in
 * Service_Mode), `taskD.notServiceMode` (Task D needs Service_Mode with `detectorMode = "rc"`),
 * `taskE.notRcMode` (Task E needs `detectorMode = "rc"`), `taskE.offStation` (Task E needs the service
 * signal or Station A), and `task<X>.powerOff`. Reads measured values only; never a knob value as a
 * metric (the context check only decides whether the render is the one the task is about).
 */
export function evaluateMvpTask(
  id: MvpTaskId,
  result: Readonly<RenderResult>,
  context: Readonly<RenderRequestContext>,
): TaskResult {
  const s = context.state;
  if (!s.power) return wrongContext(`task${id}.powerOff`);
  const rm = result.receptionMetrics.tag === "measured" ? result.receptionMetrics.data : null;
  const detector = result.detectorMetrics !== null && result.detectorMetrics.tag === "measured"
    ? result.detectorMetrics.data
    : null;
  switch (id) {
    case "B":
      if (s.serviceMode || !tunedToStationA(s)) return wrongContext("taskB.offStation");
      return evaluateTaskB(rm?.levelLossDb1000 ?? null, rm?.fidelityDeltaDb ?? null);
    case "C":
      if (s.serviceMode || !tunedToStationA(s)) return wrongContext("taskC.offStation");
      return evaluateTaskC(rm?.dirDb ?? null, rm?.fidelity1700Db ?? null);
    case "D":
      if (!s.serviceMode || s.detectorMode !== "rc") return wrongContext("taskD.notServiceMode");
      return evaluateTaskD(detector);
    case "E":
      if (s.detectorMode !== "rc") return wrongContext("taskE.notRcMode");
      if (!s.serviceMode && !tunedToStationA(s)) return wrongContext("taskE.offStation");
      return evaluateTaskE(rm?.hissReductionDb ?? null, rm?.voiceLossDb1000 ?? null, rm?.voiceLossDb1700 ?? null, detector);
  }
}

interface Entry {
  result: Readonly<RenderResult>;
  context: Readonly<RenderRequestContext>;
}

export interface TaskMonitor {
  /** Records the context of a requested generation (call with the generation `requestRender` returned). */
  noteRequest(generation: number, context: RenderRequestContext): void;
  /** The recorded context of `generation`, or `null`. */
  contextOf(generation: number): RenderRequestContext | null;
  /**
   * Feeds one published result. Returns the update, or `null` when the result was ignored (stale copy,
   * duplicate or older generation, no recorded context, generation from before the last reset).
   */
  ingest(result: Readonly<RenderResult>): TaskMonitorUpdate | null;
  /** Power off / invalidation: clears histories; results of earlier generations are ignored from now on. */
  reset(): void;
  /**
   * New task epoch (story-progression-p0): the Story_Director selected a new task context or a task
   * was begun. Same effect as `reset()`: the two-consecutive-pass history restarts, so both renders
   * of a confirmed PASS belong to the current epoch, and every result of a generation requested
   * before the epoch is ignored. Receiver controls are not touched.
   */
  beginEpoch(): void;
  /** The last update, or `null` (none yet, or cleared by `reset` or a stale copy). */
  latest(): TaskMonitorUpdate | null;
  /** Subscribes to updates. A throwing listener does not stop the others. Returns unsubscribe. */
  subscribe(fn: (u: TaskMonitorUpdate) => void): () => void;
  /** Drops listeners and state. */
  dispose(): void;
}

/** Contexts older than this many generations behind the newest request are dropped. */
const CONTEXT_KEEP = 32;

export function createTaskMonitor(): TaskMonitor {
  const contexts = new Map<number, RenderRequestContext>();
  const listeners = new Set<(u: TaskMonitorUpdate) => void>();
  let history: Entry[] = [];
  let lastIngested = -1;
  /** Results with a generation <= floor are ignored (requested before the last reset). */
  let floor = -1;
  let newestRequested = -1;
  let last: TaskMonitorUpdate | null = null;

  const confirmers = Object.fromEntries(
    MVP_TASK_IDS.map((id) => [
      id,
      withConsecutivePass<Entry>((e) => evaluateMvpTask(id, e.result, e.context), `task${id}.confirming`),
    ]),
  ) as Record<MvpTaskId, (h: readonly Entry[]) => TaskResult>;

  const clearHistory = (): void => {
    history = [];
    last = null;
  };

  return {
    noteRequest(generation, context) {
      if (!Number.isInteger(generation) || generation < 0) {
        throw new RangeError(`noteRequest: generation must be an integer >= 0, got ${generation}`);
      }
      contexts.set(generation, Object.freeze({ state: context.state, broadcastIncludesAudioLpf: context.broadcastIncludesAudioLpf }));
      if (generation > newestRequested) newestRequested = generation;
      for (const g of contexts.keys()) if (g < newestRequested - CONTEXT_KEEP) contexts.delete(g);
    },
    contextOf(generation) {
      return contexts.get(generation) ?? null;
    },
    ingest(result) {
      if (result.stale) {
        clearHistory(); // a failed render breaks every streak
        return null;
      }
      const g = result.renderGeneration;
      if (g <= floor || g <= lastIngested) return null;
      const context = contexts.get(g);
      if (!context) return null;
      lastIngested = g;
      if (!context.state.power) {
        clearHistory();
        return null;
      }
      history = [...history, { result, context }].slice(-2);
      const single = {} as Record<MvpTaskId, TaskResult>;
      const confirmed = {} as Record<MvpTaskId, TaskResult>;
      const entry = history[history.length - 1];
      for (const id of MVP_TASK_IDS) {
        single[id] = evaluateMvpTask(id, entry.result, entry.context);
        confirmed[id] = confirmers[id](history);
      }
      const update: TaskMonitorUpdate = Object.freeze({
        generation: g,
        single: Object.freeze(single),
        confirmed: Object.freeze(confirmed),
        state: entry.context.state,
      });
      last = update;
      for (const fn of [...listeners]) {
        try {
          fn(update);
        } catch {
          // Isolated on purpose: one failing listener must not hide the result from the others.
        }
      }
      return update;
    },
    reset() {
      clearHistory();
      floor = Math.max(floor, newestRequested, lastIngested);
      contexts.clear();
    },
    beginEpoch() {
      clearHistory();
      floor = Math.max(floor, newestRequested, lastIngested);
      contexts.clear();
    },
    latest: () => last,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    dispose() {
      listeners.clear();
      contexts.clear();
      clearHistory();
    },
  };
}
