/**
 * Pure summary/pass-fail logic for the temporary synthesis console check
 * (task 5.3). No audio, DOM or FFT here; spectrum checks belong to task 10.1.
 */
import { FS } from "../config/frequencyPlan";

/** Design bound of the composite peak: sum of A_c * (1 + m) = 0.9. */
export const PEAK_LIMIT = 0.9;

/**
 * Allowed excess over PEAK_LIMIT. The 0.9 bound is exact in the design, but
 * the rendered samples are float32, so rounding may exceed it slightly.
 */
export const PEAK_TOLERANCE = 1e-6;

/** Expected render length: 1 s at FS (TONE_RENDER_SAMPLES). */
const EXPECTED_LENGTH = FS;

export interface BufferLike {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

export interface SynthesisSummary {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  /** max |x| over finite samples of channel 0 */
  peak: number;
  /** true when every sample of channel 0 is finite */
  finite: boolean;
  firstNonFiniteIndex: number | null;
  pass: boolean;
  reasons: string[];
}

export function summarizeSynthesis(buf: BufferLike): SynthesisSummary {
  const { sampleRate, length, numberOfChannels } = buf;
  const data = numberOfChannels > 0 ? buf.getChannelData(0) : new Float32Array(0);

  let peak = 0;
  let firstNonFiniteIndex: number | null = null;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (!Number.isFinite(v)) {
      if (firstNonFiniteIndex === null) firstNonFiniteIndex = i;
      continue;
    }
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  const finite = firstNonFiniteIndex === null;

  const reasons: string[] = [];
  if (sampleRate !== FS) reasons.push(`sampleRate is ${sampleRate}, expected ${FS}`);
  if (length !== EXPECTED_LENGTH) reasons.push(`length is ${length}, expected ${EXPECTED_LENGTH}`);
  if (numberOfChannels !== 1) reasons.push(`numberOfChannels is ${numberOfChannels}, expected 1`);
  if (!finite) reasons.push(`non-finite sample at index ${firstNonFiniteIndex}`);
  if (peak > PEAK_LIMIT + PEAK_TOLERANCE) {
    reasons.push(`peak ${peak} exceeds ${PEAK_LIMIT} + ${PEAK_TOLERANCE}`);
  }

  return {
    sampleRate,
    length,
    numberOfChannels,
    peak,
    finite,
    firstNonFiniteIndex,
    pass: reasons.length === 0,
    reasons,
  };
}
