import { describe, expect, it, vi } from "vitest";
import { StageError } from "../../src/audio/offline";
import { FS } from "../../src/config/frequencyPlan";
import { bpfSosFor } from "../../src/audio/receiver";
import { createReceiverState } from "../../src/state/receiverState";
import {
  acrFromAmplitudes,
  classifyOverall,
  classifySelectivity,
  dirFromPowers,
  measureAcr,
  measureDir,
  measureNre,
  measureSinad,
  measureThd,
  toneAmplitude,
} from "../../src/verify/metrics";

const LEN = 48000;
const TWO_PI = 2 * Math.PI;
const SLOW = 60000;

function make(fn: (n: number) => number): Float32Array {
  return Float32Array.from({ length: LEN }, (_, n) => fn(n));
}
const sine = (a: number, f: number, n: number, d = 0) => a * Math.sin((TWO_PI * f * (n - d)) / FS);

/** Deterministic LCG noise in [-1, 1). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 4294967296) * 2 - 1;
  };
}

describe("Task 9.2: SINAD, THD and NRE", () => {
  it("THD equals 100*h for a tone with a known 2nd harmonic", () => {
    for (const h of [0, 0.01, 0.05, 0.2]) {
      const y = make((n) => sine(0.3, 1000, n) + sine(0.3 * h, 2000, n, 0.2));
      expect(measureThd(y, 1000)).toBeCloseTo(100 * h, 3);
    }
  });

  it("NRE is below 0.1 % and the delay is recovered for fractional delays", () => {
    for (const f of [1000, 1400]) {
      const period = FS / f;
      for (const d of [0, 0.37, 13.5, 120.25, -57.8]) {
        const y = make((n) => sine(0.4, f, n, d) + 0.05);
        const r = measureNre(y, f);
        expect(r.nrePct).toBeLessThan(0.1);
        const expected = ((((d % period) + period) % period) / FS) * 1000;
        // Compare on the circle: 0 and the period are the same delay.
        const diff = Math.abs(r.delayMs - expected);
        const circ = Math.min(diff, (period / FS) * 1000 - diff);
        expect(circ).toBeLessThan(1e-3);
      }
    }
  }, SLOW);

  it("is invariant to gain (float32 rounding limits agreement to ~1e-4 dB)", () => {
    const rnd = lcg(12345);
    const base = Array.from({ length: LEN }, (_, n) =>
      sine(0.3, 1000, n) + sine(0.006, 2000, n, 0.3) + 0.002 * rnd());
    const ys = [1, 5, 0.01].map((g) => Float32Array.from(base, (v) => g * v));
    const ref = {
      sinad: measureSinad(ys[0], 1000),
      thd: measureThd(ys[0], 1000),
      nre: measureNre(ys[0], 1000).nrePct,
    };
    for (const y of ys.slice(1)) {
      expect(Math.abs(measureSinad(y, 1000) - ref.sinad)).toBeLessThan(1e-4);
      expect(Math.abs(measureThd(y, 1000) - ref.thd)).toBeLessThan(1e-4);
      expect(Math.abs(measureNre(y, 1000).nrePct - ref.nre)).toBeLessThan(1e-4);
    }
  }, SLOW);

  it("gives a high SINAD for a clean tone and 20*log10(1/r) for an added 1500 Hz tone", () => {
    expect(measureSinad(make((n) => sine(0.3, 1000, n)), 1000)).toBeGreaterThan(90);
    for (const r of [0.1, 0.01]) {
      const y = make((n) => sine(0.3, 1000, n) + sine(0.3 * r, 1500, n, 0.4));
      expect(Math.abs(measureSinad(y, 1000) - 20 * Math.log10(1 / r))).toBeLessThan(0.01);
    }
  }, SLOW);

  it("ignores a DC offset for SINAD", () => {
    const rnd = lcg(7);
    const noise = Array.from({ length: LEN }, () => 0.01 * rnd());
    const a = make((n) => sine(0.3, 1000, n) + noise[n]);
    const b = make((n) => sine(0.3, 1000, n) + noise[n] + 0.2);
    expect(Math.abs(measureSinad(a, 1000) - measureSinad(b, 1000))).toBeLessThan(1e-3);
  }, SLOW);

  it("rejects invalid inputs", () => {
    const ok = make((n) => sine(0.3, 1000, n));
    expect(() => measureSinad(new Float32Array(28799).fill(0.1), 1000)).toThrow(RangeError);
    expect(() => measureThd(ok, 1001)).toThrow(RangeError);
    expect(() => measureNre(ok, 0)).toThrow(RangeError);
    expect(() => measureSinad(ok, NaN)).toThrow(RangeError);
    const bad = ok.slice();
    bad[10000] = NaN;
    try {
      measureThd(bad, 1000);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(StageError);
      expect((e as StageError).stage).toBe("metrics");
    }
    const outside = ok.slice();
    outside[100] = NaN;
    expect(() => measureThd(outside, 1000)).not.toThrow();
    expect(() => measureSinad(new Float32Array(LEN), 1000)).toThrow(RangeError);
    expect(() => measureNre(new Float32Array(LEN).fill(0.3), 1000)).toThrow(RangeError);
  });

  it("uses only samples 4800..28799", () => {
    const rnd = lcg(99);
    const a = make((n) => sine(0.3, 1000, n) + sine(0.01, 2000, n) + 0.002 * rnd());
    const b = a.slice();
    for (let i = 0; i < 4800; i++) b[i] = 0.9;
    for (let i = 28800; i < LEN; i++) b[i] = -0.7;
    expect(measureSinad(b, 1000)).toBe(measureSinad(a, 1000));
    expect(measureThd(b, 1000)).toBe(measureThd(a, 1000));
    expect(measureNre(b, 1000)).toEqual(measureNre(a, 1000));
  }, SLOW);
});

describe("Task 9.3: classification", () => {
  it("classifySelectivity boundaries", () => {
    expect(classifySelectivity(29.99)).toBe("FAIL");
    expect(classifySelectivity(30)).toBe("PASS (design goal not met)");
    expect(classifySelectivity(39.99)).toBe("PASS (design goal not met)");
    expect(classifySelectivity(40)).toBe("PASS");
    expect(classifySelectivity(-5)).toBe("FAIL");
    expect(classifySelectivity(100)).toBe("PASS");
    expect(classifySelectivity(Infinity)).toBe("PASS");
    expect(classifySelectivity(-Infinity)).toBe("FAIL");
    expect(() => classifySelectivity(NaN)).toThrow(RangeError);
  });

  it("classifyOverall is FAIL if either case fails", () => {
    expect(classifyOverall(45, 29.99)).toBe("FAIL");
    expect(classifyOverall(29.99, 45)).toBe("FAIL");
    expect(classifyOverall(-3, -4)).toBe("FAIL");
    expect(classifyOverall(35, 45)).toBe("PASS (design goal not met)");
    expect(classifyOverall(45, 35)).toBe("PASS (design goal not met)");
    expect(classifyOverall(30, 30)).toBe("PASS (design goal not met)");
    expect(classifyOverall(40, 40)).toBe("PASS");
  });
});

describe("Task 9.3: DIR", () => {
  const two = (a: number, b: number, dc = 0) =>
    make((n) => sine(a, 1000, n) + sine(b, 1400, n, 0.3) + dc);

  it("matches 20*log10(a/b) on a synthetic two-tone buffer, signed, DC ignored", () => {
    for (const ratio of [1000, 31.6, 1, 0.1]) {
      const y = two(0.3, 0.3 / ratio, 0.1);
      const expected = 20 * Math.log10(ratio);
      expect(Math.abs(measureDir(y, 1000, 1400) - expected)).toBeLessThan(0.01);
    }
  }, SLOW);

  it("swapping desired and interferer negates the value", () => {
    const y = two(0.3, 0.02);
    const d = measureDir(y, 1000, 1400);
    const s = measureDir(y, 1400, 1000);
    expect(d).toBeGreaterThan(0);
    expect(Math.abs(d + s)).toBeLessThan(1e-9 * Math.abs(d));
  }, SLOW);

  it("is gain invariant", () => {
    const y = two(0.3, 0.02);
    const y7 = Float32Array.from(y, (v) => 7 * v);
    expect(Math.abs(measureDir(y7, 1000, 1400) - measureDir(y, 1000, 1400))).toBeLessThan(1e-4);
  }, SLOW);

  it("handles an absent interferer or desired tone (finite float32 floor, no abs)", () => {
    expect(measureDir(two(0.3, 0), 1000, 1400)).toBeGreaterThan(80);
    expect(measureDir(two(0, 0.3), 1000, 1400)).toBeLessThan(-80);
  }, SLOW);

  it("rejects non-coherent, identical, overlapping, Nyquist and silent cases", () => {
    const y = two(0.3, 0.02);
    expect(() => measureDir(y, 1000, 1401)).toThrow(RangeError);
    expect(() => measureDir(y, 1001, 1400)).toThrow(RangeError);
    expect(() => measureDir(y, 1000, 1000)).toThrow(RangeError);
    expect(() => measureDir(y, 1000, 1004)).toThrow(RangeError);
    expect(() => measureDir(y, 1000, 24000)).toThrow(RangeError);
    expect(() => measureDir(new Float32Array(LEN), 1000, 1400)).toThrow(RangeError);
  }, SLOW);

  it("dirFromPowers: ratio, infinities and errors", () => {
    expect(dirFromPowers(100, 1)).toBeCloseTo(20, 12);
    expect(dirFromPowers(1, 100)).toBeCloseTo(-20, 12);
    expect(dirFromPowers(1, 0)).toBe(Infinity);
    expect(dirFromPowers(0, 1)).toBe(-Infinity);
    expect(() => dirFromPowers(0, 0)).toThrow(RangeError);
    expect(() => dirFromPowers(-1, 1)).toThrow(RangeError);
    expect(() => dirFromPowers(NaN, 1)).toThrow(RangeError);
  });
});

describe("Task 9.3: ACR pure parts", () => {
  it("acrFromAmplitudes is signed and antisymmetric", () => {
    expect(acrFromAmplitudes(1, 0.01)).toBeCloseTo(40, 12);
    expect(acrFromAmplitudes(0.01, 1)).toBeCloseTo(-40, 12);
    expect(acrFromAmplitudes(1, 1)).toBe(0);
    expect(acrFromAmplitudes(0.3, 0.007)).toBeCloseTo(-acrFromAmplitudes(0.007, 0.3), 12);
  });

  it("acrFromAmplitudes edge cases", () => {
    expect(acrFromAmplitudes(1, 0)).toBe(Infinity);
    expect(acrFromAmplitudes(0, 1)).toBe(-Infinity);
    expect(() => acrFromAmplitudes(0, 0)).toThrow(RangeError);
    expect(() => acrFromAmplitudes(-1, 1)).toThrow(RangeError);
    expect(() => acrFromAmplitudes(1, NaN)).toThrow(RangeError);
    expect(() => acrFromAmplitudes(Infinity, 1)).toThrow(RangeError);
  });

  it("toneAmplitude recovers the amplitude of coherent tones and ignores DC", () => {
    for (const f of [8000, 16000]) {
      expect(Math.abs(toneAmplitude(make((n) => sine(0.37, f, n, 0.3) + 0.2), f) - 0.37)).toBeLessThan(
        1e-5,
      );
    }
    expect(() => toneAmplitude(make((n) => sine(0.37, 8000, n)), 8001)).toThrow(RangeError);
    expect(() => toneAmplitude(make((n) => sine(0.37, 8000, n)), 24000)).toThrow(RangeError);
  }, SLOW);
});

describe("Task 9.3: measureAcr wiring (stub context, not a filter measurement)", () => {
  interface Node {
    kind: string;
    connections: unknown[];
    connect(n: unknown): void;
    frequency?: { value: number };
    type?: string;
    start?: ReturnType<typeof vi.fn>;
  }
  function node(kind: string): Node {
    const n: Node = { kind, connections: [], connect: (x) => void n.connections.push(x) };
    return n;
  }
  function stubFactory(amplitudes: number[]) {
    const ctxs: Array<{ osc: Node; iir: Array<Node & { ff: number[]; fb: number[] }>; dest: Node }> = [];
    const factory = vi.fn(() => {
      const idx = ctxs.length;
      const rec = { osc: node("osc"), iir: [] as Array<Node & { ff: number[]; fb: number[] }>, dest: node("dest") };
      ctxs.push(rec);
      return {
        destination: rec.dest,
        createOscillator() {
          rec.osc.frequency = { value: 0 };
          rec.osc.start = vi.fn();
          return rec.osc;
        },
        createIIRFilter(ff: number[], fb: number[]) {
          const n = Object.assign(node("iir"), { ff, fb });
          rec.iir.push(n);
          return n;
        },
        startRendering: async () => {
          const hz = rec.osc.frequency?.value ?? 0;
          const data = make((n) => sine(amplitudes[idx], hz, n));
          return { sampleRate: 48000, length: 48000, numberOfChannels: 1, getChannelData: () => data };
        },
      } as unknown as OfflineAudioContext;
    });
    return { factory, ctxs };
  }

  it("renders one tone per frequency through the BPF chain and returns the dB ratio", async () => {
    const state = createReceiverState().get();
    const { factory, ctxs } = stubFactory([0.5, 0.005]);
    const acr = await measureAcr(8000, 16000, state, { createContext: factory });
    expect(Math.abs(acr - 40)).toBeLessThan(1e-4);
    expect(factory).toHaveBeenCalledTimes(2);
    const sos = bpfSosFor(state);
    expect(ctxs.map((c) => c.osc.frequency?.value)).toEqual([8000, 16000]);
    for (const c of ctxs) {
      expect(c.osc.type).toBe("sine");
      expect(c.osc.start).toHaveBeenCalledWith(0);
      expect(c.iir).toHaveLength(4);
      c.iir.forEach((f, i) => {
        expect(f.ff).toEqual([sos[i][0], sos[i][1], sos[i][2]]);
        expect(f.fb).toEqual([1, sos[i][3], sos[i][4]]);
      });
      expect(c.osc.connections).toEqual([c.iir[0]]);
      for (let i = 0; i < 3; i++) expect(c.iir[i].connections).toEqual([c.iir[i + 1]]);
      expect(c.iir[3].connections).toEqual([c.dest]);
    }
  });

  it("swapping desired and interferer negates the value", async () => {
    const state = createReceiverState().get();
    const { factory } = stubFactory([0.005, 0.5]);
    const acr = await measureAcr(16000, 8000, state, { createContext: factory });
    expect(Math.abs(acr + 40)).toBeLessThan(1e-4);
  });

  it("rejects non-coherent or Nyquist frequencies before rendering", async () => {
    const state = createReceiverState().get();
    const { factory } = stubFactory([0.5, 0.5]);
    await expect(measureAcr(8001, 16000, state, { createContext: factory })).rejects.toBeInstanceOf(RangeError);
    await expect(measureAcr(8000, 24000, state, { createContext: factory })).rejects.toBeInstanceOf(RangeError);
    expect(factory).not.toHaveBeenCalled();
  });
});
