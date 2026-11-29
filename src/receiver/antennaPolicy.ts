/**
 * Antenna policy of a render (developer decision 2026-11-30: the competition MVP has no separate
 * AM loop antenna and no Task A).
 *
 * - `fixed`: every station gets a constant linear gain; `antennaAngleDeg` is not read. This is the
 *   policy of every story-facing render (`runRenderChain`, `publishRenderResult`, `requestRender`).
 * - `directional`: the figure-eight loop model of `antennaModel.ts` at `antennaAngleDeg` (task 12).
 *   Kept for future use and for the task 12 tests; not used by the MVP story.
 *
 * MVP fixed gains: 1 for both stations. This is the Milestone 1 two-station plan (both carriers at
 * the unscaled amplitude A_c = 0.25, ACR 43.5 dB with MEDIUM), i.e. an antenna that does not
 * discriminate between the two stations. The background noise (seed 12345, sigma 0.022), the SNR
 * measurement and the adjacent whistle are unchanged; only the angle dependence is removed.
 * With gain 1 on Station A the SNR is the best-angle value of the task 12.3 model
 * (Technical_Review §8.1: WIDE 21.7, MEDIUM 26.0, NARROW 28.1 dB). Station B arrives at the same
 * level as Station A (B/A = 0 dB; the old model at its default angle 0 gave -8.1 dB), so the
 * adjacent whistle stays a real Task C problem for WIDE. Measured in `taskCFixedAntenna.test.ts`.
 *
 * `antennaAngleDeg` stays in Receiver_State for compatibility; under the fixed policy changing it
 * has no effect on any render.
 *
 * Pure TypeScript: no DOM, no Web Audio, no import from `src/game-preview/*`.
 */
import { BEARING_INTERFERER_DEG, BEARING_TARGET_DEG, G_FLOOR, antennaGain } from "./antennaModel";

/** Linear gain per station. */
export interface StationGains {
  readonly A: number;
  readonly B: number;
}

export type AntennaPolicy =
  | { readonly kind: "fixed"; readonly gains: StationGains }
  | { readonly kind: "directional" };

/** MVP fixed antenna gains (linear): both stations at full, equal strength. */
export const MVP_FIXED_ANTENNA_GAINS: StationGains = Object.freeze({ A: 1, B: 1 });

/** Policy of every story-facing render in the competition MVP. */
export const MVP_ANTENNA_POLICY: AntennaPolicy = Object.freeze({
  kind: "fixed" as const,
  gains: MVP_FIXED_ANTENNA_GAINS,
});

/** Task 12 directional loop model at `antennaAngleDeg` (future use; not used by the MVP story). */
export const DIRECTIONAL_ANTENNA_POLICY: AntennaPolicy = Object.freeze({ kind: "directional" as const });

function assertGain(name: string, g: number): void {
  if (!Number.isFinite(g) || g < G_FLOOR || g > 1) {
    throw new RangeError(`fixed antenna gain ${name} must be finite and in [${G_FLOOR}, 1], got ${g}`);
  }
}

/**
 * Linear gains of Station A and B under `policy`. `fixed` ignores `angleDeg`; `directional` uses
 * `antennaGain(angleDeg, bearing)` with the task 12 bearings (A 30 deg, B 70 deg).
 * Throws RangeError for a fixed gain outside [G_FLOOR, 1].
 */
export function antennaGainsFor(policy: AntennaPolicy, angleDeg: number): StationGains {
  if (policy.kind === "fixed") {
    assertGain("A", policy.gains.A);
    assertGain("B", policy.gains.B);
    return { A: policy.gains.A, B: policy.gains.B };
  }
  return {
    A: antennaGain(angleDeg, BEARING_TARGET_DEG),
    B: antennaGain(angleDeg, BEARING_INTERFERER_DEG),
  };
}
