/**
 * Task 13.3 (Req 13.9 to 13.12, 13.15): `detectorReference` is aligned and scaled exactly as `trackingErrorPost`,
 * every detector series carries an honest tag, the rectifier/RC labelling is explicit, and ripple never fails Task D.
 * Node tests use the analytic harness (`helpers/detectorHarness.ts`); the values are unmeasured until run.
 */
import { describe, expect, it } from "vitest";
import { bpfSosFor } from "../../src/audio/receiver";
import { FS } from "../../src/config/frequencyPlan";
import {
  SERVICE_INPUT_SPEC,
  alignedReferenceCurve,
  alignedTrackingError,
  assembleRenderResult,
  createReceiverState,
  rfFilteredToneEnvelope,
  type DetectorMetrics,
} from "../../src/receiver";
import { detectorChain } from "../../src/receiver/rcDetector";
import { evaluateTaskD } from "../../src/receiver/taskEvaluators";
import { serviceRender, standInClip } from "./helpers/detectorHarness";

const clip = standInClip(2);
const fakeAudio = { length: FS } as unknown as AudioBuffer;
const rc = (tau: number) => ({ detectorMode: "rc" as const, detectorTauUs: tau, rfBandwidthSetting: "medium" as const });
const S = 4800;
const T = 28800;

/** Frozen copy of the pre-13.3 alignment algorithm (test-only), to prove the refactor changed no number. */
function legacyFit(y: Float32Array, e: Float32Array, s: number, t: number, lag: number): { te: number; gain: number } {
  const k0 = Math.floor(lag);
  const fr = lag - k0;
  const n = t - s;
  const at = (i: number): number => (fr === 0 ? y[i + k0] : y[i + k0] * (1 - fr) + y[i + k0 + 1] * fr);
  let my = 0;
  let me = 0;
  for (let i = s; i < t; i++) {
    my += at(i);
    me += e[i];
  }
  my /= n;
  me /= n;
  let sye = 0;
  let see = 0;
  for (let i = s; i < t; i++) {
    sye += (at(i) - my) * (e[i] - me);
    see += (e[i] - me) ** 2;
  }
  const gain = sye / see;
  let num = 0;
  let den = 0;
  for (let i = s; i < t; i++) {
    const r = gain * (e[i] - me);
    num += (at(i) - my - r) ** 2;
    den += r * r;
  }
  return { te: Math.sqrt(num / den), gain };
}

function legacyAligned(y: Float32Array, e: Float32Array, start: number, end: number) {
  const s = start + 9;
  const t = end - 9;
  let best = { te: Infinity, gain: 0, lag: 0 };
  for (let lag = -8; lag <= 8; lag++) {
    const r = legacyFit(y, e, s, t, lag);
    if (r.te < best.te) best = { ...r, lag };
  }
  const intLag = best.lag;
  for (let k = -9; k <= 9; k++) {
    if (k === 0) continue;
    const lag = intLag + k * 0.1;
    const r = legacyFit(y, e, s, t, lag);
    if (r.te < best.te) best = { ...r, lag };
  }
  return best;
}

function referencePostOf(out: ReturnType<typeof serviceRender>): Float32Array {
  const env = rfFilteredToneEnvelope(out.rc!.post.length, SERVICE_INPUT_SPEC, bpfSosFor(out.plan.receiverState));
  return detectorChain(env);
}

describe("alignedTrackingError after the 13.3 refactor", () => {
  it("returns the same te, lag and gain as the frozen pre-refactor algorithm (within 1e-12)", () => {
    for (const tau of [100, 200, 400]) {
      const out = serviceRender(rc(tau), clip);
      const ref = referencePostOf(out);
      const now = alignedTrackingError(out.rc!.post, ref, S, T);
      const old = legacyAligned(out.rc!.post, ref, S, T);
      expect(Math.abs(now.te - old.te)).toBeLessThanOrEqual(1e-12);
      expect(Math.abs(now.gain - old.gain)).toBeLessThanOrEqual(1e-12);
      expect(now.lag).toBe(old.lag);
    }
  });
});

describe("detectorReference alignment and gain", () => {
  it("reproduces trackingErrorPost when compared with the post-chain output the way the evaluator does", () => {
    for (const tau of [100, 200, 400]) {
      const out = serviceRender(rc(tau), clip);
      const a = out.rc!.reference!;
      const ref = referencePostOf(out);
      const full = alignedReferenceCurve(ref, { gain: a.gain, meanY: a.meanPost, meanRef: a.meanReference }, S + 9, T - 9 - (S + 9));
      const post = out.rc!.post;
      const k0 = Math.floor(a.lagSamples);
      const fr = a.lagSamples - k0;
      let num = 0;
      let den = 0;
      for (let k = 0; k < full.length; k++) {
        const i = S + 9 + k;
        const v = fr === 0 ? post[i + k0] : post[i + k0] * (1 - fr) + post[i + k0 + 1] * fr;
        num += (v - full[k]) ** 2;
        den += (full[k] - a.meanPost) ** 2;
      }
      expect(Math.abs(Math.sqrt(num / den) - out.rc!.metrics!.trackingErrorPost)).toBeLessThanOrEqual(1e-9);
    }
  });

  it("publishes the 4800..9599 window of that same curve", () => {
    const out = serviceRender(rc(200), clip);
    const a = out.rc!.reference!;
    const expected = alignedReferenceCurve(referencePostOf(out), { gain: a.gain, meanY: a.meanPost, meanRef: a.meanReference }, S, 4800);
    expect(a.curve.length).toBe(4800);
    for (let k = 0; k < 4800; k++) expect(Math.abs(a.curve[k] - expected[k])).toBeLessThanOrEqual(1e-6);
  });
});

describe("detector series tags and labels in the RenderResult", () => {
  const assemble = (patch: Record<string, unknown>) => {
    const state = createReceiverState({ power: true, ...patch } as never).get();
    return assembleRenderResult(state, 1, serviceRender({ ...(patch as object), serviceMode: true } as never, clip), fakeAudio);
  };

  it("rc mode: measured raw/post/metrics/alignment, analytic reference, illustrative envelope, rc-raw label", () => {
    const r = assemble(rc(200));
    expect(r.detectorOutputSource).toBe("rc-raw");
    expect(r.detectorOutput.tag).toBe("measured");
    expect(r.postChainOutput.tag).toBe("measured");
    expect(r.detectorMetrics!.tag).toBe("measured");
    expect(Number.isFinite(r.detectorMetrics!.data.rippleRaw)).toBe(true);
    expect(r.referenceEnvelope.tag).toBe("illustrative");
    expect(r.detectorReference!.tag).toBe("analytic");
    expect(r.detectorReference!.unit).toBe("amplitude");
    expect(r.detectorReference!.axis!.unit).toBe("s");
    expect(r.detectorReference!.data.length).toBe(r.postChainOutput.data.length);
    expect(r.detectorAlignment!.tag).toBe("measured");
    expect(r.detectorAlignment!.axis).toBeNull();
    expect(Number.isFinite(r.detectorAlignment!.data.gain)).toBe(true);
  });

  it("ideal mode: the detector output is the rectifier, and there is no reference or alignment", () => {
    const r = assemble({ detectorMode: "ideal" });
    expect(r.detectorOutputSource).toBe("rectifier");
    expect(r.detectorReference).toBeNull();
    expect(r.detectorAlignment).toBeNull();
  });
});

describe("ripple is display only (Req 13.12, steering rule 9)", () => {
  const base: DetectorMetrics = {
    rippleRaw: 0.1,
    trackingErrorRaw: 0.5,
    efficiency: 0.8,
    trackingErrorPost: 0.05,
    broadcastTrackingErrorPost: 0.05,
    broadcastEfficiency: 0.8,
    broadcastIncludesAudioLpf: false,
  };

  it("does not change the Task D verdict however large rippleRaw or trackingErrorRaw is", () => {
    const calm = evaluateTaskD(base);
    const rippled = evaluateTaskD({ ...base, rippleRaw: 1e6, trackingErrorRaw: 1e6 });
    expect(calm.status).toBe("PASS");
    expect(rippled).toEqual(calm);
  });
});
