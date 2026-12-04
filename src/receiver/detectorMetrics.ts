/**
 * Detector metrics (Req 10.8, 10.10, 10.15). Pure TypeScript, no DOM, no Web Audio.
 *
 * Ports of the metric definitions in `scripts/feasibility/detector.mjs` (Technical_Review §9):
 * delay-aligned Tracking_Error (`trackGain`), Detector_Efficiency (`mean(y) / Ac`) and the raw
 * carrier Ripple_Ratio (`ripple`). All sums run in double precision. A constant detector delay is not
 * distortion, so judged errors are aligned first; the unaligned variant exists only to show the
 * historical first-review error.
 */
import { FS } from "../config/frequencyPlan";

/** Maximum alignment lag in samples (+-167 us at 48 kHz). */
export const ALIGN_MAX_LAG = 8;
/** Fractional lag step in samples (linear interpolation). */
export const ALIGN_FRACTION_STEP = 0.1;

export interface AlignedTrackingResult {
  /** `sqrt(sum((y - my - g (e - me))^2) / sum((g (e - me))^2))`; `Infinity` when `y` or `ref` is silent. */
  te: number;
  /** Best lag in samples (y is read at `i + lag`); 0.1-sample grid within +-8. */
  lag: number;
  /** Least-squares gain of the aligned `y` against `ref` (0 when silent). */
  gain: number;
  /** Mean of the lag-read `y` over the fit window (`my` of the fit; 0 when silent). Added in task 13.3. */
  meanY: number;
  /** Mean of `ref` over the fit window (`me` of the fit; 0 when silent). Added in task 13.3. */
  meanRef: number;
}

function assertWindow(name: string, len: number, start: number, end: number, minLen: number): void {
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > len ||
    end - start < minLen
  ) {
    throw new RangeError(
      `${name}: window [${start}, ${end}) must be integers inside [0, ${len}] and at least ${minLen} samples long`,
    );
  }
}

interface FitResult {
  te: number;
  gain: number;
  my: number;
  me: number;
}

/** Tracking error of `y` read at `i + lag` against `e`, over i in [s, t), DC removed, LS gain fitted. */
function fitAtLag(y: Float32Array, e: Float32Array, s: number, t: number, lag: number): FitResult {
  const k0 = Math.floor(lag);
  const fr = lag - k0;
  const n = t - s;
  let my = 0;
  let me = 0;
  for (let i = s; i < t; i++) {
    my += fr === 0 ? y[i + k0] : y[i + k0] * (1 - fr) + y[i + k0 + 1] * fr;
    me += e[i];
  }
  my /= n;
  me /= n;
  let sye = 0;
  let see = 0;
  for (let i = s; i < t; i++) {
    const v = fr === 0 ? y[i + k0] : y[i + k0] * (1 - fr) + y[i + k0 + 1] * fr;
    sye += (v - my) * (e[i] - me);
    see += (e[i] - me) ** 2;
  }
  if (!(see > 0)) return { te: Infinity, gain: 0, my, me }; // silent reference
  const gain = sye / see;
  let num = 0;
  let den = 0;
  for (let i = s; i < t; i++) {
    const v = fr === 0 ? y[i + k0] : y[i + k0] * (1 - fr) + y[i + k0 + 1] * fr;
    const r = gain * (e[i] - me);
    num += (v - my - r) ** 2;
    den += r * r;
  }
  if (!(den > 0) || !Number.isFinite(num)) return { te: Infinity, gain, my, me }; // silent output
  return { te: Math.sqrt(num / den), gain, my, me };
}

/**
 * Delay-aligned Tracking_Error of `y` against `ref` over the window [start, end).
 * Best integer lag within +-ALIGN_MAX_LAG, then a 0.1-sample linear refinement within +-0.9 sample of
 * it, then DC removal and a least-squares gain fit. The lag candidates are compared over the shared
 * inner window [start + 9, end - 9) so every lag sees the same samples. `y` must be the buffer that
 * may lag `ref`. A silent `y` (or `ref`) returns `te = Infinity`.
 * Throws RangeError for an invalid window (needs `end - start > 2 * (ALIGN_MAX_LAG + 1)`, buffers
 * at least `end` long).
 */
export function alignedTrackingError(
  y: Float32Array,
  ref: Float32Array,
  start: number,
  end: number,
): AlignedTrackingResult {
  const margin = ALIGN_MAX_LAG + 1;
  assertWindow("alignedTrackingError", Math.min(y.length, ref.length), start, end, 2 * margin + 1);
  const s = start + margin;
  const t = end - margin;
  let best: FitResult & { lag: number } = { te: Infinity, gain: 0, my: 0, me: 0, lag: 0 };
  let found = false;
  for (let lag = -ALIGN_MAX_LAG; lag <= ALIGN_MAX_LAG; lag++) {
    const r = fitAtLag(y, ref, s, t, lag);
    if (!found || r.te < best.te) {
      best = { ...r, lag };
      found = true;
    }
  }
  const steps = Math.round(1 / ALIGN_FRACTION_STEP);
  const intLag = best.lag;
  for (let k = -(steps - 1); k <= steps - 1; k++) {
    if (k === 0) continue;
    const lag = intLag + k * ALIGN_FRACTION_STEP;
    const r = fitAtLag(y, ref, s, t, lag);
    if (r.te < best.te) best = { ...r, lag };
  }
  return { te: best.te, lag: best.lag, gain: best.gain, meanY: best.my, meanRef: best.me };
}

/**
 * The reference curve the tracking error is measured against, at the SAME lag, gain and means that
 * `alignedTrackingError` selected (task 13.3, Req 13.9): `curve[k] = meanY + gain * (ref[start + k] - meanRef)`.
 * In the fit, `y` read at `i + lag` is compared with this curve at `i` (so to overlay it on `y`, draw
 * `curve[k]` at the time of `y[start + k + lag]`). Over the fit window [start + 9, end - 9) of that call,
 * the tracking error of `y` against this curve is exactly the returned `te`. Float64, no rounding here.
 * Throws RangeError if `[start, start + length)` is outside `ref`.
 */
export function alignedReferenceCurve(
  ref: Float32Array,
  fit: Pick<AlignedTrackingResult, "gain" | "meanY" | "meanRef">,
  start: number,
  length: number,
): Float64Array {
  if (!Number.isInteger(start) || !Number.isInteger(length) || start < 0 || length < 0 || start + length > ref.length) {
    throw new RangeError(`alignedReferenceCurve: [${start}, ${start + length}) is outside a reference of ${ref.length} samples`);
  }
  const out = new Float64Array(length);
  for (let k = 0; k < length; k++) out[k] = fit.meanY + fit.gain * (ref[start + k] - fit.meanRef);
  return out;
}

/**
 * Tracking_Error with no delay alignment (lag 0, same definition). Historical first-review metric,
 * dominated by the constant detector delay; shown only to demonstrate that issue, never judged.
 */
export function unalignedTrackingError(
  y: Float32Array,
  ref: Float32Array,
  start: number,
  end: number,
): number {
  assertWindow("unalignedTrackingError", Math.min(y.length, ref.length), start, end, 2);
  return fitAtLag(y, ref, start, end, 0).te;
}

/**
 * Detector_Efficiency eta = mean(y over [start, end)) / carrierAmplitude, on the raw RC output.
 * Throws RangeError for an invalid window or a carrier amplitude that is not a finite number > 0.
 */
export function detectorEfficiency(
  y: Float32Array,
  carrierAmplitude: number,
  start: number,
  end: number,
): number {
  if (!Number.isFinite(carrierAmplitude) || carrierAmplitude <= 0) {
    throw new RangeError(`detectorEfficiency: carrierAmplitude must be a finite number > 0, got ${carrierAmplitude}`);
  }
  assertWindow("detectorEfficiency", y.length, start, end, 1);
  let m = 0;
  for (let i = start; i < end; i++) m += y[i];
  return m / (end - start) / carrierAmplitude;
}

/**
 * Raw Ripple_Ratio (display only): peak-to-peak carrier-frequency ripple of `y` divided by its mean
 * over [start, end). The carrier component is isolated by subtracting a boxcar over one carrier
 * period P = round(FS / carrierHz), which removes it exactly; the first and last P samples are
 * skipped. Returns `Infinity` when the mean is not positive. Throws RangeError for an invalid carrier
 * frequency or a window shorter than `2 * P + 1` samples.
 */
export function rawRippleRatio(y: Float32Array, carrierHz: number, start: number, end: number): number {
  if (!Number.isFinite(carrierHz) || carrierHz <= 0 || carrierHz >= FS / 2) {
    throw new RangeError(`rawRippleRatio: carrierHz must be in (0, ${FS / 2}), got ${carrierHz}`);
  }
  const P = Math.round(FS / carrierHz);
  assertWindow("rawRippleRatio", y.length, start, end, 2 * P + 1);
  let mean = 0;
  for (let i = start; i < end; i++) mean += y[i];
  mean /= end - start;
  if (!(mean > 0)) return Infinity;
  const lo = -Math.floor(P / 2);
  const hi = P - Math.floor(P / 2);
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = start + P; i < end - P; i++) {
    let s = 0;
    for (let k = lo; k < hi; k++) s += y[i + k];
    const r = y[i] - s / P;
    if (r < mn) mn = r;
    if (r > mx) mx = r;
  }
  return (mx - mn) / mean;
}
