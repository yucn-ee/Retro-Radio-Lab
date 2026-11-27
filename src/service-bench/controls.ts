import { assetLayout } from "./asset-layout";
import { detectorScale, rotaryLimits, type RotaryParameter } from "./bench-state";
import type { ReceiverStateData } from "../receiver";

const labels = {
  detectorTauUs: { name: "Detector RC", art: "detectorRcMs" },
  audioLpfCutoffHz: { name: "Audio LPF", art: "audioLpfHz" },
} as const;

export function mountBenchRotaries() {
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
    input.disabled = true;
    input.setAttribute("aria-valuetext", "Unavailable until P1");
    host.title = name + " is unavailable until P1";

    const output = document.createElement("output");
    output.className = "rotary-value";
    output.htmlFor.add(input.id);
    output.setAttribute("aria-live", "off");
    output.value = "P1";

    knob.append(marker, input);
    host.append(label, knob, output);
    // These controls keep the state-derived artwork positions until P1 enables calibration.
    return (receiver: Readonly<ReceiverStateData>) => {
      const value = receiver[parameter];
      input.value = String(value);
      const fraction = parameter === "detectorTauUs" ? detectorScale.toFraction(value) : (value - min) / (max - min);
      marker.style.transform = `rotate(${(2 * fraction - 1) * stopDegrees}deg)`;
    };
  });

  return (receiver: Readonly<ReceiverStateData>) => {
    for (const paint of bindings) paint(receiver);
  };
}
