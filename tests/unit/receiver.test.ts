import { describe, expect, it, vi } from "vitest";
import { ConfigError, StageError } from "../../src/audio/offline";
import { bpfSosFor, renderBandpass } from "../../src/audio/receiver";
import { designButterworthBandpass } from "../../src/dsp/sos";
import { createReceiverState } from "../../src/state/receiverState";

// Wiring tests on a stub context. They do NOT verify frequency response or ACR.

interface StubNode {
  kind: string;
  connections: unknown[];
  connect(n: unknown): void;
  start?: ReturnType<typeof vi.fn>;
  buffer?: unknown;
}

function makeNode(kind: string): StubNode {
  const n: StubNode = {
    kind,
    connections: [],
    connect(next: unknown) {
      n.connections.push(next);
    },
  };
  return n;
}

function makeStubContext(outData: Float32Array) {
  const iir: Array<StubNode & { feedforward: number[]; feedback: number[] }> = [];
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
    startRendering: async () => ({
      sampleRate: 48000,
      length: outData.length,
      numberOfChannels: 1,
      getChannelData: () => outData,
    }),
  };
  return { ctx, iir, sources, destination };
}

function fakeRf(over: { sampleRate?: number; channels?: number; length?: number } = {}) {
  return {
    sampleRate: over.sampleRate ?? 48000,
    numberOfChannels: over.channels ?? 1,
    length: over.length ?? 48000,
  } as unknown as AudioBuffer;
}

function options(stubs: Array<ReturnType<typeof makeStubContext>>, out: Float32Array) {
  const factory = vi.fn(() => {
    const s = makeStubContext(out);
    stubs.push(s);
    return s.ctx as unknown as OfflineAudioContext;
  });
  return { factory, opts: { createContext: factory } };
}

describe("bpfSosFor", () => {
  it("tuned A equals designButterworthBandpass(48000, 5500, 10500, 4)", () => {
    const state = createReceiverState().get();
    expect(bpfSosFor(state)).toEqual(designButterworthBandpass(48000, 5500, 10500, 4));
  });
});

describe("renderBandpass wiring", () => {
  const ok = new Float32Array(48000).fill(0.1);

  it("builds 4 IIR sections in series from the SOS, source started at 0", async () => {
    const state = createReceiverState().get();
    const stubs: Array<ReturnType<typeof makeStubContext>> = [];
    const { factory, opts } = options(stubs, ok);
    const rf = fakeRf();
    const out = await renderBandpass(rf, state, opts);
    expect(out.getChannelData(0)).toBe(ok);
    expect(factory).toHaveBeenCalledTimes(1);
    const { iir, sources, destination } = stubs[0];
    const sos = bpfSosFor(state);
    expect(iir).toHaveLength(4);
    iir.forEach((f, i) => {
      const [b0, b1, b2, a1, a2] = sos[i];
      expect(f.feedforward).toEqual([b0, b1, b2]);
      expect(f.feedback).toEqual([1, a1, a2]);
    });
    expect(sources).toHaveLength(1);
    expect(sources[0].buffer).toBe(rf);
    expect(sources[0].connections).toEqual([iir[0]]);
    expect(sources[0].start).toHaveBeenCalledWith(0);
    for (let i = 0; i < 3; i++) expect(iir[i].connections).toEqual([iir[i + 1]]);
    expect(iir[3].connections).toEqual([destination]);
  });

  it("uses a fresh context and fresh nodes on every call", async () => {
    const state = createReceiverState().get();
    const stubs: Array<ReturnType<typeof makeStubContext>> = [];
    const { factory, opts } = options(stubs, ok);
    await renderBandpass(fakeRf(), state, opts);
    await renderBandpass(fakeRf(), state, opts);
    expect(factory).toHaveBeenCalledTimes(2);
    expect(stubs[0].iir.length + stubs[1].iir.length).toBe(8);
    expect(stubs[0].iir[0]).not.toBe(stubs[1].iir[0]);
  });

  it("follows bpfSections", async () => {
    const state = createReceiverState({ bpfSections: 6 }).get();
    const stubs: Array<ReturnType<typeof makeStubContext>> = [];
    const { opts } = options(stubs, ok);
    await renderBandpass(fakeRf(), state, opts);
    expect(stubs[0].iir).toHaveLength(6);
  });

  it("rejects non-48 kHz or stereo input with ConfigError before creating a context", async () => {
    const state = createReceiverState().get();
    const stubs: Array<ReturnType<typeof makeStubContext>> = [];
    const { factory, opts } = options(stubs, ok);
    await expect(renderBandpass(fakeRf({ sampleRate: 44100 }), state, opts)).rejects.toBeInstanceOf(
      ConfigError,
    );
    await expect(renderBandpass(fakeRf({ channels: 2 }), state, opts)).rejects.toBeInstanceOf(
      ConfigError,
    );
    expect(factory).not.toHaveBeenCalled();
  });

  it("reports a non-finite output sample as StageError('bpf')", async () => {
    const state = createReceiverState().get();
    const bad = new Float32Array(48000).fill(0.1);
    bad[5] = Number.NaN;
    const { opts } = options([], bad);
    const err = await renderBandpass(fakeRf(), state, opts).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StageError);
    expect((err as StageError).stage).toBe("bpf");
  });
});
