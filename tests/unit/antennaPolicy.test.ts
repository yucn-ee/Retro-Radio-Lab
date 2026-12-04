import { describe, expect, it } from "vitest";
import { defaultStations } from "../../src/audio/synthesis";
import { FS } from "../../src/config/frequencyPlan";
import {
  BEARING_INTERFERER_DEG,
  BEARING_TARGET_DEG,
  DIRECTIONAL_ANTENNA_POLICY,
  MVP_ANTENNA_POLICY,
  MVP_FIXED_ANTENNA_GAINS,
  RENDER_LENGTH_SAMPLES,
  antennaGain,
  antennaGainsFor,
  assertRfPeakBelowLimit,
  createReceiverState,
  generateNoise,
  planRender,
} from "../../src/receiver";

// Competition MVP: no loop antenna, no Task A. Story renders use fixed gains; the task 12 directional
// model stays available (and is still the pure planRender default, so the task 12 tests are unchanged).

const ANGLES = [0, 15, 30, 70, 90, 120, 179.5];

describe("MVP fixed antenna policy", () => {
  it("is fixed at gain 1 for both stations", () => {
    expect(MVP_ANTENNA_POLICY.kind).toBe("fixed");
    expect(MVP_FIXED_ANTENNA_GAINS).toEqual({ A: 1, B: 1 });
    expect(Object.isFrozen(MVP_FIXED_ANTENNA_GAINS)).toBe(true);
  });

  it("ignores antennaAngleDeg in the plan; noise and filter are unchanged", () => {
    const ref = planRender(createReceiverState({ power: true, tuningKhz: 1080 }).get(), MVP_ANTENNA_POLICY);
    for (const angle of ANGLES) {
      for (const tuningKhz of [1080, 1082, 1090]) {
        const s = createReceiverState({ power: true, tuningKhz, antennaAngleDeg: angle }).get();
        const p = planRender(s, MVP_ANTENNA_POLICY);
        if (p.kind !== "stations") throw new Error("on-band expected");
        expect(p.antennaGains).toEqual({ A: 1, B: 1 });
        if (ref.kind !== "stations") throw new Error("on-band expected");
        expect(p.noise).toEqual(ref.noise);
      }
    }
  });

  it("the directional policy (and the planRender default) still follows the task 12 model", () => {
    for (const angle of ANGLES) {
      const s = createReceiverState({ power: true, tuningKhz: 1080, antennaAngleDeg: angle }).get();
      const expected = { A: antennaGain(angle, BEARING_TARGET_DEG), B: antennaGain(angle, BEARING_INTERFERER_DEG) };
      expect(antennaGainsFor(DIRECTIONAL_ANTENNA_POLICY, angle)).toEqual(expected);
      const p = planRender(s);
      if (p.kind !== "stations") throw new Error("on-band expected");
      expect(p.antennaGains).toEqual(expected);
    }
  });

  it("off-band and Service_Mode plans are unaffected by the policy", () => {
    for (const patch of [{ tuningKhz: 820 }, { tuningKhz: 1085 }, { serviceMode: true }]) {
      const s = createReceiverState({ power: true, ...patch }).get();
      expect(planRender(s, MVP_ANTENNA_POLICY)).toEqual(planRender(s, DIRECTIONAL_ANTENNA_POLICY));
    }
  });

  it("rejects a fixed gain outside [G_FLOOR, 1]", () => {
    for (const bad of [0, 0.01, 1.01, Number.NaN, Infinity]) {
      expect(() => antennaGainsFor({ kind: "fixed", gains: { A: bad, B: 1 } }, 0)).toThrow(RangeError);
      expect(() => antennaGainsFor({ kind: "fixed", gains: { A: 1, B: bad } }, 0)).toThrow(RangeError);
    }
  });

  it("the composite RF peak with both stations at gain 1 plus noise stays below the clamp (Req 9.7)", () => {
    const x = generateNoise(RENDER_LENGTH_SAMPLES);
    for (const st of defaultStations()) {
      if (st.modulator.kind !== "tone") throw new Error("tone expected");
      for (let n = 0; n < x.length; n++) {
        const t = n / FS;
        x[n] +=
          st.carrierAmplitude *
          MVP_FIXED_ANTENNA_GAINS[st.id] *
          (1 + st.modIndex * Math.sin(2 * Math.PI * st.modulator.hz * t)) *
          Math.sin(2 * Math.PI * st.carrierHz * t + st.carrierPhaseRad);
      }
    }
    const peak = assertRfPeakBelowLimit(x);
    // eslint-disable-next-line no-console
    console.log(`[mvp antenna] composite RF peak with fixed gains: ${peak.toFixed(4)}`);
    expect(peak).toBeLessThan(1);
  });
});
