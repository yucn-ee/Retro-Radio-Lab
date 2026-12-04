import { describe, it, expect, vi } from "vitest";
import { CARRIER_A_HZ, CARRIER_B_HZ, FS, MOD_INDEX, TONE_B_HZ } from "../../src/config/frequencyPlan";
import { designButterworthHighpass, designButterworthLowpass } from "../../src/dsp/sos";
import { StageError } from "../../src/audio/offline";
import {
  REFERENCE_PLAYBACK_GAIN,
  SPEECH_CLIP_URL,
  SpeechClipMissingError,
  downmixToMono,
  loadSpeechClip,
  peakNormalize,
  referencePlaybackSamples,
  renderSpeechPrefilter,
  runSpeechRun,
  speechLengthSamples,
  type ClipResponseLike,
  type DecodedClipLike,
} from "../../src/audio/speech";

describe("peakNormalize", () => {
  it("scales to max |y| = 1 without changing shape or the input", () => {
    const x = new Float32Array([0.1, -0.2, 0.05, 0.2, 0]);
    const copy = x.slice();
    const y = peakNormalize(x);
    expect(Math.max(...Array.from(y).map(Math.abs))).toBeCloseTo(1, 7);
    for (let i = 0; i < x.length; i++) expect(y[i]).toBeCloseTo(x[i] / 0.2, 6);
    expect(Array.from(x)).toEqual(Array.from(copy));
  });

  it("handles a negative peak", () => {
    const y = peakNormalize(new Float32Array([0.1, -0.5, 0.25]));
    expect(y[1]).toBeCloseTo(-1, 7);
    expect(y[2]).toBeCloseTo(0.5, 7);
  });

  it("throws StageError speech for a silent clip", () => {
    let err: unknown;
    try {
      peakNormalize(new Float32Array(100));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(StageError);
    expect((err as StageError).stage).toBe("speech");
    expect((err as StageError).message).toContain("silent");
  });

  it("keeps A_c (1 + m x) at or above 0.2 A_c after normalisation (m = 0.8)", () => {
    const x = new Float32Array(2000);
    for (let i = 0; i < x.length; i++) x[i] = 0.37 * Math.sin(i * 0.05) - 0.1 * Math.cos(i * 0.31);
    const y = peakNormalize(x);
    let min = Infinity;
    for (const v of y) min = Math.min(min, 1 + MOD_INDEX * v);
    expect(min).toBeGreaterThanOrEqual(0.2 - 1e-6);
  });
});

describe("downmixToMono", () => {
  it("averages two channels", () => {
    const out = downmixToMono([new Float32Array([1, 0.5, -1]), new Float32Array([0, 0.5, 1])]);
    expect(Array.from(out)).toEqual([0.5, 0.5, 0]);
  });
  it("passes a mono channel through as a copy", () => {
    const ch = new Float32Array([0.1, 0.2]);
    const out = downmixToMono([ch]);
    expect(Array.from(out)).toEqual(Array.from(ch));
    expect(out).not.toBe(ch);
  });
});

describe("speechLengthSamples", () => {
  it("is round((0.1 + d + 0.1) fs) and at least clip + 4800 samples", () => {
    expect(speechLengthSamples(3)).toBe(153600);
    expect(speechLengthSamples(3)).toBeGreaterThanOrEqual(3 * FS + 4800);
  });
});

function response(init: Partial<ClipResponseLike> & { type?: string }): ClipResponseLike {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    headers: { get: (n: string) => (n.toLowerCase() === "content-type" ? (init.type ?? "audio/wav") : null) },
    arrayBuffer: init.arrayBuffer ?? (async () => new ArrayBuffer(16)),
  };
}

async function missing(p: Promise<unknown>): Promise<SpeechClipMissingError> {
  try {
    await p;
  } catch (e) {
    return e as SpeechClipMissingError;
  }
  throw new Error("expected rejection");
}

describe("loadSpeechClip", () => {
  it("requests the public clip URL and returns the bytes for an audio response", async () => {
    const fetchFn = vi.fn(async (_u: string) => response({}));
    const buf = await loadSpeechClip(fetchFn);
    expect(fetchFn).toHaveBeenCalledWith(SPEECH_CLIP_URL);
    expect(buf.byteLength).toBe(16);
  });

  for (const [name, fetchFn] of [
    ["404", async () => response({ ok: false, status: 404 })],
    ["network error", async () => Promise.reject(new TypeError("Failed to fetch"))],
    ["text/html", async () => response({ type: "text/html; charset=utf-8" })],
  ] as const) {
    it(`throws SpeechClipMissingError for ${name}`, async () => {
      const err = await missing(loadSpeechClip(fetchFn));
      expect(err).toBeInstanceOf(SpeechClipMissingError);
      expect(err).toBeInstanceOf(StageError);
      expect(err.stage).toBe("speech");
      expect(err.message).toBe("speech clip not provided");
    });
  }
});

// ---- Render P wiring with a stub context ----

interface Rec {
  filters: { b: number[]; a: number[] }[];
  starts: number[];
  contexts: OfflineAudioContextOptions[];
  clip: Float32Array | null;
}

function makeRenderStub(decoded: DecodedClipLike, rendered: Float32Array) {
  const rec: Rec = { filters: [], starts: [], contexts: [], clip: null };
  const node = () => ({ connect: vi.fn() });
  const createContext = (opts: OfflineAudioContextOptions): OfflineAudioContext => {
    rec.contexts.push(opts);
    const ctx = {
      destination: {},
      decodeAudioData: async () => decoded,
      createBuffer: (_c: number, length: number) => {
        const data = new Float32Array(length);
        rec.clip = data;
        return { getChannelData: () => data };
      },
      createBufferSource: () => ({
        ...node(),
        buffer: null,
        start: (t: number) => rec.starts.push(t),
      }),
      createIIRFilter: (b: number[], a: number[]) => {
        rec.filters.push({ b, a });
        return node();
      },
      startRendering: async () => ({
        sampleRate: FS,
        length: opts.length,
        getChannelData: () => rendered,
      }),
    };
    return ctx as unknown as OfflineAudioContext;
  };
  return { rec, createContext };
}

function decodedClip(seconds: number): DecodedClipLike {
  const n = Math.round(seconds * FS);
  const l = new Float32Array(n).fill(0.2);
  const r = new Float32Array(n).fill(0.4);
  return {
    sampleRate: FS,
    length: n,
    numberOfChannels: 2,
    getChannelData: (c: number) => (c === 0 ? l : r),
  };
}

describe("renderSpeechPrefilter wiring", () => {
  it("builds HPF 80 Hz (1 section) + LPF 1700 Hz (4 sections), starts at 0.1 s, and normalises", async () => {
    const d = 3;
    const length = speechLengthSamples(d);
    const rendered = new Float32Array(length);
    rendered[10000] = 0.25;
    rendered[20000] = -0.5;
    const { rec, createContext } = makeRenderStub(decodedClip(d), rendered);

    const res = await renderSpeechPrefilter(new ArrayBuffer(8), { createContext });

    // Decode context (1 sample) then render context.
    const renderCtx = rec.contexts[rec.contexts.length - 1];
    expect(renderCtx.sampleRate).toBe(FS);
    expect(renderCtx.numberOfChannels).toBe(1);
    expect(renderCtx.length).toBe(153600);
    expect(res.lengthSamples).toBe(153600);
    expect(res.clipDurationS).toBeCloseTo(3, 9);

    const hpf = designButterworthHighpass(FS, 80, 2);
    const lpf = designButterworthLowpass(FS, 1700, 8);
    const expected = [...hpf, ...lpf];
    expect(rec.filters.length).toBe(5);
    expect(hpf.length).toBe(1);
    expect(lpf.length).toBe(4);
    expected.forEach(([b0, b1, b2, a1, a2], i) => {
      expect(rec.filters[i].b).toEqual([b0, b1, b2]);
      expect(rec.filters[i].a).toEqual([1, a1, a2]);
    });
    expect(rec.starts).toEqual([0.1]);
    // Mono downmix: average of 0.2 and 0.4.
    expect(rec.clip?.[0]).toBeCloseTo(0.3, 6);

    expect(res.peakBefore).toBeCloseTo(0.5, 7);
    const out = res.modulator.getChannelData(0);
    expect(out[20000]).toBeCloseTo(-1, 7);
    expect(out[10000]).toBeCloseTo(0.5, 7);
  });

  it("maps a decode rejection to a speech StageError (SpeechClipMissingError)", async () => {
    const err = await missing(
      renderSpeechPrefilter(new ArrayBuffer(8), {
        decode: async () => {
          throw new Error("EncodingError");
        },
      }),
    );
    expect(err).toBeInstanceOf(StageError);
    expect(err.stage).toBe("speech");
    expect(err.message).toBe("speech clip not provided");
  });
});

// ---- Speech run wiring ----

describe("runSpeechRun wiring", () => {
  const modulator = {
    sampleRate: FS,
    length: 20000,
    numberOfChannels: 1,
    getChannelData: () => new Float32Array(20000),
  } as unknown as AudioBuffer;

  for (const [tuning, center] of [
    ["A", CARRIER_A_HZ],
    ["B", CARRIER_B_HZ],
  ] as const) {
    it(`tuned ${tuning}: A carries the buffer, B keeps its tone, output is the normalise step's result`, async () => {
      const rf = { marker: "rf" } as unknown as AudioBuffer;
      const hpf = new Float32Array([1, 2, 3]);
      const marker = new Float32Array([9, 9, 9]);
      const synthesize = vi.fn(async (_s: unknown, _n: number) => rf);
      const receive = vi.fn(async (_rf: AudioBuffer, _st: unknown) => ({
        bpf: new Float32Array(0),
        rectifier: new Float32Array(0),
        lpf: new Float32Array(0),
        hpf,
        sampleRate: FS as 48000,
      }));
      const normalize = vi.fn((_h: Float32Array, _fs: number) => marker);

      const res = await runSpeechRun(modulator, tuning, {
        synthesize: synthesize as never,
        receive: receive as never,
        normalize,
      });

      const stations = synthesize.mock.calls[0][0] as {
        id: string;
        enabled: boolean;
        modIndex: number;
        modulator: { kind: string; hz?: number; buffer?: unknown };
      }[];
      const a = stations.find((s) => s.id === "A")!;
      const b = stations.find((s) => s.id === "B")!;
      expect(a.modulator.kind).toBe("buffer");
      expect(a.modulator.buffer).toBe(modulator);
      expect(b.modulator).toEqual({ kind: "tone", hz: TONE_B_HZ });
      expect(a.enabled && b.enabled).toBe(true);
      expect(a.modIndex).toBe(0.8);
      expect(synthesize.mock.calls[0][1]).toBe(modulator.length);

      expect(receive.mock.calls[0][0]).toBe(rf);
      expect((receive.mock.calls[0][1] as { bpfCenterHz: number }).bpfCenterHz).toBe(center);
      expect(normalize).toHaveBeenCalledWith(hpf, FS);
      expect(res.samples).toBe(marker);
      expect(res.lengthSamples).toBe(modulator.length);
    });
  }
});

describe("referencePlaybackSamples", () => {
  it("returns a -3 dBFS copy and leaves the modulator untouched", () => {
    const data = new Float32Array([1, -1, 0.5]);
    const buf = { getChannelData: () => data } as unknown as AudioBuffer;
    const ref = referencePlaybackSamples(buf);
    expect(ref).not.toBe(data);
    expect(ref[0]).toBeCloseTo(REFERENCE_PLAYBACK_GAIN, 6);
    expect(Math.max(...Array.from(ref).map(Math.abs))).toBeLessThanOrEqual(1);
    expect(Array.from(data)).toEqual([1, -1, 0.5]);
  });
});
