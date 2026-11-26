import { GAME_DIAL, STATION_SEARCH_VIEW, type DataTag, type RenderResult, type TaggedSeries } from "../receiver";

export const measurementModes = {
  "rf-spectrum": "Station search",
  "rf-filter": "Local RF spectrum",
  "am-waveform": "AM Waveform",
  "detector-output": "Detector Output",
  "audio-output": "Audio Output",
} as const;

export type MeasurementMode = keyof typeof measurementModes;
export type PublishedMode = Exclude<MeasurementMode, "rf-spectrum">;

export interface Axis {
  readonly label: string;
  readonly min: number;
  readonly max: number;
}

export interface Trace {
  readonly label: string;
  readonly role: "current" | "reference" | "guide";
  readonly tag: DataTag;
  readonly unit: string;
  readonly samples: ArrayLike<number>;
  readonly xValues?: ArrayLike<number>;
}

export interface MeasurementFrame {
  readonly xAxis: Axis;
  readonly yAxis: Axis;
  readonly traces: readonly Trace[];
  readonly markers?: readonly { readonly x: number; readonly label: string }[];
  readonly stations?: readonly { readonly dialKhz: number; readonly label: string; readonly shortLabel: string }[];
}

export const stationSearch: MeasurementFrame = {
  xAxis: { label: "Dial kHz", min: GAME_DIAL.min, max: GAME_DIAL.max },
  yAxis: { label: "Illustrative stations", min: 0, max: 1 },
  traces: [],
  stations: STATION_SEARCH_VIEW.map(({ data }) => ({
    ...data,
    shortLabel: data.dialKhz === 1080 ? "Moonlight" : "Whistle",
  })),
};

function frequencyTrace<T extends { freqHz: Float64Array }>(
  series: TaggedSeries<T>, samples: Float64Array, label: string, role: Trace["role"],
): Trace {
  return { label, role, unit: series.unit, tag: series.tag, samples, xValues: series.data.freqHz };
}

function timeTrace<T>(
  series: TaggedSeries<T>, samples: Float32Array, xValues: Float32Array, label: string, role: Trace["role"],
): Trace {
  return { label, role, unit: series.unit, tag: series.tag, samples: samples.subarray(0, xValues.length), xValues };
}

export function receiverFrames(result: RenderResult, centerScaledHz: number): Record<PublishedMode, MeasurementFrame> {
  const { rfInputSpectrum, rfFilteredSpectrum, filterResponse, amWaveform, referenceEnvelope,
    detectorOutput, postChainOutput, audioOutput } = result;
  const { startSample, sampleRate, samples } = amWaveform.data;
  const timeValues = (millis: number) => Float32Array.from(
    { length: Math.min(samples.length, Math.floor(millis * sampleRate / 1000) + 1) },
    (_, i) => (startSample + i) * 1000 / sampleRate,
  );
  const timeFrame = (x: Float32Array, traces: readonly Trace[]): MeasurementFrame => ({
    xAxis: { label: "Time (ms)", min: x[0], max: x[x.length - 1] },
    yAxis: { label: "Amplitude", min: -1, max: 1 },
    traces,
  });
  const amTime = timeValues(7);
  const detectorTime = timeValues(12);
  const audioTime = timeValues(18);
  const frequencies = rfFilteredSpectrum.data.freqHz;

  return {
    "rf-filter": {
      xAxis: { label: rfFilteredSpectrum.axis?.label ?? "Simulated RF (scaled Hz)", min: frequencies[0], max: frequencies[frequencies.length - 1] },
      yAxis: { label: "Spectrum dBFS / Response dB", min: -100, max: 0 },
      traces: [
        frequencyTrace(rfFilteredSpectrum, rfFilteredSpectrum.data.dbfs, "RF out", "current"),
        frequencyTrace(rfInputSpectrum, rfInputSpectrum.data.dbfs, "RF in", "reference"),
        frequencyTrace(filterResponse, filterResponse.data.magDb, "Filter", "guide"),
      ],
      markers: [{ x: centerScaledHz, label: "Tune" }],
    },
    "am-waveform": timeFrame(amTime, [
      timeTrace(amWaveform, samples, amTime, "Filtered RF", "current"),
      timeTrace(referenceEnvelope, referenceEnvelope.data, amTime, "Model env.", "reference"),
    ]),
    "detector-output": timeFrame(detectorTime, [
      timeTrace(detectorOutput, detectorOutput.data, detectorTime, "M1 rectifier", "current"),
      timeTrace(postChainOutput, postChainOutput.data, detectorTime, "M1 post-chain", "reference"),
    ]),
    "audio-output": timeFrame(audioTime, [
      timeTrace(audioOutput, audioOutput.data.getChannelData(0).subarray(startSample), audioTime, "Playback buffer", "current"),
      timeTrace(postChainOutput, postChainOutput.data, audioTime, "Before normalization", "reference"),
    ]),
  };
}
