/**
 * Task E audio stage (task 14.3; Req 11.5-11.10, 11.13). Pure TypeScript: no DOM, no Web Audio.
 *
 * Order after the Detector_Chain (rc mode only):
 *   Detector_Chain output + Hiss_Source -> normalizeDetectorOutput -> Audio_LPF
 *
 * The hiss is injected BEFORE the normalisation (so a low Detector_Efficiency lowers the
 * voice-to-hiss ratio, Req 11.5) and the Audio_LPF comes last, so `pre` (normalised, before the
 * low-pass) and `post` (after it) are the unfiltered and filtered audio of the same render.
 *
 * Measured Task E numbers (all computed by running the shipped `audioLpfSos` through
 * `applySosFloat64`, never from a constant):
 *   - `hissReductionDb`: `10 log10(P_in / P_out)` of the injected hiss over the judged window
 *     4800..28799. A power ratio, independent of the hiss level and of the detector.
 *   - `voiceLossDb1000` / `voiceLossDb1700`: `-20 log10` of the steady-state amplitude ratio of a
 *     unit sine at 1000 / 1700 Hz through the same filter over the same window (clamped at 0).
 */
import { normalizeDetectorOutput } from "../audio/receiver";
import { ANALYSIS_WINDOW_END, ANALYSIS_WINDOW_START, FS } from "../config/frequencyPlan";
import { audioLpfSos } from "./audioLpf";
import { HISS_SEED, generateHiss, generateHissForReference } from "./hissSource";
import { applySosFloat64 } from "./snr";

/** Judged window of the Task E metrics: 4800..28799 (100 ms to 600 ms). */
export const AUDIO_WINDOW_START = ANALYSIS_WINDOW_START;
export const AUDIO_WINDOW_END = ANALYSIS_WINDOW_END + 1;

/** Provisional (now measured, Technical_Review §10) Task E thresholds, dB. */
export const TASK_E_MIN_HISS_REDUCTION_DB = 20;
export const TASK_E_MAX_VOICE_LOSS_DB = 3;

export interface AudioStageResult {
  /** Normalised audio after hiss injection, before the Audio_LPF. */
  pre: Float32Array;
  /** `pre` through the Audio_LPF: the final audio of the render. */
  post: Float32Array;
  /** Cutoff that was applied, Hz. */
  cutoffHz: number;
  /** True when a Hiss_Source was injected (needs a Reference_Envelope; false off-band). */
  hissInjected: boolean;
  hissReductionDb: number;
  voiceLossDb1000: number;
  voiceLossDb1700: number;
}

function windowPowerOf(x: ArrayLike<number>, s = AUDIO_WINDOW_START, e = AUDIO_WINDOW_END): number {
  let acc = 0;
  const end = Math.min(e, x.length);
  for (let i = s; i < end; i++) acc += x[i] * x[i];
  return acc / Math.max(1, end - s);
}

/** `10 log10(P_in / P_out)` of `signal` through `sos` over the judged window. Throws on a silent output. */
function powerReductionDb(sos: ReturnType<typeof audioLpfSos>, signal: Float32Array): number {
  const out = applySosFloat64(sos, signal);
  const pOut = windowPowerOf(out);
  const pIn = windowPowerOf(signal);
  if (!(pIn > 0) || !(pOut > 0)) throw new RangeError("audio stage: silent signal in the Task E measurement window");
  return 10 * Math.log10(pIn / pOut);
}

function sine(hz: number, length: number): Float32Array {
  const x = new Float32Array(length);
  const w = (2 * Math.PI * hz) / FS;
  for (let i = 0; i < length; i++) x[i] = Math.sin(w * i);
  return x;
}

/**
 * Voice-band loss at `hz`, dB (>= 0): a unit sine through the Audio_LPF, power ratio over the judged
 * window. The 8th-order Butterworth has no pass-band gain above 0 dB, so negative values are numerical
 * noise and are clamped to 0.
 */
export function voiceLossDb(cutoffHz: number, hz: number, length: number = FS): number {
  return Math.max(0, powerReductionDb(audioLpfSos(cutoffHz), sine(hz, length)));
}

/** Hiss reduction, dB: the Hiss_Source shape (seed 777) through the Audio_LPF. */
export function hissReductionDbFor(cutoffHz: number, hiss?: Float32Array): number {
  return powerReductionDb(audioLpfSos(cutoffHz), hiss ?? generateHiss(FS, 1, HISS_SEED));
}

/**
 * Hiss injection, normalisation and Audio_LPF for one rc-mode render.
 * `post` is the Detector_Chain output; `reference` is the Reference_Envelope after the RF_Filter's
 * envelope response (before the Detector_Chain; `null` when there is none, for example off-band: no
 * hiss is injected then). The hiss is generated with the same analysis window as the judged one.
 * Throws RangeError for a cutoff outside [1200, 6000] Hz and StageError("normalize") from the
 * normalisation.
 */
export function runAudioStage(
  chainOutput: Float32Array,
  reference: Float32Array | null,
  cutoffHz: number,
): AudioStageResult {
  const sos = audioLpfSos(cutoffHz); // validates the cutoff first
  const hiss =
    reference === null
      ? null
      : generateHissForReference(reference, HISS_SEED, AUDIO_WINDOW_START, AUDIO_WINDOW_END);
  let mixed = chainOutput;
  if (hiss !== null) {
    mixed = new Float32Array(chainOutput.length);
    for (let i = 0; i < mixed.length; i++) mixed[i] = chainOutput[i] + hiss[i];
  }
  const pre = normalizeDetectorOutput(mixed, FS);
  const post = applySosFloat64(sos, pre);
  return {
    pre,
    post,
    cutoffHz,
    hissInjected: hiss !== null,
    hissReductionDb: hissReductionDbFor(cutoffHz, hiss ?? undefined),
    voiceLossDb1000: voiceLossDb(cutoffHz, 1000),
    voiceLossDb1700: voiceLossDb(cutoffHz, 1700),
  };
}
