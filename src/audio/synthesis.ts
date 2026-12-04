/**
 * AM synthesis stage (Req 1.1-1.6).
 *
 * Each enabled station is built from native Web Audio nodes inside an
 * OfflineAudioContext:
 *
 *   carrier OscillatorNode (PeriodicWave, sin(wc t + phi)) -> amGain -> destination
 *   modulator (tone OscillatorNode | AudioBufferSourceNode) -> depth -> amGain.gain
 *
 * amGain.gain has intrinsic value A_c and receives depth = A_c * m * x(t) as
 * an AudioParam input. AudioParam inputs sum with the intrinsic value, so the
 * gain is A_c (1 + m x(t)) and the output is A_c (1 + m x(t)) sin(wc t + phi).
 * Stations connected to the same destination are summed natively (Req 1.5).
 * No AM samples are precomputed in TypeScript; there is no mixer, BFO or LO.
 */
import {
  BASEBAND_LIMIT_HZ,
  CARRIER_A_HZ,
  CARRIER_AMPLITUDE,
  CARRIER_B_HZ,
  FS,
  MOD_INDEX,
  TONE_A_HZ,
  TONE_B_HZ,
  isBelowNyquist,
} from "../config/frequencyPlan";
import { ConfigError, renderOffline, type RenderOptions } from "./offline";

/** Render length for tone tests: 1 s at FS. */
export const TONE_RENDER_SAMPLES = FS;

/** Upper bound for the summed peak of enabled stations (no clipping). */
const MAX_COMPOSITE_PEAK = 1.0;

export type Modulator =
  | { kind: "tone"; hz: number }
  | { kind: "buffer"; buffer: AudioBuffer };

export interface StationConfig {
  id: "A" | "B";
  enabled: boolean;
  carrierHz: number;
  /** Carrier phase in radians (default 0). */
  carrierPhaseRad: number;
  /** A_c, linear amplitude (default 0.25). */
  carrierAmplitude: number;
  /** m, in [0, 1] (default 0.80). */
  modIndex: number;
  modulator: Modulator;
}

/** The two default stations built from the frequency plan constants. */
export function defaultStations(
  overrides: { A?: Partial<StationConfig>; B?: Partial<StationConfig> } = {},
): StationConfig[] {
  const base = (
    id: "A" | "B",
    carrierHz: number,
    toneHz: number,
  ): StationConfig => ({
    id,
    enabled: true,
    carrierHz,
    carrierPhaseRad: 0,
    carrierAmplitude: CARRIER_AMPLITUDE,
    modIndex: MOD_INDEX,
    modulator: { kind: "tone", hz: toneHz },
  });
  return [
    { ...base("A", CARRIER_A_HZ, TONE_A_HZ), ...overrides.A },
    { ...base("B", CARRIER_B_HZ, TONE_B_HZ), ...overrides.B },
  ];
}

/**
 * Validates one station; throws ConfigError. Checked even when disabled.
 * Carrier and sidebands must lie strictly inside (0, Nyquist). For a buffer
 * modulator the speech is assumed band-limited to BASEBAND_LIMIT_HZ, so the
 * carrier +/- BASEBAND_LIMIT_HZ is checked, and the buffer must be at FS.
 */
export function validateStation(s: StationConfig): void {
  const tag = `Station ${s.id}`;
  if (!Number.isFinite(s.modIndex) || s.modIndex < 0 || s.modIndex > 1) {
    throw new ConfigError(`${tag}: modIndex must be finite and in [0, 1], got ${s.modIndex}`);
  }
  if (!Number.isFinite(s.carrierAmplitude) || s.carrierAmplitude <= 0) {
    throw new ConfigError(`${tag}: carrierAmplitude must be finite and > 0, got ${s.carrierAmplitude}`);
  }
  if (!Number.isFinite(s.carrierPhaseRad)) {
    throw new ConfigError(`${tag}: carrierPhaseRad must be finite, got ${s.carrierPhaseRad}`);
  }
  if (!Number.isFinite(s.carrierHz) || s.carrierHz <= 0 || !isBelowNyquist(s.carrierHz)) {
    throw new ConfigError(`${tag}: carrierHz must be in (0, Nyquist), got ${s.carrierHz}`);
  }

  let extentHz: number;
  if (s.modulator.kind === "tone") {
    const hz = s.modulator.hz;
    if (!Number.isFinite(hz) || hz <= 0) {
      throw new ConfigError(`${tag}: tone hz must be finite and > 0, got ${hz}`);
    }
    extentHz = hz;
  } else {
    if (s.modulator.buffer.sampleRate !== FS) {
      throw new ConfigError(
        `${tag}: modulator buffer sampleRate must be ${FS} Hz, got ${s.modulator.buffer.sampleRate}`,
      );
    }
    extentHz = BASEBAND_LIMIT_HZ;
  }
  const lower = s.carrierHz - extentHz;
  const upper = s.carrierHz + extentHz;
  if (!(lower > 0) || !isBelowNyquist(upper)) {
    throw new ConfigError(
      `${tag}: sidebands [${lower}, ${upper}] Hz must lie strictly within (0, Nyquist)`,
    );
  }
}

/**
 * Adds one station's nodes to `ctx`. Output peak is at most A_c (1 + m).
 * Does nothing for a disabled station.
 */
export function buildStationGraph(ctx: OfflineAudioContext, s: StationConfig): void {
  if (!s.enabled) return;

  // sin(wt + phi) = cos(phi) sin(wt) + sin(phi) cos(wt); with
  // disableNormalization, real[1] is the cos coefficient and imag[1] the sin one.
  const wave = ctx.createPeriodicWave(
    new Float32Array([0, Math.sin(s.carrierPhaseRad)]),
    new Float32Array([0, Math.cos(s.carrierPhaseRad)]),
    { disableNormalization: true },
  );
  const carrier = ctx.createOscillator();
  carrier.setPeriodicWave(wave);
  carrier.frequency.value = s.carrierHz;

  const amGain = ctx.createGain();
  amGain.gain.value = s.carrierAmplitude;
  carrier.connect(amGain);
  amGain.connect(ctx.destination);

  const depth = ctx.createGain();
  depth.gain.value = s.carrierAmplitude * s.modIndex;
  depth.connect(amGain.gain);

  if (s.modulator.kind === "tone") {
    const tone = ctx.createOscillator();
    tone.type = "sine";
    tone.frequency.value = s.modulator.hz;
    tone.connect(depth);
    tone.start(0);
  } else {
    const src = ctx.createBufferSource();
    src.buffer = s.modulator.buffer;
    src.connect(depth);
    src.start(0);
  }
  carrier.start(0);
}

/**
 * Renders the composite of all enabled stations (mono, FS). Throws
 * ConfigError for invalid input before any context is created; render
 * failures reject as StageError("synthesis"). Async: all errors are reported
 * as rejected Promises, never as synchronous throws.
 */
export async function renderSynthesis(
  stations: StationConfig[],
  lengthSamples: number,
  options?: RenderOptions,
): Promise<AudioBuffer> {
  const ids = new Set<string>();
  for (const s of stations) {
    validateStation(s);
    if (ids.has(s.id)) throw new ConfigError(`Duplicate station id ${s.id}`);
    ids.add(s.id);
  }
  const enabled = stations.filter((s) => s.enabled);
  if (enabled.length === 0) throw new ConfigError("At least one station must be enabled");
  const peak = enabled.reduce((sum, s) => sum + s.carrierAmplitude * (1 + s.modIndex), 0);
  if (peak > MAX_COMPOSITE_PEAK) {
    throw new ConfigError(`Composite peak bound ${peak} exceeds ${MAX_COMPOSITE_PEAK} (clipping)`);
  }
  return renderOffline(
    "synthesis",
    { lengthSamples, numberOfChannels: 1 },
    (ctx) => {
      for (const s of enabled) buildStationGraph(ctx, s);
    },
    options,
  );
}
