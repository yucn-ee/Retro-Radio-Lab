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
import "./styles.css";

const source = mockMeasurementAdapter;
let state = loadTask("antenna", mockCarrierKhz);

const taskSelect = getElement<HTMLSelectElement>("task-select");
const chapter = getElement("task-chapter");
const objective = getElement("task-objective");
const suggestion = getElement("task-suggestion");
const boboPosition = getElement("bobo-position");
const boboPresence = getElement("bobo-presence");
const reaction = getElement("bobo-reaction");
const progress = getElement<HTMLProgressElement>("repair-progress");
const progressLabel = getElement("repair-label");
const operation = getElement("operation-feedback");
const radioPower = getElement<HTMLButtonElement>("radio-power");
const analyzerPower = getElement<HTMLButtonElement>("analyzer-power");
const modeSelect = getElement<HTMLSelectElement>("mode-select");
const compareButton = getElement<HTMLButtonElement>("compare");
const holdButton = getElement<HTMLButtonElement>("hold");
const bandwidthButtons = [...document.querySelectorAll<HTMLButtonElement>("[data-bandwidth]")];
const shortcutBandwidth = getElement<HTMLSelectElement>("shortcut-bandwidth");
const tuneDown = getElement<HTMLButtonElement>("tune-down");
const tuneUp = getElement<HTMLButtonElement>("tune-up");
const frequency = getElement<HTMLOutputElement>("dial-frequency");
const shortcutFrequency = getElement<HTMLOutputElement>("shortcut-frequency");
const dialNeedle = getElement("dial-needle");
const frequencyDial = getElement<HTMLButtonElement>("frequency-dial");
const signalNeedle = document.querySelector<SVGGElement>("#signal-needle")!;
const receiverMeter = getElement<HTMLMeterElement>("receiver-meter");
const tuned = getElement("tuned-indicator");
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
getElement("crt-source").textContent = source.sourceLabel;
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
const highlighted = [...document.querySelectorAll<HTMLElement>("[data-control]")];

function renderTask() {
  const task = benchTasks[state.taskId];
  taskSelect.value = state.taskId;
  chapter.textContent = task.chapter;
  objective.textContent = task.objective;
  suggestion.textContent = task.suggestion;
  reaction.textContent = task.bobo;
  boboPosition.dataset.present = String(task.present);
  boboPresence.textContent = task.present ? "On the bench" : "Empty spot";
  progress.value = taskOrder.indexOf(state.taskId);
  progressLabel.textContent = `Task snapshot ${progress.value + 1} / ${taskOrder.length}`;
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
  const dialPosition = (receiver.frequencyKhz - dial.min) / (dial.max - dial.min);
  const [needleMin, needleMax] = assetLayout.indicators.signalNeedleAngles;
  const needleAngle = needleMin + (needleMax - needleMin) * liveReading.strengthPercent / 100;
  const [pivotX, pivotY] = assetLayout.indicators.signalNeedlePivotInMeter;
  const [, , meterWidth, meterHeight] = assetLayout.indicators.signalMeterViewBox;
  const [loopX, loopY] = assetLayout.indicators.loopPivotInViewBox;

  setPressed(radioPower, receiver.powered);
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
  for (const key of bandwidthButtons) {
    key.disabled = !receiver.powered;
    setPressed(key, key.dataset.bandwidth === receiver.bandwidth);
  }

  frequency.value = shortcutFrequency.value = currentFrequency;
  frequencyDial.disabled = !receiver.powered;
  frequencyDial.setAttribute("aria-label", `AM frequency dial, ${currentFrequency}`);
  dialNeedle.style.left = `${dialPosition * 100}%`;
  signalNeedle.setAttribute("transform", `rotate(${needleAngle}, ${pivotX * meterWidth}, ${pivotY * meterHeight})`);
  receiverMeter.value = liveReading.strengthPercent;
  tuned.dataset.tuned = String(liveReading.tuned);
  tuned.setAttribute("aria-label", liveReading.tuned ? "Mock station tuned" : "Mock station not tuned");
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
  rotaries.finish();
  state = loadTask(taskSelect.value as TaskId, mockCarrierKhz);
  renderTask();
  render();
});
radioPower.addEventListener("click", () => {
  rotaries.finish();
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

for (const key of bandwidthButtons) {
  key.addEventListener("click", () => selectBandwidth(key.dataset.bandwidth as RadioSettings["bandwidth"]));
}
shortcutBandwidth.addEventListener("change", () => selectBandwidth(shortcutBandwidth.value as RadioSettings["bandwidth"]));
tuneDown.addEventListener("click", () => changeRotary("frequencyKhz", state.receiver.frequencyKhz - dial.step));
tuneUp.addEventListener("click", () => changeRotary("frequencyKhz", state.receiver.frequencyKhz + dial.step));

frequencyDial.addEventListener("click", (event) => {
  if (event.detail === 0) {
    getElement("knob-frequencyKhz").focus();
    return;
  }
  const track = dialNeedle.parentElement!.getBoundingClientRect();
  changeRotary("frequencyKhz", dial.min + (event.clientX - track.left) / track.width * (dial.max - dial.min));
});
frequencyDial.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  changeRotary("frequencyKhz", state.receiver.frequencyKhz + (event.key === "ArrowLeft" ? -dial.step : dial.step));
});

renderTask();
mountBenchViews(() => {
  rotaries.finish();
  render();
});
