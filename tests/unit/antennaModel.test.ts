import { describe, expect, it } from "vitest";
import {
  BEARING_INTERFERER_DEG,
  BEARING_TARGET_DEG,
  G_FLOOR,
  antennaGain,
  signalStrengthDb,
} from "../../src/receiver/antennaModel";

describe("antennaModel", () => {
  it("exposes the documented constants", () => {
    expect(BEARING_TARGET_DEG).toBe(30);
    expect(BEARING_INTERFERER_DEG).toBe(70);
    expect(G_FLOOR).toBe(0.05);
  });

  it("peaks at 1 when the angle equals the bearing", () => {
    expect(antennaGain(30, 30)).toBeCloseTo(1, 12);
    expect(antennaGain(70, 70)).toBeCloseTo(1, 12);
    expect(signalStrengthDb(30, 30)).toBeCloseTo(0, 12);
  });

  it("is floored at 0.05 (-26 dB) at bearing + 90", () => {
    expect(antennaGain(120, 30)).toBe(G_FLOOR);
    expect(antennaGain(160, 70)).toBe(G_FLOOR);
    expect(signalStrengthDb(120, 30)).toBeCloseTo(20 * Math.log10(0.05), 12);
    expect(signalStrengthDb(120, 30)).toBeCloseTo(-26.02, 2);
  });

  it("is symmetric under a 180 degree rotation and stays within [G_FLOOR, 1]", () => {
    for (let a = 0; a < 180; a += 7.5) {
      for (const b of [BEARING_TARGET_DEG, BEARING_INTERFERER_DEG]) {
        const g = antennaGain(a, b);
        expect(antennaGain(a + 180, b)).toBeCloseTo(g, 12);
        expect(g).toBeGreaterThanOrEqual(G_FLOOR);
        expect(g).toBeLessThanOrEqual(1);
      }
    }
  });

  it("signalStrengthDb equals 20*log10(gain) and is <= 0", () => {
    for (const a of [0, 10, 36, 66, 100, 179]) {
      const db = signalStrengthDb(a, BEARING_TARGET_DEG);
      expect(db).toBeCloseTo(20 * Math.log10(antennaGain(a, BEARING_TARGET_DEG)), 12);
      expect(db).toBeLessThanOrEqual(0);
    }
  });

  it("favours the target over the interferer when aimed at the target", () => {
    expect(antennaGain(BEARING_TARGET_DEG, BEARING_TARGET_DEG)).toBeGreaterThan(
      antennaGain(BEARING_TARGET_DEG, BEARING_INTERFERER_DEG),
    );
  });
});
