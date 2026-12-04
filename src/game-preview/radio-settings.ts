// Fictional dial values for the game preview. DSP uses its own frequency plan.
export const dial = { min: 600, max: 1600, step: 1 } as const;
export const nominalBandwidthHz = { wide: 14000, medium: 5000, narrow: 3000 } as const;
export const volumeRange = { min: 0, max: 1, step: .01 } as const;

export interface RadioSettings {
  readonly frequencyKhz: number;
  readonly bandwidth: keyof typeof nominalBandwidthHz;
  readonly volume: number;
}

export const defaultRadioSettings: RadioSettings = { frequencyKhz: 820, bandwidth: "wide", volume: .5 };
