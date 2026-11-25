import { mountBobo } from "../game-preview/bobo";
import { mountDeskNote } from "../game-preview/desk-note";
import { mountIllustrations } from "../game-preview/illustrations";
import { mountObjectiveHud } from "../game-preview/objective-hud";
import { mountRadio } from "../game-preview/radio";
import { getElement } from "../game-preview/dom";
import { bandwidths, dial, type RadioSettings } from "../game-preview/radio-settings";
import { assetLayout } from "./asset-layout";
import { loadTask, setAnalysisMode, setRotary, toggleHold, type BenchState, type RotaryParameter } from "./bench-state";
import { mountBenchRotaries } from "./controls";
import { measurementModes, type MeasurementMode } from "./measurements";
import { mockCarrierKhz, mockMeasurementAdapter } from "./mock-adapter";
import { mountScope } from "./scope";
import { benchTasks, taskOrder, type TaskId } from "./tasks";
import { mountBenchViews } from "./views";
import "../game-preview/styles.css";
import "./styles.css";

const source = mockMeasurementAdapter;
let state = loadTask("antenna", mockCarrierKhz);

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

getElement("mock-label").textContent = `${source.sourceLabel} · silent`;
for (const taskId of taskOrder) taskSelect.add(new Option(benchTasks[taskId].title, taskId));
for (const [mode, label] of Object.entries(measurementModes)) modeSelect.add(new Option(label, mode));
for (const [bandwidth, value] of Object.entries(bandwidths)) {
  const label = bandwidth === "medium" ? "Med" : bandwidth[0].toUpperCase() + bandwidth.slice(1);
  shortcutBandwidth.add(new Option(`${label} · ${value} kHz`, bandwidth));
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

const rotaries = mountBenchRotaries(changeRotary);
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
  onCommit() {},
  readTuning(frequencyKhz, selectedKhz) {
    const meter = source.reception({ ...state.receiver, frequencyKhz });
    const selected = frequencyKhz === selectedKhz ? meter : source.reception({ ...state.receiver, frequencyKhz: selectedKhz });
    return { strength: meter.strengthPercent / 100, locked: selected.tuned };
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
  const liveReading = source.reception(receiver);
  const snrText = liveReading.snrDb === null ? "—" : `${liveReading.snrDb.toFixed(1)} dB`;
  const currentFrequency = `${receiver.frequencyKhz} kHz`;
  const [loopX, loopY] = assetLayout.indicators.loopPivotInViewBox;

  radio.render(receiver, receiver.powered);
  setPressed(analyzerPower, analyzer.powered);
  setPressed(compareButton, analyzer.compare);
  setPressed(holdButton, analyzer.held !== null);
  compareButton.disabled = modeSelect.disabled = !analyzer.powered;
  holdButton.disabled = !analyzer.powered || (!receiver.powered && analyzer.held === null);
  modeSelect.value = analyzer.mode;
  shortcutBandwidth.value = receiver.bandwidth;
  shortcutBandwidth.disabled = !receiver.powered;
  tuneDown.disabled = !receiver.powered || receiver.frequencyKhz <= dial.min;
  tuneUp.disabled = !receiver.powered || receiver.frequencyKhz >= dial.max;
  shortcutFrequency.value = currentFrequency;
  loop.setAttribute("transform", `rotate(${receiver.antennaDegrees}, ${loopX}, ${loopY})`);
  loopSignal.textContent = `${liveReading.strengthPercent}%`;
  loopSnr.textContent = snrText;
  rotaries.paint(receiver);

  const frame = !analyzer.powered ? null : (
    analyzer.held?.frame ?? (receiver.powered ? source.frame(receiver, analyzer.mode) : null)
  );
  const reading = analyzer.held?.reading ?? liveReading;
  crt.dataset.powered = String(analyzer.powered);
  crtMode.textContent = measurementModes[analyzer.mode];
  crtState.textContent = analyzer.held ? "Hold" : (frame ? "Live preview" : "Standby");
  crtMetrics.textContent = frame ? `Signal ${reading.strengthPercent}% · SNR ${reading.snrDb?.toFixed(1) ?? "—"} dB` : "";
  crtMessage.hidden = frame !== null;
  crtMessage.textContent = analyzer.powered ? "Switch on the receiver to see the mock signal." : "Analyzer off";
  canvas.hidden = frame === null;
  canvas.setAttribute("aria-label", `${source.sourceLabel}: ${measurementModes[analyzer.mode]}${analyzer.held ? ", held frame" : ""}`);
  legend.replaceChildren();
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
    : `${currentFrequency} · ${liveReading.tuned ? "Mock station tuned" : "Searching the dial"}${analyzer.held ? " · CRT held" : ""}`;
}

taskSelect.addEventListener("change", () => {
  if (!(taskSelect.value in benchTasks)) return;
  finishGestures();
  state = loadTask(taskSelect.value as TaskId, mockCarrierKhz);
  renderTask();
  render();
});
radioPower.addEventListener("click", () => {
  finishGestures();
  update({ ...state, receiver: { ...state.receiver, powered: !state.receiver.powered } });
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
holdButton.addEventListener("click", () => update(toggleHold(state, source)));

function selectBandwidth(bandwidth: RadioSettings["bandwidth"]) {
  if (bandwidth in bandwidths && bandwidth !== state.receiver.bandwidth) {
    update({ ...state, receiver: { ...state.receiver, bandwidth } });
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
  changeRotary("frequencyKhz", state.receiver.frequencyKhz + (event.key === "ArrowLeft" ? -dial.step : dial.step));
});

renderTask();
mountBenchViews((compactFace) => {
  handset = compactFace;
  renderObjective();
  finishGestures();
  render();
});
