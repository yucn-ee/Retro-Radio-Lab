import { describe, expect, it } from "vitest";
import { FS } from "../../src/config/frequencyPlan";
import {
  FINAL_BROADCAST_LOW_NOISE_RECEPTION, NOISE_SIGMA, TASK_C, TASK_D, TASK_E,
  evaluateTaskC, evaluateTaskD, renderFinalBroadcast,
} from "../../src/receiver";
import { PROGRAM_PEAK_CEILING, PROGRAM_PLAYBACK_GAIN_DB, applyProgramGain } from "../../src/game-host/program-mix";
import { meterPosition, metersFor } from "../../src/service-bench/calibration-meters";
import { evaluateTaskE } from "../../src/receiver";
import { serviceRender, standInClip } from "./helpers/detectorHarness";
import {
  RC_TEACH_TAU_LIMIT_US, rcTeachingTrace, teachingFilteredSpectrum,
} from "../../src/service-bench/notebook-teaching-data";

const state = { power: true, tuningKhz: 1080, rfBandwidthSetting: "medium", detectorTauUs: 200, audioLpfCutoffHz: 2000 } as const;

/** 1.2 s message: 0.4 s of 300 Hz tone, then silence (where only noise and hiss remain). */
function message() {
  const n = Math.round(1.2 * FS);
  return Float32Array.from({ length: n }, (_, i) => (i < 0.4 * FS ? 0.9 * Math.sin((2 * Math.PI * 300 * i) / FS) : 0));
}
const rms = (x: Float32Array, a: number, b: number) => {
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / (b - a));
};

describe("final broadcast reception condition", () => {
  it("defaults to the engineering noise condition", async () => {
    const msg = message();
    const plain = await renderFinalBroadcast(state, msg);
    const explicit = await renderFinalBroadcast(state, msg, { reception: { noiseSigma: NOISE_SIGMA, hissScale: 1 } });
    expect(Array.from(explicit!.samples)).toEqual(Array.from(plain!.samples));
  });

  it("low-noise reception lowers the silent-gap floor and keeps the live calibration params", async () => {
    const msg = message();
    const plain = await renderFinalBroadcast(state, msg);
    const quiet = await renderFinalBroadcast(state, msg, { reception: FINAL_BROADCAST_LOW_NOISE_RECEPTION });
    const gap = [Math.round(0.6 * FS), Math.round(1.1 * FS)] as const;
    const ratioDb = 20 * Math.log10(rms(quiet!.samples, ...gap) / rms(plain!.samples, ...gap));
    expect(ratioDb).toBeLessThan(-6);
    expect(quiet!.params).toEqual(plain!.params);
    expect(quiet!.label).toBe("AM pipeline render");
  });

  it("is still the demodulated receiver output, not the message", async () => {
    const msg = message();
    const quiet = await renderFinalBroadcast(state, msg, { reception: FINAL_BROADCAST_LOW_NOISE_RECEPTION });
    let diff = 0;
    for (let i = 4800; i < msg.length; i++) diff = Math.max(diff, Math.abs(quiet!.samples[i] - msg[i]));
    expect(diff).toBeGreaterThan(0.05);
  });
});

describe("program playback gain", () => {
  it("applies the documented gain and never exceeds -1 dBFS", () => {
    const x = Float32Array.from([0.1, -0.2, 0.3]);
    const { samples, gainDb } = applyProgramGain(x, "nightly");
    expect(gainDb).toBeCloseTo(PROGRAM_PLAYBACK_GAIN_DB.nightly, 6);
    const loud = applyProgramGain(Float32Array.from([0.95, -0.5]), "stationId");
    expect(Math.max(...Array.from(loud.samples, Math.abs))).toBeLessThanOrEqual(PROGRAM_PEAK_CEILING + 1e-7);
    expect(samples[2]).toBeCloseTo(0.3 * 10 ** (PROGRAM_PLAYBACK_GAIN_DB.nightly / 20), 6);
  });
});

describe("calibration meters follow the evaluator", () => {
  it("uses the public thresholds and directions", () => {
    const c = metersFor("C", { dirDb: 49, fidelity1700Db: -0.5 });
    expect(c.map((m) => ("limit" in m ? [m.limit, m.better] : null))).toEqual([[TASK_C.dirMinDb, "higher"], [TASK_C.fidelity1700MinDb, "higher"]]);
    const d = metersFor("D", { trackingErrorPost: 0.02, efficiency: 0.78, broadcastTrackingErrorPost: 0.02, broadcastEfficiency: 0.74 });
    expect(d[0]).toMatchObject({ limit: TASK_D.serviceTeMax, better: "lower" });
    expect(d[1]).toMatchObject({ limit: TASK_D.etaMin, better: "higher" });
    expect(d[2]).toMatchObject({ label: "Broadcast Safety Check" });
    const e = metersFor("E", { hissReductionDb: 27, voiceLossDb1000: 0.1, voiceLossDb1700: 0.3, broadcastTrackingErrorPost: 0.02, broadcastEfficiency: 0.74 });
    expect(e[0]).toMatchObject({ limit: TASK_E.hissReductionMinDb, better: "higher" });
    expect(e[1]).toMatchObject({ value: 0.3, limit: TASK_E.voiceLossMaxDb, better: "lower" });
  });

  it("zone edges agree with evaluator verdicts at the boundary", () => {
    expect(evaluateTaskC(TASK_C.dirMinDb, TASK_C.fidelity1700MinDb).status).toBe("PASS");
    expect(evaluateTaskD({ trackingErrorPost: TASK_D.serviceTeMax, efficiency: TASK_D.etaMin, broadcastTrackingErrorPost: TASK_D.broadcastTeMax, broadcastEfficiency: TASK_D.etaMin } as never).status).toBe("PASS");
  });
});

describe("Task E meters follow each measured Audio LPF cutoff", () => {
  const clip = standInClip(2);
  const measure = (cutoff: number) => {
    const out = serviceRender({ detectorMode: "rc", detectorTauUs: 200, audioLpfCutoffHz: cutoff }, clip, 0, { broadcastIncludesAudioLpf: true });
    const a = out.rc!.audio, m = out.rc!.metrics!;
    const metrics = { hissReductionDb: a.hissReductionDb, voiceLossDb1000: a.voiceLossDb1000, voiceLossDb1700: a.voiceLossDb1700,
      broadcastTrackingErrorPost: m.broadcastTrackingErrorPost, broadcastEfficiency: m.broadcastEfficiency };
    const [hiss, voice] = metersFor("E", metrics) as { value: number; limit: number; range: [number, number]; scale?: "sqrt" }[];
    return { status: evaluateTaskE(a.hissReductionDb, a.voiceLossDb1000, a.voiceLossDb1700, m).status, hiss, voice };
  };

  it("every cutoff step moves both markers, and the zone verdict matches the evaluator", () => {
    const rows = [1800, 1900, 2000, 2200, 2400].map(measure);
    for (let i = 1; i < rows.length; i++) {
      // Higher cutoff: less hiss reduction, less voice loss. Each step is visible (> 1% of the bar).
      expect(meterPosition(rows[i - 1].hiss, rows[i - 1].hiss.value) - meterPosition(rows[i].hiss, rows[i].hiss.value)).toBeGreaterThan(1);
      expect(meterPosition(rows[i - 1].voice, rows[i - 1].voice.value) - meterPosition(rows[i].voice, rows[i].voice.value)).toBeGreaterThan(1);
    }
    for (const r of [...rows, measure(1500), measure(3000)]) {
      const inZone = r.hiss.value >= r.hiss.limit && r.voice.value <= r.voice.limit;
      expect(inZone).toBe(r.status === "PASS");
      // The zone edge is drawn on the same scale as the marker.
      expect(meterPosition(r.voice, r.voice.value) <= meterPosition(r.voice, r.voice.limit)).toBe(r.voice.value <= r.voice.limit);
    }
  });
});

describe("notebook teaching data (computed, not measured)", () => {
  it("RF bandwidth -3 dB windows narrow from WIDE to NARROW around 8 kHz", () => {
    const w = teachingFilteredSpectrum("wide").edgesHz;
    const m = teachingFilteredSpectrum("medium").edgesHz;
    const n = teachingFilteredSpectrum("narrow").edgesHz;
    expect(w[1] - w[0]).toBeGreaterThan(m[1] - m[0]);
    expect(m[1] - m[0]).toBeGreaterThan(n[1] - n[0]);
    for (const [lo, hi] of [w, m, n]) { expect(lo).toBeLessThan(8000); expect(hi).toBeGreaterThan(8000); }
  });

  it("RC examples show ripple when small and diagonal clipping when large", () => {
    const ripple = (tau: number) => {
      const { detector } = rcTeachingTrace(tau);
      let worst = 0;
      for (let i = 1; i < detector.length; i++) worst = Math.max(worst, detector[i - 1] - detector[i]);
      return worst;
    };
    const overshoot = (tau: number) => {
      const { detector, envelope } = rcTeachingTrace(tau);
      let worst = 0;
      for (let i = 0; i < detector.length; i++) worst = Math.max(worst, detector[i] - envelope[i]);
      return worst;
    };
    expect(ripple(20)).toBeGreaterThan(ripple(200));
    expect(200).toBeLessThan(RC_TEACH_TAU_LIMIT_US);
    expect(2000).toBeGreaterThan(RC_TEACH_TAU_LIMIT_US);
    expect(overshoot(2000)).toBeGreaterThan(0.3);
    expect(overshoot(200)).toBeLessThan(0.05);
  });
});
