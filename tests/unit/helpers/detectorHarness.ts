/**
 * Node harness for the rc-mode render (task 13.4). Not shipped.
 *
 * `OfflineAudioContext` does not exist in Node, so the RF part of the chain is replaced by its
 * analytic equivalent: the Service_Test_Signal written as a TypeScript loop (`serviceRfAnalytic`)
 * through the same Butterworth SOS the browser's `IIRFilterNode` chain implements (`bpfSosFor`,
 * double precision). Everything after the bpf tap is the shipped code (`completeRenderChain`).
 *
 * STAND-IN: `standInClip()` is a synthetic speech-like message (syllable-modulated tones, 150-1500 Hz),
 * NOT the Milestone 1 speech clip and NOT the Final_Broadcast. It exists only so that the unit tests
 * can run the Broadcast_Safety_Check in Node. Measurements against the real stand-in speech file are
 * made by `detectorPassRegion.measure.test.ts`.
 */
import { bpfSosFor, type ReceiverTaps } from "../../../src/audio/receiver";
import { FS } from "../../../src/config/frequencyPlan";
import {
  BROADCAST_CHECK_CARRIER_AMPLITUDE,
  BROADCAST_CHECK_CARRIER_HZ,
  BROADCAST_CHECK_MOD_INDEX,
  buildBroadcastCheckClipFromMessage,
  type BroadcastCheckClip,
} from "../../../src/receiver/serviceSignal";
import { detectorChain } from "../../../src/receiver/rcDetector";
import { serviceRfAnalytic } from "../../../src/receiver/detectorStage";
import {
  completeRenderChain,
  planRender,
  type CompleteRenderOptions,
  type RenderChainOutput,
  type RenderChainParts,
} from "../../../src/receiver/renderPipeline";
import { applySosFloat64 } from "../../../src/receiver/snr";
import type { ControlPatch } from "../../../src/receiver/state";
import { createReceiverState } from "../../../src/receiver/state";

const TWO_PI = 2 * Math.PI;

/** Synthetic speech-like message, |x| <= 1 (test stand-in only). */
export function standInMessage(seconds: number): Float32Array {
  const n = Math.round(seconds * FS);
  const x = new Float32Array(n);
  const partials: Array<[number, number, number]> = [
    [150, 0.5, 0],
    [310, 0.4, 1.1],
    [620, 0.35, 2.3],
    [1100, 0.25, 0.7],
    [1500, 0.18, 1.9],
  ];
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const t = i / FS;
    const syllable = 0.55 + 0.45 * Math.sin(TWO_PI * 4.3 * t);
    let v = 0;
    for (const [f, a, ph] of partials) v += a * Math.sin(TWO_PI * f * t + ph);
    x[i] = v * syllable;
    if (Math.abs(x[i]) > peak) peak = Math.abs(x[i]);
  }
  for (let i = 0; i < n; i++) x[i] /= peak;
  return x;
}

export function standInClip(seconds = 2): BroadcastCheckClip {
  return buildBroadcastCheckClipFromMessage(standInMessage(seconds));
}

/** Same clip with the carrier started at `phaseRad` (the shipped builder always uses phase 0). */
export function clipAtPhase(clip: BroadcastCheckClip, phaseRad: number): BroadcastCheckClip {
  const rf = new Float32Array(clip.message.length);
  const w = (TWO_PI * BROADCAST_CHECK_CARRIER_HZ) / FS;
  for (let i = 0; i < rf.length; i++) {
    rf[i] = BROADCAST_CHECK_CARRIER_AMPLITUDE * (1 + BROADCAST_CHECK_MOD_INDEX * clip.message[i]) * Math.sin(w * i + phaseRad);
  }
  return { ...clip, rf };
}

/** Analytic bpf tap plus the ideal-mode (Milestone 1 equivalent) taps, from a composite `rf`. */
export function analyticParts(plan: RenderChainParts["plan"], rf: Float32Array): RenderChainParts {
  const bpf = applySosFloat64(bpfSosFor(plan.receiverState), rf);
  const rectifier = Float32Array.from(bpf, Math.abs);
  const taps = { bpf, rectifier, lpf: rectifier, hpf: detectorChain(rectifier), sampleRate: FS } as ReceiverTaps;
  return { plan, rf, taps };
}

/** Full pure render of the Service_Test_Signal for a control patch (Service_Mode on, radio on). */
export function serviceRender(
  patch: ControlPatch,
  clip: BroadcastCheckClip | null,
  carrierPhaseRad = 0,
  options: CompleteRenderOptions = {},
): RenderChainOutput {
  const state = createReceiverState({ power: true, serviceMode: true, ...patch }).get();
  const plan = planRender(state);
  if (plan.kind !== "service") throw new Error("expected a service plan");
  return completeRenderChain(analyticParts(plan, serviceRfAnalytic(plan.lengthSamples, carrierPhaseRad)), clip, options);
}
