/**
 * Final_Broadcast: the Nov. 4 sign-off rendered through the player's calibrated receive chain
 * (task 16.1; Req 6.9, 6.10, 6.12, 6.13, 13.8). Pure TypeScript, no DOM, no Web Audio, no import
 * from `src/game-preview/*`: Node-testable.
 *
 * Chain (one long render, every filter runs over the whole buffer with continuous state, so there
 * is no chunk seam):
 *   Station A (carrier 8000 Hz, m 0.8, speech) x antenna gain(A bearing) + Station B whistle x
 *   antenna gain(B bearing) + seeded Noise_Source -> RF_Filter (live setting, Station A centre)
 *   -> rcDetect at live `detectorTauUs` -> Detector_Chain -> Hiss_Source -> normalizeDetectorOutput
 *   -> Audio_LPF at live `audioLpfCutoffHz`.
 * Stages reused: `antennaGain`, `generateNoise`, `bpfSosForSetting`, `runRcStage`, `generateHissForReference`,
 * `audioLpfSos`, `normalizeDetectorOutput`. The detector is always the RC detector (Option B: the
 * player's own calibration is the one the final broadcast uses), whatever `detectorMode` says.
 *
 * Never plays the clean source: the speech message only modulates the Station A carrier; the output
 * is the demodulated receiver output. The result is labelled `AM pipeline render`; the speech input is
 * `pre-recorded audio`; playback gain and fades belong to the `playback mix`.
 *
 * Length: a 35 s render is about 1.7 M samples. Whether it exceeds 10 s on the reference machine is
 * measured by task 10.4 (still pending), which decides Req 6.12. This module therefore always exposes
 * the pre-render API (`createFinalBroadcastPrerender`) with a loading state; callers start playback
 * only after `ready()` resolves. It does not decide the branch.
 *
 * STAND-IN: until the Nov. 4 sign-off audio exists, the default message loader uses the M1 speech
 * test clip (same stand-in as `serviceSignal.ts`). It must be replaced by the final audio.
 */
import { FS } from "../config/frequencyPlan";
import { normalizeDetectorOutput } from "../audio/receiver";
import { loadSpeechClip, renderSpeechPrefilter } from "../audio/speech";
import { applySosFloat64 } from "./snr";
import { BEARING_INTERFERER_DEG, BEARING_TARGET_DEG, antennaGain } from "./antennaModel";
import { audioLpfSos } from "./audioLpf";
import { HISS_SEED, generateHissForReference } from "./hissSource";
import { NOISE_SEED, NOISE_SIGMA, assertRfPeakBelowLimit, generateNoise } from "./noiseSource";
import { runRcStage } from "./detectorStage";
import { bpfSosForSetting } from "./rfFilter";
import {
  BROADCAST_CHECK_CARRIER_AMPLITUDE,
  BROADCAST_CHECK_CARRIER_HZ,
  BROADCAST_CHECK_MOD_INDEX,
} from "./serviceSignal";
import type { ReceiverStateData } from "./state";
import { defaultStations } from "../audio/synthesis";

/** Source label of the output (steering DSP rule 5). */
export const FINAL_BROADCAST_LABEL = "AM pipeline render" as const;
/** Label of the speech input. */
export const FINAL_BROADCAST_INPUT_LABEL = "pre-recorded audio" as const;
/** Final_Broadcast is received tuned to Station A (dial 1080, carrier 8000 Hz). */
export const FINAL_BROADCAST_CARRIER_HZ = BROADCAST_CHECK_CARRIER_HZ;
/** Hiss level reference starts after the 100 ms settling region (matches the judged window start). */
const HISS_WINDOW_START = 4800;

/** The live controls the final broadcast reads. `detectorMode` is deliberately not read. */
export type FinalBroadcastState = Pick<
  ReceiverStateData,
  "power" | "rfBandwidthSetting" | "antennaAngleDeg" | "detectorTauUs" | "audioLpfCutoffHz"
>;

export interface FinalBroadcastResult {
  /** Demodulated, normalised, Audio_LPF-filtered audio (48 kHz mono, peak about -3 dBFS). */
  readonly samples: Float32Array;
  readonly sampleRate: number;
  readonly lengthSamples: number;
  readonly durationS: number;
  readonly label: typeof FINAL_BROADCAST_LABEL;
  readonly inputLabel: typeof FINAL_BROADCAST_INPUT_LABEL;
  /** The live parameters the render used (so a caller can show or compare them). */
  readonly params: Readonly<{
    rfBandwidthSetting: ReceiverStateData["rfBandwidthSetting"];
    antennaAngleDeg: number;
    detectorTauUs: number;
    audioLpfCutoffHz: number;
  }>;
  /** Wall-clock render time, ms (0 when no clock is available). */
  readonly renderMs: number;
}

/** Yield to the event loop so a loading state can paint between stages (no-op cost in Node). */
const yieldToEventLoop = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const clock = (): number => (typeof performance !== "undefined" ? performance.now() : 0);

/**
 * Renders the Final_Broadcast for `message` (the speech modulator: finite, |x| <= 1, at 48 kHz, for
 * example the output of `renderSpeechPrefilter`). Returns `null` when `power` is false (Req 6.3).
 * Throws RangeError for an empty or invalid message, tau outside [20, 2000] us, or a cutoff outside
 * [1200, 6000] Hz; StageError from the reused stages propagates unchanged.
 */
export async function renderFinalBroadcast(
  state: Readonly<FinalBroadcastState>,
  message: Float32Array,
): Promise<FinalBroadcastResult | null> {
  if (!state.power) return null;
  const n = message.length;
  if (n <= HISS_WINDOW_START) throw new RangeError("Final_Broadcast: message is too short");
  for (let i = 0; i < n; i++) {
    const v = message[i];
    if (!Number.isFinite(v) || Math.abs(v) > 1 + 1e-6) {
      throw new RangeError(`Final_Broadcast: message sample ${i} must be finite with |x| <= 1, got ${v}`);
    }
  }
  const t0 = clock();
  const audioSos = audioLpfSos(state.audioLpfCutoffHz); // validates the cutoff before any heavy work
  const rfSos = bpfSosForSetting(FINAL_BROADCAST_CARRIER_HZ, state.rfBandwidthSetting);

  // RF input: antenna-scaled Station A (speech) and Station B (whistle) plus the seeded noise.
  const [, stationB] = defaultStations();
  if (stationB.modulator.kind !== "tone") throw new RangeError("Final_Broadcast: Station B must be a tone");
  const gA = antennaGain(state.antennaAngleDeg, BEARING_TARGET_DEG);
  const gB = antennaGain(state.antennaAngleDeg, BEARING_INTERFERER_DEG);
  const aC = BROADCAST_CHECK_CARRIER_AMPLITUDE * gA;
  const bC = stationB.carrierAmplitude * gB;
  const wA = (2 * Math.PI * FINAL_BROADCAST_CARRIER_HZ) / FS;
  const wB = (2 * Math.PI * stationB.carrierHz) / FS;
  const wT = (2 * Math.PI * stationB.modulator.hz) / FS;
  const noise = generateNoise(n, NOISE_SEED, NOISE_SIGMA);
  const rf = new Float32Array(n);
  const reference = new Float32Array(n); // ideal envelope of the tuned station, for the hiss level only
  for (let i = 0; i < n; i++) {
    const envA = aC * (1 + BROADCAST_CHECK_MOD_INDEX * message[i]);
    reference[i] = envA;
    const envB = bC * (1 + stationB.modIndex * Math.sin(wT * i));
    rf[i] = envA * Math.sin(wA * i) + envB * Math.sin(wB * i + stationB.carrierPhaseRad) + noise[i];
  }
  assertRfPeakBelowLimit(rf);
  await yieldToEventLoop();

  const bpf = applySosFloat64(rfSos, rf);
  await yieldToEventLoop();

  const stage = runRcStage(bpf, state.detectorTauUs);
  await yieldToEventLoop();

  const hiss = generateHissForReference(reference, HISS_SEED, HISS_WINDOW_START, n);
  const mixed = new Float32Array(n);
  for (let i = 0; i < n; i++) mixed[i] = stage.post[i] + hiss[i];
  const pre = normalizeDetectorOutput(mixed, FS);
  const samples = applySosFloat64(audioSos, pre);

  return {
    samples,
    sampleRate: FS,
    lengthSamples: n,
    durationS: n / FS,
    label: FINAL_BROADCAST_LABEL,
    inputLabel: FINAL_BROADCAST_INPUT_LABEL,
    params: {
      rfBandwidthSetting: state.rfBandwidthSetting,
      antennaAngleDeg: state.antennaAngleDeg,
      detectorTauUs: state.detectorTauUs,
      audioLpfCutoffHz: state.audioLpfCutoffHz,
    },
    renderMs: clock() - t0,
  };
}

/** Browser-only default message loader (stand-in speech clip, pre-filtered, peak 1). */
export async function loadFinalBroadcastMessage(): Promise<Float32Array> {
  const encoded = await loadSpeechClip();
  const pre = await renderSpeechPrefilter(encoded);
  return pre.modulator.getChannelData(0).slice();
}

export type FinalBroadcastStatus = "idle" | "loading" | "ready" | "error";

export interface FinalBroadcastPrerender {
  /** Current state. `ready` only after the render resolved. */
  status(): FinalBroadcastStatus;
  /** Starts the render once (later calls return the same promise). Never plays anything. */
  start(): Promise<FinalBroadcastResult | null>;
  /**
   * Resolves with the result when the render is done (starting it if needed). Playback must begin
   * only after this resolves; a `null` result means the radio was off.
   */
  ready(): Promise<FinalBroadcastResult | null>;
  /** The result when `status() === "ready"`, else `null`. */
  result(): FinalBroadcastResult | null;
  /** The failure when `status() === "error"`, else `null`. */
  error(): unknown;
  /** Subscribes to status changes; returns an unsubscribe function. */
  subscribe(fn: (status: FinalBroadcastStatus) => void): () => void;
}

export interface FinalBroadcastPrerenderDeps {
  /** Replaces the default stand-in loader (the Nov. 4 sign-off message, |x| <= 1, 48 kHz). */
  loadMessage?: () => Promise<Float32Array>;
}

/**
 * Pre-render with a loading state (Req 6.12, 6.13). `getState` is read at `start()`, so the render
 * uses the live controls of that moment; the Final_Broadcast is never a cached "Task D result".
 */
export function createFinalBroadcastPrerender(
  getState: () => Readonly<FinalBroadcastState>,
  deps: FinalBroadcastPrerenderDeps = {},
): FinalBroadcastPrerender {
  const loadMessage = deps.loadMessage ?? loadFinalBroadcastMessage;
  let status: FinalBroadcastStatus = "idle";
  let result: FinalBroadcastResult | null = null;
  let error: unknown = null;
  let promise: Promise<FinalBroadcastResult | null> | null = null;
  const listeners = new Set<(s: FinalBroadcastStatus) => void>();
  const setStatus = (s: FinalBroadcastStatus): void => {
    status = s;
    for (const fn of [...listeners]) fn(s);
  };
  const start = (): Promise<FinalBroadcastResult | null> => {
    if (promise) return promise;
    setStatus("loading");
    promise = (async () => {
      try {
        const message = await loadMessage();
        const r = await renderFinalBroadcast(getState(), message);
        result = r;
        setStatus("ready");
        return r;
      } catch (e) {
        error = e;
        setStatus("error");
        throw e;
      }
    })();
    return promise;
  };
  return {
    status: () => status,
    start,
    ready: start,
    result: () => (status === "ready" ? result : null),
    error: () => (status === "error" ? error : null),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
