import {
  disposeRenderScheduler, onRenderError, onRenderResult, requestRender,
  type ReceiverStateData, type RenderResult,
} from "../receiver";
import { receiverFrames } from "./measurements";

export interface MeasurementPublication {
  readonly settings: Readonly<ReceiverStateData>;
  readonly result: RenderResult;
  readonly frames: ReturnType<typeof receiverFrames>;
}

export type MeasurementDisplay = {
  readonly status: "loading" | "ready" | "stale" | "unavailable";
  readonly publication: MeasurementPublication | null;
};

export function createMeasurementFeed(publish: (display: MeasurementDisplay) => void) {
  let pending: { generation: number; settings: Readonly<ReceiverStateData> } | null = null;
  let last: MeasurementPublication | null = null;
  let unsubscribe: (() => void) | null = null;

  function listen() {
    const resultSubscription = onRenderResult((result) => {
      if (result.stale || !pending || result.renderGeneration !== pending.generation) return;
      const { settings } = pending;
      pending = null;
      last = { settings, result, frames: receiverFrames(result, settings.bpfCenterHz) };
      publish({ status: "ready", publication: last });
    });
    const errorSubscription = onRenderError((_stage, kept) => {
      if (!pending) return;
      pending = null;
      last = last && kept && last.result.renderGeneration === kept.renderGeneration ? { ...last, result: kept } : null;
      publish({ status: last ? "stale" : "unavailable", publication: last });
    });
    return () => {
      resultSubscription();
      errorSubscription();
    };
  }

  return {
    request(settings: Readonly<ReceiverStateData>) {
      if (!settings.power) return;
      unsubscribe ??= listen();
      pending = { generation: requestRender(settings), settings };
      publish({ status: "loading", publication: last });
    },
    clear() {
      pending = null;
      last = null;
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
        disposeRenderScheduler();
      }
      publish({ status: "unavailable", publication: null });
    },
  };
}
