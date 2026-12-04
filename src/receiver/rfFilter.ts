/**
 * RF_Filter set (Req 5): WIDE / MEDIUM / NARROW real Butterworth band-passes on the scaled
 * 48 kHz plan, with the boundary (clamping) policy of Technical_Review §6a.
 *
 * Pure TypeScript: no DOM, no Web Audio, no import from `src/game-preview/*`.
 * Frequencies are scaled simulation Hz, not real RF frequencies.
 */
import { FS, NYQUIST_HZ, bpfEdgesHz } from "../config/frequencyPlan";
import { designButterworthBandpass, sosResponse, type Sos } from "../dsp/sos";
import type { RfBandwidthSetting } from "./state";

/** Nominal -3 dB bandwidth (Hz) and Butterworth band-pass section count per setting. */
export const RF_FILTER_TABLE: Readonly<Record<RfBandwidthSetting, { bandwidthHz: number; sections: number }>> =
  Object.freeze({
    wide: Object.freeze({ bandwidthHz: 14000, sections: 3 }),
    medium: Object.freeze({ bandwidthHz: 5000, sections: 4 }),
    narrow: Object.freeze({ bandwidthHz: 3000, sections: 4 }),
  });

/** Every filter edge stays at least this far from 0 Hz and from Nyquist. */
export const EDGE_MARGIN_HZ = 500;

/**
 * Effective bandwidth at a centre: the nominal bandwidth, reduced where needed so the lower edge
 * stays >= EDGE_MARGIN_HZ and the upper edge stays <= NYQUIST_HZ - EDGE_MARGIN_HZ.
 */
export function effectiveBandwidthHz(centreHz: number, nominalBandwidthHz: number): number {
  return Math.min(
    nominalBandwidthHz,
    2 * (centreHz - EDGE_MARGIN_HZ),
    2 * (NYQUIST_HZ - EDGE_MARGIN_HZ - centreHz),
  );
}

/** Effective bandwidth and sections of a setting at a centre. */
export function rfFilterParams(
  centreHz: number,
  setting: RfBandwidthSetting,
): { bandwidthHz: number; sections: number } {
  const rf = RF_FILTER_TABLE[setting];
  return { bandwidthHz: effectiveBandwidthHz(centreHz, rf.bandwidthHz), sections: rf.sections };
}

/** Band-pass SOS designed from the EFFECTIVE bandwidth, so the design never receives an illegal edge pair. */
export function bpfSosForSetting(centreHz: number, setting: RfBandwidthSetting): Sos {
  const { bandwidthHz, sections } = rfFilterParams(centreHz, setting);
  const [f1, f2] = bpfEdgesHz(centreHz, bandwidthHz);
  return designButterworthBandpass(FS, f1, f2, sections);
}

/** Analytic magnitude response (dB) of a setting at a centre, at `freqsHz` (scaled Hz). */
export function rfFilterResponse(
  centreHz: number,
  setting: RfBandwidthSetting,
  freqsHz: Float64Array,
): { freqHz: Float64Array; magDb: Float64Array } {
  const { magDb } = sosResponse(bpfSosForSetting(centreHz, setting), FS, freqsHz);
  return { freqHz: freqsHz, magDb };
}
