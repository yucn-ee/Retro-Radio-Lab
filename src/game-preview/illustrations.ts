import filterSelectedUrl from "./assets/v2/filter_seleted.png";
import frequencyPointerUrl from "./assets/v2/frequency_pointer.png";
import powerPressedUrl from "./assets/v2/power_pressed.png";
import receiverUrl from "./assets/v2/radio_static.png";
import signalNeedleUrl from "./assets/v2/signal_meter_needle.png";
import tunedOnUrl from "./assets/v2/tuned_on.png";
import tuningMarkerUrl from "./assets/v2/tuning_knob_marker.png";
import volumeMarkerUrl from "./assets/v2/volume_knob_marker.png";
// Final workshop background (supplied workshop_bg3, used unmodified). The earlier desktop/mobile pair
// shared one composition and one hotspot table; both layouts now use the same supplied image.
import workshopUrl from "./assets/v2/workshop_bg3.png";
import { maxDialAngle } from "./dial-gesture";
import { getElement } from "./dom";
import { dial, type RadioSettings } from "./radio-settings";

type Box = readonly [x: number, y: number, width: number, height: number];
type Size = readonly [width: number, height: number];

const canvas: Size = [1672, 941];
const receiver: Size = [1670, 942];
const fit = Math.min(canvas[0] / receiver[0], canvas[1] / receiver[1]);
const insetX = (canvas[0] - receiver[0] * fit) / 2;

// Measured on the native receiver PNG. SVG and HTML apply the same uniform fit.
const tuningCenter = [1188.5, 626] as const;
const volumeCenter = [1460.5, 657] as const;
const signalCenter = [468.4, 739] as const;
const scaleLeft = 819;
const scaleRight = 1433;
export const volumeStop = 74;

const filterKeys = {
  wide: [720, 595, 102, 73],
  medium: [824, 595, 103, 73],
  narrow: [929, 595, 104, 73],
} as const satisfies Record<RadioSettings["bandwidth"], Box>;

function svg<T extends keyof SVGElementTagNameMap>(
  name: T,
  attributes: Record<string, string | number>,
  parent: SVGElement,
) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  parent.append(element);
  return element;
}

function sprite(parent: SVGElement, href: string, size: Size, crop: Box, destination: Box) {
  const [x, y, width, height] = destination;
  const viewport = svg("svg", { x, y, width, height, viewBox: crop.join(" "), preserveAspectRatio: "none", overflow: "hidden" }, parent);
  svg("image", { href, width: size[0], height: size[1] }, viewport);
  return viewport;
}

/** Open-book bounds and outline (fractions of the box) in workshop_bg3; cover, pages and bookmark excluded. */
const notebookBox: Box = [59, 747, 426, 141];
const notebookOutline: readonly (readonly [number, number])[] = [
  [0.0047, 0.9433], [0.1784, 0.1277], [0.2864, 0.0284], [0.4437, 0.0213], [0.5751, 0.1489], [0.669, 0.0567],
  [0.8169, 0.0426], [0.9695, 0.1489], [0.9953, 0.2908], [0.9131, 0.9433], [0.4953, 0.9858], [0.0047, 0.9787],
];

function setHotspot(id: string, [x, y, width, height]: Box, onReceiver = true) {
  const style = getElement(id).style;
  const scale = onReceiver ? fit : 1;
  const horizontalInset = onReceiver ? insetX : 0;
  style.left = `${100 * ((x + width / 2) * scale + horizontalInset) / canvas[0]}%`;
  style.top = `${100 * (y + height / 2) * scale / canvas[1]}%`;
  style.width = `${100 * width * scale / canvas[0]}%`;
  style.height = `${100 * height * scale / canvas[1]}%`;
}

function rotate(element: SVGGElement, degrees: number, [x, y]: readonly [number, number]) {
  element.setAttribute("transform", `rotate(${degrees} ${x} ${y})`);
}

export function mountWorkshopArtwork({ imageId = "workshop-art", notebookId = "workshop-notebook", boboId = "bobo" } = {}) {
  const workshopArt = document.querySelector<SVGImageElement>(`#${imageId}`);
  if (!workshopArt) throw new Error("Game preview is missing #workshop-art");
  workshopArt.setAttribute("href", workshopUrl);
  setHotspot("inspect-radio", [552, 429, 576, 302], false);
  // The open book at the lower left of workshop_bg3 (measured on the 1670 x 942 image).
  setHotspot(notebookId, notebookBox, false);
  const glow = document.querySelector<HTMLElement>(`#${notebookId} .notebook-hit`);
  if (glow) glow.style.clipPath = `polygon(${notebookOutline.map(([x, y]) => `${100 * x}% ${100 * y}%`).join(", ")})`;
  setHotspot(boboId, [326, 547, 226, 200], false);
}

export function mountIllustrations({ positionSceneObjects = true, workshopBackground }: { positionSceneObjects?: boolean; workshopBackground?: string } = {}) {
  if (workshopBackground) {
    document.querySelector<SVGImageElement>("#workshop-art")!.setAttribute("href", workshopBackground);
  } else if (positionSceneObjects) mountWorkshopArtwork();
  const artwork = document.querySelector<SVGSymbolElement>("#receiver-artwork");
  if (!artwork) throw new Error("Game preview is missing #receiver-artwork");
  svg("image", { href: receiverUrl, width: receiver[0], height: receiver[1] }, artwork);

  const pointer = svg("g", { id: "art-frequency-pointer" }, artwork);
  // Crop the replacement PNG to the painted needle, excluding stray translucent pixels.
  const pointerCrop: Box = [1048, 200, 32, 190];
  const pointerCenter = 1063.5;
  sprite(pointer, frequencyPointerUrl, [1671, 941], pointerCrop, pointerCrop);

  // The lower-left glass has room below AM, clear of the first tick and the needle tip.
  const frequencyReadout = svg("text", { id: "art-frequency-readout", x: 694, y: 372, class: "art-frequency-readout" }, artwork);

  const tuning = svg("g", { id: "art-tuning-marker" }, artwork);
  const tuningCrop: Box = [1188, 532, 18, 43];
  sprite(tuning, tuningMarkerUrl, canvas, tuningCrop, tuningCrop);

  const volume = svg("g", { id: "art-volume-marker" }, artwork);
  const volumeCrop: Box = [1456, 591, 13, 29];
  sprite(volume, volumeMarkerUrl, canvas, volumeCrop, volumeCrop);

  const signalWindow = svg("g", { "clip-path": "url(#signal-window)" }, artwork);
  const signal = svg("g", { id: "art-signal-needle", class: "meter-needle" }, signalWindow);
  signal.style.transformOrigin = `${signalCenter[0]}px ${signalCenter[1]}px`;
  // The exported needle leans 22° clockwise. Align it to the measured arc radius first.
  const radialNeedle = svg("g", { transform: "translate(468.4 675) scale(.95) rotate(-22) translate(-483 -663)" }, signal);
  const signalCrop: Box = [477, 585, 41, 84];
  sprite(radialNeedle, signalNeedleUrl, canvas, signalCrop, signalCrop);

  const filter = sprite(artwork, filterSelectedUrl, [1643, 957], [230, 157, 1175, 643], filterKeys.wide);
  filter.id = "art-filter-selected";
  const power = sprite(artwork, powerPressedUrl, [969, 979], [8, 8, 953, 963], [156, 607, 108, 109]);
  power.id = "art-power-pressed";
  const tuned = sprite(artwork, tunedOnUrl, [1263, 1245], [475, 487, 305, 302], [609, 637, 39, 39]);
  tuned.id = "art-tuned";

  setHotspot("receiver-power", [146, 596, 128, 131]);
  setHotspot("tune-scale", [scaleLeft, 247, scaleRight - scaleLeft, 149]);
  setHotspot("dial", [1059, 495, 259, 262]);
  setHotspot("volume-dial", [1374, 570, 173, 174]);
  for (const [name, [x, y, width]] of Object.entries(filterKeys)) {
    setHotspot(`filter-key-${name}`, [x + 1, y - 5, width - 2, 122]);
  }

  return {
    tune(frequency: number, selected: number, powered: boolean) {
      const fraction = (frequency - dial.min) / (dial.max - dial.min);
      const selectedFraction = (selected - dial.min) / (dial.max - dial.min);
      pointer.setAttribute("transform", `translate(${scaleLeft + selectedFraction * (scaleRight - scaleLeft) - pointerCenter} 0)`);
      frequencyReadout.textContent = powered ? `${selected} kHz` : "— kHz";
      rotate(tuning, (2 * fraction - 1) * maxDialAngle - 5.9, tuningCenter);
    },
    volume(percent: number) {
      rotate(volume, (percent / 50 - 1) * volumeStop - 1.7, volumeCenter);
    },
    reception(strength: number, locked: boolean) {
      signal.style.transform = `rotate(${-44 + strength * 88}deg)`;
      tuned.style.opacity = locked ? "1" : "0";
    },
    filter(bandwidth: RadioSettings["bandwidth"]) {
      const [x, y, width, height] = filterKeys[bandwidth];
      filter.setAttribute("x", String(x));
      filter.setAttribute("y", String(y));
      filter.setAttribute("width", String(width));
      filter.setAttribute("height", String(height));
    },
  };
}
