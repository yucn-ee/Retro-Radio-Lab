/**
 * Final_Broadcast: the Nov. 4 sign-off rendered through the player's calibrated receive chain
 * (task 16; Req 6.9, 6.10, 6.12, 6.13, 13.8). Pure TypeScript, no DOM, no Web Audio, no import
 * from `src/game-preview/*`: Node-testable.
 *
 * Chain (one long render; every filter runs over the whole buffer with continuous state, so there is
 * no chunk seam). It is the same chain as an rc-mode station render (`renderPipeline.ts`):
 *   on-band:  Station A (carrier 8000 Hz, m 0.8, the sign-off message) x gain A
 *             + Station B whistle (16000 Hz, 1400 Hz, m 0.8) x gain B + seeded Noise_Source
 *   off-band: the seeded Noise_Source only (Req 4.12)
 *   -> RF_Filter at the player's tuning (`mapDialToScaled(tuningKhz).centreHz`) and RF setting
 *   -> rcDetect at the live `detectorTauUs` -> Detector_Chain -> Hiss_Source (on-band only)
 *   -> normalizeDetectorOutput -> Audio_LPF at the live `audioLpfCutoffHz`.
 * Antenna: `MVP_ANTENNA_POLICY` (fixed gains A = B = 1, `antennaAngleDeg` not read), the same policy as
 * every story render. The detector is always the RC detector (Option B: the player's own calibration
 * is the one the final broadcast uses), whatever `detectorMode` says.
 *
 * Never plays the clean source: the message only modulates the Station A carrier; the output is the
 * demodulated receiver output. No field of the result holds the message. The output is labelled
 * `AM pipeline render`; the message is `pre-recorded audio`; playback gain and fades are the
 * `playback mix`.
 *
 * Length: a 35 s render is about 1.7 M samples. Whether it exceeds 10 s on the reference machine is
 * measured by task 10.4 (still pending), which decides Req 6.12. This module therefore always exposes
 * the pre-render API (`createFinalBroadcastPrerender`) with a loading state, cancellation and a stale
 * check; callers start playback only after `ready()` resolves and `isStale()` is false.
 *
 * Message source: the game host passes the supplied Nov. 4 recording (`src/game-host/final-message.ts`).
 * When that file is absent, this module's default loader falls back to the M1 speech test clip and
 * the result's `messageSource` says so (missing-media fallback).
 */
import { FS } from "../config/frequencyPlan";
import { normalizeDetectorOutput } from "../audio/receiver";
import { loadSpeechClip, renderSpeechPrefilter } from "../audio/speech";
import { defaultStations } from "../audio/synthesis";
import { applySosFloat64 } from "./snr";
import { MVP_ANTENNA_POLICY, antennaGainsFor, type AntennaPolicy, type StationGains } from "./antennaPolicy";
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
import { STATE_RANGES, type ReceiverStateData } from "./state";
import { mapDialToScaled } from "./tuningMapper";

/** Source label of the output (steering DSP rule 5). */
export const FINAL_BROADCAST_LABEL = "AM pipeline render" as const;
/** Label of the speech input. */
export const FINAL_BROADCAST_INPUT_LABEL = "pre-recorded audio" as const;
/** The Final_Broadcast is transmitted by Station A (dial 1080, carrier 8000 scaled Hz). */
export const FINAL_BROADCAST_CARRIER_HZ = BROADCAST_CHECK_CARRIER_HZ;
/** `messageSource` of the default loader until the Nov. 4 sign-off audio is produced. */
export const FINAL_BROADCAST_STAND_IN_SOURCE = "stand-in: M1 speech test clip (Final_Broadcast not yet produced)";
/** Hiss level reference starts after the 100 ms settling region (matches the judged window start). */
const HISS_WINDOW_START = 4800;

/**
 * The live controls the final broadcast reads. `detectorMode` is deliberately not read.
 * `antennaAngleDeg` is read only by the (non-MVP) directional antenna policy.
 */
export type FinalBroadcastState = Pick<
  ReceiverStateData,
  "power" | "tuningKhz" | "rfBandwidthSetting" | "detectorTauUs" | "audioLpfCutoffHz"
> &
  Partial<Pick<ReceiverStateData, "antennaAngleDeg">>;

/** The calibration a render used; also the key of the stale check. */
export interface FinalBroadcastParams {
  tuningKhz: number;
  /** False off-band (the guard 1085 included): the render is the Noise_Source only. */
  onBand: boolean;
  stationId: "A" | "B" | null;
  /** RF_Filter centre that ran, scaled Hz. */
  rfCentreHz: number;
  rfBandwidthSetting: ReceiverStateData["rfBandwidthSetting"];
  /** Linear station gains that ran (`MVP_ANTENNA_POLICY`: 1 and 1). */
  antennaGains: StationGains;
  detectorTauUs: number;
  audioLpfCutoffHz: number;
}

export interface FinalBroadcastResult {
  /** Demodulated, normalised, Audio_LPF-filtered audio (48 kHz mono, peak about -3 dBFS). */
  readonly samples: Float32Array;
  readonly sampleRate: number;
  readonly lengthSamples: number;
  readonly durationS: number;
  readonly label: typeof FINAL_BROADCAST_LABEL;
  readonly inputLabel: typeof FINAL_BROADCAST_INPUT_LABEL;
  /** Where the message came from (for example `FINAL_BROADCAST_STAND_IN_SOURCE`). Not shipped as final while a stand-in. */
  readonly messageSource: string;
  readonly params: Readonly<FinalBroadcastParams>;
  /** Wall-clock render time, ms (0 when no clock is available). */
  readonly renderMs: number;
}

/**
 * Narrative reception condition of one program render. It only scales the two seeded noise
 * generators (RF Noise_Source sigma and Hiss_Source RMS). The AM modulation, RF_Filter,
 * RC detector, Detector_Chain, normalisation and Audio_LPF still run with the player's live
 * calibration. Engineering tasks never pass it, so their noise conditions are unchanged.
 */
export interface ReceptionCondition {
  /** RF Noise_Source sigma (default `NOISE_SIGMA`). */
  noiseSigma: number;
  /** Linear multiplier on the fixed Hiss_Source level (default 1). */
  hissScale: number;
}

/**
 * Documented low-noise reception for the Nov. 4 farewell (docs/ui/final-experience-overhaul.md,
 * "Final polish"): the old sender's last night is received clearly. Noise sigma is 0.30 of the
 * engineering value (-10.5 dB) and hiss is 0.30 of its fixed level.
 */
export const FINAL_BROADCAST_LOW_NOISE_RECEPTION: Readonly<ReceptionCondition> = Object.freeze({
  noiseSigma: NOISE_SIGMA * 0.3,
  hissScale: 0.3,
});

export interface FinalBroadcastOptions {
  /** Default `MVP_ANTENNA_POLICY`. */
  antenna?: AntennaPolicy;
  /** Narrative noise condition; default is the engineering condition. */
  reception?: Readonly<ReceptionCondition>;
  /** Checked between stages; when aborted the render rejects with `FinalBroadcastCancelledError`. */
  signal?: AbortSignal;
  /** Recorded in the result. Default "unspecified". */
  messageSource?: string;
}

/** Thrown (rejected) when a Final_Broadcast render or pre-render is cancelled. */
export class FinalBroadcastCancelledError extends Error {
  constructor() {
    super("Final_Broadcast render cancelled");
    this.name = "FinalBroadcastCancelledError";
  }
}

/** Yield to the event loop so a loading state can paint between stages (no-op cost in Node). */
const yieldToEventLoop = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const clock = (): number => (typeof performance !== "undefined" ? performance.now() : 0);

/** The calibration `state` would render with (pure; no render). */
export function finalBroadcastParamsOf(
  state: Readonly<FinalBroadcastState>,
  antenna: AntennaPolicy = MVP_ANTENNA_POLICY,
): FinalBroadcastParams {
  const mapping = mapDialToScaled(state.tuningKhz);
  return {
    tuningKhz: state.tuningKhz,
    onBand: mapping.onBand,
    stationId: mapping.onBand ? mapping.stationId : null,
    rfCentreHz: mapping.centreHz,
    rfBandwidthSetting: state.rfBandwidthSetting,
    antennaGains: antennaGainsFor(antenna, state.antennaAngleDeg ?? 0),
    detectorTauUs: state.detectorTauUs,
    audioLpfCutoffHz: state.audioLpfCutoffHz,
  };
}

function sameParams(a: Readonly<FinalBroadcastParams>, b: Readonly<FinalBroadcastParams>): boolean {
  return (
    a.tuningKhz === b.tuningKhz &&
    a.rfBandwidthSetting === b.rfBandwidthSetting &&
    a.detectorTauUs === b.detectorTauUs &&
    a.audioLpfCutoffHz === b.audioLpfCutoffHz &&
    a.antennaGains.A === b.antennaGains.A &&
    a.antennaGains.B === b.antennaGains.B
  );
}

/**
 * Renders the Final_Broadcast for `message` (the speech modulator: finite, |x| <= 1, at 48 kHz, for
 * example the output of `renderSpeechPrefilter`). Returns `null` when `power` is false (Req 6.3).
 * Throws RangeError for an empty or invalid message, tau outside [20, 2000] us, or a cutoff outside
 * [1200, 6000] Hz, before any heavy work; StageError from the reused stages propagates unchanged;
 * rejects with `FinalBroadcastCancelledError` when `options.signal` is aborted.
 */
export async function renderFinalBroadcast(
  state: Readonly<FinalBroadcastState>,
  message: Float32Array,
  options: FinalBroadcastOptions = {},
): Promise<FinalBroadcastResult | null> {
  const checkCancelled = (): void => {
    if (options.signal?.aborted) throw new FinalBroadcastCancelledError();
  };
  checkCancelled();
  if (!state.power) return null;
  const n = message.length;
  if (n <= HISS_WINDOW_START) throw new RangeError("Final_Broadcast: message is too short");
  for (let i = 0; i < n; i++) {
    const v = message[i];
    if (!Number.isFinite(v) || Math.abs(v) > 1 + 1e-6) {
      throw new RangeError(`Final_Broadcast: message sample ${i} must be finite with |x| <= 1, got ${v}`);
    }
  }
  const tau = STATE_RANGES.detectorTauUs;
  if (!Number.isFinite(state.detectorTauUs) || state.detectorTauUs < tau.min || state.detectorTauUs > tau.max) {
    throw new RangeError(`Final_Broadcast: detectorTauUs must be in [${tau.min}, ${tau.max}], got ${state.detectorTauUs}`);
  }
  const t0 = clock();
  const audioSos = audioLpfSos(state.audioLpfCutoffHz); // validates the cutoff before any heavy work
  const params = finalBroadcastParamsOf(state, options.antenna ?? MVP_ANTENNA_POLICY);
  const rfSos = bpfSosForSetting(params.rfCentreHz, state.rfBandwidthSetting);

  // RF input, as in an rc-mode station render: both stations scaled by their antenna gains plus the
  // seeded noise on-band; the Noise_Source only off-band.
  const [, stationB] = defaultStations();
  if (stationB.modulator.kind !== "tone") throw new RangeError("Final_Broadcast: Station B must be a tone");
  const aC = BROADCAST_CHECK_CARRIER_AMPLITUDE * params.antennaGains.A;
  const bC = stationB.carrierAmplitude * params.antennaGains.B;
  const wA = (2 * Math.PI * FINAL_BROADCAST_CARRIER_HZ) / FS;
  const wB = (2 * Math.PI * stationB.carrierHz) / FS;
  const wT = (2 * Math.PI * stationB.modulator.hz) / FS;
  const reception = options.reception ?? { noiseSigma: NOISE_SIGMA, hissScale: 1 };
  if (!(reception.noiseSigma >= 0) || !(reception.hissScale >= 0)) throw new RangeError("Final_Broadcast: invalid reception condition");
  const rf = generateNoise(n, NOISE_SEED, reception.noiseSigma);
  // Ideal envelope of the tuned station: only sets the fixed hiss level (Req 11.5), never feeds the detector.
  let reference: Float32Array | null = null;
  if (params.onBand) {
    reference = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const envA = aC * (1 + BROADCAST_CHECK_MOD_INDEX * message[i]);
      const envB = bC * (1 + stationB.modIndex * Math.sin(wT * i));
      reference[i] = params.stationId === "A" ? envA : envB;
      rf[i] += envA * Math.sin(wA * i) + envB * Math.sin(wB * i + stationB.carrierPhaseRad);
    }
  }
  assertRfPeakBelowLimit(rf);
  await yieldToEventLoop();
  checkCancelled();

  const bpf = applySosFloat64(rfSos, rf);
  await yieldToEventLoop();
  checkCancelled();

  const stage = runRcStage(bpf, state.detectorTauUs);
  await yieldToEventLoop();
  checkCancelled();

  // Off-band there is no reference envelope and, as in the station render, no hiss.
  const mixed = Float32Array.from(stage.post);
  if (reference !== null) {
    const hiss = generateHissForReference(reference, HISS_SEED, HISS_WINDOW_START, n);
    for (let i = 0; i < n; i++) mixed[i] += hiss[i] * reception.hissScale;
  }
  const pre = normalizeDetectorOutput(mixed, FS);
  await yieldToEventLoop();
  checkCancelled();
  const samples = applySosFloat64(audioSos, pre);

  return {
    samples,
    sampleRate: FS,
    lengthSamples: n,
    durationS: n / FS,
    label: FINAL_BROADCAST_LABEL,
    inputLabel: FINAL_BROADCAST_INPUT_LABEL,
    messageSource: options.messageSource ?? "unspecified",
    params: Object.freeze({ ...params, antennaGains: Object.freeze({ ...params.antennaGains }) }),
    renderMs: clock() - t0,
  };
}

/** Browser-only default message loader (stand-in speech clip, pre-filtered, peak 1). */
export async function loadFinalBroadcastMessage(): Promise<Float32Array> {
  const encoded = await loadSpeechClip();
  const pre = await renderSpeechPrefilter(encoded);
  return pre.modulator.getChannelData(0).slice();
}

export type FinalBroadcastStatus = "idle" | "loading" | "ready" | "error" | "cancelled";

export interface FinalBroadcastPrerender {
  /** Current state. `ready` only after the latest render resolved. */
  status(): FinalBroadcastStatus;
  /**
   * Starts a render with `getState()` of this moment if none is loading or ready (otherwise returns
   * the current promise). Never plays anything. After `cancel()` or an error it starts a new render.
   */
  start(): Promise<FinalBroadcastResult | null>;
  /** Same as `start()`: resolves when the render is done. Begin playback only after it resolves. */
  ready(): Promise<FinalBroadcastResult | null>;
  /** Cancels any render and starts a new one with `getState()` now (use when `isStale()`). */
  restart(): Promise<FinalBroadcastResult | null>;
  /**
   * Cancels the loading render: status `cancelled`, its promise rejects with
   * `FinalBroadcastCancelledError`, and its result is never published. A ready result is dropped too.
   * Idempotent. Call it on power off or when leaving `farewell`.
   */
  cancel(): void;
  /** The result when `status() === "ready"`, else `null`. */
  result(): FinalBroadcastResult | null;
  /**
   * True when a ready result no longer matches `getState()` (tuning, RF setting, Tau, cutoff or
   * antenna gains changed, or power is off). Do not play a stale result; call `restart()`.
   */
  isStale(): boolean;
  /** The failure when `status() === "error"`, else `null`. */
  error(): unknown;
  /** Subscribes to status changes; returns an unsubscribe function. A throwing listener is isolated. */
  subscribe(fn: (status: FinalBroadcastStatus) => void): () => void;
}

export interface FinalBroadcastPrerenderDeps {
  /** Replaces the default stand-in loader (the Nov. 4 sign-off message, |x| <= 1, 48 kHz). */
  loadMessage?: () => Promise<Float32Array>;
  /** Recorded as `messageSource`. Default `FINAL_BROADCAST_STAND_IN_SOURCE` with the default loader, else "custom loader". */
  messageSource?: string;
  /** Default `MVP_ANTENNA_POLICY`. */
  antenna?: AntennaPolicy;
  /** Narrative noise condition passed to every render of this pre-render. */
  reception?: Readonly<ReceptionCondition>;
}

/**
 * Pre-render with a loading state, cancellation and a stale check (Req 6.12, 6.13). `getState` is read
 * when a render starts, so the render uses the live controls of that moment; the Final_Broadcast is
 * never a cached "Task D result". Each render has its own run id: a cancelled or superseded run never
 * publishes its result or its error.
 */
export function createFinalBroadcastPrerender(
  getState: () => Readonly<FinalBroadcastState>,
  deps: FinalBroadcastPrerenderDeps = {},
): FinalBroadcastPrerender {
  const loadMessage = deps.loadMessage ?? loadFinalBroadcastMessage;
  const messageSource =
    deps.messageSource ?? (deps.loadMessage ? "custom loader" : FINAL_BROADCAST_STAND_IN_SOURCE);
  const antenna = deps.antenna ?? MVP_ANTENNA_POLICY;
  let status: FinalBroadcastStatus = "idle";
  let result: FinalBroadcastResult | null = null;
  let error: unknown = null;
  let promise: Promise<FinalBroadcastResult | null> | null = null;
  let controller: AbortController | null = null;
  let runId = 0;
  const listeners = new Set<(s: FinalBroadcastStatus) => void>();
  const setStatus = (s: FinalBroadcastStatus): void => {
    status = s;
    for (const fn of [...listeners]) {
      try {
        fn(s);
      } catch {
        // Isolated on purpose.
      }
    }
  };

  const cancel = (): void => {
    if (controller) controller.abort();
    controller = null;
    promise = null;
    result = null;
    error = null;
    runId++;
    if (status === "loading" || status === "ready") setStatus("cancelled");
  };

  const begin = (): Promise<FinalBroadcastResult | null> => {
    const id = ++runId;
    const ctl = new AbortController();
    controller = ctl;
    result = null;
    error = null;
    setStatus("loading");
    const p = (async () => {
      try {
        const message = await loadMessage();
        if (ctl.signal.aborted) throw new FinalBroadcastCancelledError();
        const r = await renderFinalBroadcast(getState(), message, { antenna, signal: ctl.signal, messageSource, reception: deps.reception });
        if (id !== runId) throw new FinalBroadcastCancelledError();
        result = r;
        controller = null;
        setStatus("ready");
        return r;
      } catch (e) {
        if (id === runId && !(e instanceof FinalBroadcastCancelledError)) {
          error = e;
          controller = null;
          promise = null;
          setStatus("error");
        }
        throw e;
      }
    })();
    promise = p;
    // Avoid an unhandled rejection when nobody awaits a cancelled run.
    p.catch(() => undefined);
    return p;
  };

  const start = (): Promise<FinalBroadcastResult | null> => {
    if (promise && (status === "loading" || status === "ready")) return promise;
    return begin();
  };

  return {
    status: () => status,
    start,
    ready: start,
    restart() {
      cancel();
      return begin();
    },
    cancel,
    result: () => (status === "ready" ? result : null),
    isStale() {
      if (status !== "ready" || result === null) return false;
      const s = getState();
      if (!s.power) return true;
      return !sameParams(result.params, finalBroadcastParamsOf(s, antenna));
    },
    error: () => (status === "error" ? error : null),
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
