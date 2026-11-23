import { describe, expect, it } from "vitest";
import { bpfSosFor } from "../../src/audio/receiver";
import { FS } from "../../src/config/frequencyPlan";
import { sosResponse } from "../../src/dsp/sos";
import { createReceiverState } from "../../src/state/receiverState";
import {
  DIR_PHASE_COMBINATIONS,
  browserBpfResponseDb,
  combineSectionResponses,
  evaluateSelectivity,
  passbandFromResponse,
  passbandGrid,
  runCoreTest3,
  type CoreTest3Deps,
} from "../../src/verify/coreTests";

const GOOD_DIR = [134, 134, 134, 134];
const ANALYTIC = { A: 43.5, B: 43.5 };

function analyticGrid(centerHz: number): { f: Float64Array; db: Float64Array } {
  const f = Float64Array.from(passbandGrid());
  const sos = bpfSosFor(createReceiverState({ bpfCenterHz: centerHz }).get());
  return { f, db: sosResponse(sos, FS, f).magDb };
}

describe("passbandFromResponse", () => {
  it("analytic tuned A: edges 5500/10500, width 5000, ripple ~0.815 dB", () => {
    const { f, db } = analyticGrid(8000);
    const p = passbandFromResponse(f, db, 8000);
    expect(Math.abs(p.lowHz - 5500)).toBeLessThan(1);
    expect(Math.abs(p.highHz - 10500)).toBeLessThan(1);
    expect(Math.abs(p.widthHz - 5000)).toBeLessThan(2);
    expect(Math.abs(p.rippleDb - 0.815)).toBeLessThan(0.05);
  });

  it("analytic tuned B: edges 13500/18500", () => {
    const { f, db } = analyticGrid(16000);
    const p = passbandFromResponse(f, db, 16000);
    expect(Math.abs(p.lowHz - 13500)).toBeLessThan(1);
    expect(Math.abs(p.highHz - 18500)).toBeLessThan(1);
  });

  it("interpolates a known crossing on a synthetic response", () => {
    // Linear V shape: gain = -|f - 100| * 0.1 dB, grid step 5 Hz.
    const f = Float64Array.from({ length: 1000 }, (_, i) => 5 * i);
    const db = Float64Array.from(f, (x) => -Math.abs(x - 2500) * 0.1);
    // Level = -3.0103 -> crossing at |f - 2500| = 30.103
    const p = passbandFromResponse(f, db, 2500);
    expect(p.lowHz).toBeCloseTo(2500 - 30.103, 2);
    expect(p.highHz).toBeCloseTo(2500 + 30.103, 2);
  });

  it("throws RangeError when there is no -3 dB crossing", () => {
    const f = Float64Array.from({ length: 1000 }, (_, i) => 5 * i);
    const flat = new Float64Array(1000);
    expect(() => passbandFromResponse(f, flat, 2500)).toThrow(RangeError);
  });

  it("throws RangeError for mismatched grids and NaN", () => {
    expect(() => passbandFromResponse([0, 1, 2, 3], [0, 0, 0], 1)).toThrow(RangeError);
    expect(() => passbandFromResponse([0, 1, 2], [0, NaN, 0], 1)).toThrow(RangeError);
  });
});

describe("combineSectionResponses", () => {
  it("adds dB values (multiplies magnitudes)", () => {
    const out = combineSectionResponses([[0.5, 1], [0.5, 2]]);
    expect(out[0]).toBeCloseTo(40 * Math.log10(0.5), 9);
    expect(out[1]).toBeCloseTo(20 * Math.log10(2), 9);
  });
  it("rejects length mismatch", () => {
    expect(() => combineSectionResponses([[1, 1], [1]])).toThrow(RangeError);
  });
});

describe("evaluateSelectivity: ACR", () => {
  it("both 43.5 dB with good DIR -> PASS", () => {
    const r = evaluateSelectivity(43.5, 43.5, GOOD_DIR, GOOD_DIR, ANALYTIC);
    expect(r.status).toBe("PASS");
    expect(r.acrOverall).toBe("PASS");
    expect(r.investigate).toEqual([]);
  });
  it("keeps the sign: -5 dB is FAIL", () => {
    const r = evaluateSelectivity(-5, 43.5, GOOD_DIR, GOOD_DIR, ANALYTIC);
    expect(r.acrA.value).toBe(-5);
    expect(r.acrA.status).toBe("FAIL");
    expect(r.status).toBe("FAIL");
    expect(r.reasons.length).toBe(1);
  });
  it("analytic difference 1.2 dB is flagged, 0.9 dB is not", () => {
    const flagged = evaluateSelectivity(44.7, 43.5, GOOD_DIR, GOOD_DIR, ANALYTIC);
    expect(flagged.investigate.some((s) => s.includes("ACR tuned A"))).toBe(true);
    const quiet = evaluateSelectivity(44.4, 43.5, GOOD_DIR, GOOD_DIR, ANALYTIC);
    expect(quiet.investigate).toEqual([]);
  });
  it("flags a getFrequencyResponse mismatch above 1 dB", () => {
    const r = evaluateSelectivity(43.5, 43.5, GOOD_DIR, GOOD_DIR, ANALYTIC, { A: 43.5, B: 41.9 });
    expect(r.investigate.some((s) => s.includes("getFrequencyResponse"))).toBe(true);
  });
});

describe("evaluateSelectivity: DIR four phases", () => {
  it("[134,134,134,59] -> worst 59, PASS", () => {
    const r = evaluateSelectivity(43.5, 43.5, [134, 134, 134, 59], GOOD_DIR, ANALYTIC);
    expect(r.dirWorstA.value).toBe(59);
    expect(r.dirA).toHaveLength(4);
    expect(r.status).toBe("PASS");
  });
  it("[134,35,134,134] -> worst 35, design goal not met, investigate", () => {
    const r = evaluateSelectivity(43.5, 43.5, [134, 35, 134, 134], GOOD_DIR, ANALYTIC);
    expect(r.dirWorstA.status).toBe("PASS (design goal not met)");
    expect(r.status).toBe("PASS (design goal not met)");
    expect(r.goalNotMet.length).toBe(1);
    expect(r.investigate.some((s) => s.includes("DIR tuned A"))).toBe(true);
  });
  it("[134,29.99,134,134] -> FAIL overall", () => {
    const r = evaluateSelectivity(43.5, 43.5, [134, 29.99, 134, 134], GOOD_DIR, ANALYTIC);
    expect(r.dirWorstA.status).toBe("FAIL");
    expect(r.dirOverall).toBe("FAIL");
    expect(r.status).toBe("FAIL");
  });
  it("tuned B failing alone fails overall", () => {
    const r = evaluateSelectivity(43.5, 43.5, GOOD_DIR, [134, 134, 20, 134], ANALYTIC);
    expect(r.status).toBe("FAIL");
  });
});

describe("evaluateSelectivity: 30/40 boundaries and structure", () => {
  const cases: Array<[number, string]> = [
    [29.99, "FAIL"],
    [30, "PASS (design goal not met)"],
    [39.99, "PASS (design goal not met)"],
    [40, "PASS"],
  ];
  for (const [v, expected] of cases) {
    it(`${v} dB -> ${expected} for ACR and DIR`, () => {
      const acr = evaluateSelectivity(v, 43.5, GOOD_DIR, GOOD_DIR, { A: v, B: 43.5 });
      expect(acr.acrA.status).toBe(expected);
      const dir = evaluateSelectivity(43.5, 43.5, [v, 134, 134, 134], GOOD_DIR, ANALYTIC);
      expect(dir.dirWorstA.status).toBe(expected);
    });
  }
  it("reports ACR and DIR separately, side by side, signed", () => {
    const r = evaluateSelectivity(43.5, -2, GOOD_DIR, [134, 134, 134, 50], ANALYTIC);
    expect(r.selectivity.map((s) => s.tuning)).toEqual(["A", "B"]);
    expect(r.selectivity[1].acrDb).toBe(-2);
    expect(r.selectivity[1].dirWorstDb).toBe(50);
    expect(r.selectivity[1].dirAllDb).toEqual([134, 134, 134, 50]);
    expect(r.acrOverall).toBe("FAIL");
    expect(r.dirOverall).toBe("PASS");
    expect(r.phases).toHaveLength(4);
  });
});

describe("evaluateSelectivity: invalid inputs", () => {
  it("wrong DIR count -> RangeError", () => {
    expect(() => evaluateSelectivity(43.5, 43.5, [1, 2, 3], GOOD_DIR, ANALYTIC)).toThrow(RangeError);
    expect(() => evaluateSelectivity(43.5, 43.5, GOOD_DIR, [1, 2, 3, 4, 5], ANALYTIC)).toThrow(RangeError);
  });
  it("NaN -> RangeError", () => {
    expect(() => evaluateSelectivity(NaN, 43.5, GOOD_DIR, GOOD_DIR, ANALYTIC)).toThrow(RangeError);
    expect(() => evaluateSelectivity(43.5, 43.5, [134, NaN, 134, 134], GOOD_DIR, ANALYTIC)).toThrow(RangeError);
  });
});

describe("runCoreTest3 wiring with injected pipeline steps", () => {
  function fakeResponseContext(calls: { n: number }): () => BaseAudioContext {
    return () =>
      ({
        createIIRFilter(ff: number[], fb: number[]) {
          const sos = [[ff[0], ff[1], ff[2], fb[1], fb[2]]] as [number, number, number, number, number][];
          return {
            connect() {},
            getFrequencyResponse(f: Float32Array, mag: Float32Array, phase: Float32Array) {
              calls.n++;
              const r = sosResponse(sos, FS, Float64Array.from(f));
              for (let i = 0; i < f.length; i++) {
                mag[i] = 10 ** (r.magDb[i] / 20);
                phase[i] = r.phaseRad[i];
              }
            },
          };
        },
      }) as unknown as BaseAudioContext;
  }

  it("calls every step in the specified order and counts", async () => {
    const calls = { n: 0 };
    const acrCalls: Array<[number, number, number]> = [];
    const synthPhases: Array<[number, number]> = [];
    const receiverCenters: number[] = [];
    let measureDirCalls = 0;
    const deps: Partial<CoreTest3Deps> = {
      measureAcr: async (d, i, state) => {
        acrCalls.push([d, i, state.bpfCenterHz]);
        return 43.5;
      },
      renderSynthesis: (async (stations: Array<{ id: string; carrierPhaseRad: number }>) => {
        synthPhases.push([stations[0].carrierPhaseRad, stations[1].carrierPhaseRad]);
        return {} as AudioBuffer;
      }) as unknown as CoreTest3Deps["renderSynthesis"],
      renderReceiver: (async (_rf: unknown, state: { bpfCenterHz: number }) => {
        receiverCenters.push(state.bpfCenterHz);
        return { hpf: new Float32Array(1), sampleRate: 48000 };
      }) as unknown as CoreTest3Deps["renderReceiver"],
      normalize: (() => new Float32Array(1)) as unknown as CoreTest3Deps["normalize"],
      measureDir: ((_y: Float32Array, d: number, i: number) => {
        measureDirCalls++;
        return d === 1000 && i === 1400 ? 100 : 90;
      }) as CoreTest3Deps["measureDir"],
    };
    const { passband, coreTest3 } = await runCoreTest3({
      deps,
      createResponseContext: fakeResponseContext(calls),
    });
    expect(acrCalls).toEqual([
      [8000, 16000, 8000],
      [16000, 8000, 16000],
    ]);
    const combos = DIR_PHASE_COMBINATIONS.map((c) => [c[0], c[1]]);
    expect(synthPhases).toEqual([...combos, ...combos]);
    expect(receiverCenters).toEqual([8000, 8000, 8000, 8000, 16000, 16000, 16000, 16000]);
    expect(measureDirCalls).toBe(8);
    // One getFrequencyResponse call per BPF section, two tunings.
    expect(calls.n).toBe(2 * bpfSosFor(createReceiverState().get()).length);
    expect(coreTest3.dirA.every((m) => m.value === 100)).toBe(true);
    expect(coreTest3.dirB.every((m) => m.value === 90)).toBe(true);
    expect(coreTest3.status).toBe("PASS");
    expect(passband.tunings.map((t) => t.tuning)).toEqual(["A", "B"]);
    expect(Math.abs(passband.lowHz - 5500)).toBeLessThan(1);
    expect(passband.tunings[0].maxAbsDiffDb).toBeLessThan(0.01);
    expect(passband.status).toBe("REPORT");
  }, 60000);

  it("browserBpfResponseDb calls getFrequencyResponse on each section", () => {
    const calls = { n: 0 };
    const sos = bpfSosFor(createReceiverState().get());
    const db = browserBpfResponseDb(
      (fakeResponseContext(calls) as () => BaseAudioContext)(),
      sos,
      passbandGrid(),
    );
    expect(calls.n).toBe(sos.length);
    expect(db).toHaveLength(4801);
  });
});
