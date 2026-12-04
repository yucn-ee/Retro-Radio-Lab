import { afterEach, describe, expect, it, vi } from "vitest";
import { coreTest1 } from "../../src/verify/coreTests";
import { FS } from "../../src/config/frequencyPlan";
import { defaultStations } from "../../src/audio/synthesis";
import {
  NOISE_SEED,
  NOISE_SIGMA,
  RENDER_LENGTH_SAMPLES,
  createReceiverState,
  generateNoise,
  planRender,
  runRenderChain,
} from "../../src/receiver";

// Receive-chain wiring tests on a stub OfflineAudioContext (the Milestone 1 pattern in
// receiverTaps.test.ts). They check what is rendered and with which settings, NOT signal correctness.
// The on-band chain (renderSynthesis -> renderReceiver) needs a real OfflineAudioContext: browser
// acceptance in task 8.4.

const LEN = RENDER_LENGTH_SAMPLES;

function stubAudioBuffer() {
  vi.stubGlobal(
    "AudioBuffer",
    class {
      sampleRate: number;
      length: number;
      numberOfChannels = 1;
      private data: Float32Array;
      constructor(o: { length: number; sampleRate: number }) {
        this.sampleRate = o.sampleRate;
        this.length = o.length;
        this.data = new Float32Array(o.length);
      }
      getChannelData() {
        return this.data;
      }
    },
  );
}

function makeFactory() {
  const iirCoeffs: number[][][] = [];
  const sourceBuffers: unknown[] = [];
  const hpf = new Float32Array(LEN);
  for (let i = 0; i < LEN; i++) hpf[i] = 0.2 * Math.sin((2 * Math.PI * 1000 * i) / FS);
  const taps = [hpf, hpf, hpf, hpf];
  const factory = vi.fn((_o: OfflineAudioContextOptions) => {
    const iir: number[][] = [];
    iirCoeffs.push(iir);
    const node = () => ({ connect: vi.fn() });
    return {
      destination: node(),
      createBufferSource() {
        const n = { ...node(), buffer: null as unknown, start: vi.fn() };
        Object.defineProperty(n, "buffer", {
          set: (v) => sourceBuffers.push(v),
          get: () => null,
        });
        return n;
      },
      createIIRFilter(ff: number[], fb: number[]) {
        iir.push([...ff, ...fb]);
        return node();
      },
      createWaveShaper: node,
      createChannelMerger: node,
      startRendering: async () => ({
        sampleRate: 48000,
        length: LEN,
        numberOfChannels: 4,
        getChannelData: (k: number) => taps[k],
      }),
    } as unknown as OfflineAudioContext;
  });
  return { factory, iirCoeffs, sourceBuffers };
}

afterEach(() => vi.unstubAllGlobals());

describe("receive chain: power off", () => {
  it("creates no render context and returns null", async () => {
    const { factory } = makeFactory();
    const out = await runRenderChain(createReceiverState({ tuningKhz: 820 }).get(), { createContext: factory });
    expect(out).toBeNull();
    expect(factory).not.toHaveBeenCalled();
  });
});

describe("receive chain: off-band is noise only", () => {
  it("renders the seeded Noise_Source through one receiver context and no synthesis", async () => {
    stubAudioBuffer();
    const { factory, sourceBuffers } = makeFactory();
    const s = createReceiverState({ power: true, tuningKhz: 1085 }).get(); // guard position
    const out = await runRenderChain(s, { createContext: factory });
    expect(out).not.toBeNull();
    if (!out) return;
    expect(out.plan.kind).toBe("noise");
    expect(factory).toHaveBeenCalledTimes(1); // receiver only; renderSynthesis would add a second
    expect(sourceBuffers).toHaveLength(1);
    expect(Array.from(out.rf)).toEqual(Array.from(generateNoise(LEN, NOISE_SEED, NOISE_SIGMA)));
    expect(out.normalized).toHaveLength(LEN);
  });
});

describe("receive chain: volume invariance", () => {
  it("volume 0 and volume 1 give identical rf, filter coefficients and normalised output", async () => {
    stubAudioBuffer();
    const run = async (volume: number) => {
      const h = makeFactory();
      const out = await runRenderChain(
        createReceiverState({ power: true, tuningKhz: 820, volume }).get(),
        { createContext: h.factory },
      );
      return { out, coeffs: h.iirCoeffs };
    };
    const lo = await run(0);
    const hi = await run(1);
    expect(lo.out).not.toBeNull();
    expect(Array.from(lo.out!.rf)).toEqual(Array.from(hi.out!.rf));
    expect(lo.coeffs).toEqual(hi.coeffs);
    expect(Array.from(lo.out!.normalized)).toEqual(Array.from(hi.out!.normalized));
    expect(lo.out!.plan).toEqual(hi.out!.plan);
  });
});

describe("receive chain: Station A against the Milestone 1 core check", () => {
  it("the stations a dial-1080 plan renders are the ones Core Test 1 expects (analytic composite)", () => {
    const plan = planRender(createReceiverState({ power: true, tuningKhz: 1080 }).get());
    expect(plan.kind).toBe("stations");
    if (plan.kind !== "stations") return;
    expect(plan.stationId).toBe("A");
    expect(plan.receiverState.bpfCenterHz).toBe(8000);
    const x = new Float32Array(FS);
    for (const st of defaultStations()) {
      if (st.modulator.kind !== "tone") throw new Error("expected tone modulator");
      const w = 2 * Math.PI;
      for (let n = 0; n < FS; n++) {
        const t = n / FS;
        x[n] +=
          st.carrierAmplitude *
          (1 + st.modIndex * Math.sin(w * st.modulator.hz * t)) *
          Math.sin(w * st.carrierHz * t + st.carrierPhaseRad);
      }
    }
    expect(coreTest1(x).status).toBe("PASS");
  });
});
