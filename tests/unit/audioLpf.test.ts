import { describe, expect, it } from "vitest";
import { FS } from "../../src/config/frequencyPlan";
import { designButterworthLowpass, maxPoleRadius, sosResponse } from "../../src/dsp/sos";
import { AUDIO_LPF_ORDER, audioLpfResponse, audioLpfSos } from "../../src/receiver/audioLpf";

const at = (cutoffHz: number, f: number): number =>
  audioLpfResponse(cutoffHz, Float64Array.of(f)).magDb[0];

describe("audioLpf (Task E, Req 11.1, 11.2, 11.11)", () => {
  it("is an 8th-order Butterworth: 4 sections, identical to designButterworthLowpass", () => {
    const sos = audioLpfSos(2000);
    expect(AUDIO_LPF_ORDER).toBe(8);
    expect(sos.length).toBe(4);
    expect(sos).toEqual(designButterworthLowpass(FS, 2000, 8));
    expect(maxPoleRadius(sos)).toBeLessThan(1);
  });

  it("is -3.01 dB at the cutoff, flat below, and falls about 48 dB per octave above", () => {
    for (const fc of [1200, 2000, 6000]) {
      expect(at(fc, fc)).toBeCloseTo(-3.0103, 1);
      expect(Math.abs(at(fc, fc / 10))).toBeLessThan(0.01);
    }
    expect(at(2000, 8000) - at(2000, 16000)).toBeGreaterThan(44);
  });

  it("analytic response matches sosResponse of the designed filter and is deterministic", () => {
    const f = Float64Array.of(500, 1700, 2500, 5000);
    const a = audioLpfResponse(2200, f).magDb;
    const b = sosResponse(audioLpfSos(2200), FS, f).magDb;
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it("rejects cutoffs outside [1200, 6000] and non-finite values", () => {
    for (const bad of [1199, 6001, NaN, Infinity]) {
      expect(() => audioLpfSos(bad)).toThrow(RangeError);
    }
  });
});
