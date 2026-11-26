import { mountBobo } from "../game-preview/bobo";
import { mountDeskNote } from "../game-preview/desk-note";
import { mountIllustrations } from "../game-preview/illustrations";
import { mountObjectiveHud } from "../game-preview/objective-hud";
import { mountRadio } from "../game-preview/radio";
import { getElement } from "../game-preview/dom";
import { GAME_DIAL, RF_FILTER_TABLE, createReceiverState, type RfBandwidthSetting, type TaggedSeries } from "../receiver";
import { assetLayout } from "./asset-layout";
import { sameRFSettings, toggleHold, wrapAntennaAngle } from "./bench-state";
import { mountBenchRotaries } from "./controls";
import { createMeasurementFeed, type MeasurementDisplay, type MeasurementPublication } from "./measurement-feed";
import { measurementModes, stationSearch, type MeasurementMode } from "./measurements";
import { createBenchPlayback } from "./playback";
import { readRadioSettings, setRadioSettings } from "./receiver-control-adapter";
import { mountScope } from "./scope";
import { benchTasks, taskOrder, type TaskId } from "./tasks";
import { mountBenchViews } from "./views";
import "../game-preview/styles.css";
import "./styles.css";

const receiver = createReceiverState();
let taskId: TaskId = "intro";
let analyzerOn = true;
let mode: MeasurementMode = benchTasks.intro.mode;
let compare = true;
let held: MeasurementPublication | null = null;
let measurements: MeasurementDisplay = { status: "unavailable", publication: null };
let audioBlocked = false;
let powerCycle = 0;
let handset = false;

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
const audioLabel = getElement("bench-audio-status");
const canvas = getElement<HTMLCanvasElement>("crt-canvas");
const scope = mountScope(canvas);
const playback = createBenchPlayback();

function currentPublication() {
  const settings = receiver.get();
  const { status, publication } = measurements;
  return settings.power && status === "ready" && publication && sameRFSettings(settings, publication.settings)
    ? publication : null;
}

function playCurrent() {
  const publication = currentPublication();
  const audio = publication?.result.audioOutput;
  if (audio?.tag !== "measured") return;
  try {
    if (playback.play(audio.data, receiver.get().volume)) audioBlocked = false;
  } catch {
    audioBlocked = true;
  }
}

const feed = createMeasurementFeed((display) => {
  measurements = display;
  playCurrent();
  render();
});

for (const id of taskOrder) taskSelect.add(new Option(benchTasks[id].title, id));
for (const [value, label] of Object.entries(measurementModes)) modeSelect.add(new Option(label, value));
for (const [bandwidth, { bandwidthHz }] of Object.entries(RF_FILTER_TABLE)) {
  const label = bandwidth === "medium" ? "Med" : bandwidth[0].toUpperCase() + bandwidth.slice(1);
  shortcutBandwidth.add(new Option(`${label} · ${bandwidthHz / 1000} kHz`, bandwidth));
}
progress.max = taskOrder.length - 1;

function commitMeasurement() {
  if (!receiver.get().power) return;
  playback.stop();
  feed.request(receiver.get());
}

const rotaries = mountBenchRotaries((angle) => {
  const antennaAngleDeg = wrapAntennaAngle(angle);
  if (!Number.isFinite(antennaAngleDeg) || antennaAngleDeg === receiver.get().antennaAngleDeg) return false;
  receiver.set({ antennaAngleDeg });
  return true;
});
const objective = mountObjectiveHud(() => {});
mountDeskNote(() => {});
const bobo = mountBobo((greeted) => {
  reaction.textContent = greeted && taskId !== "ending" ? "Bobo lifts a paw toward you." : benchTasks[taskId].bobo;
}, ["bobo"]);
const radio = mountRadio({
  onChange: (settings) => setRadioSettings(receiver, settings),
  onCommit: commitMeasurement,
  readTuning() {
    const result = currentPublication()?.result;
    const strength = result?.signalStrengthDb;
    return {
      strength: strength?.tag === "measured" ? Math.min(1, 10 ** (strength.data / 20)) : null,
      locked: result?.tuningOffsetHz.tag === "measured",
    };
  },
  volumeDescription: "playback only",
}, mountIllustrations({ positionSceneObjects: false }));

function finishGestures() {
  rotaries.finish();
  radio.cancelGestures();
}
const highlighted = [...document.querySelectorAll<HTMLElement>("[data-control]")];

function renderObjective() {
  const task = benchTasks[taskId];
  const poweredIntro = taskId === "intro" && receiver.get().power;
  const instruction = poweredIntro ? "Sweep the dial and watch the analyzer." : task.objective;
  fullObjective.textContent = instruction;
  fullObjective.hidden = !handset;
  objective.render({
    objective: handset && !poweredIntro ? task.shortObjective : instruction,
    target: "note",
    clue: poweredIntro ? "Tuning dial" : task.suggestion,
    canReveal: false,
  });
}

function renderTask() {
  const task = benchTasks[taskId];
  taskSelect.value = taskId;
  chapter.textContent = task.chapter;
  renderObjective();
  reaction.textContent = task.bobo;
  speaker.textContent = task.present ? "Bobo" : "Inner voice";
  speaker.closest(".narration")!.setAttribute("data-speaker", task.present ? "bobo" : "inner");
  const waiting = taskId === "detector" || taskId === "audio";
  repair.hidden = waiting;
  progress.hidden = waiting;
  progress.value = taskOrder.indexOf(taskId);
  bobo.show(task.present ? ({
    intro: undefined, antenna: undefined, tuning: "free", listener: "bobo",
    filtering: "bobo", detector: "free", audio: "free", farewell: "broadcast", ending: "ending",
  } as const)[taskId] : undefined);
  const recommended: readonly string[] = task.controls;
  for (const element of highlighted) element.classList.toggle("is-suggested", recommended.includes(element.dataset.control!));
}

function setPressed(button: HTMLButtonElement, value: boolean) {
  button.setAttribute("aria-pressed", String(value));
}

function render() {
  const settings = receiver.get();
  const live = currentPublication()?.result;
  const formatReading = (reading: TaggedSeries<number> | null | undefined) =>
    reading?.tag === "measured" ? `${reading.data.toFixed(1)} ${reading.unit}` : "P1";
  const currentFrequency = `${settings.tuningKhz} kHz`;
  const [loopX, loopY] = assetLayout.indicators.loopPivotInViewBox;
  const isSearch = mode === "rf-spectrum";
  const publication = analyzerOn && settings.power ? held ?? measurements.publication : null;

  radio.render(readRadioSettings(settings), settings.power);
  setPressed(analyzerPower, analyzerOn);
  setPressed(compareButton, compare);
  setPressed(holdButton, held !== null);
  modeSelect.disabled = !analyzerOn;
  compareButton.disabled = !analyzerOn || isSearch || !publication;
  holdButton.disabled = !analyzerOn || isSearch || !publication;
  modeSelect.value = mode;
  shortcutBandwidth.value = settings.rfBandwidthSetting;
  shortcutBandwidth.disabled = !settings.power;
  tuneDown.disabled = !settings.power || settings.tuningKhz <= GAME_DIAL.min;
  tuneUp.disabled = !settings.power || settings.tuningKhz >= GAME_DIAL.max;
  shortcutFrequency.value = currentFrequency;
  loop.setAttribute("transform", `rotate(${settings.antennaAngleDeg}, ${loopX}, ${loopY})`);
  loopSignal.textContent = formatReading(live?.signalStrengthDb);
  loopSnr.textContent = formatReading(live?.snrDb);
  rotaries.paint(settings);

  const frame = !analyzerOn ? null : mode === "rf-spectrum" ? stationSearch : publication?.frames[mode] ?? null;
  const status = !analyzerOn ? "off" : isSearch ? "guide" : held ? "hold"
    : !settings.power ? "unavailable"
    : measurements.status === "ready" && !live ? "stale" : measurements.status;
  const statusLabels = {
    off: "Off", guide: "Illustrative", hold: held?.result.stale ? "Hold · Stale" : "Hold · Measured",
    ready: "Measured", loading: publication ? "Loading · Prior" : "Loading", stale: "Stale", unavailable: "Unavailable",
  };
  crt.dataset.powered = String(analyzerOn);
  crt.dataset.measurementStatus = status;
  crtMode.textContent = measurementModes[mode];
  crtState.textContent = statusLabels[status];
  crtMetrics.textContent = !analyzerOn ? "" : status === "guide" ? "Full-band guide"
    : mode === "detector-output" ? "RC in P1" : mode === "audio-output" ? "LPF in P1"
    : publication && mode === "rf-filter" ? `Dial ${publication.settings.tuningKhz} kHz` : "";
  crtMetrics.title = publication && !isSearch
    ? `${publication.settings.tuningKhz} dial kHz · ${publication.settings.bpfBandwidthHz} Hz effective RF bandwidth`
    : "";
  crtMessage.hidden = frame !== null;
  crtMessage.textContent = !analyzerOn ? "Analyzer off" : status === "loading" ? "Rendering receiver…"
    : settings.power ? "Measurement unavailable." : "Switch on the receiver to measure.";
  canvas.hidden = frame === null;
  canvas.setAttribute("aria-label", `${statusLabels[status]} · ${measurementModes[mode]}`);
  legend.replaceChildren();
  frame?.stations?.forEach((station, index) => {
    const entry = document.createElement("span");
    entry.dataset.trace = index ? "reference" : "guide";
    entry.textContent = `${station.dialKhz} ${station.shortLabel}`;
    entry.title = station.label;
    legend.append(entry);
  });
  for (const trace of frame?.traces ?? []) {
    if (trace.role === "reference" && !compare) continue;
    const entry = document.createElement("span");
    entry.dataset.trace = trace.role;
    entry.textContent = trace.tag === "illustrative" ? `${trace.label} (illustr.)` : trace.label;
    entry.title = `${trace.label} · ${trace.tag} · ${trace.unit}`;
    legend.append(entry);
  }
  scope.show(frame, compare);

  const audioStatus = !settings.power ? "P0 · Receiver standby" : audioBlocked ? "P0 · Audio unavailable"
    : live ? "P0 · DSP audio" : measurements.status === "loading" ? "P0 · Rendering" : "P0 · Awaiting measure";
  if (audioLabel.textContent !== audioStatus) audioLabel.textContent = audioStatus;
  operation.textContent = !settings.power ? "Receiver in standby."
    : `${currentFrequency} · ${live?.tuningOffsetHz.tag === "measured" ? "Station received" : "Searching the dial"}${held ? " · CRT held" : ""}`;
}

let previous = receiver.get();
receiver.subscribe((next) => {
  const before = previous;
  previous = next;
  if (before.power !== next.power) renderObjective();
  if (!next.power && before.power) {
    held = null;
    playback.stop();
    feed.clear();
    return;
  }
  if (!sameRFSettings(before, next)) playback.stop();
  if (before.volume !== next.volume) playback.setVolume(next.volume);
  render();
});

taskSelect.addEventListener("change", () => {
  if (!(taskSelect.value in benchTasks)) return;
  finishGestures();
  taskId = taskSelect.value as TaskId;
  mode = benchTasks[taskId].mode;
  held = null;
  renderTask();
  render();
});
radioPower.addEventListener("click", () => {
  finishGestures();
  const cycle = ++powerCycle;
  if (receiver.get().power) {
    receiver.set({ power: false });
    return;
  }
  audioBlocked = false;
  void playback.unlock().then(() => {
    if (cycle !== powerCycle) return;
    playCurrent();
    render();
  }).catch(() => {
    if (cycle !== powerCycle) return;
    audioBlocked = true;
    render();
  });
  receiver.set({ power: true });
  commitMeasurement();
});
analyzerPower.addEventListener("click", () => {
  analyzerOn = !analyzerOn;
  held = null;
  render();
});
modeSelect.addEventListener("change", () => {
  if (!(modeSelect.value in measurementModes)) return;
  mode = modeSelect.value as MeasurementMode;
  held = null;
  render();
});
compareButton.addEventListener("click", () => {
  compare = !compare;
  render();
});
holdButton.addEventListener("click", () => {
  held = toggleHold(held, measurements.publication);
  render();
});

shortcutBandwidth.addEventListener("change", () => {
  const rfBandwidthSetting = shortcutBandwidth.value as RfBandwidthSetting;
  if (rfBandwidthSetting in RF_FILTER_TABLE && rfBandwidthSetting !== receiver.get().rfBandwidthSetting) {
    receiver.set({ rfBandwidthSetting });
    commitMeasurement();
  }
});

frequencyDial.tabIndex = 0;
frequencyDial.addEventListener("click", (event) => {
  if (event.detail === 0) radio.focusDial();
});
frequencyDial.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  const offset = event.key === "ArrowLeft" ? -GAME_DIAL.step : GAME_DIAL.step;
  const tuningKhz = receiver.get().tuningKhz + offset;
  if (tuningKhz >= GAME_DIAL.min && tuningKhz <= GAME_DIAL.max) {
    receiver.set({ tuningKhz });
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
