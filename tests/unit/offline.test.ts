import { describe, it, expect, vi, type Mock } from "vitest";
import { FS } from "../../src/config/frequencyPlan";
import {
  ConfigError,
  StageError,
  assertFinite,
  renderOffline,
} from "../../src/audio/offline";

// Node has no OfflineAudioContext, so these tests use local stubs and casts.

function fakeBuffer(sampleRate: number, length: number, numberOfChannels = 1): AudioBuffer {
  return {
    sampleRate,
    length,
    numberOfChannels,
    getChannelData: () => new Float32Array(length),
  } as unknown as AudioBuffer;
}

interface Harness {
  log: string[];
  create: Mock<(opts: OfflineAudioContextOptions) => OfflineAudioContext>;
  ctx: OfflineAudioContext;
  startRendering: Mock<() => Promise<AudioBuffer>>;
}

function harness(render: () => Promise<AudioBuffer>): Harness {
  const log: string[] = [];
  const startRendering = vi.fn(() => {
    log.push("startRendering");
    return render();
  });
  const ctx = { marker: "stub-ctx", startRendering } as unknown as OfflineAudioContext;
  const create = vi.fn((_opts: OfflineAudioContextOptions) => {
    log.push("create");
    return ctx;
  });
  return { log, create, ctx, startRendering };
}

describe("assertFinite", () => {
  it("accepts finite buffers, including empty, 0, -0 and large values", () => {
    expect(() => assertFinite("s", new Float32Array(0))).not.toThrow();
    expect(() => assertFinite("s", new Float32Array([0, -0, 1e30, -1e30, 0.5]))).not.toThrow();
  });

  for (const [name, bad] of [
    ["NaN", NaN],
    ["+Infinity", Infinity],
    ["-Infinity", -Infinity],
  ] as const) {
    it(`throws StageError naming stage and index for ${name}`, () => {
      const buf = new Float32Array([0, 1, 2, bad, 4]);
      let err: unknown;
      try {
        assertFinite("synthesis", buf);
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(StageError);
      expect(err).toBeInstanceOf(Error);
      const se = err as StageError;
      expect(se.stage).toBe("synthesis");
      expect(se.message).toContain("synthesis");
      expect(se.message).toContain("3");
    });
  }
});

describe("renderOffline context options", () => {
  it("passes numberOfChannels 1 by default, length and sampleRate 48000", async () => {
    const out = fakeBuffer(FS, 100);
    const h = harness(async () => out);
    await renderOffline("s", { lengthSamples: 100 }, () => {}, { createContext: h.create });
    expect(h.create).toHaveBeenCalledTimes(1);
    expect(h.create.mock.calls[0][0]).toEqual({
      numberOfChannels: 1,
      length: 100,
      sampleRate: 48000,
    });
    expect(h.create.mock.calls[0][0].sampleRate).toBe(FS);
  });

  it("passes an explicit numberOfChannels through", async () => {
    const h = harness(async () => fakeBuffer(FS, 10, 4));
    await renderOffline("s", { lengthSamples: 10, numberOfChannels: 4 }, () => {}, {
      createContext: h.create,
    });
    expect(h.create.mock.calls[0][0]).toEqual({
      numberOfChannels: 4,
      length: 10,
      sampleRate: 48000,
    });
  });
});

describe("renderOffline config validation", () => {
  const badLengths = [0, -1, 1.5, NaN, Infinity];
  const badChannels = [0, 1.5, -1];

  for (const n of badLengths) {
    it(`rejects lengthSamples=${n} with ConfigError and never creates a context`, async () => {
      const h = harness(async () => fakeBuffer(FS, 1));
      const p = renderOffline("s", { lengthSamples: n }, () => {}, { createContext: h.create });
      await expect(p).rejects.toBeInstanceOf(ConfigError);
      await p.catch((e) => expect(e).not.toBeInstanceOf(StageError));
      expect(h.create).not.toHaveBeenCalled();
    });
  }

  for (const c of badChannels) {
    it(`rejects numberOfChannels=${c} with ConfigError and never creates a context`, async () => {
      const h = harness(async () => fakeBuffer(FS, 1));
      const p = renderOffline("s", { lengthSamples: 1, numberOfChannels: c }, () => {}, {
        createContext: h.create,
      });
      await expect(p).rejects.toBeInstanceOf(ConfigError);
      await p.catch((e) => expect(e).not.toBeInstanceOf(StageError));
      expect(h.create).not.toHaveBeenCalled();
    });
  }
});

describe("renderOffline ordering and success", () => {
  it("awaits an async build before startRendering", async () => {
    const h = harness(async () => fakeBuffer(FS, 5));
    let received: unknown;
    await renderOffline(
      "s",
      { lengthSamples: 5 },
      async (ctx) => {
        received = ctx;
        h.log.push("build:start");
        await new Promise((r) => setTimeout(r, 5));
        h.log.push("build:end");
      },
      { createContext: h.create },
    );
    expect(h.log).toEqual(["create", "build:start", "build:end", "startRendering"]);
    expect(h.startRendering).toHaveBeenCalledTimes(1);
    expect(received).toBe(h.ctx);
  });

  it("runs a synchronous build before startRendering", async () => {
    const h = harness(async () => fakeBuffer(FS, 5));
    let received: unknown;
    await renderOffline(
      "s",
      { lengthSamples: 5 },
      (ctx) => {
        received = ctx;
        h.log.push("build");
      },
      { createContext: h.create },
    );
    expect(h.log).toEqual(["create", "build", "startRendering"]);
    expect(h.startRendering).toHaveBeenCalledTimes(1);
    expect(received).toBe(h.ctx);
  });

  it("returns the very buffer resolved by startRendering", async () => {
    const out = fakeBuffer(FS, 7, 2);
    const h = harness(async () => out);
    const res = await renderOffline("s", { lengthSamples: 7, numberOfChannels: 2 }, () => {}, {
      createContext: h.create,
    });
    expect(res).toBe(out);
  });
});

describe("renderOffline failures become StageError", () => {
  function expectWrapped(e: unknown, original: unknown, originalMsg: string): void {
    expect(e).toBeInstanceOf(StageError);
    const se = e as StageError;
    expect(se.stage).toBe("filter");
    expect(se.cause).toBe(original);
    expect(se.message).toContain("filter");
    expect(se.message).toContain(originalMsg);
  }

  async function run(p: Promise<unknown>): Promise<unknown> {
    try {
      await p;
    } catch (e) {
      return e;
    }
    throw new Error("expected rejection");
  }

  it("wraps a throwing context factory", async () => {
    const orig = new Error("no context");
    const e = await run(
      renderOffline("filter", { lengthSamples: 4 }, () => {}, {
        createContext: () => {
          throw orig;
        },
      }),
    );
    expectWrapped(e, orig, "no context");
  });

  it("wraps a synchronously throwing build", async () => {
    const orig = new Error("build boom");
    const h = harness(async () => fakeBuffer(FS, 4));
    const e = await run(
      renderOffline(
        "filter",
        { lengthSamples: 4 },
        () => {
          throw orig;
        },
        { createContext: h.create },
      ),
    );
    expectWrapped(e, orig, "build boom");
    expect(h.startRendering).not.toHaveBeenCalled();
  });

  it("wraps a rejected build promise", async () => {
    const orig = new Error("async build boom");
    const h = harness(async () => fakeBuffer(FS, 4));
    const e = await run(
      renderOffline("filter", { lengthSamples: 4 }, () => Promise.reject(orig), {
        createContext: h.create,
      }),
    );
    expectWrapped(e, orig, "async build boom");
  });

  it("wraps a rejecting startRendering after build already ran", async () => {
    const orig = new Error("render boom");
    const h = harness(() => Promise.reject(orig));
    const build = vi.fn();
    const e = await run(
      renderOffline("filter", { lengthSamples: 4 }, build, { createContext: h.create }),
    );
    expectWrapped(e, orig, "render boom");
    expect(build).toHaveBeenCalledTimes(1);
    expect(h.log).toEqual(["create", "startRendering"]);
  });

  it("preserves a non-Error rejection value in cause", async () => {
    const h = harness(() => Promise.reject("plain string"));
    const e = await run(
      renderOffline("filter", { lengthSamples: 4 }, () => {}, { createContext: h.create }),
    );
    expectWrapped(e, "plain string", "plain string");
  });
});

describe("renderOffline output mismatch", () => {
  it("rejects a buffer with the wrong sample rate", async () => {
    const h = harness(async () => fakeBuffer(44100, 8));
    const e = await renderOffline("mix", { lengthSamples: 8 }, () => {}, {
      createContext: h.create,
    }).catch((x) => x);
    expect(e).toBeInstanceOf(StageError);
    expect((e as StageError).stage).toBe("mix");
    expect((e as StageError).cause).toBeUndefined();
  });

  it("rejects a buffer with the wrong length", async () => {
    const h = harness(async () => fakeBuffer(FS, 7));
    const e = await renderOffline("mix", { lengthSamples: 8 }, () => {}, {
      createContext: h.create,
    }).catch((x) => x);
    expect(e).toBeInstanceOf(StageError);
    expect((e as StageError).stage).toBe("mix");
    expect((e as StageError).cause).toBeUndefined();
  });
});

describe("renderOffline StageError wrapping", () => {
  it("does not double-wrap a StageError of the same stage (same instance rethrown)", async () => {
    const orig = new Error("inner");
    const inner = new StageError("synthesis", orig);
    const h = harness(async () => fakeBuffer(FS, 4));
    const e = await renderOffline(
      "synthesis",
      { lengthSamples: 4 },
      () => {
        throw inner;
      },
      { createContext: h.create },
    ).catch((x) => x);
    expect(e).toBe(inner);
    expect((e as StageError).cause).toBe(orig);
  });

  it("wraps a StageError of a different stage (outer stage differs, inner kept as cause)", async () => {
    const inner = new StageError("speech", new Error("x"));
    const h = harness(async () => fakeBuffer(FS, 4));
    const e = await renderOffline(
      "synthesis",
      { lengthSamples: 4 },
      () => {
        throw inner;
      },
      { createContext: h.create },
    ).catch((x) => x);
    expect(e).not.toBe(inner);
    expect(e).toBeInstanceOf(StageError);
    expect((e as StageError).stage).toBe("synthesis");
    expect((e as StageError).cause).toBe(inner);
  });
});

describe("renderOffline default context factory", () => {
  it("without a global OfflineAudioContext rejects with StageError caused by ReferenceError", async () => {
    expect(typeof (globalThis as Record<string, unknown>).OfflineAudioContext).toBe("undefined");
    const e = await renderOffline("s", { lengthSamples: 4 }, () => {}).catch((x) => x);
    expect(e).toBeInstanceOf(StageError);
    expect((e as StageError).stage).toBe("s");
    expect((e as StageError).cause).toBeInstanceOf(ReferenceError);
  });
});
