import { bpfEdgesHz } from "../config/frequencyPlan";
import { RF_FILTER_TABLE, effectiveBandwidthHz, GAME_DIAL, STATION_SEARCH_VIEW, type DataTag, type ReceiverStateData, type RenderResult, type TaggedSeries } from "../receiver";

export const measurementModes = {
  "rf-spectrum": "Station search",
  "rf-filter": "RF Spectrum",
  "am-waveform": "AM Waveform",
  "detector-output": "Detector Output",
  "audio-output": "Audio Output",
  "audio-spectrum": "Audio Spectrum",
} as const;

export type MeasurementMode = keyof typeof measurementModes;
export type PublishedMode = Exclude<MeasurementMode, "rf-spectrum">;

export interface Axis {
  readonly label: string;
  readonly min: number;
  readonly max: number;
  readonly ticks?: readonly number[];
  readonly tickScale?: number;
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
  readonly searchDialKhz?: number;
  readonly xAxis: Axis;
  readonly yAxis: Axis;
  readonly traces: readonly Trace[];
  readonly responseAxis?: boolean;
  readonly cutoffHz?: number;
  readonly rf?: {
    readonly centerHz: number;
    readonly edgesHz: readonly [number, number];
  };
  readonly stations?: readonly { readonly dialKhz: number; readonly label: string; readonly shortLabel: string }[];
}

export const stationSearch: MeasurementFrame = {
  xAxis: { label: "Dial kHz", min: GAME_DIAL.min, max: GAME_DIAL.max, ticks: [600, 800, 1000, 1200, 1400, 1600] },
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

type FilterSettings = Pick<ReceiverStateData, "bpfCenterHz" | "bpfBandwidthHz"> & Partial<Pick<ReceiverStateData, "rfBandwidthSetting">>;

export function receiverFrames(result: RenderResult, settings: FilterSettings): Record<PublishedMode, MeasurementFrame> {
  const { rfInputSpectrum, rfFilteredSpectrum, filterResponse, amWaveform, referenceEnvelope,
    detectorOutput, postChainOutput, audioOutput } = result;
  const { startSample, sampleRate, samples } = amWaveform.data;
  const timeValues = (millis: number) => Float32Array.from(
    { length: Math.min(samples.length, Math.floor(millis * sampleRate / 1000) + 1) },
    (_, i) => i * 1000 / sampleRate,
  );
  const timeFrame = (x: Float32Array, traces: readonly Trace[], minimumLimit = .25): MeasurementFrame => {
    let peak = minimumLimit;
    for (const trace of traces) {
      for (let i = 0; i < trace.samples.length; i++) peak = Math.max(peak, Math.abs(trace.samples[i]));
    }
    const limit = [.25, .5, 1, 2].find((value) => value >= peak) ?? Math.ceil(peak);
    return {
      xAxis: { label: "Window (ms)", min: x[0], max: x[x.length - 1] },
      yAxis: { label: "Amplitude", min: -limit, max: limit, ticks: [-limit, 0, limit] },
      traces,
    };
  };
  const amTime = timeValues(4);
  const detectorTime = timeValues(8);
  const audioTime = timeValues(16);
  const frequencies = rfFilteredSpectrum.data.freqHz;

  return {
    "rf-filter": {
      responseAxis: true,
      xAxis: { label: "scaled kHz", tickScale: .001, min: frequencies[0], max: frequencies[frequencies.length - 1] },
      yAxis: { label: "dBFS", min: -100, max: 0, ticks: [-100, -75, -50, -25, 0] },
      traces: [
        frequencyTrace(rfFilteredSpectrum, rfFilteredSpectrum.data.dbfs, "RF out", "current"),
        frequencyTrace(rfInputSpectrum, rfInputSpectrum.data.dbfs, "RF in", "reference"),
        frequencyTrace(filterResponse, filterResponse.data.magDb, "Response", "guide"),
      ],
      rf: {
        centerHz: result.rfFilterCentreHz.data,
        edgesHz: bpfEdgesHz(result.rfFilterCentreHz.data, settings.rfBandwidthSetting
          ? effectiveBandwidthHz(result.rfFilterCentreHz.data, RF_FILTER_TABLE[settings.rfBandwidthSetting].bandwidthHz) : settings.bpfBandwidthHz),
      },
    },
    "am-waveform": timeFrame(amTime, [
      timeTrace(amWaveform, samples, amTime, "RF out", "current"),
      timeTrace(referenceEnvelope, referenceEnvelope.data, amTime, "Model envelope", "reference"),
    ]),
    "detector-output": timeFrame(detectorTime, [
      timeTrace(detectorOutput, detectorOutput.data, detectorTime, result.detectorOutputSource === "rc-raw" ? "RC raw" : "Rectifier", "current"),
      timeTrace(postChainOutput, postChainOutput.data, detectorTime, "Post-chain", "guide"),
      ...(result.detectorReference && result.detectorAlignment ? [{
        label: "Aligned reference", role: "reference" as const, tag: result.detectorReference.tag,
        unit: result.detectorReference.unit, samples: result.detectorReference.data.subarray(0, detectorTime.length),
        xValues: Float32Array.from(detectorTime, (time) => time + result.detectorAlignment!.data.lagSamples * 1000 / sampleRate),
      }] : []),
    ]),
    "audio-spectrum": {
      responseAxis: true,
      cutoffHz: result.audioFilter?.cutoffHz,
      xAxis: { label: "audio Hz", min: 0, max: 8000 },
      yAxis: { label: "dBFS", min: -100, max: 0, ticks: [-100, -50, 0] },
      traces: result.audioFilter ? [
        frequencyTrace(result.audioFilter.postSpectrum, result.audioFilter.postSpectrum.data.dbfs, "LPF out", "current"),
        frequencyTrace(result.audioFilter.preSpectrum, result.audioFilter.preSpectrum.data.dbfs, "LPF in", "reference"),
        frequencyTrace(result.audioFilter.response, result.audioFilter.response.data.magDb, "LPF response", "guide"),
      ] : [],
    },
    "audio-output": result.audioFilter ? timeFrame(audioTime, [
      timeTrace(result.audioFilter.postWaveform, result.audioFilter.postWaveform.data, audioTime, "LPF out", "current"),
      timeTrace(result.audioFilter.preWaveform, result.audioFilter.preWaveform.data, audioTime, "LPF in", "reference"),
    ], 1) : timeFrame(audioTime, [
      timeTrace(audioOutput, audioOutput.data.getChannelData(0).subarray(startSample), audioTime, "Playback", "current"),
      timeTrace(postChainOutput, postChainOutput.data, audioTime, "Before norm.", "reference"),
    ], 1),
  };
}
