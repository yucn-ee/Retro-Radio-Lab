import { mountBandwidthControl } from "./bandwidth-control";
import { limitDialAngle, maxDialAngle, minDialAngle, turnDial } from "./dial-gesture";
import { getElement } from "./dom";
import { dial, type RadioSettings } from "./radio-settings";
import type { TuningFeedback } from "./tuning-feedback";

const dialSweep = maxDialAngle - minDialAngle;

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
  const filter = mountBandwidthControl((bandwidth) => {
    onChange({ bandwidth });
    onCommit("filter");
  });
  let renderedFrequencyKhz: number | undefined;
  let hasTuned = false;
  let drag: {
    pointerId: number;
    point: { x: number; y: number };
    angle: number;
    adjusted: boolean;
    grip: "rim" | "hub";
    axis?: "x" | "y";
  } | undefined;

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
    signalMeter.style.setProperty("--signal-strength", strength.toFixed(3));
    const percentage = String(Math.round(strength * 100));
    if (signalMeter.getAttribute("aria-valuenow") !== percentage) signalMeter.setAttribute("aria-valuenow", percentage);
    if (panel.dataset.locked !== String(locked)) panel.dataset.locked = String(locked);
    const announcement = locked ? "Preview station tuned." : "";
    if (!drag && tuningStatus.textContent !== announcement) tuningStatus.textContent = announcement;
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

  function dialPoint(event: PointerEvent, bounds: DOMRect) {
    return {
      x: (2 * (event.clientX - bounds.left)) / bounds.width - 1,
      y: (2 * (event.clientY - bounds.top)) / bounds.height - 1,
    };
  }

  // Start from the current angle so grabbing the dial never moves the tuned station.
  dialControl.addEventListener("pointerdown", (event) => {
    if (drag || input.disabled || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    input.focus({ preventScroll: true });
    dialControl.setPointerCapture(event.pointerId);
    const point = dialPoint(event, dialControl.getBoundingClientRect());
    drag = {
      pointerId: event.pointerId,
      point,
      angle: tuningAngle(input.valueAsNumber),
      adjusted: false,
      grip: Math.hypot(point.x, point.y) < .5 ? "hub" : "rim",
    };
    dialControl.setAttribute("data-turning", "");
  });

  dialControl.addEventListener("pointermove", (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    const bounds = dialControl.getBoundingClientRect();
    const samples = event.getCoalescedEvents?.();
    const startAngle = drag.angle;
    for (const sample of samples?.length ? samples : [event]) {
      const point = dialPoint(sample, bounds);
      if (drag.grip === "rim") {
        drag.angle = turnDial(drag.angle, drag.point, point);
      } else {
        const right = point.x - drag.point.x;
        const up = drag.point.y - point.y;
        // Keep one axis for the entire center drag so drifting off it can't reverse tuning.
        if (!drag.axis) {
          if (Math.max(Math.abs(right), Math.abs(up)) < .065) continue;
          drag.axis = Math.abs(right) >= Math.abs(up) ? "x" : "y";
        }
        drag.angle = limitDialAngle(drag.angle + 60 * (drag.axis === "x" ? right : up));
      }
      drag.point = point;
    }
    if (drag.angle === startAngle) return;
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

  function cancelTurn(event: PointerEvent) {
    if (drag?.pointerId === event.pointerId) finishTurn();
  }

  dialControl.addEventListener("pointercancel", cancelTurn);
  dialControl.addEventListener("lostpointercapture", cancelTurn);

  return {
    cancelGestures() {
      finishTurn();
      filter.cancelDrag();
    },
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
      input.disabled = scaleControl.disabled = down.disabled = up.disabled = !powered;
      // Keep focus on a step button when it reaches an end stop.
      down.setAttribute("aria-disabled", String(!powered || settings.frequencyKhz === dial.min));
      up.setAttribute("aria-disabled", String(!powered || settings.frequencyKhz === dial.max));
      input.value = String(settings.frequencyKhz);
      input.setAttribute("aria-valuetext", `${settings.frequencyKhz} kHz`);
      frequencyValue.value = powered ? String(settings.frequencyKhz) : "—";
      if (!drag) paintDial(tuningAngle(settings.frequencyKhz));
      paintReception(drag ? frequencyAtAngle(drag.angle) : settings.frequencyKhz);
      filter.render(settings.bandwidth, powered);
    },
  };
}
