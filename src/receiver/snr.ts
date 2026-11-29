/**
 * SNR measurement (Req 9.3, 9.4, 9.7). Pure TypeScript, no DOM, no Web Audio.
 *
 * SNR is computed from three renders of the same graph: target only, noise only, and the
 * combination. Power is the mean square over the steady-state window of `am-receiver-prototype`
 * MC-1 (samples 4800..28799 inclusive, 100 ms to 600 ms). The renders are band-limited RF
 * signals (no DC), so no mean is removed.
 *
 * The chain up to the detector is linear, so the target-only and noise-only renders add up to the
 * combined render. `measureSnrFromThreeRenders` reports the SNR from the separated renders (the
 * value used by the game) and, as a linearity check, the SNR implied by the combined render
 * (Req 9.4, Property 7).
 *
 * The antenna angle never enters this module and never changes the noise amplitude (Req 8.4); it
 * only scales the target station before the renders.
 *
 * The renders themselves are injected (`SnrRenderFn`), so the math runs in Node.
 */
import { ANALYSIS_WINDOW_END, ANALYSIS_WINDOW_START } from "../config/frequencyPlan";
import { assertFinite } from "../audio/offline";
import type { Sos } from "../dsp/sos";

/** Which of the three renders is requested. */
export type SnrBranch = "target" | "noise" | "combined";

/** Returns the band-limited signal (post band-pass) of one branch. */
export type SnrRenderFn = (branch: SnrBranch) => Promise<Float32Array>;

export interface SnrMeasurement {
  /** SNR from the separated target-only and noise-only renders, dB. Always the reported value. */
  snrDb: number;
  /** Mean-square power of the target-only render over the window. */
  targetPower: number;
  /** Mean-square power of the noise-only render over the window. */
  noisePower: number;
  /** Mean-square power of the combined render over the window. */
  combinedPower: number;
  /**
   * SNR implied by the combined render, `10*log10(Pt / P(combined - target))`, dB. `null` when
   * the residual power is 0. Linearity evidence only.
   */
  superpositionSnrDb: number | null;
  /** `superpositionSnrDb - snrDb`, dB, or `null` when either value is not finite. */
  linearityDeltaDb: number | null;
}

/**
 * Mean square of `x` over the inclusive sample range [start, end]. RangeError if the range is
 * invalid or `x` is shorter than end + 1; StageError("snr") for NaN/Infinity inside the range.
 */
export function windowPower(
  x: Float32Array,
  start: number = ANALYSIS_WINDOW_START,
  end: number = ANALYSIS_WINDOW_END,
): number {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) {
    throw new RangeError(`windowPower: invalid window ${start}..${end}`);
  }
  if (x.length < end + 1) {
    throw new RangeError(`windowPower: buffer has ${x.length} samples, need at least ${end + 1}`);
  }
  const w = x.subarray(start, end + 1);
  assertFinite("snr", w);
  let sum = 0;
  for (let i = 0; i < w.length; i++) sum += w[i] * w[i];
  return sum / w.length;
}

/**
 * SNR in dB from two powers: `10*log10(pSignal / pNoise)`, signed. `pNoise = 0` gives +Infinity,
 * `pSignal = 0` gives -Infinity; both 0, or any negative or non-finite power, is a RangeError
 * (same convention as `dirFromPowers`).
 */
export function snrDbFromPowers(pSignal: number, pNoise: number): number {
  for (const p of [pSignal, pNoise]) {
    if (!Number.isFinite(p) || p < 0) {
      throw new RangeError(`snrDbFromPowers: powers must be finite and >= 0, got ${p}`);
    }
  }
  if (pSignal === 0 && pNoise === 0) throw new RangeError("snrDbFromPowers: both powers are 0");
  if (pNoise === 0) return Infinity;
  if (pSignal === 0) return -Infinity;
  return 10 * Math.log10(pSignal / pNoise);
}

/** SNR in dB from separated band-limited target and noise signals over the MC-1 window. */
export function snrDbFromSeparated(target: Float32Array, noise: Float32Array): number {
  return snrDbFromPowers(windowPower(target), windowPower(noise));
}

function subtract(a: Float32Array, b: Float32Array): Float32Array {
  const n = Math.min(a.length, b.length);
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[i] = a[i] - b[i];
  return o;
}

/**
 * Applies a cascade of biquad sections (direct form I, double precision, zero initial state) to `x`.
 * This is the same linear filter the Web Audio `IIRFilterNode` cascade runs, evaluated in float64.
 * Used (task 12.3) to put the target-only and the noise-only RF through the RF_Filter of the render,
 * so that the SNR needs no extra Web Audio render; the combined branch is the real Web Audio tap.
 */
export function applySosFloat64(sos: Sos, x: Float32Array): Float32Array {
  let cur = Float64Array.from(x);
  for (const [b0, b1, b2, a1, a2] of sos) {
    const out = new Float64Array(cur.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < cur.length; i++) {
      const xn = cur[i];
      const yn = b0 * xn + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      out[i] = yn;
      x2 = x1;
      x1 = xn;
      y2 = y1;
      y1 = yn;
    }
    cur = out;
  }
  return Float32Array.from(cur);
}

/** Full measurement from the three already-rendered signals. */
export function measureSnrFromThreeRenders(
  target: Float32Array,
  noise: Float32Array,
  combined: Float32Array,
): SnrMeasurement {
  const targetPower = windowPower(target);
  const noisePower = windowPower(noise);
  const combinedPower = windowPower(combined);
  const snrDb = snrDbFromPowers(targetPower, noisePower);
  // Noise implied by the combined render: sample-wise (combined - target), so the target/noise
  // cross term of the finite window does not bias the estimate. Equals the noise-only render when
  // the chain is linear before the detector.
  const residual = windowPower(subtract(combined, target));
  const superpositionSnrDb = residual > 0 && targetPower > 0 ? snrDbFromPowers(targetPower, residual) : null;
  const linearityDeltaDb =
    superpositionSnrDb !== null && Number.isFinite(superpositionSnrDb) && Number.isFinite(snrDb)
      ? superpositionSnrDb - snrDb
      : null;
  return { snrDb, targetPower, noisePower, combinedPower, superpositionSnrDb, linearityDeltaDb };
}

/**
 * Runs the three renders in order (target, noise, combined) through the injected `render`
 * function and measures the SNR. Errors from `render` propagate unchanged.
 */
export async function measureSnr(render: SnrRenderFn): Promise<SnrMeasurement> {
  const target = await render("target");
  const noise = await render("noise");
  const combined = await render("combined");
  return measureSnrFromThreeRenders(target, noise, combined);
}
