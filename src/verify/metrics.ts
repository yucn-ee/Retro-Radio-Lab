/**
 * Audio-quality metrics for the Milestone 1 receiver output (Task 9.2).
 *
 * MC-4 analysis choice: coherent rectangular analysis (no window function)
 * over samples ANALYSIS_WINDOW_START..ANALYSIS_WINDOW_END inclusive
 * (N = 24000 samples, 2 Hz bins at fs = 48 kHz). The window mean is removed
 * first. Only the needed bins are computed with the direct DFT in
 * `src/dsp/dft.ts`. Bin power is P[k] = |X[k]|^2, unnormalised; every metric
 * is a ratio, so it is independent of the signal gain.
 *
 * The mean-removed window is held in a Float32Array (dftBins takes float32).
 * The mean itself is computed in float64. Float32 rounding of the copy is
 * about 1e-7 relative and is far below any threshold used by the spec.
 *
 * Samples outside the window are never read or validated.
 */
import { assertFinite } from "../audio/offline";
import {
  ANALYSIS_WINDOW_END,
  ANALYSIS_WINDOW_LENGTH,
  ANALYSIS_WINDOW_START,
  FS,
  NYQUIST_HZ,
} from "../config/frequencyPlan";
import { dftBins } from "../dsp/dft";

/** SINAD band edges in Hz (Requirements glossary: 20 Hz - 2500 Hz). */
const BAND_LO_HZ = 20;
const BAND_HI_HZ = 2500;
/** NRE integer lag search half-range in samples (+/-5 ms at 48 kHz). */
const MAX_LAG = 240;

const N = ANALYSIS_WINDOW_LENGTH;

/**
 * Validates inputs and returns the mean-removed analysis window and the
 * fundamental bin k0 = toneHz * N / FS (must be an integer: coherent).
 * Throws RangeError for a short buffer, a bad toneHz, a non-coherent tone
 * or a silent window; StageError("metrics") for NaN/Infinity in the window.
 */
function prepare(y: Float32Array, toneHz: number): { w: Float32Array; k0: number } {
  if (!Number.isFinite(toneHz) || toneHz <= 0) {
    throw new RangeError(`metrics: toneHz must be finite and > 0, got ${toneHz}`);
  }
  if (y.length < ANALYSIS_WINDOW_END + 1) {
    throw new RangeError(
      `metrics: buffer has ${y.length} samples, need at least ${ANALYSIS_WINDOW_END + 1}`,
    );
  }
  const k0 = (toneHz * N) / FS;
  if (!Number.isInteger(k0)) {
    throw new RangeError(
      `metrics: toneHz ${toneHz} is not coherent with the ${N}-sample window (k0 = ${k0})`,
    );
  }
  const raw = y.subarray(ANALYSIS_WINDOW_START, ANALYSIS_WINDOW_END + 1);
  assertFinite("metrics", raw);
  let sum = 0;
  for (let i = 0; i < N; i++) sum += raw[i];
  const mean = sum / N;
  const w = new Float32Array(N);
  let peak = 0;
  for (let i = 0; i < N; i++) {
    w[i] = raw[i] - mean;
    peak = Math.max(peak, Math.abs(w[i]));
  }
  if (peak === 0) {
    throw new RangeError("metrics: silent window");
  }
  return { w, k0 };
}

/** Sum of |X[k]|^2 over the 3 bins k-1..k+1. */
function threeBinPower(w: Float32Array, k: number): number {
  const { re, im } = dftBins(w, 0, N, [k - 1, k, k + 1]);
  let p = 0;
  for (let i = 0; i < 3; i++) p += re[i] * re[i] + im[i] * im[i];
  return p;
}

/**
 * SINAD in dB = 10*log10(P_fund / (P_band - P_fund)).
 * P_fund = bins k0-1..k0+1; P_band = bins ceil(20*N/FS)..floor(2500*N/FS)
 * = 10..1250. Everything else in the band (noise, distortion, residual
 * carrier leakage) counts as "other". If P_band - P_fund <= 0 the result is
 * +Infinity (no other power at all); no floor or threshold is invented.
 * RangeError if the fundamental bins do not lie inside the band.
 */
export function measureSinad(y: Float32Array, toneHz: number): number {
  const { w, k0 } = prepare(y, toneHz);
  const kLo = Math.ceil((BAND_LO_HZ * N) / FS);
  const kHi = Math.floor((BAND_HI_HZ * N) / FS);
  if (k0 - 1 < kLo || k0 + 1 > kHi) {
    throw new RangeError(
      `metrics: fundamental bins ${k0 - 1}..${k0 + 1} are outside the band bins ${kLo}..${kHi}`,
    );
  }
  const bins: number[] = [];
  for (let k = kLo; k <= kHi; k++) bins.push(k);
  const { re, im } = dftBins(w, 0, N, bins);
  let pBand = 0;
  let pFund = 0;
  for (let i = 0; i < bins.length; i++) {
    const p = re[i] * re[i] + im[i] * im[i];
    pBand += p;
    if (Math.abs(bins[i] - k0) <= 1) pFund += p;
  }
  const pOther = pBand - pFund;
  if (pOther <= 0) return Infinity;
  return 10 * Math.log10(pFund / pOther);
}

/**
 * THD in percent = 100 * sqrt(P(2nd harmonic) / P_fund), an amplitude ratio.
 * Choice: the design says "2 kHz bins"; the 2nd harmonic uses the same 3-bin
 * region as the fundamental (k2-1..k2+1 with k2 = 2*k0), so both sides are
 * summed identically. The spec defines THD for the 1000 Hz tone (harmonic at
 * 2000 Hz, the only harmonic inside the 0-2000 Hz baseband). For other tones
 * (e.g. 1400 Hz, harmonic 2800 Hz, outside the baseband and outside the SINAD
 * band) it is computed the same way and is informational only. Requires
 * 2*toneHz < Nyquist.
 */
export function measureThd(y: Float32Array, toneHz: number): number {
  const { w, k0 } = prepare(y, toneHz);
  const k2 = 2 * k0;
  if (!(2 * toneHz < NYQUIST_HZ) || k2 + 1 >= N) {
    throw new RangeError(`metrics: 2nd harmonic of ${toneHz} Hz is not below Nyquist`);
  }
  const pFund = threeBinPower(w, k0);
  const pHarm = threeBinPower(w, k2);
  return 100 * Math.sqrt(pHarm / pFund);
}

/**
 * Noise-and-residual error (NRE) after delay alignment and a least-squares
 * gain fit. The reference is the baseband tone x_ref_d[n] = sin(2*pi*f*(n-d)/FS)
 * (the modulator starts at t = 0 with phase 0).
 *
 * 1. y0 = window minus its mean.
 * 2. Integer lag search over L in [-240, +240]: C(L) = sum y0[n]*sin(w*(n-L)),
 *    w = 2*pi*f/FS, n absolute sample index. Computed exactly via
 *    C(L) = cos(wL)*S - sin(wL)*Cc with S = sum y0*sin(wn), Cc = sum y0*cos(wn)
 *    (same value, one pass over the window). Positive correlation is chosen
 *    because the gain is positive. For a pure tone C(L) is periodic, so the
 *    maximum is ambiguous by whole periods; the delay is reported modulo the
 *    tone period.
 * 3. Parabolic refinement with c-, c0, c+ at L-1, L, L+1:
 *    d = L + 0.5*(c- - c+)/(c- - 2*c0 + c+); d = L if the denominator is 0.
 * 4. x = x_ref_d over the window with its mean removed (DC removed), then
 *    g = sum(y0*x)/sum(x*x) and
 *    NRE % = 100*sqrt(sum((y0 - g*x)^2) / sum((g*x)^2)).
 * 5. delayMs = (d mod P)/FS*1000 with P = FS/toneHz samples, mathematical
 *    modulo into [0, P).
 *
 * Throws RangeError("NRE: non-positive gain fit") if g <= 0 or sum(x*x) = 0;
 * this should not happen with the positive-correlation search.
 */
export function measureNre(
  y: Float32Array,
  toneHz: number,
): { nrePct: number; delayMs: number } {
  const { w: y0 } = prepare(y, toneHz);
  const omega = (2 * Math.PI * toneHz) / FS;

  let s = 0;
  let c = 0;
  for (let i = 0; i < N; i++) {
    const n = ANALYSIS_WINDOW_START + i;
    s += y0[i] * Math.sin(omega * n);
    c += y0[i] * Math.cos(omega * n);
  }
  const corr = (lag: number): number =>
    Math.cos(omega * lag) * s - Math.sin(omega * lag) * c;

  let bestL = -MAX_LAG;
  let best = -Infinity;
  for (let lag = -MAX_LAG; lag <= MAX_LAG; lag++) {
    const v = corr(lag);
    if (v > best) {
      best = v;
      bestL = lag;
    }
  }
  const cm = corr(bestL - 1);
  const cp = corr(bestL + 1);
  const den = cm - 2 * best + cp;
  const d = den === 0 ? bestL : bestL + (0.5 * (cm - cp)) / den;

  const x = new Float64Array(N);
  let xMean = 0;
  for (let i = 0; i < N; i++) {
    x[i] = Math.sin(omega * (ANALYSIS_WINDOW_START + i - d));
    xMean += x[i];
  }
  xMean /= N;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < N; i++) {
    x[i] -= xMean;
    sxx += x[i] * x[i];
    sxy += y0[i] * x[i];
  }
  if (sxx === 0) throw new RangeError("NRE: non-positive gain fit");
  const g = sxy / sxx;
  if (!(g > 0)) throw new RangeError("NRE: non-positive gain fit");

  let err = 0;
  let sig = 0;
  for (let i = 0; i < N; i++) {
    const r = y0[i] - g * x[i];
    err += r * r;
    sig += g * x[i] * (g * x[i]);
  }
  const period = FS / toneHz;
  const dMod = ((d % period) + period) % period;
  return { nrePct: 100 * Math.sqrt(err / sig), delayMs: (dMod / FS) * 1000 };
}
