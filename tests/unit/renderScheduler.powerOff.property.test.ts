import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  RECEIVER_STATE_DEFAULTS,
  createRenderScheduler,
  type Scheduler,
  type SchedulerTimer,
} from "../../src/receiver";

/**
 * Feature: receiver-mvp-dsp, Property 15 (power-off extension): Render_Generation stale-result guard
 * Validates: Requirements 18.5, 18.6, 18.7
 *
 * Extends the Property 15 command model with `powerOff` / `powerOn`. Invariant: no published result
 * ever has a generation from before the latest power-off, and getLatest() is never a pre-power-off result.
 */

interface R {
  renderGeneration: number;
  stale: boolean;
}

type Sched = Pick<Scheduler<R>, "requestRender" | "onResult" | "getLatest" | "getGeneration" | "invalidate">;
type Factory = (opts: { run: (s: unknown, generation: number) => Promise<R>; timer: SchedulerTimer }) => Sched;

const NUM_RUNS = 200;
const SEED = 20260417;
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
  published: R[];
  /** Highest generation that existed at the latest power-off (published results must exceed it). */
  boundary: number;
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
  const h: Harness = { s, t, calls, published: [], boundary: 0, violations: [] };
  s.onResult((r) => {
    if (r.renderGeneration <= h.boundary) {
      h.violations.push(`published generation ${r.renderGeneration} <= power-off boundary ${h.boundary}`);
    }
    h.published.push(r);
  });
  return h;
}

interface Model {
  power: boolean;
}
type Cmd = fc.AsyncCommand<Model, Harness, false>;

const check = (h: Harness) => expect(h.violations).toEqual([]);

const requestCmd = (): Cmd => ({
  check: (m) => m.power,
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
async function settle(h: Harness, pick: number, fail: boolean): Promise<void> {
  const open = h.calls.filter((c) => !c.settled);
  if (open.length === 0) return;
  const c = open[pick % open.length]!;
  c.settled = true;
  if (fail) c.reject(new Error(`fail g${c.generation}`));
  else c.resolve({ renderGeneration: c.generation, stale: false });
  await flush();
}
const settleCmd = (pick: number, fail: boolean): Cmd => ({
  check: () => true,
  run: async (_m, h) => {
    await settle(h, pick, fail);
    check(h);
  },
  toString: () => `${fail ? "reject" : "resolve"}(${pick})`,
});
const powerOffCmd = (): Cmd => ({
  check: (m) => m.power,
  run: async (m, h) => {
    m.power = false;
    h.s.invalidate();
    h.boundary = h.s.getGeneration();
    if (h.s.getLatest() !== null) h.violations.push("getLatest() not null after power-off");
    check(h);
  },
  toString: () => "powerOff",
});
const powerOnCmd = (): Cmd => ({
  check: (m) => !m.power,
  run: async (m, h) => {
    m.power = true;
    check(h);
  },
  toString: () => "powerOn",
});

const arbs: fc.Arbitrary<Cmd>[] = [
  fc.constant(requestCmd()),
  fc.constant(advanceCmd()),
  fc.tuple(fc.nat(3), fc.boolean()).map(([p, f]) => settleCmd(p, f)),
  fc.constant(powerOffCmd()),
  fc.constant(powerOnCmd()),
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

function property(factory: Factory) {
  return fc.asyncProperty(fc.commands(arbs, { maxCommands: 40 }), async (cmds) => {
    const h = makeHarness(factory);
    await fc.asyncModelRun(() => ({ model: { power: true }, real: h }), cmds);
    await drain(h);
    check(h);
    const latest = h.s.getLatest();
    if (latest !== null) expect(latest.renderGeneration).toBeGreaterThan(h.boundary);
  });
}

const realFactory: Factory = ({ run, timer }) =>
  createRenderScheduler<R>({ run: (s, g) => run(s, g), timer });

/** Test-local broken variant: the real scheduler, but `invalidate` does nothing (no invalidation). */
const brokenFactory: Factory = (o) => {
  const real = realFactory(o);
  return { ...real, invalidate: () => undefined };
};

describe("Feature: receiver-mvp-dsp, Property 15 (power-off extension)", () => {
  it("no published result predates the latest power-off (real scheduler)", async () => {
    const d = await fc.check(property(realFactory), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(`P15 powerOff real: failed=${d.failed} seed=${d.seed} runs=${d.numRuns} counterexample=${String(d.counterexample?.[0])}`);
    expect(d.failed).toBe(false);
    expect(d.numRuns).toBeGreaterThanOrEqual(100);
  });

  it("detects a scheduler without invalidation (mutant check)", async () => {
    const d = await fc.check(property(brokenFactory), { numRuns: NUM_RUNS, seed: SEED });
    // eslint-disable-next-line no-console
    console.log(`P15 powerOff mutant noInvalidate: failed=${d.failed} seed=${d.seed} runs=${d.numRuns} counterexample=${String(d.counterexample?.[0])}`);
    expect(d.failed).toBe(true);
  });
});
