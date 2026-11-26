/**
 * Tuning_Mapper (Req 4): Game_Dial kHz to the scaled DSP band-pass centre in Hz.
 * The scaled Hz are NOT real RF frequencies (48 kHz scaled plan).
 *
 * Pure TypeScript: no DOM, no import from `src/game-preview/*`. `GAME_DIAL` duplicates the
 * values of `src/game-preview/radio-settings.ts` (equality asserted by a unit test that reads
 * that file as text), except `step`, which is 1 here (Codex action item: the preview still has 10).
 */

export const GAME_DIAL = { min: 600, max: 1600, step: 1 } as const;

export const STATION_WINDOWS = [
  { dialKhz: 1080, carrierHz: 8000, lowerKhz: 1075, upperKhz: 1084, hzPerDialKhz: 400 },
  { dialKhz: 1090, carrierHz: 16000, lowerKhz: 1086, upperKhz: 1095, hzPerDialKhz: 400 },
] as const;

/** Equidistant between the two windows; always off-band. */
export const GUARD_DIAL_KHZ = 1085;

export interface TuningMapping {
  onBand: boolean;
  /** Held at the nearest window edge value when off-band (6000, 9600, 14400 or 18000 Hz). */
  centreHz: number;
  stationId: "A" | "B" | null;
}

const STATION_IDS = ["A", "B"] as const;

function windowCentre(w: (typeof STATION_WINDOWS)[number], dialKhz: number): number {
  return w.carrierHz + w.hzPerDialKhz * (dialKhz - w.dialKhz);
}

/** Maps a dial value to a scaled centre. Never throws; a non-finite input is held at the Station A lower edge. */
export function mapDialToScaled(dialKhz: number): TuningMapping {
  const [a, b] = STATION_WINDOWS;
  if (!Number.isFinite(dialKhz)) return { onBand: false, centreHz: windowCentre(a, a.lowerKhz), stationId: null };
  for (let i = 0; i < STATION_WINDOWS.length; i++) {
    const w = STATION_WINDOWS[i];
    if (dialKhz >= w.lowerKhz && dialKhz <= w.upperKhz) {
      return { onBand: true, centreHz: windowCentre(w, dialKhz), stationId: STATION_IDS[i] };
    }
  }
  // Off-band: hold at the nearest window edge value. The guard (1085) belongs to the A side.
  const w = dialKhz <= GUARD_DIAL_KHZ ? a : b;
  const clamped = Math.min(w.upperKhz, Math.max(w.lowerKhz, dialKhz));
  return { onBand: false, centreHz: windowCentre(w, clamped), stationId: null };
}

/**
 * Offset in Hz of the mapped centre from the carrier of the window the position is in
 * (or, off-band, of the nearest window, using the held centre).
 */
export function scaledOffsetHz(dialKhz: number): number {
  const { centreHz } = mapDialToScaled(dialKhz);
  const w = Number.isFinite(dialKhz) && dialKhz > GUARD_DIAL_KHZ ? STATION_WINDOWS[1] : STATION_WINDOWS[0];
  return centreHz - w.carrierHz;
}
