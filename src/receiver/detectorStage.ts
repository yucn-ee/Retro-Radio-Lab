/**
 * RC detector stage of the receive chain (task 13.4; Req 10.3, 10.5, 10.6, 10.8, 10.12, 10.14, 10.16).
 * Pure TypeScript, no DOM, no Web Audio: Node-testable.
 *
 * In `detectorMode = "rc"` the render uses the RF_Filter tap (`taps.bpf`) and runs, in TypeScript:
 *
 *   rcDetect (at detectorTauUs) -> detectorChain (2500 Hz LPF 4th, 20 Hz HPF 2nd)
 *     -> [hiss, task 14.3] -> normalizeDetectorOutput -> [Audio_LPF, task 14.3]
 *
 * This module owns the first two stages and the Task D metrics. The same stage serves Station A/B,
 * Service_Mode and (task 16.1) the Final_Broadcast.
 *
 * Metrics (Technical_Review §9.2):
 *   - raw (display only): `rippleRaw`, `trackingErrorRaw` on the RC output;
 *   - judged: `efficiency` (mean of the RC output / A_c) and `trackingErrorPost` (RC output after the
 *     Detector_Chain against the Reference_Envelope after the same chain, delay-aligned);
 *   - Broadcast_Safety_Check: the two judged metrics on the Broadcast_Check_Clip at the same tau, with
 *     the Detector_Chain only (no Audio_LPF during Task D, `broadcastIncludesAudioLpf = false`).
 */
import { ANALYSIS_WINDOW_END, ANALYSIS_WINDOW_START, FS } from "../config/frequencyPlan";
import { sosResponse, type Sos } from "../dsp/sos";
import type { DetectorMetrics } from "./dataInterface";
import { audioLpfSos } from "./audioLpf";
import {
  alignedReferenceCurve,
  alignedTrackingError,
  detectorEfficiency,
  rawRippleRatio,
  type AlignedTrackingResult,
} from "./detectorMetrics";
import { applySosFloat64 } from "./snr";
import { detectorChain, rcDetect } from "./rcDetector";
import { SERVICE_SIGNAL, type BroadcastCheckClip } from "./serviceSignal";

/** Judged window of the service tone and of a station render: 100 ms to 600 ms (4800..28799). */
export const DETECTOR_WINDOW_START = ANALYSIS_WINDOW_START;
export const DETECTOR_WINDOW_END = ANALYSIS_WINDOW_END + 1;
/** Broadcast_Check_Clip window: skip the first 200 ms and the last 100 ms (Technical_Review §9.2). */
export const BROADCAST_WINDOW_START = 9600;
export const BROADCAST_WINDOW_TAIL = 4800;

export interface RcStageResult {
  /** `rcDetect` output: RAW, shown only. */
  raw: Float32Array;
  /** After the Detector_Chain: the JUDGED trace. */
  post: Float32Array;
}

/**
 * `rcDetect` then `detectorChain` on an RF_Filter tap. Throws StageError("detector") on a non-finite
 * sample and RangeError for tau outside [20, 2000] us (from `rcDetect`).
 */
export function runRcStage(bpfTap: Float32Array, tauUs: number): RcStageResult {
  const raw = rcDetect(bpfTap, tauUs);
  const post = detectorChain(raw);
  return { raw, post };
}

/** Tone-modulated carrier description: the Reference_Envelope is `A_c (1 + m sin(2 pi fm t))`. */
export interface ToneInputSpec {
  carrierHz: number;
  /** Carrier amplitude of the signal at the detector input (A_c times the antenna gain for stations). */
  carrierAmplitude: number;
  modIndex: number;
  toneHz: number;
}

/** The Service_Test_Signal as a `ToneInputSpec`. */
export const SERVICE_INPUT_SPEC: Readonly<ToneInputSpec> = Object.freeze({
  carrierHz: SERVICE_SIGNAL.carrierHz,
  carrierAmplitude: SERVICE_SIGNAL.carrierAmplitude,
  modIndex: SERVICE_SIGNAL.modIndex,
  toneHz: SERVICE_SIGNAL.toneHz,
});

/**
 * Reference_Envelope passed through the RF_Filter (task 13.4 finding, Technical_Review §9.9): the exact
 * steady-state envelope of the tone-modulated carrier after the band-pass `rfSos`.
 *
 * The tone AM signal `A_c (1 + m sin(wm n)) sin(wc n + p)` is three lines: the carrier `sin(wc n + p)`
 * and the sidebands `(m/2) cos((wc - wm) n + p)` and `-(m/2) cos((wc + wm) n + p)`. Each line is scaled
 * by the complex response `H(f)` of `rfSos` (`sosResponse`), and the envelope is the magnitude of the
 * analytic signal of the sum. It does not depend on the carrier phase `p`. With `rfSos = null` it is
 * the plain `A_c (1 + m sin(wm n))`.
 *
 * Why: the RF_Filter delays the envelope by its group delay (about 9-16 samples for MEDIUM and NARROW
 * at the Station A centre), which lies outside the +-8-sample alignment window. Comparing the detector
 * output against an envelope that never went through the RF_Filter would then measure the RF_Filter's
 * delay, not the detector's distortion; the Tracking_Error definition passes the reference "through the
 * same filters" (Req 10.15, glossary). A start-up transient of the filter (first ~10 ms) is not modelled;
 * the judged window starts at 100 ms.
 */
export function rfFilteredToneEnvelope(
  length: number,
  spec: Pick<ToneInputSpec, "carrierHz" | "carrierAmplitude" | "modIndex" | "toneHz">,
  rfSos: Sos | null,
): Float32Array {
  if (rfSos === null) return toneEnvelope(length, spec);
  const freqs = Float64Array.of(spec.carrierHz, spec.carrierHz - spec.toneHz, spec.carrierHz + spec.toneHz);
  const { magDb, phaseRad } = sosResponse(rfSos, FS, freqs);
  const g = Array.from(magDb, (d) => 10 ** (d / 20));
  // Analytic-signal coefficients (common factor exp(j p) dropped): sin -> -j e^{j.}, cos -> e^{j.}.
  //   carrier:  A (-j) H0
  //   lower:    A (m/2) H-
  //   upper:   -A (m/2) H+
  const a = spec.carrierAmplitude;
  const half = (spec.modIndex / 2) * a;
  const c0 = { re: a * g[0] * Math.sin(phaseRad[0]), im: -a * g[0] * Math.cos(phaseRad[0]) };
  const cl = { mag: half * g[1], ph: phaseRad[1] };
  const cu = { mag: -half * g[2], ph: phaseRad[2] };
  const wm = (2 * Math.PI * spec.toneHz) / FS;
  const env = new Float32Array(length);
  for (let n = 0; n < length; n++) {
    // Relative to the carrier rotation e^{j wc n}: lower sideband e^{-j wm n}, upper e^{+j wm n}.
    const re = c0.re + cl.mag * Math.cos(cl.ph - wm * n) + cu.mag * Math.cos(cu.ph + wm * n);
    const im = c0.im + cl.mag * Math.sin(cl.ph - wm * n) + cu.mag * Math.sin(cu.ph + wm * n);
    env[n] = Math.hypot(re, im);
  }
  return env;
}

/** Reference_Envelope `A_c (1 + m sin(2 pi fm n / FS))`, `length` samples, from the known parameters. */
export function toneEnvelope(length: number, spec: Pick<ToneInputSpec, "carrierAmplitude" | "modIndex" | "toneHz">): Float32Array {
  const env = new Float32Array(length);
  const w = (2 * Math.PI * spec.toneHz) / FS;
  for (let i = 0; i < length; i++) env[i] = spec.carrierAmplitude * (1 + spec.modIndex * Math.sin(w * i));
  return env;
}

/**
 * Node-harness stand-in for the browser's `renderSynthesis([serviceStationConfig()])`: the
 * Service_Test_Signal written directly as `A_c (1 + m sin(2 pi fm n/FS)) sin(2 pi fc n/FS + phase)`.
 * The browser path does not use it. `carrierPhaseRad` is 0 in the game; tests and measurements vary it.
 */
export function serviceRfAnalytic(length: number, carrierPhaseRad = 0): Float32Array {
  const env = toneEnvelope(length, SERVICE_INPUT_SPEC);
  const rf = new Float32Array(length);
  const w = (2 * Math.PI * SERVICE_SIGNAL.carrierHz) / FS;
  for (let i = 0; i < length; i++) rf[i] = env[i] * Math.sin(w * i + carrierPhaseRad);
  return rf;
}

const clipReferenceCache = new WeakMap<BroadcastCheckClip, Float32Array>();

/** Clip envelope after the Detector_Chain (constant per clip, so cached). */
function clipReferencePost(clip: BroadcastCheckClip): Float32Array {
  let ref = clipReferenceCache.get(clip);
  if (!ref) {
    ref = detectorChain(clip.envelope);
    clipReferenceCache.set(clip, ref);
  }
  return ref;
}

export interface BroadcastCheckMetrics {
  trackingErrorPost: number;
  efficiency: number;
}

/**
 * Broadcast_Safety_Check at `tauUs` with the Detector_Chain only (no Audio_LPF; task 14.3 appends it
 * for Task E). Same `rcDetect` recurrence and the same chain as the render. Pure TypeScript.
 */
export function broadcastCheck(
  clip: BroadcastCheckClip,
  tauUs: number,
  audioLpfCutoffHz: number | null = null,
): BroadcastCheckMetrics {
  const n = clip.rf.length;
  const s = Math.min(BROADCAST_WINDOW_START, Math.floor(n / 4));
  const t = n - Math.min(BROADCAST_WINDOW_TAIL, Math.floor(n / 4));
  const raw = rcDetect(clip.rf, tauUs);
  let post = detectorChain(raw);
  let reference = clipReferencePost(clip);
  if (audioLpfCutoffHz !== null) {
    // Task E (Req 11.13): the player's Audio_LPF follows the Detector_Chain on the clip and on its reference.
    const lpf = audioLpfSos(audioLpfCutoffHz);
    post = applySosFloat64(lpf, post);
    reference = applySosFloat64(lpf, reference);
  }
  return {
    trackingErrorPost: alignedTrackingError(post, reference, s, t).te,
    efficiency: detectorEfficiency(raw, clip.carrierAmplitude, s, t),
  };
}

/**
 * The ONE judged alignment of Task D (Req 13.9): the RC output after the Detector_Chain (`post`) against the
 * Reference_Envelope after the same chain (`referencePost`), over the judged window 4800..28799. Both
 * `trackingErrorPost` (`computeDetectorMetrics`) and `detectorReference` (`computeDetectorReference`) take
 * their lag, gain and means from this call, so the curve that is drawn is the curve that is judged.
 * Ripple is display only (steering rule 9): the raw `rippleRaw` never enters this fit or any Task D verdict.
 */
export function judgedTrackingFit(post: Float32Array, referencePost: Float32Array): AlignedTrackingResult {
  return alignedTrackingError(post, referencePost, DETECTOR_WINDOW_START, DETECTOR_WINDOW_END);
}

/** Length of the exported `detectorReference` window (same 4800..9599 window as the other waveforms). */
export const DETECTOR_CURVE_LENGTH = 4800;

/** `detectorReference` curve plus the alignment that `trackingErrorPost` used. */
export interface DetectorReferenceFit {
  /** `meanPost + gain * (referencePost[k] - meanReference)` for k in 4800..9599, indexed by reference time. */
  curve: Float32Array;
  /** Post-chain output is read at `i + lagSamples` against the curve at `i` (0.1-sample grid, within +-8). */
  lagSamples: number;
  /** Least-squares gain of the post-chain output against the reference after the chain. */
  gain: number;
  meanPost: number;
  meanReference: number;
}

/**
 * Task 13.3 (Req 13.9): the reference curve Task D compares against, from `reference` (the
 * RF_Filter-passed Reference_Envelope, `rfFilteredToneEnvelope`), passed through the Detector_Chain, then
 * placed with the lag, gain and means of `judgedTrackingFit`. `null` when no honest fit exists (silent
 * reference or output, non-finite numbers).
 */
export function computeDetectorReference(stage: RcStageResult, reference: Float32Array): DetectorReferenceFit | null {
  const referencePost = detectorChain(reference);
  const fit = judgedTrackingFit(stage.post, referencePost);
  if (![fit.te, fit.lag, fit.gain, fit.meanY, fit.meanRef].every(Number.isFinite)) return null;
  const curve = Float32Array.from(alignedReferenceCurve(referencePost, fit, DETECTOR_WINDOW_START, DETECTOR_CURVE_LENGTH));
  for (let i = 0; i < curve.length; i++) if (!Number.isFinite(curve[i])) return null;
  return { curve, lagSamples: fit.lag, gain: fit.gain, meanPost: fit.meanY, meanReference: fit.meanRef };
}

/**
 * Raw and judged detector metrics of one render, or `null` when no honest value exists: no
 * Broadcast_Check_Clip, a silent reference or output, or any non-finite number (never NaN, Infinity
 * or a sentinel 0). `raw`/`post` come from `runRcStage`; the window is 4800..28799.
 * `rfSos` is the RF_Filter the input went through (the reference passes through its envelope response,
 * `rfFilteredToneEnvelope`); `null` for an input that was not band-pass filtered. Efficiency stays
 * `mean(raw) / A_c` (A_c of the unfiltered input, Req 10.10).
 */
export function computeDetectorMetrics(
  stage: RcStageResult,
  spec: ToneInputSpec,
  tauUs: number,
  clip: BroadcastCheckClip | null,
  rfSos: Sos | null = null,
  audioLpfCutoffHz: number | null = null,
): DetectorMetrics | null {
  if (clip === null) return null;
  if (!(spec.carrierAmplitude > 0)) return null;
  const { raw, post } = stage;
  const s = DETECTOR_WINDOW_START;
  const t = DETECTOR_WINDOW_END;
  const reference = rfFilteredToneEnvelope(raw.length, spec, rfSos);
  const bc = broadcastCheck(clip, tauUs, audioLpfCutoffHz);
  const metrics: DetectorMetrics = {
    rippleRaw: rawRippleRatio(raw, spec.carrierHz, s, t),
    trackingErrorRaw: alignedTrackingError(raw, reference, s, t).te,
    efficiency: detectorEfficiency(raw, spec.carrierAmplitude, s, t),
    trackingErrorPost: judgedTrackingFit(post, detectorChain(reference)).te,
    broadcastTrackingErrorPost: bc.trackingErrorPost,
    broadcastEfficiency: bc.efficiency,
    broadcastIncludesAudioLpf: audioLpfCutoffHz !== null,
  };
  for (const v of Object.values(metrics)) {
    if (typeof v === "number" && !Number.isFinite(v)) return null;
  }
  return metrics;
}
