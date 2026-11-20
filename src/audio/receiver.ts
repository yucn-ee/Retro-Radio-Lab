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
 * The detector (rectifier, LPF, HPF, taps) is task 6.2 and is not here.
 */
import { FS, bpfEdgesHz } from "../config/frequencyPlan";
import { designButterworthBandpass, type Sos } from "../dsp/sos";
import type { ReceiverStateData } from "../state/receiverState";
import { ConfigError, assertFinite, renderOffline, type RenderOptions } from "./offline";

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
export function buildBandpassChain(ctx: BaseAudioContext, sos: Sos): BandpassChain {
  if (sos.length === 0) throw new RangeError("buildBandpassChain: sos must not be empty");
  const sections: IIRFilterNode[] = sos.map(([b0, b1, b2, a1, a2]) =>
    ctx.createIIRFilter([b0, b1, b2], [1, a1, a2]),
  );
  for (let i = 0; i + 1 < sections.length; i++) {
    sections[i].connect(sections[i + 1]);
  }
  return { input: sections[0], output: sections[sections.length - 1], sections };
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
