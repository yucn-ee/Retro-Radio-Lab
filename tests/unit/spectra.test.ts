import { describe, expect, it } from "vitest";
import { StageError } from "../../src/audio/offline";
import { bpfSosFor, type ReceiverTaps } from "../../src/audio/receiver";
import { defaultStations } from "../../src/audio/synthesis";
import { FS } from "../../src/config/frequencyPlan";
import {
  DIAL_HZ_PER_KHZ,
  RENDER_LENGTH_SAMPLES,
  SIMULATED_RF_AXIS,
  SPECTRUM_FFT_SIZE,
  STATION_SEARCH_VIEW,
  assembleRenderResult,
  computeFilterResponse,
  createReceiverState,
  dialKhzToScaledHz,
  findSpectrumPeak,
  generateNoise,
  signalStrengthDb,
  BEARING_INTERFERER_DEG,
  BEARING_TARGET_DEG,
  onRenderError,
  onRenderResult,
  planRender,
  publishRenderResult,
  requestRender,
  scaledHzToDialKhz,
  disposeRenderScheduler,
  notifyPowerChanged,
  type RenderChainOutput,
  type RenderPlan,
  type RenderResult,
} from "../../src/receiver";
import { computeSpeechFidelityMetrics } from "../../src/receiver/taskEvaluators";

// Node tests of the pure assembly. The RF buffer and the receiver taps are synthesised analytically
// in TypeScript (the same A_c (1 + m x) sin(wc t) the Web Audio synthesis builds) and filtered with
// the same SOS the receiver uses. The real OfflineAudioContext path is browser acceptance (task 8.4).

const AC = 0.25;
const DB_AC = 20 * Math.log10(AC);
type StationsPlan = Extract<RenderPlan, { kind: "stations" }>;

/** Analytic antenna-scaled stations: `ids` selects which stations are summed (gain applied per station). */
function stationRf(plan?: StationsPlan, ids: Array<"A" | "B"> = ["A", "B"]): Float32Array {
  const x = new Float32Array(RENDER_LENGTH_SAMPLES);
  for (const st of defaultStations()) {
    if (st.modulator.kind !== "tone") throw new Error("tone expected");
    if (!ids.includes(st.id)) continue;
    const g = plan ? plan.antennaGains[st.id] : 1;
    for (let n = 0; n < x.length; n++) {
      const t = n / FS;
      x[n] +=
        st.carrierAmplitude *
        g *
        (1 + st.modIndex * Math.sin(2 * Math.PI * st.modulator.hz * t)) *
        Math.sin(2 * Math.PI * st.carrierHz * t);
    }
  }
  return x;
}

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

function makeOut(state: ReturnType<ReturnType<typeof createReceiverState>["get"]>, rf: Float32Array): RenderChainOutput {
  const plan = planRender(state);
  if (plan.kind === "silent") throw new Error("power on expected");
  const bpf = applySos(bpfSosFor(state), rf);
  const separated =
    plan.kind === "stations"
      ? {
          rfTarget: stationRf(plan, [plan.stationId]),
          rfNoise: generateNoise(RENDER_LENGTH_SAMPLES, plan.noise.seed, plan.noise.sigma),
        }
      : {};
  const rectifier = bpf.map(Math.abs);
  let mean = 0;
  for (const v of rectifier) mean += v;
  mean /= rectifier.length;
  const hpf = rectifier.map((v) => v - mean);
  const taps: ReceiverTaps = { bpf, rectifier, lpf: hpf, hpf, sampleRate: 48000 } as unknown as ReceiverTaps;
  return { plan, rf, ...separated, taps, normalized: hpf };
}

/** Composite RF the pipeline builds on-band: antenna-scaled stations plus the seeded Noise_Source. */
function compositeRf(state: ReturnType<ReturnType<typeof createReceiverState>["get"]>): Float32Array {
  const plan = planRender(state);
  if (plan.kind !== "stations") throw new Error("on-band expected");
  const rf = stationRf(plan);
  const noise = generateNoise(RENDER_LENGTH_SAMPLES, plan.noise.seed, plan.noise.sigma);
  for (let i = 0; i < rf.length; i++) rf[i] += noise[i];
  return rf;
}

const fakeAudio = { length: RENDER_LENGTH_SAMPLES } as unknown as AudioBuffer;

function result(patch: Record<string, unknown>, rf?: Float32Array): RenderResult {
  const s = createReceiverState({ power: true, ...patch } as never).get();
  const isOn = planRender(s).kind === "stations";
  return assembleRenderResult(s, 3, makeOut(s, rf ?? (isOn ? compositeRf(s) : generateNoise(RENDER_LENGTH_SAMPLES))), fakeAudio);
}

describe("rfInputSpectrum carrier peak", () => {
  it.each([
    [1080, 8000],
    [1090, 16000],
  ])("dial %i: carrier peak is 20*log10(A_c*gain) within 0.5 dB and within 1 Hz of %i Hz", (dial, carrier) => {
    for (const antennaAngleDeg of [0, 30, 70, 120]) {
      const patch = { tuningKhz: dial, rfBandwidthSetting: "medium", antennaAngleDeg };
      const plan = planRender(createReceiverState({ power: true, ...patch } as never).get());
      if (plan.kind !== "stations") throw new Error("on-band expected");
      const r = result(patch);
      // Both stations are in the composite: each carrier peak is 20*log10(A_c * its own gain).
      for (const [id, hz] of [["A", 8000], ["B", 16000]] as const) {
        const p = findSpectrumPeak(r.rfInputSpectrum.data, hz, 200);
        expect(p).not.toBeNull();
        expect(Math.abs(p!.dbfs - (DB_AC + 20 * Math.log10(plan.antennaGains[id])))).toBeLessThan(0.5);
        expect(Math.abs(p!.freqHz - hz)).toBeLessThan(1);
      }
      expect(Math.abs(findSpectrumPeak(r.rfInputSpectrum.data, carrier, 200)!.freqHz - carrier)).toBeLessThan(1);
    }
  });

  it("signalStrengthDb is the measured carrier strength of the tuned station (<= 0, tagged measured)", () => {
    for (const [dial, bearing] of [[1080, BEARING_TARGET_DEG], [1090, BEARING_INTERFERER_DEG]] as const) {
      for (const angle of [0, 30, 55, 90, 120, 150]) {
        const r = result({ tuningKhz: dial, antennaAngleDeg: angle });
        const s = r.signalStrengthDb;
        expect(s).not.toBeNull();
        expect(s!.tag).toBe("measured");
        expect(s!.unit).toBe("dB");
        expect(s!.axis).toBeNull();
        expect(s!.data).toBeLessThanOrEqual(0);
        expect(Math.abs(s!.data - signalStrengthDb(angle, bearing))).toBeLessThan(0.5);
      }
    }
  });

  it("measures the tuning offset as carrier peak minus bpfCenterHz (and in dial kHz)", () => {
    const r = result({ tuningKhz: 1082, rfBandwidthSetting: "medium" }); // centre 8800
    expect(r.tuningOffsetHz.tag).toBe("measured");
    expect(Math.abs(r.tuningOffsetHz.data - (8000 - 8800))).toBeLessThan(1);
    expect(Math.abs(r.tuningOffsetDialKhz.data - -2)).toBeLessThan(1 / DIAL_HZ_PER_KHZ);
    const exact = result({ tuningKhz: 1080, rfBandwidthSetting: "medium" });
    expect(Math.abs(exact.tuningOffsetHz.data)).toBeLessThan(1);
  });
});

describe("result shape", () => {
  const all = [
    "renderGeneration", "stale", "signalStrengthDb", "snrDb", "tuningOffsetHz", "tuningOffsetDialKhz",
    "rfInputSpectrum", "rfFilteredSpectrum", "filterResponse", "amWaveform", "referenceEnvelope",
    "detectorOutput", "postChainOutput", "detectorMetrics", "receptionMetrics", "audioFilter", "audioOutput",
  ];
  // Task 12.3: signalStrengthDb and snrDb are filled on-band and stay null off-band (no carrier, no target).
  // This harness supplies no rc-mode output (`out.rc` absent), so detectorMetrics and the Task 14.3
  // audioFilter view are null here; their rc-mode values are covered in detectorStage / audioStage tests.
  const nullOnBand = ["detectorMetrics", "audioFilter"];
  const nullOffBand = ["signalStrengthDb", "snrDb", "detectorMetrics", "audioFilter"];
  const onBandDials = [1080, 1090];

  it.each([1080, 1090, 820, 1085])("dial %i: every key present, only not-yet/off-band fields null, arrays finite", (dial) => {
    const r = result({ tuningKhz: dial }) as unknown as Record<string, unknown>;
    const nulls = onBandDials.includes(dial) ? nullOnBand : nullOffBand;
    for (const k of all) {
      expect(Object.prototype.hasOwnProperty.call(r, k)).toBe(true);
      expect(r[k]).not.toBeUndefined();
      if (nulls.includes(k)) expect(r[k]).toBeNull();
      else expect(r[k]).not.toBeNull();
    }
    const res = r as unknown as RenderResult;
    expect(res.renderGeneration).toBe(3);
    expect(res.stale).toBe(false);
    for (const s of [res.rfInputSpectrum, res.rfFilteredSpectrum]) {
      for (const a of [s.data.freqHz, s.data.dbfs]) for (const v of a) expect(Number.isFinite(v)).toBe(true);
      expect(s.data.freqHz[1]! - s.data.freqHz[0]!).toBeLessThanOrEqual(5.86);
      expect(Math.min(...s.data.dbfs)).toBeLessThanOrEqual(-100);
      expect(s.data.freqHz.length).toBe(SPECTRUM_FFT_SIZE / 2 + 1);
      expect(s.axis).toEqual(SIMULATED_RF_AXIS);
      expect(s.tag).toBe("measured");
    }
    for (const s of [res.referenceEnvelope, res.detectorOutput, res.postChainOutput]) {
      for (const v of s.data) expect(Number.isFinite(v)).toBe(true);
      expect(s.data.length).toBe(res.amWaveform.data.samples.length);
    }
    const rm = res.receptionMetrics.data;
    // On-band: Task 12.3 (DIR, quality, whistle) and Task 15.1 (Speech_Fidelity) members are numbers.
    // The Task 14.3 members (hiss reduction, voice loss) need an rc-mode render, absent here: null.
    // Off-band: every member is null.
    const onBandMetrics = [
      "dirDb", "qualityDb", "whistleLevelDb", "levelLossDb1000", "fidelity1700Db", "fidelityDeltaDb",
    ] as const;
    for (const [k, v] of Object.entries(rm)) {
      if (onBandDials.includes(dial) && (onBandMetrics as readonly string[]).includes(k)) {
        expect(typeof v, k).toBe("number");
        expect(Number.isFinite(v), k).toBe(true);
      } else {
        expect(v, k).toBeNull();
      }
    }
    if (onBandDials.includes(dial)) {
      // Task 15.1 values come from the snapshot's own setting, filter centre and tuned carrier.
      const s = createReceiverState({ power: true, tuningKhz: dial } as never).get();
      const fid = computeSpeechFidelityMetrics(s.rfBandwidthSetting, s.bpfCenterHz, dial === 1080 ? 8000 : 16000);
      expect(rm.levelLossDb1000).toBe(fid.levelLossDb1000);
      expect(rm.fidelity1700Db).toBe(fid.fidelity1700Db);
      expect(rm.fidelityDeltaDb).toBe(fid.fidelityDeltaDb);
      // Dial 1080 / 1090 are perfect tuning: no level loss and no fidelity change against the reference.
      expect(rm.levelLossDb1000 as number).toBeGreaterThanOrEqual(0);
      expect(rm.levelLossDb1000 as number).toBeLessThan(1e-9);
      expect(Math.abs(rm.fidelityDeltaDb as number)).toBeLessThan(1e-9);
      expect(res.snrDb!.tag).toBe("measured");
      expect(Number.isFinite(res.snrDb!.data)).toBe(true);
      expect(rm.qualityDb).toBeCloseTo(Math.min(res.snrDb!.data, rm.dirDb as number), 9);
      expect(rm.whistleLevelDb).toBeCloseTo(dial === 1080 ? -(rm.dirDb as number) : (rm.dirDb as number), 9);
    }
    expect(res.amWaveform.data.sampleRate).toBe(48000);
    expect(JSON.stringify(res.receptionMetrics)).not.toContain("undefined");
  });

  it("off-band: noise only, offset is plan-derived and tagged illustrative, reference envelope is 0", () => {
    const r = result({ tuningKhz: 700 }); // held centre 6000, nearest carrier 8000
    expect(r.tuningOffsetHz.tag).toBe("illustrative");
    expect(r.tuningOffsetHz.data).toBe(2000);
    expect(r.tuningOffsetDialKhz.data).toBe(5);
    expect(r.referenceEnvelope.tag).toBe("illustrative");
    expect(Math.max(...r.referenceEnvelope.data)).toBe(0);
    expect(r.rfInputSpectrum.tag).toBe("measured");
    expect(findSpectrumPeak(r.rfInputSpectrum.data, 8000, 200)!.dbfs).toBeLessThan(DB_AC - 30);
  });

  it("on-band reference envelope is A_c (1 + m x) and tagged illustrative", () => {
    const r = result({ tuningKhz: 1080, antennaAngleDeg: 30 }); // gain 1 at the target bearing
    const e = r.referenceEnvelope.data;
    expect(Math.max(...e)).toBeLessThanOrEqual(AC * 1.8 + 1e-6);
    expect(Math.min(...e)).toBeGreaterThanOrEqual(AC * 0.2 - 1e-6);
    // With a smaller antenna gain the reference envelope scales with it (A_c g (1 + m x)).
    const g = result({ tuningKhz: 1080, antennaAngleDeg: 90 }); // gain cos(60 deg) = 0.5
    expect(Math.max(...g.referenceEnvelope.data)).toBeLessThanOrEqual(AC * 0.5 * 1.8 + 1e-6);
    expect(Math.min(...g.referenceEnvelope.data)).toBeGreaterThanOrEqual(AC * 0.5 * 0.2 - 1e-6);
    expect(r.referenceEnvelope.tag).toBe("illustrative");
  });
});

describe("filterResponse", () => {
  it("is analytic on a 5 Hz grid and readable from the state alone", () => {
    const s = createReceiverState({ tuningKhz: 1080, rfBandwidthSetting: "medium" }).get();
    const f = computeFilterResponse(s);
    expect(f.data.freqHz.length).toBe(4801);
    expect(f.data.freqHz[4800]).toBe(24000);
    expect(f.axis).toEqual(SIMULATED_RF_AXIS);
    expect(f.unit).toBe("dB");
    expect(Math.abs(f.data.magDb[1600]!)).toBeLessThan(0.1); // 8000 Hz: unity at the centre
    expect(f.data.magDb[(8000 + 2500) / 5]!).toBeLessThan(-2.5);
    expect(f.data.magDb[(8000 + 2500) / 5]!).toBeGreaterThan(-3.5);
    for (const v of f.data.magDb) expect(Number.isFinite(v)).toBe(true);
  });
});

describe("failures", () => {
  it("NaN in the RF buffer throws StageError naming the stage", () => {
    const rf = stationRf();
    rf[6000] = Number.NaN;
    const s = createReceiverState({ power: true, tuningKhz: 1080 }).get();
    const out = makeOut(s, stationRf());
    expect(() => assembleRenderResult(s, 1, { ...out, rf }, fakeAudio)).toThrowError(StageError);
    try {
      assembleRenderResult(s, 1, { ...out, rf }, fakeAudio);
    } catch (e) {
      expect((e as StageError).stage).toBe("rfInputSpectrum");
    }
  });

  it("Infinity in a tap throws StageError naming that tap", () => {
    const s = createReceiverState({ power: true, tuningKhz: 1080 }).get();
    const out = makeOut(s, stationRf());
    const rectifier = out.taps.rectifier.slice();
    rectifier[WAVEFORM_PROBE] = Infinity;
    try {
      assembleRenderResult(s, 1, { ...out, taps: { ...out.taps, rectifier } }, fakeAudio);
      throw new Error("expected throw");
    } catch (e) {
      expect(e).toBeInstanceOf(StageError);
      expect((e as StageError).stage).toBe("detectorOutput");
    }
  });

  it("publishRenderResult rejects power off and an invalid generation", async () => {
    await expect(publishRenderResult(createReceiverState().get(), 1)).rejects.toThrow(RangeError);
    await expect(publishRenderResult(createReceiverState({ power: true }).get(), -1)).rejects.toThrow(RangeError);
  });
});
const WAVEFORM_PROBE = 5000;

describe("tags, mapping helpers and subscriptions", () => {
  it("STATION_SEARCH_VIEW stays illustrative with unit 'dial kHz' and no axis", () => {
    for (const e of STATION_SEARCH_VIEW) {
      expect(e.tag).toBe("illustrative");
      expect(e.unit).toBe("dial kHz");
      expect(e.axis).toBeNull();
    }
  });

  it("converts dial kHz and scaled Hz at 400 Hz per dial kHz", () => {
    expect(dialKhzToScaledHz(2)).toBe(800);
    expect(scaledHzToDialKhz(800)).toBe(2);
    expect(SIMULATED_RF_AXIS.label).toBe("Simulated RF (scaled Hz)");
  });

  it("requestRender schedules nothing while power is off; subscriptions return an unsubscribe", () => {
    disposeRenderScheduler();
    expect(requestRender(createReceiverState().get())).toBe(0);
    const offResult = onRenderResult(() => undefined);
    const offError = onRenderError(() => undefined);
    expect(typeof offResult).toBe("function");
    expect(typeof offError).toBe("function");
    offResult();
    offError();
    disposeRenderScheduler();
  });

  it("notifyPowerChanged(false) and requestRender with power off invalidate without throwing", () => {
    disposeRenderScheduler();
    notifyPowerChanged(false);
    notifyPowerChanged(true);
    expect(requestRender(createReceiverState().get())).toBe(0);
    disposeRenderScheduler();
  });
});
