/**
 * Receive-chain render (task 7.1; Req 6.1-6.4, 4.12, 9.1, 9.2).
 *
 * One commit-triggered offline render from a `ReceiverStateData` snapshot, reusing the
 * Milestone 1 stages unchanged in signature:
 *   renderSynthesis -> renderReceiver (BPF -> rectifier -> LPF -> HPF) -> normalizeDetectorOutput
 *
 * Split in two parts:
 *   - `planRender` is pure (Node-testable): state -> what to render.
 *   - `runRenderChain` executes a plan with Web Audio (`OfflineAudioContext`, browser only).
 *
 * P0 scope (this task):
 *   - `power = false` renders nothing.
 *   - `volume` is playback gain only; it never enters the plan (the derived `outputGain` handed
 *     to the Milestone 1 receiver is fixed at 1, and `renderReceiver` does not read it anyway).
 *   - Off-band dial positions render the Noise_Source only (DSP static through the same chain).
 *   - On-band positions render the two default Milestone 1 stations (A and B); the tuned
 *     station is selected by the band-pass only. The Noise_Source is NOT added to on-band
 *     renders yet: noise on stations, the peak guard and SNR are P1 (task 12.2).
 *   - The detector is the Milestone 1 rectifier (`detectorMode = "ideal"`). The RC detector
 *     (`detectorMode = "rc"`), Service_Mode, the antenna gain and the Audio_LPF are later tasks;
 *     until they exist a state with `detectorMode = "rc"` is still rendered with the ideal detector
 *     and the plan reports `detectorModeApplied: "ideal"`.
 *
 * Pure TypeScript: no DOM access at module load, no import from `src/game-preview/*`.
 */
import { renderReceiver, normalizeDetectorOutput, type ReceiverTaps } from "../audio/receiver";
import { toPlaybackBuffer } from "../audio/player";
import type { RenderOptions } from "../audio/offline";
import { TONE_RENDER_SAMPLES, defaultStations, renderSynthesis, type StationConfig } from "../audio/synthesis";
import type { ReceiverStateData as M1ReceiverStateData } from "../state/receiverState";
import { NOISE_SEED, NOISE_SIGMA, generateNoise } from "./noiseSource";
import { deriveM1State, type ReceiverStateData } from "./state";
import { mapDialToScaled } from "./tuningMapper";

/** Render length: 1 s at 48 kHz (covers the analysis window 100 ms to 600 ms). */
export const RENDER_LENGTH_SAMPLES = TONE_RENDER_SAMPLES;

/** What one commit renders. `volume` is deliberately absent from every variant. */
export type RenderPlan =
  | { kind: "silent" }
  | {
      kind: "noise";
      lengthSamples: number;
      noise: { seed: number; sigma: number };
      receiverState: M1ReceiverStateData;
      detectorModeApplied: "ideal";
    }
  | {
      kind: "stations";
      lengthSamples: number;
      stationId: "A" | "B";
      receiverState: M1ReceiverStateData;
      detectorModeApplied: "ideal";
    };

/**
 * Pure: maps a state snapshot to a render plan. Reads `power`, `tuningKhz` and
 * `rfBandwidthSetting` (through `deriveM1State`); every other control is ignored at P0.
 */
export function planRender(
  state: Pick<ReceiverStateData, "power" | "tuningKhz" | "rfBandwidthSetting">,
): RenderPlan {
  if (!state.power) return { kind: "silent" };
  const mapping = mapDialToScaled(state.tuningKhz);
  // volume is playback gain only: fixed here so the render cannot depend on it (Req 6.4).
  const receiverState: M1ReceiverStateData = deriveM1State({
    tuningKhz: state.tuningKhz,
    rfBandwidthSetting: state.rfBandwidthSetting,
    volume: 1,
  });
  if (!mapping.onBand || mapping.stationId === null) {
    return {
      kind: "noise",
      lengthSamples: RENDER_LENGTH_SAMPLES,
      noise: { seed: NOISE_SEED, sigma: NOISE_SIGMA },
      receiverState,
      detectorModeApplied: "ideal",
    };
  }
  return {
    kind: "stations",
    lengthSamples: RENDER_LENGTH_SAMPLES,
    stationId: mapping.stationId,
    receiverState,
    detectorModeApplied: "ideal",
  };
}

/** Raw output of one executed render. All arrays are 48 kHz mono, `lengthSamples` long. */
export interface RenderChainOutput {
  plan: Exclude<RenderPlan, { kind: "silent" }>;
  /** Composite RF input of the receiver (stations, or the Noise_Source only when off-band). */
  rf: Float32Array;
  /** Milestone 1 taps: bpf, rectifier, lpf, hpf. */
  taps: ReceiverTaps;
  /** `normalizeDetectorOutput(taps.hpf)`: peak -3 dBFS, no playback gain applied. */
  normalized: Float32Array;
}

/**
 * Runs the render for `state`. Returns `null` (and touches no Web Audio object) when
 * `power = false`. Browser only otherwise: needs `OfflineAudioContext` and `AudioBuffer`.
 * Errors from the Milestone 1 stages (ConfigError, StageError, RangeError) propagate unchanged.
 */
export async function runRenderChain(
  state: Readonly<ReceiverStateData>,
  options?: RenderOptions,
): Promise<RenderChainOutput | null> {
  const plan = planRender(state);
  if (plan.kind === "silent") return null;

  let rfBuffer: AudioBuffer;
  if (plan.kind === "noise") {
    const noise = generateNoise(plan.lengthSamples, plan.noise.seed, plan.noise.sigma);
    rfBuffer = toPlaybackBuffer(noise) as unknown as AudioBuffer;
  } else {
    const stations: StationConfig[] = defaultStations();
    rfBuffer = await renderSynthesis(stations, plan.lengthSamples, options);
  }
  const rf = rfBuffer.getChannelData(0).slice();
  const taps = await renderReceiver(rfBuffer, plan.receiverState, options);
  const normalized = normalizeDetectorOutput(taps.hpf, taps.sampleRate);
  return { plan, rf, taps, normalized };
}

/** Wraps normalised samples as a playback AudioBuffer (browser only). */
export function toAudioBuffer(samples: Float32Array): AudioBuffer {
  return toPlaybackBuffer(samples) as unknown as AudioBuffer;
}
