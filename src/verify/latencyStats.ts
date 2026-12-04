/**
 * Pure statistics for the browser preview-render latency measurement (task 10.3).
 * No DOM, no timers: the page measures with `performance.now()` and hands the numbers here.
 */

/** Requirement 18.9: a median above this triggers a proposed reduction. */
export const MEDIAN_BUDGET_MS = 1500;

export interface LatencySummary {
  /** Measured runs (warm-up already excluded). */
  count: number;
  medianMs: number;
  worstMs: number;
  bestMs: number;
  meanMs: number;
  /** true when `medianMs` is above `budgetMs`. */
  medianExceedsBudget: boolean;
  budgetMs: number;
}

function assertSamples(samples: readonly number[]): void {
  if (samples.length === 0) throw new RangeError("latency samples must not be empty");
  for (const x of samples) {
    if (!Number.isFinite(x) || x < 0) throw new RangeError(`latency sample must be finite and >= 0, got ${x}`);
  }
}

/** Median; the mean of the two middle values for an even count. Input is not modified. */
export function median(samples: readonly number[]): number {
  assertSamples(samples);
  const s = [...samples].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Largest sample. */
export function worst(samples: readonly number[]): number {
  assertSamples(samples);
  return Math.max(...samples);
}

/** Drops the first `warmUp` samples (never more than leaves one sample) and summarises the rest. */
export function summarizeLatency(
  samplesMs: readonly number[],
  warmUp = 1,
  budgetMs: number = MEDIAN_BUDGET_MS,
): LatencySummary {
  if (!Number.isInteger(warmUp) || warmUp < 0) throw new RangeError(`warmUp must be an integer >= 0, got ${warmUp}`);
  if (samplesMs.length <= warmUp) {
    throw new RangeError(`need more than ${warmUp} samples, got ${samplesMs.length}`);
  }
  const kept = samplesMs.slice(warmUp);
  assertSamples(kept);
  const med = median(kept);
  return {
    count: kept.length,
    medianMs: med,
    worstMs: worst(kept),
    bestMs: Math.min(...kept),
    meanMs: kept.reduce((a, b) => a + b, 0) / kept.length,
    medianExceedsBudget: med > budgetMs,
    budgetMs,
  };
}

/** One-line text for the page. */
export function formatLatencySummary(label: string, s: LatencySummary): string {
  const flag = s.medianExceedsBudget ? ` EXCEEDS ${s.budgetMs} ms budget` : "";
  return `${label}: median ${s.medianMs.toFixed(0)} ms, worst ${s.worstMs.toFixed(0)} ms (n=${s.count})${flag}`;
}
