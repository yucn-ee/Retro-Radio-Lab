// Temporary entry point (task 5.3): wires the "Synthesis check" button only.
// Nothing runs on page load except wiring; audio is rendered after a click.
import { ConfigError, StageError } from "./audio/offline";
import { TONE_RENDER_SAMPLES, defaultStations, renderSynthesis } from "./audio/synthesis";
import { renderBandpass } from "./audio/receiver";
import { createReceiverState } from "./state/receiverState";
import { summarizeBpf } from "./verify/bpfCheck";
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

// BPF check (task 6.1): tuned A with the default Receiver_State. Click only, no playback.
const bpfButtonEl = document.getElementById("bpf-check") as HTMLButtonElement | null;
const bpfResultEl = document.getElementById("bpf-result");
let bpfRunning = false;

function setBpfResult(text: string): void {
  if (bpfResultEl) bpfResultEl.textContent = text;
}

async function runBpfCheck(): Promise<void> {
  if (bpfRunning) return;
  bpfRunning = true;
  if (bpfButtonEl) bpfButtonEl.disabled = true;
  setStatus("Running BPF check…");
  setBpfResult("");
  try {
    const state = createReceiverState();
    const rf = await renderSynthesis(defaultStations(), TONE_RENDER_SAMPLES);
    let rfPeak = 0;
    const rfData = rf.getChannelData(0);
    for (let i = 0; i < rfData.length; i++) {
      const a = Math.abs(rfData[i]);
      if (a > rfPeak) rfPeak = a;
    }
    const s = state.get();
    const out = await renderBandpass(rf, s);
    const summary = {
      ...summarizeBpf(out, rfPeak),
      bpfCenterHz: s.bpfCenterHz,
      bpfBandwidthHz: s.bpfBandwidthHz,
      bpfSections: s.bpfSections,
      userAgent: navigator.userAgent,
    };
    console.info("[bpf-check]", summary);
    if (summary.pass) {
      console.info("[bpf-check] PASS");
    } else {
      console.error("[bpf-check] FAIL", summary.reasons);
    }
    setBpfResult(JSON.stringify(summary, null, 2));
    setStatus(summary.pass ? "BPF check: PASS" : "BPF check: FAIL");
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error("[bpf-check] ERROR", { type: "ConfigError", message: err.message });
      setBpfResult(`ConfigError: ${err.message}`);
    } else if (err instanceof StageError) {
      console.error("[bpf-check] ERROR", {
        type: "StageError",
        stage: err.stage,
        message: err.message,
        cause: err.cause,
      });
      setBpfResult(`StageError (${err.stage}): ${err.message}`);
    } else if (err instanceof RangeError) {
      console.error("[bpf-check] ERROR", { type: "RangeError", message: err.message });
      setBpfResult(`RangeError: ${err.message}`);
    } else {
      console.error("[bpf-check] ERROR", {
        type: "other",
        message: err instanceof Error ? err.message : String(err),
        cause: err,
      });
      setBpfResult(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
    setStatus("BPF check: ERROR");
  } finally {
    bpfRunning = false;
    if (bpfButtonEl) bpfButtonEl.disabled = false;
  }
}

bpfButtonEl?.addEventListener("click", () => {
  void runBpfCheck();
});
setStatus("Ready");
