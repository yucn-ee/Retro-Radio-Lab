/**
 * Fixed teaching examples for the notebook, computed with the shipped DSP functions.
 * These are NOT the player's measurements: they use one fixed input (documented below) and are
 * never published to the analyzer or the Task Monitor. Results are cached after first use.
 *
 * Teaching RF input (16384 samples at 48 kHz):
 *   Station A: 8 kHz carrier, amplitude 0.25, m 0.8, 1 kHz test tone (the wanted station)
 *   Station B: 16 kHz carrier, amplitude 0.25, m 0.8, 1.4 kHz whistle (adjacent interference)
 *   Noise_Source: seed NOISE_SEED, sigma NOISE_SIGMA (the receiver's own noise)
 */
import { CARRIER_A_HZ, CARRIER_AMPLITUDE, CARRIER_B_HZ, FS, MOD_INDEX, TONE_A_HZ, TONE_B_HZ } from "../config/frequencyPlan";
import { fftHann } from "../dsp/fft";
import { sosResponse } from "../dsp/sos";
import {
  NOISE_SEED, NOISE_SIGMA, applySosFloat64, bpfSosForSetting, generateNoise, rcDetect,
  type RfBandwidthSetting,
} from "../receiver";

export const TEACH_N = 16384;
export const TEACH_FFT = 8192;
// Same carriers, tones, amplitude and depth as the receiver's default stations.
export const TEACH_A = { hz: CARRIER_A_HZ, amp: CARRIER_AMPLITUDE, m: MOD_INDEX, tone: TONE_A_HZ } as const;
export const TEACH_B = { hz: CARRIER_B_HZ, amp: CARRIER_AMPLITUDE, m: MOD_INDEX, tone: TONE_B_HZ } as const;
const A = TEACH_A;
const B = TEACH_B;

export interface Spectrum { freqHz: Float64Array; dbfs: Float64Array }

let input: Float32Array | null = null;
function teachingRf(): Float32Array {
  if (input) return input;
  const x = generateNoise(TEACH_N, NOISE_SEED, NOISE_SIGMA);
  for (let i = 0; i < TEACH_N; i++) {
    const t = i / FS;
    x[i] += A.amp * (1 + A.m * Math.sin(2 * Math.PI * A.tone * t)) * Math.sin(2 * Math.PI * A.hz * t)
      + B.amp * (1 + B.m * Math.sin(2 * Math.PI * B.tone * t)) * Math.sin(2 * Math.PI * B.hz * t);
  }
  return (input = x);
}

/** Spectrum of the last TEACH_FFT samples (after any filter start-up). */
function tailSpectrum(x: Float32Array): Spectrum {
  return fftHann(x.subarray(x.length - TEACH_FFT), TEACH_FFT);
}

let inputSpectrum: Spectrum | null = null;
export function teachingInputSpectrum(): Spectrum {
  return (inputSpectrum ??= tailSpectrum(teachingRf()));
}

/** Median bin level (dBFS) of a spectrum up to `maxHz`: the measured noise floor of the teaching input. */
export function medianDbfs(s: Spectrum, maxHz = 24000): number {
  const v: number[] = [];
  for (let k = 1; k < s.freqHz.length && s.freqHz[k] <= maxHz; k++) if (Number.isFinite(s.dbfs[k])) v.push(s.dbfs[k]);
  v.sort((a, b) => a - b);
  return v[Math.floor(v.length / 2)];
}

const filtered = new Map<RfBandwidthSetting, { spectrum: Spectrum; edgesHz: [number, number] }>();
/** Same input through the shipped RF_Filter tuned to Station A (8 kHz), plus its measured -3 dB edges. */
export function teachingFilteredSpectrum(setting: RfBandwidthSetting) {
  const hit = filtered.get(setting);
  if (hit) return hit;
  const sos = bpfSosForSetting(A.hz, setting);
  const spectrum = tailSpectrum(applySosFloat64(sos, teachingRf()));
  const grid = Float64Array.from({ length: 1201 }, (_, i) => i * 20);
  const { magDb } = sosResponse(sos, FS, grid);
  let peak = -Infinity;
  for (const v of magDb) peak = Math.max(peak, v);
  let lo = 0, hi = 0;
  for (let i = 0; i < grid.length; i++) if (magDb[i] >= peak - 3) { if (!lo) lo = grid[i]; hi = grid[i]; }
  const result = { spectrum, edgesHz: [lo, hi] as [number, number] };
  filtered.set(setting, result);
  return result;
}

/** RC detector teaching case: single-tone AM, fc 8 kHz, m 0.8, fm 500 Hz, amplitude 1. */
export const RC_TEACH = { carrierHz: 8000, toneHz: 500, m: 0.8, windowMs: 4, settleMs: 6 } as const;
/** Diagonal-clipping limit for this case: tau <= sqrt(1 - m^2) / (2 pi fm m). */
export const RC_TEACH_TAU_LIMIT_US = 1e6 * Math.sqrt(1 - RC_TEACH.m ** 2) / (2 * Math.PI * RC_TEACH.toneHz * RC_TEACH.m);

export function rcTeachingTrace(tauUs: number) {
  const settle = Math.round(RC_TEACH.settleMs * FS / 1000);
  const n = settle + Math.round(RC_TEACH.windowMs * FS / 1000);
  const rf = new Float32Array(n);
  const envelope = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / FS;
    envelope[i] = 1 + RC_TEACH.m * Math.cos(2 * Math.PI * RC_TEACH.toneHz * t);
    rf[i] = envelope[i] * Math.cos(2 * Math.PI * RC_TEACH.carrierHz * t);
  }
  const out = rcDetect(rf, tauUs, FS);
  return { rf: rf.subarray(settle), envelope: envelope.subarray(settle), detector: out.subarray(settle) };
}
