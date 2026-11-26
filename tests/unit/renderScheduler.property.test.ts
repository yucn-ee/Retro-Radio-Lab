import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  RECEIVER_STATE_DEFAULTS,
  createRenderScheduler,
  type Scheduler,
  type SchedulerTimer,
} from "../../src/receiver";

/**
 * Feature: receiver-mvp-dsp, Property 15: Render_Generation stale-result guard
 * Validates: Requirements 18.5, 18.6, 18.7
 *
 * Interleavings of requests, timer advances and run resolutions or rejections are modelled
 * as a fast-check command sequence. The scheduler serialises renders (at most one in flight),
 * so "resolve an in-flight run" always has at most one candidate on the real scheduler. The
 * pick index is still part of the command so that a broken variant with concurrent runs would
 * be exercised in arbitrary order.
 */

interface R {
  renderGeneration: number;
  stale: boolean;
}

type Sched = Pick<Scheduler<R>, "requestRender" | "onResult" | "getLatest" | "getGeneration">;
type Factory = (opts: {
  run: (s: unknown, generation: number) => Promise<R>;
  timer: SchedulerTimer;
}) => Sched;

const NUM_RUNS = 200;
const SEED = 20260415;
const S = RECEIVER_STATE_DEFAULTS;

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

function fakeTimer() {
  let next = 1;
  const tasks = new Map<number, () => void>();
  const timer: SchedulerTimer = {
    set: (fn) => {
      const id = next++;
      tasks.set(id, fn);
      return id;
    },
    clear: (h) => {
      tasks.delete(h as number);
    },
  };
  return {
    timer,
    count: () => tasks.size,
    advance() {
      const fns = [...tasks.values()];
      tasks.clear();
      for (const f of fns) f();
    },
  };
}

interface Call {
  generation: number;
  settled: boolean;
  resolve: (r: R) => void;
  reject: (e: unknown) => void;
}

interface Harness {
  s: Sched;
  t: ReturnType<typeof fakeTimer>;
  calls: Call[];
  outcomes: Map<number, "ok" | "rejected">;
  published: R[];
  violations: string[];
}

function makeHarness(factory: Factory): Harness {
  const t = fakeTimer();
  const calls: Call[] = [];
  const run = (_s: unknown, generation: number) =>
    new Promise<R>((resolve, reject) => {
      calls.push({ generation, settled: false, resolve, reject });
    });
  const s = factory({ run, timer: t.timer });
  const h: Harness = { s, t, calls, outcomes: new Map(), published: [], violations: [] };
  s.onResult((r) => {
    const last = h.published.length > 0 ? h.published[h.published.length - 1]! : null;
    if (!r.stale && r.renderGeneration !== s.getGeneration()) {
      h.violations.push(
        `published generation ${r.renderGeneration} but latest requested is ${s.getGeneration()}`,
      );
    }
    if (last !== null && r.renderGeneration < last.renderGeneration) {
      h.violations.push(
        `published generation ${r.renderGeneration} after ${last.renderGeneration}`,
      );
    }
    if (r.stale && last !== null && r.renderGeneration !== last.renderGeneration) {
      h.violations.push(`stale copy has generation ${r.renderGeneration}, expected ${last.renderGeneration}`);
    }
    h.published.push(r);
  });
  return h;
}

function check(h: Harness): void {
  expect(h.violations).toEqual([]);
}

async function settle(h: Harness, pick: number, fail: boolean): Promise<void> {
  const open = h.calls.filter((c) => !c.settled);
  if (open.length === 0) return;
  const c = open[pick % open.length]!;
  c.settled = true;
  if (fail) {
    h.outcomes.set(c.generation, "rejected");
    c.reject(new Error(`fail g${c.generation}`));
  } else {
    h.outcomes.set(c.generation, "ok");
    c.resolve({ renderGeneration: c.generation, stale: false });
  }
  await flush();
}

type Model = Record<string, never>;
type Cmd = fc.AsyncCommand<Model, Harness, false>;

const requestCmd = (): Cmd => ({
  check: () => true,
  run: async (_m, h) => {
    h.s.requestRender(S);
    check(h);
  },
  toString: () => "request",
});
const advanceCmd = (): Cmd => ({
  check: () => true,
  run: async (_m, h) => {
    h.t.advance();
    await flush();
    check(h);
  },
  toString: () => "advance",
});
const settleCmd = (pick: number, fail: boolean): Cmd => ({
  check: () => true,
  run: async (_m, h) => {
    await settle(h, pick, fail);
    check(h);
  },
  toString: () => `${fail ? "reject" : "resolve"}(${pick})`,
});

const commandArbs: fc.Arbitrary<Cmd>[] = [
  fc.constant(requestCmd()),
  fc.constant(advanceCmd()),
  fc.tuple(fc.nat(3), fc.boolean()).map(([p, f]) => settleCmd(p, f)),
];

async function drain(h: Harness): Promise<void> {
  for (let i = 0; i < 200; i++) {
    h.t.advance();
    await flush();
    const open = h.calls.filter((c) => !c.settled);
    if (open.length === 0 && h.t.count() === 0) return;
    for (let j = 0; j < open.length; j++) await settle(h, 0, false);
  }
  throw new Error("did not reach quiescence");
}

function property15(factory: Factory) {
  return fc.asyncProperty(fc.commands(commandArbs, { maxCommands: 40 }), async (cmds) => {
    const h = makeHarness(factory);
    await fc.asyncModelRun(() => ({ model: {} as Model, real: h }), cmds);
    await drain(h);
    check(h);
    const gens = h.published.map((r) => r.renderGeneration);
    for (let i = 1; i < gens.length; i++) expect(gens[i]!).toBeGreaterThanOrEqual(gens[i - 1]!);
    const last = h.s.getGeneration();
    const latest = h.s.getLatest();
    if (last === 0) {
      expect(latest).toBeNull();
    } else if (h.outcomes.get(last) === "rejected") {
      expect(latest === null || latest.stale).toBe(true);
    } else {
      expect(latest).toMatchObject({ renderGeneration: last, stale: false });
    }
  });
}

/** Test-local broken scheduler: same debounce and serial pump, but publishes with no generation check. */
const brokenFactory: Factory = ({ run, timer }) => {
  let generation = 0;
  let pending: number | null = null;
  let inFlight = false;
  let handle: unknown = null;
  let active = false;
  let latest: R | null = null;
  const listeners = new Set<(r: R) => void>();
  const pump = (): void => {
    if (inFlight || active || pending === null) return;
    const g = pending;
    pending = null;
    inFlight = true;
    run(null, g).then(
      (r) => {
        inFlight = false;
        latest = r;
        for (const fn of listeners) fn(r);
        pump();
      },
      () => {
        inFlight = false;
        pump();
      },
    );
  };
  return {
    requestRender() {
      generation += 1;
      pending = generation;
      if (active) timer.clear(handle);
      active = true;
      handle = timer.set(() => {
        active = false;
        handle = null;
        pump();
      }, 150);
      return generation;
    },
    onResult(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    getLatest: () => latest,
    getGeneration: () => generation,
  };
};

const realFactory: Factory = ({ run, timer }) =>
  createRenderScheduler<R>({ run: (s, g) => run(s, g), timer });

describe("Feature: receiver-mvp-dsp, Property 15: Render_Generation stale-result guard", () => {
  it("holds for createRenderScheduler under arbitrary request/advance/resolve/reject interleavings", async () => {
    const details = await fc.check(property15(realFactory), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(
      `P15 real: failed=${details.failed} seed=${details.seed} runs=${details.numRuns} skips=${details.numSkips} counterexample=${String(details.counterexample?.[0])}`,
    );
    expect(details.failed).toBe(false);
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  });

  it("detects a scheduler that publishes without the generation check (mutant check)", async () => {
    const details = await fc.check(property15(brokenFactory), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(
      `P15 mutant noGuard: failed=${details.failed} seed=${details.seed} runs=${details.numRuns} counterexample=${String(details.counterexample?.[0])} error=${String(details.errorInstance)}`,
    );
    expect(details.failed).toBe(true);
  });
});
