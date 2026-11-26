import { mountBobo } from "../game-preview/bobo";
import { mountDeskNote } from "../game-preview/desk-note";
import { mountIllustrations } from "../game-preview/illustrations";
import { mountObjectiveHud } from "../game-preview/objective-hud";
import { mountRadio } from "../game-preview/radio";
import { getElement } from "../game-preview/dom";
import { nominalBandwidthHz, dial, type RadioSettings } from "../game-preview/radio-settings";
import { assetLayout } from "./asset-layout";
import { loadTask, setAnalysisMode, setRotary, toggleHold, type BenchState, type RotaryParameter } from "./bench-state";
import { mountBenchRotaries } from "./controls";
import { createMeasurementFeed } from "./measurement-feed";
import { measurementModes, type MeasurementDisplay, type MeasurementMode } from "./measurements";
import { illustrativeStationSearch, mockCarrierKhz, renderMockMeasurements } from "./mock-adapter";
import { mountScope } from "./scope";
import { benchTasks, taskOrder, type TaskId } from "./tasks";
import { mountBenchViews } from "./views";
import "../game-preview/styles.css";
import "./styles.css";

let state = loadTask("antenna", mockCarrierKhz);
let measurements: MeasurementDisplay = { status: "unavailable", publication: null };

const taskSelect = getElement<HTMLSelectElement>("task-select");
const chapter = getElement("task-chapter");
const fullObjective = getElement("task-objective-full");
const reaction = getElement("bobo-reaction");
const speaker = getElement("bench-speaker");
const repair = getElement("repair");
const progress = getElement<HTMLProgressElement>("repair-progress");
const operation = getElement("operation-feedback");
const radioPower = getElement<HTMLButtonElement>("receiver-power");
const analyzerPower = getElement<HTMLButtonElement>("analyzer-power");
const modeSelect = getElement<HTMLSelectElement>("mode-select");
const compareButton = getElement<HTMLButtonElement>("compare");
const holdButton = getElement<HTMLButtonElement>("hold");
const shortcutBandwidth = getElement<HTMLSelectElement>("shortcut-bandwidth");
const tuneDown = getElement<HTMLButtonElement>("tune-down");
const tuneUp = getElement<HTMLButtonElement>("tune-up");
const shortcutFrequency = getElement<HTMLOutputElement>("shortcut-frequency");
const frequencyDial = getElement<HTMLButtonElement>("tune-scale");
const loop = document.querySelector<SVGGElement>("#loop-rotor")!;
const loopSignal = getElement("antenna-signal");
const loopSnr = getElement("antenna-snr");
const crt = getElement("crt");
const crtMode = getElement("crt-mode");
const crtState = getElement("crt-state");
const crtMetrics = getElement("crt-metrics");
const crtMessage = getElement("crt-message");
const legend = getElement("crt-legend");
const canvas = getElement<HTMLCanvasElement>("crt-canvas");
const scope = mountScope(canvas);
const feed = createMeasurementFeed(renderMockMeasurements, (display) => {
  measurements = display;
  render();
});

for (const taskId of taskOrder) taskSelect.add(new Option(benchTasks[taskId].title, taskId));
for (const [mode, label] of Object.entries(measurementModes)) modeSelect.add(new Option(label, mode));
for (const [bandwidth, hz] of Object.entries(nominalBandwidthHz)) {
  const label = bandwidth === "medium" ? "Med" : bandwidth[0].toUpperCase() + bandwidth.slice(1);
  shortcutBandwidth.add(new Option(`${label} · ${hz / 1000} kHz`, bandwidth));
}
progress.max = taskOrder.length - 1;

function update(next: BenchState) {
  if (next === state) return false;
  state = next;
  render();
  return true;
}

function changeRotary(parameter: RotaryParameter, value: number) {
  return update(setRotary(state, parameter, value));
}

function commitMeasurement() {
  if (state.receiver.powered) feed.request(state.receiver);
}

const rotaries = mountBenchRotaries(changeRotary, commitMeasurement);
const objective = mountObjectiveHud(() => {});
mountDeskNote(() => {});
const bobo = mountBobo((greeted) => {
  reaction.textContent = greeted && state.taskId !== "ending"
    ? "Bobo lifts a paw toward you."
    : benchTasks[state.taskId].bobo;
}, ["bobo"]);
const radio = mountRadio({
  onChange(settings) {
    update({ ...state, receiver: { ...state.receiver, ...settings } });
  },
  onCommit: commitMeasurement,
  readTuning(_frequencyKhz, selectedKhz) {
    const published = measurements.publication;
    return {
      strength: (published?.reading.strengthPercent ?? 0) / 100,
      locked: published?.dialKhz === selectedKhz && published.reading.tuned,
    };
  },
}, mountIllustrations({ positionSceneObjects: false }));

function finishGestures() {
  rotaries.finish();
  radio.cancelGestures();
}
const highlighted = [...document.querySelectorAll<HTMLElement>("[data-control]")];
let handset = false;

function renderObjective() {
  const task = benchTasks[state.taskId];
  fullObjective.textContent = task.objective;
  fullObjective.hidden = !handset;
  objective.render({
    objective: handset ? task.shortObjective : task.objective,
    target: "note",
    clue: task.suggestion,
    canReveal: false,
  });
}

function renderTask() {
  const task = benchTasks[state.taskId];
  taskSelect.value = state.taskId;
  chapter.textContent = task.chapter;
  renderObjective();
  reaction.textContent = task.bobo;
  speaker.textContent = task.present ? "Bobo" : "Inner voice";
  speaker.closest(".narration")!.setAttribute("data-speaker", task.present ? "bobo" : "inner");
  const waiting = state.taskId === "detector" || state.taskId === "audio";
  repair.hidden = waiting;
  progress.hidden = waiting;
  progress.value = taskOrder.indexOf(state.taskId);
  bobo.show(task.present ? ({
    intro: undefined, antenna: undefined, tuning: "free", listener: "bobo",
    filtering: "bobo", detector: "free", audio: "free", farewell: "broadcast", ending: "ending",
  } as const)[state.taskId] : undefined);
  const recommended: readonly string[] = task.controls;
  for (const element of highlighted) element.classList.toggle("is-suggested", recommended.includes(element.dataset.control!));
}

function setPressed(button: HTMLButtonElement, value: boolean) {
  button.setAttribute("aria-pressed", String(value));
}

function render() {
  const { receiver, analyzer } = state;
  const liveReading = receiver.powered ? measurements.publication?.reading : undefined;
  const snrText = liveReading?.snrDb == null ? "—" : `${liveReading.snrDb.toFixed(1)} dB`;
  const currentFrequency = `${receiver.frequencyKhz} kHz`;
  const [loopX, loopY] = assetLayout.indicators.loopPivotInViewBox;
  const mode = analyzer.mode;
  const isSearch = mode === "rf-spectrum";

  radio.render(receiver, receiver.powered);
  setPressed(analyzerPower, analyzer.powered);
  setPressed(compareButton, analyzer.compare);
  setPressed(holdButton, analyzer.held !== null);
  modeSelect.disabled = !analyzer.powered;
  compareButton.disabled = !analyzer.powered || isSearch;
  holdButton.disabled = !analyzer.powered || isSearch || (!measurements.publication && !analyzer.held);
  modeSelect.value = mode;
  shortcutBandwidth.value = receiver.bandwidth;
  shortcutBandwidth.disabled = !receiver.powered;
  tuneDown.disabled = !receiver.powered || receiver.frequencyKhz <= dial.min;
  tuneUp.disabled = !receiver.powered || receiver.frequencyKhz >= dial.max;
  shortcutFrequency.value = currentFrequency;
  loop.setAttribute("transform", `rotate(${receiver.antennaAngleDeg}, ${loopX}, ${loopY})`);
  loopSignal.textContent = liveReading ? `${liveReading.signalDb.toFixed(1)} dB` : "—";
  loopSnr.textContent = snrText;
  rotaries.paint(receiver);

  const publication = analyzer.powered ? analyzer.held?.publication ?? measurements.publication : null;
  const frame = !analyzer.powered ? null : isSearch ? illustrativeStationSearch : publication?.frames[mode] ?? null;
  const status = !analyzer.powered ? "off" : isSearch ? "guide" : analyzer.held ? "hold" : measurements.status;
  const statusLabels = {
    off: "Off", guide: "Illustrative", hold: analyzer.held?.stale ? "Hold · Stale" : "Hold · Illustrative", ready: "Illustrative",
    loading: "Loading", stale: "Stale · Illustrative", unavailable: "Unavailable",
  };
  crt.dataset.powered = String(analyzer.powered);
  crt.dataset.measurementStatus = status;
  crtMode.textContent = measurementModes[mode];
  crtState.textContent = statusLabels[status];
  const publishedSnr = publication?.reading.snrDb;
  crtMetrics.textContent = status === "guide" ? "Full-band guide" : !publication ? ""
    : mode === "rf-filter" ? `Dial ${publication.dialKhz} kHz`
    : publishedSnr == null ? "SNR —" : `SNR ${publishedSnr.toFixed(1)} dB`;
  crtMessage.hidden = frame !== null;
  crtMessage.textContent = !analyzer.powered ? "Analyzer off" : status === "loading" ? "Waiting for mock data…"
    : receiver.powered ? "Measurement unavailable." : "Switch on the receiver to see the mock signal.";
  canvas.hidden = frame === null;
  canvas.setAttribute("aria-label", `Illustrative mock data: ${measurementModes[mode]}${analyzer.held ? ", held frame" : ""}`);
  legend.replaceChildren();
  frame?.stations?.forEach((station, index) => {
    const entry = document.createElement("span");
    entry.dataset.trace = index ? "reference" : "guide";
    entry.textContent = `${station.dialKhz} ${station.shortLabel}`;
    entry.title = station.label;
    legend.append(entry);
  });
  for (const trace of frame?.traces ?? []) {
    if (trace.role === "reference" && !analyzer.compare) continue;
    const entry = document.createElement("span");
    entry.dataset.trace = trace.role;
    entry.textContent = trace.label;
    legend.append(entry);
  }
  scope.show(frame, analyzer.compare);

  operation.textContent = !receiver.powered
    ? "Receiver in standby."
    : `${currentFrequency} · ${measurements.publication?.dialKhz === receiver.frequencyKhz && liveReading?.tuned ? "Mock station tuned" : "Searching the dial"}${analyzer.held ? " · CRT held" : ""}`;
}

taskSelect.addEventListener("change", () => {
  if (!(taskSelect.value in benchTasks)) return;
  finishGestures();
  state = loadTask(taskSelect.value as TaskId, mockCarrierKhz);
  renderTask();
  feed.request(state.receiver);
});
radioPower.addEventListener("click", () => {
  finishGestures();
  update({ ...state, receiver: { ...state.receiver, powered: !state.receiver.powered } });
  feed.request(state.receiver);
});
analyzerPower.addEventListener("click", () => update({
  ...state, analyzer: { ...state.analyzer, powered: !state.analyzer.powered, held: null },
}));
modeSelect.addEventListener("change", () => {
  if (modeSelect.value in measurementModes) update(setAnalysisMode(state, modeSelect.value as MeasurementMode));
});
compareButton.addEventListener("click", () => update({
  ...state, analyzer: { ...state.analyzer, compare: !state.analyzer.compare },
}));
holdButton.addEventListener("click", () => update(toggleHold(state, measurements)));

function selectBandwidth(bandwidth: RadioSettings["bandwidth"]) {
  if (bandwidth in nominalBandwidthHz && bandwidth !== state.receiver.bandwidth) {
    update({ ...state, receiver: { ...state.receiver, bandwidth } });
    commitMeasurement();
  }
}

shortcutBandwidth.addEventListener("change", () => selectBandwidth(shortcutBandwidth.value as RadioSettings["bandwidth"]));

frequencyDial.tabIndex = 0;
frequencyDial.addEventListener("click", (event) => {
  if (event.detail === 0) radio.focusDial();
});
frequencyDial.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  if (changeRotary("frequencyKhz", state.receiver.frequencyKhz + (event.key === "ArrowLeft" ? -dial.step : dial.step))) {
    commitMeasurement();
  }
});

renderTask();
mountBenchViews((compactFace) => {
  handset = compactFace;
  renderObjective();
  finishGestures();
  render();
});
commitMeasurement();
