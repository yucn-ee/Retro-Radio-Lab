/**
 * Receiver_State: the single source of truth for tuning parameters (Req 3.5).
 * Both views and the DSP chain read from this object; no other module keeps
 * tuning values.
 */
import {
  BPF_DEFAULT_BANDWIDTH_HZ,
  CARRIER_A_HZ,
  NYQUIST_HZ,
  bpfEdgesHz,
} from "../config/frequencyPlan";

export interface ReceiverStateData {
  /** Band-pass center in Hz, [0, 24000]. */
  bpfCenterHz: number;
  /** -3 dB bandwidth in Hz, > 0. */
  bpfBandwidthHz: number;
  /** Butterworth band-pass sections, integer in [1, 8]. */
  bpfSections: number;
  /** Linear output gain, [0, 1]. */
  outputGain: number;
}

export interface ReceiverState {
  get(): Readonly<ReceiverStateData>;
  /** Throws RangeError on an invalid merged state; state stays unchanged. */
  set(patch: Partial<ReceiverStateData>): void;
  /** Returns an unsubscribe function. */
  subscribe(fn: (s: Readonly<ReceiverStateData>) => void): () => void;
}

export const RECEIVER_STATE_DEFAULTS: Readonly<ReceiverStateData> = Object.freeze({
  bpfCenterHz: CARRIER_A_HZ,
  bpfBandwidthHz: BPF_DEFAULT_BANDWIDTH_HZ,
  bpfSections: 4,
  outputGain: 1,
});

function validate(s: ReceiverStateData): void {
  const { bpfCenterHz, bpfBandwidthHz, bpfSections, outputGain } = s;
  if (!Number.isFinite(bpfCenterHz) || bpfCenterHz < 0 || bpfCenterHz > NYQUIST_HZ) {
    throw new RangeError(`bpfCenterHz must be finite and in [0, ${NYQUIST_HZ}], got ${bpfCenterHz}`);
  }
  if (!Number.isFinite(bpfBandwidthHz) || bpfBandwidthHz <= 0) {
    throw new RangeError(`bpfBandwidthHz must be finite and > 0, got ${bpfBandwidthHz}`);
  }
  const [f1, f2] = bpfEdgesHz(bpfCenterHz, bpfBandwidthHz);
  if (!(f1 > 0 && f1 < f2 && f2 < NYQUIST_HZ)) {
    throw new RangeError(
      `band-pass edges must satisfy 0 < f1 < f2 < ${NYQUIST_HZ}, got f1=${f1}, f2=${f2}`,
    );
  }
  if (!Number.isInteger(bpfSections) || bpfSections < 1 || bpfSections > 8) {
    throw new RangeError(`bpfSections must be an integer in [1, 8], got ${bpfSections}`);
  }
  if (!Number.isFinite(outputGain) || outputGain < 0 || outputGain > 1) {
    throw new RangeError(`outputGain must be finite and in [0, 1], got ${outputGain}`);
  }
}

const STATE_KEYS = ["bpfCenterHz", "bpfBandwidthHz", "bpfSections", "outputGain"] as const;

/** Builds a candidate from the known keys only; unknown patch keys are ignored. */
function merge(base: Readonly<ReceiverStateData>, patch: Partial<ReceiverStateData>): ReceiverStateData {
  const out: ReceiverStateData = { ...base };
  for (const key of STATE_KEYS) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) {
      out[key] = patch[key] as number;
    }
  }
  return out;
}

export function createReceiverState(init?: Partial<ReceiverStateData>): ReceiverState {
  let current: Readonly<ReceiverStateData> = Object.freeze({ ...RECEIVER_STATE_DEFAULTS });
  if (init) {
    const candidate = merge(current, init);
    validate(candidate);
    current = Object.freeze(candidate);
  }
  const subscribers = new Set<(s: Readonly<ReceiverStateData>) => void>();

  return {
    get: () => current,
    set(patch) {
      const candidate = merge(current, patch);
      validate(candidate);
      current = Object.freeze(candidate);
      for (const fn of [...subscribers]) fn(current);
    },
    subscribe(fn) {
      subscribers.add(fn);
      return () => {
        subscribers.delete(fn);
      };
    },
  };
}
