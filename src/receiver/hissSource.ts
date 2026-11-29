/**
 * Hiss_Source (Req 11.3, 11.4, 11.5): seeded, shaped, high-frequency electronic hiss.
 * Pure TypeScript, no DOM, no Web Audio.
 *
 * Physical story: the hiss is electronic noise of the audio stages that follow the detector
 * (transistor and resistor noise in the audio amplifier). It is therefore added AFTER the
 * Detector_Chain and BEFORE `normalizeDetectorOutput` and the Audio_LPF. It does not pass through
 * the RF_Filter or the envelope detector, so it does not scale with the Detector_Efficiency: a
 * detector that delivers less voice (small RC time constant) lowers the voice-to-hiss ratio by
 * 20 log10(eta), and the later normalisation cannot cancel it.
 *
 * Shape: seeded white Gaussian noise through a 4th-order Butterworth high-pass at 3000 Hz and a
 * 4th-order Butterworth low-pass at 10000 Hz (-3 dB band 3000-10000 Hz), so it sits above the
 * voice band (voice and pre-filter edge at 1700 Hz) and the Audio_LPF pass region (1725-2425 Hz)
 * can remove it.
 *
 * Nyquist margin: fs = 48000 Hz, Nyquist 24000 Hz. The highest design edge is 10000 Hz, a margin
 * of 14000 Hz (the 4th-order roll-off is already about -48 dB per decade above the edge).
 *
 * Level: the target RMS is FIXED at -18 dB relative to the voice RMS of the Reference_Envelope
 * (the ideal, eta = 1 envelope) passed through the same Detector_Chain. It is never taken from the
 * actual detector output. See `hissTargetRms`.
 *
 * Determinism: the same (lengthSamples, targetRms, seed) always gives a bit-identical buffer.
 * The shaped buffer is scaled so that its RMS over the whole buffer equals `targetRms`.
 */
import { FS } from "../config/frequencyPlan";
import { designButterworthHighpass, designButterworthLowpass } from "../dsp/sos";
import { generateNoise } from "./noiseSource";
import { detectorChain } from "./rcDetector";
import { applySosFloat64 } from "./snr";

/** Documented seed (Req 11.4). */
export const HISS_SEED = 777;
/** -3 dB band edges (Hz) and Butterworth order of each edge. */
export const HISS_HPF_HZ = 3000;
export const HISS_LPF_HZ = 10000;
export const HISS_ORDER = 4;
/** Hiss RMS relative to the voice RMS of the Reference_Envelope through the Detector_Chain (dB). */
export const HISS_RELATIVE_LEVEL_DB = -18;

/** Linear RMS of `x[start, end)`; 0 for an empty range. */
function rmsOf(x: Float32Array, start = 0, end = x.length): number {
  const s = Math.max(0, start);
  const e = Math.min(x.length, end);
  if (e <= s) return 0;
  let acc = 0;
  for (let i = s; i < e; i++) acc += x[i] * x[i];
  return Math.sqrt(acc / (e - s));
}

/**
 * Seeded shaped hiss of `lengthSamples` samples with RMS exactly `targetRms` (to Float32 rounding).
 * Throws RangeError for a negative or non-integer length, a non-finite seed or a negative or
 * non-finite targetRms. A zero length or zero target gives an all-zero buffer of that length.
 */
export function generateHiss(
  lengthSamples: number,
  targetRms: number,
  seed: number = HISS_SEED,
): Float32Array {
  if (!Number.isInteger(lengthSamples) || lengthSamples < 0) {
    throw new RangeError(`generateHiss: lengthSamples must be an integer >= 0, got ${lengthSamples}`);
  }
  if (!Number.isFinite(targetRms) || targetRms < 0) {
    throw new RangeError(`generateHiss: targetRms must be finite and >= 0, got ${targetRms}`);
  }
  if (!Number.isFinite(seed)) throw new RangeError(`generateHiss: seed must be finite, got ${seed}`);
  if (lengthSamples === 0 || targetRms === 0) return new Float32Array(lengthSamples);

  const white = generateNoise(lengthSamples, seed, 1);
  const shaped = applySosFloat64(
    [
      ...designButterworthHighpass(FS, HISS_HPF_HZ, HISS_ORDER),
      ...designButterworthLowpass(FS, HISS_LPF_HZ, HISS_ORDER),
    ],
    white,
  );
  const current = rmsOf(shaped);
  if (!(current > 0)) return new Float32Array(lengthSamples);
  const g = targetRms / current;
  const out = new Float32Array(lengthSamples);
  for (let i = 0; i < lengthSamples; i++) out[i] = shaped[i] * g;
  return out;
}

/**
 * Fixed hiss RMS for one render: `10^(-18/20)` times the RMS of the Reference_Envelope after the
 * Detector_Chain (the chain's 20 Hz high-pass removes the carrier-amplitude DC, leaving the voice
 * component). `referenceEnvelope` is the ideal envelope A_c (1 + m x[n]) with eta = 1, never the
 * detector output. The RMS is taken over `[windowStart, windowEnd)` (default the whole buffer) so
 * the filter start-up transient can be excluded. Throws RangeError for an empty window.
 */
export function hissTargetRms(
  referenceEnvelope: Float32Array,
  windowStart = 0,
  windowEnd: number = referenceEnvelope.length,
): number {
  const s = Math.max(0, windowStart);
  const e = Math.min(referenceEnvelope.length, windowEnd);
  if (!(e > s)) throw new RangeError("hissTargetRms: empty analysis window");
  const voice = rmsOf(detectorChain(referenceEnvelope), s, e);
  return voice * Math.pow(10, HISS_RELATIVE_LEVEL_DB / 20);
}

/** `generateHiss` at the fixed level derived from the Reference_Envelope (Req 11.5). */
export function generateHissForReference(
  referenceEnvelope: Float32Array,
  seed: number = HISS_SEED,
  windowStart = 0,
  windowEnd: number = referenceEnvelope.length,
): Float32Array {
  return generateHiss(
    referenceEnvelope.length,
    hissTargetRms(referenceEnvelope, windowStart, windowEnd),
    seed,
  );
}
