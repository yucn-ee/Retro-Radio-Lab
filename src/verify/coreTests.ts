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
import { assertFinite, type RenderOptions } from "../audio/offline";
import { normalizeDetectorOutput, renderReceiver } from "../audio/receiver";
import { TONE_RENDER_SAMPLES, defaultStations, renderSynthesis } from "../audio/synthesis";
import {
  ANALYSIS_WINDOW_END,
  ANALYSIS_WINDOW_LENGTH,
  ANALYSIS_WINDOW_START,
  CARRIER_AMPLITUDE,
  CARRIER_A_HZ,
  CARRIER_B_HZ,
  FS,
  MOD_INDEX,
  STATIONS,
  TONE_A_HZ,
  TONE_B_HZ,
  sidebandsHz,
} from "../config/frequencyPlan";
import { dftBins } from "../dsp/dft";
import { fftHann } from "../dsp/fft";
import { createReceiverState } from "../state/receiverState";
import {
  measureNre,
  measureSinad,
  measureThd,
  toneAmplitude,
  type MetricStatus,
} from "./metrics";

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
  /** Added in 10.2: free-text remark (e.g. the Station B THD limitation). */
  note?: string;
  /** Added in 10.2: report-only analytic expectation (never gated). */
  expectedDb?: number;
}

/**
 * Core Test 2 result (task 10.2). The design fields sinad, nre, thd, delayMs
 * and stationB are kept. Added fields: dominantFrequency, status, reasons,
 * investigate, stationBInvestigate, stationBAsymmetry, notes.
 * `stationB` holds the Station B diagnostic MetricResults (all REPORT):
 * sinad, nre, thd, delay, dominant frequency, LSB gain, USB gain, asymmetry.
 */
export interface CoreTest2Result {
  sinad: MetricResult;
  nre: MetricResult;
  thd: MetricResult;
  delayMs: number;
  stationB: MetricResult[];
  dominantFrequency: MetricResult;
  /** PASS iff Station A sinad, nre, thd and dominantFrequency all PASS. */
  status: "PASS" | "FAIL";
  reasons: string[];
  /** Non-gating "investigate" flags for Station A (SINAD < 60 dB, NRE > 1 %, THD > 1 %). */
  investigate: string[];
  /** Same flags for the Station B diagnostic. */
  stationBInvestigate: string[];
  stationBAsymmetry: SidebandAsymmetry;
  notes: string[];
}

export interface CoreTestReport {
  type: "m1-report";
  sampleRateOffline: 48000;
  sampleRatePlayback: number | null;
  userAgent: string;
  coreTest1: { peaks: MetricResult[]; status: "PASS" | "FAIL" };
  coreTest2: CoreTest2Result;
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

// ---------------------------------------------------------------------------
// Core Test 2: recovery quality (task 10.2)
//
// x_ref isolation: the receiver functions (renderSynthesis, renderReceiver,
// normalizeDetectorOutput) never receive x_ref or the baseband. Only the
// harness side (measureNre in metrics.ts) regenerates sin(2*pi*f*n/FS)
// internally to align and compare the detector output.
// ---------------------------------------------------------------------------

/** Gate thresholds for Station A (Req 6.1-6.3, "at least" / "at most": inclusive). */
export const CT2_SINAD_MIN_DB = 30;
export const CT2_NRE_MAX_PCT = 5;
export const CT2_THD_MAX_PCT = 5;
/** Non-gating "investigate" levels from the design. */
export const CT2_INVESTIGATE_SINAD_DB = 60;
export const CT2_INVESTIGATE_NRE_PCT = 1;
export const CT2_INVESTIGATE_THD_PCT = 1;

/** Dominant-frequency search band: bins 10..1250 = 20..2500 Hz (2 Hz bins). */
const DOM_BIN_LO = 10;
const DOM_BIN_HI = 1250;

/** Station B analytic sideband gains of the tuned-B BPF (design, report only). */
export const EXPECTED_LSB_GAIN_DB = -0.079;
export const EXPECTED_USB_GAIN_DB = -0.01;
export const EXPECTED_ASYMMETRY_DB = EXPECTED_USB_GAIN_DB - EXPECTED_LSB_GAIN_DB; // +0.069

export const STATION_B_THD_NOTE =
  "2nd harmonic 2800 Hz is outside the 20-2500 Hz SINAD band; SINAD does not include it; THD is informational.";

export interface RecoveryEvaluation {
  sinad: MetricResult;
  nre: MetricResult;
  thd: MetricResult;
  delay: MetricResult;
  dominantFrequency: MetricResult;
  /** Gated: PASS/FAIL of the four checks. Not gated: always "REPORT". */
  status: "PASS" | "FAIL" | "REPORT";
  /** Whether all four checks would pass (informational when not gated). */
  wouldPass: boolean;
  reasons: string[];
  investigate: string[];
}

/**
 * Pure recovery-quality evaluation of a detector output `y` carrying `toneHz`.
 * Metrics come from metrics.ts (window 4800..28799, mean removed, coherent).
 * Gated (Station A): SINAD >= 30 dB, NRE <= 5 %, THD <= 5 % and the dominant
 * component in 20-2500 Hz must be the tone bin. Not gated (Station B): all
 * statuses are "REPORT"; `wouldPass` still tells what the gate would say.
 *
 * Dominant frequency: coherent DFT bins 10..1250 (20..2500 Hz) of the
 * mean-removed window; the bin with the largest power wins (first on ties),
 * reported as k * FS / N. This is an exact-bin FFT peak detection.
 * Errors from metrics.ts (RangeError, StageError("metrics")) propagate.
 */
export function evaluateRecovery(
  y: Float32Array,
  toneHz: number,
  opts: { gated: boolean },
): RecoveryEvaluation {
  const sinadDb = measureSinad(y, toneHz);
  const { nrePct, delayMs } = measureNre(y, toneHz);
  const thdPct = measureThd(y, toneHz);

  // Mean-removed window (same preparation as metrics.ts; validated above).
  const N = ANALYSIS_WINDOW_LENGTH;
  const raw = y.subarray(ANALYSIS_WINDOW_START, ANALYSIS_WINDOW_END + 1);
  let sum = 0;
  for (let i = 0; i < N; i++) sum += raw[i];
  const mean = sum / N;
  const w = new Float32Array(N);
  for (let i = 0; i < N; i++) w[i] = raw[i] - mean;
  const bins: number[] = [];
  for (let k = DOM_BIN_LO; k <= DOM_BIN_HI; k++) bins.push(k);
  const { re, im } = dftBins(w, 0, N, bins);
  let bestIdx = 0;
  let bestP = -1;
  for (let i = 0; i < bins.length; i++) {
    const p = re[i] * re[i] + im[i] * im[i];
    if (p > bestP) {
      bestP = p;
      bestIdx = i;
    }
  }
  const domHz = (bins[bestIdx] * FS) / N;
  const toneBin = (toneHz * N) / FS;

  const sinadOk = sinadDb >= CT2_SINAD_MIN_DB;
  const nreOk = nrePct <= CT2_NRE_MAX_PCT;
  const thdOk = thdPct <= CT2_THD_MAX_PCT;
  const domOk = bins[bestIdx] === toneBin;
  const wouldPass = sinadOk && nreOk && thdOk && domOk;

  const reasons: string[] = [];
  if (!sinadOk) reasons.push(`SINAD ${fmt(sinadDb)} dB is below ${CT2_SINAD_MIN_DB} dB`);
  if (!nreOk) reasons.push(`NRE ${fmt(nrePct)} % is above ${CT2_NRE_MAX_PCT} %`);
  if (!thdOk) reasons.push(`THD ${fmt(thdPct)} % is above ${CT2_THD_MAX_PCT} %`);
  if (!domOk) reasons.push(`dominant frequency ${domHz} Hz is not ${toneHz} Hz`);

  const investigate: string[] = [];
  if (sinadDb < CT2_INVESTIGATE_SINAD_DB) {
    investigate.push(`SINAD ${fmt(sinadDb)} dB < ${CT2_INVESTIGATE_SINAD_DB} dB`);
  }
  if (nrePct > CT2_INVESTIGATE_NRE_PCT) {
    investigate.push(`NRE ${fmt(nrePct)} % > ${CT2_INVESTIGATE_NRE_PCT} %`);
  }
  if (thdPct > CT2_INVESTIGATE_THD_PCT) {
    investigate.push(`THD ${fmt(thdPct)} % > ${CT2_INVESTIGATE_THD_PCT} %`);
  }

  const gate = (ok: boolean): MetricResult["status"] =>
    opts.gated ? (ok ? "PASS" : "FAIL") : "REPORT";
  return {
    sinad: {
      name: "SINAD",
      value: sinadDb,
      unit: "dB",
      threshold: CT2_SINAD_MIN_DB,
      goal: null,
      status: gate(sinadOk),
    },
    nre: {
      name: "NRE",
      value: nrePct,
      unit: "%",
      threshold: CT2_NRE_MAX_PCT,
      goal: null,
      status: gate(nreOk),
    },
    thd: {
      name: "THD",
      value: thdPct,
      unit: "%",
      threshold: CT2_THD_MAX_PCT,
      goal: null,
      status: gate(thdOk),
    },
    delay: {
      name: "delay",
      value: delayMs,
      unit: "ms",
      threshold: null,
      goal: null,
      status: "REPORT",
    },
    dominantFrequency: {
      name: "dominant frequency",
      value: domHz,
      unit: "Hz",
      threshold: toneHz,
      goal: null,
      status: gate(domOk),
    },
    status: opts.gated ? (wouldPass ? "PASS" : "FAIL") : "REPORT",
    wouldPass,
    reasons,
    investigate,
  };
}

export interface SidebandAsymmetry {
  /** 20*log10(A_bpf(14600) / A_rf(14600)). */
  gainLsbDb: number;
  /** 20*log10(A_bpf(17400) / A_rf(17400)). */
  gainUsbDb: number;
  /** gainUsbDb - gainLsbDb (signed: positive means USB gain is higher). */
  asymmetryDb: number;
}

function gainDb(aIn: number, aOut: number, label: string): number {
  if (!Number.isFinite(aIn) || !Number.isFinite(aOut) || !(aIn > 0) || !(aOut > 0)) {
    throw new RangeError(`asymmetry: ${label} amplitudes must be finite and > 0`);
  }
  return 20 * Math.log10(aOut / aIn);
}

/**
 * Pure helper: LSB/USB gains from input and BPF-output sideband amplitudes.
 * asymmetryDb = gainUsbDb - gainLsbDb (signed). RangeError for amplitudes
 * that are not finite and > 0.
 */
export function sidebandAsymmetry(
  rfLsb: number,
  bpfLsb: number,
  rfUsb: number,
  bpfUsb: number,
): SidebandAsymmetry {
  const gainLsbDb = gainDb(rfLsb, bpfLsb, "LSB");
  const gainUsbDb = gainDb(rfUsb, bpfUsb, "USB");
  return { gainLsbDb, gainUsbDb, asymmetryDb: gainUsbDb - gainLsbDb };
}

function asymmetryResults(a: SidebandAsymmetry): MetricResult[] {
  const mk = (name: string, value: number, expectedDb: number): MetricResult => ({
    name,
    value,
    unit: "dB",
    threshold: null,
    goal: null,
    status: "REPORT",
    expectedDb,
  });
  return [
    mk("LSB gain 14600 Hz", a.gainLsbDb, EXPECTED_LSB_GAIN_DB),
    mk("USB gain 17400 Hz", a.gainUsbDb, EXPECTED_USB_GAIN_DB),
    mk("USB-LSB asymmetry", a.asymmetryDb, EXPECTED_ASYMMETRY_DB),
  ];
}

/**
 * Core Test 2 on two real renders (awaited in order). Station A only through
 * the tuned-A receiver (gated); Station B only through the tuned-B receiver
 * (diagnostic, not gated). Errors (ConfigError, StageError, RangeError)
 * propagate to the caller. No reference signal is passed into the receiver.
 */
export async function runCoreTest2(options?: RenderOptions): Promise<CoreTest2Result> {
  // Station A.
  const rfA = await renderSynthesis(
    defaultStations({ B: { enabled: false } }),
    TONE_RENDER_SAMPLES,
    options,
  );
  const tapsA = await renderReceiver(
    rfA,
    createReceiverState({ bpfCenterHz: CARRIER_A_HZ }).get(),
    options,
  );
  const yA = normalizeDetectorOutput(tapsA.hpf, tapsA.sampleRate);
  const evalA = evaluateRecovery(yA, TONE_A_HZ, { gated: true });

  // Station B diagnostic.
  const rfB = await renderSynthesis(
    defaultStations({ A: { enabled: false } }),
    TONE_RENDER_SAMPLES,
    options,
  );
  const tapsB = await renderReceiver(
    rfB,
    createReceiverState({ bpfCenterHz: CARRIER_B_HZ }).get(),
    options,
  );
  const yB = normalizeDetectorOutput(tapsB.hpf, tapsB.sampleRate);
  const evalB = evaluateRecovery(yB, TONE_B_HZ, { gated: false });
  const rfBData = rfB.getChannelData(0);
  const asym = sidebandAsymmetry(
    toneAmplitude(rfBData, 14600),
    toneAmplitude(tapsB.bpf, 14600),
    toneAmplitude(rfBData, 17400),
    toneAmplitude(tapsB.bpf, 17400),
  );
  return assembleCoreTest2(evalA, evalB, asym);
}

/** Pure assembly of the Core Test 2 result from the two evaluations. */
export function assembleCoreTest2(
  evalA: RecoveryEvaluation,
  evalB: RecoveryEvaluation,
  asym: SidebandAsymmetry,
): CoreTest2Result {
  const bThd: MetricResult = { ...evalB.thd, note: STATION_B_THD_NOTE };
  const gatedOk = [evalA.sinad, evalA.nre, evalA.thd, evalA.dominantFrequency].every(
    (m) => m.status === "PASS",
  );
  return {
    sinad: evalA.sinad,
    nre: evalA.nre,
    thd: evalA.thd,
    delayMs: evalA.delay.value,
    stationB: [
      { ...evalB.sinad, name: "Station B SINAD" },
      { ...evalB.nre, name: "Station B NRE" },
      { ...bThd, name: "Station B THD" },
      { ...evalB.delay, name: "Station B delay" },
      { ...evalB.dominantFrequency, name: "Station B dominant frequency" },
      ...asymmetryResults(asym),
    ],
    dominantFrequency: evalA.dominantFrequency,
    status: gatedOk ? "PASS" : "FAIL",
    reasons: evalA.reasons,
    investigate: evalA.investigate,
    stationBInvestigate: evalB.investigate,
    stationBAsymmetry: asym,
    notes: [STATION_B_THD_NOTE],
  };
}
