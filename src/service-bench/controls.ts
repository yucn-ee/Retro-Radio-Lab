import { assetLayout } from "./asset-layout";
import { detectorScale, rotaryLimits, type RotaryParameter } from "./bench-state";
import { mountRotaryControl } from "../game-preview/rotary-control";
import type { StoryDirectorSnapshot, ReceiverStateData } from "../receiver";

const labels = {
  detectorTauUs: { name: "Detector RC", art: "detectorRcMs" },
  audioLpfCutoffHz: { name: "Audio LPF", art: "audioLpfHz" },
} as const;

export function mountBenchRotaries(onChange: (parameter: RotaryParameter, value: number) => void, onCommit: (parameter: RotaryParameter) => void) {
  const bindings = Array.from(document.querySelectorAll<HTMLElement>("[data-rotary]"), (host) => {
    const parameter = host.dataset.rotary as keyof typeof labels;
    const { name, art } = labels[parameter];
    const { pivot, stopDegrees } = assetLayout.rotaries[art];
    const { minCssPx, maxCssPx, maxWidthFraction, maxHeightFraction } =
      assetLayout.rotaryFamilies.inline;
    const { min, max, step } = rotaryLimits[parameter];
    host.style.setProperty("--pivot-x", `${100 * pivot[0]}%`);
    host.style.setProperty("--pivot-y", `${100 * pivot[1]}%`);
    host.style.setProperty("--knob-size", `clamp(${minCssPx}px, min(${100 * maxWidthFraction}cqw, ${100 * maxHeightFraction}cqh), ${maxCssPx}px)`);

    const label = document.createElement("span");
    label.className = "rotary-label";
    label.textContent = name;

    const knob = document.createElement("div");
    knob.className = "knob";

    const marker = document.createElement("span");
    marker.className = "knob-marker";
    marker.setAttribute("aria-hidden", "true");

    const input = document.createElement("input");
    input.type = "range";
    input.id = `knob-${parameter}`;
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.setAttribute("aria-label", name);
    input.setAttribute("aria-describedby", "rotary-help");


    const output = document.createElement("output");
    output.className = "rotary-value";
    output.htmlFor.add(input.id);
    output.setAttribute("aria-live", "off");


    knob.append(marker, input);
    host.append(label, knob, output);
    const setValue = (raw: number) => {
      if (input.disabled) return false;
      const value = Math.max(min, Math.min(max, Math.round(raw / step) * step));
      onChange(parameter, value);
      return true;
    };
    const rotary = mountRotaryControl(knob, input, setValue, () => onCommit(parameter), undefined, stopDegrees,
      parameter === "detectorTauUs" ? detectorScale : undefined);
    input.addEventListener("input", () => { setValue(input.valueAsNumber); onCommit(parameter); });
    return (receiver: Readonly<ReceiverStateData>, availability?: StoryDirectorSnapshot["controls"]) => {
      const value = receiver[parameter];
      const access = availability?.[parameter];
      input.disabled = !receiver.power || access?.enabled === false;
      const reasons = {
        "before-task-d": "Available when detector calibration begins.", "before-task-e": "Available when audio calibration begins.",
        "press-begin": "Choose Begin calibration to use this control.", "calibration-complete": "Calibration recorded.",
      };
      host.title = access?.reasonKey ? reasons[access.reasonKey] : name;
      input.setAttribute("aria-description", host.title);
      host.dataset.locked = String(input.disabled);
      input.value = String(value);
      output.value = `${value} ${parameter === "detectorTauUs" ? "µs" : "Hz"}`;
      input.setAttribute("aria-valuetext", output.value);
      if (input.disabled) rotary.finish();
      const fraction = parameter === "detectorTauUs" ? detectorScale.toFraction(value) : (value - min) / (max - min);
      marker.style.transform = `rotate(${(2 * fraction - 1) * stopDegrees}deg)`;
    };
  });

  return (receiver: Readonly<ReceiverStateData>, availability?: StoryDirectorSnapshot["controls"]) => {
    for (const paint of bindings) paint(receiver, availability);
  };
}
