/**
 * Preview render latency measurement (task 10.3). Click only; no audio is played.
 *
 * Runs the same `publishRenderResult` path as the Receiver_Core panel (1 s render, RENDER_LENGTH_SAMPLES)
 * N times per representative state, the first run of each state is a warm-up and is excluded.
 * Times are wall-clock `performance.now()` around the awaited promise. Statistics: `verify/latencyStats`.
 */
import { publishRenderResult } from "../receiver/dataInterface";
import { RENDER_LENGTH_SAMPLES } from "../receiver/renderPipeline";
import { createReceiverState, type ControlPatch } from "../receiver/state";
import { formatLatencySummary, summarizeLatency, type LatencySummary } from "../verify/latencyStats";

const DEFAULT_RUNS = 10;
const MAX_RUNS = 100;

const CASES: ReadonlyArray<{ label: string; patch: ControlPatch }> = [
  { label: "dial 1080 MED", patch: { power: true, tuningKhz: 1080, rfBandwidthSetting: "medium" } },
  { label: "dial 1090 WIDE", patch: { power: true, tuningKhz: 1090, rfBandwidthSetting: "wide" } },
  { label: "dial 1085 off-band (MED)", patch: { power: true, tuningKhz: 1085, rfBandwidthSetting: "medium" } },
];

function el<T extends HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`latency panel: missing element #${id}`);
  return e as T;
}

export function initLatencyPanel(): void {
  const button = el<HTMLButtonElement>("latency-run");
  const copyButton = el<HTMLButtonElement>("latency-copy");
  const runsInput = el<HTMLInputElement>("latency-runs");
  const statusEl = el<HTMLElement>("latency-status");
  const resultEl = el<HTMLElement>("latency-result");
  let running = false;

  button.addEventListener("click", () => {
    if (running) return;
    running = true;
    button.disabled = true;
    copyButton.disabled = true;
    resultEl.textContent = "";
    void (async () => {
      try {
        const parsed = Math.floor(Number(runsInput.value));
        const runs = Number.isFinite(parsed) ? Math.min(MAX_RUNS, Math.max(1, parsed)) : DEFAULT_RUNS;
        runsInput.value = String(runs);
        const lines: string[] = [];
        const perState: Array<{ label: string; summary: LatencySummary; samplesMs: number[] }> = [];
        let generation = 0;
        for (const c of CASES) {
          const state = createReceiverState(c.patch).get();
          const samplesMs: number[] = [];
          for (let i = 0; i < runs + 1; i++) {
            statusEl.textContent = `${c.label}: run ${i === 0 ? "warm-up" : `${i}/${runs}`}…`;
            const t0 = performance.now();
            await publishRenderResult(state, generation++);
            samplesMs.push(performance.now() - t0);
          }
          const summary = summarizeLatency(samplesMs, 1);
          perState.push({ label: c.label, summary, samplesMs });
          lines.push(formatLatencySummary(c.label, summary));
        }
        const report = {
          kind: "preview-render-latency",
          renderLengthSamples: RENDER_LENGTH_SAMPLES,
          runsPerState: runs,
          warmUpRunsExcluded: 1,
          path: "publishRenderResult (same as the Receiver_Core panel Render button)",
          states: perState,
          userAgent: navigator.userAgent,
        };
        resultEl.textContent = `${lines.join("\n")}\n\n${JSON.stringify(report, null, 2)}`;
        statusEl.textContent = perState.some((p) => p.summary.medianExceedsBudget)
          ? "Latency: median above 1500 ms for at least one state (see Technical_Review section 12)"
          : "Latency: done";
        copyButton.disabled = false;
      } catch (e) {
        statusEl.textContent = `Latency: ERROR ${e instanceof Error ? e.message : String(e)}`;
        console.error("[latency] ERROR", e);
      } finally {
        running = false;
        button.disabled = false;
      }
    })();
  });

  copyButton.addEventListener("click", () => {
    void navigator.clipboard.writeText(resultEl.textContent ?? "").then(
      () => {
        statusEl.textContent = "Latency report copied to the clipboard";
      },
      (e: unknown) => {
        statusEl.textContent = `Copy failed: ${e instanceof Error ? e.message : String(e)}`;
      },
    );
  });
}
