import { describe, expect, it } from "vitest";
import {
  NOISE_SEED,
  NOISE_SIGMA,
  RENDER_LENGTH_SAMPLES,
  createReceiverState,
  generateNoise,
  planRender,
  publishRenderResult,
  runRenderChain,
} from "../../src/receiver";

const on = (patch: Record<string, unknown>) =>
  createReceiverState({ power: true, ...patch } as never).get();

describe("planRender", () => {
  it("renders nothing when power is off, wherever the dial is", () => {
    expect(planRender(createReceiverState({ tuningKhz: 1080 }).get())).toEqual({ kind: "silent" });
  });

  it("plans noise only for off-band tuning, including the guard position", () => {
    for (const khz of [820, 1085, 1600]) {
      const p = planRender(on({ tuningKhz: khz }));
      expect(p.kind).toBe("noise");
      if (p.kind === "noise") expect(p.noise).toEqual({ seed: NOISE_SEED, sigma: NOISE_SIGMA });
    }
  });

  it("plans the tuned station on-band and derives the Milestone 1 fields", () => {
    const a = planRender(on({ tuningKhz: 1080, rfBandwidthSetting: "medium" }));
    expect(a.kind).toBe("stations");
    if (a.kind === "stations") {
      expect(a.stationId).toBe("A");
      expect(a.receiverState).toEqual({ bpfCenterHz: 8000, bpfBandwidthHz: 5000, bpfSections: 4, outputGain: 1 });
      expect(a.detectorModeApplied).toBe("ideal");
      expect(a.lengthSamples).toBe(RENDER_LENGTH_SAMPLES);
    }
    const b = planRender(on({ tuningKhz: 1090, rfBandwidthSetting: "narrow" }));
    if (b.kind === "stations") expect(b.receiverState.bpfCenterHz).toBe(16000);
    else throw new Error("expected stations");
  });

  it("is invariant to volume", () => {
    for (const khz of [820, 1080, 1090]) {
      const lo = planRender(on({ tuningKhz: khz, volume: 0 }));
      const hi = planRender(on({ tuningKhz: khz, volume: 1 }));
      expect(lo).toEqual(hi);
    }
  });
});

describe("generateNoise", () => {
  it("is bit-identical for the same arguments and differs by seed", () => {
    const a = generateNoise(1000);
    const b = generateNoise(1000, NOISE_SEED, NOISE_SIGMA);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(Array.from(generateNoise(1000, 1))).not.toEqual(Array.from(a));
  });

  it("has RMS close to sigma and finite samples", () => {
    const n = generateNoise(48000);
    let sum = 0;
    for (const v of n) {
      expect(Number.isFinite(v)).toBe(true);
      sum += v * v;
    }
    expect(Math.sqrt(sum / n.length)).toBeGreaterThan(NOISE_SIGMA * 0.97);
    expect(Math.sqrt(sum / n.length)).toBeLessThan(NOISE_SIGMA * 1.03);
  });

  it("rejects invalid arguments", () => {
    expect(() => generateNoise(-1)).toThrow(RangeError);
    expect(() => generateNoise(1.5)).toThrow(RangeError);
    expect(() => generateNoise(10, 1, -0.1)).toThrow(RangeError);
  });
});

describe("power-off render", () => {
  it("runRenderChain returns null without Web Audio", async () => {
    await expect(runRenderChain(createReceiverState().get())).resolves.toBeNull();
  });

  it("publishRenderResult rejects while power is off (no render, no audio)", async () => {
    await expect(publishRenderResult(createReceiverState().get(), 7)).rejects.toThrow(RangeError);
  });

  it("rejects an invalid generation", async () => {
    await expect(publishRenderResult(createReceiverState().get(), -1)).rejects.toThrow(RangeError);
  });
});
