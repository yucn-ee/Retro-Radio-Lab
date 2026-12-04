import { describe, expect, it } from "vitest";
import { bpfSosFor, DETECTOR_HPF_HZ, DETECTOR_HPF_ORDER, DETECTOR_LPF_HZ, DETECTOR_LPF_ORDER, type ReceiverTaps } from "../../src/audio/receiver";
import { defaultStations } from "../../src/audio/synthesis";
import { FS } from "../../src/config/frequencyPlan";
import { designButterworthHighpass, designButterworthLowpass } from "../../src/dsp/sos";
import {
  BEARING_INTERFERER_DEG,
  BEARING_TARGET_DEG,
  RENDER_LENGTH_SAMPLES,
  antennaGain,
  applySosFloat64,
  assembleRenderResult,
  assertRfPeakBelowLimit,
  createReceiverState,
  generateNoise,
  planRender,
  type RenderChainOutput,
  type RenderResult,
  type RfBandwidthSetting,
} from "../../src/receiver";

// Task 12.3 acceptance in Node. The RF composite, the band-pass, the rectifier and the Milestone 1
// detector chain are evaluated analytically (float64 SOS, same coefficients as the Web Audio render);
// the real OfflineAudioContext path is browser acceptance. Numbers printed here are the ones recorded
// in the Technical_Review section 8.

const N = RENDER_LENGTH_SAMPLES;
const LPF = designButterworthLowpass(FS, DETECTOR_LPF_HZ, DETECTOR_LPF_ORDER);
const HPF = designButterworthHighpass(FS, DETECTOR_HPF_HZ, DETECTOR_HPF_ORDER);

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

function render(patch: Record<string, unknown>): { result: RenderResult; rf: Float32Array } {
  const state = createReceiverState({ power: true, ...patch } as never).get();
  const plan = planRender(state);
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
  return { result: assembleRenderResult(state, 1, out, { length: N } as unknown as AudioBuffer), rf };
}

const SETTINGS: RfBandwidthSetting[] = ["wide", "medium", "narrow"];
const BEST = BEARING_TARGET_DEG; // gain 1 on Station A
const WORST = BEARING_TARGET_DEG + 90; // null of Station A, gain floor

describe("planRender antenna gains (task 12.3)", () => {
  it("scales each station by its own bearing and defaults to angle 0", () => {
    for (const angle of [0, 30, 70, 120]) {
      const p = planRender(createReceiverState({ power: true, tuningKhz: 1080, antennaAngleDeg: angle } as never).get());
      if (p.kind !== "stations") throw new Error("on-band expected");
      expect(p.antennaGains.A).toBe(antennaGain(angle, BEARING_TARGET_DEG));
      expect(p.antennaGains.B).toBe(antennaGain(angle, BEARING_INTERFERER_DEG));
      expect(p.noise.sigma).toBe(0.022);
    }
    const bare = planRender({ power: true, tuningKhz: 1080, rfBandwidthSetting: "medium" });
    if (bare.kind !== "stations") throw new Error("on-band expected");
    expect(bare.antennaGains.A).toBe(antennaGain(0, BEARING_TARGET_DEG));
  });

  it("the composite RF peak stays below the rectifier clamp at every angle (Req 9.7)", () => {
    const noise = generateNoise(N);
    let worst = 0;
    for (let angle = 0; angle < 180; angle += 2) {
      const gains = { A: antennaGain(angle, BEARING_TARGET_DEG), B: antennaGain(angle, BEARING_INTERFERER_DEG) };
      const rf = stations(gains, ["A", "B"]);
      for (let i = 0; i < N; i++) rf[i] += noise[i];
      worst = Math.max(worst, assertRfPeakBelowLimit(rf));
    }
    expect(worst).toBeLessThan(1);
  });
});

describe("SNR at the best and worst antenna angle with correct tuning (Req 9.6, provisional 25 / 10 dB)", () => {
  const rows: string[] = [];
  const snr = (setting: RfBandwidthSetting, angle: number): number => {
    const { result } = render({ tuningKhz: 1080, rfBandwidthSetting: setting, antennaAngleDeg: angle });
    return result.snrDb!.data;
  };

  it("MED and NARROW reach at least 25 dB at the best angle; every setting is at most 10 dB at the worst", () => {
    for (const s of SETTINGS) {
      const best = snr(s, BEST);
      const worst = snr(s, WORST);
      const { result } = render({ tuningKhz: 1080, rfBandwidthSetting: s, antennaAngleDeg: BEST });
      rows.push(
        `${s}: best(${BEST} deg) SNR ${best.toFixed(2)} dB, worst(${WORST} deg) SNR ${worst.toFixed(2)} dB, ` +
          `DIR@best ${result.receptionMetrics.data.dirDb!.toFixed(1)} dB, strength@best ${result.signalStrengthDb!.data.toFixed(2)} dB`,
      );
      expect(worst).toBeLessThanOrEqual(10);
      expect(best - worst).toBeGreaterThanOrEqual(10); // Req 8.5
      if (s !== "wide") expect(best).toBeGreaterThanOrEqual(25);
      else expect(best).toBeGreaterThanOrEqual(20); // WIDE passes more noise: recorded in the Technical_Review
    }
    // eslint-disable-next-line no-console
    console.log(`[task 12.3 SNR] ${rows.join(" | ")}`);
  });

  it("the SNR difference between two angles equals the antenna gain ratio (noise is angle independent)", () => {
    for (const s of SETTINGS) {
      const d = snr(s, BEST) - snr(s, 60);
      expect(Math.abs(d - 20 * Math.log10(antennaGain(BEST, 30) / antennaGain(60, 30)))).toBeLessThan(0.05);
    }
  });

  it("the SNR is measured: it differs from the gain formula and tracks the RF_Filter bandwidth", () => {
    const wide = snr("wide", BEST);
    const narrow = snr("narrow", BEST);
    expect(narrow).toBeGreaterThan(wide + 3);
  });

  it("tuned to B the SNR and signal strength refer to Station B", () => {
    const { result } = render({ tuningKhz: 1090, rfBandwidthSetting: "medium", antennaAngleDeg: BEARING_INTERFERER_DEG });
    expect(Math.abs(result.signalStrengthDb!.data)).toBeLessThan(0.5);
    expect(result.snrDb!.data).toBeGreaterThan(20);
    expect(result.receptionMetrics.data.whistleLevelDb!).toBeGreaterThan(0);
  });
});

describe("DIR, whistle level and quality (task 12.3)", () => {
  it("tuned to A, the whistle level is the negative of the DIR and quality is min(SNR, DIR)", () => {
    for (const s of SETTINGS) {
      const { result } = render({ tuningKhz: 1080, rfBandwidthSetting: s, antennaAngleDeg: 0 });
      const m = result.receptionMetrics.data;
      expect(m.whistleLevelDb).toBeCloseTo(-(m.dirDb as number), 9);
      expect(m.qualityDb).toBeCloseTo(Math.min(result.snrDb!.data, m.dirDb as number), 9);
      // Task 15.1: Task B/C metrics are measured; at perfect tuning the level loss and fidelity change are 0.
      expect(m.levelLossDb1000).toBeCloseTo(0, 9);
      expect(m.fidelityDeltaDb).toBeCloseTo(0, 9);
      expect(m.fidelity1700Db).not.toBeNull();
      expect(m.hissReductionDb).toBeNull();
    }
  });

  it("a narrower RF_Filter suppresses the adjacent whistle more (DIR grows WIDE < MEDIUM < NARROW)", () => {
    const dir = (s: RfBandwidthSetting): number =>
      render({ tuningKhz: 1080, rfBandwidthSetting: s, antennaAngleDeg: 0 }).result.receptionMetrics.data.dirDb!;
    const [w, m, n] = [dir("wide"), dir("medium"), dir("narrow")];
    // eslint-disable-next-line no-console
    console.log(`[task 12.3 DIR @ angle 0, dial 1080] wide ${w.toFixed(1)} dB, medium ${m.toFixed(1)} dB, narrow ${n.toFixed(1)} dB`);
    expect(w).toBeLessThan(m);
    expect(m).toBeLessThan(n);
  });
});

describe("snr input handling", () => {
  it("a result assembled without separated branches reports snrDb null, never a formula value", () => {
    const state = createReceiverState({ power: true, tuningKhz: 1080 }).get();
    const { result } = render({ tuningKhz: 1080 });
    expect(result.snrDb).not.toBeNull();
    const plan = planRender(state);
    if (plan.kind !== "stations") throw new Error("on-band expected");
    const rf = stations(plan.antennaGains, ["A", "B"]);
    const bpf = applySosFloat64(bpfSosFor(plan.receiverState), rf);
    const taps = { bpf, rectifier: bpf, lpf: bpf, hpf: bpf, sampleRate: 48000 } as unknown as ReceiverTaps;
    const r = assembleRenderResult(state, 1, { plan, rf, taps, normalized: bpf }, { length: N } as unknown as AudioBuffer);
    expect(r.snrDb).toBeNull();
  });
});
