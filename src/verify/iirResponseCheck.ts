/**
 * Pure comparison math for the browser check "IIRFilterNode.getFrequencyResponse vs analytic
 * sosResponse" (receiver-mvp-dsp task 10.2, Req 5.11, 17.7). No DOM, no Web Audio.
 *
 * The browser side builds one IIRFilterNode per SOS row and asks each node for its magnitude
 * response on `frequencyGridHz()`. The response of a series cascade is the product of the section
 * responses (`cascadeMagnitude`). `compareResponses` then compares that cascade with the analytic
 * response in dB.
 *
 * Floor: points where the ANALYTIC response is below `RESPONSE_FLOOR_DB` (-100 dB) are ignored.
 * Deep in the stop band a Float32 browser response and a Float64 analytic response differ by
 * rounding in dB terms even when both are correct, and such points carry no audible meaning.
 * Frequencies are scaled simulation Hz (48 kHz plan), not real RF frequencies.
 */
import { FS, NYQUIST_HZ } from "../config/frequencyPlan";
import type { RfBandwidthSetting } from "../receiver/state";

/** Points whose analytic response is below this are not compared. */
export const RESPONSE_FLOOR_DB = -100;
/** Pass threshold on the maximum |difference| (dB). */
export const RESPONSE_TOLERANCE_DB = 0.1;
/** Grid step (Hz). */
export const RESPONSE_GRID_STEP_HZ = 5;

export interface IirCheckCase {
  label: string;
  centreHz: number;
  setting: RfBandwidthSetting;
}

/**
 * WIDE / MED / NARROW at the Station A and B centres, plus clamped WIDE at 6000 Hz (dial 1075) and
 * 18000 Hz (dial 1095), where the effective bandwidth is reduced (Technical_Review section 6a).
 */
export const IIR_CHECK_CASES: readonly IirCheckCase[] = Object.freeze(
  (
    [
      [8000, "wide"],
      [8000, "medium"],
      [8000, "narrow"],
      [16000, "wide"],
      [16000, "medium"],
      [16000, "narrow"],
      [6000, "wide"],
      [18000, "wide"],
    ] as const
  ).map(([centreHz, setting]) => ({ label: `${setting} @ ${centreHz} Hz`, centreHz, setting })),
);

/**
 * Frequencies stepHz, 2 stepHz, ... up to (and excluding) Nyquist, as Float32 (the type
 * `getFrequencyResponse` takes). DC and Nyquist are left out: a band-pass has exact zeros there.
 * Multiples of 5 Hz below 24000 are exactly representable in Float32.
 */
export function frequencyGridHz(stepHz: number = RESPONSE_GRID_STEP_HZ, nyquistHz: number = NYQUIST_HZ): Float32Array<ArrayBuffer> {
  if (!Number.isFinite(stepHz) || stepHz <= 0) throw new RangeError(`stepHz must be > 0, got ${stepHz}`);
  if (!Number.isFinite(nyquistHz) || nyquistHz <= stepHz) throw new RangeError(`nyquistHz must exceed stepHz, got ${nyquistHz}`);
  const n = Math.ceil(nyquistHz / stepHz) - 1;
  const grid = new Float32Array(n);
  for (let i = 0; i < n; i++) grid[i] = (i + 1) * stepHz;
  return grid;
}

/** Product of the sections' linear magnitude responses (series cascade). Throws on empty or unequal lengths. */
export function cascadeMagnitude(sectionMags: ReadonlyArray<ArrayLike<number>>): Float64Array {
  if (sectionMags.length === 0) throw new RangeError("cascadeMagnitude: need at least one section");
  const n = sectionMags[0]!.length;
  const out = new Float64Array(n).fill(1);
  for (const mag of sectionMags) {
    if (mag.length !== n) throw new RangeError("cascadeMagnitude: sections must have equal length");
    for (let i = 0; i < n; i++) out[i] = (out[i] as number) * (mag[i] as number);
  }
  return out;
}

/** 20 log10 of a linear magnitude (floored at 1e-300 like `sosResponse`; NaN stays NaN). */
export function magnitudeToDb(mag: ArrayLike<number>): Float64Array {
  const out = new Float64Array(mag.length);
  for (let i = 0; i < mag.length; i++) {
    const m = mag[i] as number;
    out[i] = Number.isNaN(m) ? Number.NaN : 20 * Math.log10(Math.max(Math.abs(m), 1e-300));
  }
  return out;
}

export interface ResponseComparison {
  /** Largest |measured - analytic| in dB over compared points (0 when nothing was compared). */
  maxDiffDb: number;
  /** Frequency of that largest difference (null when nothing was compared). */
  maxDiffAtHz: number | null;
  comparedPoints: number;
  /** Points skipped because the analytic response is below the floor. */
  ignoredPoints: number;
  /** Points (above the floor) where the browser value is not finite; each one fails the case. */
  nonFinitePoints: number;
  floorDb: number;
  toleranceDb: number;
  pass: boolean;
}

/**
 * Compares measured (browser cascade) and analytic responses, both in dB, on the same grid.
 * pass = at least one compared point, no non-finite measured point above the floor, and
 * maxDiffDb <= toleranceDb.
 */
export function compareResponses(
  freqHz: ArrayLike<number>,
  analyticDb: ArrayLike<number>,
  measuredDb: ArrayLike<number>,
  floorDb: number = RESPONSE_FLOOR_DB,
  toleranceDb: number = RESPONSE_TOLERANCE_DB,
): ResponseComparison {
  if (freqHz.length !== analyticDb.length || freqHz.length !== measuredDb.length) {
    throw new RangeError("compareResponses: arrays must have equal length");
  }
  let maxDiffDb = 0;
  let maxDiffAtHz: number | null = null;
  let compared = 0;
  let ignored = 0;
  let nonFinite = 0;
  for (let i = 0; i < freqHz.length; i++) {
    const a = analyticDb[i] as number;
    if (!(a >= floorDb)) {
      ignored++;
      continue;
    }
    const m = measuredDb[i] as number;
    if (!Number.isFinite(m)) {
      nonFinite++;
      continue;
    }
    compared++;
    const d = Math.abs(m - a);
    if (maxDiffAtHz === null || d > maxDiffDb) {
      maxDiffDb = d;
      maxDiffAtHz = freqHz[i] as number;
    }
  }
  return {
    maxDiffDb,
    maxDiffAtHz,
    comparedPoints: compared,
    ignoredPoints: ignored,
    nonFinitePoints: nonFinite,
    floorDb,
    toleranceDb,
    pass: compared > 0 && nonFinite === 0 && maxDiffDb <= toleranceDb,
  };
}

/** Sample rate of the check (the 48 kHz scaled plan). */
export const IIR_CHECK_FS = FS;
