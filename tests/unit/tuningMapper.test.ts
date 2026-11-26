// Text-only read of the preview settings (no module import of src/game-preview code).
import radioSettingsText from "../../src/game-preview/radio-settings.ts?raw";
import { describe, expect, it } from "vitest";
import {
  GAME_DIAL,
  GUARD_DIAL_KHZ,
  STATION_WINDOWS,
  mapDialToScaled,
  scaledOffsetHz,
} from "../../src/receiver/tuningMapper";
import { deriveM1State } from "../../src/receiver/state";

describe("Tuning_Mapper", () => {
  it("maps the station anchors", () => {
    expect(mapDialToScaled(1080)).toEqual({ onBand: true, centreHz: 8000, stationId: "A" });
    expect(mapDialToScaled(1090)).toEqual({ onBand: true, centreHz: 16000, stationId: "B" });
  });

  it("is linear at 400 Hz per dial kHz inside each window", () => {
    for (const w of STATION_WINDOWS) {
      expect(w.upperKhz - w.lowerKhz + 1).toBe(10);
      for (let d = w.lowerKhz; d <= w.upperKhz; d++) {
        const m = mapDialToScaled(d);
        expect(m.onBand).toBe(true);
        expect(m.centreHz).toBe(w.carrierHz + 400 * (d - w.dialKhz));
        expect(scaledOffsetHz(d)).toBe(400 * (d - w.dialKhz));
      }
    }
    expect(mapDialToScaled(1075).centreHz).toBe(6000);
    expect(mapDialToScaled(1084).centreHz).toBe(9600);
    expect(mapDialToScaled(1086).centreHz).toBe(14400);
    expect(mapDialToScaled(1095).centreHz).toBe(18000);
  });

  it("treats the guard 1085 as off-band, held at 9600 Hz", () => {
    expect(GUARD_DIAL_KHZ).toBe(1085);
    expect(mapDialToScaled(1085)).toEqual({ onBand: false, centreHz: 9600, stationId: null });
  });

  it("resolves all 1001 dial values without throwing; only the 20 window positions are on-band", () => {
    let on = 0;
    for (let d = GAME_DIAL.min; d <= GAME_DIAL.max; d += GAME_DIAL.step) {
      const m = mapDialToScaled(d);
      expect(Number.isFinite(m.centreHz)).toBe(true);
      expect([6000, 9600, 14400, 18000].includes(m.centreHz) || m.onBand).toBe(true);
      if (m.onBand) on++;
      else {
        expect(m.stationId).toBeNull();
        expect(m.centreHz).toBeGreaterThanOrEqual(6000);
        expect(m.centreHz).toBeLessThanOrEqual(18000);
      }
    }
    expect(on).toBe(20);
    expect(mapDialToScaled(600).centreHz).toBe(6000);
    expect(mapDialToScaled(1074).centreHz).toBe(6000);
    expect(mapDialToScaled(1096).centreHz).toBe(18000);
    expect(mapDialToScaled(1600).centreHz).toBe(18000);
  });

  it("never throws on odd input", () => {
    for (const v of [NaN, Infinity, -Infinity, -5, 1e9, 1080.5]) {
      expect(() => mapDialToScaled(v)).not.toThrow();
      expect(() => scaledOffsetHz(v)).not.toThrow();
    }
  });

  it("GAME_DIAL equals radio-settings.ts (read as text) except step", () => {
    const text: string = radioSettingsText;
    const m = /dial\s*=\s*\{\s*min:\s*(\d+),\s*max:\s*(\d+),\s*step:\s*(\d+)\s*\}/.exec(text);
    expect(m).not.toBeNull();
    expect(GAME_DIAL.min).toBe(Number(m![1]));
    expect(GAME_DIAL.max).toBe(Number(m![2]));
    // Preview step is still 10 (Codex action item: move to 1). Receiver_Core uses 1.
    expect(GAME_DIAL.step).toBe(1);
  });

  it("deriveM1State uses the real mapper", () => {
    expect(deriveM1State({ tuningKhz: 1090, rfBandwidthSetting: "medium", volume: 0.5 }).bpfCenterHz).toBe(16000);
    expect(deriveM1State({ tuningKhz: 820, rfBandwidthSetting: "medium", volume: 0.5 }).bpfCenterHz).toBe(6000);
  });
});
