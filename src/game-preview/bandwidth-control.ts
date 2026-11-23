import { getElement } from "./dom";
import type { RadioSettings } from "./radio-settings";

type Bandwidth = RadioSettings["bandwidth"];

export function mountBandwidthControl(onSelect: (bandwidth: Bandwidth) => void) {
  const field = getElement<HTMLFieldSetElement>("bandwidths");
  const presets = Array.from(field.querySelectorAll<HTMLInputElement>("input[type=radio]"));
  for (const preset of presets) {
    preset.addEventListener("change", () => onSelect(preset.value as Bandwidth));
  }

  return {
    render(bandwidth: Bandwidth, powered: boolean) {
      field.disabled = !powered;
      for (const preset of presets) preset.checked = preset.value === bandwidth;
    },
  };
}
