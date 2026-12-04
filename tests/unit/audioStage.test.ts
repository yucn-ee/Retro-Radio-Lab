/**
 * Task 14.3: hiss injection and Audio_LPF in the rc-mode render (Req 11.5-11.10, 11.13, 10.14).
 * Node: the RF part is analytic (`tests/unit/helpers/detectorHarness.ts`); everything after the bpf tap
 * is the shipped `completeRenderChain` / `assembleRenderResult`.
 */
import { describe, expect, it } from "vitest";
import { normalizeDetectorOutput } from "../../src/audio/receiver";
import { FS } from "../../src/config/frequencyPlan";
import { generateHissForReference } from "../../src/receiver/hissSource";
import { rfFilteredToneEnvelope, SERVICE_INPUT_SPEC } from "../../src/receiver/detectorStage";
import { bpfSosFor } from "../../src/audio/receiver";
import { assembleRenderResult } from "../../src/receiver/spectra";
import { hissReductionDbFor, voiceLossDb, runAudioStage } from "../../src/receiver/audioStage";
import { createReceiverState } from "../../src/receiver/state";
import { serviceRender, standInClip } from "./helpers/detectorHarness";

const clip = standInClip(2);
const rc = (tau: number, cutoff: number) => ({ detectorMode: "rc" as const, detectorTauUs: tau, audioLpfCutoffHz: cutoff });

describe("audio stage: hiss, normalisation, Audio_LPF", () => {
  it("adds the fixed-level hiss before the normalisation, then filters", () => {
    const out = serviceRender(rc(200, 2000), clip);
    const a = out.rc!.audio;
    const reference = rfFilteredToneEnvelope(FS, SERVICE_INPUT_SPEC, bpfSosFor(out.plan.receiverState));
    const hiss = generateHissForReference(reference, 777, 4800, 28800);
    const mixed = Float32Array.from(out.rc!.post, (v, i) => v + hiss[i]);
    expect(Array.from(a.pre.slice(9000, 9050))).toEqual(Array.from(normalizeDetectorOutput(mixed, FS).slice(9000, 9050)));
    expect(Array.from(out.normalized)).toEqual(Array.from(a.post));
    expect(a.cutoffHz).toBe(2000);
  });

  it("the cutoff changes the audio and the Task E numbers, not the detector trace", () => {
    const a = serviceRender(rc(200, 6000), clip);
    const b = serviceRender(rc(200, 2000), clip);
    expect(Array.from(a.rc!.post)).toEqual(Array.from(b.rc!.post));
    expect(Array.from(a.normalized.slice(10000, 10100))).not.toEqual(Array.from(b.normalized.slice(10000, 10100)));
    expect(b.rc!.audio.hissReductionDb).toBeGreaterThanOrEqual(20);
    expect(b.rc!.audio.voiceLossDb1000).toBeLessThanOrEqual(3);
    expect(b.rc!.audio.voiceLossDb1700).toBeLessThanOrEqual(3);
    expect(a.rc!.audio.hissReductionDb).toBeLessThan(20);
  });

  it("too dull: a 1500 Hz cutoff loses more than 3 dB at 1700 Hz", () => {
    expect(voiceLossDb(1500, 1700)).toBeGreaterThan(3);
  });

  it("Broadcast_Safety_Check includes the Audio_LPF only when asked (Task E)", () => {
    const d = serviceRender(rc(200, 2000), clip).rc!.metrics!;
    const e = serviceRender(rc(200, 2000), clip, 0, { broadcastIncludesAudioLpf: true }).rc!.metrics!;
    expect(d.broadcastIncludesAudioLpf).toBe(false);
    expect(e.broadcastIncludesAudioLpf).toBe(true);
    expect(e.broadcastTrackingErrorPost).toBeLessThanOrEqual(0.1);
    expect(e.broadcastEfficiency).toBeGreaterThanOrEqual(0.708);
    // The efficiency does not involve the Audio_LPF.
    expect(e.broadcastEfficiency).toBe(d.broadcastEfficiency);
  });

  it("ideal mode has no hiss and no Audio_LPF", () => {
    const out = serviceRender({ detectorMode: "ideal", audioLpfCutoffHz: 1200 }, clip);
    expect(out.rc).toBeUndefined();
  });

  it("publishes pre/post audio views and the Task E metrics in the RenderResult", () => {
    const state = createReceiverState({ power: true, serviceMode: true, ...rc(200, 2000) }).get();
    const out = serviceRender(rc(200, 2000), clip);
    const r = assembleRenderResult(state, 1, out, { length: FS } as unknown as AudioBuffer);
    expect(r.audioFilter).not.toBeNull();
    const f = r.audioFilter!;
    expect(f.cutoffHz).toBe(2000);
    expect(f.preSpectrum.tag).toBe("measured");
    expect(f.preSpectrum.axis?.unit).toBe("Hz");
    expect(f.preWaveform.data.length).toBe(4800);
    // Hiss lives above 3000 Hz: the post-filter spectrum is much lower there.
    const hf = (s: { freqHz: Float64Array; dbfs: Float64Array }): number => {
      let acc = 0;
      for (let i = 0; i < s.freqHz.length; i++) if (s.freqHz[i] >= 4000 && s.freqHz[i] <= 8000) acc += 10 ** (s.dbfs[i] / 10);
      return acc;
    };
    expect(hf(f.postSpectrum.data)).toBeLessThan(hf(f.preSpectrum.data) / 100);
    const m = r.receptionMetrics.data;
    expect(m.hissReductionDb).toBe(out.rc!.audio.hissReductionDb);
    expect(m.voiceLossDb1000).toBe(out.rc!.audio.voiceLossDb1000);
    expect(m.voiceLossDb1700).toBe(out.rc!.audio.voiceLossDb1700);
    const ideal = serviceRender({ detectorMode: "ideal" }, clip);
    const ri = assembleRenderResult(createReceiverState({ power: true, serviceMode: true }).get(), 1, ideal, { length: FS } as unknown as AudioBuffer);
    expect(ri.audioFilter).toBeNull();
    expect(ri.receptionMetrics.data.hissReductionDb).toBeNull();
  });

  it("audioFilter has the full TaggedSeries structure: every member measured, labelled and finite", () => {
    const state = createReceiverState({ power: true, serviceMode: true, ...rc(200, 2000) }).get();
    const out = serviceRender(rc(200, 2000), clip);
    const f = assembleRenderResult(state, 1, out, { length: FS } as unknown as AudioBuffer).audioFilter!;
    expect(Object.keys(f).sort()).toEqual(
      ["cutoffHz", "hissInjected", "postSpectrum", "postWaveform", "preSpectrum", "preWaveform", "response"].sort(),
    );
    expect(f.cutoffHz).toBe(2000);
    expect(typeof f.hissInjected).toBe("boolean");
    expect(f.hissInjected).toBe(out.rc!.audio.hissInjected);
    const audioAxis = { label: "Audio frequency (Hz)", unit: "Hz" };
    for (const w of [f.preWaveform, f.postWaveform]) {
      expect(w.tag).toBe("measured");
      expect(w.unit).toBe("amplitude");
      expect(w.axis).toEqual({ label: "Time", unit: "s" });
      expect(w.data.length).toBe(4800);
      for (const v of w.data) expect(Number.isFinite(v)).toBe(true);
    }
    // Windows trace to the render's own pre/post audio (samples 4800..9599).
    expect(Array.from(f.preWaveform.data)).toEqual(Array.from(out.rc!.audio.pre.slice(4800, 9600)));
    expect(Array.from(f.postWaveform.data)).toEqual(Array.from(out.rc!.audio.post.slice(4800, 9600)));
    for (const s of [f.preSpectrum, f.postSpectrum]) {
      expect(s.tag).toBe("measured");
      expect(s.unit).toBe("dBFS");
      expect(s.axis).toEqual(audioAxis);
      expect(s.data.freqHz.length).toBe(s.data.dbfs.length);
      for (const a of [s.data.freqHz, s.data.dbfs]) for (const v of a) expect(Number.isFinite(v)).toBe(true);
    }
    expect(f.response.tag).toBe("analytic");
    expect(f.response.unit).toBe("dB");
    expect(f.response.axis).toEqual(audioAxis);
    expect(f.response.data.freqHz.length).toBe(4801);
    expect(f.response.data.freqHz[4800]).toBe(24000);
    for (const v of f.response.data.magDb) expect(Number.isFinite(v)).toBe(true);
    // The response is the cutoff that ran: about -3 dB at 2000 Hz (index 400 on the 5 Hz grid).
    expect(f.response.data.magDb[400]!).toBeGreaterThan(-3.5);
    expect(f.response.data.magDb[400]!).toBeLessThan(-2.5);
  });

  it("Task 13.4: Codex's audio spectrum fields have the stated tags and units, and are finite", () => {
    const state = createReceiverState({ power: true, serviceMode: true, ...rc(200, 2000) }).get();
    const f = assembleRenderResult(state, 1, serviceRender(rc(200, 2000), clip), { length: FS } as unknown as AudioBuffer).audioFilter!;
    expect(f.cutoffHz).toBe(2000);
    expect([f.preSpectrum.tag, f.postSpectrum.tag, f.response.tag]).toEqual(["measured", "measured", "analytic"]);
    expect([f.preSpectrum.unit, f.postSpectrum.unit, f.response.unit]).toEqual(["dBFS", "dBFS", "dB"]);
    for (const a of [f.preSpectrum.data.dbfs, f.postSpectrum.data.dbfs, f.response.data.magDb]) {
      for (const v of a) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it("Task 13.4: the Service Mode filter centre equals the centre of the filter used, not the dial's", () => {
    const state = createReceiverState({ power: true, serviceMode: true, tuningKhz: 1090, ...rc(200, 2000) }).get();
    expect(state.bpfCenterHz).toBe(16000); // the live dial maps to Station B
    const out = serviceRender(rc(200, 2000), clip);
    const r = assembleRenderResult(state, 1, out, { length: FS } as unknown as AudioBuffer);
    expect(r.rfFilterCentreHz.data).toBe(out.plan.receiverState.bpfCenterHz);
    expect(r.rfFilterCentreHz.data).toBe(8000);
    expect(r.rfFilterCentreHz.unit).toBe("scaled Hz");
    expect(r.rfFilterCentreHz.tag).toBe("analytic");
    expect(r.rfFilterCentreHz.axis).toBeNull();
  });

  it("rejects a cutoff outside [1200, 6000] Hz", () => {
    const z = new Float32Array(FS).fill(0.1);
    expect(() => runAudioStage(z, null, 1000)).toThrow(RangeError);
    expect(() => runAudioStage(z, null, 6001)).toThrow(RangeError);
  });

  it("measures the Task E pass region (provisional [1725, 2425] Hz)", () => {
    const ok: number[] = [];
    for (let c = 1200; c <= 4000; c += 5) {
      const h = hissReductionDbFor(c);
      const l1 = voiceLossDb(c, 1000);
      const l2 = voiceLossDb(c, 1700);
      if (h >= 20 && l1 <= 3 && l2 <= 3) ok.push(c);
    }
    const passes = (c: number): boolean =>
      hissReductionDbFor(c) >= 20 && voiceLossDb(c, 1000) <= 3 && voiceLossDb(c, 1700) <= 3;
    // Refine both edges to 1 Hz.
    let lo = ok[0];
    while (passes(lo - 1)) lo -= 1;
    let hi = ok[ok.length - 1];
    while (passes(hi + 1)) hi += 1;
    console.log(`[task14.3] measured Task E pass region: [${lo}, ${hi}] Hz; coarse points=${ok.length}`);
    console.log(
      `[task14.3] at 1725/2000/2425 Hz: hiss reduction ${[1725, 2000, 2425].map((c) => hissReductionDbFor(c).toFixed(2)).join("/")} dB, ` +
        `loss1700 ${[1725, 2000, 2425].map((c) => voiceLossDb(c, 1700).toFixed(2)).join("/")} dB, loss1000 ${[1725, 2000, 2425].map((c) => voiceLossDb(c, 1000).toFixed(3)).join("/")} dB`,
    );
    // Measured with the shipped hiss shape; close to, not equal to, the provisional [1725, 2425] Hz.
    expect(lo).toBeGreaterThanOrEqual(1690);
    expect(lo).toBeLessThanOrEqual(1730);
    expect(hi).toBeGreaterThanOrEqual(2400);
    expect(hi).toBeLessThanOrEqual(2475);
  }, 60000);
});
