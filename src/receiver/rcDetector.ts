/**
 * RC_Detector and Detector_Chain (Req 10.1, 10.2, 10.4, 10.19). Pure TypeScript, no DOM, no Web Audio.
 *
 * `rcDetect` is a half-wave diode-RC peak detector. Recurrence order (Technical_Review §9):
 * the capacitor decays first, then the diode compares the input with the decayed value:
 *
 *   dec = h[n-1] * d;  h[n] = x[n] > dec ? x[n] : dec;  d = exp(-1 / (tauUs * 1e-6 * fs))
 *
 * `detectorChain` is the Milestone 1 post-detector filtering (2500 Hz LPF 4th order, then 20 Hz HPF
 * 2nd order), using the Milestone 1 constants so the judged chain cannot drift from Milestone 1.
 * Wired into the render pipeline in `detectorMode = "rc"` by `detectorStage.ts` / `renderPipeline.ts` (task 13.4).
 */
import { StageError } from "../audio/offline";
import {
  DETECTOR_HPF_HZ,
  DETECTOR_HPF_ORDER,
  DETECTOR_LPF_HZ,
  DETECTOR_LPF_ORDER,
} from "../audio/receiver";
import { FS } from "../config/frequencyPlan";
import { designButterworthHighpass, designButterworthLowpass } from "../dsp/sos";
import { applySosFloat64 } from "./snr";

/** Legal RC time-constant range in microseconds (Req 10.4). */
export const RC_TAU_MIN_US = 20;
export const RC_TAU_MAX_US = 2000;

function assertTau(tauUs: number): void {
  if (!Number.isFinite(tauUs) || tauUs < RC_TAU_MIN_US || tauUs > RC_TAU_MAX_US) {
    throw new RangeError(
      `rcDetect: tauUs must be a finite number in [${RC_TAU_MIN_US}, ${RC_TAU_MAX_US}], got ${tauUs}`,
    );
  }
}

function assertFs(fs: number): void {
  if (!Number.isFinite(fs) || fs <= 0) {
    throw new RangeError(`rcDetect: fs must be a finite number > 0, got ${fs}`);
  }
}

/** Per-sample capacitor decay factor d = exp(-1 / (tauUs * 1e-6 * fs)). Throws RangeError out of range. */
export function rcDecayFactor(tauUs: number, fs: number): number {
  assertTau(tauUs);
  assertFs(fs);
  return Math.exp(-1 / (tauUs * 1e-6 * fs));
}

/**
 * Half-wave diode-RC peak detector. Returns a new Float32Array of the same length; the state is
 * kept in double precision. Throws StageError("detector") on a non-finite input sample and
 * RangeError for tau outside [20, 2000] us or an invalid fs.
 */
export function rcDetect(x: Float32Array, tauUs: number, fs: number = FS): Float32Array {
  const d = rcDecayFactor(tauUs, fs);
  const y = new Float32Array(x.length);
  let h = 0;
  for (let n = 0; n < x.length; n++) {
    const v = x[n];
    if (!Number.isFinite(v)) {
      throw new StageError("detector", undefined, `non-finite input sample at index ${n}`);
    }
    const dec = h * d; // the capacitor decays during the sample, then the diode compares
    h = v > dec ? v : dec;
    y[n] = h;
  }
  return y;
}

/**
 * Detector_Chain: LPF (DETECTOR_LPF_HZ, order DETECTOR_LPF_ORDER) then HPF (DETECTOR_HPF_HZ,
 * order DETECTOR_HPF_ORDER) at FS, in double precision. Throws StageError("detector") on a
 * non-finite input sample.
 */
export function detectorChain(y: Float32Array): Float32Array {
  for (let n = 0; n < y.length; n++) {
    if (!Number.isFinite(y[n])) {
      throw new StageError("detector", undefined, `non-finite input sample at index ${n}`);
    }
  }
  const lpf = designButterworthLowpass(FS, DETECTOR_LPF_HZ, DETECTOR_LPF_ORDER);
  const hpf = designButterworthHighpass(FS, DETECTOR_HPF_HZ, DETECTOR_HPF_ORDER);
  return applySosFloat64([...lpf, ...hpf], y);
}
