import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bpfSosFor } from "../../src/audio/receiver";
import { defaultStations } from "../../src/audio/synthesis";
import { FS } from "../../src/config/frequencyPlan";
import {
  RENDER_LENGTH_SAMPLES,
  applySosFloat64,
  generateNoise,
  measureSnrFromThreeRenders,
  planRender,
  snrDbFromPowers,
  windowPower,
  type RfBandwidthSetting,
} from "../../src/receiver";

// Feature: receiver-mvp-dsp, Property 7: SNR superposition linearity
// **Validates: Requirements 9.4**
//
// The RF composite and the band-pass run analytically in Node (float64 SOS with the coefficients of
// the Web Audio render). The full MC-1 window (samples 4800..28799) is kept, so the window semantics
// are those of the shipped measurement. The browser OfflineAudioContext path is browser acceptance.

const NUM_RUNS = 100;
const SEED = 20260407;
const N = RENDER_LENGTH_SAMPLES;
const TOLERANCE_DB = 0.5;

/** Precomputed unit-gain station waveforms, so each run only scales them. */
const UNIT: Record<"A" | "B", Float32Array> = { A: new Float32Array(N), B: new Float32Array(N) };
for (const st of defaultStations()) {
  if (st.modulator.kind !== "tone") continue;
  const x = UNIT[st.id];
  for (let n = 0; n < N; n++) {
    const t = n / FS;
    x[n] =
      st.carrierAmplitude *
      (1 + st.modIndex * Math.sin(2 * Math.PI * st.modulator.hz * t)) *
      Math.sin(2 * Math.PI * st.carrierHz * t);
  }
}

/** Maps the three-render pipeline to a superposition delta in dB for one input, with a variant of the chain. */
type Chain = (x: Float32Array) => Float32Array;
type DeltaFn = (dial: number, setting: RfBandwidthSetting, angle: number, seed: number, chain: (sos: ReturnType<typeof bpfSosFor>) => Chain) => number;

const linearChain = (sos: ReturnType<typeof bpfSosFor>): Chain => (x) => applySosFloat64(sos, x);
/** Broken: a soft clipper after the band-pass, applied to the combined render only (nonlinear before the detector). */
const clippedChain = (sos: ReturnType<typeof bpfSosFor>): Chain => (x) =>
  applySosFloat64(sos, x).map((v) => Math.tanh(4 * v) / 4);

function inputs(dial: number, setting: RfBandwidthSetting, angle: number, seed: number) {
  const plan = planRender({ power: true, tuningKhz: dial, rfBandwidthSetting: setting, antennaAngleDeg: angle });
  if (plan.kind !== "stations") throw new Error(`dial ${dial} expected on-band`);
  const target = new Float32Array(N);
  const gain = plan.antennaGains[plan.stationId];
  for (let i = 0; i < N; i++) target[i] = UNIT[plan.stationId][i] * gain;
  const noise = generateNoise(N, seed, plan.noise.sigma);
  const combined = new Float32Array(N);
  for (let i = 0; i < N; i++) combined[i] = target[i] + noise[i];
  return { plan, target, noise, combined };
}

const realDelta: DeltaFn = (dial, setting, angle, seed, chain) => {
  const { plan, target, noise, combined } = inputs(dial, setting, angle, seed);
  const f = chain(bpfSosFor(plan.receiverState));
  const m = measureSnrFromThreeRenders(applySosFloat64(bpfSosFor(plan.receiverState), target), applySosFloat64(bpfSosFor(plan.receiverState), noise), f(combined));
  if (m.linearityDeltaDb === null) throw new Error("linearity delta not finite");
  return m.linearityDeltaDb;
};

/** Broken: noise implied as Pc - Pt (ignores the finite-window cross term). */
const crossTermDelta: DeltaFn = (dial, setting, angle, seed) => {
  const { plan, target, noise, combined } = inputs(dial, setting, angle, seed);
  const sos = bpfSosFor(plan.receiverState);
  const pt = windowPower(applySosFloat64(sos, target));
  const pn = windowPower(applySosFloat64(sos, noise));
  const pc = windowPower(applySosFloat64(sos, combined));
  return snrDbFromPowers(pt, Math.max(pc - pt, 1e-30)) - snrDbFromPowers(pt, pn);
};

const dial = fc.oneof(fc.integer({ min: 1075, max: 1084 }), fc.integer({ min: 1086, max: 1095 }));
const setting = fc.constantFrom<RfBandwidthSetting>("wide", "medium", "narrow");
const angle = fc.oneof(fc.integer({ min: 0, max: 179 }), fc.double({ min: -360, max: 360, noNaN: true }), fc.constantFrom(0, 30, 120));
const noiseSeed = fc.integer({ min: 1, max: 2 ** 31 - 1 });

function property7(delta: DeltaFn, chain: (sos: ReturnType<typeof bpfSosFor>) => Chain) {
  return fc.property(dial, setting, angle, noiseSeed, (d, s, a, seed) => {
    const dl = delta(d, s, a, seed, chain);
    if (!(Math.abs(dl) <= TOLERANCE_DB)) {
      throw new Error(`superposition SNR differs from separated SNR by ${dl} dB (> ${TOLERANCE_DB}) at dial ${d}, ${s}, angle ${a}, seed ${seed}`);
    }
  });
}

describe("Property 7: SNR superposition linearity (Node analytic harness)", () => {
  it("real chain: separated SNR equals combined-minus-target SNR within 0.5 dB", () => {
    const r = fc.check(property7(realDelta, linearChain), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(`P7 real: failed=${r.failed} seed=${r.seed} runs=${r.numRuns} skips=${r.numSkips}`);
    expect(r.failed).toBe(false);
  }, 120000);

  it("detects a nonlinear element (soft clipper) before the detector", () => {
    const r = fc.check(property7(realDelta, clippedChain), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(
      `P7 clipper: failed=${r.failed} seed=${r.seed} runs=${r.numRuns} counterexample=${JSON.stringify(r.counterexample)} error=${String(r.errorInstance)}`,
    );
    expect(r.failed).toBe(true);
  }, 120000);

  it("reports whether the Pc - Pt variant is caught (informational)", () => {
    const r = fc.check(property7(crossTermDelta, linearChain), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(
      `P7 Pc-Pt: failed=${r.failed} seed=${r.seed} runs=${r.numRuns} counterexample=${JSON.stringify(r.counterexample)} error=${String(r.errorInstance)}`,
    );
    expect(typeof r.failed).toBe("boolean");
  }, 120000);
});
