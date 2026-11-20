/**
 * Pure summary/pass-fail logic for the temporary receiver-taps console check
 * (task 6.2). No audio or DOM here. No SINAD, THD or quality thresholds: the
 * check only confirms four finite, non-silent taps of the expected shape.
 */
import { FS } from "../config/frequencyPlan";
import type { ReceiverTaps } from "../audio/receiver";

/** Samples before this index are skipped for the informational steady-state means. */
export const STEADY_START = 4800;
/**
 * Tolerance for the rectifier minimum. The WaveShaper output is |x| >= 0 and
 * linear interpolation of the curve [1, 0, 1] is exact, so only float
 * rounding can push a sample below zero.
 */
export const RECTIFIER_MIN_TOLERANCE = 1e-6;

export interface TapStats {
  peak: number;
  min: number;
  max: number;
  mean: number;
  finite: boolean;
}

export interface ReceiverSummary {
  sampleRate: number;
  length: number;
  bpf: TapStats;
  rectifier: TapStats;
  lpf: TapStats;
  hpf: TapStats;
  /** Informational: mean over samples STEADY_START..end (LPF expected > 0 from rectification). */
  lpfMeanSteady: number;
  /** Informational: mean over samples STEADY_START..end (HPF expected near 0 after DC block). */
  hpfMeanSteady: number;
  pass: boolean;
  reasons: string[];
}

function stats(data: Float32Array): TapStats {
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let peak = 0;
  let finite = true;
  let count = 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (!Number.isFinite(v)) {
      finite = false;
      continue;
    }
    if (v < min) min = v;
    if (v > max) max = v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sum += v;
    count++;
  }
  return {
    peak,
    min: count > 0 ? min : Number.NaN,
    max: count > 0 ? max : Number.NaN,
    mean: count > 0 ? sum / count : Number.NaN,
    finite,
  };
}

function steadyMean(data: Float32Array): number {
  let sum = 0;
  let n = 0;
  for (let i = STEADY_START; i < data.length; i++) {
    if (Number.isFinite(data[i])) {
      sum += data[i];
      n++;
    }
  }
  return n > 0 ? sum / n : Number.NaN;
}

export function summarizeTaps(taps: ReceiverTaps, length: number): ReceiverSummary {
  const bpf = stats(taps.bpf);
  const rectifier = stats(taps.rectifier);
  const lpf = stats(taps.lpf);
  const hpf = stats(taps.hpf);
  const reasons: string[] = [];

  if (taps.sampleRate !== FS) reasons.push(`sampleRate ${taps.sampleRate}, expected ${FS}`);
  const named: Array<[string, Float32Array, TapStats]> = [
    ["bpf", taps.bpf, bpf],
    ["rectifier", taps.rectifier, rectifier],
    ["lpf", taps.lpf, lpf],
    ["hpf", taps.hpf, hpf],
  ];
  for (const [name, data, s] of named) {
    if (data.length !== length) reasons.push(`${name} length ${data.length}, expected ${length}`);
    if (!s.finite) reasons.push(`${name} has non-finite samples`);
    else if (!(s.peak > 0)) reasons.push(`${name} is silent`);
  }
  if (!(bpf.peak < 1)) reasons.push(`bpf peak ${bpf.peak} >= 1`);
  if (!(rectifier.min >= -RECTIFIER_MIN_TOLERANCE)) {
    reasons.push(`rectifier min ${rectifier.min} below -${RECTIFIER_MIN_TOLERANCE}`);
  }

  return {
    sampleRate: taps.sampleRate,
    length,
    bpf,
    rectifier,
    lpf,
    hpf,
    lpfMeanSteady: steadyMean(taps.lpf),
    hpfMeanSteady: steadyMean(taps.hpf),
    pass: reasons.length === 0,
    reasons,
  };
}
