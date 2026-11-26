/**
 * Station cues (task 7.2; Req 6.5, 6.6, 6.7, 6.8, 6.14).
 *
 * Three looping cues, each built from the real receive chain and each carrying a source label
 * (steering DSP rule 5, `docs/game-design/audio-cue-sheet.md`):
 *
 *   - `rx.whistle.1090`  Station B (1400 Hz tone) demodulated by the receiver tuned to dial 1090.
 *   - `rx.station.id`    Station A carrying speech (Render P pre-filter at 1700 Hz, then the existing
 *                        `runSpeechRun` path), receiver tuned to A. Speech source for now: the M1 test
 *                        clip `public/test-audio/speech-test.wav` ("This is a test of the AM
 *                        receiver ..."). It is NOT the final station-ID line; that Piper line has not
 *                        been produced (out of scope for this task).
 *   - `amb.static.loop`  The seeded Noise_Source through the same receive chain (off-band, noise only).
 *
 * Source labels: the cue buffer is an `AM pipeline render`. Fades, volume and the crossfade between
 * cues are the `playback mix` and never change a DSP buffer. The station-ID input clip is
 * `pre-recorded audio` (recorded in `inputLabel`), but what is played is the rendered output.
 *
 * Loop seam: no sample is altered. `findLoopPoints` picks the loop start and end so that the last and
 * first sample differ by at most `LOOP_DISCONTINUITY_MAX` (0.01) of the peak, preferring points where
 * the slope also continues. For the 1400 Hz tone this selects whole periods near a crest.
 *
 * Playback: `createPlayer` (Milestone 1) plays a buffer once and has no loop, stop or fade, so it
 * cannot hold a looping cue. `createCueController` follows its lazy pattern (no AudioContext at
 * module load, created without a sampleRate option on the first `start()` call, which the page must
 * issue from a user gesture) and reuses `toPlaybackBuffer` and the `PlayerContext` shape.
 *
 * Pure TypeScript apart from the browser-only builders (`buildCue*`); no DOM access at module load,
 * no import from `src/game-preview/*`.
 */
import { renderReceiver, normalizeDetectorOutput } from "../audio/receiver";
import { toPlaybackBuffer, type PlaybackBufferFactory, type PlaybackBufferLike, type PlayerContext, type PlayerGainNode, type PlayerSourceNode } from "../audio/player";
import { ConfigError, StageError, type RenderOptions } from "../audio/offline";
import { loadSpeechClip, renderSpeechPrefilter, runSpeechRun, type SpeechPrefilterOptions } from "../audio/speech";
import { FS } from "../config/frequencyPlan";
import { NOISE_SEED, NOISE_SIGMA, generateNoise } from "./noiseSource";
import { runRenderChain } from "./renderPipeline";
import { createReceiverState, type ReceiverStateData } from "./state";

/** The four source labels of steering DSP rule 5. */
export const CUE_SOURCE_LABELS = [
  "AM pipeline render",
  "pre-generated DSP output",
  "pre-recorded audio",
  "playback mix",
] as const;
export type CueSourceLabel = (typeof CUE_SOURCE_LABELS)[number];

export type CueId = "rx.whistle.1090" | "rx.station.id" | "amb.static.loop";
/** One active cue per channel: `rx` holds the whistle or the station ID, `amb` holds the static. */
export type CueChannel = "rx" | "amb";

export interface CueDefinition {
  readonly id: CueId;
  readonly channel: CueChannel;
  /** What the buffer is. */
  readonly label: CueSourceLabel;
  /** What is applied on top of the buffer at playback (gain and fades only). */
  readonly playbackLabel: "playback mix";
  /** Label of any pre-recorded input that enters the render (station ID speech clip). */
  readonly inputLabel?: "pre-recorded audio";
  readonly description: string;
}

export const CUE_DEFINITIONS: Readonly<Record<CueId, CueDefinition>> = Object.freeze({
  "rx.whistle.1090": {
    id: "rx.whistle.1090",
    channel: "rx",
    label: "AM pipeline render",
    playbackLabel: "playback mix",
    description: "Station B 1400 Hz tone, receiver tuned to dial 1090, looped (1 s render, shorter than the 3-5 s in the cue sheet; a steady tone).",
  },
  "rx.station.id": {
    id: "rx.station.id",
    channel: "rx",
    label: "AM pipeline render",
    playbackLabel: "playback mix",
    inputLabel: "pre-recorded audio",
    description: "Station A carrying the M1 speech test clip (pre-filtered at 1700 Hz), not the final station-ID line.",
  },
  "amb.static.loop": {
    id: "amb.static.loop",
    channel: "amb",
    label: "AM pipeline render",
    playbackLabel: "playback mix",
    description: "Seeded Noise_Source through the receive chain (off-band), looped.",
  },
});

/** Largest allowed |last - first| sample jump, as a fraction of the peak (cue sheet: 0.01). */
export const LOOP_DISCONTINUITY_MAX = 0.01;
/** Output of the receive chain is skipped for this long before a loop may start (settling region). */
export const LOOP_SETTLE_SAMPLES = Math.round(0.1 * FS);
/** Loop start is searched in [settle, settle + this]. */
export const LOOP_START_SEARCH = 255;
/** Static render length (cue sheet: loop 4-8 s). */
export const STATIC_RENDER_SAMPLES = Math.round(4.5 * FS);
export const STATIC_LOOP_MIN_SAMPLES = 4 * FS;
/** Fade at start, stop and switch (seconds). Playback mix. */
export const CUE_FADE_S = 0.05;

export interface LoopPointOptions {
  startMin: number;
  startMax: number;
  endMin: number;
  endMax: number;
  /** Fraction of peak. Default `LOOP_DISCONTINUITY_MAX`. */
  tolerance?: number;
}
export interface LoopPoints {
  /** First sample of the loop (inclusive). */
  start: number;
  /** One past the last sample (exclusive). */
  end: number;
  /** |x[end-1] - x[start]| / peak. */
  discontinuity: number;
}

/** Peak of |x|. */
function peakOf(x: Float32Array): number {
  let p = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    if (a > p) p = a;
  }
  return p;
}

/** |x[last] - x[first]| / peak of the loop; 0 for a silent loop. */
export function loopDiscontinuity(loop: Float32Array): number {
  if (loop.length < 2) return 0;
  const peak = peakOf(loop);
  return peak === 0 ? 0 : Math.abs(loop[loop.length - 1] - loop[0]) / peak;
}

/**
 * Searches `start` in [startMin, startMax] and `end` in [endMin, endMax] for a loop whose seam jump is
 * within the tolerance. Among those, picks the smallest slope mismatch across the seam (so a tone is
 * cut at a crest and a seam looks like an ordinary sample step). Throws StageError("cue") if none exists.
 */
export function findLoopPoints(x: Float32Array, opts: LoopPointOptions): LoopPoints {
  const tol = opts.tolerance ?? LOOP_DISCONTINUITY_MAX;
  const sMin = Math.max(0, Math.floor(opts.startMin));
  const sMax = Math.min(x.length - 2, Math.floor(opts.startMax));
  const eMin = Math.max(sMin + 3, Math.floor(opts.endMin));
  const eMax = Math.min(x.length, Math.floor(opts.endMax));
  if (sMin > sMax || eMin > eMax) throw new StageError("cue", undefined, "empty loop search range");
  const peak = peakOf(x.subarray(sMin, eMax));
  if (peak === 0) throw new StageError("cue", undefined, "silent cue buffer");
  const limit = tol * peak;
  let best: LoopPoints | null = null;
  let bestCost = Infinity;
  for (let s = sMin; s <= sMax; s++) {
    const fwd = x[s + 1] - x[s];
    for (let e = eMin; e <= eMax; e++) {
      const jump = x[s] - x[e - 1];
      if (Math.abs(jump) > limit) continue;
      const back = x[e - 1] - x[e - 2];
      const cost = Math.abs(jump - 0.5 * (back + fwd));
      if (cost < bestCost || (cost === bestCost && best !== null && e > best.end)) {
        bestCost = cost;
        best = { start: s, end: e, discontinuity: Math.abs(jump) / peak };
      }
    }
  }
  if (!best) throw new StageError("cue", undefined, `no loop point within ${tol} of peak`);
  return best;
}

export interface CueData {
  readonly id: CueId;
  readonly channel: CueChannel;
  readonly label: CueSourceLabel;
  readonly playbackLabel: "playback mix";
  readonly inputLabel?: "pre-recorded audio";
  readonly description: string;
  /** Loop samples at 48 kHz, peak <= 1. A copy; the rendered input is untouched. */
  readonly samples: Float32Array;
  readonly loopDiscontinuity: number;
}

/**
 * Pure: cuts the loop out of a rendered buffer and attaches the cue's labels.
 * `rendered` is never modified. `settle` samples at the head are not used as a loop start.
 */
export function makeLoopCue(
  id: CueId,
  rendered: Float32Array,
  opts: { settle?: number; minLoopSamples?: number } = {},
): CueData {
  const def = CUE_DEFINITIONS[id];
  const settle = opts.settle ?? LOOP_SETTLE_SAMPLES;
  const minLen = opts.minLoopSamples ?? Math.floor(rendered.length / 2);
  const pts = findLoopPoints(rendered, {
    startMin: settle,
    startMax: settle + LOOP_START_SEARCH,
    // Loop length end - start >= minLen for every start in the search window.
    endMin: settle + LOOP_START_SEARCH + minLen,
    endMax: rendered.length,
  });
  const samples = rendered.slice(pts.start, pts.end);
  return {
    id,
    channel: def.channel,
    label: def.label,
    playbackLabel: def.playbackLabel,
    ...(def.inputLabel ? { inputLabel: def.inputLabel } : {}),
    description: def.description,
    samples,
    loopDiscontinuity: loopDiscontinuity(samples),
  };
}

// ---------------------------------------------------------------------------------------------
// Browser-only builders (OfflineAudioContext). Run after the first user gesture, or earlier: they
// create no live AudioContext.
// ---------------------------------------------------------------------------------------------

/** `rx.whistle.1090`: the receive chain tuned to dial 1090 (Station B). */
export async function buildWhistleCue(options?: RenderOptions): Promise<CueData> {
  const state: Readonly<ReceiverStateData> = createReceiverState({
    power: true,
    tuningKhz: 1090,
    rfBandwidthSetting: "medium",
  }).get();
  const out = await runRenderChain(state, options);
  if (!out) throw new StageError("cue", undefined, "render returned nothing");
  return makeLoopCue("rx.whistle.1090", out.normalized);
}

/** `amb.static.loop`: seeded noise through the Milestone 1 receiver (off-band dial). */
export async function buildStaticCue(options?: RenderOptions): Promise<CueData> {
  const state = createReceiverState({ power: true, tuningKhz: 820, rfBandwidthSetting: "medium" }).get();
  const noise = generateNoise(STATIC_RENDER_SAMPLES, NOISE_SEED, NOISE_SIGMA);
  const rf = toPlaybackBuffer(noise) as unknown as AudioBuffer;
  const taps = await renderReceiver(rf, state, options);
  const normalized = normalizeDetectorOutput(taps.hpf, taps.sampleRate);
  return makeLoopCue("amb.static.loop", normalized, { minLoopSamples: STATIC_LOOP_MIN_SAMPLES });
}

/**
 * `rx.station.id`: the existing speech path (loadSpeechClip, renderSpeechPrefilter at 1700 Hz,
 * runSpeechRun tuned to A) on the M1 test clip. The loop starts at sample 0: the prefilter render
 * already begins with 0.1 s of silence.
 */
export async function buildStationIdCue(
  options: SpeechPrefilterOptions = {},
  fetchClip: typeof loadSpeechClip = loadSpeechClip,
): Promise<CueData> {
  const encoded = await fetchClip();
  const pre = await renderSpeechPrefilter(encoded, options);
  const run = await runSpeechRun(pre.modulator, "A", options);
  return makeLoopCue("rx.station.id", run.samples, {
    settle: 0,
    // End inside the trailing silence (0.1 s render tail + the clip's own 0.26 s) so no speech is cut.
    minLoopSamples: run.samples.length - Math.round(0.25 * FS),
  });
}

// ---------------------------------------------------------------------------------------------
// Playback controller (playback mix only)
// ---------------------------------------------------------------------------------------------

export interface CueGainParam {
  value: number;
  cancelScheduledValues(t: number): void;
  setValueAtTime(v: number, t: number): void;
  linearRampToValueAtTime(v: number, t: number): void;
}
export interface CueSourceNode extends PlayerSourceNode {
  loop: boolean;
  stop(when?: number): void;
}
export interface CueGainNode extends Omit<PlayerGainNode, "gain"> {
  gain: CueGainParam;
}
export interface CueContext extends Omit<PlayerContext, "createBufferSource" | "createGain"> {
  readonly currentTime: number;
  createBufferSource(): CueSourceNode;
  createGain(): CueGainNode;
}

export interface CueControllerOptions {
  /** Called with no arguments (no sampleRate option). Default: `new AudioContext()`. */
  createContext?: () => CueContext;
  fadeS?: number;
  /** Default: `new AudioBuffer(...)` through `toPlaybackBuffer`. Tests pass a stub. */
  bufferFactory?: PlaybackBufferFactory;
}

export interface CueController {
  /**
   * Starts `cue` looping on its channel at `gain` (playback gain in [0, 1]). Call from a user gesture.
   * The cue already playing on that channel fades out and stops (never stacks); the same cue only
   * has its gain updated. Resolves once the cue is scheduled.
   */
  start(cue: CueData, gain: number): Promise<void>;
  /** Fades the channel's cue out and stops it. */
  stop(channel: CueChannel): void;
  stopAll(): void;
  /** Currently active cue id per channel. */
  active(channel: CueChannel): CueId | null;
  /** True once a live AudioContext exists. */
  readonly contextCreated: boolean;
}

interface ActiveCue {
  id: CueId;
  source: CueSourceNode;
  gain: CueGainNode;
}

export function createCueController(options: CueControllerOptions = {}): CueController {
  const createContext = options.createContext ?? (() => new AudioContext() as unknown as CueContext);
  const fadeS = options.fadeS ?? CUE_FADE_S;
  let ctx: CueContext | null = null;
  const current = new Map<CueChannel, ActiveCue>();
  const tokens = new Map<CueChannel, number>();

  const checkGain = (g: number): void => {
    if (!Number.isFinite(g) || g < 0 || g > 1) throw new ConfigError(`cue gain must be finite and in [0, 1], got ${g}`);
  };

  const fadeOutAndStop = (c: CueContext, a: ActiveCue): void => {
    const t = c.currentTime;
    a.gain.gain.cancelScheduledValues(t);
    a.gain.gain.setValueAtTime(a.gain.gain.value, t);
    a.gain.gain.linearRampToValueAtTime(0, t + fadeS);
    a.source.onended = () => {
      try {
        a.source.disconnect();
        a.gain.disconnect();
      } catch {
        // already disconnected
      }
    };
    a.source.stop(t + fadeS);
  };

  const stop = (channel: CueChannel): void => {
    tokens.set(channel, (tokens.get(channel) ?? 0) + 1);
    const a = current.get(channel);
    if (!a || !ctx) return;
    fadeOutAndStop(ctx, a);
    current.delete(channel);
  };

  return {
    get contextCreated() {
      return ctx !== null;
    },
    active: (channel) => current.get(channel)?.id ?? null,
    async start(cue, gain) {
      checkGain(gain);
      if (cue.samples.length === 0) throw new ConfigError("empty cue buffer");
      const token = (tokens.get(cue.channel) ?? 0) + 1;
      tokens.set(cue.channel, token);
      if (!ctx) ctx = createContext();
      const c = ctx;
      if (c.state === "suspended") await c.resume();
      if (tokens.get(cue.channel) !== token) return; // superseded by a later start/stop

      const existing = current.get(cue.channel);
      if (existing && existing.id === cue.id) {
        const t = c.currentTime;
        existing.gain.gain.cancelScheduledValues(t);
        existing.gain.gain.setValueAtTime(existing.gain.gain.value, t);
        existing.gain.gain.linearRampToValueAtTime(gain, t + fadeS);
        return;
      }
      if (existing) {
        fadeOutAndStop(c, existing);
        current.delete(cue.channel);
      }

      const buffer: PlaybackBufferLike = toPlaybackBuffer(cue.samples, options.bufferFactory);
      const source = c.createBufferSource();
      const g = c.createGain();
      source.buffer = buffer;
      source.loop = true;
      g.gain.setValueAtTime(0, c.currentTime);
      g.gain.linearRampToValueAtTime(gain, c.currentTime + fadeS);
      source.connect(g);
      g.connect(c.destination);
      source.start();
      current.set(cue.channel, { id: cue.id, source, gain: g });
    },
    stop,
    stopAll() {
      stop("rx");
      stop("amb");
    },
  };
}
