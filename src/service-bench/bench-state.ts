import { defaultRadioSettings, dial, volumeRange } from "../game-preview/radio-settings";
import type { BenchReceiver, MeasurementDisplay, MeasurementMode, MeasurementPublication } from "./measurements";
import { benchTasks, type TaskId } from "./tasks";

export const rotaryLimits = {
  frequencyKhz: dial,
  volume: volumeRange,
  antennaAngleDeg: { min: 0, max: 179, step: 1 },
  detectorTauUs: { min: 20, max: 2000, step: 1 },
  audioLpfCutoffHz: { min: 1200, max: 6000, step: 100 },
} as const;

export type RotaryParameter = keyof typeof rotaryLimits;
const antennaPeriod = rotaryLimits.antennaAngleDeg.max + rotaryLimits.antennaAngleDeg.step;
const { min: minTau, max: maxTau } = rotaryLimits.detectorTauUs;

export const antennaScale = {
  wraps: true,
  toFraction: (degrees: number) => degrees / antennaPeriod,
  fromFraction: (fraction: number) => fraction * antennaPeriod,
};
export const detectorScale = {
  toFraction: (tauUs: number) => Math.log(tauUs / minTau) / Math.log(maxTau / minTau),
  fromFraction: (fraction: number) => minTau * (maxTau / minTau) ** fraction,
};

export interface BenchState {
  readonly receiver: BenchReceiver;
  readonly analyzer: {
    readonly powered: boolean;
    readonly mode: MeasurementMode;
    readonly compare: boolean;
    readonly held: { readonly publication: MeasurementPublication; readonly stale: boolean } | null;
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
      antennaAngleDeg: 0,
      detectorTauUs: 1000,
      audioLpfCutoffHz: 6000,
      ...task.preset,
    },
    analyzer: { powered: true, mode: task.mode, compare: true, held: null },
  };
}

export function setRotary(state: BenchState, parameter: RotaryParameter, value: number): BenchState {
  if (!Number.isFinite(value)) return state;
  const { min, max, step } = rotaryLimits[parameter];
  const stepsPerUnit = 1 / step;
  const snapped = min + Math.round((value - min) * stepsPerUnit) / stepsPerUnit;
  const bounded = parameter === "antennaAngleDeg"
    ? ((snapped % antennaPeriod) + antennaPeriod) % antennaPeriod
    : Number(Math.min(max, Math.max(min, snapped)).toFixed(2));
  return bounded === state.receiver[parameter] ? state : {
    ...state, receiver: { ...state.receiver, [parameter]: bounded },
  };
}

export function setAnalysisMode(state: BenchState, mode: MeasurementMode): BenchState {
  return { ...state, analyzer: { ...state.analyzer, mode, held: null } };
}

export function toggleHold(state: BenchState, { publication, status }: MeasurementDisplay): BenchState {
  if (!state.analyzer.powered || state.analyzer.mode === "rf-spectrum" || (!publication && !state.analyzer.held)) return state;
  const held = !state.analyzer.held && publication ? { publication, stale: status === "stale" } : null;
  return { ...state, analyzer: { ...state.analyzer, held } };
}
