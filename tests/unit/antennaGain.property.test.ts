import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  BEARING_INTERFERER_DEG,
  BEARING_TARGET_DEG,
  G_FLOOR,
  antennaGain,
  generateNoise,
  planRender,
} from "../../src/receiver";

// Feature: receiver-mvp-dsp, Property 5: Antenna gain bounds, symmetry and noise independence
// **Validates: Requirements 8.1, 8.4, 8.9**

const NUM_RUNS = 200;
const SEED = 20260405;
const NOISE_LEN = 2048;
const EPS = 1e-12;

type GainFn = (angleDeg: number, bearingDeg: number) => number;
/** Noise buffer that the render path produces for an antenna angle (the plan's seed and sigma). */
type NoiseFn = (angleDeg: number) => Float32Array;

const realNoise: NoiseFn = (angleDeg) => {
  const plan = planRender({ power: true, tuningKhz: 1080, rfBandwidthSetting: "medium", antennaAngleDeg: angleDeg });
  if (plan.kind !== "stations") throw new Error("on-band expected");
  return generateNoise(NOISE_LEN, plan.noise.seed, plan.noise.sigma);
};

// Test-local broken variants (not shipped code).
const noFloorGain: GainFn = (a, b) => Math.abs(Math.cos(((b - a) * Math.PI) / 180));
const noAbsGain: GainFn = (a, b) => Math.max(Math.cos(((b - a) * Math.PI) / 180), G_FLOOR);
const doubleLobeGain: GainFn = (a, b) => Math.max(Math.abs(Math.cos((2 * (b - a) * Math.PI) / 180)), G_FLOOR);
const scaledNoise: NoiseFn = (a) => realNoise(a).map((v) => v * antennaGain(a, BEARING_TARGET_DEG));

/** Number of up/down direction changes of the SIR (dB) over one 180 degree period, taken circularly. */
function sirDirectionChanges(gain: GainFn): number {
  const step = 0.25;
  const n = 720;
  const sir: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = i * step;
    sir.push(20 * Math.log10(gain(a, BEARING_TARGET_DEG) / gain(a, BEARING_INTERFERER_DEG)));
  }
  const signs: number[] = [];
  for (let i = 0; i < n; i++) {
    const d = (sir[(i + 1) % n] as number) - (sir[i] as number);
    if (Number.isNaN(d)) return Number.POSITIVE_INFINITY;
    if (Math.abs(d) > 1e-9) signs.push(Math.sign(d));
  }
  let changes = 0;
  for (let i = 0; i < signs.length; i++) if (signs[i] !== signs[(i + 1) % signs.length]) changes++;
  return changes;
}

const angle = fc.oneof(
  fc.double({ min: -720, max: 720, noNaN: true }),
  fc.integer({ min: 0, max: 179 }),
  fc.constantFrom(0, 30, 70, 120, 160, 180, -90),
);
const bearing = fc.oneof(fc.double({ min: -360, max: 360, noNaN: true }), fc.constantFrom(BEARING_TARGET_DEG, BEARING_INTERFERER_DEG));

function property5(gain: GainFn, noise: NoiseFn) {
  return fc.property(angle, angle, bearing, (a1, a2, b) => {
    const g = gain(a1, b);
    if (!(g >= G_FLOOR && g <= 1)) throw new Error(`gain ${g} outside [${G_FLOOR}, 1] at angle ${a1}, bearing ${b}`);
    const g180 = gain(a1 + 180, b);
    if (!(Math.abs(g180 - g) < EPS)) throw new Error(`g(${a1}+180)=${g180} differs from g(${a1})=${g}, bearing ${b}`);
    const n1 = noise(a1);
    const n2 = noise(a2);
    if (n1.length !== n2.length) throw new Error("noise length depends on the antenna angle");
    for (let i = 0; i < n1.length; i++) {
      if (n1[i] !== n2[i]) throw new Error(`noise sample ${i} differs between angle ${a1} and ${a2}`);
    }
  });
}

function runCheck(gain: GainFn, noise: NoiseFn) {
  return fc.check(property5(gain, noise), { numRuns: NUM_RUNS, seed: SEED });
}

describe("Feature: receiver-mvp-dsp, Property 5: Antenna gain bounds, symmetry and noise independence", () => {
  it("holds on the real antennaGain and the real render noise path", () => {
    const d = runCheck(antennaGain, realNoise);
    // eslint-disable-next-line no-console
    console.log(`P5 real: failed=${d.failed} seed=${d.seed} runs=${d.numRuns}`);
    expect(d.failed).toBe(false);
    expect(d.numRuns).toBeGreaterThanOrEqual(100);
  });

  it("SIR has a single maximum per 180 degree sweep (no spurious extra peak)", () => {
    const changes = sirDirectionChanges(antennaGain);
    // eslint-disable-next-line no-console
    console.log(`P5 real SIR: direction changes over one period = ${changes}`);
    expect(changes).toBe(2);
  });

  it("detects a gain without the floor (mutant check)", () => {
    const d = runCheck(noFloorGain, realNoise);
    // eslint-disable-next-line no-console
    console.log(`P5 mutant noFloor: failed=${d.failed} seed=${d.seed} counterexample=${JSON.stringify(d.counterexample)} error=${String(d.errorInstance)}`);
    expect(d.failed).toBe(true);
  });

  it("detects a gain that is not 180 degree symmetric (mutant check)", () => {
    const d = runCheck(noAbsGain, realNoise);
    // eslint-disable-next-line no-console
    console.log(`P5 mutant noAbs: failed=${d.failed} seed=${d.seed} counterexample=${JSON.stringify(d.counterexample)} error=${String(d.errorInstance)}`);
    expect(d.failed).toBe(true);
  });

  it("detects noise scaled by the antenna gain (mutant check)", () => {
    const d = runCheck(antennaGain, scaledNoise);
    // eslint-disable-next-line no-console
    console.log(`P5 mutant scaledNoise: failed=${d.failed} seed=${d.seed} counterexample=${JSON.stringify(d.counterexample)} error=${String(d.errorInstance)}`);
    expect(d.failed).toBe(true);
  });

  it("detects a double-lobe pattern through the SIR peak count (mutant check)", () => {
    const changes = sirDirectionChanges(doubleLobeGain);
    // eslint-disable-next-line no-console
    console.log(`P5 mutant doubleLobe: SIR direction changes = ${changes}`);
    expect(changes).toBeGreaterThan(2);
  });
});
