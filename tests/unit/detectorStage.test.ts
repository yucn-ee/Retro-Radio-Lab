/**
 * Task 13.4: `detectorMode = "rc"` in the render pipeline (Req 10.3-10.6, 10.8, 10.12, 10.13, 10.16, 6.9).
 * Node tests use the analytic harness (`helpers/detectorHarness.ts`): the RF part is analytic, everything
 * after the bpf tap is the shipped code. The Broadcast_Check_Clip is a synthetic stand-in, test only.
 */
import { describe, expect, it } from "vitest";
import { normalizeDetectorOutput } from "../../src/audio/receiver";
import { StageError } from "../../src/audio/offline";
import { FS } from "../../src/config/frequencyPlan";
import {
  BROADCAST_UNAVAILABLE_REASON,
  RC_TAU_MAX_US,
  SERVICE_DIAL_KHZ,
  assembleRenderResult,
  completeRenderChain,
  createReceiverState,
  planRender,
  serviceRfAnalytic,
  type RenderChainParts,
} from "../../src/receiver";
import { analyticParts, serviceRender, standInClip } from "./helpers/detectorHarness";
import {
  describeDetectorMetrics,
  seriesRange,
  sliderFromTau,
  tauFromSlider,
  timeSeriesToPoints,
} from "../../src/ui/receiverCorePanelFormat";

const clip = standInClip(2);
const fakeAudio = { length: 48000 } as unknown as AudioBuffer;
const rcPatch = (tau: number) => ({ detectorMode: "rc" as const, detectorTauUs: tau, rfBandwidthSetting: "medium" as const });

describe("planRender: detector and Service_Mode", () => {
  it("defaults to the ideal detector with no tau", () => {
    const p = planRender(createReceiverState({ power: true, tuningKhz: 1080 }).get());
    expect(p).toMatchObject({ kind: "stations", detectorModeApplied: "ideal", detectorTauUs: null });
  });

  it("carries the tau in rc mode for stations, noise and the service signal", () => {
    for (const patch of [{ tuningKhz: 1080 }, { tuningKhz: 820 }, { serviceMode: true }]) {
      const p = planRender(createReceiverState({ power: true, detectorMode: "rc", detectorTauUs: 250, ...patch }).get());
      expect(p).toMatchObject({ detectorModeApplied: "rc", detectorTauUs: 250 });
    }
  });

  it("Service_Mode ignores the dial and places the filter at the Station A centre", () => {
    for (const khz of [820, 1085, 1090]) {
      const p = planRender(createReceiverState({ power: true, serviceMode: true, tuningKhz: khz, rfBandwidthSetting: "narrow" }).get());
      expect(p.kind).toBe("service");
      if (p.kind === "service") expect(p.receiverState).toMatchObject({ bpfCenterHz: 8000, bpfBandwidthHz: 3000 });
    }
    expect(SERVICE_DIAL_KHZ).toBe(1080);
    expect(planRender(createReceiverState({ serviceMode: true }).get())).toEqual({ kind: "silent" });
  });

  it("service plan carries no antenna gains and no noise (no antenna, no noise, no Station A/B)", () => {
    const p = planRender(createReceiverState({ power: true, serviceMode: true, antennaAngleDeg: 45 }).get());
    expect(p).not.toHaveProperty("antennaGains");
    expect(p).not.toHaveProperty("noise");
  });

  it("is invariant to volume in rc mode", () => {
    const lo = planRender(createReceiverState({ power: true, tuningKhz: 1080, detectorMode: "rc", volume: 0 }).get());
    const hi = planRender(createReceiverState({ power: true, tuningKhz: 1080, detectorMode: "rc", volume: 1 }).get());
    expect(lo).toEqual(hi);
  });
});

describe("completeRenderChain", () => {
  it("rc mode: raw and judged traces, normalised output from the Detector_Chain, finite metrics", () => {
    const out = serviceRender(rcPatch(200), clip);
    expect(out.rc).toBeDefined();
    const rc = out.rc!;
    expect(rc.tauUs).toBe(200);
    expect(rc.raw.length).toBe(FS);
    expect(rc.post.length).toBe(FS);
    // Task 14.3: normalized is the audio after hiss injection, normalisation and the Audio_LPF (not the bare chain output).
    expect(Array.from(out.normalized)).toEqual(Array.from(rc.audio.post));
    expect(rc.audio.hissInjected).toBe(true);
    expect(rc.metrics).not.toBeNull();
    expect(rc.metrics!.broadcastIncludesAudioLpf).toBe(false);
    for (const v of Object.values(rc.metrics!)) if (typeof v === "number") expect(Number.isFinite(v)).toBe(true);
    expect(rc.unavailableReason).toBeUndefined();
  });

  it("service tone: tau 200 us passes, 100 us is weak, 400 us is clipped (Technical_Review §9)", () => {
    const m200 = serviceRender(rcPatch(200), clip).rc!.metrics!;
    expect(m200.trackingErrorPost).toBeLessThanOrEqual(0.08);
    expect(m200.efficiency).toBeGreaterThanOrEqual(0.708);
    expect(m200.broadcastEfficiency).toBeGreaterThanOrEqual(0.708);
    const m100 = serviceRender(rcPatch(100), clip).rc!.metrics!;
    expect(m100.efficiency).toBeLessThan(0.708);
    expect(m100.trackingErrorPost).toBeLessThanOrEqual(0.08);
    const m400 = serviceRender(rcPatch(400), clip).rc!.metrics!;
    expect(m400.trackingErrorPost).toBeGreaterThan(0.08);
    expect(m400.efficiency).toBeGreaterThanOrEqual(0.708);
    // The raw trace is display only: its ripple is large exactly where the judged error is small.
    expect(m200.rippleRaw).toBeGreaterThan(0.5);
  });

  it("changing tau changes the rc output and leaves the ideal output unchanged", () => {
    const a = serviceRender(rcPatch(200), clip);
    const b = serviceRender(rcPatch(900), clip);
    expect(Array.from(a.normalized.slice(10000, 10200))).not.toEqual(Array.from(b.normalized.slice(10000, 10200)));
    const i1 = serviceRender({ detectorMode: "ideal", detectorTauUs: 200 }, clip);
    const i2 = serviceRender({ detectorMode: "ideal", detectorTauUs: 900 }, clip);
    expect(i1.rc).toBeUndefined();
    expect(Array.from(i1.normalized)).toEqual(Array.from(i2.normalized));
  });

  it("ideal mode is the unchanged Milestone 1 normalisation of taps.hpf", () => {
    const state = createReceiverState({ power: true, serviceMode: true, rfBandwidthSetting: "medium" }).get();
    const plan = planRender(state);
    if (plan.kind !== "service") throw new Error("expected service plan");
    const parts: RenderChainParts = analyticParts(plan, serviceRfAnalytic(plan.lengthSamples));
    const out = completeRenderChain(parts, null);
    expect(out.rc).toBeUndefined();
    expect(Array.from(out.normalized)).toEqual(Array.from(normalizeDetectorOutput(parts.taps.hpf, FS)));
  });

  it("a missing Broadcast_Check_Clip gives no metrics and the taskD.broadcastUnavailable reason, audio still renders", () => {
    const out = serviceRender(rcPatch(200), null);
    expect(out.rc!.metrics).toBeNull();
    expect(out.rc!.unavailableReason).toBe(BROADCAST_UNAVAILABLE_REASON);
    expect(out.normalized.length).toBe(FS);
  });

  it("rejects a tau outside [20, 2000] us", () => {
    expect(() => serviceRender(rcPatch(200), clip)).not.toThrow();
    const plan = planRender({ power: true, tuningKhz: 1080, rfBandwidthSetting: "medium", serviceMode: true, detectorMode: "rc", detectorTauUs: RC_TAU_MAX_US + 1 });
    if (plan.kind !== "service") throw new Error("expected service plan");
    expect(() => completeRenderChain(analyticParts(plan, serviceRfAnalytic(FS)), clip)).toThrow(RangeError);
  });
});

describe("assembleRenderResult in rc mode", () => {
  const assemble = (patch: Record<string, unknown>, c: typeof clip | null = clip) => {
    const state = createReceiverState({ power: true, ...patch } as never).get();
    const out = serviceRender({ ...(patch as object), serviceMode: true } as never, c);
    return assembleRenderResult(state, 1, out, fakeAudio);
  };

  it("publishes raw, judged, reference and measured detector metrics in Service_Mode", () => {
    const r = assemble(rcPatch(200));
    expect(r.detectorMetrics).not.toBeNull();
    expect(r.detectorMetrics!.tag).toBe("measured");
    expect(r.detectorMetrics!.axis).toBeNull();
    expect(r.detectorOutput.tag).toBe("measured");
    expect(r.postChainOutput.tag).toBe("measured");
    expect(r.referenceEnvelope.tag).toBe("illustrative");
    // Service_Mode: no signal strength, no SNR, no reception metrics, filter at the Station A centre.
    expect(r.signalStrengthDb).toBeNull();
    expect(r.snrDb).toBeNull();
    // Task 14.3: only the Task E members (hiss reduction, voice loss) are measured; every other member is null.
    const taskE = ["hissReductionDb", "voiceLossDb1000", "voiceLossDb1700"];
    for (const [k, v] of Object.entries(r.receptionMetrics.data)) {
      if (taskE.includes(k)) expect(Number.isFinite(v)).toBe(true);
      else expect(v).toBeNull();
    }
    expect(Math.abs(r.tuningOffsetHz.data)).toBeLessThan(5);
    // raw and judged traces differ: the raw trace carries carrier ripple, the judged one does not.
    expect(Array.from(r.detectorOutput.data.slice(0, 50))).not.toEqual(Array.from(r.postChainOutput.data.slice(0, 50)));
    // reference envelope is the service tone envelope A_c(1 + m sin).
    expect(r.referenceEnvelope.data[0]).toBeCloseTo(0.25 * (1 + 0.6 * Math.sin((2 * Math.PI * 1200 * 4800) / FS)), 6);
  });

  it("keeps detectorMetrics null in ideal mode and when the clip is unavailable", () => {
    expect(assemble({ detectorMode: "ideal" }).detectorMetrics).toBeNull();
    expect(assemble(rcPatch(200), null).detectorMetrics).toBeNull();
  });

  it("the judged trace is not the raw trace in rc mode and equals the M1 hpf tap in ideal mode", () => {
    const ideal = assemble({ detectorMode: "ideal" });
    const out = serviceRender({ detectorMode: "ideal" }, clip);
    expect(Array.from(ideal.postChainOutput.data.slice(100, 120))).toEqual(Array.from(out.taps.hpf.slice(4800 + 100, 4800 + 120)));
    expect(Array.from(ideal.detectorOutput.data.slice(100, 120))).toEqual(Array.from(out.taps.rectifier.slice(4800 + 100, 4800 + 120)));
  });

  it("throws StageError naming the stage for a non-finite RC trace", () => {
    const state = createReceiverState({ power: true, serviceMode: true, ...rcPatch(200) }).get();
    const out = serviceRender(rcPatch(200), clip);
    out.rc!.raw[4800 + 10] = Infinity;
    expect(() => assembleRenderResult(state, 1, out, fakeAudio)).toThrowError(StageError);
  });
});

describe("test page helpers", () => {
  it("tau slider is a log scale over 20..2000 us and round-trips", () => {
    expect(tauFromSlider(0)).toBe(20);
    expect(tauFromSlider(1000)).toBe(2000);
    expect(tauFromSlider(500)).toBeCloseTo(200, 0);
    for (const t of [20, 158, 335, 1000, 2000]) expect(Math.abs(tauFromSlider(sliderFromTau(t)) - t) / t).toBeLessThan(0.01);
  });

  it("describeDetectorMetrics keeps raw and judged apart and says n/a without metrics", () => {
    const r = assembleRenderResult(
      createReceiverState({ power: true, serviceMode: true, ...rcPatch(200) }).get(),
      1,
      serviceRender(rcPatch(200), clip),
      fakeAudio,
    );
    const d = describeDetectorMetrics(r.detectorMetrics, "rc");
    expect(d.raw).toContain("display only");
    expect(d.raw).toContain("[measured]");
    expect(d.judged).toContain("after audio filter");
    expect(d.broadcast).toContain("Detector_Chain only");
    expect(describeDetectorMetrics(null, "ideal").raw).toContain("n/a");
  });

  it("time-series helpers map into the plot and survive a flat trace", () => {
    const flat = seriesRange(new Float32Array(10).fill(0.3));
    expect(flat.max).toBeGreaterThan(flat.min);
    const pts = timeSeriesToPoints([0, 1, 0.5], { x: 10, y: 20, width: 100, height: 50 }, { min: 0, max: 1 });
    expect(pts[0]).toEqual([10, 70]);
    expect(pts[1]).toEqual([60, 20]);
    expect(pts[2]).toEqual([110, 45]);
  });
});
