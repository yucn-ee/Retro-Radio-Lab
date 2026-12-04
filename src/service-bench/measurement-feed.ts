import {
  notifyPowerChanged, getTaskResults, onTaskResults, onRenderError, onRenderResult, requestRender,
  type ReceiverStateData, type RenderResult, type TaskMonitorUpdate, type MvpTaskId, type RenderRequestOptions,
} from "../receiver";
import { receiverFrames } from "./measurements";
import { sameReceiverSettings } from "./bench-state";

export interface MeasurementPublication {
  readonly settings: Readonly<ReceiverStateData>;
  readonly result: RenderResult;
  readonly tasks?: TaskMonitorUpdate;
  readonly frames: ReturnType<typeof receiverFrames>;
}

export type MeasurementDisplay = {
  readonly status: "loading" | "ready" | "stale" | "unavailable";
  readonly publication: MeasurementPublication | null;
};

export function createMeasurementFeed(publish: (display: MeasurementDisplay) => void, context?: {
  current(): Readonly<ReceiverStateData>;
  task(): MvpTaskId;
}) {
  let pending: { generation: number; settings: Readonly<ReceiverStateData>; options: RenderRequestOptions; valid: boolean } | null = null;
  let last: MeasurementPublication | null = null;
  let unsubscribe: (() => void) | null = null;

  let confirmation: ReturnType<typeof setTimeout> | undefined;
  function cancelConfirmation() { clearTimeout(confirmation); confirmation = undefined; }
  function request(settings: Readonly<ReceiverStateData>, options: RenderRequestOptions = {}) {
    cancelConfirmation();
    if (!settings.power) return;
    unsubscribe ??= listen();
    pending = { generation: requestRender(settings, options), settings, options, valid: true };
    publish({ status: "loading", publication: last });
  }
  function listen() {
    let taskUpdate = getTaskResults();
    const taskSubscription = onTaskResults((update) => { taskUpdate = update; });
    const resultSubscription = onRenderResult((result) => {
      if (result.stale || !pending || result.renderGeneration !== pending.generation) return;
      if (!pending.valid) {
        pending = null;
        publish({ status: "stale", publication: last });
        return;
      }
      const { settings, options } = pending;
      pending = null;
      const tasks = taskUpdate?.generation === result.renderGeneration ? taskUpdate : undefined;
      last = { settings, result, tasks, frames: receiverFrames(result, settings) };
      publish({ status: "ready", publication: last });
      if (context && tasks?.confirmed[context.task()].reasonKey === `task${context.task()}.confirming`) {
        const snapshot = context.current();
        const task = context.task();
        if (!sameReceiverSettings(snapshot, settings)) return;
        confirmation = setTimeout(() => {
          confirmation = undefined;
          const current = context.current();
          // Playback gain changes create a new store object but do not change receiver evidence.
          if (!pending && current.power && sameReceiverSettings(current, snapshot) && context.task() === task) request(current, options);
        }, 180);
      }
    });
    const errorSubscription = onRenderError((_stage, kept) => {
      cancelConfirmation();
      if (!pending) return;
      pending = null;
      last = last && kept && last.result.renderGeneration === kept.renderGeneration ? { ...last, result: kept } : null;
      publish({ status: last ? "stale" : "unavailable", publication: last });
    });
    return () => {
      taskSubscription();
      resultSubscription();
      errorSubscription();
    };
  }

  return {
    request,
    invalidate() {
      cancelConfirmation();
      if (pending) pending.valid = false;
      if (last) last = { ...last, tasks: undefined };
      publish({ status: "stale", publication: last });
    },
    clear() {
      cancelConfirmation();
      notifyPowerChanged(false);
      pending = null;
      last = null;
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
        // Power invalidation already drops pending results. Keep the scheduler's generation
        // monotonic: a live Director retains its pre-power-off evidence floor.
      }
      publish({ status: "unavailable", publication: null });
    },
  };
}
