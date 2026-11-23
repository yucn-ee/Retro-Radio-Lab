/**
 * Live playback of a recovered 48 kHz AudioBuffer (task 7.1, Req 9.1-9.4, 9.7, 9.8).
 *
 * - One live AudioContext, created lazily on the first play() call (a user
 *   click), never at module load, and created WITHOUT a sampleRate option so
 *   the browser picks the device rate.
 * - The AudioBuffer keeps sampleRate 48000. Web Audio converts the rate
 *   natively when the source feeds the destination. There is no custom
 *   resampler and AudioBuffer.sampleRate is never relabelled.
 * - Graph: AudioBufferSourceNode -> GainNode(outputGain) -> destination.
 * - Overlap policy: play() rejects with PlaybackBusyError while a playback is
 *   active. The page also disables the Play buttons while playing.
 */
import { FS } from "../config/frequencyPlan";
import { ConfigError, StageError, assertFinite } from "./offline";

/** Thrown by play() when another playback is still active. */
export class PlaybackBusyError extends ConfigError {
  constructor() {
    super("playback already in progress");
    this.name = "PlaybackBusyError";
  }
}

/** Structural subset of AudioBuffer used here (lets tests pass stubs). */
export interface PlaybackBufferLike {
  readonly sampleRate: number;
  readonly length: number;
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
}

export type PlaybackBufferFactory = (opts: {
  numberOfChannels: number;
  length: number;
  sampleRate: number;
}) => PlaybackBufferLike;

const defaultBufferFactory: PlaybackBufferFactory = (opts) => new AudioBuffer(opts);

/**
 * Builds a mono 48 kHz buffer from normalised samples. Throws
 * StageError("playback") for non-finite samples, |x| > 1 or empty input.
 */
export function toPlaybackBuffer(
  samples: Float32Array,
  factory: PlaybackBufferFactory = defaultBufferFactory,
): PlaybackBufferLike {
  if (samples.length === 0) {
    throw new StageError("playback", undefined, "empty sample array");
  }
  assertFinite("playback", samples);
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) > 1) {
      throw new StageError("playback", undefined, `|sample| > 1 (${samples[i]}) at index ${i}`);
    }
  }
  const buf = factory({ numberOfChannels: 1, length: samples.length, sampleRate: FS });
  buf.getChannelData(0).set(samples);
  return buf;
}

/** Minimal node/context shapes used by the player (real Web Audio objects satisfy them). */
export interface PlayerSourceNode {
  buffer: unknown;
  onended: ((ev?: unknown) => void) | null;
  connect(dest: unknown): unknown;
  disconnect(): void;
  start(when?: number): void;
}
export interface PlayerGainNode {
  gain: { value: number };
  connect(dest: unknown): unknown;
  disconnect(): void;
}
export interface PlayerContext {
  readonly state: string;
  readonly sampleRate: number;
  readonly destination: unknown;
  resume(): Promise<void>;
  createBufferSource(): PlayerSourceNode;
  createGain(): PlayerGainNode;
}

export interface PlaybackResult {
  label: string;
  audioBufferSampleRate: number;
  audioContextSampleRate: number;
  expectedMs: number;
  measuredMs: number;
}

export interface PlayerOptions {
  /** Called with no arguments (no sampleRate option). Default: `new AudioContext()`. */
  createContext?: () => PlayerContext;
  /** Millisecond clock. Default: `performance.now()`. */
  now?: () => number;
}

export interface Player {
  play(buffer: PlaybackBufferLike, outputGain: number, label: string): Promise<PlaybackResult>;
}

export function createPlayer(options: PlayerOptions = {}): Player {
  const createContext = options.createContext ?? (() => new AudioContext() as unknown as PlayerContext);
  const now = options.now ?? (() => performance.now());
  let ctx: PlayerContext | null = null;
  let busy = false;

  return {
    async play(buffer, outputGain, label) {
      if (busy) throw new PlaybackBusyError();
      if (!Number.isFinite(outputGain) || outputGain < 0 || outputGain > 1) {
        throw new ConfigError(`outputGain must be finite and in [0, 1], got ${outputGain}`);
      }
      if (buffer.sampleRate !== FS) {
        throw new ConfigError(`buffer sampleRate must be ${FS}, got ${buffer.sampleRate}`);
      }
      busy = true;
      let source: PlayerSourceNode | null = null;
      let gain: PlayerGainNode | null = null;
      try {
        if (!ctx) ctx = createContext();
        const c = ctx;
        if (c.state === "suspended") await c.resume();

        source = c.createBufferSource();
        gain = c.createGain();
        source.buffer = buffer;
        gain.gain.value = outputGain;
        source.connect(gain);
        gain.connect(c.destination);

        const expectedMs = buffer.duration * 1000;
        console.info("[playback] start", {
          label,
          audioBufferSampleRate: buffer.sampleRate,
          audioContextSampleRate: c.sampleRate,
          durationExpectedMs: expectedMs,
          outputGain,
        });

        const s = source;
        const g = gain;
        const startedAt = now();
        const ended = new Promise<void>((resolve) => {
          s.onended = () => resolve();
        });
        s.start();
        await ended;
        const result: PlaybackResult = {
          label,
          audioBufferSampleRate: buffer.sampleRate,
          audioContextSampleRate: c.sampleRate,
          expectedMs,
          measuredMs: now() - startedAt,
        };
        console.info("[playback] ended", result);
        s.disconnect();
        g.disconnect();
        return result;
      } catch (e) {
        try {
          source?.disconnect();
          gain?.disconnect();
        } catch {
          // Ignore cleanup errors; the original error is reported.
        }
        throw e instanceof StageError ? e : new StageError("playback", e);
      } finally {
        busy = false;
      }
    },
  };
}
