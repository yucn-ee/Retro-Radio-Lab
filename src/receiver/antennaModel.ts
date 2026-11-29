/**
 * Antenna directivity model (Req 8). Pure TypeScript, no DOM, no Web Audio.
 *
 * A rotatable loop (figure-eight) antenna: gain g(angle, bearing) = max(|cos(bearing - angle)|, G_FLOOR).
 * `angleDeg` is the antenna angle (Receiver_State.antennaAngleDeg, [0, 180)); `bearingDeg` is the
 * direction of a station. One function serves Task A, Task C (DIR) and the Final_Broadcast chain;
 * no task has its own antenna control (Req 8.10).
 *
 * Model limits (the model is a teaching simplification, not an antenna simulation):
 * - Single horizontal plane only; no elevation.
 * - No ground effect, no reflections or multipath.
 * - No polarisation loss; the signal is assumed to match the loop.
 * - 180 degree range: a figure-eight pattern is symmetric under a 180 degree rotation, so
 *   `antennaGain(angle + 180, bearing) === antennaGain(angle, bearing)` and the angle control
 *   only needs [0, 180).
 * - The null is floored at G_FLOOR (0.05, -26 dB) instead of zero, so a station is never fully erased.
 * - Antenna gain scales the station signals only; the Noise_Source amplitude is independent of it (Req 8.4).
 * - The same model is used for every frequency; there is no frequency dependence.
 */

/** Bearing of the target station (Station A, the voice), degrees. */
export const BEARING_TARGET_DEG = 30;
/** Bearing of the interferer station (Station B, the whistle), degrees. */
export const BEARING_INTERFERER_DEG = 70;
/** Minimum linear gain at a null (-26 dB). */
export const G_FLOOR = 0.05;

/**
 * Linear antenna gain in [G_FLOOR, 1]. Peaks at 1 when the antenna angle equals the bearing
 * (modulo 180 degrees); is G_FLOOR at bearing + 90 degrees.
 */
export function antennaGain(angleDeg: number, bearingDeg: number): number {
  const rad = ((bearingDeg - angleDeg) * Math.PI) / 180;
  return Math.max(Math.abs(Math.cos(rad)), G_FLOOR);
}

/**
 * Signal strength in dB relative to the maximum antenna gain (1), so the value is always <= 0:
 * `20 * log10(antennaGain(angleDeg, bearingDeg) / 1)`. Range [-26.02, 0] dB.
 */
export function signalStrengthDb(angleDeg: number, bearingDeg: number): number {
  return 20 * Math.log10(antennaGain(angleDeg, bearingDeg) / 1);
}
