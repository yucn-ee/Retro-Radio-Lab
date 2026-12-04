/**
 * Service_Test_Signal and Broadcast_Check_Clip (task 13.3; Req 10.6, 10.7, 10.17, 3.7).
 *
 * Service_Test_Signal: Station A carrier (8000 Hz), 1200 Hz tone, m 0.6, A_c 0.25. The service
 * signal comes from the existing synthesis stage (`renderSynthesis`); there is no signal generator.
 *
 * Broadcast_Check_Clip: at most 5 s of Station A at m 0.8 carrying the pre-filtered speech
 * (`renderSpeechPrefilter`, 1700 Hz limit, peak 1). Source label: `pre-recorded audio` input
 * through the AM pipeline.
 *
 * The clip is built from the M1 speech test clip `public/test-audio/speech-test.wav` (Piper TTS,
 * see its SOURCE.md). It is a fixed check signal for Task D/E, not the Nov. 4 broadcast, and is
 * loaded from Vite's base URL (`SPEECH_CLIP_URL`) so it also works under the GitHub Pages sub-path.
 *
 * Pure (Node-testable): config, `buildBroadcastCheckClipFromMessage`. Browser-only:
 * `buildBroadcastCheckClip` (decodes the WAV through the existing speech path).
 * No import from `src/game-preview/*`.
 */
import { FS } from "../config/frequencyPlan";
import { defaultStations, type StationConfig } from "../audio/synthesis";
import {
  SpeechClipMissingError,
  loadSpeechClip,
  renderSpeechPrefilter,
  type SpeechPrefilterOptions,
} from "../audio/speech";

export const SERVICE_SIGNAL = Object.freeze({
  carrierHz: 8000,
  toneHz: 1200,
  modIndex: 0.6,
  carrierAmplitude: 0.25,
} as const);

/** Station A only; Station B disabled. Carrier phase 0 (the game's carrier phase). */
export function serviceStationConfig(): StationConfig {
  const [a] = defaultStations({
    A: {
      carrierHz: SERVICE_SIGNAL.carrierHz,
      carrierPhaseRad: 0,
      carrierAmplitude: SERVICE_SIGNAL.carrierAmplitude,
      modIndex: SERVICE_SIGNAL.modIndex,
      modulator: { kind: "tone", hz: SERVICE_SIGNAL.toneHz },
    },
  });
  return a;
}

/** Longest Broadcast_Check_Clip, seconds. */
export const BROADCAST_CHECK_CLIP_MAX_S = 5;
export const BROADCAST_CHECK_CLIP_MAX_SAMPLES = BROADCAST_CHECK_CLIP_MAX_S * FS;
/** Modulation index of the broadcast check (Station A, m 0.8). */
export const BROADCAST_CHECK_MOD_INDEX = 0.8;
export const BROADCAST_CHECK_CARRIER_HZ = 8000;
export const BROADCAST_CHECK_CARRIER_AMPLITUDE = 0.25;
/** Reason published when the clip is missing (Task D and E stay NOT_YET). */
export const BROADCAST_UNAVAILABLE_REASON = "taskD.broadcastUnavailable";

export interface BroadcastCheckClip {
  /** RF samples: A_c (1 + m x[n]) sin(2 pi fc n / FS). */
  readonly rf: Float32Array;
  /** Envelope A_c (1 + m x[n]), the detector reference. */
  readonly envelope: Float32Array;
  /** The (possibly truncated) message x, |x| <= 1. */
  readonly message: Float32Array;
  readonly carrierHz: number;
  readonly carrierAmplitude: number;
  readonly modIndex: number;
  /** Honest source description of the speech. */
  readonly source: "stand-in: M1 speech test clip (Final_Broadcast not yet produced)" | "caller-supplied message";
}

/**
 * Pure: AM-modulates `message` (peak-normalised, |x| <= 1; the speech pre-filter output) at
 * m 0.8 on the Station A carrier, truncated to 5 s. Throws RangeError for an empty or non-finite
 * message or one exceeding |x| = 1 (beyond rounding).
 */
export function buildBroadcastCheckClipFromMessage(
  message: Float32Array,
  source: BroadcastCheckClip["source"] = "caller-supplied message",
): BroadcastCheckClip {
  if (message.length === 0) throw new RangeError("Broadcast_Check_Clip: empty message");
  const n = Math.min(message.length, BROADCAST_CHECK_CLIP_MAX_SAMPLES);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = message[i];
    if (!Number.isFinite(v) || Math.abs(v) > 1 + 1e-6) {
      throw new RangeError(`Broadcast_Check_Clip: message sample ${i} must be finite with |x| <= 1, got ${v}`);
    }
    x[i] = v;
  }
  const rf = new Float32Array(n);
  const envelope = new Float32Array(n);
  const w = (2 * Math.PI * BROADCAST_CHECK_CARRIER_HZ) / FS;
  for (let i = 0; i < n; i++) {
    const env = BROADCAST_CHECK_CARRIER_AMPLITUDE * (1 + BROADCAST_CHECK_MOD_INDEX * x[i]);
    envelope[i] = env;
    rf[i] = env * Math.sin(w * i);
  }
  return {
    rf,
    envelope,
    message: x,
    carrierHz: BROADCAST_CHECK_CARRIER_HZ,
    carrierAmplitude: BROADCAST_CHECK_CARRIER_AMPLITUDE,
    modIndex: BROADCAST_CHECK_MOD_INDEX,
    source,
  };
}

/**
 * Browser-only: loads and pre-filters the stand-in speech clip and builds the check clip.
 * Throws SpeechClipMissingError when the clip is absent or undecodable (no fabricated metric).
 */
export async function buildBroadcastCheckClip(
  options: SpeechPrefilterOptions = {},
  fetchClip: typeof loadSpeechClip = loadSpeechClip,
): Promise<BroadcastCheckClip> {
  const encoded = await fetchClip();
  const pre = await renderSpeechPrefilter(encoded, options);
  return buildBroadcastCheckClipFromMessage(
    pre.modulator.getChannelData(0),
    "stand-in: M1 speech test clip (Final_Broadcast not yet produced)",
  );
}

export type BroadcastCheckResult =
  | { readonly available: true; readonly clip: BroadcastCheckClip }
  | { readonly available: false; readonly reason: typeof BROADCAST_UNAVAILABLE_REASON };

/**
 * Like `buildBroadcastCheckClip`, but a missing clip becomes `{ available: false }` with the
 * `taskD.broadcastUnavailable` reason, so the evaluator keeps Task D NOT_YET. Other errors rethrow.
 */
export async function tryBuildBroadcastCheckClip(
  options: SpeechPrefilterOptions = {},
  fetchClip: typeof loadSpeechClip = loadSpeechClip,
): Promise<BroadcastCheckResult> {
  try {
    return { available: true, clip: await buildBroadcastCheckClip(options, fetchClip) };
  } catch (e) {
    if (e instanceof SpeechClipMissingError) return { available: false, reason: BROADCAST_UNAVAILABLE_REASON };
    throw e;
  }
}
