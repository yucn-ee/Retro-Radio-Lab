import { getElement } from "./dom";
import { bandwidths, dial, type RadioSettings } from "./radio-settings";
import type { TuningFeedback } from "./tuning-feedback";

const minDialAngle = -150;
const maxDialAngle = 150;
const dialSweep = maxDialAngle - minDialAngle;
const centerDeadZone = 6;
const degreesPerRadian = 180 / Math.PI;

function dialPosition(frequencyKhz: number): number {
  return (frequencyKhz - dial.min) / (dial.max - dial.min);
}

function tuningAngle(frequencyKhz: number): number {
  return minDialAngle + dialPosition(frequencyKhz) * dialSweep;
}

function frequencyAtAngle(angle: number): number {
  return dial.min + ((angle - minDialAngle) / dialSweep) * (dial.max - dial.min);
}

type RadioCommit = "tuning" | "filter";

interface RadioOptions {
  onChange(settings: Partial<RadioSettings>): void;
  onCommit(kind: RadioCommit): void;
  readTuning(dialKhz: number, selectedKhz: number): TuningFeedback;
}

export function mountRadio({ onChange, onCommit, readTuning }: RadioOptions) {
  const panel = getElement("radio");
  const power = getElement("power-status");
  const input = getElement<HTMLInputElement>("frequency");
  const dialControl = getElement("dial");
  const dialHint = getElement("dial-hint");
  const frequencyValue = getElement<HTMLOutputElement>("frequency-value");
  const scale = getElement("frequency-scale");
  const scaleLabels = getElement("scale-labels");
  const scaleControl = getElement<HTMLButtonElement>("tune-scale");
  const signalMeter = getElement("signal-meter");
  const tuningStatus = getElement("tuning-status");
  const down = getElement<HTMLButtonElement>("tune-down");
  const up = getElement<HTMLButtonElement>("tune-up");
  const filter = getElement<HTMLFieldSetElement>("bandwidths");
  const filterValue = getElement("filter-value");
  const presets = Array.from(filter.querySelectorAll<HTMLInputElement>("input"));
  let renderedFrequencyKhz: number | undefined;
  let hasTuned = false;
  let drag: { pointerId: number; lastBearing: number | undefined; angle: number; adjusted: boolean } | undefined;

  input.min = String(dial.min);
  input.max = String(dial.max);
  input.step = String(dial.step);

  for (const frequency of [dial.min, 800, 1000, 1200, 1400, dial.max]) {
    const label = document.createElement("span");
    label.style.left = `${dialPosition(frequency) * 100}%`;
    label.textContent = String(frequency);
    scaleLabels.append(label);
  }

  function setFrequency(frequencyKhz: number): boolean {
    const snapped = dial.min + Math.round((frequencyKhz - dial.min) / dial.step) * dial.step;
    const frequency = Math.max(dial.min, Math.min(dial.max, snapped));
    if (frequency === renderedFrequencyKhz) return false;
    hasTuned = true;
    onChange({ frequencyKhz: frequency });
    return true;
  }

  function paintDial(angle: number) {
    dialControl.style.setProperty("--dial-angle", `${angle}deg`);
    scale.style.setProperty("--needle-position", `${((angle - minDialAngle) / dialSweep) * 100}%`);
  }

  function paintReception(frequencyKhz: number) {
    const reading = input.disabled ? undefined : readTuning(frequencyKhz, input.valueAsNumber);
    const strength = reading?.strength ?? 0;
    const locked = reading?.locked ?? false;
    signalMeter.style.setProperty("--signal-strength", String(strength));
    signalMeter.setAttribute("aria-valuenow", String(Math.round(strength * 100)));
    if (panel.dataset.locked === String(locked)) return;

    panel.dataset.locked = String(locked);
    tuningStatus.textContent = locked ? "Station tuned." : "";
  }

  function finishTurn() {
    if (!drag) return;
    const { pointerId } = drag;
    drag = undefined;
    dialControl.removeAttribute("data-turning");
    if (dialControl.hasPointerCapture(pointerId)) dialControl.releasePointerCapture(pointerId);
    paintDial(tuningAngle(input.valueAsNumber));
    paintReception(input.valueAsNumber);
  }

  function tuneDirectly(frequencyKhz: number) {
    finishTurn();
    if (setFrequency(frequencyKhz)) onCommit("tuning");
  }

  input.addEventListener("input", () => tuneDirectly(input.valueAsNumber));
  down.addEventListener("click", () => tuneDirectly(input.valueAsNumber - dial.step));
  up.addEventListener("click", () => tuneDirectly(input.valueAsNumber + dial.step));

  scaleControl.addEventListener("click", (event) => {
    if (event.detail === 0) return;
    const bounds = scaleControl.getBoundingClientRect();
    input.focus({ preventScroll: true });
    tuneDirectly(dial.min + ((event.clientX - bounds.left) / bounds.width) * (dial.max - dial.min));
  });

  for (const preset of presets) {
    preset.addEventListener("change", () => {
      onChange({ bandwidth: preset.value as RadioSettings["bandwidth"] });
      onCommit("filter");
    });
  }

  function pointerBearing(event: PointerEvent): number | undefined {
    const bounds = dialControl.getBoundingClientRect();
    const x = event.clientX - (bounds.left + bounds.width / 2);
    const y = event.clientY - (bounds.top + bounds.height / 2);
    return Math.hypot(x, y) < centerDeadZone ? undefined : Math.atan2(y, x);
  }

  // Start from the current angle so grabbing the dial never moves the tuned station.
  dialControl.addEventListener("pointerdown", (event) => {
    if (drag || input.disabled || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    input.focus({ preventScroll: true });
    dialControl.setPointerCapture(event.pointerId);
    drag = {
      pointerId: event.pointerId,
      lastBearing: pointerBearing(event),
      angle: tuningAngle(input.valueAsNumber),
      adjusted: false,
    };
    dialControl.setAttribute("data-turning", "");
  });

  dialControl.addEventListener("pointermove", (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    const previous = drag.lastBearing;
    const bearing = pointerBearing(event);
    drag.lastBearing = bearing;
    if (previous === undefined || bearing === undefined) return;

    // Take the shortest signed path across atan2's -π/π seam.
    const delta = bearing - previous;
    const degrees = Math.atan2(Math.sin(delta), Math.cos(delta)) * degreesPerRadian;
    drag.angle = Math.max(minDialAngle, Math.min(maxDialAngle, drag.angle + degrees));
    paintDial(drag.angle);
    const frequency = frequencyAtAngle(drag.angle);
    if (setFrequency(frequency)) drag.adjusted = true;
    else paintReception(frequency);
  });

  dialControl.addEventListener("pointerup", (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    const adjusted = drag.adjusted;
    finishTurn();
    if (adjusted) onCommit("tuning");
  });

  dialControl.addEventListener("lostpointercapture", (event) => {
    if (drag?.pointerId === event.pointerId) finishTurn();
  });

  return {
    finishTurn,
    focusDial() {
      input.focus({ preventScroll: true });
    },
    resetTutorial() {
      hasTuned = false;
    },
    render(settings: RadioSettings, powered: boolean) {
      renderedFrequencyKhz = settings.frequencyKhz;
      panel.dataset.powered = String(powered);
      power.textContent = powered ? "On" : "Standby";
      dialHint.hidden = !powered || hasTuned;
      input.disabled = scaleControl.disabled = down.disabled = up.disabled = filter.disabled = !powered;
      input.value = String(settings.frequencyKhz);
      input.setAttribute("aria-valuetext", `${settings.frequencyKhz} kHz`);
      frequencyValue.value = powered ? String(settings.frequencyKhz) : "—";
      if (!drag) paintDial(tuningAngle(settings.frequencyKhz));
      paintReception(drag ? frequencyAtAngle(drag.angle) : settings.frequencyKhz);
      for (const preset of presets) preset.checked = preset.value === settings.bandwidth;
      filterValue.textContent = `${bandwidths[settings.bandwidth]} kHz`;
    },
  };
}
