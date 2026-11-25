import assetLayout from "./asset-layout.json";

type Rect = readonly number[];

interface PanelVariant {
  readonly size: readonly number[];
  readonly parts: Readonly<Record<string, Rect>>;
}

function place(element: HTMLElement, bounds: Rect) {
  const [x, y, width, height] = bounds;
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
  for (const element of document.querySelectorAll<HTMLElement>("[data-asset-panel]")) {
    const variants = panels[element.dataset.assetPanel!];
    const variant = (compact && variants.compact) || variants.standard;
    element.style.aspectRatio = variant.size.join(" / ");
    placeChildren(element, variant.parts);
  }

  const crt = document.querySelector<HTMLElement>("#crt")!;
  placeChildren(crt, assetLayout.screen);
  const keys = document.querySelector<HTMLElement>("#bandwidth-keys")!;
  placeChildren(keys, assetLayout.bandwidthKeys);
  const dial = document.querySelector<HTMLElement>("#frequency-dial")!;
  place(dial.querySelector(".dial-track")!, assetLayout.indicators.frequencyTrack);
  const tuned = document.querySelector<HTMLElement>("#tuned-indicator")!;
  place(tuned.querySelector(".led")!, assetLayout.indicators.tunedLamp);
}

export { assetLayout };
