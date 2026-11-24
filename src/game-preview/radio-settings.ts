// Fictional dial values for the game preview. DSP uses its own frequency plan.
export const dial = { min: 600, max: 1600, step: 10 } as const;
export const bandwidths = { wide: 10, medium: 6, narrow: 3 } as const;

export interface RadioSettings {
  readonly frequencyKhz: number;
  readonly bandwidth: keyof typeof bandwidths;
  readonly volumePercent: number;
}

export const defaultRadioSettings: RadioSettings = { frequencyKhz: 820, bandwidth: "wide", volumePercent: 50 };
