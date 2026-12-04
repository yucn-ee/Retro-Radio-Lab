/**
 * Frequency plan for the AM Receiver Prototype (Milestone 1).
 *
 * Scaled simulation: the simulation runs at fs = 48 kHz, so the carriers at
 * 8 kHz and 16 kHz are audio-band proxies for real AM carriers. The real
 * 530-1700 kHz AM broadcast band is background reference only and is not a
 * parameter requirement here. These frequencies are not "IF" values because
 * no mixer, BFO or local oscillator exists in this prototype.
 */

/** Sample rate in Hz. */
export const FS = 48000;
/** Nyquist limit in Hz. */
export const NYQUIST_HZ = FS / 2;

export const CARRIER_A_HZ = 8000;
export const CARRIER_B_HZ = 16000;
export const TONE_A_HZ = 1000;
export const TONE_B_HZ = 1400;

/** Carrier amplitude A_c (linear). */
export const CARRIER_AMPLITUDE = 0.25;
/** Modulation index m. */
export const MOD_INDEX = 0.8;
/** Baseband audio bandwidth limit in Hz. */
export const BASEBAND_LIMIT_HZ = 2000;

/** Analysis window, sample indices, both inclusive: 100 ms to 600 ms. */
export const ANALYSIS_WINDOW_START = 4800;
export const ANALYSIS_WINDOW_END = 28799;
export const ANALYSIS_WINDOW_LENGTH =
  ANALYSIS_WINDOW_END - ANALYSIS_WINDOW_START + 1;

/** Default -3 dB bandwidth of the band-pass filter in Hz. */
export const BPF_DEFAULT_BANDWIDTH_HZ = 5000;

export interface Station {
  readonly id: "A" | "B";
  readonly carrierHz: number;
  readonly toneHz: number;
}

export const STATIONS: readonly Station[] = [
  { id: "A", carrierHz: CARRIER_A_HZ, toneHz: TONE_A_HZ },
  { id: "B", carrierHz: CARRIER_B_HZ, toneHz: TONE_B_HZ },
];

/** Lower and upper sideband frequencies of a station (carrier -/+ tone). */
export function sidebandsHz(station: Station): readonly [number, number] {
  return [station.carrierHz - station.toneHz, station.carrierHz + station.toneHz];
}

/** -3 dB passband edges for a given center and bandwidth. */
export function bpfEdgesHz(
  centerHz: number,
  bandwidthHz: number = BPF_DEFAULT_BANDWIDTH_HZ,
): readonly [number, number] {
  return [centerHz - bandwidthHz / 2, centerHz + bandwidthHz / 2];
}

/** True only for finite frequencies with 0 <= hz < fs / 2 (strictly below Nyquist). */
export function isBelowNyquist(hz: number, fs: number = FS): boolean {
  return Number.isFinite(hz) && hz >= 0 && hz < fs / 2;
}

/** Throws RangeError naming `label` when `hz` is not strictly below Nyquist. */
export function assertBelowNyquist(label: string, hz: number, fs: number = FS): void {
  if (!isBelowNyquist(hz, fs)) {
    throw new RangeError(
      `${label}: ${hz} Hz is not within [0, ${fs / 2}) Hz (Nyquist for fs = ${fs} Hz)`,
    );
  }
}
