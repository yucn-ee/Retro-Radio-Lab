// Temporary entry point (task 5.3): wires the "Synthesis check" button only.
// Nothing runs on page load except wiring; audio is rendered after a click.
import { ConfigError, StageError } from "./audio/offline";
import { TONE_RENDER_SAMPLES, defaultStations, renderSynthesis } from "./audio/synthesis";
import { summarizeSynthesis } from "./verify/synthesisCheck";

const statusEl = document.getElementById("status");
const buttonEl = document.getElementById("synthesis-check") as HTMLButtonElement | null;
const resultEl = document.getElementById("synthesis-result");

function setStatus(text: string): void {
  if (statusEl) statusEl.textContent = text;
}

function setResult(text: string): void {
  if (resultEl) resultEl.textContent = text;
}

let running = false;

async function runSynthesisCheck(): Promise<void> {
  if (running) return;
  running = true;
  if (buttonEl) buttonEl.disabled = true;
  setStatus("Running synthesis check…");
  setResult("");
  try {
    const buf = await renderSynthesis(defaultStations(), TONE_RENDER_SAMPLES);
    const summary = { ...summarizeSynthesis(buf), userAgent: navigator.userAgent };
    console.info("[synthesis-check]", summary);
    if (summary.pass) {
      console.info("[synthesis-check] PASS");
    } else {
      console.error("[synthesis-check] FAIL", summary.reasons);
    }
    setResult(JSON.stringify(summary, null, 2));
    setStatus(summary.pass ? "Synthesis check: PASS" : "Synthesis check: FAIL");
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error("[synthesis-check] ERROR", {
        type: "ConfigError",
        message: err.message,
      });
      setResult(`ConfigError: ${err.message}`);
    } else if (err instanceof StageError) {
      console.error("[synthesis-check] ERROR", {
        type: "StageError",
        stage: err.stage,
        message: err.message,
        cause: err.cause,
      });
      setResult(`StageError (${err.stage}): ${err.message}`);
    } else {
      console.error("[synthesis-check] ERROR", {
        type: "other",
        message: err instanceof Error ? err.message : String(err),
        cause: err,
      });
      setResult(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
    setStatus("Synthesis check: ERROR");
  } finally {
    running = false;
    if (buttonEl) buttonEl.disabled = false;
  }
}

buttonEl?.addEventListener("click", () => {
  void runSynthesisCheck();
});
setStatus("Ready");
