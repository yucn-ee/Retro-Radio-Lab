/**
 * Receive-chain render (task 7.1; Req 6.1-6.4, 4.12, 9.1, 9.2; task 13.4: Req 10.3-10.6, 10.18, 6.9).
 *
 * One commit-triggered offline render from a `ReceiverStateData` snapshot, reusing the
 * Milestone 1 stages unchanged in signature:
 *   renderSynthesis -> renderReceiver (BPF -> rectifier -> LPF -> HPF) -> normalizeDetectorOutput
 *
 * Split in two parts:
 *   - `planRender` is pure (Node-testable): state -> what to render.
 *   - `runRenderChain` executes a plan with Web Audio (`OfflineAudioContext`, browser only);
 *     `completeRenderChain` is its pure second half (detector selection, normalisation, metrics).
 *
 * Scope:
 *   - `power = false` renders nothing.
 *   - `volume` is playback gain only; it never enters the plan (the derived `outputGain` handed
 *     to the Milestone 1 receiver is fixed at 1, and `renderReceiver` does not read it anyway).
 *   - Off-band dial positions render the Noise_Source only (DSP static through the same chain).
 *   - On-band positions render the two default Milestone 1 stations (A and B); the tuned
 *     station is selected by the band-pass only. Task 12.3: each station is scaled by its own
 *     antenna gain before the sum (`carrierAmplitude * antennaGain`, identical to a gain node in
 *     front of the sum, Req 8.3), the seeded Noise_Source is added to the composite, whose peak is
 *     guarded (Req 9.7), and a second synthesis of the tuned station alone supplies the
 *     target-only branch of the SNR (Req 9.3). The noise amplitude never depends on the angle.
 *     Competition MVP (no Task A): `runRenderChain` uses `MVP_ANTENNA_POLICY`, fixed gains A = B = 1,
 *     so `antennaAngleDeg` does not affect any story render (`antennaPolicy.ts`).
 *   - Task 13.4, Service_Mode (`serviceMode = true`): the input is ONLY the Service_Test_Signal
 *     (Station A carrier, 1200 Hz tone, m 0.6) through the RF_Filter at the Station A centre. No
 *     antenna gain, no Noise_Source, no Station A/B (Req 10.6, 10.17). The player's dial is ignored.
 *   - Task 13.4, detector selection: `detectorMode = "ideal"` is the Milestone 1 rectifier chain,
 *     unchanged. `detectorMode = "rc"` keeps the same RF part (`renderReceiver`, bpf tap) and runs
 *     `rcDetect` at `detectorTauUs` then `detectorChain` on the bpf tap in TypeScript; the Milestone 1
 *     rectifier/LPF/HPF taps of that render are discarded. The same stage serves Station A/B and
 *     Service_Mode (and, in task 16.1, the Final_Broadcast), so the player's calibration is the one
 *     the final broadcast uses (Option B). The Milestone 1 `normalizeDetectorOutput` follows.
 *   - Task 14.3 (rc mode only): after the Detector_Chain the seeded Hiss_Source is added, then
 *     `normalizeDetectorOutput`, then the Audio_LPF at `audioLpfCutoffHz` (`audioStage.ts`). The
 *     Broadcast_Safety_Check includes the Audio_LPF only when the caller asks (`broadcastIncludesAudioLpf`,
 *     true during Task E). `"ideal"` mode has no hiss and no Audio_LPF (unchanged Milestone 1).
 *
 * Pure TypeScript at module load: no DOM access, no import from `src/game-preview/*`.
 */
import { bpfSosFor, renderReceiver, normalizeDetectorOutput, type ReceiverTaps } from "../audio/receiver";
import { toPlaybackBuffer } from "../audio/player";
import type { RenderOptions } from "../audio/offline";
import { TONE_RENDER_SAMPLES, defaultStations, renderSynthesis, type StationConfig } from "../audio/synthesis";
import type { ReceiverStateData as M1ReceiverStateData } from "../state/receiverState";
import { DIRECTIONAL_ANTENNA_POLICY, MVP_ANTENNA_POLICY, antennaGainsFor, type AntennaPolicy } from "./antennaPolicy";
import type { DetectorMetrics } from "./dataInterface";
import { runAudioStage, type AudioStageResult } from "./audioStage";
import {
  SERVICE_INPUT_SPEC,
  computeDetectorMetrics,
  computeDetectorReference,
  type DetectorReferenceFit,
  rfFilteredToneEnvelope,
  runRcStage,
  type ToneInputSpec,
} from "./detectorStage";
import { NOISE_SEED, NOISE_SIGMA, assertRfPeakBelowLimit, generateNoise } from "./noiseSource";
import {
  BROADCAST_UNAVAILABLE_REASON,
  serviceStationConfig,
  tryBuildBroadcastCheckClip,
  type BroadcastCheckClip,
  type BroadcastCheckResult,
} from "./serviceSignal";
import { deriveM1State, type DetectorMode, type ReceiverStateData } from "./state";
import { mapDialToScaled } from "./tuningMapper";

/** Render length: 1 s at 48 kHz (covers the analysis window 100 ms to 600 ms). */
export const RENDER_LENGTH_SAMPLES = TONE_RENDER_SAMPLES;

/** Dial position whose Station A centre the Service_Mode RF_Filter is placed at (carrier 8000 scaled Hz). */
export const SERVICE_DIAL_KHZ = 1080;

/** Detector fields carried by every non-silent plan. `detectorTauUs` is `null` in ideal mode. */
interface DetectorPlan {
  /** Detector actually used by this render. */
  detectorModeApplied: DetectorMode;
  /** RC time constant, microseconds; read only in `"rc"` mode, `null` otherwise. */
  detectorTauUs: number | null;
  /** Audio_LPF cutoff, Hz; read only in `"rc"` mode, `null` otherwise (task 14.3). */
  audioLpfCutoffHz: number | null;
}

/** What one commit renders. `volume` is deliberately absent from every variant. */
export type RenderPlan =
  | { kind: "silent" }
  | ({
      kind: "noise";
      lengthSamples: number;
      noise: { seed: number; sigma: number };
      receiverState: M1ReceiverStateData;
    } & DetectorPlan)
  | ({
      kind: "stations";
      lengthSamples: number;
      stationId: "A" | "B";
      /**
       * Linear antenna gain of each station: fixed under `MVP_ANTENNA_POLICY` (1 and 1), or the task 12
       * directional model at the state's antenna angle (A bearing 30 deg, B bearing 70 deg).
       */
      antennaGains: { A: number; B: number };
      noise: { seed: number; sigma: number };
      receiverState: M1ReceiverStateData;
    } & DetectorPlan)
  | ({
      /** Task 13.4: Service_Mode. Only the Service_Test_Signal; no antenna, no noise, no Station A/B. */
      kind: "service";
      lengthSamples: number;
      receiverState: M1ReceiverStateData;
    } & DetectorPlan);

/**
 * Pure: maps a state snapshot to a render plan. Reads `power`, `tuningKhz` and
 * `rfBandwidthSetting` (through `deriveM1State`), since task 12.3 `antennaAngleDeg` (0 when a
 * caller passes an object without it) and since task 13.4 `serviceMode` (false when absent),
 * `detectorMode` ("ideal" when absent) `detectorTauUs` (1000 when absent) and `audioLpfCutoffHz` (6000 when absent); every other control is
 * ignored. In Service_Mode the dial is ignored: the RF_Filter sits at the Station A centre.
 *
 * `antenna` selects the per-station gains (`antennaPolicy.ts`). The default here is the task 12
 * directional model, kept so the pure plan reproduces the task 12 tests; every story-facing render
 * (`runRenderChain`, hence `publishRenderResult` and `requestRender`) passes `MVP_ANTENNA_POLICY`
 * (fixed gains, `antennaAngleDeg` not read) unless a caller explicitly asks otherwise.
 */
export function planRender(
  state: Pick<ReceiverStateData, "power" | "tuningKhz" | "rfBandwidthSetting"> &
    Partial<Pick<ReceiverStateData, "antennaAngleDeg" | "serviceMode" | "detectorMode" | "detectorTauUs" | "audioLpfCutoffHz">>,
  antenna: AntennaPolicy = DIRECTIONAL_ANTENNA_POLICY,
): RenderPlan {
  if (!state.power) return { kind: "silent" };
  const rc = state.detectorMode === "rc";
  const detector: DetectorPlan = {
    detectorModeApplied: rc ? "rc" : "ideal",
    detectorTauUs: rc ? (state.detectorTauUs ?? 1000) : null,
    audioLpfCutoffHz: rc ? (state.audioLpfCutoffHz ?? 6000) : null,
  };
  if (state.serviceMode === true) {
    return {
      kind: "service",
      lengthSamples: RENDER_LENGTH_SAMPLES,
      receiverState: deriveM1State({
        tuningKhz: SERVICE_DIAL_KHZ,
        rfBandwidthSetting: state.rfBandwidthSetting,
        volume: 1,
      }),
      ...detector,
    };
  }
  const mapping = mapDialToScaled(state.tuningKhz);
  // volume is playback gain only: fixed here so the render cannot depend on it (Req 6.4).
  const receiverState: M1ReceiverStateData = deriveM1State({
    tuningKhz: state.tuningKhz,
    rfBandwidthSetting: state.rfBandwidthSetting,
    volume: 1,
  });
  if (!mapping.onBand || mapping.stationId === null) {
    return {
      kind: "noise",
      lengthSamples: RENDER_LENGTH_SAMPLES,
      noise: { seed: NOISE_SEED, sigma: NOISE_SIGMA },
      receiverState,
      ...detector,
    };
  }
  return {
    kind: "stations",
    lengthSamples: RENDER_LENGTH_SAMPLES,
    stationId: mapping.stationId,
    antennaGains: antennaGainsFor(antenna, state.antennaAngleDeg ?? 0),
    noise: { seed: NOISE_SEED, sigma: NOISE_SIGMA },
    receiverState,
    ...detector,
  };
}

/** Task 13.4, `"rc"` mode only: the raw and judged detector traces and the metrics. */
export interface RcRenderOutput {
  tauUs: number;
  /** `rcDetect` output over the whole render: RAW, shown only. */
  raw: Float32Array;
  /** After the Detector_Chain: the JUDGED trace (what `normalized` is made from). */
  post: Float32Array;
  /**
   * Raw and judged metrics, or `null` when none is honest: off-band (no reference), a silent
   * reference, or the Broadcast_Check_Clip is unavailable (`unavailableReason`).
   */
  metrics: DetectorMetrics | null;
  /**
   * Task 13.3: the reference curve of `trackingErrorPost` with its lag and gain, or `null` (off-band, silent
   * reference or output). Independent of the Broadcast_Check_Clip.
   */
  reference: DetectorReferenceFit | null;
  /** `taskD.broadcastUnavailable` when the clip is missing, otherwise absent. */
  unavailableReason?: string;
  /** Task 14.3: hiss injection, normalisation and Audio_LPF of this render (pre and post audio, Task E metrics). */
  audio: AudioStageResult;
}

/** Raw output of one executed render. All arrays are 48 kHz mono, `lengthSamples` long. */
export interface RenderChainOutput {
  plan: Exclude<RenderPlan, { kind: "silent" }>;
  /** Composite RF input of the receiver (antenna-scaled stations plus the Noise_Source; the Noise_Source only when off-band; the Service_Test_Signal in Service_Mode). */
  rf: Float32Array;
  /**
   * Task 12.3, on-band only: the tuned station alone after its antenna gain, no noise and no other
   * station (target-only branch of the SNR). Absent off-band and in Service_Mode.
   */
  rfTarget?: Float32Array;
  /** Task 12.3, on-band only: the Noise_Source samples that were added into `rf`. Absent off-band and in Service_Mode. */
  rfNoise?: Float32Array;
  /**
   * Milestone 1 taps: bpf, rectifier, lpf, hpf. In `"rc"` mode only `bpf` is used (the others are the
   * discarded Milestone 1 detector of the same render); the detector traces are in `rc`.
   */
  taps: ReceiverTaps;
  /** Normalised detector output (peak -3 dBFS, no playback gain applied): `taps.hpf` in ideal mode, `rc.post` in rc mode. */
  normalized: Float32Array;
  /** Present only when `plan.detectorModeApplied === "rc"`. */
  rc?: RcRenderOutput;
}

/** Tone description of what the detector sees, for the Reference_Envelope and the metrics; `null` off-band. */
function detectorInputSpec(plan: Exclude<RenderPlan, { kind: "silent" }>): ToneInputSpec | null {
  if (plan.kind === "service") return SERVICE_INPUT_SPEC;
  if (plan.kind !== "stations") return null;
  const st = defaultStations().find((s) => s.id === plan.stationId);
  if (!st || st.modulator.kind !== "tone") return null;
  return {
    carrierHz: st.carrierHz,
    carrierAmplitude: st.carrierAmplitude * plan.antennaGains[plan.stationId],
    modIndex: st.modIndex,
    toneHz: st.modulator.hz,
  };
}

/** Options of the pure second half of the render. */
export interface CompleteRenderOptions {
  /**
   * Task E (Req 11.13): re-run the Broadcast_Safety_Check with the player's Audio_LPF cutoff appended
   * after the Detector_Chain (`DetectorMetrics.broadcastIncludesAudioLpf = true`). Default false (Task D:
   * the check uses the Detector_Chain only).
   */
  broadcastIncludesAudioLpf?: boolean;
}

/** Default Audio_LPF cutoff (matches the Receiver_State default), Hz. */
const DEFAULT_AUDIO_LPF_CUTOFF_HZ = 6000;

export interface RenderChainParts {
  plan: Exclude<RenderPlan, { kind: "silent" }>;
  rf: Float32Array;
  rfTarget?: Float32Array;
  rfNoise?: Float32Array;
  taps: ReceiverTaps;
}

/**
 * Pure second half of the render (Node-testable with an analytic `taps.bpf`): selects the detector
 * of `plan.detectorModeApplied`, normalises and computes the detector metrics.
 *   ideal: `normalizeDetectorOutput(taps.hpf)`, exactly as before task 13.4 (no `rc` member).
 *   rc:    `rcDetect` -> `detectorChain` on `taps.bpf` -> normalizeDetectorOutput.
 * `broadcastClip` is the Broadcast_Check_Clip (`null` when unavailable: metrics are then `null` and
 * `rc.unavailableReason` is `taskD.broadcastUnavailable`; the audio is still rendered).
 */
export function completeRenderChain(
  parts: RenderChainParts,
  broadcastClip: BroadcastCheckClip | null,
  options: CompleteRenderOptions = {},
): RenderChainOutput {
  const { plan, rf, rfTarget, rfNoise, taps } = parts;
  let normalized: Float32Array;
  let rc: RcRenderOutput | undefined;
  if (plan.detectorModeApplied === "rc" && plan.detectorTauUs !== null) {
    const tauUs = plan.detectorTauUs;
    const stage = runRcStage(taps.bpf, tauUs);
    const cutoffHz = plan.audioLpfCutoffHz ?? DEFAULT_AUDIO_LPF_CUTOFF_HZ;
    const spec = detectorInputSpec(plan);
    // The reference passes through the RF_Filter that ran (its envelope response), then the Detector_Chain.
    const rfSos = bpfSosFor(plan.receiverState);
    const reference = spec ? rfFilteredToneEnvelope(stage.post.length, spec, rfSos) : null;
    // Task 14.3: Detector_Chain -> Hiss_Source -> normalizeDetectorOutput -> Audio_LPF. The hiss is added
    // before the normalisation so that eta changes the voice-to-hiss ratio (Req 11.5); off-band there is
    // no reference envelope, so no hiss is injected there.
    const audio = runAudioStage(stage.post, reference, cutoffHz);
    normalized = audio.post;
    const metrics = spec
      ? computeDetectorMetrics(stage, spec, tauUs, broadcastClip, rfSos, options.broadcastIncludesAudioLpf ? cutoffHz : null)
      : null;
    rc = {
      tauUs,
      raw: stage.raw,
      post: stage.post,
      metrics,
      reference: reference ? computeDetectorReference(stage, reference) : null,
      audio,
    };
    if (spec && broadcastClip === null) rc.unavailableReason = BROADCAST_UNAVAILABLE_REASON;
  } else {
    normalized = normalizeDetectorOutput(taps.hpf, taps.sampleRate);
  }
  const base: RenderChainOutput = { plan, rf, taps, normalized };
  if (rfTarget && rfNoise) {
    base.rfTarget = rfTarget;
    base.rfNoise = rfNoise;
  }
  if (rc) base.rc = rc;
  return base;
}

/** Test and tooling hook: how the browser path obtains the Broadcast_Check_Clip. */
export interface RunRenderChainDeps extends CompleteRenderOptions {
  loadBroadcastClip?: () => Promise<BroadcastCheckResult>;
  /** Antenna policy of the render. Default `MVP_ANTENNA_POLICY` (fixed gains, competition MVP). */
  antenna?: AntennaPolicy;
}

let cachedClip: BroadcastCheckClip | null = null;

/** Default clip loader: builds the stand-in clip once per page and reuses it (a missing clip is retried). */
async function loadBroadcastClipCached(): Promise<BroadcastCheckResult> {
  if (cachedClip) return { available: true, clip: cachedClip };
  const r = await tryBuildBroadcastCheckClip();
  if (r.available) cachedClip = r.clip;
  return r;
}

/**
 * Runs the render for `state`. Returns `null` (and touches no Web Audio object) when
 * `power = false`. Browser only otherwise: needs `OfflineAudioContext` and `AudioBuffer`.
 * Errors from the Milestone 1 stages (ConfigError, StageError, RangeError) propagate unchanged.
 */
export async function runRenderChain(
  state: Readonly<ReceiverStateData>,
  options?: RenderOptions,
  deps: RunRenderChainDeps = {},
): Promise<RenderChainOutput | null> {
  const plan = planRender(state, deps.antenna ?? MVP_ANTENNA_POLICY);
  if (plan.kind === "silent") return null;

  let rfBuffer: AudioBuffer;
  let rfTarget: Float32Array | undefined;
  let rfNoise: Float32Array | undefined;
  if (plan.kind === "noise") {
    const noise = generateNoise(plan.lengthSamples, plan.noise.seed, plan.noise.sigma);
    rfBuffer = toPlaybackBuffer(noise) as unknown as AudioBuffer;
  } else if (plan.kind === "service") {
    // Only the Service_Test_Signal: no antenna gain, no noise, no Station A/B (Req 10.6, 10.17).
    rfBuffer = await renderSynthesis([serviceStationConfig()], plan.lengthSamples, options);
  } else {
    // Per-station antenna gain before the sum: A_c * g, so the carrier is 20*log10(A_c*g) (Req 7.6, 8.3).
    const scaled: StationConfig[] = defaultStations().map((s) => ({
      ...s,
      carrierAmplitude: s.carrierAmplitude * plan.antennaGains[s.id],
    }));
    const composite = (await renderSynthesis(scaled, plan.lengthSamples, options)).getChannelData(0);
    const tunedOnly = scaled.map((s) => ({ ...s, enabled: s.id === plan.stationId }));
    rfTarget = (await renderSynthesis(tunedOnly, plan.lengthSamples, options)).getChannelData(0).slice();
    rfNoise = generateNoise(plan.lengthSamples, plan.noise.seed, plan.noise.sigma);
    const sum = new Float32Array(plan.lengthSamples);
    for (let i = 0; i < sum.length; i++) sum[i] = composite[i] + rfNoise[i];
    assertRfPeakBelowLimit(sum);
    rfBuffer = toPlaybackBuffer(sum) as unknown as AudioBuffer;
  }
  const rf = rfBuffer.getChannelData(0).slice();
  const taps = await renderReceiver(rfBuffer, plan.receiverState, options);
  let clip: BroadcastCheckClip | null = null;
  if (plan.detectorModeApplied === "rc" && plan.kind !== "noise") {
    const r = await (deps.loadBroadcastClip ?? loadBroadcastClipCached)();
    clip = r.available ? r.clip : null;
  }
  return completeRenderChain({ plan, rf, rfTarget, rfNoise, taps }, clip, {
    broadcastIncludesAudioLpf: deps.broadcastIncludesAudioLpf === true,
  });
}

/** Wraps normalised samples as a playback AudioBuffer (browser only). */
export function toAudioBuffer(samples: Float32Array): AudioBuffer {
  return toPlaybackBuffer(samples) as unknown as AudioBuffer;
}
