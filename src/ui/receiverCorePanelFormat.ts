/**
 * Pure helpers for the Receiver_Core section of the test page (task 8.4). No DOM, no Web Audio,
 * so they run in Node tests.
 */
import { ConfigError, StageError } from "../audio/offline";
import type { DetectorMetrics, TaggedSeries } from "../receiver/dataInterface";
import { RC_TAU_MAX_US, RC_TAU_MIN_US } from "../receiver/rcDetector";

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

/** Tau slider: log scale, position 0..1000 maps to 20..2000 us (`20 * 100^(pos/1000)`). */
export const TAU_SLIDER_MAX = 1000;
export function tauFromSlider(pos: number): number {
  const p = Math.min(TAU_SLIDER_MAX, Math.max(0, pos));
  return Math.round(RC_TAU_MIN_US * (RC_TAU_MAX_US / RC_TAU_MIN_US) ** (p / TAU_SLIDER_MAX) * 10) / 10;
}
export function sliderFromTau(tauUs: number): number {
  const t = Math.min(RC_TAU_MAX_US, Math.max(RC_TAU_MIN_US, tauUs));
  return Math.round((TAU_SLIDER_MAX * Math.log(t / RC_TAU_MIN_US)) / Math.log(RC_TAU_MAX_US / RC_TAU_MIN_US));
}

/**
 * Task D wording (Req 10.8): the raw numbers are display only; the judged numbers are the ones after
 * the Detector_Chain. Returns one text line per group; `null` metrics give an honest "not available".
 */
export function describeDetectorMetrics(
  metrics: TaggedSeries<DetectorMetrics> | null,
  detectorMode: "ideal" | "rc",
): { raw: string; judged: string; broadcast: string } {
  if (metrics === null) {
    const why = detectorMode === "ideal" ? "detector mode is ideal" : "off-band, or broadcast check clip unavailable";
    return { raw: `Detector metrics: n/a (${why})`, judged: "", broadcast: "" };
  }
  const m = metrics.data;
  const tag = `[${metrics.tag}]`;
  return {
    raw: `Raw (display only) ${tag}: ripple ratio ${m.rippleRaw.toFixed(2)}, tracking error ${m.trackingErrorRaw.toFixed(3)}`,
    judged:
      `Judged, after audio filter ${tag}: tracking error ${m.trackingErrorPost.toFixed(4)} (pass <= 0.08), ` +
      `efficiency eta ${m.efficiency.toFixed(3)} (pass >= 0.708)`,
    broadcast:
      `Broadcast check ${tag}, Detector_Chain only${m.broadcastIncludesAudioLpf ? " + Audio_LPF" : ""}: ` +
      `tracking error ${m.broadcastTrackingErrorPost.toFixed(4)} (pass <= 0.10), eta ${m.broadcastEfficiency.toFixed(3)} (pass >= 0.708)`,
  };
}

/** Min and max of a series, widened to a minimum span so a flat trace still draws. */
export function seriesRange(values: ArrayLike<number>, minSpan = 1e-6): { min: number; max: number } {
  let mn = Infinity;
  let mx = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  if (!Number.isFinite(mn) || !Number.isFinite(mx)) return { min: -minSpan / 2, max: minSpan / 2 };
  if (mx - mn < minSpan) {
    const c = (mx + mn) / 2;
    return { min: c - minSpan / 2, max: c + minSpan / 2 };
  }
  return { min: mn, max: mx };
}

/** Maps a time series to canvas points over a shared y range (x linear over the sample index). */
export function timeSeriesToPoints(
  values: ArrayLike<number>,
  plot: Plot2D,
  range: { min: number; max: number },
): Array<[number, number]> {
  const n = values.length;
  if (!(range.max > range.min)) throw new RangeError("timeSeriesToPoints: range.max must exceed range.min");
  const out: Array<[number, number]> = [];
  for (let k = 0; k < n; k++) {
    const level = Math.max(range.min, Math.min(range.max, values[k]));
    const frac = (level - range.min) / (range.max - range.min);
    out.push([plot.x + (n > 1 ? (k / (n - 1)) * plot.width : 0), plot.y + plot.height - frac * plot.height]);
  }
  return out;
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
