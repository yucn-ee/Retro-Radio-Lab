import assetLayout from "./asset-layout.json";

type Rect = readonly number[];
export type DeskLayout = keyof typeof assetLayout.scene.layouts;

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

export function applyAssetLayout(compact: boolean, layout: DeskLayout) {
  const composition: Readonly<Record<string, Rect>> = assetLayout.scene.layouts[layout];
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
  }

  placeChildren(document.querySelector<HTMLElement>("#crt")!, assetLayout.screen);
  placeChildren(document.querySelector<HTMLElement>(".service-strip")!, assetLayout.service);
  place(document.querySelector<HTMLElement>(".power-lamp")!, assetLayout.indicators.analyzerPowerLamp);
}

export { assetLayout };
