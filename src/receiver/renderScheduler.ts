/**
 * Render scheduler (Req 18, 3.6). Pure TypeScript, no DOM.
 *
 * Offline renders run on commit events only (drag release, button press, task parameter).
 * Each `requestRender` call:
 *   - increments a monotonic generation counter,
 *   - replaces the single pending request (older pending requests are overwritten, Req 18.7),
 *   - restarts the debounce timer (Req 18.4).
 * When the timer fires and no render is in flight, the pending request is run. At most one
 * render is in flight and at most one request is pending. A result is published only if its
 * generation is still the latest requested generation (Req 18.5, 18.6); otherwise it is
 * discarded silently.
 *
 * Immediate controls (`tuningKhz`, `antennaAngleDeg`, ...) are read from `ReceiverState.get()`
 * and never wait on this scheduler (Req 18.10). The scheduler has no animation-frame loop.
 *
 * The scheduler is generic over the result type. It only needs `renderGeneration` and `stale`
 * (satisfied by the canonical `RenderResult`).
 */
import type { ReceiverStateData } from "./state";

/** Minimum shape the scheduler needs from a render result. */
export interface SchedulableResult {
  renderGeneration: number;
  stale: boolean;
}

/** Injectable timer so tests run without real time. */
export interface SchedulerTimer {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface RenderSchedulerOptions<R extends SchedulableResult> {
  run: (state: Readonly<ReceiverStateData>, generation: number) => Promise<R>;
  /** Debounce window after the last commit. Default 150 ms (to be confirmed by Chrome measurement). */
  debounceMs?: number;
  /** Defaults to `setTimeout` / `clearTimeout`. */
  timer?: SchedulerTimer;
}

export interface Scheduler<R extends SchedulableResult> {
  /** Called on every commit event. Returns the generation number assigned to this request. */
  requestRender(state: Readonly<ReceiverStateData>): number;
  /** Subscribe to published results (fresh results and the stale copy after a failure). */
  onResult(fn: (r: R) => void): () => void;
  /** Subscribe to render failures. `keepingStale` is the previous result marked `stale: true`, or null. */
  onError(fn: (stage: string, keepingStale: R | null) => void): () => void;
  /** The last published result, or null. */
  getLatest(): R | null;
  /** Latest requested generation (0 before the first request). */
  getGeneration(): number;
  /** Cancel the debounce timer and pending request; in-flight results are discarded. */
  dispose(): void;
  /**
   * Power-off invalidation. Clears the pending request and debounce timer, bumps the generation (only
   * when something was pending, in flight or published, so repeated calls are idempotent), and forgets
   * the latest result. An in-flight run keeps running but its result, or failure, is dropped silently.
   * The scheduler stays usable: a later `requestRender` starts a new session.
   */
  invalidate(): void;
}

export const DEFAULT_RENDER_DEBOUNCE_MS = 150;

const defaultTimer: SchedulerTimer = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

function stageOf(err: unknown): string {
  if (typeof err === "object" && err !== null) {
    const s = (err as { stage?: unknown }).stage;
    if (typeof s === "string" && s.length > 0) return s;
  }
  return "render";
}

export function createRenderScheduler<R extends SchedulableResult>(
  opts: RenderSchedulerOptions<R>,
): Scheduler<R> {
  const debounceMs = opts.debounceMs ?? DEFAULT_RENDER_DEBOUNCE_MS;
  const timer = opts.timer ?? defaultTimer;

  let generation = 0;
  let pending: { state: Readonly<ReceiverStateData>; generation: number } | null = null;
  let inFlight = false;
  let inFlightGeneration = -1;
  let timerHandle: unknown = null;
  let timerActive = false;
  let disposed = false;
  let latest: R | null = null;
  const resultListeners = new Set<(r: R) => void>();
  const errorListeners = new Set<(stage: string, keepingStale: R | null) => void>();

  function pump(): void {
    if (disposed || inFlight || timerActive || pending === null) return;
    const job = pending;
    pending = null;
    inFlight = true;
    inFlightGeneration = job.generation;

    let promise: Promise<R>;
    try {
      promise = Promise.resolve(opts.run(job.state, job.generation));
    } catch (err) {
      promise = Promise.reject(err);
    }

    promise.then(
      (result) => {
        inFlight = false;
        if (!disposed && job.generation === generation) {
          latest = result;
          for (const fn of [...resultListeners]) fn(result);
        }
        pump();
      },
      (err: unknown) => {
        inFlight = false;
        if (!disposed && job.generation === generation) {
          const kept: R | null = latest === null ? null : { ...latest, stale: true };
          latest = kept;
          const stage = stageOf(err);
          for (const fn of [...errorListeners]) fn(stage, kept);
          if (kept !== null) for (const fn of [...resultListeners]) fn(kept);
        }
        pump();
      },
    );
  }

  function onTimer(): void {
    timerActive = false;
    timerHandle = null;
    pump();
  }

  return {
    requestRender(state) {
      generation += 1;
      pending = { state, generation };
      if (timerActive) timer.clear(timerHandle);
      timerActive = true;
      timerHandle = timer.set(onTimer, debounceMs);
      return generation;
    },
    onResult(fn) {
      resultListeners.add(fn);
      return () => {
        resultListeners.delete(fn);
      };
    },
    onError(fn) {
      errorListeners.add(fn);
      return () => {
        errorListeners.delete(fn);
      };
    },
    getLatest: () => latest,
    getGeneration: () => generation,
    invalidate() {
      const live =
        pending !== null || timerActive || latest !== null || (inFlight && inFlightGeneration === generation);
      if (timerActive) timer.clear(timerHandle);
      timerActive = false;
      timerHandle = null;
      pending = null;
      latest = null;
      if (live) generation += 1;
    },
    dispose() {
      disposed = true;
      if (timerActive) timer.clear(timerHandle);
      timerActive = false;
      timerHandle = null;
      pending = null;
    },
  };
}
