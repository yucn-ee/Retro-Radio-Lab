import { STATE_RANGES, type ReceiverStateData } from "../receiver";
import type { MeasurementPublication } from "./measurement-feed";

export const rotaryLimits = {
  detectorTauUs: { ...STATE_RANGES.detectorTauUs, step: 1 },
  audioLpfCutoffHz: { ...STATE_RANGES.audioLpfCutoffHz, step: 100 },
} as const;

export type RotaryParameter = keyof typeof rotaryLimits;
const { min: minTau, max: maxTau } = rotaryLimits.detectorTauUs;

export const detectorScale = {
  toFraction: (tauUs: number) => Math.log(tauUs / minTau) / Math.log(maxTau / minTau),
  fromFraction: (fraction: number) => minTau * (maxTau / minTau) ** fraction,
};

type RFSettings = Pick<ReceiverStateData, "tuningKhz" | "rfBandwidthSetting">;

export function sameRFSettings(a: RFSettings, b: RFSettings) {
  return a.tuningKhz === b.tuningKhz && a.rfBandwidthSetting === b.rfBandwidthSetting;
}

export function toggleHold(held: MeasurementPublication | null, published: MeasurementPublication | null) {
  return held ? null : published;
}

export function sameReceiverSettings(a: Readonly<ReceiverStateData>, b: Readonly<ReceiverStateData>) {
  return sameRFSettings(a, b) && a.antennaAngleDeg === b.antennaAngleDeg
    && a.serviceMode === b.serviceMode && a.detectorMode === b.detectorMode
    && a.detectorTauUs === b.detectorTauUs && a.audioLpfCutoffHz === b.audioLpfCutoffHz;
}
