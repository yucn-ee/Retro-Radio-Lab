import { describe, it, expect, vi } from "vitest";
import {
  BASEBAND_LIMIT_HZ,
  CARRIER_A_HZ,
  CARRIER_AMPLITUDE,
  CARRIER_B_HZ,
  FS,
  MOD_INDEX,
  NYQUIST_HZ,
  TONE_A_HZ,
  TONE_B_HZ,
} from "../../src/config/frequencyPlan";
import { ConfigError, StageError } from "../../src/audio/offline";
import {
  TONE_RENDER_SAMPLES,
  defaultStations,
  renderSynthesis,
  validateStation,
  type StationConfig,
} from "../../src/audio/synthesis";

// These tests cover configuration validation and graph wiring on a stub
// context. They do NOT verify the rendered AM waveform, its peak or the
// sideband positions; that is covered by tasks 5.3 (browser) and 10.1.

const [A, B] = defaultStations() as [StationConfig, StationConfig];

function station(over: Partial<StationConfig> = {}): StationConfig {
  return { ...A, ...over };
}

function toneStation(carrierHz: number, hz: number): StationConfig {
  return station({ carrierHz, modulator: { kind: "tone", hz } });
}

function bufferStation(carrierHz: number, sampleRate = FS): StationConfig {
  return station({
    carrierHz,
    modulator: { kind: "buffer", buffer: { sampleRate } as unknown as AudioBuffer },
  });
}

function configError(fn: () => void): ConfigError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigError);
    expect(e).not.toBeInstanceOf(StageError);
    return e as ConfigError;
  }
  throw new Error("expected ConfigError");
}

describe("defaultStations", () => {
  it("matches the frequency plan constants and the literal values", () => {
    expect(A).toMatchObject({
      id: "A",
      enabled: true,
      carrierHz: CARRIER_A_HZ,
      carrierPhaseRad: 0,
      carrierAmplitude: CARRIER_AMPLITUDE,
      modIndex: MOD_INDEX,
      modulator: { kind: "tone", hz: TONE_A_HZ },
    });
    expect(B).toMatchObject({
      id: "B",
      enabled: true,
      carrierHz: CARRIER_B_HZ,
      carrierPhaseRad: 0,
      carrierAmplitude: CARRIER_AMPLITUDE,
      modIndex: MOD_INDEX,
      modulator: { kind: "tone", hz: TONE_B_HZ },
    });
    expect([A.carrierHz, (A.modulator as { hz: number }).hz]).toEqual([8000, 1000]);
    expect([B.carrierHz, (B.modulator as { hz: number }).hz]).toEqual([16000, 1400]);
    expect(A.carrierAmplitude).toBe(0.25);
    expect(A.modIndex).toBe(0.8);
    expect(TONE_RENDER_SAMPLES).toBe(48000);
  });

  it("applies overrides only to the given station", () => {
    const [a, b] = defaultStations({ B: { modIndex: 0.5, enabled: false } });
    expect(a).toEqual(A);
    expect(b.modIndex).toBe(0.5);
    expect(b.enabled).toBe(false);
    expect(b.carrierHz).toBe(CARRIER_B_HZ);
  });

  it("default stations pass validateStation", () => {
    expect(() => validateStation(A)).not.toThrow();
    expect(() => validateStation(B)).not.toThrow();
  });
});

describe("validateStation: modulation index (Req 1.6)", () => {
  for (const m of [0, 0.8, 1.0]) {
    it(`accepts m = ${m}`, () => {
      expect(() => validateStation(station({ modIndex: m }))).not.toThrow();
    });
  }
  for (const m of [1.0001, 2, -0.1, NaN, Infinity, -Infinity]) {
    it(`rejects m = ${m} with ConfigError (not StageError)`, () => {
      configError(() => validateStation(station({ modIndex: m })));
    });
  }
});

describe("validateStation: carrier, tone and sidebands vs Nyquist", () => {
  it("uses 24000 Hz as the Nyquist limit", () => {
    expect(NYQUIST_HZ).toBe(24000);
  });

  for (const c of [24000, 30000, 0, -1, NaN]) {
    it(`rejects carrierHz = ${c}`, () => {
      configError(() => validateStation(station({ carrierHz: c })));
    });
  }

  it("rejects an upper sideband exactly at Nyquist (carrier 23000, tone 1000)", () => {
    configError(() => validateStation(toneStation(23000, 1000)));
  });
  it("accepts an upper sideband just below Nyquist (carrier 22999, tone 1000 -> 23999)", () => {
    expect(() => validateStation(toneStation(22999, 1000))).not.toThrow();
  });
  it("rejects an upper sideband above Nyquist", () => {
    configError(() => validateStation(toneStation(23500, 1000)));
  });

  it("rejects a lower sideband at zero (carrier 1000, tone 1000)", () => {
    configError(() => validateStation(toneStation(1000, 1000)));
  });
  it("rejects a negative lower sideband (carrier 500, tone 1000)", () => {
    configError(() => validateStation(toneStation(500, 1000)));
  });
  it("accepts a lower sideband just above zero (carrier 1001, tone 1000)", () => {
    expect(() => validateStation(toneStation(1001, 1000))).not.toThrow();
  });

  for (const hz of [0, -1, NaN]) {
    it(`rejects tone hz = ${hz}`, () => {
      configError(() => validateStation(toneStation(8000, hz)));
    });
  }

  it("buffer modulator: carrier 22000 + 2000 = 24000 rejected", () => {
    configError(() => validateStation(bufferStation(22000)));
  });
  it("buffer modulator: carrier 21999 accepted", () => {
    expect(() => validateStation(bufferStation(21999))).not.toThrow();
  });
  it("buffer modulator: lower sideband <= 0 rejected (carrier 2000)", () => {
    expect(BASEBAND_LIMIT_HZ).toBe(2000);
    configError(() => validateStation(bufferStation(2000)));
  });
  it("buffer modulator: sampleRate 44100 rejected, 48000 accepted", () => {
    configError(() => validateStation(bufferStation(8000, 44100)));
    expect(() => validateStation(bufferStation(8000, 48000))).not.toThrow();
  });
});

describe("validateStation: amplitude and phase", () => {
  for (const a of [0, -0.1, NaN, Infinity]) {
    it(`rejects carrierAmplitude = ${a}`, () => {
      configError(() => validateStation(station({ carrierAmplitude: a })));
    });
  }
  for (const p of [NaN, Infinity, -Infinity]) {
    it(`rejects carrierPhaseRad = ${p}`, () => {
      configError(() => validateStation(station({ carrierPhaseRad: p })));
    });
  }
  for (const p of [-Math.PI, 10]) {
    it(`accepts finite carrierPhaseRad = ${p}`, () => {
      expect(() => validateStation(station({ carrierPhaseRad: p }))).not.toThrow();
    });
  }
});

describe("renderSynthesis configuration errors", () => {
  /** A stub that fails the test if a context is ever created. */
  function spyFactory() {
    return vi.fn((_o: OfflineAudioContextOptions): OfflineAudioContext => {
      throw new Error("context must not be created");
    });
  }

  const cases: Array<[string, () => StationConfig[], number]> = [
    ["m > 1", () => defaultStations({ A: { modIndex: 1.5 } }), 100],
    ["m NaN", () => defaultStations({ A: { modIndex: NaN } }), 100],
    ["sideband at Nyquist", () => [toneStation(23000, 1000)], 100],
    ["all stations disabled", () => defaultStations({ A: { enabled: false }, B: { enabled: false } }), 100],
    ["duplicate station ids", () => [A, { ...A }], 100],
    ["peak sum 1.08 > 1", () => defaultStations({ A: { carrierAmplitude: 0.3 }, B: { carrierAmplitude: 0.3 } }), 100],
    ["invalid disabled station (checked even when disabled)", () => [A, { ...B, enabled: false, modIndex: 2 }], 100],
    ["lengthSamples 0", () => defaultStations(), 0],
    ["lengthSamples 1.5", () => defaultStations(), 1.5],
    ["lengthSamples NaN", () => defaultStations(), NaN],
  ];

  for (const [name, make, len] of cases) {
    it(`${name}: rejects with ConfigError, no sync throw, no context created`, async () => {
      const spy = spyFactory();
      let p!: Promise<AudioBuffer>;
      expect(() => {
        p = renderSynthesis(make(), len, { createContext: spy });
        void p.catch(() => {});
      }).not.toThrow();
      await expect(p).rejects.toBeInstanceOf(ConfigError);
      await p.catch((e) => expect(e).not.toBeInstanceOf(StageError));
      expect(spy).not.toHaveBeenCalled();
    });
  }
});

describe("renderSynthesis peak sum limit (A_c (1 + m) summed over enabled stations)", () => {
  function stubOk() {
    const { create } = stubContext();
    return { createContext: create };
  }

  it("accepts the default stations (sum 0.9)", async () => {
    await expect(renderSynthesis(defaultStations(), FS, stubOk())).resolves.toBeDefined();
  });
  it("accepts one station at A_c 0.3 (sum 0.99)", async () => {
    await expect(
      renderSynthesis(defaultStations({ A: { carrierAmplitude: 0.3 } }), FS, stubOk()),
    ).resolves.toBeDefined();
  });
  it("excludes a disabled station from the sum (still validated)", async () => {
    const stations = defaultStations({
      A: { carrierAmplitude: 0.5 },
      B: { enabled: false, carrierAmplitude: 0.9 },
    });
    await expect(renderSynthesis(stations, FS, stubOk())).resolves.toBeDefined();
  });
});

// ---- Graph wiring on a stub context. NOT waveform verification. ----

interface Recorded {
  oscillators: Array<{ type?: string; frequency: { value: number }; started: boolean; wave?: unknown }>;
  gains: Array<{ gain: { value: number } }>;
  waves: Array<{ real: Float32Array; imag: Float32Array; opts: unknown }>;
}

function stubContext(opts: { fail?: unknown } = {}) {
  const rec: Recorded = { oscillators: [], gains: [], waves: [] };
  const out = { sampleRate: FS, length: FS } as unknown as AudioBuffer;
  const node = () => ({ connect: vi.fn(), start: vi.fn() });
  const ctx = {
    destination: {},
    createPeriodicWave: vi.fn((real: Float32Array, imag: Float32Array, o: unknown) => {
      rec.waves.push({ real, imag, opts: o });
      return { real, imag };
    }),
    createOscillator: vi.fn(() => {
      const o = {
        ...node(),
        frequency: { value: 0 },
        started: false,
        setPeriodicWave: vi.fn(),
        type: undefined as string | undefined,
      };
      rec.oscillators.push(o);
      return o;
    }),
    createGain: vi.fn(() => {
      const g = { ...node(), gain: { value: 1 } };
      rec.gains.push(g);
      return g;
    }),
    createBufferSource: vi.fn(() => ({ ...node(), buffer: null })),
    startRendering: vi.fn(() =>
      opts.fail !== undefined ? Promise.reject(opts.fail) : Promise.resolve(out),
    ),
  };
  const create = vi.fn((_o: OfflineAudioContextOptions) => ctx as unknown as OfflineAudioContext);
  return { ctx, create, rec, out };
}

describe("renderSynthesis graph wiring on a stub context (not waveform verification)", () => {
  it("creates one context with mono, 48000 samples, 48 kHz and resolves to the rendered buffer", async () => {
    const { create, out, ctx } = stubContext();
    const res = await renderSynthesis(defaultStations(), TONE_RENDER_SAMPLES, { createContext: create });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toEqual({ numberOfChannels: 1, length: 48000, sampleRate: 48000 });
    expect(res).toBe(out);
    expect(ctx.startRendering).toHaveBeenCalledTimes(1);
  });

  it("builds 2 oscillators (carrier + tone) per enabled tone station", async () => {
    const both = stubContext();
    await renderSynthesis(defaultStations(), FS, { createContext: both.create });
    expect(both.ctx.createOscillator).toHaveBeenCalledTimes(4);

    const one = stubContext();
    await renderSynthesis(defaultStations({ B: { enabled: false } }), FS, { createContext: one.create });
    expect(one.ctx.createOscillator).toHaveBeenCalledTimes(2);
    expect(one.rec.oscillators.map((o) => o.frequency.value).sort((x, y) => x - y)).toEqual([1000, 8000]);
  });

  it("sets amGain to A_c, depth gain to A_c * m, and PeriodicWave arrays [0, sin phi] / [0, cos phi]", async () => {
    for (const phi of [0, Math.PI / 2]) {
      const s = stubContext();
      const st = defaultStations({ A: { carrierPhaseRad: phi, carrierAmplitude: 0.3, modIndex: 0.5 }, B: { enabled: false } });
      await renderSynthesis(st, FS, { createContext: s.create });
      expect(s.rec.gains.map((g) => g.gain.value)).toEqual([0.3, 0.3 * 0.5]);
      expect(s.rec.waves).toHaveLength(1);
      expect(Array.from(s.rec.waves[0].real)).toEqual([0, Math.fround(Math.sin(phi))]);
      expect(Array.from(s.rec.waves[0].imag)).toEqual([0, Math.fround(Math.cos(phi))]);
      expect(s.rec.waves[0].opts).toEqual({ disableNormalization: true });
    }
  });

  it("a rejecting startRendering becomes StageError with stage 'synthesis'", async () => {
    const boom = new Error("render boom");
    const s = stubContext({ fail: boom });
    const e = await renderSynthesis(defaultStations(), FS, { createContext: s.create }).catch((x) => x);
    expect(e).toBeInstanceOf(StageError);
    expect((e as StageError).stage).toBe("synthesis");
    expect((e as StageError).cause).toBe(boom);
  });
});
