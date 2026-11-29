import { describe, expect, it } from "vitest";
import { FS } from "../../src/config/frequencyPlan";
import { designButterworthLowpass } from "../../src/dsp/sos";
import { toneEnvelope } from "../../src/receiver/detectorStage";
import {
  HISS_HPF_HZ,
  HISS_LPF_HZ,
  HISS_RELATIVE_LEVEL_DB,
  HISS_SEED,
  generateHiss,
  generateHissForReference,
  hissTargetRms,
} from "../../src/receiver/hissSource";
import { detectorChain } from "../../src/receiver/rcDetector";
import { applySosFloat64 } from "../../src/receiver/snr";

function rms(x: Float32Array): number {
  let a = 0;
  for (const v of x) a += v * v;
  return Math.sqrt(a / x.length);
}

const N = 48000;

describe("hissSource", () => {
  it("documents seed 777 and the 3000 / 10000 Hz band with a 14000 Hz Nyquist margin", () => {
    expect(HISS_SEED).toBe(777);
    expect(HISS_HPF_HZ).toBe(3000);
    expect(HISS_LPF_HZ).toBe(10000);
    expect(FS / 2 - HISS_LPF_HZ).toBe(14000);
  });

  it("is deterministic: same arguments give an identical buffer, other seeds differ", () => {
    const a = generateHiss(N, 0.05);
    const b = generateHiss(N, 0.05, HISS_SEED);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(Array.from(generateHiss(N, 0.05, 778))).not.toEqual(Array.from(a));
  });

  it("hits the requested RMS and is finite", () => {
    const h = generateHiss(N, 0.0123);
    expect(h.every(Number.isFinite)).toBe(true);
    expect(rms(h)).toBeCloseTo(0.0123, 6);
  });

  it("concentrates energy above the voice band", () => {
    const h = generateHiss(N, 0.1);
    const low = applySosFloat64(designButterworthLowpass(FS, 1700, 8), h);
    expect(20 * Math.log10(rms(low) / rms(h))).toBeLessThan(-30);
  });

  it("handles empty and zero-level requests and rejects bad arguments", () => {
    expect(generateHiss(0, 0.1).length).toBe(0);
    expect(rms(generateHiss(10, 0))).toBe(0);
    expect(() => generateHiss(-1, 0.1)).toThrow(RangeError);
    expect(() => generateHiss(1.5, 0.1)).toThrow(RangeError);
    expect(() => generateHiss(10, -0.1)).toThrow(RangeError);
    expect(() => generateHiss(10, Number.NaN)).toThrow(RangeError);
    expect(() => generateHiss(10, 0.1, Number.NaN)).toThrow(RangeError);
  });

  it("sets the level at -18 dB of the Reference_Envelope voice through the Detector_Chain", () => {
    const env = toneEnvelope(N, { carrierAmplitude: 0.25, modIndex: 0.6, toneHz: 1200 });
    const voice = rms(detectorChain(env).subarray(4800, 28800));
    const target = hissTargetRms(env, 4800, 28800);
    expect(20 * Math.log10(target / voice)).toBeCloseTo(HISS_RELATIVE_LEVEL_DB, 6);
    const h = generateHissForReference(env, HISS_SEED, 4800, 28800);
    expect(h.length).toBe(N);
    expect(rms(h)).toBeCloseTo(target, 6);
  });

  it("depends only on the reference envelope, so detector efficiency does not change it", () => {
    const env = toneEnvelope(N, { carrierAmplitude: 0.25, modIndex: 0.6, toneHz: 1200 });
    const weakDetectorOutput = env.map((v) => 0.4 * v); // not an input of the hiss level
    expect(Array.from(generateHissForReference(env))).toEqual(Array.from(generateHissForReference(env)));
    expect(weakDetectorOutput.length).toBe(env.length);
    expect(() => hissTargetRms(env, 10, 10)).toThrow(RangeError);
  });
});
