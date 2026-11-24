import { mountBandwidthControl } from "./bandwidth-control";
import { getElement } from "./dom";
import { volumeStop, type mountIllustrations } from "./illustrations";
import { dial, type RadioSettings } from "./radio-settings";
import { mountRotaryControl } from "./rotary-control";
import type { TuningFeedback } from "./tuning-feedback";

type RadioCommit = "tuning" | "filter";

interface RadioOptions {
  onChange(settings: Partial<RadioSettings>): void;
  onCommit(kind: RadioCommit): void;
  readTuning(dialKhz: number, selectedKhz: number): TuningFeedback;
}

export function mountRadio({ onChange, onCommit, readTuning }: RadioOptions, artwork: ReturnType<typeof mountIllustrations>) {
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

  function setFrequency(frequencyKhz: number) {
    const snapped = dial.min + Math.round((frequencyKhz - dial.min) / dial.step) * dial.step;
    const frequency = Math.max(dial.min, Math.min(dial.max, snapped));
    if (frequencyValue.value === String(frequency)) return false;
    onChange({ frequencyKhz: frequency });
    return true;
  }

  function setVolume(percent: number) {
    const rounded = Math.max(0, Math.min(100, Math.round(percent)));
    if (volumeValue.value === String(rounded)) return false;
    onChange({ volumePercent: rounded });
    return true;
  }

  const tuning = mountRotaryControl(getElement("dial"), input, setFrequency, () => onCommit("tuning"), paintTuning);
  const volumeDial = mountRotaryControl(getElement("volume-dial"), volume, setVolume, undefined, artwork.volume, volumeStop);
  const filter = mountBandwidthControl((bandwidth) => {
    onChange({ bandwidth });
    onCommit("filter");
  });

  function paintTuning(frequencyKhz: number) {
    artwork.tune(frequencyKhz, input.valueAsNumber, !input.disabled);
    const reading = input.disabled ? undefined : readTuning(frequencyKhz, input.valueAsNumber);
    const locked = reading?.locked ?? false;
    const strength = reading?.strength ?? 0;
    signalMeter.value = Math.round(strength * 100);
    signalValue.textContent = `${signalMeter.value}%`;
    artwork.reception(strength, locked);
    panel.dataset.locked = String(locked);
    tunedLabel.hidden = !locked;
    const announcement = locked ? "Preview station tuned." : "";
    if (!tuning.turning && tuningStatus.textContent !== announcement) tuningStatus.textContent = announcement;
  }

  function tuneDirectly(frequencyKhz: number) {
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
      tuning.finish();
      volumeDial.finish();
    },
    focusDial() { input.focus({ preventScroll: true }); },
    render(settings: RadioSettings, powered: boolean) {
      panel.dataset.powered = String(powered);
      power.textContent = powered ? "On" : "Standby";
      powerSwitch.setAttribute("aria-pressed", String(powered));
      input.disabled = volume.disabled = scaleControl.disabled = down.disabled = up.disabled = !powered;
      down.setAttribute("aria-disabled", String(settings.frequencyKhz === dial.min));
      up.setAttribute("aria-disabled", String(settings.frequencyKhz === dial.max));
      input.value = String(settings.frequencyKhz);
      input.setAttribute("aria-valuetext", `${settings.frequencyKhz} kHz`);
      volume.value = String(settings.volumePercent);
      volume.setAttribute("aria-valuetext", `${settings.volumePercent}% · preview only`);
      frequencyValue.value = powered ? String(settings.frequencyKhz) : "—";
      volumeValue.value = String(settings.volumePercent);
      if (!tuning.turning) paintTuning(settings.frequencyKhz);
      if (!volumeDial.turning) artwork.volume(settings.volumePercent);
      filter.render(settings.bandwidth, powered);
      artwork.filter(settings.bandwidth);
    },
  };
}
