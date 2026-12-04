/**
 * Browser check section "IIRFilterNode.getFrequencyResponse vs analytic sosResponse"
 * (receiver-mvp-dsp task 10.2). Click only; nothing runs on page load. No audio is played:
 * IIRFilterNode objects are created on a 1-sample OfflineAudioContext only to query their response.
 * The comparison math is in `src/verify/iirResponseCheck.ts` (Node-tested).
 */
import { buildSosChain } from "../audio/receiver";
import { FS } from "../config/frequencyPlan";
import { sosResponse } from "../dsp/sos";
import { bpfSosForSetting } from "../receiver/rfFilter";
import {
  IIR_CHECK_CASES,
  RESPONSE_FLOOR_DB,
  RESPONSE_TOLERANCE_DB,
  cascadeMagnitude,
  compareResponses,
  frequencyGridHz,
  magnitudeToDb,
  type ResponseComparison,
} from "../verify/iirResponseCheck";

interface CaseRow extends ResponseComparison {
  label: string;
  effectiveSections: number;
}

/** Runs all cases. Throws if the browser has no OfflineAudioContext. */
export function runIirResponseCheck(): { rows: CaseRow[]; pass: boolean } {
  if (typeof OfflineAudioContext === "undefined") throw new Error("OfflineAudioContext is not available in this browser");
  const grid = frequencyGridHz();
  const grid64 = Float64Array.from(grid);
  const rows: CaseRow[] = [];
  for (const c of IIR_CHECK_CASES) {
    const sos = bpfSosForSetting(c.centreHz, c.setting);
    const ctx = new OfflineAudioContext(1, 1, FS);
    const chain = buildSosChain(ctx, sos);
    const mags = chain.sections.map((node) => {
      const mag = new Float32Array(grid.length);
      node.getFrequencyResponse(grid, mag, new Float32Array(grid.length));
      return mag;
    });
    const measuredDb = magnitudeToDb(cascadeMagnitude(mags));
    const analyticDb = sosResponse(sos, FS, grid64).magDb;
    rows.push({
      label: c.label,
      effectiveSections: sos.length,
      ...compareResponses(grid64, analyticDb, measuredDb),
    });
  }
  return { rows, pass: rows.every((r) => r.pass) };
}

export function initIirResponsePanel(root: ParentNode = document): void {
  const button = root.querySelector<HTMLButtonElement>("#iir-check");
  const out = root.querySelector<HTMLElement>("#iir-result");
  if (!button || !out) return;
  button.addEventListener("click", () => {
    button.disabled = true;
    out.textContent = "Running…";
    try {
      const { rows, pass } = runIirResponseCheck();
      const lines = rows.map(
        (r) =>
          `${r.label}: max diff ${r.maxDiffDb.toExponential(3)} dB at ${r.maxDiffAtHz} Hz, ` +
          `compared ${r.comparedPoints}, ignored ${r.ignoredPoints}, non-finite ${r.nonFinitePoints}, ` +
          `${r.pass ? "PASS" : "FAIL"}`,
      );
      const summary =
        `IIRFilterNode vs analytic: ${pass ? "PASS" : "FAIL"} ` +
        `(tolerance ${RESPONSE_TOLERANCE_DB} dB, floor ${RESPONSE_FLOOR_DB} dB, 5 Hz grid, scaled Hz)`;
      out.textContent = [summary, ...lines, "", JSON.stringify({ userAgent: navigator.userAgent, rows }, null, 2)].join("\n");
      console.info("[iir-check]", { pass, rows, userAgent: navigator.userAgent });
    } catch (err) {
      console.error("[iir-check] ERROR", err);
      out.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      button.disabled = false;
    }
  });
}
