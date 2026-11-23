/**
 * Core Tests for the Milestone 1 receiver (task 10).
 *
 * This file currently holds the report types and Core Test 1 (task 10.1:
 * carrier and sideband peaks of the composite RF buffer). Core Tests 2 and 3,
 * `runCoreTests` and the `m1-report` console object come with 10.2-10.4.
 *
 * OPEN SPEC-WORDING ITEM (for the developer): Requirement 2.6 and task 10.1
 * say "all five peak checks", but criteria 2.2-2.5 list SIX frequencies
 * (8000, 7000, 9000, 16000, 14600, 17400 Hz). By developer instruction this
 * implementation checks and gates on ALL SIX peaks. requirements.md and
 * tasks.md are intentionally not edited here.
 */
import { assertFinite } from "../audio/offline";
import {
  ANALYSIS_WINDOW_START,
  CARRIER_AMPLITUDE,
  FS,
  MOD_INDEX,
  STATIONS,
  sidebandsHz,
} from "../config/frequencyPlan";
import { fftHann } from "../dsp/fft";
import type { MetricStatus } from "./metrics";

// ---------------------------------------------------------------------------
// Report types (design "Data Models"). Only coreTest1 is produced by 10.1.
// ---------------------------------------------------------------------------

export interface MetricResult {
  name: string;
  value: number;
  unit: "dB" | "%" | "ms" | "Hz";
  threshold: number | null;
  goal: number | null;
  status: MetricStatus | "REPORT";
}

export interface CoreTestReport {
  type: "m1-report";
  sampleRateOffline: 48000;
  sampleRatePlayback: number | null;
  userAgent: string;
  coreTest1: { peaks: MetricResult[]; status: "PASS" | "FAIL" };
  coreTest2: {
    sinad: MetricResult;
    nre: MetricResult;
    thd: MetricResult;
    delayMs: number;
    stationB: MetricResult[];
  };
  coreTest3: {
    acrA: MetricResult;
    acrB: MetricResult;
    dirA: MetricResult[];
    dirB: MetricResult[];
  };
  passband: { widthHz: number; lowHz: number; highHz: number; rippleDb: number };
  reproducibility: { identical: boolean; maxAbsDiff: number };
}

// ---------------------------------------------------------------------------
// Core Test 1
// ---------------------------------------------------------------------------

/** Peak search half-width around each expected frequency (Req 2.2-2.5). */
export const PEAK_TOLERANCE_HZ = 10;
/** A peak must be strictly above this level in dBFS. */
export const PEAK_FLOOR_DBFS = -60;
/** FFT length: 2.93 Hz resolution (Req 2.1 needs <= 5.86 Hz). */
export const CT1_FFT_N = 16384;
/**
 * First sample of the FFT block. Chosen to match the MC-1 analysis window
 * start (100 ms) so every check looks at the same part of the buffer.
 * 4800 + 16384 = 21184 <= 48000 (1 s tone render).
 */
export const CT1_FFT_START = ANALYSIS_WINDOW_START;

/** Expected levels in dBFS, derived from the plan: report-only, not gated. */
export const EXPECTED_CARRIER_DBFS = 20 * Math.log10(CARRIER_AMPLITUDE); // -12.04
export const EXPECTED_SIDEBAND_DBFS = 20 * Math.log10((CARRIER_AMPLITUDE * MOD_INDEX) / 2); // -20.0

export interface ExpectedPeak {
  hz: number;
  kind: "carrier" | "sideband";
  station: "A" | "B";
  /** Report-only expected level in dBFS. */
  expectedLevelDbfs: number;
}

/** Order as reported: for each station lower sideband, carrier, upper sideband. */
export const EXPECTED_PEAKS: readonly ExpectedPeak[] = STATIONS.flatMap((s) => {
  const [lsb, usb] = sidebandsHz(s);
  return [
    { hz: lsb, kind: "sideband" as const, station: s.id, expectedLevelDbfs: EXPECTED_SIDEBAND_DBFS },
    { hz: s.carrierHz, kind: "carrier" as const, station: s.id, expectedLevelDbfs: EXPECTED_CARRIER_DBFS },
    { hz: usb, kind: "sideband" as const, station: s.id, expectedLevelDbfs: EXPECTED_SIDEBAND_DBFS },
  ];
});

export interface PeakDetail {
  expectedHz: number;
  kind: "carrier" | "sideband";
  station: "A" | "B";
  found: boolean;
  /** Parabolic-interpolated frequency; NaN when not found. */
  measuredHz: number;
  /** measuredHz - expectedHz; NaN when not found. */
  offsetHz: number;
  /** Parabolic-interpolated level in dBFS; NaN when not found. */
  levelDbfs: number;
  /** Report-only expected level; not part of the gate. */
  expectedLevelDbfs: number;
  pass: boolean;
  reasons: string[];
}

export interface CoreTest1Result {
  peaks: MetricResult[];
  details: PeakDetail[];
  status: "PASS" | "FAIL";
  reasons: string[];
}

export interface SpectrumLike {
  freqHz: Float64Array;
  dbfs: Float64Array;
}

/**
 * Finds the highest local maximum within +/-PEAK_TOLERANCE_HZ of `expectedHz`
 * (bin centre frequencies). Bin k is a local maximum when
 * dbfs[k] >= dbfs[k-1] and dbfs[k] > dbfs[k+1], with neighbours read from the
 * whole spectrum (not only the window). The asymmetric test makes a flat
 * plateau yield exactly one maximum (its last bin). A bin with a non-finite
 * level is never a maximum. Returns null when none exists.
 */
function findPeak(
  spec: SpectrumLike,
  expectedHz: number,
): { hz: number; levelDbfs: number } | null {
  const { freqHz, dbfs } = spec;
  const last = freqHz.length - 1;
  let best = -1;
  for (let k = 1; k < last; k++) {
    if (Math.abs(freqHz[k] - expectedHz) > PEAK_TOLERANCE_HZ) continue;
    const b = dbfs[k];
    if (!Number.isFinite(b)) continue;
    if (b >= dbfs[k - 1] && b > dbfs[k + 1] && (best < 0 || b > dbfs[best])) best = k;
  }
  if (best < 0) return null;
  // Parabolic interpolation on the dB values at best-1, best, best+1.
  const a = dbfs[best - 1];
  const b = dbfs[best];
  const c = dbfs[best + 1];
  const denom = a - 2 * b + c;
  let p = 0;
  if (Number.isFinite(a) && Number.isFinite(c) && Number.isFinite(denom) && denom !== 0) {
    p = (0.5 * (a - c)) / denom;
  }
  const df = freqHz[1] - freqHz[0];
  return { hz: freqHz[best] + p * df, levelDbfs: b - 0.25 * (a - c) * p };
}

function fmt(x: number): string {
  return Number.isFinite(x) ? x.toFixed(3) : String(x);
}

/**
 * Pure Core Test 1 on a one-sided dBFS spectrum. A peak passes iff it is
 * found, |measuredHz - expectedHz| <= 10 Hz and levelDbfs > -60 dBFS.
 * The test passes only if ALL SIX peaks pass (see the open spec-wording item
 * at the top of this file). Not-found peaks report NaN value (JSON: null).
 */
export function coreTest1FromSpectrum(
  spec: SpectrumLike,
  expected: readonly ExpectedPeak[] = EXPECTED_PEAKS,
): CoreTest1Result {
  if (spec.freqHz.length !== spec.dbfs.length || spec.freqHz.length < 4) {
    throw new RangeError("coreTest1: spectrum arrays must have equal length >= 4");
  }
  const peaks: MetricResult[] = [];
  const details: PeakDetail[] = [];
  const reasons: string[] = [];
  for (const e of expected) {
    const found = findPeak(spec, e.hz);
    const measuredHz = found ? found.hz : NaN;
    const levelDbfs = found ? found.levelDbfs : NaN;
    const offsetHz = found ? measuredHz - e.hz : NaN;
    const freqOk = found !== null && Math.abs(offsetHz) <= PEAK_TOLERANCE_HZ;
    const levelOk = found !== null && levelDbfs > PEAK_FLOOR_DBFS;
    const why: string[] = [];
    if (!found) {
      why.push(`no local maximum within +/-${PEAK_TOLERANCE_HZ} Hz of ${e.hz} Hz`);
    } else {
      if (!freqOk) why.push(`offset ${fmt(offsetHz)} Hz exceeds +/-${PEAK_TOLERANCE_HZ} Hz`);
      if (!levelOk) why.push(`level ${fmt(levelDbfs)} dBFS is not above ${PEAK_FLOOR_DBFS} dBFS`);
    }
    peaks.push({
      name: `peak ${e.hz} Hz frequency`,
      value: measuredHz,
      unit: "Hz",
      threshold: PEAK_TOLERANCE_HZ, // tolerance around the expected frequency
      goal: null,
      status: freqOk ? "PASS" : "FAIL",
    });
    peaks.push({
      name: `peak ${e.hz} Hz level`,
      value: levelDbfs,
      unit: "dB", // dBFS
      threshold: PEAK_FLOOR_DBFS,
      goal: null,
      status: levelOk ? "PASS" : "FAIL",
    });
    const pass = freqOk && levelOk;
    details.push({
      expectedHz: e.hz,
      kind: e.kind,
      station: e.station,
      found: found !== null,
      measuredHz,
      offsetHz,
      levelDbfs,
      expectedLevelDbfs: e.expectedLevelDbfs,
      pass,
      reasons: why,
    });
    if (!pass) reasons.push(`peak ${e.hz} Hz: ${why.join("; ")}`);
  }
  return {
    peaks,
    details,
    status: details.every((d) => d.pass) ? "PASS" : "FAIL",
    reasons,
  };
}

export interface RfBufferLike {
  sampleRate: number;
  length: number;
  getChannelData(channel: number): Float32Array;
}

/**
 * Core Test 1 on a composite RF buffer: Hann FFT (N = 16384) of samples
 * [CT1_FFT_START, CT1_FFT_START + N), then the pure peak check.
 * A bare Float32Array is assumed to be at FS. Throws RangeError for a sample
 * rate other than 48000 Hz or a buffer shorter than start + N.
 */
export function coreTest1(rf: RfBufferLike | Float32Array): CoreTest1Result {
  let data: Float32Array;
  if (rf instanceof Float32Array) {
    data = rf;
  } else {
    if (rf.sampleRate !== FS) {
      throw new RangeError(`coreTest1: sample rate must be ${FS} Hz, got ${rf.sampleRate}`);
    }
    data = rf.getChannelData(0);
  }
  const need = CT1_FFT_START + CT1_FFT_N;
  if (data.length < need) {
    throw new RangeError(`coreTest1: buffer has ${data.length} samples, need at least ${need}`);
  }
  const block = data.subarray(CT1_FFT_START, need);
  assertFinite("coreTest1", block);
  return coreTest1FromSpectrum(fftHann(block, CT1_FFT_N));
}
