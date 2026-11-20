/**
 * Receiver stage, bandpass part (task 6.1; Req 3.2-3.4, 4.1, 4.9).
 *
 * The band-pass is N Butterworth sections, each one IIRFilterNode, applied
 * directly to the composite RF buffer:
 *
 *   rf AudioBufferSourceNode -> IIR section 1 -> ... -> IIR section N -> destination
 *
 * There is no mixer, local oscillator or oscillator multiplication. All
 * tuning values come from the Receiver_State argument; nothing is cached.
 * Every call builds a fresh context and fresh nodes, so coefficients never
 * change mid-render (Req 4.9).
 *
 * Task 6.2 adds the envelope detector and the four taps (renderReceiver):
 *
 *   rf -> BPF chain -> WaveShaper |x| -> LPF 2500 Hz (4th order) -> HPF 20 Hz (2nd order)
 *
 * The detector reads only the BPF output. No reference or baseband signal is
 * used anywhere in the receiver.
 */
import { ANALYSIS_WINDOW_START, FS, bpfEdgesHz } from "../config/frequencyPlan";
import {
  designButterworthBandpass,
  designButterworthHighpass,
  designButterworthLowpass,
  type Sos,
} from "../dsp/sos";
import type { ReceiverStateData } from "../state/receiverState";
import {
  ConfigError,
  StageError,
  assertFinite,
  renderOffline,
  type RenderOptions,
} from "./offline";

/** Detector low-pass: 4th order (2 sections), -3 dB at 2500 Hz. */
export const DETECTOR_LPF_HZ = 2500;
export const DETECTOR_LPF_ORDER = 4;
/** DC-blocking high-pass: 2nd order (1 section), -3 dB at 20 Hz. */
export const DETECTOR_HPF_HZ = 20;
export const DETECTOR_HPF_ORDER = 2;
/**
 * WaveShaper curve for full-wave rectification. The node maps input -1, 0, 1
 * to the curve points and interpolates linearly, so it gives |x| for
 * |x| <= 1 and clamps outside that range.
 */
export const RECTIFIER_CURVE: readonly number[] = [1, 0, 1];

export interface ReceiverTaps {
  bpf: Float32Array;
  rectifier: Float32Array;
  lpf: Float32Array;
  hpf: Float32Array;
  sampleRate: 48000;
}

/**
 * Butterworth band-pass design for the given state: edges are
 * bpfCenterHz -/+ bpfBandwidthHz / 2 at fs = FS with `bpfSections` sections.
 * Throws RangeError for invalid edges or section counts (from the design).
 */
export function bpfSosFor(state: Readonly<ReceiverStateData>): Sos {
  const [f1, f2] = bpfEdgesHz(state.bpfCenterHz, state.bpfBandwidthHz);
  return designButterworthBandpass(FS, f1, f2, state.bpfSections);
}

export interface BandpassChain {
  input: AudioNode;
  output: AudioNode;
  sections: IIRFilterNode[];
}

/**
 * Creates one IIRFilterNode per SOS row (feedforward [b0, b1, b2], feedback
 * [1, a1, a2]) and connects them in series. `input` is the first section and
 * `output` the last one. Throws RangeError if `sos` is empty.
 */
export function buildSosChain(ctx: BaseAudioContext, sos: Sos): BandpassChain {
  if (sos.length === 0) throw new RangeError("buildSosChain: sos must not be empty");
  const sections: IIRFilterNode[] = sos.map(([b0, b1, b2, a1, a2]) =>
    ctx.createIIRFilter([b0, b1, b2], [1, a1, a2]),
  );
  for (let i = 0; i + 1 < sections.length; i++) {
    sections[i].connect(sections[i + 1]);
  }
  return { input: sections[0], output: sections[sections.length - 1], sections };
}

/** Band-pass use of `buildSosChain` (kept for existing callers). */
export function buildBandpassChain(ctx: BaseAudioContext, sos: Sos): BandpassChain {
  return buildSosChain(ctx, sos);
}

/**
 * Renders `rf` through the band-pass for `state` and returns the filtered
 * mono 48 kHz buffer.
 *
 * - `rf` not at FS or not mono: ConfigError (before any context is created).
 * - Invalid state values: the RangeError of designButterworthBandpass is not
 *   wrapped and rejects the returned Promise.
 * - Render failures: StageError("bpf"); a non-finite output sample also
 *   gives StageError("bpf").
 */
export async function renderBandpass(
  rf: AudioBuffer,
  state: Readonly<ReceiverStateData>,
  options?: RenderOptions,
): Promise<AudioBuffer> {
  if (rf.sampleRate !== FS) {
    throw new ConfigError(`rf sampleRate is ${rf.sampleRate}, expected ${FS}`);
  }
  if (rf.numberOfChannels !== 1) {
    throw new ConfigError(`rf has ${rf.numberOfChannels} channels, expected 1`);
  }
  const sos = bpfSosFor(state);
  const out = await renderOffline(
    "bpf",
    { lengthSamples: rf.length, numberOfChannels: 1 },
    (ctx) => {
      const src = ctx.createBufferSource();
      src.buffer = rf;
      const chain = buildBandpassChain(ctx, sos);
      src.connect(chain.input);
      chain.output.connect(ctx.destination);
      src.start(0);
    },
    options,
  );
  assertFinite("bpf", out.getChannelData(0));
  return out;
}

const TAP_STAGES = ["bpf", "rectifier", "lpf", "hpf"] as const;

/**
 * Renders `rf` through BPF -> rectifier -> LPF -> HPF and returns the four
 * tap signals as independent copies (Float32Array, 48 kHz, same length as rf).
 *
 * Graph (one fresh context and fresh nodes per call, Req 4.9):
 *   source -> BPF sections -> WaveShaper -> LPF sections -> HPF section
 * Taps: BPF output, WaveShaper, last LPF section and HPF go to the inputs
 * 0..3 of a ChannelMergerNode(4), which feeds a 4-channel destination. The
 * rectifier's only input is the BPF output.
 *
 * Channel handling: the destination is set to 4 channels with discrete
 * interpretation so the browser never up- or down-mixes the merger output;
 * channel k of the rendered buffer is exactly tap k.
 *
 * Errors:
 * - `rf` not at FS or not mono: ConfigError before any context is created.
 * - Invalid state values: RangeError from the BPF design (not wrapped).
 * - Render failure: StageError("receiver") with cause.
 * - A non-finite sample in tap k: StageError(stage of tap k).
 * - BPF peak >= 1.0: StageError("bpf"), because the rectifier curve clamps
 *   beyond +/-1 and would no longer give |x|.
 */
export async function renderReceiver(
  rf: AudioBuffer,
  state: Readonly<ReceiverStateData>,
  options?: RenderOptions,
): Promise<ReceiverTaps> {
  if (rf.sampleRate !== FS) {
    throw new ConfigError(`rf sampleRate is ${rf.sampleRate}, expected ${FS}`);
  }
  if (rf.numberOfChannels !== 1) {
    throw new ConfigError(`rf has ${rf.numberOfChannels} channels, expected 1`);
  }
  const bpfSos = bpfSosFor(state);
  const lpfSos = designButterworthLowpass(FS, DETECTOR_LPF_HZ, DETECTOR_LPF_ORDER);
  const hpfSos = designButterworthHighpass(FS, DETECTOR_HPF_HZ, DETECTOR_HPF_ORDER);

  const out = await renderOffline(
    "receiver",
    { lengthSamples: rf.length, numberOfChannels: 4 },
    (ctx) => {
      ctx.destination.channelCount = 4;
      ctx.destination.channelInterpretation = "discrete";

      const src = ctx.createBufferSource();
      src.buffer = rf;
      const bpf = buildSosChain(ctx, bpfSos);
      const shaper = ctx.createWaveShaper();
      shaper.curve = new Float32Array(RECTIFIER_CURVE);
      shaper.oversample = "none";
      const lpf = buildSosChain(ctx, lpfSos);
      const hpf = buildSosChain(ctx, hpfSos);
      const merger = ctx.createChannelMerger(4);

      src.connect(bpf.input);
      bpf.output.connect(shaper);
      shaper.connect(lpf.input);
      lpf.output.connect(hpf.input);

      bpf.output.connect(merger, 0, 0);
      shaper.connect(merger, 0, 1);
      lpf.output.connect(merger, 0, 2);
      hpf.output.connect(merger, 0, 3);
      merger.connect(ctx.destination);
      src.start(0);
    },
    options,
  );

  const data = TAP_STAGES.map((stage, k) => {
    const ch = out.getChannelData(k);
    assertFinite(stage, ch);
    return ch;
  });
  let peak = 0;
  for (let i = 0; i < data[0].length; i++) {
    const a = Math.abs(data[0][i]);
    if (a > peak) peak = a;
  }
  if (!(peak < 1.0)) {
    throw new StageError(
      "bpf",
      undefined,
      `BPF output peak ${peak} >= 1.0; the rectifier curve clamps beyond +/-1`,
    );
  }
  return {
    bpf: data[0].slice(),
    rectifier: data[1].slice(),
    lpf: data[2].slice(),
    hpf: data[3].slice(),
    sampleRate: FS,
  };
}

/** Normalisation target: steady-state peak at -3 dBFS (Req 5.1). */
export const TARGET_PEAK_DBFS = -3;
export const TARGET_PEAK = 10 ** (TARGET_PEAK_DBFS / 20);
/** Settling region excluded from the peak measurement: first 100 ms. */
export const SETTLE_SECONDS = 0.1;
/**
 * Steady-state peaks below this are treated as silence. It avoids an absurd
 * gain (> 1e12) from numerical residue; real taps are around 0.3.
 */
export const SILENCE_FLOOR = 1e-12;

/**
 * Level normalisation of the detector output (task 6.3; Req 5.1, 5.4, 10.2).
 *
 * gain = TARGET_PEAK / peak, where peak = max |x| over n >= N_settle
 * (N_settle = round(0.1 * fs) = 4800, equal to ANALYSIS_WINDOW_START).
 * Samples n >= N_settle: y = gain * x (pure linear scaling, shape unchanged).
 * Samples n < N_settle: y = gain * x * w with the raised-cosine fade-in
 * w[n] = 0.5 * (1 - cos(pi * n / N_settle)), so w[0] = 0 and w rises to ~1.
 * The fade removes the click from the start-up DC transient of the 20 Hz HPF.
 *
 * Returns a new mono Float32Array of the same length (48 kHz). Creating the
 * AudioBuffer for playback is task 7; this function stays pure. The input is
 * never modified.
 *
 * There is no hidden limiter. The fade region is not clipped: if any output
 * sample there reaches |y| >= 1.0 (0 dBFS) the function throws instead.
 *
 * Errors:
 * - `fs` not finite, not positive or not equal to FS: ConfigError.
 * - length <= N_settle (no steady-state samples): ConfigError.
 * - non-finite sample: StageError("normalize").
 * - steady-state peak < SILENCE_FLOOR: StageError("normalize").
 * - fade-region output >= 1.0: StageError("normalize").
 */
export function normalizeDetectorOutput(hpf: Float32Array, fs: number): Float32Array {
  if (!Number.isFinite(fs) || fs <= 0 || fs !== FS) {
    throw new ConfigError(`normalize: fs must be ${FS}, got ${fs}`);
  }
  const settle = Math.round(SETTLE_SECONDS * fs);
  if (settle !== ANALYSIS_WINDOW_START) {
    throw new ConfigError(
      `normalize: settle samples ${settle} differ from ANALYSIS_WINDOW_START ${ANALYSIS_WINDOW_START}`,
    );
  }
  if (hpf.length <= settle) {
    throw new ConfigError(
      `normalize: buffer length ${hpf.length} must exceed ${settle} settle samples`,
    );
  }
  assertFinite("normalize", hpf);

  let peak = 0;
  for (let i = settle; i < hpf.length; i++) {
    const a = Math.abs(hpf[i]);
    if (a > peak) peak = a;
  }
  if (!(peak >= SILENCE_FLOOR)) {
    throw new StageError("normalize", undefined, "steady-state is silent; cannot normalise");
  }
  const gain = TARGET_PEAK / peak;

  const out = new Float32Array(hpf.length);
  for (let n = 0; n < settle; n++) {
    const w = 0.5 * (1 - Math.cos((Math.PI * n) / settle));
    const v = gain * hpf[n] * w;
    if (Math.abs(v) >= 1.0) {
      throw new StageError(
        "normalize",
        undefined,
        `fade-in sample ${n} reaches ${v} (>= 0 dBFS); refusing to clip`,
      );
    }
    out[n] = v;
  }
  for (let n = settle; n < hpf.length; n++) {
    out[n] = gain * hpf[n];
  }
  return out;
}
