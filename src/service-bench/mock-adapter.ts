import { bandwidths, dial } from "../game-preview/radio-settings";
import type { Axis, BenchReceiver, MeasurementAdapter, MeasurementMode, Trace } from "./measurements";

// This adapter draws deterministic demonstration shapes. Its fictional carrier
// and knob response curves have no connection to the game's gates or the DSP.
export const mockCarrierKhz = 1140;
const neighborKhz = mockCarrierKhz + 10;
const rfLevel = { label: "Level (rel. dB)", min: -80, max: 0 } as const;
const unitAmplitude = { label: "Amplitude (rel.)", min: -1, max: 1 } as const;
const tau = 2 * Math.PI;

function gaussian(x: number, center: number, width: number): number {
  return Math.exp(-(((x - center) / width) ** 2));
}

function alignment(degrees: number): number {
  return .16 + .84 * Math.abs(Math.cos((degrees - 35) * Math.PI / 180));
}

function reception(receiver: BenchReceiver) {
  if (!receiver.powered) return { strengthPercent: 0, snrDb: null, tuned: false };
  const directional = alignment(receiver.antennaDegrees);
  const proximity = 1 / (1 + ((receiver.frequencyKhz - mockCarrierKhz) / 54) ** 2);

  return {
    strengthPercent: Math.round(100 * directional * proximity),
    snrDb: Math.round((-5 + 33 * directional * proximity) * 10) / 10,
    tuned: receiver.frequencyKhz === mockCarrierKhz,
  };
}

function samples(axis: Axis, count: number, draw: (x: number) => number): Float32Array {
  return Float32Array.from({ length: count }, (_, index) => (
    draw(axis.min + (axis.max - axis.min) * index / (count - 1))
  ));
}

function trace(axis: Axis, label: string, role: Trace["role"], draw: (x: number) => number, count = 420): Trace {
  return { label, role, samples: samples(axis, count, draw) };
}

function spectralShape(x: number, direction: number): number {
  const floor = -72 + 2.7 * Math.sin(x * 1.18) + 1.6 * Math.sin(x * 7.91);
  const station = 61 * gaussian(x, mockCarrierKhz, 1.45)
    + 33 * gaussian(x, mockCarrierKhz - 3.3, 1.2) + 33 * gaussian(x, mockCarrierKhz + 3.3, 1.2);
  const neighbor = 41 * gaussian(x, neighborKhz, 1.32);
  const distant = 30 * gaussian(x, 870, 2.9) + 25 * gaussian(x, 1320, 3.6);
  return Math.min(-3, floor + direction * station + .74 * neighbor + distant);
}

function frame(receiver: BenchReceiver, mode: MeasurementMode) {
  const { frequencyKhz, antennaDegrees, bandwidth, detectorRcMs, audioLpfHz, volumePercent } = receiver;
  const direction = alignment(antennaDegrees);
  const strength = reception(receiver).strengthPercent / 100;
  const signal = (x: number) => spectralShape(x, direction);

  switch (mode) {
    case "rf-spectrum": {
      const xAxis = { label: "Dial (kHz)", min: dial.min, max: dial.max };
      return {
        mode, xAxis, yAxis: rfLevel,
        traces: [
          trace(xAxis, "Received RF", "current", signal, 1001),
          trace(xAxis, "Aligned loop", "reference", (x) => spectralShape(x, 1), 1001),
        ],
        markers: [{ x: frequencyKhz, label: "Dial" }],
      };
    }
    case "rf-filter": {
      const halfWidth = bandwidths[bandwidth] / 2;
      const xAxis = { label: "Dial (kHz)", min: frequencyKhz - 18, max: frequencyKhz + 18 };
      return {
        mode, xAxis, yAxis: rfLevel,
        traces: [
          trace(xAxis, "After RF filter", "current", (x) => Math.max(-80,
            signal(x) - 28 * Math.log10(1 + (Math.abs(x - frequencyKhz) / halfWidth) ** 6))),
          trace(xAxis, "Before RF filter", "reference", signal),
        ],
        passband: [frequencyKhz - halfWidth, frequencyKhz + halfWidth] as const,
        markers: [{ x: frequencyKhz, label: "Dial" }],
      };
    }
    case "am-waveform": {
      const xAxis = { label: "Time (ms, illustrative)", min: 0, max: 6 };
      const envelope = (x: number) => (.27 + .52 * strength) * (.72 + .25 * Math.sin(tau * x / 2.8));
      return {
        mode, xAxis, yAxis: unitAmplitude,
        traces: [
          trace(xAxis, "AM trace", "current", (x) => envelope(x) * Math.cos(tau * x * 3.25)),
          trace(xAxis, "Envelope", "guide", envelope),
          trace(xAxis, "Lower envelope", "reference", (x) => -envelope(x)),
        ],
      };
    }
    case "detector-output": {
      const xAxis = { label: "Time (ms)", min: 0, max: 8 };
      const yAxis = { label: "Envelope (rel.)", min: 0, max: 1 };
      const envelope = (x: number) => (.50 + .28 * Math.sin(tau * x / 3.2)) * (.55 + .45 * strength);
      const ripple = .12 / (1 + 2 * detectorRcMs);
      const preview = (x: number) => .5 + (envelope(x - detectorRcMs * .29) - .5) / (1 + .22 * detectorRcMs);
      return {
        mode, xAxis, yAxis,
        traces: [
          trace(xAxis, "Detector preview", "current", (x) => preview(x) + ripple * Math.sin(tau * x * 3.2)),
          trace(xAxis, "Ideal envelope", "reference", envelope),
        ],
      };
    }
    case "audio-output": {
      const xAxis = { label: "Audio (Hz)", min: 0, max: 6000 };
      const gainDb = 20 * Math.log10(volumePercent / 100);
      const level = (x: number) => Math.max(-80, -74 + 2.5 * Math.sin(x / 37)
        + (8 + 40 * strength) * gaussian(x, 730, 380)
        + 24 * gaussian(x, 1720, 300) + 16 * gaussian(x, 3550, 920)
        + 16 * gaussian(x, 4850, 230) + gainDb);
      return {
        mode, xAxis, yAxis: rfLevel,
        traces: [
          trace(xAxis, "After audio LPF", "current", (x) => Math.max(-80, level(x) - 17 * Math.log10(1 + (x / audioLpfHz) ** 4))),
          trace(xAxis, "Before audio LPF", "reference", level),
        ],
        markers: [{ x: audioLpfHz, label: "LPF" }],
      };
    }
  }
}

export const mockMeasurementAdapter: MeasurementAdapter = {
  sourceLabel: "Mock data",
  reception,
  frame,
};
