import analyzerBase from "../game-preview/assets/service-bench/bench-analyzer-base.png";
import keyUp from "../game-preview/assets/service-bench/bench-key-up.png";
import keyPressed from "../game-preview/assets/service-bench/bench-key-pressed.png";
import knobCap from "../game-preview/assets/service-bench/bench-knob-cap.png";
import knobMarker from "../game-preview/assets/service-bench/bench-knob-marker.png";
import { assetLayout } from "./asset-layout";

const svgNamespace = "http://www.w3.org/2000/svg";

function sprite(size: number[], crop: number[], className: string, layers: { url: string; state?: string }[]) {
  const svg = document.createElementNS(svgNamespace, "svg");
  svg.setAttribute("viewBox", crop.join(" "));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", className);
  for (const { url, state } of layers) {
    const image = document.createElementNS(svgNamespace, "image");
    image.setAttribute("href", url);
    image.setAttribute("width", String(size[0]));
    image.setAttribute("height", String(size[1]));
    if (state) image.dataset.keyState = state;
    svg.append(image);
  }
  return svg;
}

export function mountAnalyzerArt() {
  const analyzer = document.querySelector<HTMLElement>(".analyzer-face")!;
  const shell = document.createElement("img");
  shell.className = "analyzer-art analyzer-shell-art";
  shell.src = analyzerBase;
  shell.alt = "";
  analyzer.prepend(shell);

  const { key, knob } = assetLayout.analyzerSprites;
  for (const button of analyzer.querySelectorAll<HTMLButtonElement>(".instrument-button")) {
    button.prepend(sprite(key.size, key.crop, "analyzer-art bench-key-art", [
      { url: keyUp, state: "up" },
      { url: keyPressed, state: "pressed" },
    ]));
  }

  for (const host of analyzer.querySelectorAll<HTMLElement>(".knob")) {
    host.prepend(sprite(knob.size, knob.crop, "analyzer-art knob-cap-art", [{ url: knobCap }]));
    host.querySelector(".knob-marker")!.append(
      sprite(knob.size, knob.crop, "analyzer-art knob-direction-art", [{ url: knobMarker }]),
    );
  }
}
