import { nominalBandwidthHz, dial } from "../game-preview/radio-settings";
import type { Axis, BenchReceiver, MeasurementFrame, MeasurementPublication, PublishedMode, ReceptionReading, Trace } from "./measurements";

// This adapter draws deterministic demonstration shapes. Its fictional carrier
// and knob response curves have no connection to the game's gates or the DSP.
export const mockCarrierKhz = 1080;
export const illustrativeStationSearch: MeasurementFrame = {
  mode: "rf-spectrum",
  xAxis: { label: "Dial kHz", min: dial.min, max: dial.max },
  yAxis: { label: "Illustrative stations", min: 0, max: 1 },
  traces: [],
  stations: [
    { dialKhz: mockCarrierKhz, label: "Moonlight Radio", shortLabel: "Moonlight" },
    { dialKhz: 1090, label: "Alignment whistle", shortLabel: "Whistle" },
  ],
};
const rfLevel = { label: "Level (rel. dB)", min: -80, max: 0 } as const;
const unitAmplitude = { label: "Amplitude (rel.)", min: -1, max: 1 } as const;
const tau = 2 * Math.PI;

function gaussian(x: number, center: number, width: number): number {
  return Math.exp(-(((x - center) / width) ** 2));
}

function alignment(degrees: number): number {
  return .16 + .84 * Math.abs(Math.cos((degrees - 35) * Math.PI / 180));
}

function reception(receiver: BenchReceiver): ReceptionReading {
  const directional = alignment(receiver.antennaAngleDeg);
  const proximity = 1 / (1 + ((receiver.frequencyKhz - mockCarrierKhz) / 54) ** 2);

  return {
    strengthPercent: Math.round(100 * directional * proximity),
    signalDb: 20 * Math.log10(directional),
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

function spectrumTrace(xValues: Float32Array, label: string, role: Trace["role"], draw: (x: number) => number): Trace {
  return { label, role, xValues, samples: xValues.map(draw) };
}

// Shapes on this axis only illustrate what a local RF view will look like.
function spectralShape(x: number, direction: number): number {
  const floor = -91 + 2.7 * Math.sin(x / 71) + 1.6 * Math.sin(x / 31);
  const station = 65 * gaussian(x, 8000, 75)
    + 40 * gaussian(x, 6800, 190) + 40 * gaussian(x, 9200, 190);
  const neighbor = 58 * gaussian(x, 16000, 80)
    + 35 * gaussian(x, 14600, 140) + 35 * gaussian(x, 17400, 140);
  return Math.min(-3, floor + direction * station + .74 * neighbor);
}

function frame(receiver: BenchReceiver, mode: PublishedMode, reading: ReceptionReading): MeasurementFrame {
  const { frequencyKhz, antennaAngleDeg, bandwidth, detectorTauUs, audioLpfCutoffHz } = receiver;
  const strength = reading.strengthPercent / 100;

  switch (mode) {
    case "rf-filter": {
      const centreHz = frequencyKhz <= 1085 ? 8000 : 16000;
      const halfWidth = nominalBandwidthHz[bandwidth] / 2;
      const xAxis = {
        label: "Simulated RF (scaled Hz)",
        min: Math.max(0, centreHz - 12000),
        max: Math.min(24000, centreHz + 12000),
      };
      const frequencies = samples(xAxis, 420, (x) => x);
      const signal = (x: number) => spectralShape(x, alignment(antennaAngleDeg));
      return {
        mode, xAxis, yAxis: { label: "Mock level (dBFS)", min: -100, max: 0 },
        traces: [
          spectrumTrace(frequencies, "After RF filter", "current", (x) => Math.max(-100,
            signal(x) - 20 * Math.log10(1 + (Math.abs(x - centreHz) / halfWidth) ** 4))),
          spectrumTrace(frequencies, "Before RF filter", "reference", signal),
        ],
        passband: [centreHz - halfWidth, centreHz + halfWidth] as const,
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
      const rcMs = detectorTauUs / 1000;
      const ripple = .12 / (1 + 2 * rcMs);
      const preview = (x: number) => .5 + (envelope(x - rcMs * .29) - .5) / (1 + .22 * rcMs);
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
      const level = (x: number) => Math.max(-80, -74 + 2.5 * Math.sin(x / 37)
        + (8 + 40 * strength) * gaussian(x, 730, 380)
        + 24 * gaussian(x, 1720, 300) + 16 * gaussian(x, 3550, 920)
        + 16 * gaussian(x, 4850, 230));
      return {
        mode, xAxis, yAxis: rfLevel,
        traces: [
          trace(xAxis, "After audio LPF", "current", (x) => Math.max(-80, level(x) - 17 * Math.log10(1 + (x / audioLpfCutoffHz) ** 4))),
          trace(xAxis, "Before audio LPF", "reference", level),
        ],
        markers: [{ x: audioLpfCutoffHz, label: "LPF" }],
      };
    }
  }
}

export async function renderMockMeasurements(receiver: Readonly<BenchReceiver>): Promise<MeasurementPublication | null> {
  if (!receiver.powered) return null;
  const reading = reception(receiver);
  return {
    tag: "illustrative",
    dialKhz: receiver.frequencyKhz,
    reading,
    frames: {
      "rf-filter": frame(receiver, "rf-filter", reading),
      "am-waveform": frame(receiver, "am-waveform", reading),
      "detector-output": frame(receiver, "detector-output", reading),
      "audio-output": frame(receiver, "audio-output", reading),
    },
  };
}
