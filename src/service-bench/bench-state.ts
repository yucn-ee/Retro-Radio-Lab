import { STATE_RANGES, type ReceiverStateData } from "../receiver";
import type { MeasurementPublication } from "./measurement-feed";

export const rotaryLimits = {
  antennaAngleDeg: { min: STATE_RANGES.antennaAngleDeg.min, max: STATE_RANGES.antennaAngleDeg.maxExclusive - 1, step: 1 },
  detectorTauUs: { ...STATE_RANGES.detectorTauUs, step: 1 },
  audioLpfCutoffHz: { ...STATE_RANGES.audioLpfCutoffHz, step: 100 },
} as const;

export type RotaryParameter = keyof typeof rotaryLimits;
const antennaPeriod = STATE_RANGES.antennaAngleDeg.maxExclusive;
const { min: minTau, max: maxTau } = rotaryLimits.detectorTauUs;

export const antennaScale = {
  wraps: true,
  toFraction: (degrees: number) => degrees / antennaPeriod,
  fromFraction: (fraction: number) => fraction * antennaPeriod,
};

export const detectorScale = {
  toFraction: (tauUs: number) => Math.log(tauUs / minTau) / Math.log(maxTau / minTau),
  fromFraction: (fraction: number) => minTau * (maxTau / minTau) ** fraction,
};

export function wrapAntennaAngle(value: number) {
  const snapped = Math.round(value);
  return ((snapped % antennaPeriod) + antennaPeriod) % antennaPeriod;
}

type RFSettings = Pick<ReceiverStateData, "tuningKhz" | "rfBandwidthSetting">;

export function sameRFSettings(a: RFSettings, b: RFSettings) {
  return a.tuningKhz === b.tuningKhz && a.rfBandwidthSetting === b.rfBandwidthSetting;
}

export function toggleHold(held: MeasurementPublication | null, published: MeasurementPublication | null) {
  return held ? null : published;
}
