/**
 * `carrierLossDb` (story-progression-p0 task 13.1; Req 13.2-13.5, 13.7) and the dial tuning error.
 *
 * Pure TypeScript: no DOM, no Web Audio, no import from `src/game-preview/*`.
 *
 * carrierLossDb = 20*log10( (post / pre) / (post / pre at perfect tuning) )
 *   pre  = carrier level in the RF input of the render (`RenderChainOutput.rf`)
 *   post = carrier level in the RF_Filter output of the render (`RenderChainOutput.taps.bpf`)
 * Both levels are Hann-windowed single-bin amplitudes at the station's carrier over the same window as the
 * spectra (16384 samples from sample 4800). The reference ratio is the same measurement on a pure carrier
 * through the same bandwidth setting's filter centred on that carrier (`bpfSosForSetting`, so the
 * effective-bandwidth clamp applies to it exactly as to the render). The filter is a linear system, so
 * `post / pre` is the filter gain at the carrier; antenna gain, the Noise_Source and the other station
 * cancel or fall outside the bin. Sign: 0 = perfect tuning, negative = carrier lost. Not clamped and not
 * assumed monotonic in the dial.
 */
import { ANALYSIS_WINDOW_START, FS } from "../config/frequencyPlan";
import type { TaggedSeries } from "./dataInterface";
import { bpfSosForSetting, rfFilterResponse } from "./rfFilter";
import { applySosFloat64 } from "./snr";
import type { RfBandwidthSetting } from "./state";
import { GUARD_DIAL_KHZ, STATION_WINDOWS, mapDialToScaled } from "./tuningMapper";

/** Window of the carrier level: the same as the Hann spectra of `spectra.ts` (`SPECTRUM_FFT_SIZE`, `SPECTRUM_START_SAMPLE`). */
export const CARRIER_LEVEL_FFT_SIZE = 16384;
export const CARRIER_LEVEL_START_SAMPLE = ANALYSIS_WINDOW_START;

/**
 * Hann-windowed single-bin amplitude of `x` at exactly `freqHz`, over `CARRIER_LEVEL_FFT_SIZE` samples from
 * `CARRIER_LEVEL_START_SAMPLE`: `2 |sum w x e^{-jwn}| / sum w`. A unit-amplitude sine at `freqHz` reads 1.
 * RangeError when `x` is too short.
 */
export function carrierLevel(x: Float32Array, freqHz: number): number {
  const end = CARRIER_LEVEL_START_SAMPLE + CARRIER_LEVEL_FFT_SIZE;
  if (x.length < end) throw new RangeError(`carrierLevel: need at least ${end} samples, got ${x.length}`);
  const n = CARRIER_LEVEL_FFT_SIZE;
  const w = (2 * Math.PI * freqHz) / FS;
  let re = 0;
  let im = 0;
  let sumW = 0;
  for (let i = 0; i < n; i++) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    const v = hann * x[CARRIER_LEVEL_START_SAMPLE + i];
    const phase = w * (CARRIER_LEVEL_START_SAMPLE + i);
    re += v * Math.cos(phase);
    im -= v * Math.sin(phase);
    sumW += hann;
  }
  return (2 * Math.hypot(re, im)) / sumW;
}

const referenceCache = new Map<string, number>();

/**
 * Linear carrier gain `post / pre` of the RF_Filter of `setting` centred on `carrierHz` (perfect tuning),
 * from a real filter run on a pure carrier. Cached per (setting, carrier).
 */
export function perfectTuningCarrierGain(setting: RfBandwidthSetting, carrierHz: number): number {
  const key = `${setting}|${carrierHz}`;
  const hit = referenceCache.get(key);
  if (hit !== undefined) return hit;
  const len = CARRIER_LEVEL_START_SAMPLE + CARRIER_LEVEL_FFT_SIZE;
  const w = (2 * Math.PI * carrierHz) / FS;
  const pure = new Float32Array(len);
  for (let i = 0; i < len; i++) pure[i] = Math.sin(w * i);
  const filtered = applySosFloat64(bpfSosForSetting(carrierHz, setting), pure);
  const gain = carrierLevel(filtered, carrierHz) / carrierLevel(pure, carrierHz);
  referenceCache.set(key, gain);
  return gain;
}

/**
 * `carrierLossDb` from the RF input (`pre`) and the RF_Filter output (`post`) of one render, for the tuned
 * station's `carrierHz` and the render's bandwidth `setting`. `null` when a level or the reference gain is
 * not positive and finite (nothing honest to report), never 0.
 */
export function carrierLossDbFromRender(
  pre: Float32Array,
  post: Float32Array,
  carrierHz: number,
  setting: RfBandwidthSetting,
): number | null {
  const lp = carrierLevel(pre, carrierHz);
  const lq = carrierLevel(post, carrierHz);
  const ref = perfectTuningCarrierGain(setting, carrierHz);
  for (const v of [lp, lq, ref]) if (!Number.isFinite(v) || v <= 0) return null;
  const loss = 20 * Math.log10(lq / lp / ref);
  return Number.isFinite(loss) ? loss : null;
}

/** Stated flatness threshold (dB): a setting is `carrierLossFlat` when its worst in-window loss is above -1 dB. */
export const CARRIER_LOSS_FLAT_THRESHOLD_DB = 1;

/** How much `carrierLossDb` resolution one bandwidth setting gives across the station windows. */
export interface CarrierLossResolution {
  /**
   * Most negative carrier gain, in dB relative to perfect tuning, over every 1 kHz dial position of both
   * windows (<= 0 up to filter-peak offset of a few hundredths of a dB). The same quantity as `carrierLossDb`,
   * evaluated from the analytic filter response instead of a render.
   */
  worstLossDb: number;
  /** `worstLossDb > -CARRIER_LOSS_FLAT_THRESHOLD_DB`: the meter loss barely moves inside a window. */
  carrierLossFlat: boolean;
}

/**
 * Task 13.2 (Req 13.6). Resolution of `carrierLossDb` for `setting`, computed from the real filters
 * (`rfFilterResponse` of `bpfSosForSetting`, with the effective-bandwidth clamp) at the carrier of each
 * window for every on-band dial position, never hard-coded per setting.
 *
 * Tag: `illustrative`. `DataTag` has only `measured` (a render of the current Receiver_State) and
 * `illustrative`; this value comes from the filter design, not from a render, so it is `illustrative`
 * (like `tuningErrorDialKhz`). Unit "dB", axis `null`.
 *
 * `carrierLossFlat: true` means a perfectly tuned and a window-edge-tuned carrier differ by less than
 * 1 dB, so the meter cannot guide the player there; show `tuningOffsetDialKhz` instead (see the direction
 * hint note on `tuningOffsetDialKhz`).
 */
export function carrierLossResolution(setting: RfBandwidthSetting): TaggedSeries<CarrierLossResolution> {
  let worst = 0;
  for (const w of STATION_WINDOWS) {
    const at = new Float64Array([w.carrierHz]);
    const ref = rfFilterResponse(w.carrierHz, setting, at).magDb[0];
    for (let d = w.lowerKhz; d <= w.upperKhz; d++) {
      const centre = mapDialToScaled(d).centreHz;
      const loss = rfFilterResponse(centre, setting, at).magDb[0] - ref;
      if (loss < worst) worst = loss;
    }
  }
  return {
    data: { worstLossDb: worst, carrierLossFlat: worst > -CARRIER_LOSS_FLAT_THRESHOLD_DB },
    tag: "illustrative",
    unit: "dB",
    axis: null,
  };
}

/*
 * Tuning-direction hint note (task 13.2, Req 13.8), for the UI wording:
 * - Sign (OPPOSITE conventions): `tuningOffsetDialKhz` (measured, on-band) = carrier minus filter centre, so
 *   positive = dial BELOW the station, "turn up"; negative = "turn down". `tuningErrorDialKhz` (illustrative,
 *   from the mapping) = dial minus station centre, so positive = dial ABOVE the station, "turn down".
 * - `carrierLossDb` gives magnitude only (<= 0), never direction. Do not infer "up/down" from it.
 * - When `carrierLossResolution(setting).data.carrierLossFlat` is true (WIDE), the meter loss barely changes
 *   inside a window: show the offset (and its direction), not the meter loss.
 * - The guard dial 1085 and every off-band dial is off-band: `tuningOffsetDialKhz` is not a station offset
 *   there. Tell the player to search. A direction may be given only from `tuningErrorDialKhz`, shown as
 *   `illustrative` (the guard counts to Station A, so it reads +5: "above 1080").
 */
// (Note only; the same text is on `RenderResult.tuningOffsetDialKhz` in dataInterface.ts.)

/**
 * Game_Dial kHz, signed: `dialKhz` minus the centre of the nearest station window (1080 or 1090; the guard
 * 1085 and below count to Station A, above to Station B, as in `scaledOffsetHz`). `null` for a non-finite dial.
 */
export function tuningErrorDialKhz(dialKhz: number): number | null {
  if (!Number.isFinite(dialKhz)) return null;
  const w = dialKhz > GUARD_DIAL_KHZ ? STATION_WINDOWS[1] : STATION_WINDOWS[0];
  return dialKhz - w.dialKhz;
}
