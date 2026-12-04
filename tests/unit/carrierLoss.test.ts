import { describe, expect, it } from "vitest";
import { bpfSosFor } from "../../src/audio/receiver";
import type { ReceiverTaps } from "../../src/audio/receiver";
import { defaultStations } from "../../src/audio/synthesis";
import { FS } from "../../src/config/frequencyPlan";
import {
  RENDER_LENGTH_SAMPLES,
  applySosFloat64,
  assembleRenderResult,
  createReceiverState,
  generateNoise,
  planRender,
  publishRenderResult,
  tuningErrorDialKhz,
  type RenderChainOutput,
  type RenderResult,
  type RfBandwidthSetting,
} from "../../src/receiver";

// Task 13.1 (story-progression-p0, Req 13.2-13.5, 13.7). Pure TypeScript chain, no OfflineAudioContext:
// the RF input is the analytic two-station composite plus the seeded Noise_Source (as the pipeline builds
// it) and the RF_Filter output is the same SOS cascade the receiver uses (`bpfSosFor`), in float64.
// The Web Audio render itself is browser acceptance, as for spectra.test.ts.

const SETTINGS: RfBandwidthSetting[] = ["wide", "medium", "narrow"];
/** Every 1 kHz dial position of both station windows. */
const WINDOW_DIALS: Record<"A" | "B", number[]> = {
  A: Array.from({ length: 10 }, (_, i) => 1075 + i),
  B: Array.from({ length: 10 }, (_, i) => 1086 + i),
};
const CENTRE_DIAL = { A: 1080, B: 1090 } as const;
/** Stated tolerances: 0 dB at perfect tuning; the loss may exceed 0 only by estimator/filter-peak offset. */
const CENTRE_TOL_DB = 0.05;
const ABOVE_ZERO_TOL_DB = 0.25;

type State = ReturnType<ReturnType<typeof createReceiverState>["get"]>;

function compositeRf(state: State): Float32Array {
  const plan = planRender(state);
  if (plan.kind !== "stations") throw new Error("on-band expected");
  const x = new Float32Array(RENDER_LENGTH_SAMPLES);
  for (const st of defaultStations()) {
    if (st.modulator.kind !== "tone") throw new Error("tone expected");
    for (let n = 0; n < x.length; n++) {
      const t = n / FS;
      x[n] +=
        st.carrierAmplitude *
        plan.antennaGains[st.id] *
        (1 + st.modIndex * Math.sin(2 * Math.PI * st.modulator.hz * t)) *
        Math.sin(2 * Math.PI * st.carrierHz * t);
    }
  }
  const noise = generateNoise(RENDER_LENGTH_SAMPLES, plan.noise.seed, plan.noise.sigma);
  for (let i = 0; i < x.length; i++) x[i] += noise[i];
  return x;
}

function stateOf(dial: number, setting: RfBandwidthSetting): State {
  return createReceiverState({ power: true, tuningKhz: dial, rfBandwidthSetting: setting } as never).get();
}

function makeOut(state: State): RenderChainOutput {
  const plan = planRender(state);
  if (plan.kind === "silent") throw new Error("power on expected");
  const rf = plan.kind === "stations" ? compositeRf(state) : generateNoise(RENDER_LENGTH_SAMPLES);
  const bpf = applySosFloat64(bpfSosFor(state), rf);
  const rectifier = bpf.map(Math.abs);
  const taps = { bpf, rectifier, lpf: rectifier, hpf: rectifier, sampleRate: 48000 } as unknown as ReceiverTaps;
  return { plan, rf, taps, normalized: rectifier };
}

const fakeAudio = { length: RENDER_LENGTH_SAMPLES } as unknown as AudioBuffer;

function resultOf(dial: number, setting: RfBandwidthSetting): RenderResult {
  const s = stateOf(dial, setting);
  return assembleRenderResult(s, 1, makeOut(s), fakeAudio);
}

function lossOf(dial: number, setting: RfBandwidthSetting): number {
  const r = resultOf(dial, setting);
  if (r.carrierLossDb === null) throw new Error(`carrierLossDb null at dial ${dial}`);
  return r.carrierLossDb.data;
}

describe("carrierLossDb per 1 kHz dial position (task 13.1)", () => {
  it("is 0 dB at the window centre, finite and <= tolerance everywhere, for WIDE, MED and NARROW in both windows", () => {
    const table: Record<string, number[]> = {};
    for (const setting of SETTINGS) {
      for (const win of ["A", "B"] as const) {
        const row: number[] = [];
        for (const dial of WINDOW_DIALS[win]) {
          const r = resultOf(dial, setting);
          const c = r.carrierLossDb;
          expect(c, `${setting} dial ${dial}`).not.toBeNull();
          expect(c!.tag).toBe("measured");
          expect(c!.unit).toBe("dB");
          expect(c!.axis).toBeNull();
          expect(Number.isFinite(c!.data), `${setting} dial ${dial} finite`).toBe(true);
          expect(c!.data, `${setting} dial ${dial} <= tolerance`).toBeLessThanOrEqual(ABOVE_ZERO_TOL_DB);
          if (dial === CENTRE_DIAL[win]) {
            expect(Math.abs(c!.data), `${setting} centre ${dial}`).toBeLessThan(CENTRE_TOL_DB);
          }
          row.push(Number(c!.data.toFixed(3)));
        }
        table[`${setting} ${win} (dial ${WINDOW_DIALS[win][0]}..${WINDOW_DIALS[win][9]})`] = row;
      }
    }
    // Recorded for docs; no monotonicity is asserted.
    console.log("carrierLossDb (dB) per dial position:\n" + JSON.stringify(table, null, 1));
  });

  it("is computed from the render: a detuned NARROW render differs from the centre, and scaling the filter output moves it", () => {
    const centre = lossOf(1080, "narrow");
    const detuned = lossOf(1075, "narrow"); // filter centre 2000 Hz below the 8000 Hz carrier
    expect(centre - detuned).toBeGreaterThan(3);

    const s = stateOf(1080, "medium");
    const out = makeOut(s);
    const halved: RenderChainOutput = {
      ...out,
      taps: { ...out.taps, bpf: out.taps.bpf.map((v) => v * 0.5) } as unknown as ReceiverTaps,
    };
    const base = assembleRenderResult(s, 1, out, fakeAudio).carrierLossDb!.data;
    const half = assembleRenderResult(s, 1, halved, fakeAudio).carrierLossDb!.data;
    expect(Math.abs(base - half - 20 * Math.log10(2))).toBeLessThan(0.05);
  });

  it("is independent of the antenna gain and leaves signalStrengthDb as the carrier level in the RF input", () => {
    const r = resultOf(1078, "medium");
    expect(r.signalStrengthDb).not.toBeNull();
    expect(r.signalStrengthDb!.data).toBeLessThanOrEqual(0);
    expect(r.carrierLossDb!.data).not.toBe(r.signalStrengthDb!.data);
  });

  it("is null off-band and the Power-off path publishes nothing", async () => {
    for (const dial of [600, 1000, 1085, 1100, 1600]) {
      const r = resultOf(dial, "medium");
      expect(r.carrierLossDb, `dial ${dial}`).toBeNull();
      expect(r.signalStrengthDb).toBeNull();
    }
    await expect(publishRenderResult(createReceiverState({ power: false }).get(), 0)).rejects.toThrow(RangeError);
  });
});

describe("tuningErrorDialKhz (task 13.1)", () => {
  it("is the signed dial offset from the nearest station window centre, tagged illustrative", () => {
    expect(tuningErrorDialKhz(1080)).toBe(0);
    expect(tuningErrorDialKhz(1075)).toBe(-5);
    expect(tuningErrorDialKhz(1084)).toBe(4);
    expect(tuningErrorDialKhz(1090)).toBe(0);
    expect(tuningErrorDialKhz(1086)).toBe(-4);
    expect(tuningErrorDialKhz(1085)).toBe(5); // guard counts to Station A
    expect(tuningErrorDialKhz(Number.NaN)).toBeNull();
    for (const dial of [600, 1077, 1085, 1093, 1600]) {
      const r = resultOf(dial, "wide");
      expect(r.tuningErrorDialKhz!.tag).toBe("illustrative");
      expect(r.tuningErrorDialKhz!.unit).toBe("dial kHz");
      expect(r.tuningErrorDialKhz!.data).toBe(tuningErrorDialKhz(dial));
    }
  });
});
