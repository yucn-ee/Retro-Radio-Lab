/**
 * Pure helpers for the Receiver_Core section of the test page (task 8.4). No DOM, no Web Audio,
 * so they run in Node tests.
 */
import { ConfigError, StageError } from "../audio/offline";
import type { TaggedSeries } from "../receiver/dataInterface";

/** Axis labels shown under the plots. The scaled plan and the dial reading stay distinct. */
export const SPECTRUM_X_LABEL = "Simulated RF (scaled Hz)";
export const DIAL_LABEL = "Dial kHz";

/** Text of the input box to a number; empty or non-numeric text gives NaN (state rejects it). */
export function parseDialText(text: string): number {
  const t = text.trim();
  return t === "" ? Number.NaN : Number(t);
}

/** "label [tag] (unit) x-axis: axis label"; the tag is always shown next to the series name. */
export function seriesCaption(name: string, series: Pick<TaggedSeries<unknown>, "tag" | "unit" | "axis">): string {
  const axis = series.axis ? ` x-axis: ${series.axis.label}` : "";
  return `${name} [${series.tag}] (${series.unit})${axis}`;
}

/** One status line: generation and stale flag. */
export function renderStatusText(generation: number | null, stale: boolean | null): string {
  if (generation === null || stale === null) return "No render yet";
  return `render generation ${generation}, stale: ${stale ? "yes (previous result kept)" : "no"}`;
}

/** Message for any error thrown by a render or a cue build. StageError names its stage. */
export function describeError(err: unknown): string {
  // StageError.message already reads `Stage "<stage>" failed: <reason>`.
  if (err instanceof StageError) return `StageError: ${err.message}`;
  if (err instanceof ConfigError) return `ConfigError: ${err.message}`;
  if (err instanceof RangeError) return `RangeError: ${err.message}`;
  return `Error: ${err instanceof Error ? err.message : String(err)}`;
}

/**
 * Playback gain handed to the cue controller: the volume control only, and 0 while the radio is off.
 * It never touches receiver DSP.
 */
export function cuePlaybackGain(volume: number, power: boolean): number {
  if (!power || !Number.isFinite(volume)) return 0;
  return Math.min(1, Math.max(0, volume));
}

export interface Plot2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Maps a series to canvas points: x linear over [0, maxHz], y linear over [floorDb, 0] (values are
 * clamped; -Infinity lies at the floor). Plain arrays in, plain points out.
 */
export function seriesToPoints(
  freqHz: ArrayLike<number>,
  db: ArrayLike<number>,
  plot: Plot2D,
  maxHz: number,
  floorDb: number,
): Array<[number, number]> {
  if (!(maxHz > 0) || !(floorDb < 0)) throw new RangeError("maxHz must be > 0 and floorDb < 0");
  const n = Math.min(freqHz.length, db.length);
  const out: Array<[number, number]> = [];
  for (let k = 0; k < n; k++) {
    const level = Math.max(floorDb, Math.min(0, db[k]));
    out.push([plot.x + (freqHz[k] / maxHz) * plot.width, plot.y - (level / -floorDb) * plot.height]);
  }
  return out;
}
