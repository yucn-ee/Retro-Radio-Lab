import { describe, expect, it } from "vitest";
import { FS } from "../config/frequencyPlan";
import {
  FINAL_BROADCAST_LABEL,
  createFinalBroadcastPrerender,
  renderFinalBroadcast,
  type FinalBroadcastState,
} from "./finalBroadcast";

// NOTE: vitest only collects `tests/**/*.test.ts`, so this file is not run; the task 16 tests are in
// `tests/unit/finalBroadcast.test.ts`. Kept compiling until the developer decides to delete it.
const STATE: FinalBroadcastState = {
  power: true,
  tuningKhz: 1080,
  rfBandwidthSetting: "medium",
  antennaAngleDeg: 30,
  detectorTauUs: 200,
  audioLpfCutoffHz: 3000,
};

function message(seconds: number): Float32Array {
  const x = new Float32Array(Math.round(seconds * FS));
  for (let i = 0; i < x.length; i++) x[i] = 0.8 * Math.sin((2 * Math.PI * 600 * i) / FS);
  return x;
}

describe("finalBroadcast (smoke)", () => {
  it("renders a labelled, normalised receiver output that is not the source", async () => {
    const msg = message(1.5);
    const r = await renderFinalBroadcast(STATE, msg);
    expect(r).not.toBeNull();
    expect(r!.label).toBe(FINAL_BROADCAST_LABEL);
    expect(r!.lengthSamples).toBe(msg.length);
    let peak = 0;
    for (let i = 4800; i < r!.samples.length; i++) {
      expect(Number.isFinite(r!.samples[i])).toBe(true);
      peak = Math.max(peak, Math.abs(r!.samples[i]));
    }
    expect(peak).toBeGreaterThan(0.3);
    expect(peak).toBeLessThan(1);
    expect(r!.samples).not.toEqual(msg);
  });

  it("renders nothing when the radio is off", async () => {
    expect(await renderFinalBroadcast({ ...STATE, power: false }, message(1))).toBeNull();
  });

  it("pre-render goes idle -> loading -> ready and resolves before a result exists", async () => {
    const pre = createFinalBroadcastPrerender(() => STATE, { loadMessage: async () => message(1.5) });
    const seen: string[] = [];
    pre.subscribe((s) => seen.push(s));
    expect(pre.status()).toBe("idle");
    const p = pre.ready();
    expect(pre.status()).toBe("loading");
    expect(pre.result()).toBeNull();
    const r = await p;
    expect(pre.status()).toBe("ready");
    expect(pre.result()).toBe(r);
    expect(seen).toEqual(["loading", "ready"]);
  });
});
