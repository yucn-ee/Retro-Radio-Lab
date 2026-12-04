export interface TuningFeedback {
  /** Normalized meter reading between 0 and 1, or null when unavailable. */
  readonly strength: number | null;
  readonly locked: boolean;
}

const previewFalloffKhz = 48;

// UI-only proximity to the story station. The offline DSP uses a different frequency plan.
export function previewTuningFeedback(
  dialFrequencyKhz: number,
  selectedFrequencyKhz: number,
  stationKhz: number,
): TuningFeedback {
  const distance = (dialFrequencyKhz - stationKhz) / previewFalloffKhz;
  return {
    strength: 1 / (1 + distance * distance),
    locked: selectedFrequencyKhz === stationKhz,
  };
}
