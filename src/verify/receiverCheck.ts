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

/** 20*log10(peak); -Infinity for 0. */
export function toDbfs(peak: number): number {
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}

/** Allowed deviation of the steady peak from -3 dBFS (float32 rounding), in dB. */
export const NORMALIZED_DBFS_TOLERANCE = 1e-4;

export interface NormalizedSummary {
  steadyPeak: number;
  steadyPeakDbfs: number;
  fadePeak: number;
  fadePeakDbfs: number;
  /** steadyPeak of y divided by steady peak of x; NaN when x is not given. */
  gain: number;
  pass: boolean;
  reasons: string[];
}

function peakOf(data: Float32Array, from: number, to: number): number {
  let p = 0;
  for (let i = from; i < to; i++) {
    const a = Math.abs(data[i]);
    if (a > p) p = a;
  }
  return p;
}

/**
 * Peaks of the normalised output y: steady (n >= settleSamples) and fade
 * (n < settleSamples). Passes if the steady peak is -3 dBFS within
 * NORMALIZED_DBFS_TOLERANCE and the fade peak is below 1. If `x` (the
 * un-normalised input) is given, `gain` is the ratio of steady peaks.
 */
export function summarizeNormalized(
  y: Float32Array,
  settleSamples: number,
  x?: Float32Array,
): NormalizedSummary {
  const steadyPeak = peakOf(y, settleSamples, y.length);
  const fadePeak = peakOf(y, 0, Math.min(settleSamples, y.length));
  const steadyPeakDbfs = toDbfs(steadyPeak);
  const fadePeakDbfs = toDbfs(fadePeak);
  const gain = x ? steadyPeak / peakOf(x, settleSamples, x.length) : Number.NaN;
  const reasons: string[] = [];
  if (!(Math.abs(steadyPeakDbfs - -3) <= NORMALIZED_DBFS_TOLERANCE)) {
    reasons.push(`steady peak ${steadyPeakDbfs} dBFS, expected -3`);
  }
  if (!(fadePeak < 1)) reasons.push(`fade peak ${fadePeak} >= 1`);
  return {
    steadyPeak,
    steadyPeakDbfs,
    fadePeak,
    fadePeakDbfs,
    gain,
    pass: reasons.length === 0,
    reasons,
  };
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
