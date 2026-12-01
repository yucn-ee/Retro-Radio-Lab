import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { bpfSosFor, type ReceiverTaps } from "../../src/audio/receiver";
import { FS } from "../../src/config/frequencyPlan";
import { sosResponse } from "../../src/dsp/sos";
import {
  RENDER_LENGTH_SAMPLES,
  STATION_SEARCH_VIEW,
  assembleRenderResult,
  computeFilterResponse,
  computeSpectrum,
  createReceiverState,
  generateNoise,
  mapDialToScaled,
  planRender,
  type RenderChainOutput,
  type RenderResult,
} from "../../src/receiver";
import { defaultStations } from "../../src/audio/synthesis";
import { computeSpeechFidelityMetrics } from "../../src/receiver/taskEvaluators";

// Feature: receiver-mvp-dsp, Property 16: Data_Tag faithfulness
// **Validates: Requirements 3.8, 3.9, 4.8**
//
// The render data are produced by the analytic Node harness of spectra.test.ts (the real
// OfflineAudioContext path is browser acceptance, task 8.4). The assembler is the code under test.

const NUM_RUNS = 100;
const SEED = 20260416;

type State = ReturnType<ReturnType<typeof createReceiverState>["get"]>;
type Assembler = (state: State, generation: number, out: RenderChainOutput, audio: AudioBuffer) => RenderResult;

const ALL_KEYS = [
  "renderGeneration", "stale", "signalStrengthDb", "snrDb", "tuningOffsetHz", "tuningOffsetDialKhz",
  "rfInputSpectrum", "rfFilteredSpectrum", "filterResponse", "amWaveform", "referenceEnvelope",
  "detectorOutput", "postChainOutput", "detectorMetrics", "receptionMetrics", "audioFilter", "audioOutput",
] as const;
/**
 * Task 12.3: signalStrengthDb and snrDb exist on-band; off-band there is no carrier and no target signal.
 * This harness supplies no rc-mode output (`out.rc` absent, ideal-tap fallback for both detectorMode
 * values), so detectorMetrics and the Task 14.3 audioFilter view are always null here.
 */
const nullableKeys = (onBand: boolean): Set<string> =>
  new Set<string>(
    onBand ? ["detectorMetrics", "audioFilter"] : ["signalStrengthDb", "snrDb", "detectorMetrics", "audioFilter"],
  );
/**
 * receptionMetrics members that are numbers on-band in this harness: Task 12.3 (DIR, quality, whistle)
 * and Task 15.1 (Speech_Fidelity). The Task 14.3 members need an rc-mode render and stay null here.
 */
const ON_BAND_METRICS = ["dirDb", "qualityDb", "whistleLevelDb", "levelLossDb1000", "fidelity1700Db", "fidelityDeltaDb"];
const TAGS = new Set(["measured", "illustrative", "analytic"]);

const stationsCache = new Map<string, Float32Array>();
function stationRf(only?: "A" | "B"): Float32Array {
  const key = only ?? "both";
  const cached = stationsCache.get(key);
  if (cached) return cached;
  const x = new Float32Array(RENDER_LENGTH_SAMPLES);
  for (const st of defaultStations()) {
    if (st.modulator.kind !== "tone") throw new Error("tone expected");
    if (only !== undefined && st.id !== only) continue;
    for (let n = 0; n < x.length; n++) {
      const t = n / FS;
      x[n] +=
        st.carrierAmplitude *
        (1 + st.modIndex * Math.sin(2 * Math.PI * st.modulator.hz * t)) *
        Math.sin(2 * Math.PI * st.carrierHz * t);
    }
  }
  stationsCache.set(key, x);
  return x;
}
let noiseCache: Float32Array | null = null;
const noiseRf = (): Float32Array => (noiseCache ??= generateNoise(RENDER_LENGTH_SAMPLES));

function applySos(sos: ReturnType<typeof bpfSosFor>, x: Float32Array): Float32Array {
  let cur = Float64Array.from(x);
  for (const [b0, b1, b2, a1, a2] of sos) {
    const y = new Float64Array(cur.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let n = 0; n < cur.length; n++) {
      const xn = cur[n]!;
      const yn = b0 * xn + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = xn; y2 = y1; y1 = yn; y[n] = yn;
    }
    cur = y;
  }
  return Float32Array.from(cur);
}

function makeOut(state: State): RenderChainOutput {
  const plan = planRender(state);
  if (plan.kind === "silent") throw new Error("power on expected");
  const rf = plan.kind === "stations" ? stationRf() : noiseRf();
  const bpf = applySos(bpfSosFor(state), rf);
  const rectifier = bpf.map(Math.abs);
  let mean = 0;
  for (const v of rectifier) mean += v;
  mean /= rectifier.length;
  const hpf = rectifier.map((v) => v - mean);
  const taps = { bpf, rectifier, lpf: hpf, hpf, sampleRate: 48000 } as unknown as ReceiverTaps;
  // Separated branches for the SNR (on-band only): the tuned station alone and the seeded noise.
  const separated =
    plan.kind === "stations" ? { rfTarget: stationRf(plan.stationId), rfNoise: noiseRf() } : {};
  return { plan, rf, ...separated, taps, normalized: hpf };
}

const fakeAudio = { length: RENDER_LENGTH_SAMPLES } as unknown as AudioBuffer;

const stateArb = fc.record({
  tuningKhz: fc.oneof(fc.integer({ min: 600, max: 1600 }), fc.integer({ min: 1070, max: 1100 })),
  rfBandwidthSetting: fc.constantFrom("wide", "medium", "narrow"),
  antennaAngleDeg: fc.double({ min: 0, max: 179.9, noNaN: true }),
  volume: fc.double({ min: 0, max: 1, noNaN: true }),
  detectorTauUs: fc.integer({ min: 20, max: 2000 }),
  audioLpfCutoffHz: fc.integer({ min: 1200, max: 6000 }),
  // Task 13.4: Service_Mode now selects a different input (the service plan has its own tags and nulls:
  // no signal strength, no SNR, always-measured offset). It is covered in detectorStage.test.ts, so this
  // station/noise property fixes it to false. `detectorMode` stays random: this harness supplies no `rc`
  // output, so it exercises the ideal-tap fallback of the assembler for both values.
  serviceMode: fc.constant(false),
  detectorMode: fc.constantFrom("ideal", "rc"),
});

function numericArrays(data: unknown): ArrayLike<number>[] {
  if (data instanceof Float32Array || data instanceof Float64Array) return [data];
  if (data !== null && typeof data === "object") {
    const d = data as Record<string, unknown>;
    return Object.values(d).filter(
      (v): v is Float32Array | Float64Array => v instanceof Float32Array || v instanceof Float64Array,
    );
  }
  return [];
}

/** Axis labels may name only the scaled plan or the dial; never a real-world RF frequency. */
function axisIsHonest(a: { label: string; unit: string } | null): boolean {
  if (a === null) return true;
  if (typeof a.label !== "string" || a.label.length === 0 || typeof a.unit !== "string" || a.unit.length === 0) {
    return false;
  }
  const text = `${a.label} ${a.unit}`;
  if (/MHz|GHz|real|broadcast/i.test(text)) return false;
  if (/Hz/.test(text) && !/scaled|dial/i.test(text)) return false;
  if (/RF/.test(a.label) && !/scaled/i.test(a.label)) return false;
  return true;
}

function property16(assemble: Assembler) {
  return fc.property(stateArb, (patch) => {
    const state = createReceiverState({ power: true, ...patch } as never).get();
    const out = makeOut(state);
    const r = assemble(state, 7, out, fakeAudio);
    const rec = r as unknown as Record<string, unknown>;

    // Shape: every key present, missing values are exactly null.
    const mapping = mapDialToScaled(state.tuningKhz);
    const nullable = nullableKeys(mapping.onBand);
    for (const k of ALL_KEYS) {
      expect(Object.prototype.hasOwnProperty.call(rec, k), `key ${k}`).toBe(true);
      expect(rec[k], `value ${k}`).not.toBeUndefined();
      if (!nullable.has(k)) expect(rec[k], `non-null ${k}`).not.toBeNull();
    }
    for (const k of nullable) expect(rec[k]).toBeNull();
    for (const [name, m] of Object.entries(r.receptionMetrics.data)) {
      if (mapping.onBand && ON_BAND_METRICS.includes(name)) {
        expect(typeof m, `receptionMetrics.${name}`).toBe("number");
        expect(Number.isFinite(m as number), `receptionMetrics.${name} finite`).toBe(true);
      } else {
        expect(m, `receptionMetrics.${name}`).toBeNull();
      }
    }

    // Every non-null field is a TaggedSeries with tag, unit and an honest axis; arrays finite.
    const series: [string, { data: unknown; tag: string; unit: string; axis: { label: string; unit: string } | null }][] =
      ALL_KEYS.filter((k) => typeof rec[k] === "object" && rec[k] !== null).map((k) => [k, rec[k] as never]);
    expect(series.length).toBe(ALL_KEYS.length - nullable.size - 2); // minus the null fields and renderGeneration/stale
    for (const [k, s] of series) {
      expect(TAGS.has(s.tag), `tag of ${k}`).toBe(true);
      expect(typeof s.unit === "string" && s.unit.length > 0, `unit of ${k}`).toBe(true);
      expect(s.axis === null || typeof s.axis === "object", `axis of ${k}`).toBe(true);
      expect(axisIsHonest(s.axis), `axis label of ${k}`).toBe(true);
      if (numericArrays(s.data).length > 0) expect(s.axis, `axis present for array ${k}`).not.toBeNull();
      if (typeof s.data === "number") expect(s.axis, `scalar axis ${k}`).toBeNull();
      for (const a of numericArrays(s.data)) {
        for (let i = 0; i < a.length; i++) {
          if (!Number.isFinite(a[i]!)) throw new Error(`non-finite value in ${k} at ${i}`);
        }
      }
    }
    expect(Number.isFinite(r.tuningOffsetHz.data)).toBe(true);
    expect(Number.isFinite(r.tuningOffsetDialKhz.data)).toBe(true);

    // Tag decisions (task 8.1; signalStrengthDb and snrDb are `measured` since task 12.3).
    if (mapping.onBand) {
      expect(r.signalStrengthDb!.tag).toBe("measured");
      expect(r.snrDb!.tag).toBe("measured");
    }
    const onBandTag = mapping.onBand ? "measured" : "illustrative";
    expect(r.tuningOffsetHz.tag).toBe(onBandTag);
    expect(r.tuningOffsetDialKhz.tag).toBe(onBandTag);
    expect(r.referenceEnvelope.tag).toBe("illustrative");
    for (const s of [r.rfInputSpectrum, r.rfFilteredSpectrum, r.amWaveform, r.detectorOutput,
      r.postChainOutput, r.receptionMetrics, r.audioOutput]) {
      expect(s.tag).toBe("measured");
    }
    expect(r.filterResponse.tag).toBe("analytic");

    // Traceability of `measured` fields to this snapshot.
    const expectedResp = sosResponse(bpfSosFor(state), FS, r.filterResponse.data.freqHz).magDb;
    expect(Array.from(r.filterResponse.data.magDb)).toEqual(Array.from(expectedResp));
    const other = createReceiverState({
      power: true,
      ...patch,
      rfBandwidthSetting: patch.rfBandwidthSetting === "wide" ? "narrow" : "wide",
    } as never).get();
    expect(Array.from(computeFilterResponse(other).data.magDb)).not.toEqual(Array.from(r.filterResponse.data.magDb));
    expect(Array.from(r.rfInputSpectrum.data.dbfs)).toEqual(Array.from(computeSpectrum(out.rf, "x").dbfs));
    expect(Array.from(r.rfFilteredSpectrum.data.dbfs)).toEqual(Array.from(computeSpectrum(out.taps.bpf, "x").dbfs));
    expect(Array.from(r.amWaveform.data.samples)).toEqual(Array.from(out.taps.bpf.slice(4800, 9600)));
    expect(Array.from(r.detectorOutput.data)).toEqual(Array.from(out.taps.rectifier.slice(4800, 9600)));
    expect(Array.from(r.postChainOutput.data)).toEqual(Array.from(out.taps.hpf.slice(4800, 9600)));
    expect(r.audioOutput.data).toBe(fakeAudio);
    expect(r.tuningOffsetDialKhz.data).toBe(r.tuningOffsetHz.data / 400);
    if (mapping.onBand) {
      const carrier = mapping.stationId === "A" ? 8000 : 16000;
      expect(Math.abs(r.tuningOffsetHz.data - (carrier - state.bpfCenterHz))).toBeLessThan(1);
      // Task 15.1 members trace to this snapshot's setting, filter centre and tuned carrier.
      const fid = computeSpeechFidelityMetrics(state.rfBandwidthSetting, state.bpfCenterHz, carrier);
      expect(r.receptionMetrics.data.levelLossDb1000).toBe(fid.levelLossDb1000);
      expect(r.receptionMetrics.data.fidelity1700Db).toBe(fid.fidelity1700Db);
      expect(r.receptionMetrics.data.fidelityDeltaDb).toBe(fid.fidelityDeltaDb);
    } else {
      const nearest = state.tuningKhz > 1085 ? 16000 : 8000;
      expect(r.tuningOffsetHz.data).toBe(nearest - mapping.centreHz);
    }

    // STATION_SEARCH_VIEW is illustrative for every entry and never carries a render axis.
    expect(STATION_SEARCH_VIEW.length).toBeGreaterThan(0);
    for (const e of STATION_SEARCH_VIEW) {
      expect(e.tag).toBe("illustrative");
      expect(e.unit).toBe("dial kHz");
      expect(e.axis).toBeNull();
    }
  });
}

const real: Assembler = (s, g, o, a) => assembleRenderResult(s, g, o, a);

/** Test-local broken variants (not shipped code). */
const offBandMeasured: Assembler = (s, g, o, a) => {
  const r = real(s, g, o, a);
  return { ...r, tuningOffsetHz: { ...r.tuningOffsetHz, tag: "measured" } };
};
const undefinedKey: Assembler = (s, g, o, a) => {
  const r = real(s, g, o, a);
  return { ...r, snrDb: undefined } as unknown as RenderResult;
};
const wrongSnapshotResponse: Assembler = (s, g, o, a) => {
  const r = real(s, g, o, a);
  return { ...r, filterResponse: computeFilterResponse(createReceiverState().get()) };
};

function runCheck(label: string, assemble: Assembler) {
  const details = fc.check(property16(assemble), { numRuns: NUM_RUNS, seed: SEED });
  // eslint-disable-next-line no-console
  console.log(
    `P16 ${label}: failed=${details.failed} seed=${details.seed} runs=${details.numRuns} skips=${details.numSkips} counterexample=${JSON.stringify(details.counterexample)} error=${String(details.errorInstance)}`,
  );
  return details;
}

describe("Feature: receiver-mvp-dsp, Property 16: Data_Tag faithfulness", () => {
  it("holds for assembleRenderResult over arbitrary valid snapshots", () => {
    const details = runCheck("real", real);
    if (details.failed) throw new Error(fc.defaultReportMessage(details) ?? "property failed");
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  }, 120_000);

  it("detects an assembler that tags the off-band offset measured (mutant check)", () => {
    expect(runCheck("mutant offBandMeasured", offBandMeasured).failed).toBe(true);
  }, 120_000);

  it("detects an assembler that leaves a key undefined (mutant check)", () => {
    expect(runCheck("mutant undefinedKey", undefinedKey).failed).toBe(true);
  }, 120_000);

  it("detects a measured filterResponse built from another snapshot (mutant check)", () => {
    expect(runCheck("mutant wrongSnapshot", wrongSnapshotResponse).failed).toBe(true);
  }, 120_000);
});
