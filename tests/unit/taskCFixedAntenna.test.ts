import { describe, expect, it } from "vitest";
import {
  DETECTOR_HPF_HZ,
  DETECTOR_HPF_ORDER,
  DETECTOR_LPF_HZ,
  DETECTOR_LPF_ORDER,
  bpfSosFor,
  type ReceiverTaps,
} from "../../src/audio/receiver";
import { defaultStations } from "../../src/audio/synthesis";
import { FS } from "../../src/config/frequencyPlan";
import { designButterworthHighpass, designButterworthLowpass } from "../../src/dsp/sos";
import {
  MVP_ANTENNA_POLICY,
  RENDER_LENGTH_SAMPLES,
  applySosFloat64,
  assembleRenderResult,
  computeSpeechFidelityMetrics,
  createReceiverState,
  evaluateTaskB,
  evaluateTaskC,
  evaluateMvpTask,
  generateNoise,
  mapDialToScaled,
  planRender,
  type RenderChainOutput,
  type RenderResult,
  type RfBandwidthSetting,
} from "../../src/receiver";

// Task 15.3 under the competition MVP fixed antenna (gains A = B = 1, antennaAngleDeg not read).
// Node analytic harness, same as antennaSnrWiring.test.ts: the composite RF (both stations plus the
// seeded Noise_Source), the RF_Filter and the Milestone 1 detector chain (ideal mode, the detector
// of the `storm` beat) are evaluated in float64 with the render's own coefficients; the assembly is
// the shipped `assembleRenderResult`. The real OfflineAudioContext path is browser acceptance.

const N = RENDER_LENGTH_SAMPLES;
const LPF = designButterworthLowpass(FS, DETECTOR_LPF_HZ, DETECTOR_LPF_ORDER);
const HPF = designButterworthHighpass(FS, DETECTOR_HPF_HZ, DETECTOR_HPF_ORDER);
const SETTINGS: RfBandwidthSetting[] = ["wide", "medium", "narrow"];

function stations(gains: { A: number; B: number }, ids: Array<"A" | "B">): Float32Array {
  const x = new Float32Array(N);
  for (const st of defaultStations()) {
    if (st.modulator.kind !== "tone" || !ids.includes(st.id)) continue;
    for (let n = 0; n < N; n++) {
      const t = n / FS;
      x[n] +=
        st.carrierAmplitude *
        gains[st.id] *
        (1 + st.modIndex * Math.sin(2 * Math.PI * st.modulator.hz * t)) *
        Math.sin(2 * Math.PI * st.carrierHz * t);
    }
  }
  return x;
}

/** Off-band render (Noise_Source only, no separated branches), assembled by the shipped code. */
function offBandResult(state: ReturnType<ReturnType<typeof createReceiverState>["get"]>): RenderResult {
  const plan = planRender(state, MVP_ANTENNA_POLICY);
  if (plan.kind !== "noise") throw new Error("off-band expected");
  const rf = generateNoise(N, plan.noise.seed, plan.noise.sigma);
  const bpf = applySosFloat64(bpfSosFor(plan.receiverState), rf);
  const rectifier = bpf.map(Math.abs);
  const hpf = applySosFloat64(HPF, applySosFloat64(LPF, rectifier));
  const taps = { bpf, rectifier, lpf: hpf, hpf, sampleRate: 48000 } as unknown as ReceiverTaps;
  return assembleRenderResult(state, 1, { plan, rf, taps, normalized: hpf }, { length: N } as unknown as AudioBuffer);
}

const cache = new Map<string, RenderResult>();

/** One story render (fixed antenna) of `patch`, assembled by the shipped code. */
function render(patch: Record<string, unknown>): RenderResult {
  const key = JSON.stringify(patch);
  const hit = cache.get(key);
  if (hit) return hit;
  const state = createReceiverState({ power: true, ...patch } as never).get();
  const plan = planRender(state, MVP_ANTENNA_POLICY);
  if (plan.kind !== "stations") throw new Error("on-band expected");
  const noise = generateNoise(N, plan.noise.seed, plan.noise.sigma);
  const rf = stations(plan.antennaGains, ["A", "B"]);
  for (let i = 0; i < N; i++) rf[i] += noise[i];
  const bpf = applySosFloat64(bpfSosFor(plan.receiverState), rf);
  const rectifier = bpf.map(Math.abs);
  const hpf = applySosFloat64(HPF, applySosFloat64(LPF, rectifier));
  const taps = { bpf, rectifier, lpf: hpf, hpf, sampleRate: 48000 } as unknown as ReceiverTaps;
  const out: RenderChainOutput = {
    plan,
    rf,
    rfTarget: stations(plan.antennaGains, [plan.stationId]),
    rfNoise: noise,
    taps,
    normalized: hpf,
  };
  const r = assembleRenderResult(state, 1, out, { length: N } as unknown as AudioBuffer);
  cache.set(key, r);
  return r;
}

describe("Task C storm scenario with the fixed MVP antenna (task 15.3, Req 21.3, 21.4)", () => {
  it("WIDE carried over fails on interference, MEDIUM passes, NARROW fails the Speech_Fidelity gate", () => {
    const rows: string[] = [];
    const results: Record<string, ReturnType<typeof evaluateTaskC>> = {};
    for (const s of SETTINGS) {
      const r = render({ tuningKhz: 1080, rfBandwidthSetting: s });
      const m = r.receptionMetrics.data;
      results[s] = evaluateTaskC(m.dirDb, m.fidelity1700Db);
      rows.push(
        `${s}: DIR ${m.dirDb!.toFixed(2)} dB, fidelity1700 ${m.fidelity1700Db!.toFixed(2)} dB, ` +
          `SNR ${r.snrDb!.data.toFixed(2)} dB, whistle ${m.whistleLevelDb!.toFixed(2)} dB -> ${results[s].status} ${results[s].reasonKey}`,
      );
    }
    // eslint-disable-next-line no-console
    console.log(`[task 15.3 storm, fixed antenna A=B=1, dial 1080] ${rows.join(" | ")}`);
    expect(results.wide).toMatchObject({ status: "NOT_YET", reasonKey: "taskC.interference" });
    expect(results.medium.status).toBe("PASS");
    expect(results.narrow).toMatchObject({ status: "NOT_YET", reasonKey: "taskC.fidelityLoss" });
  });

  it("DIR grows WIDE < MEDIUM < NARROW and MEDIUM keeps a margin above the 30 dB threshold", () => {
    const dir = (s: RfBandwidthSetting): number => render({ tuningKhz: 1080, rfBandwidthSetting: s }).receptionMetrics.data.dirDb!;
    const [w, m, n] = [dir("wide"), dir("medium"), dir("narrow")];
    expect(w).toBeLessThan(m);
    expect(m).toBeLessThan(n);
    expect(w).toBeLessThan(30);
    expect(m).toBeGreaterThanOrEqual(33); // at least 3 dB margin, so MEDIUM is not a borderline pass
  });

  it("the antenna angle has no effect under the fixed policy (no hidden Task A)", () => {
    for (const s of SETTINGS) {
      const a = render({ tuningKhz: 1080, rfBandwidthSetting: s, antennaAngleDeg: 0 }).receptionMetrics.data;
      const b = render({ tuningKhz: 1080, rfBandwidthSetting: s, antennaAngleDeg: 120 }).receptionMetrics.data;
      expect(b).toEqual(a);
    }
  });

  it("SNR with the fixed gain equals the task 12.3 best-angle values (gain 1 on Station A)", () => {
    const expected = { wide: 21.73, medium: 26.0, narrow: 28.1 };
    for (const s of SETTINGS) {
      const snr = render({ tuningKhz: 1080, rfBandwidthSetting: s }).snrDb!.data;
      expect(Math.abs(snr - expected[s])).toBeLessThan(0.1);
    }
  });
});

/**
 * Feasibility record T5 (`.tmp-logs/tuning-1khz.log`, `scripts/feasibility/tuning.mjs`), k = -5..+4,
 * printed to 2 decimals: `level` = demodulated 1000 Hz level re perfect tuning (dB), `ret` = demodulated
 * 1700 Hz re 1000 Hz at that tuning (dB). In shipped terms: levelLossDb1000 = max(0, -level),
 * fidelity1700Db = ret, fidelityDeltaDb = ret - ret(k = 0).
 */
const T5: Record<RfBandwidthSetting, { level: number[]; ret: number[] }> = {
  wide: {
    level: [-0.65, -1.11, -0.9, -0.45, -0.16, 0.0, -0.01, -0.21, -0.59, -1.2],
    ret: [-0.27, -0.17, -0.31, -0.25, -0.22, -0.19, -0.19, -0.19, -0.22, -0.26],
  },
  medium: {
    level: [-2.25, -2.52, -0.38, -0.58, 0.22, 0.0, 0.03, 0.08, -0.92, -1.79],
    ret: [-1.63, -1.8, -1.92, -1.44, -0.77, -0.49, -0.26, -2.34, -3.23, -2.66],
  },
  narrow: {
    level: [-6.12, -5.22, -3.32, -1.98, -1.07, 0.0, -0.39, -2.22, -3.9, -5.36],
    ret: [-0.44, -0.95, -1.6, -2.1, -3.09, -6.62, -4.61, -2.37, -1.39, -0.56],
  },
};
/** 2-decimal rounding of the record (0.005 dB per value, two values in a difference) plus float32 input. */
const T5_TOL_DB = 0.015;
const KS = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4];

const fidelityAt = (s: RfBandwidthSetting, k: number) =>
  computeSpeechFidelityMetrics(s, mapDialToScaled(1080 + k).centreHz, 8000);

describe("Task B pass region at Station A with the shipped evaluator (task 15.3, 3 dB rule, Technical_Review §6a/T5)", () => {
  it("point by point, the shipped metrics reproduce the T5 feasibility record", () => {
    const rows: string[] = [];
    for (const s of SETTINGS) {
      const fid0 = fidelityAt(s, 0).fidelity1700Db!;
      KS.forEach((k, i) => {
        const m = fidelityAt(s, k);
        const verdict = evaluateTaskB(m.levelLossDb1000, m.fidelityDeltaDb);
        rows.push(
          `${s} k=${k}: loss ${m.levelLossDb1000!.toFixed(3)} fid1700 ${m.fidelity1700Db!.toFixed(3)} ` +
            `delta ${m.fidelityDeltaDb!.toFixed(3)} -> ${verdict.status}${verdict.reasonKey ? ` ${verdict.reasonKey}` : ""}`,
        );
        expect(Math.abs(m.levelLossDb1000! - Math.max(0, -T5[s].level[i])), `${s} k=${k} loss`).toBeLessThan(T5_TOL_DB);
        expect(Math.abs(m.fidelity1700Db! - T5[s].ret[i]), `${s} k=${k} fid1700`).toBeLessThan(T5_TOL_DB);
        expect(Math.abs(m.fidelityDeltaDb! - (T5[s].ret[i] - T5[s].ret[5])), `${s} k=${k} delta`).toBeLessThan(T5_TOL_DB);
        expect(m.fidelityDeltaDb).toBeCloseTo(m.fidelity1700Db! - fid0, 9);
      });
    }
    // eslint-disable-next-line no-console
    console.log(`[task 15.3] Task B per point:\n${rows.join("\n")}`);
  });

  it("WIDE k = -5..+4, MEDIUM k = -5..+4, NARROW k = -2..+2", () => {
    const region: Record<string, number[]> = {};
    for (const s of SETTINGS) {
      region[s] = KS.filter((k) => {
        const m = fidelityAt(s, k);
        return evaluateTaskB(m.levelLossDb1000, m.fidelityDeltaDb).status === "PASS";
      });
    }
    // eslint-disable-next-line no-console
    console.log(`[task 15.3] measured Task B pass region k: ${JSON.stringify(region)}`);
    expect(region.wide).toEqual([-5, -4, -3, -2, -1, 0, 1, 2, 3, 4]);
    expect(region.medium).toEqual([-5, -4, -3, -2, -1, 0, 1, 2, 3, 4]);
    expect(region.narrow).toEqual([-2, -1, 0, 1, 2]);
  });

  it("real failing positions: NARROW k = -5, -4, -3, +3, +4 are NOT_YET on level loss", () => {
    for (const k of [-5, -4, -3, 3, 4]) {
      const m = fidelityAt("narrow", k);
      const r = evaluateTaskB(m.levelLossDb1000, m.fidelityDeltaDb);
      expect(r, `narrow k=${k}`).toMatchObject({ status: "NOT_YET", reasonKey: "taskB.levelLoss" });
      expect(r.metrics.shortfall).toBeGreaterThan(0);
    }
  });

  it("the published RenderResult carries the same Task B numbers (dial 1082, MEDIUM: k = +2, PASS)", () => {
    const r = render({ tuningKhz: 1082, rfBandwidthSetting: "medium" });
    const m = r.receptionMetrics.data;
    const ref = computeSpeechFidelityMetrics("medium", 8800, 8000);
    expect(m.levelLossDb1000).toBe(ref.levelLossDb1000);
    expect(m.fidelityDeltaDb).toBe(ref.fidelityDeltaDb);
    expect(evaluateTaskB(m.levelLossDb1000, m.fidelityDeltaDb).status).toBe("PASS");
  });

  it("the published RenderResult fails Task B at a real failing position (dial 1077, NARROW: k = -3)", () => {
    const m = render({ tuningKhz: 1077, rfBandwidthSetting: "narrow" }).receptionMetrics.data;
    expect(evaluateTaskB(m.levelLossDb1000, m.fidelityDeltaDb)).toMatchObject({ status: "NOT_YET", reasonKey: "taskB.levelLoss" });
  });

  it("off-band, the guard position and Station B never pass Task B", () => {
    for (const tuningKhz of [820, 1074, 1085, 1096]) {
      const state = createReceiverState({ power: true, tuningKhz, rfBandwidthSetting: "medium" }).get();
      const r = offBandResult(state);
      expect(r.receptionMetrics.data.levelLossDb1000).toBeNull();
      expect(evaluateMvpTask("B", r, { state, broadcastIncludesAudioLpf: false }).reasonKey).toBe("taskB.offStation");
      expect(evaluateTaskB(r.receptionMetrics.data.levelLossDb1000, r.receptionMetrics.data.fidelityDeltaDb).reasonKey).toBe(
        "taskB.unavailable",
      );
    }
    const stateB = createReceiverState({ power: true, tuningKhz: 1090, rfBandwidthSetting: "medium" }).get();
    const rB = render({ tuningKhz: 1090, rfBandwidthSetting: "medium" });
    expect(evaluateMvpTask("B", rB, { state: stateB, broadcastIncludesAudioLpf: false }).reasonKey).toBe("taskB.offStation");
  });
});

describe("Task B to Task C flow: no dead end (fixed antenna)", () => {
  it("after Task B with WIDE anywhere in the Station A window, switching to MEDIUM passes Task C without leaving the window", () => {
    const rows: string[] = [];
    const cPass: number[] = [];
    for (const k of KS) {
      const wide = render({ tuningKhz: 1080 + k, rfBandwidthSetting: "wide" }).receptionMetrics.data;
      expect(evaluateTaskB(wide.levelLossDb1000, wide.fidelityDeltaDb).status, `B wide k=${k}`).toBe("PASS");
      // Carried over unchanged into `storm`. At perfect tuning WIDE fails Task C on interference (asserted
      // in the storm test above); at the clamped window edge WIDE is narrower, so it is only recorded here.
      const cw = evaluateTaskC(wide.dirDb, wide.fidelity1700Db);
      const med = render({ tuningKhz: 1080 + k, rfBandwidthSetting: "medium" }).receptionMetrics.data;
      const c = evaluateTaskC(med.dirDb, med.fidelity1700Db);
      rows.push(
        `k=${k}: WIDE DIR ${wide.dirDb!.toFixed(1)} dB -> ${cw.status} ${cw.reasonKey} | ` +
          `MEDIUM DIR ${med.dirDb!.toFixed(1)} dB fid1700 ${med.fidelity1700Db!.toFixed(2)} dB -> ${c.status} ${c.reasonKey}`,
      );
      if (c.status === "PASS") cPass.push(k);
    }
    // eslint-disable-next-line no-console
    console.log(`[task 15.3 flow] Task C with MEDIUM across the Station A window:\n${rows.join("\n")}`);
    // MEDIUM passes Task C at perfect tuning and around it; at most a retune inside the window is needed,
    // which keeps Task B passing (MEDIUM passes Task B at every window position).
    expect(cPass).toEqual(expect.arrayContaining([-2, -1, 0, 1, 2]));
  });
});
