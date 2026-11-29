/**
 * Audio_LPF (Task E, Req 11.1, 11.2, 11.11): 8th-order Butterworth low-pass applied to the
 * post-detector audio (after hiss injection and normalisation).
 *
 * Reuses `designButterworthLowpass` (same design as the Milestone 1 speech pre-filter). The design
 * depends only on the cutoff: it is independent of `detectorTauUs` and of the RC_Detector.
 * Frequencies are post-detector audio Hz at 48 kHz, not scaled RF.
 *
 * Pure TypeScript: no DOM, no Web Audio, no import from `src/game-preview/*`.
 */
import { FS } from "../config/frequencyPlan";
import { designButterworthLowpass, sosResponse, type Sos } from "../dsp/sos";
import { STATE_RANGES } from "./state";

/** Butterworth order of the Audio_LPF (4 cookbook sections). */
export const AUDIO_LPF_ORDER = 8;

function assertCutoff(cutoffHz: number): void {
  const { min, max } = STATE_RANGES.audioLpfCutoffHz;
  if (!Number.isFinite(cutoffHz) || cutoffHz < min || cutoffHz > max) {
    throw new RangeError(`audio low-pass cutoff must be finite and in [${min}, ${max}] Hz, got ${cutoffHz}`);
  }
}

/** 8th-order Butterworth low-pass, -3 dB at `cutoffHz` (range [1200, 6000] Hz). Throws RangeError outside it. */
export function audioLpfSos(cutoffHz: number): Sos {
  assertCutoff(cutoffHz);
  return designButterworthLowpass(FS, cutoffHz, AUDIO_LPF_ORDER);
}

/** Analytic magnitude response (dB) of the Audio_LPF at `freqsHz` (audio Hz). */
export function audioLpfResponse(
  cutoffHz: number,
  freqsHz: Float64Array,
): { freqHz: Float64Array; magDb: Float64Array } {
  const { magDb } = sosResponse(audioLpfSos(cutoffHz), FS, freqsHz);
  return { freqHz: freqsHz, magDb };
}
