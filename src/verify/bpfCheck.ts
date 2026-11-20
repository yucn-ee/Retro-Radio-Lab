/**
 * Pure summary/pass-fail logic for the temporary BPF console check
 * (task 6.1). No audio or DOM here. No ACR or response thresholds: the
 * check only confirms a finite, non-silent output of the expected shape.
 */
import { FS } from "../config/frequencyPlan";
import type { BufferLike } from "./synthesisCheck";

const EXPECTED_LENGTH = FS;

export interface BpfSummary {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  /** max |x| over finite samples of channel 0 */
  peak: number;
  /** peak / rfPeak, for information only (NaN when rfPeak is 0) */
  peakRatio: number;
  finite: boolean;
  firstNonFiniteIndex: number | null;
  pass: boolean;
  reasons: string[];
}

export function summarizeBpf(buf: BufferLike, rfPeak: number): BpfSummary {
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
  if (!(peak > 0)) reasons.push("output is silent (peak is 0)");

  return {
    sampleRate,
    length,
    numberOfChannels,
    peak,
    peakRatio: rfPeak > 0 ? peak / rfPeak : Number.NaN,
    finite,
    firstNonFiniteIndex,
    pass: reasons.length === 0,
    reasons,
  };
}
