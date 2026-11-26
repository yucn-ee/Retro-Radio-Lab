import { getElement } from "../game-preview/dom";
import { mountRotaryControl } from "../game-preview/rotary-control";
import { assetLayout } from "./asset-layout";
import { antennaScale, detectorScale, rotaryLimits, type RotaryParameter } from "./bench-state";
import type { ReceiverStateData } from "../receiver";

const labels = {
  antennaAngleDeg: { name: "Angle", format: (value: number) => `${value}°`, art: "antennaDegrees" },
  detectorTauUs: { name: "Detector RC", format: (value: number) => `${value} µs`, art: "detectorRcMs" },
  audioLpfCutoffHz: { name: "Audio LPF", format: (value: number) => `${value} Hz`, art: "audioLpfHz" },
} as const;

export function mountBenchRotaries(setValue: (value: number) => boolean) {
  const bindings = Array.from(document.querySelectorAll<HTMLElement>("[data-rotary]"), (host) => {
    const parameter = host.dataset.rotary as keyof typeof labels;
    const { name, format, art } = labels[parameter];
    const { pivot, stopDegrees } = assetLayout.rotaries[art];
    const { minCssPx, maxCssPx, maxWidthFraction, maxHeightFraction } =
      assetLayout.rotaryFamilies.inline;
    const { min, max, step } = rotaryLimits[parameter];
    const isAntenna = parameter === "antennaAngleDeg";
    const scale = isAntenna ? antennaScale : parameter === "detectorTauUs" ? detectorScale : undefined;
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
    input.setAttribute("aria-label", isAntenna ? "Antenna orientation" : name);
    input.setAttribute("aria-describedby", "rotary-help");
    input.addEventListener("input", () => {
      if (isAntenna) setValue(input.valueAsNumber);
    });
    if (isAntenna) input.addEventListener("keydown", (event) => {
      if (!["ArrowRight", "ArrowUp", "ArrowLeft", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      const direction = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : -1;
      setValue(input.valueAsNumber + direction);
    });

    const output = document.createElement("output");
    output.className = "rotary-value";
    output.htmlFor.add(input.id);
    output.setAttribute("aria-live", "off");

    knob.append(marker, input);
    host.append(label, knob, output);
    const adjust = (next: number) => isAntenna && setValue(next);
    const gesture = mountRotaryControl(knob, input, adjust, undefined, undefined, stopDegrees, scale);
    const loopGesture = isAntenna
      ? mountRotaryControl(getElement("loop-graphic"), input, adjust, undefined, undefined, stopDegrees, scale)
      : undefined;

    return {
      paint(receiver: Readonly<ReceiverStateData>) {
        const value = receiver[parameter];
        input.value = String(value);
        input.disabled = !isAntenna;
        output.value = isAntenna ? format(value) : "P1";
        input.setAttribute("aria-valuetext", isAntenna ? format(value) : "Unavailable until P1");
        host.title = isAntenna ? "Orientation only · Signal and SNR in P1" : name + " is unavailable until P1";
        const fraction = scale?.toFraction(value) ?? (value - min) / (max - min);
        marker.style.transform = `rotate(${(2 * fraction - 1) * stopDegrees}deg)`;
      },
      finish() {
        gesture.finish();
        loopGesture?.finish();
      },
    };
  });

  return {
    paint(receiver: Readonly<ReceiverStateData>) {
      for (const binding of bindings) binding.paint(receiver);
    },
    finish() {
      for (const binding of bindings) binding.finish();
    },
  };
}
