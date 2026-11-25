import { defaultRadioSettings, dial } from "../game-preview/radio-settings";
import type { BenchReceiver, MeasurementAdapter, MeasurementFrame, MeasurementMode, ReceptionReading } from "./measurements";
import { benchTasks, type TaskId } from "./tasks";

export const rotaryLimits = {
  frequencyKhz: dial,
  volumePercent: { min: 0, max: 100, step: 1 },
  antennaDegrees: { min: -150, max: 150, step: 1 },
  detectorRcMs: { min: .1, max: 2.5, step: .1 },
  audioLpfHz: { min: 300, max: 5000, step: 100 },
} as const;

export type RotaryParameter = keyof typeof rotaryLimits;

export interface BenchState {
  readonly receiver: BenchReceiver;
  readonly analyzer: {
    readonly powered: boolean;
    readonly mode: MeasurementMode;
    readonly compare: boolean;
    readonly held: { readonly frame: MeasurementFrame; readonly reading: ReceptionReading } | null;
  };
  readonly taskId: TaskId;
}

export function loadTask(taskId: TaskId, fixtureCarrierKhz: number): BenchState {
  const task = benchTasks[taskId];
  return {
    taskId,
    receiver: {
      ...defaultRadioSettings,
      powered: true,
      frequencyKhz: fixtureCarrierKhz,
      antennaDegrees: 28,
      detectorRcMs: .8,
      audioLpfHz: 2300,
      ...task.preset,
    },
    analyzer: { powered: true, mode: task.mode, compare: true, held: null },
  };
}

export function setRotary(state: BenchState, parameter: RotaryParameter, value: number): BenchState {
  if (!Number.isFinite(value)) return state;
  const { min, max, step } = rotaryLimits[parameter];
  const snapped = min + Math.round((value - min) / step) * step;
  const bounded = Number(Math.min(max, Math.max(min, snapped)).toFixed(1));
  return bounded === state.receiver[parameter] ? state : {
    ...state, receiver: { ...state.receiver, [parameter]: bounded },
  };
}

export function setAnalysisMode(state: BenchState, mode: MeasurementMode): BenchState {
  return { ...state, analyzer: { ...state.analyzer, mode, held: null } };
}

export function toggleHold(state: BenchState, source: MeasurementAdapter): BenchState {
  if (!state.analyzer.powered || (!state.receiver.powered && !state.analyzer.held)) return state;
  const held = state.analyzer.held ? null : {
    frame: source.frame(state.receiver, state.analyzer.mode),
    reading: source.reception(state.receiver),
  };
  return { ...state, analyzer: { ...state.analyzer, held } };
}
