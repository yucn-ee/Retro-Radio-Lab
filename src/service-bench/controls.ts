import { getElement } from "../game-preview/dom";
import { mountRotaryControl } from "../game-preview/rotary-control";
import { assetLayout } from "./asset-layout";
import { rotaryLimits, type RotaryParameter } from "./bench-state";
import type { BenchReceiver } from "./measurements";

const labels = {
  frequencyKhz: { name: "Tuning", format: (value: number) => `${value} kHz` },
  volumePercent: { name: "Volume", format: (value: number) => `${value}%` },
  antennaDegrees: { name: "Orientation", format: (value: number) => `${value}°` },
  detectorRcMs: { name: "Detector RC", format: (value: number) => `${value.toFixed(1)} ms` },
  audioLpfHz: { name: "Audio LPF cutoff", format: (value: number) => `${value} Hz` },
} as const;

export function mountBenchRotaries(setValue: (parameter: RotaryParameter, value: number) => boolean) {
  const bindings = Array.from(document.querySelectorAll<HTMLElement>("[data-rotary]"), (host) => {
    const parameter = host.dataset.rotary as RotaryParameter;
    const { name, format } = labels[parameter];
    const { pivot, stopDegrees, family } = assetLayout.rotaries[parameter];
    const { minCssPx, maxCssPx, maxWidthFraction, maxHeightFraction } =
      assetLayout.rotaryFamilies[family as keyof typeof assetLayout.rotaryFamilies];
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
    input.setAttribute("aria-label", parameter === "antennaDegrees" ? "Antenna orientation" : name);
    input.setAttribute("aria-describedby", "rotary-help");
    input.addEventListener("input", () => setValue(parameter, input.valueAsNumber));

    const output = document.createElement("output");
    output.className = "rotary-value";
    output.htmlFor.add(input.id);
    output.setAttribute("aria-live", "off");

    knob.append(marker, input);
    host.append(label, knob, output);
    const commit = (next: number) => setValue(parameter, next);
    const gesture = mountRotaryControl(knob, input, commit, undefined, undefined, stopDegrees);
    const loopGesture = parameter === "antennaDegrees"
      ? mountRotaryControl(getElement("loop-graphic"), input, commit, undefined, undefined, stopDegrees)
      : undefined;

    return {
      paint(receiver: BenchReceiver) {
        const value = receiver[parameter];
        input.value = String(value);
        input.disabled = parameter !== "antennaDegrees" && !receiver.powered;
        output.value = format(value);
        input.setAttribute("aria-valuetext", format(value));
        marker.style.transform = `rotate(${(2 * (value - min) / (max - min) - 1) * stopDegrees}deg)`;
      },
      finish() {
        gesture.finish();
        loopGesture?.finish();
      },
    };
  });

  return {
    paint(receiver: BenchReceiver) {
      for (const binding of bindings) binding.paint(receiver);
    },
    finish() {
      for (const binding of bindings) binding.finish();
    },
  };
}
