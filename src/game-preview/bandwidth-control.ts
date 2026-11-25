import { getElement } from "./dom";
import { bandwidths, type RadioSettings } from "./radio-settings";

type Bandwidth = RadioSettings["bandwidth"];

export function mountBandwidthControl(onSelect: (bandwidth: Bandwidth) => void) {
  const field = getElement<HTMLFieldSetElement>("bandwidths");
  const track = getElement("filter-switch");
  const lever = getElement("filter-lever");
  const readout = getElement("filter-value");
  const presets = Array.from(field.querySelectorAll<HTMLInputElement>("input[type=radio]"));
  const interval = 1 / presets.length;
  const firstStop = interval / 2;
  const lastStop = 1 - firstStop;
  let drag: { pointerId: number; startX: number; startPosition: number; width: number } | undefined;

  function cancelDrag() {
    if (!drag) return;
    const { pointerId } = drag;
    drag = undefined;
    track.removeAttribute("data-sliding");
    track.style.removeProperty("--drag-lever-position");
    if (lever.hasPointerCapture(pointerId)) lever.releasePointerCapture(pointerId);
  }

  function positionAt(clientX: number, grip: NonNullable<typeof drag>): number {
    const position = grip.startPosition + (clientX - grip.startX) / grip.width;
    return Math.max(firstStop, Math.min(lastStop, position));
  }

  lever.addEventListener("pointerdown", (event) => {
    if (drag || field.disabled || !event.isPrimary || event.button !== 0) return;
    const width = track.clientWidth;
    event.preventDefault();
    lever.setPointerCapture(event.pointerId);
    // A quick grab can interrupt the lever while it is still moving to a detent.
    const left = getComputedStyle(lever).left;
    drag = { pointerId: event.pointerId, startX: event.clientX, startPosition: parseFloat(left) / width, width };
    track.style.setProperty("--drag-lever-position", left);
    track.setAttribute("data-sliding", "");
  });

  lever.addEventListener("pointermove", (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    track.style.setProperty("--drag-lever-position", `${positionAt(event.clientX, drag) * 100}%`);
  });

  lever.addEventListener("pointerup", (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    const preset = Math.abs(event.clientX - drag.startX) < 3
      ? presets.find((option) => option.checked)
      : presets[Math.round((positionAt(event.clientX, drag) - firstStop) / interval)];
    if (preset) {
      preset.focus({ preventScroll: true });
      if (!preset.checked) onSelect(preset.value as Bandwidth);
    }
    cancelDrag();
  });

  function cancelPointer(event: PointerEvent) {
    if (drag?.pointerId === event.pointerId) cancelDrag();
  }

  lever.addEventListener("pointercancel", cancelPointer);
  lever.addEventListener("lostpointercapture", cancelPointer);
  for (const preset of presets) {
    preset.addEventListener("change", () => {
      cancelDrag();
      onSelect(preset.value as Bandwidth);
    });
  }

  return {
    cancelDrag,
    render(bandwidth: Bandwidth, powered: boolean) {
      field.disabled = !powered;
      for (const preset of presets) preset.checked = preset.value === bandwidth;
      readout.textContent = `${bandwidths[bandwidth]} kHz`;
    },
  };
}
