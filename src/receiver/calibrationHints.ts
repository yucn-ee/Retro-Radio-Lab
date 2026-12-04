/**
 * Calibration direction hints for Tasks B to E (story-progression-p0 task 13.5, Req 13.16, 13.17).
 *
 * `calibrationHint` is a pure function. It turns a formal evaluator reason key plus the real measurements
 * of the current render into "which control, which way", or into `direction: "none-clear"` when there is
 * no reliable basis. It never guesses, never names a target value and never returns a number to dial.
 * Pure TypeScript: no DOM, no Web Audio, no import from `src/game-preview/*`.
 *
 * Direction semantics (the control the hint is about is `parameter`):
 *   tuningKhz          increase = turn the dial up, decrease = turn it down.
 *   rfBandwidthSetting increase = a WIDER setting (narrow -> medium -> wide), decrease = a NARROWER one.
 *   detectorTauUs      increase = a larger time constant, decrease = a smaller one.
 *   audioLpfCutoffHz   increase = a higher cutoff (more voice, more hiss), decrease = a lower one.
 *
 * Rules that apply to every key:
 *  - PASS always gives `none-clear` / `calibrationHint.hold`. A `*.confirming` key gives `none-clear` /
 *    `calibrationHint.confirming`.
 *  - A missing result (`null`) or a `stale` result gives `none-clear` for every measurement-based key.
 *  - An unknown key, or a key that belongs to another task, gives `none-clear` / `calibrationHint.unknownReason`.
 *  - Ripple (`rippleRaw`, `trackingErrorRaw`) is never read: ripple alone never gives a direction (steering
 *    rule 9, Req 13.12).
 *  - `carrierLossDb` is never read: it is magnitude only and carries no direction (Req 13.8).
 *  - A direction needs BOTH the reason key and a measurement cross-check that rules out a failure on the
 *    other side. The evaluators report only the first failing metric, so a key such as `taskC.interference`
 *    does not by itself prove that the other metric passes. If the cross-check cannot be made, or the
 *    control is already at the end of its range, the hint is `none-clear` with the task's neutral
 *    `calibrationHint.<task>.adjust` message.
 *
 * Reason-key table (the only keys allowed to carry a direction are the rows with a direction below;
 * `tests/unit/calibrationHints.test.ts` enforces this):
 *
 *   key                       parameter           nominal direction   basis       cross-check before a direction is returned
 *   taskB.levelLoss           tuningKhz           offset > 0: increase; offset < 0: decrease   measured    on-band, measured `tuningOffsetDialKhz` (carrier minus filter centre; positive = dial below station), |offset| >= dead band
 *   taskB.fidelityLoss        tuningKhz           same as taskB.levelLoss                      measured    same
 *   taskB.unavailable         -                   none-clear          -           -
 *   taskB.offStation          tuningKhz           none-clear          -           search message
 *   taskC.interference       rfBandwidthSetting  decrease (narrower) reasonKey   measured fidelity1700Db >= -3 dB; only at WIDE (MEDIUM and NARROW: none-clear, `calibrationHint.C.adjust`)
 *   taskC.fidelityLoss        rfBandwidthSetting  increase (wider)    reasonKey   measured dirDb >= 20 dB; only at NARROW (MEDIUM and WIDE: none-clear, `calibrationHint.C.adjust`)
 *   taskC.unavailable         -                   none-clear          -           -
 *   taskC.offStation          -                   none-clear          -           search message
 *   taskD.tooSmallWeak        detectorTauUs       increase            reasonKey   measured trackingErrorPost <= 0.08; tau below its maximum
 *   taskD.tooLargeClipping    detectorTauUs       decrease            reasonKey   measured efficiency >= 0.708; tau above its minimum
 *   taskD.broadcastDistorted  detectorTauUs       none-clear          -           service tone passes, clip fails: side unknown
 *   taskD.broadcastUnavailable -                  none-clear          -           -
 *   taskD.unavailable         -                   none-clear          -           -
 *   taskD.notServiceMode      -                   none-clear          -           -
 *   taskE.tooMuchHiss         audioLpfCutoffHz    decrease            reasonKey   measured voice losses <= 3 dB; cutoff above its minimum
 *   taskE.tooDull             audioLpfCutoffHz    increase            reasonKey   measured hissReductionDb >= 20 dB; cutoff below its maximum
 *   taskE.broadcastDistorted  audioLpfCutoffHz    none-clear          -           side unknown
 *   taskE.unavailable         -                   none-clear          -           -
 *   taskE.notRcMode           -                   none-clear          -           -
 *   taskE.offStation          -                   none-clear          -           search message
 *   task<B|C|D|E>.powerOff    -                   none-clear          -           -
 *   task<B|C|D|E>.confirming  -                   none-clear          -           -
 *
 * Basis `mapping` exists in the type for a future mapping-derived hint (`tuningErrorDialKhz`, illustrative);
 * no current rule uses it.
 */
import type { DetectorMetrics, ReceptionMetrics, RenderResult } from "./dataInterface";
import type { ReceiverStateData, RfBandwidthSetting } from "./state";
import { STATE_RANGES } from "./state";
import { TASK_C, TASK_D, TASK_E } from "./taskEvaluators";
import type { MvpTaskId } from "./taskMonitor";
import { mapDialToScaled } from "./tuningMapper";

export type CalibrationParameter = "tuningKhz" | "rfBandwidthSetting" | "detectorTauUs" | "audioLpfCutoffHz";
export type CalibrationDirection = "increase" | "decrease" | "none-clear";
export type CalibrationBasis = "reasonKey" | "measured" | "mapping";

export interface CalibrationHint {
  task: MvpTaskId;
  reasonKey: string;
  /** The control the hint is about; `null` when no control is suggested. */
  parameter: CalibrationParameter | null;
  direction: CalibrationDirection;
  /** What the direction rests on; `null` exactly when `direction` is `none-clear`. */
  basis: CalibrationBasis | null;
  /** Stable key for Codex to localise. Never carries a number or a target value. */
  messageKey: string;
}

/** The fields of a render result that the hints read. A full `RenderResult` is assignable. */
export type CalibrationHintResult = Pick<
  RenderResult,
  "stale" | "receptionMetrics" | "detectorMetrics" | "tuningOffsetDialKhz"
>;

/** The receiver settings the hints read. A full `ReceiverStateData` is assignable. */
export type CalibrationHintState = Pick<
  ReceiverStateData,
  "tuningKhz" | "serviceMode" | "rfBandwidthSetting" | "detectorTauUs" | "audioLpfCutoffHz"
>;

export interface CalibrationHintInput {
  /** `TaskResult.reasonKey` of the confirmed (or single-render) result; "" on PASS. */
  reasonKey: string;
  status: "PASS" | "NOT_YET";
  /** The latest render result, or `null` when there is none. */
  result: Readonly<CalibrationHintResult> | null;
  state: Readonly<CalibrationHintState>;
}

/**
 * Dial kHz. A measured on-band offset smaller than this is treated as "on the station". The dial step is
 * 1 kHz and the spectrum bin is about 0.007 dial kHz, so a real mistuning is never inside the dead band
 * and a perfectly tuned dial is never read as a direction by bin quantisation.
 */
export const TUNING_OFFSET_DEAD_BAND_DIAL_KHZ = 0.25;

type RuleKind = "static" | "tuningOffset" | "bandwidth" | "tau" | "cutoff";

export interface CalibrationHintRule {
  task: MvpTaskId;
  kind: RuleKind;
  parameter: CalibrationParameter | null;
  /** Documented nominal direction. `by-offset` is Task B only (sign of the measured offset). */
  nominal: CalibrationDirection | "by-offset";
  basis: CalibrationBasis | null;
  /** Message for `none-clear` outcomes of this key. */
  messageKey: string;
}

const M = {
  hold: "calibrationHint.hold",
  confirming: "calibrationHint.confirming",
  noResult: "calibrationHint.noResult",
  stale: "calibrationHint.stale",
  unknown: "calibrationHint.unknownReason",
  unavailable: "calibrationHint.measurementUnavailable",
  powerOn: "calibrationHint.powerOn",
} as const;

function rule(
  task: MvpTaskId,
  kind: RuleKind,
  parameter: CalibrationParameter | null,
  nominal: CalibrationHintRule["nominal"],
  basis: CalibrationBasis | null,
  messageKey: string,
): CalibrationHintRule {
  return { task, kind, parameter, nominal, basis, messageKey };
}

const TASKS: ReadonlyArray<MvpTaskId> = ["B", "C", "D", "E"];

const RULE_ENTRIES: Array<[string, CalibrationHintRule]> = [
  ["taskB.levelLoss", rule("B", "tuningOffset", "tuningKhz", "by-offset", "measured", "calibrationHint.B.search")],
  ["taskB.fidelityLoss", rule("B", "tuningOffset", "tuningKhz", "by-offset", "measured", "calibrationHint.B.search")],
  ["taskB.unavailable", rule("B", "static", null, "none-clear", null, M.unavailable)],
  ["taskB.offStation", rule("B", "static", "tuningKhz", "none-clear", null, "calibrationHint.B.search")],
  ["taskC.interference", rule("C", "bandwidth", "rfBandwidthSetting", "decrease", "reasonKey", "calibrationHint.C.adjust")],
  ["taskC.fidelityLoss", rule("C", "bandwidth", "rfBandwidthSetting", "increase", "reasonKey", "calibrationHint.C.adjust")],
  ["taskC.unavailable", rule("C", "static", null, "none-clear", null, M.unavailable)],
  ["taskC.offStation", rule("C", "static", null, "none-clear", null, "calibrationHint.C.search")],
  ["taskD.tooSmallWeak", rule("D", "tau", "detectorTauUs", "increase", "reasonKey", "calibrationHint.D.adjust")],
  ["taskD.tooLargeClipping", rule("D", "tau", "detectorTauUs", "decrease", "reasonKey", "calibrationHint.D.adjust")],
  ["taskD.broadcastDistorted", rule("D", "static", "detectorTauUs", "none-clear", null, "calibrationHint.D.adjust")],
  ["taskD.broadcastUnavailable", rule("D", "static", null, "none-clear", null, M.unavailable)],
  ["taskD.unavailable", rule("D", "static", null, "none-clear", null, M.unavailable)],
  ["taskD.notServiceMode", rule("D", "static", null, "none-clear", null, "calibrationHint.D.notServiceMode")],
  ["taskE.tooMuchHiss", rule("E", "cutoff", "audioLpfCutoffHz", "decrease", "reasonKey", "calibrationHint.E.adjust")],
  ["taskE.tooDull", rule("E", "cutoff", "audioLpfCutoffHz", "increase", "reasonKey", "calibrationHint.E.adjust")],
  ["taskE.broadcastDistorted", rule("E", "static", "audioLpfCutoffHz", "none-clear", null, "calibrationHint.E.adjust")],
  ["taskE.unavailable", rule("E", "static", null, "none-clear", null, M.unavailable)],
  ["taskE.notRcMode", rule("E", "static", null, "none-clear", null, "calibrationHint.E.notRcMode")],
  ["taskE.offStation", rule("E", "static", null, "none-clear", null, "calibrationHint.E.search")],
];
for (const t of TASKS) {
  RULE_ENTRIES.push([`task${t}.powerOff`, rule(t, "static", null, "none-clear", null, M.powerOn)]);
  RULE_ENTRIES.push([`task${t}.confirming`, rule(t, "static", null, "none-clear", null, M.confirming)]);
}

/** Every reason key the hints know, with its documented rule. */
export const CALIBRATION_HINT_RULES: ReadonlyMap<string, CalibrationHintRule> = new Map(RULE_ENTRIES);

function hint(
  task: MvpTaskId,
  reasonKey: string,
  parameter: CalibrationParameter | null,
  direction: CalibrationDirection,
  basis: CalibrationBasis | null,
  messageKey: string,
): CalibrationHint {
  return { task, reasonKey, parameter, direction, basis, messageKey };
}

function finite(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function measuredReception(r: Readonly<CalibrationHintResult>): ReceptionMetrics | null {
  return r.receptionMetrics.tag === "measured" ? r.receptionMetrics.data : null;
}

function measuredDetector(r: Readonly<CalibrationHintResult>): DetectorMetrics | null {
  return r.detectorMetrics !== null && r.detectorMetrics.tag === "measured" ? r.detectorMetrics.data : null;
}

const BANDWIDTH_ORDER: ReadonlyArray<RfBandwidthSetting> = ["narrow", "medium", "wide"];

/**
 * Direction hint for one task from its formal reason key and the real measurements (Req 13.16, 13.17).
 * See the module comment for the table. Returns `none-clear` whenever the basis is not reliable.
 */
export function calibrationHint(task: MvpTaskId, input: CalibrationHintInput): CalibrationHint {
  const { reasonKey, status, result, state } = input;
  if (status === "PASS") return hint(task, reasonKey, null, "none-clear", null, M.hold);

  const r = CALIBRATION_HINT_RULES.get(reasonKey);
  if (r === undefined || r.task !== task) return hint(task, reasonKey, null, "none-clear", null, M.unknown);

  const neutral = hint(task, reasonKey, r.parameter, "none-clear", null, r.messageKey);
  if (r.kind === "static") return neutral;
  if (result === null) return hint(task, reasonKey, null, "none-clear", null, M.noResult);
  if (result.stale) return hint(task, reasonKey, null, "none-clear", null, M.stale);

  const directed = (direction: "increase" | "decrease", basis: CalibrationBasis): CalibrationHint =>
    hint(task, reasonKey, r.parameter, direction, basis, `calibrationHint.${task}.${direction}`);

  switch (r.kind) {
    case "tuningOffset": {
      // Off-band (including the guard dial 1085) and Service_Mode: nothing to read a direction from.
      if (state.serviceMode || !mapDialToScaled(state.tuningKhz).onBand) return neutral;
      const off = result.tuningOffsetDialKhz;
      if (off.tag !== "measured" || !finite(off.data)) return neutral;
      if (Math.abs(off.data) < TUNING_OFFSET_DEAD_BAND_DIAL_KHZ) {
        return hint(task, reasonKey, r.parameter, "none-clear", null, "calibrationHint.B.onStation");
      }
      // tuningOffsetDialKhz = carrier minus filter centre: positive = dial BELOW the station = turn up.
      return directed(off.data > 0 ? "increase" : "decrease", "measured");
    }
    case "bandwidth": {
      const rm = measuredReception(result);
      const idx = BANDWIDTH_ORDER.indexOf(state.rfBandwidthSetting);
      if (rm === null || idx < 0) return neutral;
      if (reasonKey === "taskC.interference") {
        // DIR failed. Narrower only if the speech-fidelity side is known to be fine and there is a narrower setting.
        if (!finite(rm.fidelity1700Db) || rm.fidelity1700Db < TASK_C.fidelity1700MinDb) return neutral;
        // Only from WIDE: at MEDIUM the side is not clear (a hint would bounce the player WIDE <-> NARROW).
        return state.rfBandwidthSetting === "wide" ? directed("decrease", "reasonKey") : neutral;
      }
      // taskC.fidelityLoss: the evaluator checks DIR first, so DIR passed. Confirm and need a wider setting.
      if (!finite(rm.dirDb) || rm.dirDb < TASK_C.dirMinDb) return neutral;
      // Only from NARROW, same reason as above.
      return state.rfBandwidthSetting === "narrow" ? directed("increase", "reasonKey") : neutral;
    }
    case "tau": {
      const m = measuredDetector(result);
      if (m === null || !finite(m.efficiency) || !finite(m.trackingErrorPost)) return neutral;
      if (reasonKey === "taskD.tooSmallWeak") {
        // Weak output. Not if tracking error also fails (both sides), not if tau is already at its maximum.
        if (m.trackingErrorPost > TASK_D.serviceTeMax) return neutral;
        return state.detectorTauUs < STATE_RANGES.detectorTauUs.max ? directed("increase", "reasonKey") : neutral;
      }
      // taskD.tooLargeClipping. Efficiency must be fine, tau must be able to go down.
      if (m.efficiency < TASK_D.etaMin) return neutral;
      return state.detectorTauUs > STATE_RANGES.detectorTauUs.min ? directed("decrease", "reasonKey") : neutral;
    }
    case "cutoff": {
      const rm = measuredReception(result);
      if (rm === null || !finite(rm.hissReductionDb) || !finite(rm.voiceLossDb1000) || !finite(rm.voiceLossDb1700)) {
        return neutral;
      }
      const worstLoss = Math.max(rm.voiceLossDb1000, rm.voiceLossDb1700);
      if (reasonKey === "taskE.tooMuchHiss") {
        // Hiss not cut enough. Not if the voice is also too dull (both sides).
        if (worstLoss > TASK_E.voiceLossMaxDb) return neutral;
        return state.audioLpfCutoffHz > STATE_RANGES.audioLpfCutoffHz.min ? directed("decrease", "reasonKey") : neutral;
      }
      // taskE.tooDull: hiss reduction was already enough (checked first by the evaluator); confirm it.
      if (rm.hissReductionDb < TASK_E.hissReductionMinDb) return neutral;
      return state.audioLpfCutoffHz < STATE_RANGES.audioLpfCutoffHz.max ? directed("increase", "reasonKey") : neutral;
    }
  }
}
