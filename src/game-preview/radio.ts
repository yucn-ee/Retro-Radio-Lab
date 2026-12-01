import { mountBandwidthControl } from "./bandwidth-control";
import { getElement } from "./dom";
import { volumeStop, type mountIllustrations } from "./illustrations";
import { dial, volumeRange, type RadioSettings } from "./radio-settings";
import { mountRotaryControl } from "./rotary-control";
import type { TuningFeedback } from "./tuning-feedback";

type RadioCommit = "tuning" | "filter";

interface RadioOptions {
  onChange(settings: Partial<RadioSettings>): void;
  onCommit(kind: RadioCommit): void;
  volumeDescription?: string;
  readTuning(dialKhz: number, selectedKhz: number): TuningFeedback;
}

export function mountRadio({ onChange, onCommit, readTuning, volumeDescription = "preview only" }: RadioOptions, artwork: ReturnType<typeof mountIllustrations>) {
  const panel = getElement("radio");
  const power = getElement("power-status");
  const powerSwitch = getElement("receiver-power");
  const input = getElement<HTMLInputElement>("frequency");
  const volume = getElement<HTMLInputElement>("volume");
  const frequencyValue = getElement<HTMLOutputElement>("frequency-value");
  const volumeValue = getElement<HTMLOutputElement>("volume-value");
  const scaleControl = getElement<HTMLButtonElement>("tune-scale");
  const signalMeter = getElement<HTMLMeterElement>("signal-meter");
  const signalValue = getElement("signal-value");
  const tuningStatus = getElement("tuning-status");
  const tunedLabel = getElement("tuned-label");
  const down = getElement<HTMLButtonElement>("tune-down");
  const up = getElement<HTMLButtonElement>("tune-up");

  input.min = String(dial.min);
  input.max = String(dial.max);
  input.step = String(dial.step);
  input.setAttribute("aria-keyshortcuts", "ArrowLeft ArrowRight ArrowUp ArrowDown PageUp PageDown Home End Shift+ArrowRight Shift+ArrowLeft");
  volume.min = String(volumeRange.min);
  volume.max = String(volumeRange.max);
  volume.step = String(volumeRange.step);
  down.setAttribute("aria-label", `Tune down by ${dial.step} kHz`);
  up.setAttribute("aria-label", `Tune up by ${dial.step} kHz`);

  function setFrequency(frequencyKhz: number) {
    const snapped = dial.min + Math.round((frequencyKhz - dial.min) / dial.step) * dial.step;
    const frequency = Math.max(dial.min, Math.min(dial.max, snapped));
    if (frequencyValue.value === String(frequency)) return false;
    onChange({ frequencyKhz: frequency });
    return true;
  }

  function setVolume(gain: number) {
    const rounded = Math.max(volumeRange.min, Math.min(volumeRange.max, Math.round(gain * 100) / 100));
    if (volumeValue.value === rounded.toFixed(2)) return false;
    onChange({ volume: rounded });
    return true;
  }

  // UI sensitivity only: receiver values and the artwork remain on the full 1 kHz dial.
  let fine = false;
  let wheelTimer: ReturnType<typeof setTimeout> | undefined;
  let wheelDelta = 0;
  let wheelChanged = false;
  const assist = document.createElement("div");
  assist.className = "tuning-assist";
  assist.setAttribute("role", "group");
  assist.setAttribute("aria-label", "Precision tuning");
  assist.innerHTML = `<button type="button" class="ui-button" data-fine aria-label="Fine tuning sensitivity" aria-pressed="false" title="Lower drag sensitivity. Shift also enables fine tuning.">Fine</button>
    <button type="button" class="ui-button" data-step="-1" aria-label="Tune down by 1 kHz">−1</button>
    <output aria-label="Selected frequency"></output>
    <button type="button" class="ui-button" data-step="1" aria-label="Tune up by 1 kHz">+1</button>`;
  panel.append(assist);
  const fineButton = assist.querySelector<HTMLButtonElement>("[data-fine]")!;
  fineButton.addEventListener("click", () => {
    fine = !fine;
    fineButton.setAttribute("aria-pressed", String(fine));
  });
  for (const button of assist.querySelectorAll<HTMLButtonElement>("[data-step]")) {
    button.addEventListener("click", () => tuneDirectly(input.valueAsNumber + Number(button.dataset.step)));
  }
  const help = document.getElementById("rotary-help");
  if (help) help.textContent = "Drag around the knob to tune. Fine or Shift lowers sensitivity. Arrows and wheel: 1 kHz. Shift + arrows or Page Up / Down: 10 kHz. The scale sets a coarse frequency.";
  getElement("dial").title = "Drag to tune · Fine / Shift for precision · Wheel 1 kHz";

  const tuning = mountRotaryControl(getElement("dial"), input, setFrequency, () => onCommit("tuning"), paintTuning, undefined, undefined, (event) => fine || event.shiftKey ? .03 : .3);
  const paintVolume = (gain: number) => artwork.volume(gain * 100);
  const volumeDial = mountRotaryControl(getElement("volume-dial"), volume, setVolume, undefined, paintVolume, volumeStop);
  const filter = mountBandwidthControl((bandwidth) => {
    onChange({ bandwidth });
    onCommit("filter");
  });

  function paintTuning(frequencyKhz: number) {
    artwork.tune(input.valueAsNumber, input.valueAsNumber, !input.disabled);
    const reading = input.disabled ? undefined : readTuning(frequencyKhz, input.valueAsNumber);
    const locked = reading?.locked ?? false;
    const strength = reading?.strength ?? 0;
    signalMeter.value = Math.round(strength * 100);
    const unavailable = reading?.strength === null;
    signalMeter.setAttribute("aria-hidden", String(unavailable));
    signalValue.textContent = unavailable ? "Unavailable" : `${signalMeter.value}%`;
    artwork.reception(strength, locked);
    panel.dataset.locked = String(locked);
    tunedLabel.hidden = !locked;
    const announcement = locked ? "Preview station tuned." : "";
    if (!tuning.turning && tuningStatus.textContent !== announcement) tuningStatus.textContent = announcement;
  }

  function finishWheel() {
    clearTimeout(wheelTimer);
    wheelTimer = undefined;
    wheelDelta = 0;
    const changed = wheelChanged;
    wheelChanged = false;
    if (changed && !input.disabled) onCommit("tuning");
  }
  getElement("dial").addEventListener("wheel", (event) => {
    if (input.disabled || tuning.turning || event.ctrlKey) return;
    event.preventDefault();
    wheelDelta += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 200 : 1);
    const steps = Math.trunc(wheelDelta / 40);
    if (steps) {
      wheelDelta -= steps * 40;
      if (setFrequency(input.valueAsNumber - steps * dial.step)) wheelChanged = true;
    }
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(finishWheel, 180);
  }, { passive: false });
  input.addEventListener("keydown", (event) => {
    const direction = event.key === "PageUp" || event.shiftKey && ["ArrowRight", "ArrowUp"].includes(event.key) ? 1
      : event.key === "PageDown" || event.shiftKey && ["ArrowLeft", "ArrowDown"].includes(event.key) ? -1 : 0;
    if (!direction || input.disabled) return;
    event.preventDefault();
    tuneDirectly(input.valueAsNumber + direction * 10);
  });

  function tuneDirectly(frequencyKhz: number) {
    finishWheel();
    tuning.finish();
    if (setFrequency(frequencyKhz)) onCommit("tuning");
  }

  input.addEventListener("input", () => tuneDirectly(input.valueAsNumber));
  volume.addEventListener("input", () => {
    volumeDial.finish();
    setVolume(volume.valueAsNumber);
  });
  down.addEventListener("click", () => tuneDirectly(input.valueAsNumber - dial.step));
  up.addEventListener("click", () => tuneDirectly(input.valueAsNumber + dial.step));
  scaleControl.addEventListener("click", (event) => {
    if (event.detail === 0) return;
    const { left, width } = scaleControl.getBoundingClientRect();
    input.focus({ preventScroll: true });
    tuneDirectly(dial.min + ((event.clientX - left) / width) * (dial.max - dial.min));
  });

  return {
    cancelGestures() {
      finishWheel();
      tuning.finish();
      volumeDial.finish();
    },
    focusDial() { input.focus({ preventScroll: true }); },
    render(settings: RadioSettings, powered: boolean) {
      panel.dataset.powered = String(powered);
      assist.querySelector("output")!.value = `${settings.frequencyKhz} kHz`;
      for (const button of assist.querySelectorAll<HTMLButtonElement>("button")) {
        const step = Number(button.dataset.step ?? 0);
        button.disabled = !powered || (step < 0 && settings.frequencyKhz <= dial.min) || (step > 0 && settings.frequencyKhz >= dial.max);
      }
      power.textContent = powered ? "On" : "Standby";
      powerSwitch.setAttribute("aria-pressed", String(powered));
      input.disabled = volume.disabled = scaleControl.disabled = down.disabled = up.disabled = !powered;
      down.setAttribute("aria-disabled", String(settings.frequencyKhz === dial.min));
      up.setAttribute("aria-disabled", String(settings.frequencyKhz === dial.max));
      input.value = String(settings.frequencyKhz);
      input.setAttribute("aria-valuetext", `${settings.frequencyKhz} kHz`);
      volume.value = String(settings.volume);
      volume.setAttribute("aria-valuetext", `${settings.volume.toFixed(2)} linear gain · ${volumeDescription}`);
      frequencyValue.value = powered ? String(settings.frequencyKhz) : "—";
      volumeValue.value = settings.volume.toFixed(2);
      if (!tuning.turning) paintTuning(settings.frequencyKhz);
      if (!volumeDial.turning) paintVolume(settings.volume);
      filter.render(settings.bandwidth, powered);
      artwork.filter(settings.bandwidth);
    },
  };
}
