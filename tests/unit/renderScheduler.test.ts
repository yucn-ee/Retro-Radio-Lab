import { describe, expect, it } from "vitest";
import {
  RECEIVER_STATE_DEFAULTS,
  createRenderScheduler,
  type SchedulerTimer,
} from "../../src/receiver";

interface R {
  renderGeneration: number;
  stale: boolean;
  tag: string;
}

/** Manual timer: nothing fires until `advance()` is called. */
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
  resolve: (r: R) => void;
  reject: (e: unknown) => void;
}

function fakeRun() {
  const calls: Call[] = [];
  const run = (_s: unknown, generation: number) =>
    new Promise<R>((resolve, reject) => {
      calls.push({ generation, resolve, reject });
    });
  return { calls, run };
}

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
const ok = (g: number, tag = "r"): R => ({ renderGeneration: g, stale: false, tag: `${tag}${g}` });
const S = RECEIVER_STATE_DEFAULTS;

describe("render scheduler", () => {
  it("debounces: repeated commits run one render with the newest generation", async () => {
    const t = fakeTimer();
    const { calls, run } = fakeRun();
    const s = createRenderScheduler<R>({ run, timer: t.timer });
    expect(s.requestRender(S)).toBe(1);
    expect(s.requestRender(S)).toBe(2);
    expect(s.requestRender(S)).toBe(3);
    expect(t.count()).toBe(1);
    expect(calls.length).toBe(0);
    t.advance();
    expect(calls.map((c) => c.generation)).toEqual([3]);
  });

  it("publishes only the newest result when results resolve out of order", async () => {
    const t = fakeTimer();
    const { calls, run } = fakeRun();
    const s = createRenderScheduler<R>({ run, timer: t.timer });
    const published: R[] = [];
    s.onResult((r) => published.push(r));

    s.requestRender(S); // gen 1
    t.advance(); // starts run 1
    s.requestRender(S); // gen 2 (pending)
    s.requestRender(S); // gen 3 replaces gen 2
    t.advance(); // in flight, so nothing starts yet
    expect(calls.map((c) => c.generation)).toEqual([1]);

    calls[0]!.resolve(ok(1)); // stale: latest is 3
    await flush();
    expect(published).toEqual([]);
    expect(calls.map((c) => c.generation)).toEqual([1, 3]); // gen 2 was replaced, never run

    calls[1]!.resolve(ok(3));
    await flush();
    expect(published.map((r) => r.renderGeneration)).toEqual([3]);
    expect(s.getLatest()?.tag).toBe("r3");
  });

  it("an older result resolving after a newer one never overwrites it", async () => {
    const t = fakeTimer();
    const { calls, run } = fakeRun();
    const s = createRenderScheduler<R>({ run, timer: t.timer });
    const published: R[] = [];
    s.onResult((r) => published.push(r));
    s.requestRender(S);
    t.advance();
    s.requestRender(S);
    t.advance();
    calls[0]!.resolve(ok(1));
    await flush();
    calls[1]!.resolve(ok(2));
    await flush();
    expect(published.map((r) => r.renderGeneration)).toEqual([2]);
  });

  it("keeps the previous result marked stale and fires onError when a run fails", async () => {
    const t = fakeTimer();
    const { calls, run } = fakeRun();
    const s = createRenderScheduler<R>({ run, timer: t.timer });
    const errors: Array<[string, R | null]> = [];
    s.onError((stage, kept) => errors.push([stage, kept]));

    s.requestRender(S);
    t.advance();
    calls[0]!.resolve(ok(1));
    await flush();
    expect(s.getLatest()?.stale).toBe(false);

    s.requestRender(S);
    t.advance();
    calls[1]!.reject(Object.assign(new Error("boom"), { stage: "bpf" }));
    await flush();
    expect(errors.length).toBe(1);
    expect(errors[0]![0]).toBe("bpf");
    expect(errors[0]![1]).toMatchObject({ renderGeneration: 1, tag: "r1", stale: true });
    expect(s.getLatest()).toMatchObject({ tag: "r1", stale: true });
  });

  it("a failure with no previous result reports null and a stale-generation failure is ignored", async () => {
    const t = fakeTimer();
    const { calls, run } = fakeRun();
    const s = createRenderScheduler<R>({ run, timer: t.timer });
    const errors: Array<[string, R | null]> = [];
    s.onError((stage, kept) => errors.push([stage, kept]));
    s.requestRender(S);
    t.advance();
    s.requestRender(S); // newer request makes run 1 stale
    calls[0]!.reject(new Error("old"));
    await flush();
    expect(errors).toEqual([]);
    t.advance();
    calls[1]!.reject(new Error("new"));
    await flush();
    expect(errors).toEqual([["render", null]]);
  });

  it("unsubscribe stops notifications and dispose cancels pending work", async () => {
    const t = fakeTimer();
    const { calls, run } = fakeRun();
    const s = createRenderScheduler<R>({ run, timer: t.timer });
    const seen: R[] = [];
    const off = s.onResult((r) => seen.push(r));
    s.requestRender(S);
    t.advance();
    off();
    calls[0]!.resolve(ok(1));
    await flush();
    expect(seen).toEqual([]);
    s.requestRender(S);
    s.dispose();
    expect(t.count()).toBe(0);
    t.advance();
    expect(calls.length).toBe(1);
  });
});

describe("render scheduler: power-off invalidation", () => {
  it("(a) an in-flight render resolving after invalidate() is not published", async () => {
    const t = fakeTimer();
    const { calls, run } = fakeRun();
    const s = createRenderScheduler<R>({ run, timer: t.timer });
    const published: R[] = [];
    s.onResult((r) => published.push(r));
    s.requestRender(S);
    t.advance();
    s.invalidate();
    calls[0]!.resolve(ok(1));
    await flush();
    expect(published).toEqual([]);
    expect(s.getLatest()).toBeNull();
  });

  it("(b) power off then on: old in-flight resolving after the new request publishes nothing, new one does", async () => {
    const t = fakeTimer();
    const { calls, run } = fakeRun();
    const s = createRenderScheduler<R>({ run, timer: t.timer });
    const published: R[] = [];
    s.onResult((r) => published.push(r));
    s.requestRender(S);
    t.advance(); // run 1 in flight
    s.invalidate(); // power off
    const g = s.requestRender(S); // power on, new request
    t.advance();
    calls[0]!.resolve(ok(1, "old"));
    await flush();
    expect(published).toEqual([]);
    expect(calls.length).toBe(2); // serialised: new run starts after the old one settles
    calls[1]!.resolve(ok(calls[1]!.generation, "new"));
    await flush();
    expect(calls[1]!.generation).toBe(g);
    expect(published.map((r) => r.tag)).toEqual([`new${g}`]);
    expect(s.getLatest()?.tag).toBe(`new${g}`);
  });

  it("(c) getLatest() is null after invalidate() and the pending request and timer are cleared", async () => {
    const t = fakeTimer();
    const { calls, run } = fakeRun();
    const s = createRenderScheduler<R>({ run, timer: t.timer });
    s.requestRender(S);
    t.advance();
    calls[0]!.resolve(ok(1));
    await flush();
    expect(s.getLatest()).not.toBeNull();
    s.requestRender(S);
    const before = s.getGeneration();
    s.invalidate();
    expect(s.getLatest()).toBeNull();
    expect(t.count()).toBe(0);
    expect(s.getGeneration()).toBeGreaterThan(before);
    t.advance();
    expect(calls.length).toBe(1);
    const g = s.getGeneration();
    s.invalidate(); // idempotent
    expect(s.getGeneration()).toBe(g);
  });

  it("(d) a failure of an invalidated run fires no error callback and keeps no stale copy", async () => {
    const t = fakeTimer();
    const { calls, run } = fakeRun();
    const s = createRenderScheduler<R>({ run, timer: t.timer });
    const errors: unknown[] = [];
    const published: R[] = [];
    s.onError((stage) => errors.push(stage));
    s.onResult((r) => published.push(r));
    s.requestRender(S);
    t.advance();
    calls[0]!.resolve(ok(1));
    await flush();
    s.requestRender(S);
    t.advance();
    s.invalidate();
    calls[1]!.reject(new Error("boom"));
    await flush();
    expect(errors).toEqual([]);
    expect(published.length).toBe(1);
    expect(s.getLatest()).toBeNull();
  });
});
