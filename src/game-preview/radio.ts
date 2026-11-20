import { getElement } from "./dom";
import { bandwidths, dial, type RadioSettings } from "./story";

function dialPosition(frequencyKhz: number): number {
  return (frequencyKhz - dial.min) / (dial.max - dial.min);
}

export function mountRadio(onChange: (settings: Partial<RadioSettings>) => void) {
  const panel = getElement("radio");
  const power = getElement("power-status");
  const input = getElement<HTMLInputElement>("frequency");
  const dialControl = getElement("dial");
  const frequencyValue = getElement<HTMLOutputElement>("frequency-value");
  const scale = getElement("frequency-scale");
  const scaleLabels = getElement("scale-labels");
  const scaleControl = getElement<HTMLButtonElement>("tune-scale");
  const down = getElement<HTMLButtonElement>("tune-down");
  const up = getElement<HTMLButtonElement>("tune-up");
  const filter = getElement<HTMLFieldSetElement>("bandwidths");
  const filterValue = getElement("filter-value");
  const presets = Array.from(filter.querySelectorAll<HTMLInputElement>("input"));

  input.min = String(dial.min);
  input.max = String(dial.max);
  input.step = String(dial.step);

  for (const frequency of [dial.min, 800, 1000, 1200, 1400, dial.max]) {
    const label = document.createElement("span");
    label.style.left = `${dialPosition(frequency) * 100}%`;
    label.textContent = String(frequency);
    scaleLabels.append(label);
  }

  function setFrequency(frequencyKhz: number) {
    const snapped = dial.min + Math.round((frequencyKhz - dial.min) / dial.step) * dial.step;
    onChange({ frequencyKhz: Math.max(dial.min, Math.min(dial.max, snapped)) });
  }

  input.addEventListener("input", () => setFrequency(input.valueAsNumber));
  down.addEventListener("click", () => setFrequency(input.valueAsNumber - dial.step));
  up.addEventListener("click", () => setFrequency(input.valueAsNumber + dial.step));

  scaleControl.addEventListener("click", (event) => {
    if (event.detail === 0) return;
    const bounds = scaleControl.getBoundingClientRect();
    setFrequency(dial.min + ((event.clientX - bounds.left) / bounds.width) * (dial.max - dial.min));
    input.focus({ preventScroll: true });
  });

  for (const preset of presets) {
    preset.addEventListener("change", () => {
      onChange({ bandwidth: preset.value as RadioSettings["bandwidth"] });
    });
  }

  let drag: { pointer: number; x: number; y: number; frequencyKhz: number } | undefined;

  // Preserve native range semantics and keyboard handling, with a relative dial drag for pointers.
  dialControl.addEventListener("pointerdown", (event) => {
    if (input.disabled || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    input.focus({ preventScroll: true });
    dialControl.setPointerCapture(event.pointerId);
    drag = { pointer: event.pointerId, x: event.clientX, y: event.clientY, frequencyKhz: input.valueAsNumber };
  });

  dialControl.addEventListener("pointermove", (event) => {
    if (drag?.pointer !== event.pointerId) return;
    const distance = event.clientX - drag.x + drag.y - event.clientY;
    setFrequency(drag.frequencyKhz + (distance / 4) * dial.step);
  });

  dialControl.addEventListener("lostpointercapture", (event) => {
    if (drag?.pointer === event.pointerId) drag = undefined;
  });

  return {
    render(settings: RadioSettings, powered: boolean) {
      const position = dialPosition(settings.frequencyKhz);
      panel.dataset.powered = String(powered);
      power.textContent = powered ? "Powered · preview" : "Standby";
      input.disabled = scaleControl.disabled = down.disabled = up.disabled = filter.disabled = !powered;
      input.value = String(settings.frequencyKhz);
      input.setAttribute("aria-valuetext", `${settings.frequencyKhz} kHz`);
      frequencyValue.value = powered ? String(settings.frequencyKhz) : "—";
      scale.style.setProperty("--needle-position", `${position * 100}%`);
      dialControl.style.setProperty("--dial-angle", `${-136 + position * 272}deg`);
      for (const preset of presets) preset.checked = preset.value === settings.bandwidth;
      filterValue.textContent = `${bandwidths[settings.bandwidth]} kHz`;
    },
  };
}
