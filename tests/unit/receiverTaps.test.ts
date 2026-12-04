import { describe, expect, it, vi } from "vitest";
import { ConfigError, StageError } from "../../src/audio/offline";
import { bpfSosFor, renderReceiver } from "../../src/audio/receiver";
import { designButterworthHighpass, designButterworthLowpass } from "../../src/dsp/sos";
import { createReceiverState } from "../../src/state/receiverState";

// Wiring and error-handling tests on a stub context. They do NOT verify signal correctness.

interface Conn {
  target: unknown;
  output?: number;
  input?: number;
}

interface StubNode {
  kind: string;
  connections: Conn[];
  connect(target: unknown, output?: number, input?: number): void;
  [key: string]: unknown;
}

function makeNode(kind: string): StubNode {
  const n: StubNode = {
    kind,
    connections: [],
    connect(target, output, input) {
      n.connections.push({ target, output, input });
    },
  };
  return n;
}

const LENGTH = 48000;

function makeStub(channels: Float32Array[]) {
  const iir: StubNode[] = [];
  const shapers: StubNode[] = [];
  const mergers: Array<StubNode & { inputs: number }> = [];
  const sources: StubNode[] = [];
  const destination = makeNode("destination");
  const ctx = {
    destination,
    createBufferSource() {
      const n = makeNode("source");
      n.start = vi.fn();
      sources.push(n);
      return n;
    },
    createIIRFilter(feedforward: number[], feedback: number[]) {
      const n = Object.assign(makeNode("iir"), { feedforward, feedback });
      iir.push(n);
      return n;
    },
    createWaveShaper() {
      const n = makeNode("shaper");
      shapers.push(n);
      return n;
    },
    createChannelMerger(inputs: number) {
      const n = Object.assign(makeNode("merger"), { inputs });
      mergers.push(n);
      return n;
    },
    startRendering: async () => ({
      sampleRate: 48000,
      length: LENGTH,
      numberOfChannels: 4,
      getChannelData: (k: number) => channels[k],
    }),
  };
  return { ctx, iir, shapers, mergers, sources, destination };
}

type Stub = ReturnType<typeof makeStub>;

function okChannels(): Float32Array[] {
  return [0.5, 0.25, 0.1, 0.01].map((v, k) => new Float32Array(LENGTH).fill(v + k * 0));
}

function setup(channels: Float32Array[] = okChannels()) {
  const stubs: Stub[] = [];
  const factory = vi.fn((_o: OfflineAudioContextOptions) => {
    const s = makeStub(channels);
    stubs.push(s);
    return s.ctx as unknown as OfflineAudioContext;
  });
  return { stubs, factory, opts: { createContext: factory } };
}

function fakeRf(over: { sampleRate?: number; channels?: number } = {}) {
  return {
    sampleRate: over.sampleRate ?? 48000,
    numberOfChannels: over.channels ?? 1,
    length: LENGTH,
  } as unknown as AudioBuffer;
}

const state = createReceiverState().get();

describe("renderReceiver wiring", () => {
  it("builds 4 BPF + 2 LPF + 1 HPF sections with the designed coefficients", async () => {
    const { stubs, opts } = setup();
    await renderReceiver(fakeRf(), state, opts);
    const { iir } = stubs[0];
    expect(iir).toHaveLength(7);
    const expected = [
      ...bpfSosFor(state),
      ...designButterworthLowpass(48000, 2500, 4),
      ...designButterworthHighpass(48000, 20, 2),
    ];
    iir.forEach((f, i) => {
      const [b0, b1, b2, a1, a2] = expected[i];
      expect(f.feedforward).toEqual([b0, b1, b2]);
      expect(f.feedback).toEqual([1, a1, a2]);
    });
  });

  it("wires source -> BPF -> shaper -> LPF -> HPF in series", async () => {
    const { stubs, opts } = setup();
    const rf = fakeRf();
    await renderReceiver(rf, state, opts);
    const { iir, shapers, sources } = stubs[0];
    const targetsOf = (n: StubNode) =>
      n.connections.filter((c) => c.output === undefined).map((c) => c.target);
    expect(sources).toHaveLength(1);
    expect(sources[0].buffer).toBe(rf);
    expect(sources[0].start).toHaveBeenCalledWith(0);
    expect(targetsOf(sources[0])).toEqual([iir[0]]);
    for (const i of [0, 1, 2]) expect(targetsOf(iir[i])).toEqual([iir[i + 1]]);
    expect(targetsOf(iir[3])).toEqual([shapers[0]]);
    expect(targetsOf(shapers[0])).toEqual([iir[4]]);
    expect(targetsOf(iir[4])).toEqual([iir[5]]);
    expect(targetsOf(iir[5])).toEqual([iir[6]]);
    expect(targetsOf(iir[6])).toEqual([]);
  });

  it("uses the [1, 0, 1] curve with oversample 'none'; shaper input is only the last BPF section", async () => {
    const { stubs, opts } = setup();
    await renderReceiver(fakeRf(), state, opts);
    const { iir, shapers, sources } = stubs[0];
    expect(shapers).toHaveLength(1);
    const curve = shapers[0].curve as Float32Array;
    expect(curve).toBeInstanceOf(Float32Array);
    expect(Array.from(curve)).toEqual([1, 0, 1]);
    expect(shapers[0].oversample).toBe("none");
    const nodes: StubNode[] = [...sources, ...iir, ...shapers];
    const incoming = nodes.filter((n) => n.connections.some((c) => c.target === shapers[0]));
    expect(incoming).toEqual([iir[3]]);
  });

  it("taps merger inputs 0..3 from BPF, shaper, LPF, HPF; merger -> 4 discrete channels", async () => {
    const { stubs, factory, opts } = setup();
    await renderReceiver(fakeRf(), state, opts);
    const { iir, shapers, mergers, destination } = stubs[0];
    expect(factory).toHaveBeenCalledWith({ numberOfChannels: 4, length: LENGTH, sampleRate: 48000 });
    expect(mergers).toHaveLength(1);
    expect(mergers[0].inputs).toBe(4);
    const tapSources = [iir[3], shapers[0], iir[5], iir[6]];
    tapSources.forEach((n, k) => {
      const toMerger = n.connections.filter((c) => c.target === mergers[0]);
      expect(toMerger).toEqual([{ target: mergers[0], output: 0, input: k }]);
    });
    expect(mergers[0].connections).toEqual([
      { target: destination, output: undefined, input: undefined },
    ]);
    expect(destination.channelCount).toBe(4);
    expect(destination.channelInterpretation).toBe("discrete");
  });

  it("uses a fresh context and nodes per call", async () => {
    const { stubs, factory, opts } = setup();
    await renderReceiver(fakeRf(), state, opts);
    await renderReceiver(fakeRf(), state, opts);
    expect(factory).toHaveBeenCalledTimes(2);
    expect(stubs[0].iir[0]).not.toBe(stubs[1].iir[0]);
  });

  it("returns copies of channels 0..3 at 48000 Hz", async () => {
    const channels = okChannels();
    const { opts } = setup(channels);
    const taps = await renderReceiver(fakeRf(), state, opts);
    expect(taps.sampleRate).toBe(48000);
    expect(taps.bpf[0]).toBeCloseTo(0.5);
    expect(taps.rectifier[0]).toBeCloseTo(0.25);
    expect(taps.lpf[0]).toBeCloseTo(0.1);
    expect(taps.hpf[0]).toBeCloseTo(0.01);
    expect(taps.bpf).not.toBe(channels[0]);
    expect(taps.bpf).toHaveLength(LENGTH);
  });
});

describe("renderReceiver errors", () => {
  it("rejects non-48 kHz or stereo rf with ConfigError before creating a context", async () => {
    const { factory, opts } = setup();
    await expect(renderReceiver(fakeRf({ sampleRate: 44100 }), state, opts)).rejects.toBeInstanceOf(
      ConfigError,
    );
    await expect(renderReceiver(fakeRf({ channels: 2 }), state, opts)).rejects.toBeInstanceOf(
      ConfigError,
    );
    expect(factory).not.toHaveBeenCalled();
  });

  it.each([
    [0, "bpf"],
    [1, "rectifier"],
    [2, "lpf"],
    [3, "hpf"],
  ])("NaN in channel %i gives StageError('%s')", async (k, stage) => {
    const channels = okChannels();
    channels[k][7] = Number.NaN;
    const { opts } = setup(channels);
    const err = await renderReceiver(fakeRf(), state, opts).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StageError);
    expect((err as StageError).stage).toBe(stage);
  });

  it.each([1.0, 1.2])("BPF peak %f gives StageError('bpf')", async (peak) => {
    const channels = okChannels();
    channels[0][100] = -peak;
    const { opts } = setup(channels);
    const err = await renderReceiver(fakeRf(), state, opts).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StageError);
    expect((err as StageError).stage).toBe("bpf");
  });

  it("BPF peak 0.999 resolves", async () => {
    const channels = okChannels();
    channels[0][100] = 0.999;
    const { opts } = setup(channels);
    await expect(renderReceiver(fakeRf(), state, opts)).resolves.toBeDefined();
  });

  it("render rejection becomes StageError('receiver') with cause", async () => {
    const boom = new Error("boom");
    const factory = vi.fn(() => {
      const s = makeStub(okChannels());
      s.ctx.startRendering = async () => {
        throw boom;
      };
      return s.ctx as unknown as OfflineAudioContext;
    });
    const err = await renderReceiver(fakeRf(), state, { createContext: factory }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(StageError);
    expect((err as StageError).stage).toBe("receiver");
    expect((err as StageError).cause).toBe(boom);
  });
});
