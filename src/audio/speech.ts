/**
 * Speech listening test, audio part (task 13.1; Req 5.2, 9.9, 9.10, 9.12-9.14).
 *
 * Render P (prefilter): decode the clip into a 48 kHz context, mix down to
 * mono, 80 Hz 2nd-order Butterworth HPF (removes DC and rumble), 8th-order
 * Butterworth LPF at 1700 Hz (band-limits to the scaled plan's baseband),
 * render, then peak-normalise to max |x| = 1. With m = 0.8 the AM gain
 * A_c (1 + m x) is then at least 0.2 A_c > 0, so there is no over-modulation.
 * The 1.7-2 kHz limit makes speech muffled; that is a known consequence of the
 * scaled frequency plan, not a defect.
 *
 * Lead padding without touching synthesis.ts: the clip source is started at
 * t = SPEECH_LEAD_S (0.1 s) inside Render P, so the rendered modulator buffer
 * already contains 0.1 s of silence, then the speech, then a 0.1 s tail. Render
 * S plays that buffer from t = 0, so the speech starts at 0.1 s, after the
 * 100 ms settling/fade region, and the render length is clip + 0.2 s (Req 9.13).
 *
 * Speech run: Station A carries the speech buffer, Station B keeps its 1400 Hz
 * tone as the interferer. The demodulated output comes only from the receiver
 * (normalised HPF tap). The band-limited reference is never added to it
 * (Req 5.2); it is only exposed as a separate, quieter playback copy.
 */
import {
  CARRIER_A_HZ,
  CARRIER_B_HZ,
  FS,
} from "../config/frequencyPlan";
import {
  designButterworthHighpass,
  designButterworthLowpass,
} from "../dsp/sos";
import { createReceiverState } from "../state/receiverState";
import { StageError, assertFinite, renderOffline, type RenderOptions } from "./offline";
import {
  SILENCE_FLOOR,
  TARGET_PEAK,
  buildSosChain,
  normalizeDetectorOutput,
  renderReceiver,
  type ReceiverTaps,
} from "./receiver";
import { defaultStations, renderSynthesis, type StationConfig } from "./synthesis";

/** Vite serves `public/` at the base URL (`/` locally, `/retro-radio-lab/` on GitHub Pages). */
export const SPEECH_CLIP_URL = `${import.meta.env.BASE_URL}test-audio/speech-test.wav`;
/** Silence before the speech (covers the 100 ms settling/fade region). */
export const SPEECH_LEAD_S = 0.1;
/** Silence after the speech. */
export const SPEECH_TAIL_S = 0.1;
/** Prefilter high-pass: 2nd order, -3 dB at 80 Hz. */
export const SPEECH_HPF_HZ = 80;
export const SPEECH_HPF_ORDER = 2;
/** Prefilter low-pass: 8th order (4 sections), -3 dB at 1700 Hz. */
export const SPEECH_LPF_HZ = 1700;
export const SPEECH_LPF_ORDER = 8;
/**
 * Playback gain of the reference copy: -3 dBFS, equal to the normalised
 * demodulated output (TARGET_PEAK), so |x| <= 1 and the levels match.
 */
export const REFERENCE_PLAYBACK_GAIN = TARGET_PEAK;

/** Text shown on the page when the clip is absent or cannot be decoded. */
export const SPEECH_CLIP_MISSING_MESSAGE = "speech clip not provided";

/** The speech clip is absent, not audio, or not decodable. */
export class SpeechClipMissingError extends StageError {
  constructor(cause?: unknown) {
    super("speech", cause, SPEECH_CLIP_MISSING_MESSAGE);
    this.name = "SpeechClipMissingError";
    this.message = SPEECH_CLIP_MISSING_MESSAGE;
  }
}

/** Structural subset of Response used by loadSpeechClip (lets tests pass stubs). */
export interface ClipResponseLike {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}
export type ClipFetch = (url: string) => Promise<ClipResponseLike>;

/**
 * Fetches the clip bytes. A non-OK response, a network error, a text/*
 * response (Vite serves index.html for unknown paths) or an empty body throw
 * SpeechClipMissingError.
 */
export async function loadSpeechClip(
  fetchFn: ClipFetch = (u) => fetch(u),
  url: string = SPEECH_CLIP_URL,
): Promise<ArrayBuffer> {
  let bytes: ArrayBuffer;
  try {
    const res = await fetchFn(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const type = (res.headers.get("content-type") ?? "").toLowerCase();
    if (type.startsWith("text/")) throw new Error(`unexpected content-type ${type}`);
    bytes = await res.arrayBuffer();
  } catch (e) {
    throw new SpeechClipMissingError(e);
  }
  if (bytes.byteLength === 0) throw new SpeechClipMissingError(new Error("empty response"));
  return bytes;
}

/** Largest absolute sample value (0 for an empty array). */
export function peakAbs(x: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    if (a > peak) peak = a;
  }
  return peak;
}

/**
 * Returns a new array scaled so that max |y| = 1. Shape is unchanged; the
 * input is not modified. Non-finite samples or a silent input throw
 * StageError("speech").
 */
export function peakNormalize(x: Float32Array): Float32Array {
  assertFinite("speech", x);
  const peak = peakAbs(x);
  if (!(peak >= SILENCE_FLOOR)) {
    throw new StageError("speech", undefined, "speech clip is silent");
  }
  const y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) y[i] = x[i] / peak;
  return y;
}

/**
 * Mono downmix by averaging all channels (equal weights). Returns a new array
 * (a copy for a single channel). Channels must be non-empty and equally long.
 */
export function downmixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 0) throw new StageError("speech", undefined, "clip has no channels");
  const n = channels[0].length;
  const out = new Float32Array(n);
  for (const ch of channels) {
    if (ch.length !== n) throw new StageError("speech", undefined, "channel lengths differ");
  }
  const k = channels.length;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let c = 0; c < k; c++) sum += channels[c][i];
    out[i] = sum / k;
  }
  return out;
}

/** Render length in samples: lead + clip + tail (Req 9.13). */
export function speechLengthSamples(clipDurationS: number): number {
  return Math.round((SPEECH_LEAD_S + clipDurationS + SPEECH_TAIL_S) * FS);
}

/** Copy of the (peak 1) reference at -3 dBFS, used only for the reference button. */
export function referencePlaybackSamples(modulator: AudioBuffer): Float32Array {
  const src = modulator.getChannelData(0);
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) out[i] = src[i] * REFERENCE_PLAYBACK_GAIN;
  return out;
}

/** Structural subset of a decoded AudioBuffer. */
export interface DecodedClipLike {
  readonly sampleRate: number;
  readonly length: number;
  readonly numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

export interface SpeechPrefilterOptions extends RenderOptions {
  /** Replaces the default decode step (a 48 kHz offline context's decodeAudioData). */
  decode?: (encoded: ArrayBuffer) => Promise<DecodedClipLike>;
}

export interface SpeechPrefilterResult {
  /** Band-limited, mono, 48 kHz, lead-padded, peak-normalised to max |x| = 1. */
  modulator: AudioBuffer;
  clipDurationS: number;
  lengthSamples: number;
  /** Peak of the rendered prefilter output before normalisation. */
  peakBefore: number;
}

/**
 * Decodes with a one-sample 48 kHz OfflineAudioContext; decodeAudioData
 * resamples to the context rate. Failure is reported as SpeechClipMissingError.
 */
async function defaultDecode(
  encoded: ArrayBuffer,
  options: RenderOptions,
): Promise<DecodedClipLike> {
  const create = options.createContext ?? ((o) => new OfflineAudioContext(o));
  const ctx = create({ numberOfChannels: 1, length: 1, sampleRate: FS });
  return ctx.decodeAudioData(encoded.slice(0));
}

/**
 * Render P (Req 9.10). Errors: undecodable clip -> SpeechClipMissingError;
 * silent clip, non-finite output or render failure -> StageError("speech").
 */
export async function renderSpeechPrefilter(
  encoded: ArrayBuffer,
  options: SpeechPrefilterOptions = {},
): Promise<SpeechPrefilterResult> {
  let decoded: DecodedClipLike;
  try {
    decoded = options.decode
      ? await options.decode(encoded)
      : await defaultDecode(encoded, options);
  } catch (e) {
    throw new SpeechClipMissingError(e);
  }
  if (decoded.sampleRate !== FS) {
    throw new StageError("speech", undefined, `decoded clip is ${decoded.sampleRate} Hz, expected ${FS}`);
  }
  if (decoded.length === 0 || decoded.numberOfChannels < 1) {
    throw new SpeechClipMissingError(new Error("decoded clip is empty"));
  }

  // Mono downmix in TypeScript: exact average of the channels.
  const channels: Float32Array[] = [];
  for (let c = 0; c < decoded.numberOfChannels; c++) channels.push(decoded.getChannelData(c));
  const mono = downmixToMono(channels);
  const clipDurationS = mono.length / FS;
  const lengthSamples = speechLengthSamples(clipDurationS);

  const hpfSos = designButterworthHighpass(FS, SPEECH_HPF_HZ, SPEECH_HPF_ORDER);
  const lpfSos = designButterworthLowpass(FS, SPEECH_LPF_HZ, SPEECH_LPF_ORDER);

  const rendered = await renderOffline(
    "speech",
    { lengthSamples, numberOfChannels: 1 },
    (ctx) => {
      const clip = ctx.createBuffer(1, mono.length, FS);
      clip.getChannelData(0).set(mono);
      const src = ctx.createBufferSource();
      src.buffer = clip;
      const hpf = buildSosChain(ctx, hpfSos);
      const lpf = buildSosChain(ctx, lpfSos);
      src.connect(hpf.input);
      hpf.output.connect(lpf.input);
      lpf.output.connect(ctx.destination);
      // Start at the lead time: the output buffer is zero before 0.1 s.
      src.start(SPEECH_LEAD_S);
    },
    options,
  );

  const data = rendered.getChannelData(0);
  assertFinite("speech", data);
  const peakBefore = peakAbs(data);
  data.set(peakNormalize(data));
  return { modulator: rendered, clipDurationS, lengthSamples, peakBefore };
}

export interface SpeechRunOptions extends RenderOptions {
  /** Pipeline steps, injectable for tests. */
  synthesize?: typeof renderSynthesis;
  receive?: typeof renderReceiver;
  normalize?: (hpf: Float32Array, fs: number) => Float32Array;
}

export interface SpeechRunResult {
  /** Demodulated, normalised receiver output (taps.hpf only). */
  samples: Float32Array;
  lengthSamples: number;
}

/**
 * Speech run (Req 9.12, 9.13): Station A carries the speech buffer, Station B
 * its 1400 Hz tone. The receiver is tuned to `tuning`. The returned samples
 * are exactly the normalised HPF tap; the modulator is never added to them.
 */
export async function runSpeechRun(
  modulator: AudioBuffer,
  tuning: "A" | "B",
  options: SpeechRunOptions = {},
): Promise<SpeechRunResult> {
  const synthesize = options.synthesize ?? renderSynthesis;
  const receive = options.receive ?? renderReceiver;
  const normalize = options.normalize ?? normalizeDetectorOutput;

  const stations: StationConfig[] = defaultStations({
    A: { modulator: { kind: "buffer", buffer: modulator } },
  });
  const rf = await synthesize(stations, modulator.length, options);
  const state = createReceiverState({
    bpfCenterHz: tuning === "A" ? CARRIER_A_HZ : CARRIER_B_HZ,
  });
  const taps: ReceiverTaps = await receive(rf, state.get(), options);
  const samples = normalize(taps.hpf, taps.sampleRate);
  return { samples, lengthSamples: modulator.length };
}
