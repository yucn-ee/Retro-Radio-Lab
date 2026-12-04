import assetLayout from "./asset-layout.json";

type Rect = readonly number[];

interface PanelVariant {
  readonly size: readonly number[];
  readonly parts: Readonly<Record<string, Rect>>;
}

function place(element: HTMLElement, [x, y, width, height]: Rect) {
  Object.assign(element.style, {
    left: `${x * 100}%`,
    top: `${y * 100}%`,
    width: `${width * 100}%`,
    height: `${height * 100}%`,
  });
}

function placeChildren(parent: HTMLElement, parts: Readonly<Record<string, Rect>>) {
  for (const element of parent.querySelectorAll<HTMLElement>(":scope > [data-asset-part]")) {
    const part = element.dataset.assetPart!;
    if (!parts[part]) throw new Error(`Missing service bench asset bounds for ${part}`);
    place(element, parts[part]);
  }
}

const panels: Record<string, { standard: PanelVariant; compact?: PanelVariant }> = assetLayout.panels;

export function applyAssetLayout(compact: boolean) {
  const composition: Readonly<Record<string, Rect>> = assetLayout.scene.parts;
  for (const element of document.querySelectorAll<HTMLElement>("[data-scene-part]")) {
    const [x, y, width, height] = composition[element.dataset.scenePart!];
    element.style.setProperty("--scene-x", `${x * 100}%`);
    element.style.setProperty("--scene-y", `${y * 100}%`);
    element.style.setProperty("--scene-width", `${width * 100}%`);
    element.style.setProperty("--scene-height", `${height * 100}%`);
  }

  for (const element of document.querySelectorAll<HTMLElement>("[data-asset-panel]")) {
    const variants = panels[element.dataset.assetPanel!];
    const variant = (compact && variants.compact) || variants.standard;
    element.style.aspectRatio = variant.size.join(" / ");
    placeChildren(element, variant.parts);
    element.toggleAttribute("data-illustrated", !compact);
  }

  const outline = assetLayout.scene.notebookOutline.map(([x, y]) => `${100 * x}% ${100 * y}%`);
  document.querySelector<HTMLElement>(".bench .notebook-hit")!.style.clipPath = `polygon(${outline.join(", ")})`;

  placeChildren(document.querySelector<HTMLElement>("#crt")!, assetLayout.screen);
  const serviceBay = document.querySelector<HTMLElement>(".service-strip")!;
  placeChildren(serviceBay, compact ? assetLayout.service : assetLayout.illustratedService);
  const { size: [width, height], parts: { service: [x, y, w, h] } } = assetLayout.panels.analyzer.standard;
  for (const [part, [px, py]] of Object.entries(assetLayout.analyzerSprites.pivots)) {
    const control = serviceBay.querySelector<HTMLElement>(`[data-asset-part="${part}"]`)!;
    if (compact) {
      control.style.removeProperty("--art-pivot-x");
      control.style.removeProperty("--art-pivot-y");
      continue;
    }
    const [left, top, spanX, spanY] = assetLayout.illustratedService[part as keyof typeof assetLayout.illustratedService];
    control.style.setProperty("--art-pivot-x", `${100 * ((px / width - x) / w - left) / spanX}%`);
    control.style.setProperty("--art-pivot-y", `${100 * ((py / height - y) / h - top) / spanY}%`);
  }
  place(document.querySelector<HTMLElement>(".power-lamp")!, assetLayout.indicators.analyzerPowerLamp);
  place(document.querySelector<HTMLElement>(".bench-bobo-hit")!, assetLayout.scene.boboHit);
}

export { assetLayout };
