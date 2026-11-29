/**
 * Task_Evaluators A to E (Req 12.1-12.7, 12.9, 12.10, 12.13) and the Task B / Task C reception
 * metrics `levelLossDb1000`, `fidelity1700Db`, `fidelityDeltaDb` (task 15.1).
 *
 * Evaluators are pure functions of measured numbers. They never read a control knob such as
 * `rfBandwidthSetting` or `antennaAngleDeg` (Req 12.9, 21.1). A `null` (or non-finite) input is
 * never guessed: the result is `NOT_YET` with a reason key ending in `.unavailable`.
 *
 * Result convention (`TaskResult` from `dataInterface.ts`):
 *   PASS    -> `reasonKey` is "" and `metrics` holds the measured inputs.
 *   NOT_YET -> `reasonKey` names the failing metric and `metrics.shortfall` is how far that metric is
 *              from its threshold, in the metric's own unit (dB, or the ratio for Task D). The
 *              measured inputs are included under their names.
 *
 * Pure TypeScript: no DOM, no Web Audio, no import from `src/game-preview/*`.
 */
import { DETECTOR_HPF_HZ, DETECTOR_HPF_ORDER, DETECTOR_LPF_HZ, DETECTOR_LPF_ORDER } from "../audio/receiver";
import { FS } from "../config/frequencyPlan";
import { designButterworthHighpass, designButterworthLowpass } from "../dsp/sos";
import type { DetectorMetrics, TaskResult } from "./dataInterface";
import { bpfSosForSetting } from "./rfFilter";
import { applySosFloat64 } from "./snr";
import type { RfBandwidthSetting } from "./state";

/** Task thresholds (design.md Task_Evaluators). */
export const TASK_A = { snrMinDb: 20 } as const;
export const TASK_B = { levelLossMaxDb: 3, fidelityDeltaMinDb: -3 } as const;
export const TASK_C = { dirMinDb: 30, fidelity1700MinDb: -3 } as const;
export const TASK_D = { serviceTeMax: 0.08, broadcastTeMax: 0.1, etaMin: 0.708 } as const;
export const TASK_E = { hissReductionMinDb: 20, voiceLossMaxDb: 3, broadcastTeMax: 0.1, etaMin: 0.708 } as const;

function pass(metrics: Record<string, number>): TaskResult {
  return { status: "PASS", reasonKey: "", metrics };
}

function notYet(reasonKey: string, shortfall: number, metrics: Record<string, number>): TaskResult {
  return { status: "NOT_YET", reasonKey, metrics: { ...metrics, shortfall } };
}

function unavailable(reasonKey: string): TaskResult {
  return { status: "NOT_YET", reasonKey, metrics: {} };
}

function isNum(v: number | null | undefined): v is number {
  return typeof v === "number" && !Number.isNaN(v);
}

/**
 * Task A: PASS when the measured SNR is at least 20 dB (the player has aimed the antenna and tuned
 * correctly). Reads nothing else: no dependency on `rfBandwidthSetting` (Req 21.1). Reason keys:
 * `taskA.lowSnr`, `taskA.unavailable`.
 *
 * NOT USED BY THE COMPETITION MVP (developer decision 2026-11-30: no loop antenna, no Task A). Kept,
 * with its tests, for a future antenna feature. No story gate reads it and nothing substitutes a PASS
 * for it; the MVP task set is `MVP_TASK_IDS` in `taskMonitor.ts` (B, C, D, E).
 */
export function evaluateTaskA(snrDb: number | null): TaskResult {
  if (!isNum(snrDb)) return unavailable("taskA.unavailable");
  const metrics = { snrDb };
  if (snrDb >= TASK_A.snrMinDb) return pass(metrics);
  return notYet("taskA.lowSnr", TASK_A.snrMinDb - snrDb, metrics);
}

/**
 * Task B: PASS when `levelLossDb1000 <= 3` AND `fidelityDeltaDb >= -3`, both against perfect tuning of
 * the same setting. No offset-to-bandwidth condition. Reason keys: `taskB.levelLoss`,
 * `taskB.fidelityLoss`, `taskB.unavailable`. When both fail, the level loss is reported.
 */
export function evaluateTaskB(levelLossDb1000: number | null, fidelityDeltaDb: number | null): TaskResult {
  if (!isNum(levelLossDb1000) || !isNum(fidelityDeltaDb)) return unavailable("taskB.unavailable");
  const metrics = { levelLossDb1000, fidelityDeltaDb };
  if (levelLossDb1000 > TASK_B.levelLossMaxDb) {
    return notYet("taskB.levelLoss", levelLossDb1000 - TASK_B.levelLossMaxDb, metrics);
  }
  if (fidelityDeltaDb < TASK_B.fidelityDeltaMinDb) {
    return notYet("taskB.fidelityLoss", TASK_B.fidelityDeltaMinDb - fidelityDeltaDb, metrics);
  }
  return pass(metrics);
}

/**
 * Task C: PASS when `dirDb >= 30` AND `fidelity1700Db >= -3` (the Speech_Fidelity gate, absolute at the
 * current tuning). Reason keys: `taskC.interference`, `taskC.fidelityLoss`, `taskC.unavailable`.
 * When both fail, the interference is reported.
 */
export function evaluateTaskC(dirDb: number | null, fidelity1700Db: number | null): TaskResult {
  if (!isNum(dirDb) || !isNum(fidelity1700Db)) return unavailable("taskC.unavailable");
  const metrics = { dirDb, fidelity1700Db };
  if (dirDb < TASK_C.dirMinDb) return notYet("taskC.interference", TASK_C.dirMinDb - dirDb, metrics);
  if (fidelity1700Db < TASK_C.fidelity1700MinDb) {
    return notYet("taskC.fidelityLoss", TASK_C.fidelity1700MinDb - fidelity1700Db, metrics);
  }
  return pass(metrics);
}

function detectorFinite(m: DetectorMetrics): boolean {
  return (
    Number.isFinite(m.trackingErrorPost) &&
    Number.isFinite(m.efficiency) &&
    Number.isFinite(m.broadcastTrackingErrorPost) &&
    Number.isFinite(m.broadcastEfficiency)
  );
}

/**
 * Task D (judged after the Detector_Chain; raw metrics are ignored, Req 10.8, steering rule 9):
 * PASS when the service tone has `trackingErrorPost <= 0.08` and `efficiency >= 0.708` and the
 * Broadcast_Check_Clip has `broadcastTrackingErrorPost <= 0.10` and `broadcastEfficiency >= 0.708`.
 * Reason keys: `taskD.tooSmallWeak` (efficiency low), `taskD.tooLargeClipping` (tracking error high),
 * `taskD.broadcastDistorted` (the service tone passes, the clip does not), `taskD.unavailable`
 * (`null` metrics, for example no Broadcast_Check_Clip: never a fabricated number).
 */
export function evaluateTaskD(m: DetectorMetrics | null): TaskResult {
  if (m === null || !detectorFinite(m)) return unavailable("taskD.unavailable");
  const metrics = {
    trackingErrorPost: m.trackingErrorPost,
    efficiency: m.efficiency,
    broadcastTrackingErrorPost: m.broadcastTrackingErrorPost,
    broadcastEfficiency: m.broadcastEfficiency,
  };
  if (m.efficiency < TASK_D.etaMin) return notYet("taskD.tooSmallWeak", TASK_D.etaMin - m.efficiency, metrics);
  if (m.trackingErrorPost > TASK_D.serviceTeMax) {
    return notYet("taskD.tooLargeClipping", m.trackingErrorPost - TASK_D.serviceTeMax, metrics);
  }
  if (m.broadcastEfficiency < TASK_D.etaMin) {
    return notYet("taskD.broadcastDistorted", TASK_D.etaMin - m.broadcastEfficiency, metrics);
  }
  if (m.broadcastTrackingErrorPost > TASK_D.broadcastTeMax) {
    return notYet("taskD.broadcastDistorted", m.broadcastTrackingErrorPost - TASK_D.broadcastTeMax, metrics);
  }
  return pass(metrics);
}

/**
 * Task E: PASS when `hissReductionDb >= 20`, `voiceLossDb1000 <= 3`, `voiceLossDb1700 <= 3`, and the
 * Broadcast_Safety_Check was re-run with the player's Audio_LPF (`broadcastIncludesAudioLpf`) and
 * passes (`broadcastTrackingErrorPost <= 0.10`, `broadcastEfficiency >= 0.708`).
 * Reason keys: `taskE.tooMuchHiss`, `taskE.tooDull`, `taskE.broadcastDistorted`, `taskE.unavailable`
 * (a `null` input, or a broadcast check that did not include the Audio_LPF).
 */
export function evaluateTaskE(
  hissReductionDb: number | null,
  voiceLossDb1000: number | null,
  voiceLossDb1700: number | null,
  broadcast: DetectorMetrics | null,
): TaskResult {
  if (
    !isNum(hissReductionDb) ||
    !isNum(voiceLossDb1000) ||
    !isNum(voiceLossDb1700) ||
    broadcast === null ||
    !Number.isFinite(broadcast.broadcastTrackingErrorPost) ||
    !Number.isFinite(broadcast.broadcastEfficiency) ||
    !broadcast.broadcastIncludesAudioLpf
  ) {
    return unavailable("taskE.unavailable");
  }
  const metrics = {
    hissReductionDb,
    voiceLossDb1000,
    voiceLossDb1700,
    broadcastTrackingErrorPost: broadcast.broadcastTrackingErrorPost,
    broadcastEfficiency: broadcast.broadcastEfficiency,
  };
  if (hissReductionDb < TASK_E.hissReductionMinDb) {
    return notYet("taskE.tooMuchHiss", TASK_E.hissReductionMinDb - hissReductionDb, metrics);
  }
  const worstLoss = Math.max(voiceLossDb1000, voiceLossDb1700);
  if (worstLoss > TASK_E.voiceLossMaxDb) return notYet("taskE.tooDull", worstLoss - TASK_E.voiceLossMaxDb, metrics);
  if (broadcast.broadcastEfficiency < TASK_E.etaMin) {
    return notYet("taskE.broadcastDistorted", TASK_E.etaMin - broadcast.broadcastEfficiency, metrics);
  }
  if (broadcast.broadcastTrackingErrorPost > TASK_E.broadcastTeMax) {
    return notYet("taskE.broadcastDistorted", broadcast.broadcastTrackingErrorPost - TASK_E.broadcastTeMax, metrics);
  }
  return pass(metrics);
}

// ---------------------------------------------------------------------------------------------
// Two consecutive passes (task 15.2; Req 12.11, 21.5; Property 14)
// ---------------------------------------------------------------------------------------------

/** Number of consecutive qualifying commit renders required before PASS is reported. */
export const CONSECUTIVE_PASSES_REQUIRED = 2;

/**
 * Wraps a single-render evaluator. The returned function takes the history of qualifying inputs in
 * render order (oldest first) and reports `PASS` if and only if the two most recent inputs BOTH
 * evaluate to `PASS` on their own (Property 14). It is pure and independent of wall-clock time.
 *
 * - Latest input `NOT_YET`: that result is returned unchanged (its failing metric and shortfall).
 * - Latest `PASS` but fewer than two inputs, or the previous one `NOT_YET`: `NOT_YET` with
 *   `pendingReasonKey` (for example `taskB.confirming`) and the latest measured inputs; this is
 *   the only `NOT_YET` without a failing metric and without `shortfall`.
 * - Empty history: `NOT_YET` with `pendingReasonKey` and no metrics.
 *
 * Which renders belong in the history (fresh, distinct, increasing generations; no stale copy; reset
 * on power off) is the caller's job: see `createTaskMonitor` in `taskMonitor.ts`.
 */
export function withConsecutivePass<T>(
  evaluate: (input: T) => TaskResult,
  pendingReasonKey = "task.confirming",
): (history: readonly T[]) => TaskResult {
  return (history) => {
    if (history.length === 0) return { status: "NOT_YET", reasonKey: pendingReasonKey, metrics: {} };
    const latest = evaluate(history[history.length - 1]);
    if (latest.status !== "PASS") return latest;
    const pending: TaskResult = { status: "NOT_YET", reasonKey: pendingReasonKey, metrics: { ...latest.metrics } };
    if (history.length < CONSECUTIVE_PASSES_REQUIRED) return pending;
    const previous = evaluate(history[history.length - 2]);
    return previous.status === "PASS" ? latest : pending;
  };
}

// ---------------------------------------------------------------------------------------------
// Speech_Fidelity metrics for Task B and Task C (task 15.1)
// ---------------------------------------------------------------------------------------------

/** Test-tone parameters, as in `scripts/feasibility/tuning.mjs` (T4, T5): carrier amplitude 0.25, m = 0.5. */
export const FIDELITY_CARRIER_AMPLITUDE = 0.25;
export const FIDELITY_MOD_INDEX = 0.5;
/** Demodulated tones compared: the 1000 Hz voice reference and the 1700 Hz speech edge. */
export const FIDELITY_REF_TONE_HZ = 1000;
export const FIDELITY_EDGE_TONE_HZ = 1700;
/** Coherent measurement window (both tones fit a whole number of cycles): samples 4800..28799. */
const WIN_START = 4800;
const WIN_LEN = 24000;
const SIGNAL_LEN = 28800;

export interface SpeechFidelityMetrics {
  levelLossDb1000: number | null;
  fidelity1700Db: number | null;
  fidelityDeltaDb: number | null;
}

/** Demodulated amplitude of `toneHz` after the filter at `filterCentreHz` (Milestone 1 detector, double precision). */
function demodToneAmplitude(
  setting: RfBandwidthSetting,
  filterCentreHz: number,
  carrierHz: number,
  toneHz: number,
): number {
  const rf = new Float32Array(SIGNAL_LEN);
  const wc = (2 * Math.PI * carrierHz) / FS;
  const wm = (2 * Math.PI * toneHz) / FS;
  for (let i = 0; i < SIGNAL_LEN; i++) {
    rf[i] = FIDELITY_CARRIER_AMPLITUDE * (1 + FIDELITY_MOD_INDEX * Math.sin(wm * i)) * Math.sin(wc * i);
  }
  const filtered = applySosFloat64(bpfSosForSetting(filterCentreHz, setting), rf);
  // Milestone 1 detector: full-wave rectifier, 4th-order 2500 Hz LPF, 2nd-order 20 Hz HPF.
  const rect = new Float32Array(SIGNAL_LEN);
  for (let i = 0; i < SIGNAL_LEN; i++) rect[i] = Math.abs(filtered[i]);
  const y = applySosFloat64(
    designButterworthHighpass(FS, DETECTOR_HPF_HZ, DETECTOR_HPF_ORDER),
    applySosFloat64(designButterworthLowpass(FS, DETECTOR_LPF_HZ, DETECTOR_LPF_ORDER), rect),
  );
  // Single-bin coherent amplitude A = 2 |sum (y - mean) e^{-j w n}| / N over the window.
  let mean = 0;
  for (let i = WIN_START; i < WIN_START + WIN_LEN; i++) mean += y[i];
  mean /= WIN_LEN;
  let re = 0;
  let im = 0;
  for (let i = WIN_START; i < WIN_START + WIN_LEN; i++) {
    const v = y[i] - mean;
    re += v * Math.cos(wm * i);
    im -= v * Math.sin(wm * i);
  }
  return (2 * Math.hypot(re, im)) / WIN_LEN;
}

const toneCache = new Map<string, { a1000: number; a1700: number }>();

function tonePair(setting: RfBandwidthSetting, filterCentreHz: number, carrierHz: number) {
  const key = `${setting}|${filterCentreHz}|${carrierHz}`;
  let hit = toneCache.get(key);
  if (hit === undefined) {
    hit = {
      a1000: demodToneAmplitude(setting, filterCentreHz, carrierHz, FIDELITY_REF_TONE_HZ),
      a1700: demodToneAmplitude(setting, filterCentreHz, carrierHz, FIDELITY_EDGE_TONE_HZ),
    };
    if (toneCache.size > 4000) toneCache.clear();
    toneCache.set(key, hit);
  }
  return hit;
}

/**
 * Task B / Task C reception metrics from a pair of analytic-tone renders of the same RF_Filter setting:
 * one with the filter at the player's tuning (`filterCentreHz`), one at perfect tuning (filter centre =
 * `carrierHz`, the reference render of the same setting). Each render passes a tone-modulated station
 * carrier through `bpfSosForSetting` and the Milestone 1 detector, then measures the demodulated tone.
 *
 *   levelLossDb1000  = 20 log10(a1000(perfect) / a1000(current)), clamped to >= 0
 *   fidelity1700Db   = 20 log10(a1700(current) / a1000(current))
 *   fidelityDeltaDb  = fidelity1700Db(current) - fidelity1700Db(perfect)
 *
 * Every member is `null` when a demodulated amplitude is not positive and finite (nothing honest to
 * report), never 0. Independent of `detectorMode`, the antenna and the noise: it characterises the
 * RF_Filter and tuning only. The result is cached per (setting, centre, carrier).
 */
export function computeSpeechFidelityMetrics(
  setting: RfBandwidthSetting,
  filterCentreHz: number,
  carrierHz: number,
): SpeechFidelityMetrics {
  const none: SpeechFidelityMetrics = { levelLossDb1000: null, fidelity1700Db: null, fidelityDeltaDb: null };
  const cur = tonePair(setting, filterCentreHz, carrierHz);
  const ref = tonePair(setting, carrierHz, carrierHz);
  for (const a of [cur.a1000, cur.a1700, ref.a1000, ref.a1700]) {
    if (!Number.isFinite(a) || a <= 0) return none;
  }
  const fid = 20 * Math.log10(cur.a1700 / cur.a1000);
  const fidRef = 20 * Math.log10(ref.a1700 / ref.a1000);
  return {
    levelLossDb1000: Math.max(0, 20 * Math.log10(ref.a1000 / cur.a1000)),
    fidelity1700Db: fid,
    fidelityDeltaDb: fid - fidRef,
  };
}
