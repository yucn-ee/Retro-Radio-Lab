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
import {
  bpfSosFor,
  buildSosChain,
  normalizeDetectorOutput,
  renderReceiver,
  type ReceiverTaps,
} from "../audio/receiver";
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
import { sosResponse, type Sos } from "../dsp/sos";
import {
  createReceiverState,
  type ReceiverState,
  type ReceiverStateData,
} from "../state/receiverState";
import {
  classifyOverall,
  classifySelectivity,
  measureAcr,
  measureDir,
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
  /** Design fields peaks and status kept; CoreTest1Result adds details and reasons. */
  coreTest1: CoreTest1Result;
  coreTest2: CoreTest2Result;
  /** Design fields acrA, acrB, dirA, dirB kept; 10.3 adds the rest (see CoreTest3Result). */
  coreTest3: CoreTest3Result;
  /** Design fields kept (A's values); 10.3 adds per-tuning details (see PassbandReport). */
  passband: PassbandReport;
  /** Design fields identical and maxAbsDiff kept; see ReproducibilityReport (10.4). */
  reproducibility: ReproducibilityReport;
  /** Added in 10.4: ISO time of report assembly. */
  generatedAt: string;
  /** Added in 10.4: overall status from Core Tests 1-3 and reproducibility. Investigate flags never affect it. */
  status: MetricStatus;
  /** Added in 10.4: all FAIL reasons, prefixed with the test name. */
  reasons: string[];
  /** Added in 10.4: "design goal not met" entries (Core Test 3). */
  goalNotMet: string[];
  /** Added in 10.4: aggregated non-gating "investigate" flags (design expected-values table). */
  investigate: string[];
  /** Added in 10.4: the Receiver_State snapshot and plan constants this run used. */
  config: ReportConfig;
  /** Added in 10.4: remarks about the report itself. */
  notes: string[];
}

export interface ReportConfig {
  /** The Receiver_State passed to runCoreTests; used for the reproducibility receiver render. */
  receiverState: ReceiverStateData;
  fsHz: number;
  carrierAHz: number;
  carrierBHz: number;
  toneAHz: number;
  toneBHz: number;
  modIndex: number;
  carrierAmplitude: number;
  toneRenderSamples: number;
  analysisWindowStart: number;
  analysisWindowEnd: number;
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

// ---------------------------------------------------------------------------
// Core Test 3: passband, ACR and DIR (task 10.3)
//
// Passband (Req 4.2, 4.3): REPORT only, never gated.
//  - Browser response: IIRFilterNode.getFrequencyResponse of every BPF section
//    on a 5 Hz grid 0..24000 Hz (4801 points); section magnitudes multiply,
//    i.e. their dB values add. Cross-checked with the TypeScript analytic
//    response (sosResponse). Values below 1e-300 are floored to keep dB finite.
//  - -3 dB level: relative to the gain AT bpfCenterHz (the design normalises
//    0 dB at the warped geometric centre, which is within a fraction of a Hz
//    of bpfCenterHz). Level = centreGain - 3.0103 dB (10*log10(2)).
//    Edges are found by walking away from the centre and interpolating
//    linearly between the two grid points around the crossing.
//  - Ripple = max - min of the gain (dB) over grid points in
//    [centre - 2000, centre + 2000] Hz (inclusive).
//  - A side with no -3 dB crossing gives a RangeError (the runner rejects, the
//    page records it as an error).
//
// ACR (Req 4.4, 4.5): measureAcr (steady-state tone renders), cross-checked
// against the analytic H and against the getFrequencyResponse values. A
// difference above 1 dB adds an "investigate" entry (never gates).
//
// DIR (Req 7.1-7.8): four carrier-phase combinations per tuning; all four are
// kept, the gating value per tuning is the minimum. ACR and DIR are different
// quantities and are never merged into one number.
// ---------------------------------------------------------------------------

/** 10*log10(2): the -3 dB point as a power ratio of one half. */
export const HALF_POWER_DB = 10 * Math.log10(2); // 3.0103
export const PASSBAND_GRID_STEP_HZ = 5;
export const PASSBAND_GRID_MAX_HZ = 24000;
/** Ripple is measured over centre +/- this many Hz. */
export const PASSBAND_RIPPLE_HALF_SPAN_HZ = 2000;
/** Differences above this many dB between measured and analytic values are flagged. */
export const CT3_CROSSCHECK_TOLERANCE_DB = 1;
/** DIR below this at any phase is flagged "investigate" (the design goal). */
export const CT3_DIR_INVESTIGATE_DB = 40;
/** Floor for linear magnitudes before conversion to dB. */
const MAG_FLOOR = 1e-300;
/** Grid points whose analytic gain is below this are excluded from the browser-vs-analytic diff. */
const CROSSCHECK_MIN_GAIN_DB = -60;

/** The four (Station A phase, Station B phase) combinations of Req 7.3, in rad. */
export const DIR_PHASE_COMBINATIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0, Math.PI / 2],
  [0.7, 2.1],
  [1.3, 0.4],
];

export interface PassbandMeasurement {
  centerHz: number;
  centerGainDb: number;
  lowHz: number;
  highHz: number;
  widthHz: number;
  rippleDb: number;
}

export interface PassbandTuning extends PassbandMeasurement {
  tuning: "A" | "B";
  /** Same quantities from the TypeScript analytic response (double precision). */
  analytic: PassbandMeasurement;
  /** Max |browser - analytic| in dB over grid points with analytic gain > -60 dB. */
  maxAbsDiffDb: number;
  /** Expected -3 dB edges from the design (centre -/+ 2500 Hz); report only. */
  expectedLowHz: number;
  expectedHighHz: number;
  investigate: string[];
}

/**
 * Design fields widthHz, lowHz, highHz, rippleDb hold the tuned-A browser
 * values (design shape). `tunings` holds A and B with analytic cross-checks.
 */
export interface PassbandReport {
  widthHz: number;
  lowHz: number;
  highHz: number;
  rippleDb: number;
  status: "REPORT";
  tunings: PassbandTuning[];
  notes: string[];
}

function assertGrid(freqHz: ArrayLike<number>, magDb: ArrayLike<number>): void {
  if (freqHz.length !== magDb.length || freqHz.length < 3) {
    throw new RangeError("passband: frequency and gain arrays must have equal length >= 3");
  }
  for (let i = 0; i < freqHz.length; i++) {
    if (!Number.isFinite(freqHz[i]) || !Number.isFinite(magDb[i])) {
      throw new RangeError(`passband: non-finite value at index ${i}`);
    }
    if (i > 0 && !(freqHz[i] > freqHz[i - 1])) {
      throw new RangeError(`passband: frequencies must be strictly increasing (index ${i})`);
    }
  }
}

/** Linear interpolation of the gain at `hz`; RangeError outside the grid. */
function gainAt(freqHz: ArrayLike<number>, magDb: ArrayLike<number>, hz: number): number {
  const last = freqHz.length - 1;
  if (!(hz >= freqHz[0] && hz <= freqHz[last])) {
    throw new RangeError(`passband: ${hz} Hz is outside the grid`);
  }
  let i = 0;
  while (i < last - 1 && freqHz[i + 1] < hz) i++;
  const t = (hz - freqHz[i]) / (freqHz[i + 1] - freqHz[i]);
  return magDb[i] + t * (magDb[i + 1] - magDb[i]);
}

/**
 * Pure passband measurement from a gain response in dB (see section header
 * for the definitions). Edge frequencies are linearly interpolated between
 * the two grid points around the crossing. RangeError for invalid arrays, a
 * centre outside the grid, a ripple span outside the grid, or a side without
 * a -3 dB crossing.
 */
export function passbandFromResponse(
  freqHz: ArrayLike<number>,
  magDb: ArrayLike<number>,
  centerHz: number,
): PassbandMeasurement {
  assertGrid(freqHz, magDb);
  const centerGainDb = gainAt(freqHz, magDb, centerHz);
  const level = centerGainDb - HALF_POWER_DB;
  const n = freqHz.length;
  // Last grid point at or below the centre.
  let ic = 0;
  while (ic + 1 < n && freqHz[ic + 1] <= centerHz) ic++;

  const cross = (i0: number, i1: number): number => {
    // Gain goes from >= level at i0 to < level at i1 (or vice versa).
    const t = (level - magDb[i0]) / (magDb[i1] - magDb[i0]);
    return freqHz[i0] + t * (freqHz[i1] - freqHz[i0]);
  };

  let lowHz = NaN;
  for (let i = ic; i >= 0; i--) {
    if (magDb[i] < level) {
      lowHz = cross(i, i + 1);
      break;
    }
  }
  let highHz = NaN;
  for (let i = Math.min(ic + 1, n - 1); i < n; i++) {
    if (magDb[i] < level) {
      highHz = cross(i - 1, i);
      break;
    }
  }
  if (Number.isNaN(lowHz)) throw new RangeError("passband: no -3 dB crossing below the centre");
  if (Number.isNaN(highHz)) throw new RangeError("passband: no -3 dB crossing above the centre");

  const lo = centerHz - PASSBAND_RIPPLE_HALF_SPAN_HZ;
  const hi = centerHz + PASSBAND_RIPPLE_HALF_SPAN_HZ;
  if (lo < freqHz[0] || hi > freqHz[n - 1]) {
    throw new RangeError("passband: ripple span is outside the grid");
  }
  let mx = -Infinity;
  let mn = Infinity;
  for (let i = 0; i < n; i++) {
    if (freqHz[i] < lo || freqHz[i] > hi) continue;
    if (magDb[i] > mx) mx = magDb[i];
    if (magDb[i] < mn) mn = magDb[i];
  }
  if (!Number.isFinite(mx) || !Number.isFinite(mn)) {
    throw new RangeError("passband: no grid points inside the ripple span");
  }
  return { centerHz, centerGainDb, lowHz, highHz, widthHz: highHz - lowHz, rippleDb: mx - mn };
}

/** Sum of per-section gains in dB (= product of linear magnitudes), floored for finite dB. */
export function combineSectionResponses(sectionMags: ReadonlyArray<ArrayLike<number>>): Float64Array {
  if (sectionMags.length === 0) throw new RangeError("combineSectionResponses: no sections");
  const n = sectionMags[0].length;
  const out = new Float64Array(n);
  for (const mags of sectionMags) {
    if (mags.length !== n) throw new RangeError("combineSectionResponses: length mismatch");
    for (let i = 0; i < n; i++) {
      const m = mags[i];
      if (Number.isNaN(m)) throw new RangeError(`combineSectionResponses: NaN magnitude at ${i}`);
      out[i] += 20 * Math.log10(Math.max(m, MAG_FLOOR));
    }
  }
  return out;
}

/** The 5 Hz frequency grid 0..24000 Hz as Float32Array (exact in float32). */
export function passbandGrid(): Float32Array<ArrayBuffer> {
  const n = Math.round(PASSBAND_GRID_MAX_HZ / PASSBAND_GRID_STEP_HZ) + 1;
  const g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = i * PASSBAND_GRID_STEP_HZ;
  return g;
}

/**
 * Browser gain response in dB of the BPF `sos` on `freqHz`: one IIRFilterNode
 * per section (buildSosChain) on `ctx`, getFrequencyResponse on each section,
 * dB values summed. No render is needed.
 */
export function browserBpfResponseDb(
  ctx: BaseAudioContext,
  sos: Sos,
  freqHz: Float32Array<ArrayBuffer>,
): Float64Array {
  const chain = buildSosChain(ctx, sos);
  const mags: Float32Array[] = [];
  for (const section of chain.sections) {
    const mag = new Float32Array(freqHz.length);
    const phase = new Float32Array(freqHz.length);
    section.getFrequencyResponse(freqHz, mag, phase);
    mags.push(mag);
  }
  return combineSectionResponses(mags);
}

/** Pure assembly of one passband entry from browser and analytic responses. */
export function assemblePassbandTuning(
  tuning: "A" | "B",
  centerHz: number,
  freqHz: ArrayLike<number>,
  browserDb: ArrayLike<number>,
  analyticDb: ArrayLike<number>,
): PassbandTuning {
  const browser = passbandFromResponse(freqHz, browserDb, centerHz);
  const analytic = passbandFromResponse(freqHz, analyticDb, centerHz);
  let maxAbsDiffDb = 0;
  for (let i = 0; i < freqHz.length; i++) {
    if (analyticDb[i] <= CROSSCHECK_MIN_GAIN_DB) continue;
    const d = Math.abs(browserDb[i] - analyticDb[i]);
    if (d > maxAbsDiffDb) maxAbsDiffDb = d;
  }
  const investigate: string[] = [];
  if (maxAbsDiffDb > CT3_CROSSCHECK_TOLERANCE_DB) {
    investigate.push(
      `tuned ${tuning}: browser vs analytic response differ by up to ${fmt(maxAbsDiffDb)} dB (> ${CT3_CROSSCHECK_TOLERANCE_DB} dB)`,
    );
  }
  return {
    tuning,
    ...browser,
    analytic,
    maxAbsDiffDb,
    expectedLowHz: centerHz - 2500,
    expectedHighHz: centerHz + 2500,
    investigate,
  };
}

// ----- ACR / DIR evaluation -------------------------------------------------

export interface SelectivityRow {
  tuning: "A" | "B";
  acrDb: number;
  acrStatus: MetricStatus;
  dirWorstDb: number;
  dirWorstStatus: MetricStatus;
  /** The four DIR values in DIR_PHASE_COMBINATIONS order. */
  dirAllDb: number[];
}

/**
 * Core Test 3 result. Design fields acrA, acrB, dirA, dirB are kept.
 * Added: dirWorstA/B, selectivity (ACR and DIR side by side), acrOverall,
 * dirOverall, status, reasons, goalNotMet, investigate, phases, notes.
 * `status`: FAIL if ACR or DIR overall is FAIL; "PASS (design goal not met)"
 * if either is in the 30..40 dB band; else PASS. ACR and DIR stay separate.
 */
export interface CoreTest3Result {
  acrA: MetricResult;
  acrB: MetricResult;
  dirA: MetricResult[];
  dirB: MetricResult[];
  dirWorstA: MetricResult;
  dirWorstB: MetricResult;
  selectivity: SelectivityRow[];
  acrOverall: MetricStatus;
  dirOverall: MetricStatus;
  status: MetricStatus;
  reasons: string[];
  goalNotMet: string[];
  investigate: string[];
  phases: Array<{ carrierPhaseARad: number; carrierPhaseBRad: number }>;
  notes: string[];
}

function assertFiniteOrInf(label: string, v: number): void {
  if (Number.isNaN(v)) throw new RangeError(`${label} is NaN`);
}

function selectivityMetric(name: string, value: number, note?: string): MetricResult {
  const m: MetricResult = {
    name,
    value,
    unit: "dB",
    threshold: 30,
    goal: 40,
    status: classifySelectivity(value),
  };
  if (note !== undefined) m.note = note;
  return m;
}

/**
 * Pure evaluation of ACR and DIR for both tuning cases (signed dB values).
 * `dirA` / `dirB` need exactly four values in DIR_PHASE_COMBINATIONS order;
 * the gating DIR per case is the minimum. `analyticAcr` is the TypeScript
 * analytic ACR (not a gate); a difference above 1 dB from the measured ACR
 * adds an investigate entry. `responseAcr` (optional) is the ACR from the
 * browser getFrequencyResponse, cross-checked the same way. DIR < 40 dB at
 * any phase adds an investigate entry. NaN or a wrong DIR count: RangeError.
 */
export function evaluateSelectivity(
  acrA: number,
  acrB: number,
  dirA: readonly number[],
  dirB: readonly number[],
  analyticAcr: { A: number; B: number },
  responseAcr?: { A: number; B: number },
): CoreTest3Result {
  const n = DIR_PHASE_COMBINATIONS.length;
  if (dirA.length !== n || dirB.length !== n) {
    throw new RangeError(`evaluateSelectivity: expected ${n} DIR values per tuning`);
  }
  assertFiniteOrInf("acrA", acrA);
  assertFiniteOrInf("acrB", acrB);
  assertFiniteOrInf("analytic ACR A", analyticAcr.A);
  assertFiniteOrInf("analytic ACR B", analyticAcr.B);
  dirA.forEach((v, i) => assertFiniteOrInf(`dirA[${i}]`, v));
  dirB.forEach((v, i) => assertFiniteOrInf(`dirB[${i}]`, v));

  const phaseLabel = (i: number): string => {
    const [pa, pb] = DIR_PHASE_COMBINATIONS[i];
    return `phases (A ${fmt(pa)}, B ${fmt(pb)}) rad`;
  };
  const dirMetrics = (t: "A" | "B", vals: readonly number[]): MetricResult[] =>
    vals.map((v, i) => selectivityMetric(`DIR tuned ${t} ${phaseLabel(i)}`, v));
  const dirMetricsA = dirMetrics("A", dirA);
  const dirMetricsB = dirMetrics("B", dirB);
  const worstA = Math.min(...dirA);
  const worstB = Math.min(...dirB);
  const dirWorstA = selectivityMetric("DIR worst tuned A", worstA, "minimum over the four phase combinations");
  const dirWorstB = selectivityMetric("DIR worst tuned B", worstB, "minimum over the four phase combinations");
  const acrMetricA = selectivityMetric("ACR tuned A", acrA);
  const acrMetricB = selectivityMetric("ACR tuned B", acrB);
  acrMetricA.expectedDb = analyticAcr.A;
  acrMetricB.expectedDb = analyticAcr.B;

  const acrOverall = classifyOverall(acrA, acrB);
  const dirOverall = classifyOverall(worstA, worstB);
  const status: MetricStatus =
    acrOverall === "FAIL" || dirOverall === "FAIL"
      ? "FAIL"
      : acrOverall === "PASS (design goal not met)" || dirOverall === "PASS (design goal not met)"
        ? "PASS (design goal not met)"
        : "PASS";

  const reasons: string[] = [];
  const goalNotMet: string[] = [];
  for (const m of [acrMetricA, acrMetricB, dirWorstA, dirWorstB]) {
    if (m.status === "FAIL") reasons.push(`${m.name} ${fmt(m.value)} dB is below 30 dB`);
    else if (m.status === "PASS (design goal not met)") {
      goalNotMet.push(`${m.name} ${fmt(m.value)} dB is below the 40 dB design goal`);
    }
  }

  const investigate: string[] = [];
  const crossCheck = (label: string, measured: number, ref: number, refName: string): void => {
    if (Math.abs(measured - ref) > CT3_CROSSCHECK_TOLERANCE_DB) {
      investigate.push(
        `${label}: measured ${fmt(measured)} dB differs from ${refName} ${fmt(ref)} dB by more than ${CT3_CROSSCHECK_TOLERANCE_DB} dB`,
      );
    }
  };
  crossCheck("ACR tuned A", acrA, analyticAcr.A, "analytic");
  crossCheck("ACR tuned B", acrB, analyticAcr.B, "analytic");
  if (responseAcr) {
    crossCheck("ACR tuned A", acrA, responseAcr.A, "getFrequencyResponse");
    crossCheck("ACR tuned B", acrB, responseAcr.B, "getFrequencyResponse");
  }
  (["A", "B"] as const).forEach((t) => {
    (t === "A" ? dirA : dirB).forEach((v, i) => {
      if (v < CT3_DIR_INVESTIGATE_DB) {
        investigate.push(`DIR tuned ${t} ${phaseLabel(i)}: ${fmt(v)} dB < ${CT3_DIR_INVESTIGATE_DB} dB`);
      }
    });
  });

  return {
    acrA: acrMetricA,
    acrB: acrMetricB,
    dirA: dirMetricsA,
    dirB: dirMetricsB,
    dirWorstA,
    dirWorstB,
    selectivity: [
      {
        tuning: "A",
        acrDb: acrA,
        acrStatus: acrMetricA.status as MetricStatus,
        dirWorstDb: worstA,
        dirWorstStatus: dirWorstA.status as MetricStatus,
        dirAllDb: [...dirA],
      },
      {
        tuning: "B",
        acrDb: acrB,
        acrStatus: acrMetricB.status as MetricStatus,
        dirWorstDb: worstB,
        dirWorstStatus: dirWorstB.status as MetricStatus,
        dirAllDb: [...dirB],
      },
    ],
    acrOverall,
    dirOverall,
    status,
    reasons,
    goalNotMet,
    investigate,
    phases: DIR_PHASE_COMBINATIONS.map(([a, b]) => ({ carrierPhaseARad: a, carrierPhaseBRad: b })),
    notes: [
      "ACR (tone renders through the BPF) and DIR (both stations through the full receiver) are different quantities and are reported side by side, never merged.",
      "DIR gate per tuning = minimum over the four carrier-phase combinations.",
    ],
  };
}

// ----- runner ---------------------------------------------------------------

/** Pipeline steps used by runCoreTest3; defaults are the real functions. */
export interface CoreTest3Deps {
  renderSynthesis: typeof renderSynthesis;
  renderReceiver: typeof renderReceiver;
  normalize: typeof normalizeDetectorOutput;
  measureAcr: typeof measureAcr;
  measureDir: typeof measureDir;
}

export interface CoreTest3Options {
  /** Passed to every offline render (context factory). */
  render?: RenderOptions;
  /** Context for getFrequencyResponse; defaults to a 128-sample OfflineAudioContext at FS. */
  createResponseContext?: () => BaseAudioContext;
  /** Replaceable pipeline steps (tests). */
  deps?: Partial<CoreTest3Deps>;
}

const CT3_CASES = [
  { tuning: "A" as const, centerHz: CARRIER_A_HZ, desiredHz: CARRIER_A_HZ, interfererHz: CARRIER_B_HZ, desiredTone: TONE_A_HZ, interfererTone: TONE_B_HZ },
  { tuning: "B" as const, centerHz: CARRIER_B_HZ, desiredHz: CARRIER_B_HZ, interfererHz: CARRIER_A_HZ, desiredTone: TONE_B_HZ, interfererTone: TONE_A_HZ },
];

/**
 * Core Test 3 on real renders, awaited in order: passband responses (A, B),
 * then per tuning 2 ACR tone renders and 4 DIR synthesis + receiver renders.
 * Errors (ConfigError, StageError, RangeError) propagate to the caller.
 */
export async function runCoreTest3(
  options: CoreTest3Options = {},
): Promise<{ passband: PassbandReport; coreTest3: CoreTest3Result }> {
  const d: CoreTest3Deps = {
    renderSynthesis,
    renderReceiver,
    normalize: normalizeDetectorOutput,
    measureAcr,
    measureDir,
    ...options.deps,
  };
  const createResponseContext =
    options.createResponseContext ??
    ((): BaseAudioContext => new OfflineAudioContext({ numberOfChannels: 1, length: 128, sampleRate: FS }));

  const grid = passbandGrid();
  const grid64 = Float64Array.from(grid);
  const tunings: PassbandTuning[] = [];
  const responseAcr = { A: NaN, B: NaN };
  const analyticAcr = { A: NaN, B: NaN };
  for (const c of CT3_CASES) {
    const state = createReceiverState({ bpfCenterHz: c.centerHz }).get();
    const sos = bpfSosFor(state);
    const browserDb = browserBpfResponseDb(createResponseContext(), sos, grid);
    const analyticDb = sosResponse(sos, FS, grid64).magDb;
    tunings.push(assemblePassbandTuning(c.tuning, c.centerHz, grid64, browserDb, analyticDb));
    const at = (db: ArrayLike<number>, hz: number): number => db[Math.round(hz / PASSBAND_GRID_STEP_HZ)];
    responseAcr[c.tuning] = at(browserDb, c.desiredHz) - at(browserDb, c.interfererHz);
    analyticAcr[c.tuning] = at(analyticDb, c.desiredHz) - at(analyticDb, c.interfererHz);
  }
  const first = tunings[0];
  const passband: PassbandReport = {
    widthHz: first.widthHz,
    lowHz: first.lowHz,
    highHz: first.highHz,
    rippleDb: first.rippleDb,
    status: "REPORT",
    tunings,
    notes: [
      "-3 dB level is relative to the gain at bpfCenterHz; edges are linearly interpolated on the 5 Hz grid; ripple = max - min gain over centre +/- 2000 Hz.",
      "Report only (Req 4.3), not gated. Design fields hold tuned A; tuned B is in tunings.",
    ],
  };

  const acr = { A: NaN, B: NaN };
  const dir: { A: number[]; B: number[] } = { A: [], B: [] };
  for (const c of CT3_CASES) {
    const state = createReceiverState({ bpfCenterHz: c.centerHz }).get() as ReceiverStateData;
    acr[c.tuning] = await d.measureAcr(c.desiredHz, c.interfererHz, state, options.render);
  }
  for (const c of CT3_CASES) {
    const state = createReceiverState({ bpfCenterHz: c.centerHz }).get();
    for (const [phaseA, phaseB] of DIR_PHASE_COMBINATIONS) {
      const rf = await d.renderSynthesis(
        defaultStations({ A: { carrierPhaseRad: phaseA }, B: { carrierPhaseRad: phaseB } }),
        TONE_RENDER_SAMPLES,
        options.render,
      );
      const taps = await d.renderReceiver(rf, state, options.render);
      const y = d.normalize(taps.hpf, taps.sampleRate);
      dir[c.tuning].push(d.measureDir(y, c.desiredTone, c.interfererTone));
    }
  }
  const coreTest3 = evaluateSelectivity(acr.A, acr.B, dir.A, dir.B, analyticAcr, responseAcr);
  coreTest3.investigate.push(...tunings.flatMap((t) => t.investigate));
  return { passband, coreTest3 };
}

// ---------------------------------------------------------------------------
// Reproducibility check, report assembly and runCoreTests (task 10.4)
//
// Governing spec text (quoted).
//  - Req 10.9: "WHEN the same graph is rendered repeatedly with the same
//    parameters, THE Quality_Verifier SHALL compare the rendered buffers to
//    verify the expectation that renders are reproducible, and SHALL report
//    the result."  (The requirement states no tolerance.)
//  - Design Property 14: "rendering the same graph twice with the same
//    parameters shall give buffers whose maximum absolute difference is at
//    most 1e-7."
// Status rule derived from these two sentences (no other tolerance is used):
//    maxAbsDiff === 0         -> "PASS" (bit-identical)
//    0 < maxAbsDiff <= 1e-7   -> "PASS (within 1e-7 tolerance)"
//    maxAbsDiff > 1e-7        -> "FAIL"
// ---------------------------------------------------------------------------

/** Design Property 14: largest accepted maximum absolute difference between two renders. */
export const REPRO_TOLERANCE = 1e-7;

export type ReproStatus = "PASS" | "PASS (within 1e-7 tolerance)" | "FAIL";

export interface BufferComparison {
  identical: boolean;
  maxAbsDiff: number;
  length: number;
}

/**
 * Compares two equally long buffers sample by sample.
 * RangeError for a length mismatch or any non-finite sample (NaN or
 * +/-Infinity in either buffer): a NaN would silently hide a difference
 * because every comparison with NaN is false.
 */
export function compareBuffers(a: ArrayLike<number>, b: ArrayLike<number>): BufferComparison {
  if (a.length !== b.length) {
    throw new RangeError(`compareBuffers: length mismatch (${a.length} vs ${b.length})`);
  }
  let maxAbsDiff = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError(`compareBuffers: non-finite sample at index ${i}`);
    }
    const d = Math.abs(x - y);
    if (d > maxAbsDiff) maxAbsDiff = d;
  }
  return { identical: maxAbsDiff === 0, maxAbsDiff, length: a.length };
}

/** Status of a maximum absolute difference per the rule above. */
export function reproStatus(maxAbsDiff: number): ReproStatus {
  if (!Number.isFinite(maxAbsDiff) || maxAbsDiff < 0) {
    throw new RangeError("reproStatus: maxAbsDiff must be finite and >= 0");
  }
  if (maxAbsDiff === 0) return "PASS";
  return maxAbsDiff <= REPRO_TOLERANCE ? "PASS (within 1e-7 tolerance)" : "FAIL";
}

export interface ReproducibilityReport {
  /** True iff every compared sample is bit-identical (overall maxAbsDiff === 0). */
  identical: boolean;
  /** Largest absolute difference over all compared samples of all buffers. */
  maxAbsDiff: number;
  status: ReproStatus;
  toleranceUsed: number;
  samplesCompared: number;
  /** Per-buffer results: synthesis, bpf, rectifier, lpf, hpf. */
  buffers: Array<{ name: string } & BufferComparison>;
  rule: string;
}

/** Pure assembly of the reproducibility result from per-buffer comparisons. */
export function assembleReproducibility(
  buffers: Array<{ name: string } & BufferComparison>,
): ReproducibilityReport {
  if (buffers.length === 0) throw new RangeError("assembleReproducibility: no buffers");
  const maxAbsDiff = Math.max(...buffers.map((b) => b.maxAbsDiff));
  return {
    identical: maxAbsDiff === 0,
    maxAbsDiff,
    status: reproStatus(maxAbsDiff),
    toleranceUsed: REPRO_TOLERANCE,
    samplesCompared: buffers.reduce((s, b) => s + b.length, 0),
    buffers,
    rule:
      "Req 10.9 (compare and report) and design Property 14 (max abs difference at most 1e-7): " +
      "PASS if bit-identical, PASS (within 1e-7 tolerance) if 0 < diff <= 1e-7, FAIL otherwise.",
  };
}

/** Inputs of the pure report assembly. */
export interface ReportParts {
  coreTest1: CoreTest1Result;
  coreTest2: CoreTest2Result;
  coreTest3: CoreTest3Result;
  passband: PassbandReport;
  reproducibility: ReproducibilityReport;
  userAgent: string;
  config: ReportConfig;
  generatedAt?: string;
}

/**
 * Pure assembly of the m1-report. Overall status: FAIL if Core Test 1, 2 or 3
 * or the reproducibility check fails; otherwise "PASS (design goal not met)"
 * if Core Test 3 is in the 30..40 dB band; otherwise PASS. The investigate
 * flags are collected from Core Tests 2 and 3 (they cover SINAD < 60 dB,
 * NRE > 1 %, THD > 1 %, ACR differing from analytic by > 1 dB, DIR < 40 dB)
 * and never change the status.
 *
 * JSON note: JSON.stringify turns NaN and +/-Infinity into null. The report
 * object keeps them as numbers; the page text and any copied JSON show null.
 */
export function assembleReport(parts: ReportParts): CoreTestReport {
  const { coreTest1: c1, coreTest2: c2, coreTest3: c3, reproducibility: rep } = parts;
  const reasons: string[] = [
    ...c1.reasons.map((r) => `Core Test 1: ${r}`),
    ...c2.reasons.map((r) => `Core Test 2: ${r}`),
    ...c3.reasons.map((r) => `Core Test 3: ${r}`),
  ];
  if (rep.status === "FAIL") {
    reasons.push(
      `Reproducibility: max abs difference ${rep.maxAbsDiff} exceeds ${REPRO_TOLERANCE}`,
    );
  }
  const failed = c1.status === "FAIL" || c2.status === "FAIL" || c3.status === "FAIL" || rep.status === "FAIL";
  const status: MetricStatus = failed
    ? "FAIL"
    : c3.status === "PASS (design goal not met)"
      ? "PASS (design goal not met)"
      : "PASS";
  const investigate = [
    ...c2.investigate.map((s) => `Core Test 2 Station A: ${s}`),
    ...c2.stationBInvestigate.map((s) => `Core Test 2 Station B diagnostic: ${s}`),
    ...c3.investigate.map((s) => `Core Test 3: ${s}`),
  ];
  return {
    type: "m1-report",
    sampleRateOffline: 48000,
    sampleRatePlayback: null,
    userAgent: parts.userAgent,
    coreTest1: c1,
    coreTest2: c2,
    coreTest3: c3,
    passband: parts.passband,
    reproducibility: rep,
    generatedAt: parts.generatedAt ?? new Date().toISOString(),
    status,
    reasons,
    goalNotMet: [...c3.goalNotMet],
    investigate,
    config: parts.config,
    notes: [
      "Core tests render offline only and play no audio, so sampleRatePlayback is null here; the playback sample rate is recorded by the Play buttons.",
      "Core Tests 2 and 3 use their own fixed tunings (A and B). The Receiver_State in config is used for the reproducibility receiver render.",
      "Investigate flags are non-gating. Overall status comes from Core Tests 1-3 and the reproducibility check only.",
      "JSON.stringify turns NaN and +/-Infinity into null; the logged object keeps the numbers.",
    ],
  };
}

/** Steps used by runCoreTests; defaults are the real functions. */
export interface RunCoreTestsDeps {
  renderSynthesis: typeof renderSynthesis;
  renderReceiver: typeof renderReceiver;
  coreTest1: (rf: AudioBuffer) => CoreTest1Result;
  runCoreTest2: typeof runCoreTest2;
  runCoreTest3: typeof runCoreTest3;
  /** Receives the finished report exactly once. Default: console.info("[m1-report]", report). */
  log: (report: CoreTestReport) => void;
  userAgent: () => string;
}

export interface RunCoreTestsOptions {
  /** Passed to every offline render (context factory). */
  render?: RenderOptions;
  deps?: Partial<RunCoreTestsDeps>;
}

/**
 * Runs Core Tests 1-3 and the reproducibility check, logs one "m1-report"
 * object with console.info and returns it. Every render is awaited in order
 * (Req 10.5-10.7), never in parallel:
 *   1. synthesis render for Core Test 1
 *   2. Core Test 2 (its own renders)
 *   3. Core Test 3 (its own renders)
 *   4. reproducibility: synthesis x2, then receiver (state.get()) x2 on the first synthesis buffer
 * A rejected render propagates as the original error (StageError names the
 * stage); nothing is logged in that case. Core Tests 2 and 3 use fixed
 * tunings A and B; `state` is recorded in the report and used for step 4.
 */
export async function runCoreTests(
  state: ReceiverState,
  options: RunCoreTestsOptions = {},
): Promise<CoreTestReport> {
  const d: RunCoreTestsDeps = {
    renderSynthesis,
    renderReceiver,
    coreTest1,
    runCoreTest2,
    runCoreTest3,
    log: (r) => console.info("[m1-report]", r),
    userAgent: () => (typeof navigator !== "undefined" ? navigator.userAgent : "unknown"),
    ...options.deps,
  };
  const render = options.render;
  const snapshot = state.get();

  const rf1 = await d.renderSynthesis(defaultStations(), TONE_RENDER_SAMPLES, render);
  const ct1 = d.coreTest1(rf1);
  const ct2 = await d.runCoreTest2(render);
  const ct3 = await d.runCoreTest3({ render });

  const synthA = await d.renderSynthesis(defaultStations(), TONE_RENDER_SAMPLES, render);
  const synthB = await d.renderSynthesis(defaultStations(), TONE_RENDER_SAMPLES, render);
  const tapsA = await d.renderReceiver(synthA, snapshot, render);
  const tapsB = await d.renderReceiver(synthA, snapshot, render);
  const names = ["bpf", "rectifier", "lpf", "hpf"] as const;
  const reproducibility = assembleReproducibility([
    { name: "synthesis", ...compareBuffers(synthA.getChannelData(0), synthB.getChannelData(0)) },
    ...names.map((n) => ({
      name: n,
      ...compareBuffers(tapsA[n as keyof ReceiverTaps] as Float32Array, tapsB[n as keyof ReceiverTaps] as Float32Array),
    })),
  ]);

  const report = assembleReport({
    coreTest1: ct1,
    coreTest2: ct2,
    coreTest3: ct3.coreTest3,
    passband: ct3.passband,
    reproducibility,
    userAgent: d.userAgent(),
    config: {
      receiverState: { ...snapshot },
      fsHz: FS,
      carrierAHz: CARRIER_A_HZ,
      carrierBHz: CARRIER_B_HZ,
      toneAHz: TONE_A_HZ,
      toneBHz: TONE_B_HZ,
      modIndex: MOD_INDEX,
      carrierAmplitude: CARRIER_AMPLITUDE,
      toneRenderSamples: TONE_RENDER_SAMPLES,
      analysisWindowStart: ANALYSIS_WINDOW_START,
      analysisWindowEnd: ANALYSIS_WINDOW_END,
    },
  });
  d.log(report);
  return report;
}
