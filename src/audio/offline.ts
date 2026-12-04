/**
 * Offline rendering helpers: error types, finite-sample check and a thin
 * OfflineAudioContext wrapper (Req 1.3, 10.1, 10.4, 10.5, 10.8).
 */
import { FS } from "../config/frequencyPlan";

/** A render or DSP stage failed. The original error is kept in `cause`. */
export class StageError extends Error {
  readonly stage: string;
  override readonly cause?: unknown;

  constructor(stage: string, cause?: unknown, detail?: string) {
    const reason =
      detail ?? (cause instanceof Error ? cause.message : cause !== undefined ? String(cause) : "");
    super(`Stage "${stage}" failed${reason ? `: ${reason}` : ""}`, { cause });
    this.name = "StageError";
    this.stage = stage;
    this.cause = cause;
  }
}

/** Invalid configuration, detected before any render starts. */
export class ConfigError extends Error {
  constructor(message?: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/** Throws StageError(stage) on the first NaN or +/-Infinity sample. */
export function assertFinite(stage: string, buf: Float32Array): void {
  for (let i = 0; i < buf.length; i++) {
    if (!Number.isFinite(buf[i])) {
      throw new StageError(stage, undefined, `non-finite sample ${buf[i]} at index ${i}`);
    }
  }
}

/**
 * Render configuration. The sample rate is fixed to FS (48 kHz) and is
 * deliberately not configurable by callers.
 */
export interface RenderConfig {
  lengthSamples: number;
  /** Defaults to 1. */
  numberOfChannels?: number;
}

/** Minimal structural type of the context: build functions use the real API. */
export type OfflineContextLike = OfflineAudioContext;

export interface RenderOptions {
  /** Context factory; defaults to `new OfflineAudioContext(opts)`, resolved at call time. */
  createContext?: (opts: OfflineAudioContextOptions) => OfflineContextLike;
}

function wrap(stage: string, e: unknown): StageError {
  return e instanceof StageError && e.stage === stage ? e : new StageError(stage, e);
}

/**
 * Creates an OfflineAudioContext at 48 kHz, lets `build` construct the graph,
 * awaits startRendering() and returns the rendered buffer.
 *
 * - Invalid `config` throws ConfigError (not wrapped), before any context exists.
 * - Errors thrown by `build` or by startRendering(), and a result with an
 *   unexpected sample rate or length, become StageError(stage) with `cause`
 *   preserved. A StageError for the same stage is rethrown as is.
 */
export async function renderOffline(
  stage: string,
  config: RenderConfig,
  build: (ctx: OfflineAudioContext) => void | Promise<void>,
  options: RenderOptions = {},
): Promise<AudioBuffer> {
  const { lengthSamples } = config;
  const numberOfChannels = config.numberOfChannels ?? 1;
  if (!Number.isInteger(lengthSamples) || lengthSamples <= 0) {
    throw new ConfigError(`lengthSamples must be a positive integer, got ${lengthSamples}`);
  }
  if (!Number.isInteger(numberOfChannels) || numberOfChannels < 1) {
    throw new ConfigError(`numberOfChannels must be an integer >= 1, got ${numberOfChannels}`);
  }

  const create = options.createContext ?? ((o) => new OfflineAudioContext(o));
  try {
    const ctx = create({ numberOfChannels, length: lengthSamples, sampleRate: FS });
    await build(ctx);
    const out = await ctx.startRendering();
    if (out.sampleRate !== FS || out.length !== lengthSamples) {
      throw new StageError(
        stage,
        undefined,
        `unexpected buffer: ${out.sampleRate} Hz, ${out.length} samples (expected ${FS} Hz, ${lengthSamples})`,
      );
    }
    return out;
  } catch (e) {
    throw wrap(stage, e);
  }
}
