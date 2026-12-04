// Temporary entry point (task 5.3): wires the "Synthesis check" button only.
// Nothing runs on page load except wiring; audio is rendered after a click.
import { ConfigError, StageError } from "./audio/offline";
import { TONE_RENDER_SAMPLES, defaultStations, renderSynthesis } from "./audio/synthesis";
import { renderBandpass, renderReceiver, normalizeDetectorOutput } from "./audio/receiver";
import { createPlayer, toPlaybackBuffer } from "./audio/player";
import {
  SPEECH_CLIP_MISSING_MESSAGE,
  SpeechClipMissingError,
  loadSpeechClip,
  referencePlaybackSamples,
  renderSpeechPrefilter,
  runSpeechRun,
  type SpeechPrefilterResult,
} from "./audio/speech";
import { ANALYSIS_WINDOW_START, CARRIER_A_HZ, CARRIER_B_HZ, bpfEdgesHz } from "./config/frequencyPlan";
import { createReceiverState } from "./state/receiverState";
import { summarizeBpf } from "./verify/bpfCheck";
import { coreTest1, runCoreTest2, runCoreTest3, runCoreTests } from "./verify/coreTests";
import { summarizeNormalized, summarizeTaps, toDbfs } from "./verify/receiverCheck";
import { summarizeSynthesis } from "./verify/synthesisCheck";
import { drawSpectrum } from "./ui/spectrumView";
import { renderRows, reportToRows } from "./ui/resultsTable";
import { parseCenterInput } from "./ui/tuningInput";
import { initReceiverCorePanel } from "./ui/receiverCorePanel";
import { initIirResponsePanel } from "./ui/iirResponsePanel";
import { initLatencyPanel } from "./ui/latencyPanel";

// The one page-level Receiver_State (Req 3.5, 8.7). It is shared by the tuning
// controls, the spectrum overlay and "Run tests". The temporary check buttons
// below (BPF check, Receiver taps check, Play tuned A/B, Core Test 1/2/3) build
// their own fixed-tuning states on purpose: they are test fixtures whose tuning
// is fixed by the spec (tuned A or tuned B) and must not follow the controls.
const receiverState = createReceiverState();
const resultsTableEl = document.getElementById("results-table") as HTMLTableElement | null;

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
// Receiver taps check (task 6.2): tuned A, default Receiver_State. Click only, no playback.
const receiverButtonEl = document.getElementById("receiver-check") as HTMLButtonElement | null;
const receiverResultEl = document.getElementById("receiver-result");
let receiverRunning = false;

function setReceiverResult(text: string): void {
  if (receiverResultEl) receiverResultEl.textContent = text;
}

async function runReceiverCheck(): Promise<void> {
  if (receiverRunning) return;
  receiverRunning = true;
  if (receiverButtonEl) receiverButtonEl.disabled = true;
  setStatus("Running receiver taps check…");
  setReceiverResult("");
  try {
    const state = createReceiverState();
    const rf = await renderSynthesis(defaultStations(), TONE_RENDER_SAMPLES);
    const s = state.get();
    const taps = await renderReceiver(rf, s);
    const normalizedOut = normalizeDetectorOutput(taps.hpf, taps.sampleRate);
    const tapSummary = summarizeTaps(taps, TONE_RENDER_SAMPLES);
    const normalized = summarizeNormalized(normalizedOut, ANALYSIS_WINDOW_START, taps.hpf);
    const peaks = {
      bpf: { linear: tapSummary.bpf.peak, dbfs: toDbfs(tapSummary.bpf.peak) },
      rectifier: { linear: tapSummary.rectifier.peak, dbfs: toDbfs(tapSummary.rectifier.peak) },
      lpf: { linear: tapSummary.lpf.peak, dbfs: toDbfs(tapSummary.lpf.peak) },
      hpf: { linear: tapSummary.hpf.peak, dbfs: toDbfs(tapSummary.hpf.peak) },
    };
    const summary = {
      ...tapSummary,
      tapPeaks: peaks,
      normalized: {
        steadyPeak: normalized.steadyPeak,
        steadyPeakDbfs: normalized.steadyPeakDbfs,
        fadePeak: normalized.fadePeak,
        fadePeakDbfs: normalized.fadePeakDbfs,
        gain: normalized.gain,
      },
      pass: tapSummary.pass && normalized.pass,
      reasons: [...tapSummary.reasons, ...normalized.reasons],
      bpfCenterHz: s.bpfCenterHz,
      bpfBandwidthHz: s.bpfBandwidthHz,
      bpfSections: s.bpfSections,
      userAgent: navigator.userAgent,
    };
    console.info("[receiver-check]", summary);
    if (summary.pass) {
      console.info("[receiver-check] PASS");
    } else {
      console.error("[receiver-check] FAIL", summary.reasons);
    }
    setReceiverResult(JSON.stringify(summary, null, 2));
    setStatus(summary.pass ? "Receiver taps check: PASS" : "Receiver taps check: FAIL");
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error("[receiver-check] ERROR", { type: "ConfigError", message: err.message });
      setReceiverResult(`ConfigError: ${err.message}`);
    } else if (err instanceof StageError) {
      console.error("[receiver-check] ERROR", {
        type: "StageError",
        stage: err.stage,
        message: err.message,
        cause: err.cause,
      });
      setReceiverResult(`StageError (${err.stage}): ${err.message}`);
    } else if (err instanceof RangeError) {
      console.error("[receiver-check] ERROR", { type: "RangeError", message: err.message });
      setReceiverResult(`RangeError: ${err.message}`);
    } else {
      console.error("[receiver-check] ERROR", {
        type: "other",
        message: err instanceof Error ? err.message : String(err),
        cause: err,
      });
      setReceiverResult(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
    setStatus("Receiver taps check: ERROR");
  } finally {
    receiverRunning = false;
    if (receiverButtonEl) receiverButtonEl.disabled = false;
  }
}

receiverButtonEl?.addEventListener("click", () => {
  void runReceiverCheck();
});

// Playback (task 7.1): click only. Tuned A / B use a fresh Receiver_State snapshot.
const playAEl = document.getElementById("play-a") as HTMLButtonElement | null;
const playBEl = document.getElementById("play-b") as HTMLButtonElement | null;
const playbackResultEl = document.getElementById("playback-result");
const player = createPlayer();
let playing = false;

function setPlaybackResult(text: string): void {
  if (playbackResultEl) playbackResultEl.textContent = text;
}

function setPlayDisabled(disabled: boolean): void {
  if (playAEl) playAEl.disabled = disabled;
  if (playBEl) playBEl.disabled = disabled;
}

async function runPlayback(label: string, centerHz: number): Promise<void> {
  if (playing) return;
  playing = true;
  setPlayDisabled(true);
  setStatus(`Playing ${label}…`);
  setPlaybackResult("");
  try {
    const state = createReceiverState({ bpfCenterHz: centerHz });
    const s = state.get();
    const rf = await renderSynthesis(defaultStations(), TONE_RENDER_SAMPLES);
    const taps = await renderReceiver(rf, s);
    const samples = normalizeDetectorOutput(taps.hpf, taps.sampleRate);
    const buffer = toPlaybackBuffer(samples);
    const result = await player.play(buffer, s.outputGain, label);
    setPlaybackResult(JSON.stringify(result, null, 2));
    setStatus(`Playback ${label}: ended`);
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error("[playback] ERROR", { type: "ConfigError", message: err.message });
      setPlaybackResult(`ConfigError: ${err.message}`);
    } else if (err instanceof StageError) {
      console.error("[playback] ERROR", {
        type: "StageError",
        stage: err.stage,
        message: err.message,
        cause: err.cause,
      });
      setPlaybackResult(`StageError (${err.stage}): ${err.message}`);
    } else {
      console.error("[playback] ERROR", {
        type: "other",
        message: err instanceof Error ? err.message : String(err),
        cause: err,
      });
      setPlaybackResult(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
    setStatus(`Playback ${label}: ERROR`);
  } finally {
    playing = false;
    setPlayDisabled(false);
  }
}

playAEl?.addEventListener("click", () => {
  void runPlayback("tuned A", CARRIER_A_HZ);
});
playBEl?.addEventListener("click", () => {
  void runPlayback("tuned B", CARRIER_B_HZ);
});

// Speech listening test (task 13.1). Click only; nothing is fetched on page load.
// Uses the same page player as Play tuned A/B, so the overlap rules apply. Errors are
// shown only in the speech section; the tone tests are unaffected.
const speechRefEl = document.getElementById("speech-ref") as HTMLButtonElement | null;
const speechAEl = document.getElementById("speech-a") as HTMLButtonElement | null;
const speechBEl = document.getElementById("speech-b") as HTMLButtonElement | null;
const speechStatusEl = document.getElementById("speech-status");
const speechResultEl = document.getElementById("speech-result");
// Cached Render P output (an audio buffer, not tuning state).
let speechPrefilter: SpeechPrefilterResult | null = null;
let speechRunning = false;

function setSpeechStatus(text: string): void {
  if (speechStatusEl) speechStatusEl.textContent = text;
}

function setSpeechResult(text: string): void {
  if (speechResultEl) speechResultEl.textContent = text;
}

function setSpeechDisabled(disabled: boolean): void {
  for (const el of [speechRefEl, speechAEl, speechBEl]) if (el) el.disabled = disabled;
}

async function runSpeechPlayback(mode: "ref" | "A" | "B"): Promise<void> {
  if (speechRunning) return;
  speechRunning = true;
  setSpeechDisabled(true);
  setSpeechStatus("Preparing speech clip…");
  setSpeechResult("");
  try {
    if (!speechPrefilter) {
      const encoded = await loadSpeechClip();
      speechPrefilter = await renderSpeechPrefilter(encoded);
    }
    const outputGain = createReceiverState().get().outputGain;
    let label: string;
    let samples: Float32Array;
    if (mode === "ref") {
      label = "[speech] Reference (band-limited, not demodulated)";
      samples = referencePlaybackSamples(speechPrefilter.modulator);
    } else {
      label = `[speech] Demodulated, tuned to ${mode}`;
      setSpeechStatus(`Rendering speech run (tuned to ${mode})…`);
      samples = (await runSpeechRun(speechPrefilter.modulator, mode)).samples;
    }
    setSpeechStatus(`Playing ${label}…`);
    const result = await player.play(toPlaybackBuffer(samples), outputGain, label);
    setSpeechResult(JSON.stringify(result, null, 2));
    setSpeechStatus(`${label}: ended`);
  } catch (err) {
    if (err instanceof SpeechClipMissingError) {
      console.error("[speech] clip missing or undecodable", err.cause);
      setSpeechStatus(SPEECH_CLIP_MISSING_MESSAGE);
    } else if (err instanceof ConfigError) {
      console.error("[speech] ERROR", { type: "ConfigError", message: err.message });
      setSpeechStatus(`Speech ConfigError: ${err.message}`);
    } else if (err instanceof StageError) {
      console.error("[speech] ERROR", {
        type: "StageError",
        stage: err.stage,
        message: err.message,
        cause: err.cause,
      });
      setSpeechStatus(`Speech StageError (${err.stage}): ${err.message}`);
    } else {
      console.error("[speech] ERROR", {
        type: "other",
        message: err instanceof Error ? err.message : String(err),
        cause: err,
      });
      setSpeechStatus(`Speech error: ${err instanceof Error ? err.message : String(err)}`);
    }
  } finally {
    speechRunning = false;
    setSpeechDisabled(false);
  }
}

speechRefEl?.addEventListener("click", () => {
  void runSpeechPlayback("ref");
});
speechAEl?.addEventListener("click", () => {
  void runSpeechPlayback("A");
});
speechBEl?.addEventListener("click", () => {
  void runSpeechPlayback("B");
});

// Core Test 1 (task 10.1): FFT peaks of the composite RF buffer. Click only.
// Temporary until task 10.4 (Run tests / m1-report).
const ct1ButtonEl = document.getElementById("ct1-check") as HTMLButtonElement | null;
const ct1ResultEl = document.getElementById("ct1-result");
let ct1Running = false;

function setCt1Result(text: string): void {
  if (ct1ResultEl) ct1ResultEl.textContent = text;
}

async function runCoreTest1(): Promise<void> {
  if (ct1Running) return;
  ct1Running = true;
  if (ct1ButtonEl) ct1ButtonEl.disabled = true;
  setStatus("Running Core Test 1…");
  setCt1Result("");
  try {
    const rf = await renderSynthesis(defaultStations(), TONE_RENDER_SAMPLES);
    const result = coreTest1(rf);
    console.info("[core-test-1]", { ...result, userAgent: navigator.userAgent });
    if (result.status === "PASS") {
      console.info("[core-test-1] PASS");
    } else {
      console.error("[core-test-1] FAIL", result.reasons);
    }
    setCt1Result(JSON.stringify(result, null, 2));
    setStatus(`Core Test 1: ${result.status}`);
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error("[core-test-1] ERROR", { type: "ConfigError", message: err.message });
      setCt1Result(`ConfigError: ${err.message}`);
    } else if (err instanceof StageError) {
      console.error("[core-test-1] ERROR", {
        type: "StageError",
        stage: err.stage,
        message: err.message,
        cause: err.cause,
      });
      setCt1Result(`StageError (${err.stage}): ${err.message}`);
    } else if (err instanceof RangeError) {
      console.error("[core-test-1] ERROR", { type: "RangeError", message: err.message });
      setCt1Result(`RangeError: ${err.message}`);
    } else {
      console.error("[core-test-1] ERROR", {
        type: "other",
        message: err instanceof Error ? err.message : String(err),
        cause: err,
      });
      setCt1Result(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
    setStatus("Core Test 1: ERROR");
  } finally {
    ct1Running = false;
    if (ct1ButtonEl) ct1ButtonEl.disabled = false;
  }
}

ct1ButtonEl?.addEventListener("click", () => {
  void runCoreTest1();
});

// Core Test 2 (task 10.2): recovery quality of the real receiver output. Click only.
// Temporary until task 10.4 (Run tests / m1-report). No audio playback.
const ct2ButtonEl = document.getElementById("ct2-check") as HTMLButtonElement | null;
const ct2ResultEl = document.getElementById("ct2-result");
let ct2Running = false;

function setCt2Result(text: string): void {
  if (ct2ResultEl) ct2ResultEl.textContent = text;
}

async function runCoreTest2Click(): Promise<void> {
  if (ct2Running) return;
  ct2Running = true;
  if (ct2ButtonEl) ct2ButtonEl.disabled = true;
  setStatus("Running Core Test 2…");
  setCt2Result("");
  try {
    const result = await runCoreTest2();
    console.info("[core-test-2]", { ...result, userAgent: navigator.userAgent });
    if (result.status === "PASS") {
      console.info("[core-test-2] PASS");
    } else {
      console.error("[core-test-2] FAIL", result.reasons);
    }
    setCt2Result(JSON.stringify(result, null, 2));
    setStatus(`Core Test 2: ${result.status}`);
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error("[core-test-2] ERROR", { type: "ConfigError", message: err.message });
      setCt2Result(`ConfigError: ${err.message}`);
    } else if (err instanceof StageError) {
      console.error("[core-test-2] ERROR", {
        type: "StageError",
        stage: err.stage,
        message: err.message,
        cause: err.cause,
      });
      setCt2Result(`StageError (${err.stage}): ${err.message}`);
    } else if (err instanceof RangeError) {
      console.error("[core-test-2] ERROR", { type: "RangeError", message: err.message });
      setCt2Result(`RangeError: ${err.message}`);
    } else {
      console.error("[core-test-2] ERROR", {
        type: "other",
        message: err instanceof Error ? err.message : String(err),
        cause: err,
      });
      setCt2Result(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
    setStatus("Core Test 2: ERROR");
  } finally {
    ct2Running = false;
    if (ct2ButtonEl) ct2ButtonEl.disabled = false;
  }
}

ct2ButtonEl?.addEventListener("click", () => {
  void runCoreTest2Click();
});

// Core Test 3 (task 10.3): passband, ACR and DIR. Click only, no audio playback.
// About 18 offline renders; may take a few seconds. Temporary until task 10.4.
const ct3ButtonEl = document.getElementById("ct3-check") as HTMLButtonElement | null;
const ct3ResultEl = document.getElementById("ct3-result");
let ct3Running = false;

function setCt3Result(text: string): void {
  if (ct3ResultEl) ct3ResultEl.textContent = text;
}

async function runCoreTest3Click(): Promise<void> {
  if (ct3Running) return;
  ct3Running = true;
  if (ct3ButtonEl) ct3ButtonEl.disabled = true;
  setStatus("Running Core Test 3…");
  setCt3Result("Running…");
  try {
    const result = await runCoreTest3();
    console.info("[core-test-3]", { ...result, userAgent: navigator.userAgent });
    const status = result.coreTest3.status;
    if (status === "PASS") {
      console.info("[core-test-3] PASS");
    } else if (status === "PASS (design goal not met)") {
      console.info("[core-test-3] PASS (design goal not met)");
    } else {
      console.error("[core-test-3] FAIL", result.coreTest3.reasons);
    }
    setCt3Result(JSON.stringify(result, null, 2));
    setStatus(`Core Test 3: ${status}`);
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error("[core-test-3] ERROR", { type: "ConfigError", message: err.message });
      setCt3Result(`ConfigError: ${err.message}`);
    } else if (err instanceof StageError) {
      console.error("[core-test-3] ERROR", {
        type: "StageError",
        stage: err.stage,
        message: err.message,
        cause: err.cause,
      });
      setCt3Result(`StageError (${err.stage}): ${err.message}`);
    } else if (err instanceof RangeError) {
      console.error("[core-test-3] ERROR", { type: "RangeError", message: err.message });
      setCt3Result(`RangeError: ${err.message}`);
    } else {
      console.error("[core-test-3] ERROR", {
        type: "other",
        message: err instanceof Error ? err.message : String(err),
        cause: err,
      });
      setCt3Result(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
    setStatus("Core Test 3: ERROR");
  } finally {
    ct3Running = false;
    if (ct3ButtonEl) ct3ButtonEl.disabled = false;
  }
}

ct3ButtonEl?.addEventListener("click", () => {
  void runCoreTest3Click();
});

// Run tests (task 10.4): Core Tests 1-3 plus the reproducibility check, one m1-report
// log. Click only, no audio playback. Takes a few seconds (about 30 offline renders).
const runTestsButtonEl = document.getElementById("run-tests") as HTMLButtonElement | null;
const copyReportButtonEl = document.getElementById("copy-report") as HTMLButtonElement | null;
const runTestsResultEl = document.getElementById("run-tests-result");
let runTestsRunning = false;

function setRunTestsResult(text: string): void {
  if (runTestsResultEl) runTestsResultEl.textContent = text;
}

async function runTestsClick(): Promise<void> {
  if (runTestsRunning) return;
  runTestsRunning = true;
  if (runTestsButtonEl) runTestsButtonEl.disabled = true;
  if (copyReportButtonEl) copyReportButtonEl.disabled = true;
  setStatus("Running tests…");
  setRunTestsResult("Running…");
  try {
    const report = await runCoreTests(receiverState);
    if (report.status === "FAIL") {
      console.error(`[m1-report] ${report.status}`, report.reasons);
    } else {
      console.info(`[m1-report] ${report.status}`, report.reasons);
    }
    setRunTestsResult(JSON.stringify(report, null, 2));
    if (resultsTableEl) renderRows(resultsTableEl, reportToRows(report));
    if (copyReportButtonEl) copyReportButtonEl.disabled = false;
    setStatus(`Run tests: ${report.status}`);
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error("[m1-report] ERROR", { type: "ConfigError", message: err.message });
      setRunTestsResult(`ConfigError: ${err.message}`);
    } else if (err instanceof StageError) {
      console.error("[m1-report] ERROR", {
        type: "StageError",
        stage: err.stage,
        message: err.message,
        cause: err.cause,
      });
      setRunTestsResult(`StageError (${err.stage}): ${err.message}`);
    } else if (err instanceof RangeError) {
      console.error("[m1-report] ERROR", { type: "RangeError", message: err.message });
      setRunTestsResult(`RangeError: ${err.message}`);
    } else {
      console.error("[m1-report] ERROR", {
        type: "other",
        message: err instanceof Error ? err.message : String(err),
        cause: err,
      });
      setRunTestsResult(`Error: ${err instanceof Error ? err.message : String(err)}`);
    }
    setStatus("Run tests: ERROR");
  } finally {
    runTestsRunning = false;
    if (runTestsButtonEl) runTestsButtonEl.disabled = false;
  }
}

runTestsButtonEl?.addEventListener("click", () => {
  void runTestsClick();
});

copyReportButtonEl?.addEventListener("click", () => {
  const text = runTestsResultEl?.textContent ?? "";
  void navigator.clipboard.writeText(text).then(
    () => setStatus("Report copied to the clipboard"),
    (e: unknown) => setStatus(`Copy failed: ${e instanceof Error ? e.message : String(e)}`),
  );
});

// Spectrum and tuning (task 12.2). Nothing is rendered on page load: the canvas shows
// a placeholder until "Render spectrum" is clicked.
const canvasEl = document.getElementById("spectrum") as HTMLCanvasElement | null;
const spectrumCtx = canvasEl?.getContext("2d") ?? null;
const renderSpectrumEl = document.getElementById("render-spectrum") as HTMLButtonElement | null;
const tuneAEl = document.getElementById("tune-a") as HTMLButtonElement | null;
const tuneBEl = document.getElementById("tune-b") as HTMLButtonElement | null;
const centerInputEl = document.getElementById("bpf-center") as HTMLInputElement | null;
const applyEl = document.getElementById("bpf-apply") as HTMLButtonElement | null;
const tuningErrorEl = document.getElementById("tuning-error");
const readoutEl = document.getElementById("tuning-readout");

// Cached composite RF samples from the last completed render. This is a signal
// buffer, not tuning state; tuning is only ever read from receiverState.
let cachedRf: Float32Array | null = null;
let spectrumRendering = false;

function drawPlaceholder(): void {
  if (!spectrumCtx || !canvasEl) return;
  spectrumCtx.fillStyle = "#101820";
  spectrumCtx.fillRect(0, 0, canvasEl.width, canvasEl.height);
  spectrumCtx.fillStyle = "#d9e2e8";
  spectrumCtx.font = "14px monospace";
  spectrumCtx.textAlign = "center";
  spectrumCtx.textBaseline = "middle";
  spectrumCtx.fillText(
    'No spectrum yet. Click "Render spectrum".',
    canvasEl.width / 2,
    canvasEl.height / 2,
  );
}

function updateReadout(): void {
  const s = receiverState.get();
  const [lo, hi] = bpfEdgesHz(s.bpfCenterHz, s.bpfBandwidthHz);
  if (readoutEl) {
    readoutEl.textContent =
      `bpfCenterHz ${s.bpfCenterHz} Hz, bandwidth ${s.bpfBandwidthHz} Hz, ` +
      `sections ${s.bpfSections}, edges ${lo} to ${hi} Hz`;
  }
  if (centerInputEl) centerInputEl.value = String(s.bpfCenterHz);
}

function redrawSpectrum(): void {
  if (spectrumCtx && cachedRf) drawSpectrum(spectrumCtx, cachedRf, receiverState);
}

// Overlay follows every Receiver_State change (Req 8.6).
// The handler catches its own errors: a throwing subscriber would propagate out of
// set() after the state is committed (see handoff "Open items").
receiverState.subscribe(() => {
  try {
    redrawSpectrum();
  } catch (err) {
    console.error("[spectrum] redraw ERROR", err);
    setStatus(`Spectrum redraw error: ${err instanceof Error ? err.message : String(err)}`);
  }
  updateReadout();
});

function setTuningError(text: string): void {
  if (tuningErrorEl) tuningErrorEl.textContent = text;
}

function applyCenter(hz: number): void {
  try {
    receiverState.set({ bpfCenterHz: hz });
    setTuningError("");
  } catch (err) {
    // Invalid value: state is unchanged (Req 3.6); show the RangeError message.
    setTuningError(err instanceof Error ? err.message : String(err));
    updateReadout();
  }
}

tuneAEl?.addEventListener("click", () => applyCenter(CARRIER_A_HZ));
tuneBEl?.addEventListener("click", () => applyCenter(CARRIER_B_HZ));
applyEl?.addEventListener("click", () => {
  applyCenter(parseCenterInput(centerInputEl?.value ?? ""));
});
centerInputEl?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") applyCenter(parseCenterInput(centerInputEl.value));
});

async function renderSpectrumClick(): Promise<void> {
  if (spectrumRendering) return;
  spectrumRendering = true;
  if (renderSpectrumEl) renderSpectrumEl.disabled = true;
  setStatus("Rendering spectrum…");
  try {
    const rf = await renderSynthesis(defaultStations(), TONE_RENDER_SAMPLES);
    // Draw only after the render Promise has resolved (Req 8.5).
    cachedRf = rf.getChannelData(0);
    redrawSpectrum();
    setStatus("Spectrum rendered");
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error("[spectrum] ERROR", { type: "ConfigError", message: err.message });
      setStatus(`Spectrum ConfigError: ${err.message}`);
    } else if (err instanceof StageError) {
      console.error("[spectrum] ERROR", {
        type: "StageError",
        stage: err.stage,
        message: err.message,
        cause: err.cause,
      });
      setStatus(`Spectrum StageError (${err.stage}): ${err.message}`);
    } else {
      console.error("[spectrum] ERROR", {
        type: "other",
        message: err instanceof Error ? err.message : String(err),
        cause: err,
      });
      setStatus(`Spectrum error: ${err instanceof Error ? err.message : String(err)}`);
    }
  } finally {
    spectrumRendering = false;
    if (renderSpectrumEl) renderSpectrumEl.disabled = false;
  }
}

renderSpectrumEl?.addEventListener("click", () => {
  void renderSpectrumClick();
});

drawPlaceholder();
updateReadout();
initReceiverCorePanel();
initIirResponsePanel();
initLatencyPanel();

setStatus("Ready");
