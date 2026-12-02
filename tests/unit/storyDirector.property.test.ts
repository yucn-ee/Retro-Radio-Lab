import fc, { type IAsyncProperty } from "fast-check";
import { describe, expect, it } from "vitest";
import type {
  ControlPatch,
  CutsceneId,
  MvpTaskId,
  ReceiverStateData,
  RfBandwidthSetting,
  StoryAction,
  StoryBeat,
  StoryDirectorSnapshot,
  TaskMonitorUpdate,
} from "../../src/receiver";
import { createIntegrationHarness, renderResult } from "./helpers/integrationHarness";
import { createStoryHarness, type HarnessOptions, type Status, type StoryHarness } from "./helpers/storyHarness";

// --- failure reporting -----------------------------------------------------------------------
// A property body that throws is rewrapped with the director snapshot taken at the failure point, so
// the final report (fast-check's `errorInstance` is the error of the minimal counterexample) shows the
// original message and stack, the counterexample, seed, path, numRuns and the snapshot.

let currentSnapshot: (() => StoryDirectorSnapshot) | null = null;

/** `createStoryHarness` that remembers the director of the run in progress (for failure reports). */
function trackedHarness(options: HarnessOptions = {}): StoryHarness {
  const h = createStoryHarness(options);
  currentSnapshot = h.director.getSnapshot;
  return h;
}

class PropertyFailure extends Error {
  readonly original: unknown;
  readonly snapshot: StoryDirectorSnapshot | null;
  constructor(original: unknown, snapshot: StoryDirectorSnapshot | null) {
    super(original instanceof Error ? original.message : String(original));
    this.name = "PropertyFailure";
    this.original = original;
    this.snapshot = snapshot;
  }
}

function takeSnapshot(): StoryDirectorSnapshot | null {
  try {
    return currentSnapshot ? currentSnapshot() : null;
  } catch {
    return null;
  }
}

/** `fc.asyncProperty` for one arbitrary, attaching the director snapshot to any thrown error. */
function snapshotProperty<T>(arb: fc.Arbitrary<T>, body: (value: T) => Promise<void>): IAsyncProperty<[T]> {
  return fc.asyncProperty(arb, async (value) => {
    currentSnapshot = null;
    try {
      await body(value);
    } catch (e) {
      throw new PropertyFailure(e, takeSnapshot());
    }
  });
}

function failureReport<Ts>(details: fc.RunDetails<Ts>): string {
  const err = details.errorInstance;
  const original = err instanceof PropertyFailure ? err.original : err;
  const snapshot = err instanceof PropertyFailure ? err.snapshot : null;
  const errorText = original instanceof Error ? `${original.name}: ${original.message}\n${original.stack ?? "(no stack)"}` : String(original);
  return [
    "property failed",
    `seed=${details.seed} counterexamplePath=${String(details.counterexamplePath)} numRuns=${details.numRuns} numShrinks=${details.numShrinks}`,
    `counterexample=${JSON.stringify(details.counterexample)}`,
    `original error: ${errorText}`,
    `director snapshot at the failure point: ${snapshot === null ? "(none captured)" : JSON.stringify(snapshot, null, 2)}`,
    fc.defaultReportMessage(details) ?? "",
  ].join("\n");
}

function throwIfFailed<Ts>(details: fc.RunDetails<Ts>): void {
  if (details.failed) throw new Error(failureReport(details));
}

// Feature: story-progression-p0, Property 22: no control written (no silent parameter reset)
// Feature: story-progression-p0, Property 20: detectorMode latched from the first Task D context
// **Validates: Requirements 4.10, 5.7, 5.19, 10.14, 11.9, 11.10**
//
// Each run plays the intended story path with random noise actions inserted between the steps (player
// control changes, power cycles, clock ticks, random Task Monitor updates, stray UI events). The fake
// port mirrors Codex's host (8ecf430): only `setEngineeringTask` touches the receiver, and only
// `serviceMode` / `detectorMode`.

const NUM_RUNS = 100;
const SEED_22 = 20260422;
const SEED_20 = 20260420;
const TASK_IDS: MvpTaskId[] = ["B", "C", "D", "E"];
const CALIBRATION = ["power", "tuningKhz", "rfBandwidthSetting", "detectorTauUs", "audioLpfCutoffHz", "volume", "antennaAngleDeg"] as const;

type Act =
  | { k: "player"; patch: ControlPatch }
  | { k: "tick"; ms: number; idleMs: number }
  | { k: "tasks"; statuses: Partial<Record<MvpTaskId, Status>> }
  | { k: "confirming"; ids: MvpTaskId[] }
  | { k: "close"; id: "desk-note" | "cassette-case" }
  | { k: "prologue" }
  | { k: "bobo" }
  | { k: "photo" }
  | { k: "caseBack" }
  | { k: "action"; beat: StoryBeat | "current"; action: StoryAction }
  | { k: "tapeCut" }
  | { k: "nov4End" }
  | { k: "transcript" }
  | { k: "view"; view: "workshop" | "radio" | "analyzer" };

const statusArb = fc.constantFrom<Status>("PASS", "NOT_YET", "confirming");
const noiseArb: fc.Arbitrary<Act> = fc.oneof(
  fc.record({ k: fc.constant("player" as const), patch: fc.oneof(
    fc.record({ tuningKhz: fc.constantFrom(820, 1078, 1080, 1083, 1085, 1090) }),
    fc.record({ rfBandwidthSetting: fc.constantFrom<RfBandwidthSetting>("wide", "medium", "narrow") }),
    fc.record({ detectorTauUs: fc.constantFrom(100, 200, 300, 1000) }),
    fc.record({ audioLpfCutoffHz: fc.constantFrom(1500, 2000, 2400, 6000) }),
    fc.record({ volume: fc.constantFrom(0, 0.3, 0.8) }),
    fc.record({ antennaAngleDeg: fc.constantFrom(0, 45, 120) }),
    fc.record({ power: fc.boolean() }),
  ) }),
  fc.record({ k: fc.constant("tick" as const), ms: fc.integer({ min: 0, max: 4000 }), idleMs: fc.integer({ min: 0, max: 30000 }) }),
  fc.record({ k: fc.constant("tasks" as const), statuses: fc.record({ B: statusArb, C: statusArb, D: statusArb, E: statusArb }) }),
  fc.constantFrom<Act>(
    { k: "bobo" }, { k: "photo" }, { k: "caseBack" }, { k: "tapeCut" }, { k: "nov4End" }, { k: "transcript" },
    { k: "close", id: "desk-note" }, { k: "close", id: "cassette-case" },
    { k: "action", beat: "current", action: "Begin calibration" },
    { k: "action", beat: "current", action: "Continue" },
    { k: "action", beat: "current", action: "Play the tape" },
    { k: "action", beat: "current", action: "Stay with Bobo" },
    { k: "view", view: "analyzer" },
  ),
);

/** The intended story path as acts (story-progression-p0: Continue, Begin calibration, readers). */
const cont: Act = { k: "action", beat: "current", action: "Continue" };
const begin: Act = { k: "action", beat: "current", action: "Begin calibration" };
const SCRIPT: Act[] = [
  { k: "prologue" },
  { k: "player", patch: { power: true } },
  { k: "player", patch: { tuningKhz: 1080 } },
  { k: "player", patch: { rfBandwidthSetting: "wide" } },
  { k: "confirming", ids: ["B"] },
  { k: "tasks", statuses: { B: "PASS" } },
  { k: "tick", ms: 2500, idleMs: 0 },
  cont,
  { k: "bobo" },
  { k: "photo" },
  { k: "close", id: "desk-note" },
  cont,
  { k: "player", patch: { rfBandwidthSetting: "medium" } },
  { k: "action", beat: "current", action: "Play the tape" },
  { k: "tapeCut" },
  { k: "caseBack" },
  { k: "close", id: "cassette-case" },
  cont,
  { k: "confirming", ids: ["C"] },
  { k: "tasks", statuses: { C: "PASS" } },
  cont,
  begin,
  { k: "player", patch: { detectorTauUs: 200 } },
  { k: "confirming", ids: ["D"] },
  { k: "tasks", statuses: { D: "PASS" } },
  cont,
  begin,
  { k: "player", patch: { audioLpfCutoffHz: 2000 } },
  { k: "confirming", ids: ["E"] },
  { k: "tasks", statuses: { D: "PASS", E: "PASS" } },
  cont,
  ...Array.from({ length: 13 }, (): Act => ({ k: "tick", ms: 1000, idleMs: 0 })),
  { k: "nov4End" },
  { k: "tick", ms: 1800, idleMs: 0 },
  cont, cont,
  { k: "player", patch: { power: false } },
];

const runArb = fc.array(fc.array(noiseArb, { maxLength: 2 }), { minLength: SCRIPT.length, maxLength: SCRIPT.length });

function apply(h: StoryHarness, act: Act, seenPass: Set<MvpTaskId>): void {
  switch (act.k) {
    case "player":
      h.player(act.patch);
      break;
    case "tick":
      h.tick(act.ms, act.idleMs);
      break;
    case "tasks":
      for (const id of TASK_IDS) if (act.statuses[id] === "PASS") seenPass.add(id);
      h.tasks(act.statuses);
      break;
    case "confirming": {
      const c: Partial<Record<MvpTaskId, Status>> = {};
      for (const id of act.ids) c[id] = "confirming";
      h.tasks(c);
      break;
    }
    case "close":
      h.send({ type: "object.closed", id: act.id });
      break;
    case "prologue":
      h.send({ type: "prologue.completed" });
      break;
    case "bobo":
      h.send({ type: "bobo.clicked", presence: "visible" });
      break;
    case "photo":
      h.send({ type: "object.opened", id: "desk-note", side: "back" });
      break;
    case "caseBack":
      h.send({ type: "object.opened", id: "cassette-case", side: "back" });
      break;
    case "action":
      h.send({ type: "chapter.actionPressed", beat: act.beat === "current" ? h.director.getSnapshot().beat : act.beat, action: act.action });
      break;
    case "tapeCut": {
      const tape = h.lastCue("vo.nov3.signoff");
      if (tape) h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: tape.runId, marker: "cut" });
      break;
    }
    case "nov4End": {
      const cue = h.lastCue("vo.nov4.signoff");
      if (cue) h.send({ type: "cue.ended", cueId: "vo.nov4.signoff", runId: cue.runId });
      break;
    }
    case "transcript":
      h.send({ type: "transcript.completed", cueId: "vo.nov4.signoff" });
      break;
    case "view":
      h.send({ type: "view.changed", view: act.view });
      break;
  }
}

const ALLOWED_PORT_CALLS = new Set(["setEngineeringTask", "beginTaskEpoch", "goTo", "stopCue", "setGain"]);

function storyProperty(options: HarnessOptions, check: "P22" | "P20") {
  return snapshotProperty(runArb, async (noise) => {
    const h = trackedHarness(options);
    const seenPass = new Set<MvpTaskId>();
    const violations: string[] = [];
    h.director.subscribe((e, s) => {
      if (e.type === "beat.entered" && e.beat === "farewell" && !s.farewellUnlocked) violations.push("farewell entered while locked");
      if (e.type === "home.shown" && s.beat !== "ending") violations.push(`Home shown in ${s.beat}`);
      if (e.type === "task.latched" && !seenPass.has(e.task)) violations.push(`task ${e.task} latched without a confirmed PASS`);
    });
    // The player is the only writer of the calibration controls.
    const expected: Record<string, unknown> = {};
    for (const key of CALIBRATION) expected[key] = h.receiver.get()[key];

    const steps: Act[] = [];
    SCRIPT.forEach((act, i) => steps.push(...noise[i], act));
    for (const act of steps) {
      if (act.k === "player") Object.assign(expected, act.patch);
      apply(h, act, seenPass);
      await Promise.resolve();
      const s = h.receiver.get();
      if (check === "P22") {
        for (const key of CALIBRATION) {
          if (s[key] !== expected[key]) throw new Error(`control ${key} changed by the director: ${String(s[key])} != ${String(expected[key])}`);
        }
        for (const c of h.calls) if (!ALLOWED_PORT_CALLS.has(c.method)) throw new Error(`unexpected port call ${c.method}`);
      } else {
        // Latched from the first Task D context (the player's Begin calibration), never before.
        const enteredD = h.calls.some((c) => c.method === "setEngineeringTask" && c.arg === "D");
        const want = enteredD ? "rc" : "ideal";
        if (s.detectorMode !== want) throw new Error(`detectorMode ${s.detectorMode} (expected ${want}, Task D context entered: ${enteredD})`);
      }
      if (violations.length) throw new Error(violations.join("; "));
      if ("A" in h.director.getSnapshot().tasks) throw new Error("Task A present");
    }
    await h.settle();
  });
}

function run<Ts>(label: string, prop: IAsyncProperty<Ts>, seed: number) {
  return fc.check(prop, { numRuns: NUM_RUNS, seed }).then((details) => {
    // eslint-disable-next-line no-console
    console.log(
      `${label}: failed=${details.failed} seed=${details.seed} runs=${details.numRuns} ` +
        `counterexample=${JSON.stringify(details.counterexample)?.slice(0, 400)} error=${String(details.errorInstance).slice(0, 300)}`,
    );
    return details;
  });
}

/** Host mutants (test-local, not shipped): a host that resets a control when the director changes context. */
const resetsFilter: HarnessOptions = {
  setEngineeringTask(receiver, task) {
    const service = task === "D" || task === "E";
    receiver.set({ serviceMode: service, detectorMode: service ? "rc" : receiver.get().detectorMode, rfBandwidthSetting: "wide" });
  },
};
const unlatchesDetector: HarnessOptions = {
  setEngineeringTask(receiver, task) {
    const service = task === "D" || task === "E";
    receiver.set({ serviceMode: service, detectorMode: service ? "rc" : "ideal" });
  },
};

describe("Feature: story-progression-p0, Property 22: no control written", () => {
  it("the director never changes a calibration control on any beat transition", async () => {
    const details = await run("P22 real", storyProperty({}, "P22"), SEED_22);
    throwIfFailed(details);
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  }, 120_000);

  it("detects a host that resets the RF filter on a context change (mutant check)", async () => {
    expect((await run("P22 mutant resetsFilter", storyProperty(resetsFilter, "P22"), SEED_22)).failed).toBe(true);
  }, 120_000);
});

describe("Feature: story-progression-p0, Property 20: detectorMode latched", () => {
  it("detectorMode is ideal before the first Task D context and rc in every state after it", async () => {
    const details = await run("P20 real", storyProperty({}, "P20"), SEED_20);
    throwIfFailed(details);
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  }, 120_000);

  it("detects a host that sets detectorMode back to ideal after Task E (mutant check)", async () => {
    expect((await run("P20 mutant unlatchesDetector", storyProperty(unlatchesDetector, "P20"), SEED_20)).failed).toBe(true);
  }, 120_000);
});

// Feature: story-progression-p0, Property 1: progression only by player action or the hidden timer
// **Validates: Requirements 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 5.18**
//
// After every act (script step or random noise) the beat, the `goTo` view calls and the
// `setEngineeringTask` calls are compared with the state before it. A change is legal only when the act
// is a player action button (`Continue`, `Begin calibration`, `Play the tape`, `Stay with Bobo`,
// `Play again`), the first power-on / prologue of the intro (the player switching the radio on), or a
// `wait` -> `farewell` entry caused by the hidden 12 s timer or by the release of a reading / illustration
// gate, which must then have `farewellUnlocked` and `companionshipComplete` true. A task update
// (`confirming` or PASS) alone never changes any of the three.

const SEED_1 = 20260401;
const PLAYER_ACTIONS: ReadonlySet<string> = new Set(["Continue", "Begin calibration", "Play the tape", "Stay with Bobo", "Play again"]);
const CONTEXT_METHODS = new Set(["goTo", "setEngineeringTask"]);

function progressionProperty(advanceOnPass: boolean) {
  return snapshotProperty(runArb, async (noise) => {
    const h = trackedHarness();
    const seenPass = new Set<MvpTaskId>();
    const steps: Act[] = [];
    SCRIPT.forEach((act, i) => steps.push(...noise[i], act));
    const contextCalls = (): number => h.calls.filter((c) => CONTEXT_METHODS.has(c.method)).length;
    for (const act of steps) {
      const beatBefore = h.director.getSnapshot().beat;
      const callsBefore = contextCalls();
      apply(h, act, seenPass);
      if (advanceOnPass && act.k === "tasks") {
        // Mutant: a director that advances as soon as a task result arrives (behaves as if the player pressed the buttons).
        h.send({ type: "chapter.actionPressed", beat: h.director.getSnapshot().beat, action: "Begin calibration" });
        h.send({ type: "chapter.actionPressed", beat: h.director.getSnapshot().beat, action: "Continue" });
      }
      await Promise.resolve();
      const snap = h.director.getSnapshot();
      const changed = snap.beat !== beatBefore || contextCalls() !== callsBefore;
      if (!changed) continue;
      const playerAction = act.k === "action" && PLAYER_ACTIONS.has(act.action);
      const introEntry = beatBefore === "intro" && (act.k === "prologue" || (act.k === "player" && act.patch.power === true));
      const timerEntry =
        beatBefore === "wait" && snap.beat === "farewell" && contextCalls() === callsBefore &&
        snap.farewellUnlocked && snap.companionshipComplete;
      if (!playerAction && !introEntry && !timerEntry) {
        throw new Error(`${act.k} changed beat/view/context without a player action: ${beatBefore} -> ${snap.beat}`);
      }
    }
    await h.settle();
  });
}

describe("Feature: story-progression-p0, Property 1: progression only by player action or the hidden timer", () => {
  it("beat, view and engineering context change only on a player action or the gated 12 s timer", async () => {
    const details = await run("P1 real", progressionProperty(false), SEED_1);
    throwIfFailed(details);
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  }, 120_000);

  it("detects a director that advances on a PASS (mutant check)", async () => {
    expect((await run("P1 mutant advanceOnPass", progressionProperty(true), SEED_1)).failed).toBe(true);
  }, 120_000);
});

// Feature: story-progression-p0, Property 2: a task is latched only from a Valid PASS
// **Validates: Requirements 1.1, 2.12, 5.14, 5.15, 5.16**
//
// Before each real PASS (confirming render, then PASS for unchanged settings) the story path receives
// random invalid updates for the task being judged: PASS without `state`, PASS whose request snapshot
// differs from the current settings on one judgement-relevant key (an explicit `state` passed to the
// harness; the director's view of the live receiver is never faked), and
// unconfirmed (`confirming` / `NOT_YET`) results. A PASS delivered before `Begin calibration` (older
// than the new epoch floor, step not active) is also replayed. The harness numbers updates itself, so
// "generation <= floor" is covered by this stale-epoch update. A task must never latch from these, must
// latch from the real PASS, and must stay latched afterwards whatever else arrives.

const SEED_2 = 20260402;
type Bad =
  | { kind: "noState" }
  | { kind: "diff"; key: "power" | "tuningKhz" | "rfBandwidthSetting" | "serviceMode" | "detectorMode" | "detectorTauUs" | "audioLpfCutoffHz" }
  | { kind: "unconfirmed"; status: "confirming" | "NOT_YET" };

const badArb: fc.Arbitrary<Bad> = fc.oneof(
  fc.constant<Bad>({ kind: "noState" }),
  fc.constantFrom("power", "tuningKhz", "rfBandwidthSetting", "serviceMode", "detectorMode", "detectorTauUs", "audioLpfCutoffHz").map(
    (key): Bad => ({ kind: "diff", key }),
  ),
  fc.constantFrom<"confirming" | "NOT_YET">("confirming", "NOT_YET").map((status): Bad => ({ kind: "unconfirmed", status })),
);
const badsArb = fc.array(badArb, { minLength: 1, maxLength: 4 });
const task2Arb = fc.record({ B: badsArb, C: badsArb, D: badsArb, E: badsArb, stale: badsArb, after: badsArb });

/** A request snapshot equal to `s` except for one judgement-relevant key. Typed, no casts. */
function differentState(s: Readonly<ReceiverStateData>, key: Extract<Bad, { kind: "diff" }>["key"]): ReceiverStateData {
  switch (key) {
    case "power":
      return { ...s, power: !s.power };
    case "tuningKhz":
      return { ...s, tuningKhz: s.tuningKhz + 1 };
    case "rfBandwidthSetting":
      return { ...s, rfBandwidthSetting: s.rfBandwidthSetting === "wide" ? "narrow" : "wide" };
    case "serviceMode":
      return { ...s, serviceMode: !s.serviceMode };
    case "detectorMode":
      return { ...s, detectorMode: s.detectorMode === "rc" ? "ideal" : "rc" };
    case "detectorTauUs":
      return { ...s, detectorTauUs: s.detectorTauUs + 1 };
    case "audioLpfCutoffHz":
      return { ...s, audioLpfCutoffHz: s.audioLpfCutoffHz + 1 };
  }
}

function property2() {
  return snapshotProperty(task2Arb, async (bads) => {
    const h = trackedHarness();
    const latchedNow = new Set<MvpTaskId>();
    let validNow = false;
    const problems: string[] = [];
    h.director.subscribe((e) => {
      if (e.type === "task.latched") {
        if (!validNow) problems.push(`task ${e.task} latched from an update that is not a Valid PASS`);
        latchedNow.add(e.task);
      }
    });
    const check = (where: string): void => {
      if (problems.length) throw new Error(`${where}: ${problems.join("; ")}`);
      const tasks = h.director.getSnapshot().tasks;
      for (const t of latchedNow) if (!tasks[t]) throw new Error(`${where}: task ${t} un-latched`);
    };
    const send = (bad: Bad, id: MvpTaskId, label: string): void => {
      const pass: Partial<Record<MvpTaskId, Status>> = id === "E" ? { D: "PASS", E: "PASS" } : { [id]: "PASS" };
      validNow = false;
      if (bad.kind === "noState") h.tasks(pass, { withState: false });
      else if (bad.kind === "unconfirmed") h.tasks(id === "E" ? { D: "PASS", E: bad.status } : { [id]: bad.status });
      else {
        // The request snapshot differs from the live receiver; the director's own view stays untouched.
        h.tasks(pass, { state: differentState(h.receiver.get(), bad.key) });
      }
      check(label);
    };
    const mustNotLatch = (id: MvpTaskId, list: Bad[]): void => {
      for (const bad of list) {
        send(bad, id, `invalid update for ${id}`);
        if (h.director.getSnapshot().tasks[id]) throw new Error(`task ${id} latched from ${JSON.stringify(bad)}`);
      }
    };
    // After a real PASS the task is latched: later invalid updates must not un-latch it.
    const mustStayLatched = (id: MvpTaskId, list: Bad[]): void => {
      for (const bad of list) {
        send(bad, id, `invalid update after the PASS of ${id}`);
        if (!h.director.getSnapshot().tasks[id]) throw new Error(`task ${id} un-latched by ${JSON.stringify(bad)}`);
      }
    };
    const real = (id: MvpTaskId, status: Partial<Record<MvpTaskId, Status>>): void => {
      validNow = false;
      h.tasks(Object.fromEntries(Object.keys(status).map((k) => [k, "confirming"])) as Partial<Record<MvpTaskId, Status>>);
      check(`confirming ${id}`);
      validNow = true;
      h.tasks(status);
      validNow = false;
      check(`valid PASS ${id}`);
      if (!h.director.getSnapshot().tasks[id]) throw new Error(`task ${id} not latched from a valid PASS`);
    };
    const press = (beat: StoryBeat, action: StoryAction): void => h.send({ type: "chapter.actionPressed", beat, action });

    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.player({ tuningKhz: 1080, rfBandwidthSetting: "wide" });
    mustNotLatch("B", bads.B);
    real("B", { B: "PASS" });
    mustStayLatched("B", bads.after);
    // A newer invalid update hides Continue (Req 2.x); a fresh valid PASS for the same settings restores it.
    real("B", { B: "PASS" });
    h.tick(1000);
    h.tick(1000);
    press("static", "Continue");

    h.send({ type: "bobo.clicked", presence: "visible" });
    h.openObject("desk-note", "back");
    h.closeObject("desk-note");
    await h.settle();
    press("listener", "Continue");

    h.player({ rfBandwidthSetting: "medium" });
    press("storm", "Play the tape");
    mustNotLatch("C", bads.C);
    await h.settle();
    const tape = h.lastCue("vo.nov3.signoff");
    if (tape) h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: tape.runId, marker: "cut" });
    h.openObject("cassette-case", "back");
    h.closeObject("cassette-case");
    await h.settle();
    press("storm", "Continue");
    mustNotLatch("C", bads.C);
    real("C", { C: "PASS" });
    mustStayLatched("C", bads.after);
    real("C", { C: "PASS" });
    press("storm", "Continue");

    // A PASS for D delivered before `Begin calibration` is older than the new epoch floor.
    h.player({ detectorTauUs: 200 });
    validNow = false;
    h.tasks({ D: "PASS" });
    check("early D PASS");
    if (h.director.getSnapshot().tasks.D) throw new Error("task D latched before Begin calibration");
    press("wait", "Begin calibration");
    check("Begin calibration D");
    if (h.director.getSnapshot().tasks.D) throw new Error("task D latched from an update older than the epoch floor");
    mustNotLatch("D", [...bads.stale, ...bads.D]);
    real("D", { D: "PASS" });
    mustStayLatched("D", bads.after);
    real("D", { D: "PASS" });
    press("wait", "Continue");

    press("wait", "Begin calibration");
    h.player({ audioLpfCutoffHz: 2000 });
    mustNotLatch("E", bads.E);
    real("E", { D: "PASS", E: "PASS" });
    mustStayLatched("E", bads.after);
    for (const t of ["B", "C", "D", "E"] as const) if (!h.director.getSnapshot().tasks[t]) throw new Error(`task ${t} not latched at the end`);
    await h.settle();
  });
}

describe("Feature: story-progression-p0, Property 2: a task is latched only from a Valid PASS", () => {
  it("never latches from updates without state, older than the floor, for other settings or unconfirmed; stays latched", async () => {
    const details = await run("P2 real", property2(), SEED_2);
    throwIfFailed(details);
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  }, 120_000);
});

// Feature: story-progression-p0, Property 3: epoch isolation with the real Task_Monitor
// **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.14**
//
// Random interleavings of `noteRequest`, `ingest` (of any requested generation, including generations
// requested before an epoch and generations never requested), and `beginEpoch` on the real
// Task_Monitor of the integration harness. The model remembers the epoch each generation was requested
// in. Every reported update must come from a generation requested in the CURRENT epoch, generations
// must be strictly increasing, and a confirmed PASS needs two reported updates of the current epoch.
// Variant: a port without `beginTaskEpoch`; epochs come from the director only (power off), and only the
// weaker director-side statement is asserted: the newest accepted update is above the director's floor
// (the newest generation the director had seen when the epoch began).

const SEED_3 = 20260403;
const SEED_3_WEAK = 20260413;

type EpochOp =
  | { k: "request" }
  | { k: "ingest"; pick: number }
  | { k: "ghost" }
  | { k: "epoch" };

const epochOpArb: fc.Arbitrary<EpochOp> = fc.oneof(
  { weight: 4, arbitrary: fc.constant<EpochOp>({ k: "request" }) },
  { weight: 5, arbitrary: fc.nat(1000).map((pick): EpochOp => ({ k: "ingest", pick })) },
  { weight: 1, arbitrary: fc.constant<EpochOp>({ k: "ghost" }) },
  { weight: 2, arbitrary: fc.constant<EpochOp>({ k: "epoch" }) },
);
const epochOpsArb = fc.array(epochOpArb, { minLength: 1, maxLength: 40 });
const PLAYING = { power: true, tuningKhz: 1080, rfBandwidthSetting: "wide" } as const;

function epochProperty() {
  return fc.property(epochOpsArb, (ops) => {
    const h = createIntegrationHarness({ receiver: PLAYING });
    const epochOf = new Map<number, number>();
    let epoch = 0;
    let generation = 0;
    let lastReported = -1;
    let reportedInEpoch = 0;
    h.monitor.subscribe((u) => {
      const requestedIn = epochOf.get(u.generation);
      if (requestedIn !== epoch) {
        throw new Error(`generation ${u.generation} (requested in epoch ${String(requestedIn)}) reported in epoch ${epoch}`);
      }
      if (u.generation <= lastReported) throw new Error(`generation ${u.generation} reported after ${lastReported}`);
      if (!u.state) throw new Error("update without state");
      lastReported = u.generation;
      reportedInEpoch++;
      const confirmedPass = (["B", "C", "D", "E"] as const).some((t) => u.confirmed[t].status === "PASS");
      if (confirmedPass && reportedInEpoch < 2) throw new Error("confirmed PASS from fewer than two renders of the epoch");
    });
    for (const op of ops) {
      switch (op.k) {
        case "request": {
          const g = ++generation;
          epochOf.set(g, epoch);
          h.monitor.noteRequest(g, { state: { ...h.receiver.get() }, broadcastIncludesAudioLpf: true });
          break;
        }
        case "ingest": {
          if (generation === 0) break;
          h.monitor.ingest(renderResult(1 + (op.pick % generation)));
          break;
        }
        case "ghost":
          h.monitor.ingest(renderResult(generation + 1 + (epoch % 3))); // never requested: no context
          break;
        case "epoch":
          h.port.beginTaskEpoch!();
          epoch++;
          reportedInEpoch = 0;
          if (h.monitor.latest() !== null) throw new Error("history not cleared by the epoch");
          break;
      }
    }
    if (h.epochCalls !== epoch) throw new Error("epoch spy count differs from the model");
  });
}

/** Non-vacuity counters of `weakEpochProperty`, filled while fast-check runs. */
interface WeakEpochStats {
  runs: number;
  /** Runs where the observed latest update was non-null just before a director-side epoch. */
  sawBefore: number;
  /** Runs where the observed latest update was non-null after a director-side epoch. */
  sawAfter: number;
  /** Runs where both held (the floor was exercised with an update on each side of the epoch). */
  sawBoth: number;
}

function newWeakEpochStats(): WeakEpochStats {
  return { runs: 0, sawBefore: 0, sawAfter: 0, sawBoth: 0 };
}

/**
 * `mutant: "noFloor"` observes a test-local director variant that applies the same acceptance rule as the
 * real one (newest update wins) but has NO epoch floor, so an at-or-below-floor update replayed after the
 * epoch is accepted. The replay itself is also sent to the real director in the normal run, where the
 * floor must reject it.
 */
function weakEpochProperty(stats: WeakEpochStats, mutant: "none" | "noFloor" = "none") {
  return fc.property(epochOpsArb, (ops) => {
    // Powered off at creation so the director is started as in the real flow: prologue, then power on.
    const h = createIntegrationHarness({ receiver: { tuningKhz: 1080, rfBandwidthSetting: "wide" }, beginTaskEpoch: false });
    if (h.port.beginTaskEpoch) throw new Error("port should lack beginTaskEpoch");
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    const started = h.director.getSnapshot();
    if (started.beat !== "static") throw new Error(`director did not begin: beat ${started.beat}`);
    let generation = 0;
    let newestSeen = -1; // newest generation the director has been given
    let modelFloor = -1;
    const box: { last: TaskMonitorUpdate | null; floorless: TaskMonitorUpdate | null } = { last: null, floorless: null };
    const floorlessAccept = (u: TaskMonitorUpdate): void => {
      if (box.floorless === null || u.generation >= box.floorless.generation) box.floorless = u;
    };
    h.monitor.subscribe((u) => {
      newestSeen = Math.max(newestSeen, u.generation);
      box.last = u;
      floorlessAccept(u);
    });
    const observed = (): number | null => {
      if (mutant === "noFloor") return box.floorless === null ? null : box.floorless.generation;
      const latest = h.director.getSnapshot().latestTaskResults;
      return latest === null ? null : latest.generation;
    };
    let nonNullBefore = false;
    let nonNullAfter = false;
    let epochDone = false;
    const assertAboveFloor = (): void => {
      const latest = observed();
      if (latest !== null && latest <= modelFloor) {
        throw new Error(`latest update shows generation ${latest} at or below the floor ${modelFloor}`);
      }
    };
    for (const op of ops) {
      switch (op.k) {
        case "request":
          h.monitor.noteRequest(++generation, { state: { ...h.receiver.get() }, broadcastIncludesAudioLpf: true });
          break;
        case "ingest":
          if (generation > 0) h.monitor.ingest(renderResult(1 + (op.pick % generation)));
          break;
        case "ghost":
          h.monitor.ingest(renderResult(generation + 1));
          break;
        case "epoch":
          // Director-side epoch only (power off); the monitor keeps its own state.
          if (observed() !== null) nonNullBefore = true;
          h.receiver.set({ power: false });
          h.send({ type: "power.changed", on: false });
          h.receiver.set({ power: true });
          h.send({ type: "power.changed", on: true });
          modelFloor = Math.max(modelFloor, newestSeen);
          box.floorless = null; // the variant also forgets its latest update at the epoch
          if (h.director.getSnapshot().latestTaskResults !== null) throw new Error("director kept its latest update across the epoch");
          epochDone = true;
          // Replay of the newest pre-epoch update through the host channel: at or below the floor.
          if (box.last !== null) {
            h.deliver(box.last);
            floorlessAccept(box.last);
          }
          break;
      }
      assertAboveFloor();
      if (epochDone && observed() !== null) nonNullAfter = true;
    }
    stats.runs++;
    if (nonNullBefore) stats.sawBefore++;
    if (nonNullAfter) stats.sawAfter++;
    if (nonNullBefore && nonNullAfter) stats.sawBoth++;
  });
}

describe("Feature: story-progression-p0, Property 3: epoch isolation with the real Task_Monitor", () => {
  it("no result of a generation requested before an epoch is reported; a confirmed PASS has two renders after it", () => {
    const details = fc.check(epochProperty(), { numRuns: 100, seed: SEED_3 });
    // eslint-disable-next-line no-console
    console.log(`P3 real: failed=${details.failed} seed=${details.seed} runs=${details.numRuns}`);
    throwIfFailed(details);
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  });

  it("without port.beginTaskEpoch the director still never shows an update at or below its epoch floor (weaker)", () => {
    const stats = newWeakEpochStats();
    const details = fc.check(weakEpochProperty(stats), { numRuns: 100, seed: SEED_3_WEAK });
    // eslint-disable-next-line no-console
    console.log(`P3 weak: failed=${details.failed} seed=${details.seed} runs=${details.numRuns} stats=${JSON.stringify(stats)}`);
    throwIfFailed(details);
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
    // Not vacuous: the director held an update both before and after a director-side epoch in some runs.
    expect(stats.sawBoth).toBeGreaterThan(0);
  });

  it("detects a director variant without the epoch floor (mutant check)", () => {
    const stats = newWeakEpochStats();
    const details = fc.check(weakEpochProperty(stats, "noFloor"), { numRuns: 100, seed: SEED_3_WEAK });
    // eslint-disable-next-line no-console
    console.log(`P3 weak mutant noFloor: failed=${details.failed} seed=${details.seed} runs=${details.numRuns} error=${String(details.errorInstance).slice(0, 200)}`);
    expect(details.failed).toBe(true);
    expect(String(details.errorInstance)).toContain("at or below the floor");
  });
});

// Feature: story-progression-p0, Property 4: Continue implies a Valid PASS and no reading
// **Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 6.9, 9.6, 9.18**
//
// The story path with random noise (player controls, power cycles, ticks, task updates with and without
// `state`, readers opened and closed, view changes, illustrations settled or left pending, stray
// action buttons) runs on a harness with manual illustrations and `trackReaders`. After every act,
// whenever `continueAvailable` is true: the newest update matches the current settings and is a PASS
// for every task the current step needs (B in `static`, C in `storm`, D after D, D and E after E and in
// a recheck), no illustration other than `ill3` is pending, no reader is open (`reading` false), and
// the story condition holds (power on; the cassette case back was opened in `storm`).

const SEED_4 = 20260404;

type Act4 =
  | Act
  | { k: "noState"; statuses: Partial<Record<MvpTaskId, Status>> }
  | { k: "openNote"; side: "front" | "back" }
  | { k: "openCase"; side: "front" | "back" }
  | { k: "settleOne"; index: number; outcome: "finished" | "skipped" | "interrupted" | "reject" }
  | { k: "settleAll" };

const noise4Arb: fc.Arbitrary<Act4> = fc.oneof(
  { weight: 6, arbitrary: noiseArb as fc.Arbitrary<Act4> },
  { weight: 1, arbitrary: fc.record({ k: fc.constant("noState" as const), statuses: fc.record({ B: statusArb, C: statusArb, D: statusArb, E: statusArb }) }) },
  { weight: 1, arbitrary: fc.constantFrom<Act4>({ k: "openNote", side: "front" }, { k: "openNote", side: "back" }) },
  { weight: 1, arbitrary: fc.constantFrom<Act4>({ k: "openCase", side: "front" }, { k: "openCase", side: "back" }) },
  {
    weight: 2,
    arbitrary: fc.record({
      k: fc.constant("settleOne" as const),
      index: fc.nat(5),
      outcome: fc.constantFrom("finished" as const, "skipped" as const, "interrupted" as const, "reject" as const),
    }),
  },
  { weight: 1, arbitrary: fc.constant<Act4>({ k: "settleAll" }) },
);

const settleAll: Act4 = { k: "settleAll" };
// The script with the illustration promises settled before each Continue.
const SCRIPT4: Act4[] = SCRIPT.flatMap((act): Act4[] => (act === cont ? [settleAll, act] : [act]));
const run4Arb = fc.array(fc.array(noise4Arb, { maxLength: 2 }), { minLength: SCRIPT4.length, maxLength: SCRIPT4.length });

async function apply4(h: StoryHarness, act: Act4, seenPass: Set<MvpTaskId>): Promise<void> {
  switch (act.k) {
    case "noState":
      for (const id of TASK_IDS) if (act.statuses[id] === "PASS") seenPass.add(id);
      h.tasks(act.statuses, { withState: false });
      break;
    case "openNote":
      h.openObject("desk-note", act.side);
      break;
    case "openCase":
      h.openObject("cassette-case", act.side);
      break;
    case "settleOne": {
      const pending = h.pendingCutscenes();
      if (pending.length === 0) break;
      const id = pending[act.index % pending.length];
      if (act.outcome === "reject") await h.rejectCutscene(id);
      else await h.settleCutscene(id, act.outcome);
      break;
    }
    case "settleAll":
      for (const id of [...h.pendingCutscenes()]) await h.settleCutscene(id, "finished");
      break;
    default:
      apply(h, act, seenPass);
  }
}

/** Judgement-relevant receiver keys, listed here on purpose (not imported from src). */
const JUDGED_KEYS_4 = ["power", "tuningKhz", "rfBandwidthSetting", "serviceMode", "detectorMode", "detectorTauUs", "audioLpfCutoffHz"] as const;

/** The judgement-relevant part of a receiver snapshot. Typed, no casts. */
function judgedPart(s: Readonly<ReceiverStateData>): Pick<ReceiverStateData, (typeof JUDGED_KEYS_4)[number]> {
  return {
    power: s.power,
    tuningKhz: s.tuningKhz,
    rfBandwidthSetting: s.rfBandwidthSetting,
    serviceMode: s.serviceMode,
    detectorMode: s.detectorMode,
    detectorTauUs: s.detectorTauUs,
    audioLpfCutoffHz: s.audioLpfCutoffHz,
  };
}

/** What the test itself published last through `h.tasks`, recorded independently of the director. */
interface Published4 {
  /** Request-time snapshot carried by the update; `null` when published without `state`. */
  readonly state: Readonly<ReceiverStateData> | null;
  /** Number of `beginTaskEpoch` calls seen when it was published (an epoch afterwards discards it). */
  readonly epochs: number;
  readonly statuses: Readonly<Partial<Record<MvpTaskId, Status>>>;
}

/**
 * `mutant: "lyingReceiver"`: the host's `getReceiver` reports the judgement keys of the last published
 * update instead of the real controls, so the director believes an old PASS still matches ("flipped
 * matching"). The test-side model still compares with the real `h.receiver.get()`.
 */
function property4(stats: { available: number }, mutant: "none" | "lyingReceiver" = "none") {
  return snapshotProperty(run4Arb, async (noise) => {
    const h = trackedHarness({ cutscenes: "manual", director: { trackReaders: true } });
    const seenPass = new Set<MvpTaskId>();
    const box: { published: Published4 | null } = { published: null };
    const publishTasks = h.tasks;
    h.tasks = (statuses, opts = {}) => {
      box.published = {
        state: opts.withState === false ? null : { ...(opts.state ?? h.receiver.get()) },
        epochs: h.epochCalls,
        statuses: { ...statuses },
      };
      publishTasks(statuses, opts);
    };
    if (mutant === "lyingReceiver") {
      h.port.getReceiver = () => {
        const p = box.published;
        return p !== null && p.state !== null ? { ...h.receiver.get(), ...judgedPart(p.state) } : h.receiver.get();
      };
    }
    // Test-side illustration lifecycle, independent of the director's `reading` and of the harness'
    // "not yet settled" list. One entry per `showCutscene` call (manual mode only, so the harness
    // request list and this list stay index-aligned). An illustration is an open reading only while it
    // was requested and has been neither settled by the test nor invalidated by a power off (Req 9.20).
    const lifecycle: Array<{ id: CutsceneId; settled: boolean; invalidated: boolean }> = [];
    const syncRequests = (): void => {
      while (lifecycle.length < h.cutscenes.length) {
        lifecycle.push({ id: h.cutscenes[lifecycle.length].request.id, settled: false, invalidated: false });
      }
    };
    const markSettled = (id: CutsceneId): void => {
      syncRequests();
      // Same pick as the harness: the latest request of that id that the test has not settled yet.
      for (let i = lifecycle.length - 1; i >= 0; i--) {
        if (lifecycle[i].id === id && !lifecycle[i].settled) {
          lifecycle[i].settled = true;
          return;
        }
      }
    };
    const settleCutscene = h.settleCutscene;
    h.settleCutscene = async (id, outcome) => {
      markSettled(id);
      await settleCutscene(id, outcome);
    };
    const rejectCutscene = h.rejectCutscene;
    h.rejectCutscene = async (id, reason) => {
      markSettled(id);
      await rejectCutscene(id, reason);
    };
    /** Illustrations (other than ill3) that are live: requested, not settled, not invalidated by a power off. */
    const liveIllustrations = (): CutsceneId[] =>
      lifecycle.filter((c) => c.id !== "ill3" && !c.settled && !c.invalidated).map((c) => c.id);
    /** Test-side Valid PASS: the newest published update has a snapshot equal to the real receiver and PASS for `id`. */
    const modelValid = (id: MvpTaskId): string | null => {
      const p = box.published;
      if (p === null) return "nothing was published";
      if (p.state === null) return "the newest update has no request snapshot";
      if (p.epochs !== h.epochCalls) return "the newest update is from before the last epoch";
      const now = h.receiver.get();
      for (const key of JUDGED_KEYS_4) {
        if (p.state[key] !== now[key]) return `request snapshot ${key}=${String(p.state[key])} differs from the receiver ${String(now[key])}`;
      }
      return p.statuses[id] === "PASS" ? null : `the newest update has no PASS for ${id}`;
    };
    let caseBackOpened = false;
    const steps: Act4[] = [];
    SCRIPT4.forEach((act, i) => steps.push(...noise[i], act));
    for (const act of steps) {
      if (act.k === "caseBack" || (act.k === "openCase" && act.side === "back")) caseBackOpened = true;
      syncRequests();
      const powerBefore = h.receiver.get().power;
      await apply4(h, act, seenPass);
      await Promise.resolve();
      // A power on to off act makes the host clear every illustration requested before it. Illustrations
      // requested during or after this act (for example Home in `ending`) are not affected.
      if (powerBefore && !h.receiver.get().power) {
        for (const c of lifecycle) if (!c.settled) c.invalidated = true;
      }
      syncRequests();
      const s = h.director.getSnapshot();
      if (!s.continueAvailable) continue;
      stats.available++;
      const at = `${s.beat}/${String(s.activeTask)}/${String(s.taskStep)}/recheck=${s.recheck}`;
      let needs: MvpTaskId[] = [];
      if (s.recheck === "active" || s.recheck === "passed") needs = ["D", "E"];
      else if (s.beat === "static") needs = ["B"];
      else if (s.beat === "storm" && s.taskStep !== null) needs = ["C"];
      else if (s.beat === "wait" && s.waitPhase === "D") needs = ["D"];
      else if (s.beat === "wait" && s.waitPhase === "E") needs = ["D", "E"];
      else if (s.beat !== "listener" && !(s.beat === "storm" && s.taskStep === null) && !(s.beat === "farewell" && s.farewellPhase === "complete")) throw new Error(`Continue available outside a Continue step (${at})`);
      if (needs.length > 0) {
        // The test-side model decides what a Valid PASS is; the director's own `matchesCurrentSettings` is not used.
        for (const id of needs) {
          const problem = modelValid(id);
          if (problem !== null) throw new Error(`Continue without a Valid PASS for ${id}: ${problem} (${at})`);
        }
      }
      if (s.reading) throw new Error(`Continue while reading (${at})`);
      const open = liveIllustrations();
      if (open.length > 0) throw new Error(`Continue with illustration(s) ${open.join(",")} open (${at})`);
      if (!h.receiver.get().power && s.beat === "static") throw new Error(`Continue in static with the radio off (${at})`);
      if (s.beat === "storm" && !caseBackOpened) throw new Error(`Continue in storm before the cassette case back was read (${at})`);
    }
    await h.settle();
  });
}

describe("Feature: story-progression-p0, Property 4: Continue implies a Valid PASS and no reading", () => {
  it("whenever continueAvailable is true the step's tasks hold a Valid PASS, nothing is being read, and the story condition holds", async () => {
    const stats = { available: 0 };
    const details = await fc.check(property4(stats), { numRuns: NUM_RUNS, seed: SEED_4 });
    // eslint-disable-next-line no-console
    console.log(
      `P4 real: failed=${details.failed} seed=${details.seed} runs=${details.numRuns} continueAvailableStates=${stats.available} ` +
        `error=${String(details.errorInstance).slice(0, 300)}`,
    );
    throwIfFailed(details);
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
    // The property must not hold vacuously: Continue was available in some states.
    expect(stats.available).toBeGreaterThan(0);
  }, 120_000);

  it("detects a host whose receiver view reports the settings of the last PASS instead of the real controls (mutant check)", async () => {
    const stats = { available: 0 };
    const details = await run("P4 mutant lyingReceiver", property4(stats, "lyingReceiver"), SEED_4);
    expect(details.failed).toBe(true);
    const original = details.errorInstance instanceof PropertyFailure ? details.errorInstance.original : details.errorInstance;
    expect(String(original instanceof Error ? original.message : original)).toContain("Continue without a Valid PASS");
  }, 120_000);
});

// Feature: story-progression-p0, Property 5: setting changes versus Continue
// **Validates: Requirements 2.8, 2.9, 2.10, 2.11**
//
// For every Continue step that is judged by a task (`static`, `storm`, `wait` D, `wait` E) the story is
// driven to a state where Continue is available. Then (a) any value-changing edit of power, tuningKhz,
// rfBandwidthSetting, serviceMode, detectorMode, detectorTauUs or audioLpfCutoffHz hides Continue at
// once, and it stays hidden through idle time, volume / antenna edits and updates that are not a PASS
// (`confirming`); (b) an edit of only volume or antennaAngleDeg leaves `continueAvailable`, `recheck`
// and `continueBlockedReason` unchanged, both with Continue available and with it already blocked.

const SEED_5 = 20260405;
type Stage5 = "static" | "storm" | "waitD" | "waitE";
type Key5 = "power" | "tuningKhz" | "rfBandwidthSetting" | "serviceMode" | "detectorMode" | "detectorTauUs" | "audioLpfCutoffHz";

const KEY5_VALUES: Record<Key5, ReadonlyArray<unknown>> = {
  power: [false],
  tuningKhz: [820, 1078, 1083, 1085, 1090],
  rfBandwidthSetting: ["wide", "medium", "narrow"],
  serviceMode: [true, false],
  detectorMode: ["rc", "ideal"],
  detectorTauUs: [100, 300, 1000],
  audioLpfCutoffHz: [1500, 2400, 6000],
};

function pass5(h: StoryHarness, statuses: Partial<Record<MvpTaskId, Status>>): void {
  const confirming: Partial<Record<MvpTaskId, Status>> = {};
  for (const id of Object.keys(statuses) as MvpTaskId[]) confirming[id] = "confirming";
  h.tasks(confirming);
  h.tasks(statuses);
}

/** Drives a fresh harness along the intended path to the first state of `stage` where Continue is available. */
async function reachContinue(stage: Stage5): Promise<StoryHarness> {
  const h = trackedHarness();
  const press = (beat: StoryBeat, action: StoryAction): void => h.send({ type: "chapter.actionPressed", beat, action });
  h.send({ type: "prologue.completed" });
  h.player({ power: true });
  h.player({ tuningKhz: 1080, rfBandwidthSetting: "wide" });
  pass5(h, { B: "PASS" });
  h.tick(1000);
  h.tick(1000);
  if (stage !== "static") {
    press("static", "Continue");
    h.send({ type: "bobo.clicked", presence: "visible" });
    h.send({ type: "object.opened", id: "desk-note", side: "back" });
    h.send({ type: "object.closed", id: "desk-note" });
    await h.settle();
    press("listener", "Continue");
    h.player({ rfBandwidthSetting: "medium" });
    press("storm", "Play the tape");
    pass5(h, { C: "PASS" });
    await h.settle();
    const tape = h.lastCue("vo.nov3.signoff");
    if (tape) h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: tape.runId, marker: "cut" });
    h.send({ type: "object.opened", id: "cassette-case", side: "back" });
    h.send({ type: "object.closed", id: "cassette-case" });
    await h.settle();
    press("storm", "Continue");
    pass5(h, { C: "PASS" });
  }
  if (stage === "waitD" || stage === "waitE") {
    press("storm", "Continue");
    press("wait", "Begin calibration");
    h.player({ detectorTauUs: 200 });
    pass5(h, { D: "PASS" });
  }
  if (stage === "waitE") {
    press("wait", "Continue");
    press("wait", "Begin calibration");
    h.player({ audioLpfCutoffHz: 2000 });
    pass5(h, { D: "PASS", E: "PASS" });
  }
  await h.settle();
  if (!h.director.getSnapshot().continueAvailable) throw new Error(`Continue not available in ${stage} (test setup)`);
  return h;
}

const edit5Arb = fc.record({
  stage: fc.constantFrom<Stage5>("static", "storm", "waitD", "waitE"),
  key: fc.constantFrom<Key5>("power", "tuningKhz", "rfBandwidthSetting", "serviceMode", "detectorMode", "detectorTauUs", "audioLpfCutoffHz"),
  pick: fc.nat(10),
  followUp: fc.array(fc.constantFrom("tick", "volume", "antenna", "confirming"), { maxLength: 4 }),
});

const quiet5Arb = fc.record({
  stage: fc.constantFrom<Stage5>("static", "storm", "waitD", "waitE"),
  key: fc.constantFrom<"volume" | "antennaAngleDeg">("volume", "antennaAngleDeg"),
  pick: fc.nat(10),
  blockedFirst: fc.boolean(),
});

function setReceiver5(h: StoryHarness, key: Key5, value: unknown): void {
  if (key === "serviceMode" || key === "detectorMode") h.receiver.set({ [key]: value } as ControlPatch);
  else h.player({ [key]: value } as ControlPatch);
}

function property5Changes(stats: { edits: number }) {
  return snapshotProperty(edit5Arb, async ({ stage, key, pick, followUp }) => {
    const h = await reachContinue(stage);
    const current = h.receiver.get()[key];
    const options = KEY5_VALUES[key].filter((v) => v !== current);
    if (options.length === 0) return; // no value-changing edit exists for this key here
    stats.edits++;
    setReceiver5(h, key, options[pick % options.length]);
    const at = `${stage}/${key}`;
    const check = (where: string): void => {
      if (h.director.getSnapshot().continueAvailable) throw new Error(`Continue available ${where} (${at})`);
    };
    check("right after the edit");
    for (const f of followUp) {
      if (f === "tick") h.tick(1000, 0);
      else if (f === "volume") h.player({ volume: h.receiver.get().volume === 0.3 ? 0.8 : 0.3 });
      else if (f === "antenna") h.player({ antennaAngleDeg: h.receiver.get().antennaAngleDeg === 45 ? 120 : 45 });
      else h.tasks({ B: "confirming", C: "confirming", D: "confirming", E: "confirming" });
      check(`after ${f} without a newer Valid PASS`);
    }
    await h.settle();
  });
}

function property5Quiet(stats: { edits: number }) {
  return snapshotProperty(quiet5Arb, async ({ stage, key, pick, blockedFirst }) => {
    const h = await reachContinue(stage);
    if (blockedFirst) h.player({ rfBandwidthSetting: h.receiver.get().rfBandwidthSetting === "narrow" ? "wide" : "narrow" });
    const before = h.director.getSnapshot();
    const current = h.receiver.get()[key];
    const values = key === "volume" ? [0, 0.3, 0.8] : [0, 45, 120];
    const options = values.filter((v) => v !== current);
    stats.edits++;
    h.player({ [key]: options[pick % options.length] } as ControlPatch);
    const after = h.director.getSnapshot();
    const at = `${stage}/${key}/blockedFirst=${blockedFirst}`;
    if (after.continueAvailable !== before.continueAvailable) throw new Error(`continueAvailable changed (${at})`);
    if (after.recheck !== before.recheck) throw new Error(`recheck changed (${at})`);
    if (after.continueBlockedReason !== before.continueBlockedReason) throw new Error(`continueBlockedReason changed (${at})`);
    await h.settle();
  });
}

describe("Feature: story-progression-p0, Property 5: setting changes versus Continue", () => {
  it("a value-changing edit of a judgement-relevant setting hides Continue at once and keeps it hidden until a newer Valid PASS", async () => {
    const stats = { edits: 0 };
    const details = await run("P5 changes", property5Changes(stats), SEED_5);
    throwIfFailed(details);
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
    expect(stats.edits).toBeGreaterThan(0);
  }, 120_000);

  it("a volume or antenna angle edit leaves continueAvailable, recheck and continueBlockedReason unchanged", async () => {
    const stats = { edits: 0 };
    const details = await run("P5 volume/antenna", property5Quiet(stats), SEED_5 + 1);
    throwIfFailed(details);
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
    expect(stats.edits).toBeGreaterThan(0);
  }, 120_000);
});

// Feature: story-progression-p0, Property 6: final broadcast needs a valid calibration
// **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.6, 6.11, 6.12**
//
// The story runs to the end of Task E (calibration recorded: Tau 200 us, cutoff 2000 Hz), then random
// operations follow: Tau and cutoff changes (to the calibration value or away from it), single ticks,
// 4 s advances, full settles and the transcript end. After every operation:
// - every new `playCue({ cueId: "vo.nov4.signoff" })` was requested while `calibrationValid` holds;
// - a change that makes the calibration invalid while the companionship wait is running or complete, or
//   while the farewell is idle or preparing, sets `recheck` to `needed`; a preparing broadcast is
//   cancelled (`stopCue`, phase back to idle, no further nov4 cue until the settings return);
// - while `recheck` stays `needed`, a tick moves neither the wait phase nor the beat (time is paused);
// - a change while the broadcast is playing or complete does not recheck, restart, stop or re-request
//   the broadcast; the director only sets the duck gain (-18 dB) or the normal gain (0 dB).

const SEED_6 = 20260406;
const CAL_TAU = 200;
const CAL_CUTOFF = 2000;
const NOV4 = "vo.nov4.signoff";

type Op6 =
  | { k: "tau"; v: number }
  | { k: "cutoff"; v: number }
  | { k: "restore" }
  | { k: "tick" }
  | { k: "advance" }
  | { k: "settle" }
  | { k: "transcript" };

const op6Arb: fc.Arbitrary<Op6> = fc.oneof(
  { weight: 2, arbitrary: fc.constantFrom(CAL_TAU, 100, 300, 1000).map((v): Op6 => ({ k: "tau", v })) },
  { weight: 2, arbitrary: fc.constantFrom(CAL_CUTOFF, 1500, 2400, 6000).map((v): Op6 => ({ k: "cutoff", v })) },
  { weight: 2, arbitrary: fc.constant<Op6>({ k: "restore" }) },
  { weight: 2, arbitrary: fc.constant<Op6>({ k: "tick" }) },
  { weight: 5, arbitrary: fc.constant<Op6>({ k: "advance" }) },
  { weight: 3, arbitrary: fc.constant<Op6>({ k: "settle" }) },
  { weight: 1, arbitrary: fc.constant<Op6>({ k: "transcript" }) },
);
const ops6Arb = fc.array(op6Arb, { minLength: 5, maxLength: 40 });

async function yieldMicrotasks(n = 5): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

/** The intended story up to the Continue after Task E (calibration recorded, companionship wait started). */
async function playToCompanionship(h: StoryHarness): Promise<void> {
  const press = (beat: StoryBeat, action: StoryAction): void => h.send({ type: "chapter.actionPressed", beat, action });
  const pass = (statuses: Partial<Record<MvpTaskId, Status>>): void => {
    const confirming: Partial<Record<MvpTaskId, Status>> = {};
    for (const id of Object.keys(statuses) as MvpTaskId[]) confirming[id] = "confirming";
    h.tasks(confirming);
    h.tasks(statuses);
  };
  h.send({ type: "prologue.completed" });
  h.player({ power: true });
  h.player({ tuningKhz: 1080, rfBandwidthSetting: "wide" });
  pass({ B: "PASS" });
  h.tick(1000);
  h.tick(1000);
  press("static", "Continue");
  h.send({ type: "bobo.clicked", presence: "visible" });
  h.openObject("desk-note", "back");
  h.closeObject("desk-note");
  await h.settle();
  press("listener", "Continue");
  h.player({ rfBandwidthSetting: "medium" });
  press("storm", "Play the tape");
  pass({ C: "PASS" });
  await h.settle();
  const tape = h.lastCue("vo.nov3.signoff")!;
  h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: tape.runId, marker: "cut" });
  h.openObject("cassette-case", "back");
  h.closeObject("cassette-case");
  await h.settle();
  press("storm", "Continue");
  pass({ C: "PASS" });
  press("storm", "Continue");
  press("wait", "Begin calibration");
  h.player({ detectorTauUs: CAL_TAU });
  pass({ D: "PASS" });
  press("wait", "Continue");
  press("wait", "Begin calibration");
  h.player({ audioLpfCutoffHz: CAL_CUTOFF });
  pass({ D: "PASS", E: "PASS" });
  press("wait", "Continue");
}

function property6(stats: { needed: number; cancelled: number; duckedChanges: number }) {
  return snapshotProperty(ops6Arb, async (ops) => {
    const h = trackedHarness();
    await playToCompanionship(h);
    const snap0 = h.director.getSnapshot();
    if (!snap0.calibrationValid || snap0.calibration === null) throw new Error("calibration not recorded by the prefix");
    const nov4Cues = (): number => h.cues.filter((c) => c.cueId === NOV4).length;
    const nov4Stops = (): number => h.calls.filter((c) => c.method === "stopCue" && c.arg === NOV4).length;

    for (const op of ops) {
      const before = h.director.getSnapshot();
      const cuesBefore = nov4Cues();
      const stopsBefore = nov4Stops();
      const callsBefore = h.calls.length;
      let change = false;
      switch (op.k) {
        case "tau":
          change = true;
          h.player({ detectorTauUs: op.v });
          break;
        case "cutoff":
          change = true;
          h.player({ audioLpfCutoffHz: op.v });
          break;
        case "restore":
          change = true;
          h.player({ detectorTauUs: CAL_TAU, audioLpfCutoffHz: CAL_CUTOFF });
          break;
        case "tick":
          h.tick(1000);
          await yieldMicrotasks();
          break;
        case "advance":
          for (let i = 0; i < 4; i++) {
            h.tick(1000);
            await yieldMicrotasks();
          }
          break;
        case "settle":
          await h.settle();
          break;
        case "transcript":
          h.send({ type: "transcript.completed", cueId: NOV4 });
          break;
      }
      const after = h.director.getSnapshot();
      const where = `${JSON.stringify(op)} (${before.beat}/${String(before.waitPhase)}/${before.farewellPhase}/${before.recheck} -> ${after.beat}/${String(after.waitPhase)}/${after.farewellPhase}/${after.recheck})`;
      const newCues = nov4Cues() - cuesBefore;

      // 6.1, 6.12: the broadcast is requested only while the calibration holds.
      if (newCues > 0 && !after.calibrationValid) throw new Error(`nov4 cue requested with an invalid calibration: ${where}`);
      if (newCues > 0 && after.recheck !== "none") throw new Error(`nov4 cue requested while recheck is ${after.recheck}: ${where}`);
      if (!after.calibrationValid && after.farewellPhase === "playing" && newCues > 0) throw new Error(`playing from an invalid calibration: ${where}`);

      const waitRunning = before.beat === "wait" && (before.waitPhase === "companionship" || before.waitPhase === "complete");
      const farewellIdle = before.beat === "farewell" && (before.farewellPhase === "idle" || before.farewellPhase === "preparing");
      const becameInvalid = change && before.calibrationValid && !after.calibrationValid;

      // 6.2, 6.3, 6.4: idle or preparing: recheck needed, preparing broadcast cancelled.
      if (becameInvalid && before.recheck === "none" && (waitRunning || farewellIdle)) {
        stats.needed++;
        if (after.recheck !== "needed") throw new Error(`recheck not needed after a calibration change: ${where}`);
        if (after.beat === "farewell" && after.farewellPhase === "playing") throw new Error(`broadcast playing after a change: ${where}`);
        if (before.farewellPhase === "preparing") {
          stats.cancelled++;
          if (after.farewellPhase !== "idle") throw new Error(`preparing broadcast not cancelled: ${where}`);
          if (nov4Stops() !== stopsBefore + 1) throw new Error(`stopCue not requested for a preparing broadcast: ${where}`);
        }
        if (newCues !== 0) throw new Error(`new nov4 cue on an invalidating change: ${where}`);
      }

      // 6.6: companionship time is paused while a recheck is needed.
      if ((op.k === "tick" || op.k === "advance") && before.recheck === "needed" && after.recheck === "needed") {
        if (after.waitPhase !== before.waitPhase || after.beat !== before.beat || after.companionshipComplete !== before.companionshipComplete) {
          throw new Error(`companionship time advanced while recheck is needed: ${where}`);
        }
        if (newCues !== 0) throw new Error(`nov4 cue requested while recheck is needed: ${where}`);
      }

      // 6.11: playing or complete: a change only ducks; no recheck, no stop, no re-render or restart.
      if (change && before.beat === "farewell" && (before.farewellPhase === "playing" || before.farewellPhase === "complete")) {
        stats.duckedChanges++;
        if (after.recheck !== "none") throw new Error(`recheck set while the broadcast is ${before.farewellPhase}: ${where}`);
        if (after.farewellPhase !== before.farewellPhase) throw new Error(`farewell phase changed by a calibration change: ${where}`);
        if (newCues !== 0) throw new Error(`broadcast re-requested by a calibration change: ${where}`);
        if (nov4Stops() !== stopsBefore) throw new Error(`broadcast stopped by a calibration change: ${where}`);
        for (const call of h.calls.slice(callsBefore)) {
          if (call.method === "setGain") {
            const [cueId, gainDb] = call.arg as [string, number];
            if (cueId === NOV4 && gainDb !== -18 && gainDb !== 0) throw new Error(`gain ${gainDb} dB is not the -18 dB duck: ${where}`);
          } else {
            throw new Error(`port call ${call.method} on a calibration change while playing: ${where}`);
          }
        }
      }
    }
    await h.settle();
  });
}

describe("Feature: story-progression-p0, Property 6: final broadcast needs a valid calibration", () => {
  it("the Nov. 4 broadcast is requested only with a valid calibration; a change rechecks while idle or preparing and only ducks once playing", async () => {
    const stats = { needed: 0, cancelled: 0, duckedChanges: 0 };
    const details = await fc.check(property6(stats), { numRuns: 100, seed: SEED_6 });
    // eslint-disable-next-line no-console
    console.log(
      `P6 real: failed=${details.failed} seed=${details.seed} runs=${details.numRuns} stats=${JSON.stringify(stats)} ` +
        `counterexample=${JSON.stringify(details.counterexample)?.slice(0, 400)} error=${String(details.errorInstance).slice(0, 300)}`,
    );
    throwIfFailed(details);
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
    expect(stats.needed).toBeGreaterThan(0);
    expect(stats.duckedChanges).toBeGreaterThan(0);
  }, 120_000);
});

// Feature: story-progression-p0, Property 7: no hidden time while reading
// **Validates: Requirements 7.2, 9.5, 9.7, 9.8, 9.10, 9.11, 9.16, 9.17, 9.19**
//
// Manual illustrations and `trackReaders: true`. Random sequences of tick, reader open / close,
// view.changed, Bobo clicks and illustration settlements (finished / skipped / interrupted / rejected)
// run in three stages: the `static` hold (2 s), the `listener` naming, and the hidden `wait`
// companionship time (12 s). An independent model accumulates a tick only when, at the start of the
// interval, no tracked reader is open and no illustration other than `ill3` is pending. After every act:
//   - `reading` equals the model's reading state;
//   - static: Continue is available exactly when the model's hold reached 2 s and nothing is read;
//   - listener: the naming illustration (`ill2`) is requested exactly once greeting and photo are done
//     and the reading has ended, never earlier;
//   - wait: `companionshipComplete` equals (model time >= 12 s); the beat is `farewell` only after that
//     time was reached with nothing being read, and the Nov. 4 cue is requested only then.
// A final flush closes every reader, settles every illustration, and checks the story moved on.

const SEED_7 = 20260407;
type Stage7 = "static" | "listener" | "wait";
type Op7 =
  | { k: "tick"; ms: number }
  | { k: "open"; id: "desk-note" | "cassette-case" | "notebook"; side: "front" | "back" }
  | { k: "close"; id: "desk-note" | "cassette-case" | "notebook" }
  | { k: "view"; view: "workshop" | "radio" | "analyzer" }
  | { k: "settle"; index: number; outcome: "finished" | "skipped" | "interrupted" | "reject" }
  | { k: "bobo" };

function ops7Arb(stage: Stage7): fc.Arbitrary<Op7[]> {
  const ids: Array<"desk-note" | "cassette-case" | "notebook"> =
    stage === "static" ? ["notebook"] : stage === "listener" ? ["notebook", "desk-note"] : ["notebook", "desk-note", "cassette-case"];
  const tickMs = stage === "static" ? fc.integer({ min: 100, max: 1500 }) : fc.integer({ min: 300, max: 3000 });
  const arb = fc.oneof(
    { weight: 5, arbitrary: tickMs.map((ms): Op7 => ({ k: "tick", ms })) },
    {
      weight: 3,
      arbitrary: fc.record({ k: fc.constant("open" as const), id: fc.constantFrom(...ids), side: fc.constantFrom("front" as const, "back" as const) }),
    },
    { weight: 3, arbitrary: fc.record({ k: fc.constant("close" as const), id: fc.constantFrom(...ids) }) },
    { weight: 1, arbitrary: fc.record({ k: fc.constant("view" as const), view: fc.constantFrom("workshop" as const, "radio" as const, "analyzer" as const) }) },
    {
      weight: 2,
      arbitrary: fc.record({
        k: fc.constant("settle" as const),
        index: fc.nat(5),
        outcome: fc.constantFrom("finished" as const, "skipped" as const, "interrupted" as const, "reject" as const),
      }),
    },
    { weight: 1, arbitrary: fc.constant<Op7>({ k: "bobo" }) },
  );
  return fc.array(arb, { minLength: 1, maxLength: stage === "wait" ? 40 : 25 });
}

function pass7(h: StoryHarness, statuses: Partial<Record<MvpTaskId, Status>>): void {
  const confirming: Partial<Record<MvpTaskId, Status>> = {};
  for (const id of Object.keys(statuses) as MvpTaskId[]) confirming[id] = "confirming";
  h.tasks(confirming);
  h.tasks(statuses);
}

async function settleIfPending(h: StoryHarness, id: CutsceneId): Promise<void> {
  if (h.pendingCutscenes().includes(id)) await h.settleCutscene(id, "finished");
}

/** Drives the intended story (manual illustrations) up to the start of `stage`, with nothing open. */
async function prefix7(h: StoryHarness, stage: Stage7): Promise<void> {
  const press = (beat: StoryBeat, action: StoryAction): void => h.send({ type: "chapter.actionPressed", beat, action });
  h.send({ type: "prologue.completed" });
  h.player({ power: true });
  h.player({ tuningKhz: 1080, rfBandwidthSetting: "wide" });
  pass7(h, { B: "PASS" });
  if (stage === "static") return;
  h.tick(1000);
  h.tick(1000);
  press("static", "Continue");
  if (stage === "listener") return;
  h.send({ type: "bobo.clicked", presence: "visible" });
  h.openObject("desk-note", "back");
  h.closeObject("desk-note");
  await settleIfPending(h, "ill1");
  await settleIfPending(h, "ill2");
  press("listener", "Continue");
  h.player({ rfBandwidthSetting: "medium" });
  press("storm", "Play the tape");
  pass7(h, { C: "PASS" });
  await h.settle();
  const tape = h.lastCue("vo.nov3.signoff")!;
  h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: tape.runId, marker: "cut" });
  h.openObject("cassette-case", "back");
  h.closeObject("cassette-case");
  await settleIfPending(h, "ill4");
  press("storm", "Continue");
  pass7(h, { C: "PASS" });
  press("storm", "Continue");
  press("wait", "Begin calibration");
  h.player({ detectorTauUs: 200 });
  pass7(h, { D: "PASS" });
  press("wait", "Continue");
  press("wait", "Begin calibration");
  h.player({ audioLpfCutoffHz: 2000 });
  pass7(h, { D: "PASS", E: "PASS" });
  press("wait", "Continue");
}

function property7(stage: Stage7, stats: { checked: number }) {
  return snapshotProperty(ops7Arb(stage), async (ops) => {
    const h = trackedHarness({ cutscenes: "manual", director: { trackReaders: true } });
    await prefix7(h, stage);
    const readers = new Set<string>();
    const blockingPending = (): CutsceneId[] => h.pendingCutscenes().filter((id) => id !== "ill3");
    const modelReading = (): boolean => readers.size > 0 || blockingPending().length > 0;
    let held = 0;
    let comp = 0;
    let greeted = false;
    let photo = false;
    let named = false;
    const at = (op: Op7): string => `${JSON.stringify(op)} held=${held} comp=${comp} readers=[${[...readers]}] pending=[${blockingPending()}]`;

    const step = async (op: Op7): Promise<void> => {
      const readingBefore = modelReading();
      const nov4Before = h.cues.filter((c) => c.cueId === "vo.nov4.signoff").length;
      switch (op.k) {
        case "tick":
          if (!readingBefore) {
            held += op.ms;
            comp += op.ms;
          }
          h.tick(op.ms);
          break;
        case "open":
          if (stage === "listener" && op.id === "desk-note" && op.side === "back") photo = true;
          readers.add(op.id);
          h.openObject(op.id, op.side);
          break;
        case "close":
          readers.delete(op.id);
          h.closeObject(op.id);
          break;
        case "view":
          readers.clear();
          h.send({ type: "view.changed", view: op.view });
          break;
        case "bobo":
          if (stage === "listener") greeted = true;
          h.send({ type: "bobo.clicked", presence: "visible" });
          break;
        case "settle": {
          const pending = blockingPending();
          if (pending.length === 0) break;
          const id = pending[op.index % pending.length];
          if (op.outcome === "reject") await h.rejectCutscene(id);
          else await h.settleCutscene(id, op.outcome);
          break;
        }
      }
      await Promise.resolve();
      stats.checked++;
      const s = h.director.getSnapshot();
      if (s.reading !== modelReading()) throw new Error(`reading ${s.reading} != model ${modelReading()}: ${at(op)}`);

      if (stage === "static") {
        const want = held >= STATIC_HOLD_MS_7 && !modelReading();
        if (s.continueAvailable !== want) throw new Error(`static Continue ${s.continueAvailable}, model hold says ${want}: ${at(op)}`);
      } else if (stage === "listener") {
        // The naming illustration `ill2` is itself a reading state, so the end of the reading that
        // allows naming is judged without it (Req 9.7, 9.8, 9.19).
        const readingBeforeNaming = readers.size > 0 || blockingPending().some((id) => id !== "ill2");
        if (!named && greeted && photo && !readingBeforeNaming) named = true;
        const ill2 = h.cutscenes.some((c) => c.request.id === "ill2");
        if (ill2 !== named) throw new Error(`naming illustration requested=${ill2}, model expects ${named}: ${at(op)}`);
      } else {
        if (s.companionshipComplete !== comp >= COMPANION_MS_7) {
          throw new Error(`companionshipComplete ${s.companionshipComplete} but model time ${comp} ms: ${at(op)}`);
        }
        const done = comp >= COMPANION_MS_7 && !modelReading();
        if (s.beat === "farewell" && comp < COMPANION_MS_7) throw new Error(`farewell before 12 s of unread tuned time: ${at(op)}`);
        if (s.beat === "wait" && done) throw new Error(`still in wait although the time is complete and nothing is read: ${at(op)}`);
        if (s.beat === "farewell" && h.cues.some((c) => c.cueId === "vo.nov4.signoff") !== true && !modelReading()) {
          throw new Error(`farewell without its broadcast request: ${at(op)}`);
        }
        const nov4After = h.cues.filter((c) => c.cueId === "vo.nov4.signoff").length;
        if (nov4After > nov4Before && (modelReading() || s.beat !== "farewell")) throw new Error(`broadcast requested while reading: ${at(op)}`);
      }
    };

    for (const op of ops) {
      if (stage === "wait" && h.director.getSnapshot().beat === "farewell") break;
      await step(op);
    }

    // Flush: end the reading, then the story must move on by the hidden time alone.
    for (const id of ["notebook", "desk-note", "cassette-case"] as const) await step({ k: "close", id });
    for (let guard = 0; guard < 6 && blockingPending().length > 0; guard++) await step({ k: "settle", index: 0, outcome: "finished" });
    if (stage === "static") {
      await step({ k: "tick", ms: 2000 });
      if (!h.director.getSnapshot().continueAvailable) throw new Error("static hold complete but Continue unavailable");
    } else if (stage === "listener") {
      if (greeted && photo && !named) throw new Error("naming did not start after the reading ended");
    } else {
      for (let i = 0; i < 16 && h.director.getSnapshot().beat === "wait"; i++) {
        await step({ k: "tick", ms: 1000 });
        for (let guard = 0; guard < 3 && blockingPending().length > 0; guard++) await step({ k: "settle", index: 0, outcome: "finished" });
      }
      if (h.director.getSnapshot().beat !== "farewell") throw new Error(`farewell not reached after the reading ended (comp=${comp})`);
      await h.settle();
      if (!h.lastCue("vo.nov4.signoff")) throw new Error("farewell entered without the Nov. 4 request");
    }
    await h.settle();
  });
}

const STATIC_HOLD_MS_7 = 2000;
const COMPANION_MS_7 = 12000;

describe("Feature: story-progression-p0, Property 7: no hidden time while reading", () => {
  for (const stage of ["static", "listener", "wait"] as const) {
    it(`${stage}: the hidden hold / naming / companionship time ignores intervals with a reader or an illustration open`, async () => {
      const stats = { checked: 0 };
      const details = await fc.check(property7(stage, stats), { numRuns: NUM_RUNS, seed: SEED_7 });
      // eslint-disable-next-line no-console
      console.log(
        `P7 ${stage}: failed=${details.failed} seed=${details.seed} runs=${details.numRuns} checkedStates=${stats.checked} ` +
          `counterexample=${JSON.stringify(details.counterexample)?.slice(0, 400)} error=${String(details.errorInstance).slice(0, 300)}`,
      );
      throwIfFailed(details);
      expect(details.numRuns).toBeGreaterThanOrEqual(100);
      expect(stats.checked).toBeGreaterThan(0);
    }, 120_000);
  }
});

// Feature: story-progression-p0, Property 11: Bobo, desk note and cassette are never early
// **Validates: Requirements 7.1, 7.4, 7.5, 7.6, 7.8, 7.9**
//
// The intended story path with random noise between the steps (same acts as Property 22, readers
// tracked). After every act: in `static` Bobo is visible only with Task B latched and the station tuned
// (dial 1075-1084, power on); `deskPhotoAvailable` is false in `intro` / `static`, and a photo event sent
// there changes nothing (no reader opens, snapshot unchanged); `cassetteAvailable` is true only after
// the tape reached the historical cut; the tape cue starts only on the player's `Play the tape`,
// never on `storm` entry.

const SEED_11 = 20260411;

function property11() {
  return snapshotProperty(runArb, async (noise) => {
    const h = trackedHarness({ director: { trackReaders: true } });
    const seenPass = new Set<MvpTaskId>();
    const tapeCues = (): number => h.cues.filter((c) => c.cueId === "vo.nov3.signoff").length;
    let cutWithC = false;
    const steps: Act[] = [];
    SCRIPT.forEach((act, i) => steps.push(...noise[i], act));
    for (const act of steps) {
      const before = h.director.getSnapshot();
      const beforeJson = JSON.stringify(before);
      const tapesBefore = tapeCues();
      const cutPossible = act.k === "tapeCut" && before.beat === "storm" && h.lastCue("vo.nov3.signoff") !== undefined;
      apply(h, act, seenPass);
      await Promise.resolve();
      const s = h.director.getSnapshot();
      const r = h.receiver.get();
      if (cutPossible && s.beat === "storm") cutWithC = true;

      const tuned = r.power && r.tuningKhz >= 1075 && r.tuningKhz <= 1084;
      if (s.beat === "static") {
        const visible = h.lastPresentation()?.bobo?.presence === "visible";
        if (visible && !(s.tasks.B && tuned)) throw new Error(`Bobo visible in static without Task B and a tuned station (B=${s.tasks.B}, tuned=${tuned})`);
      }
      if ((s.beat === "intro" || s.beat === "static") && s.deskPhotoAvailable) throw new Error(`deskPhotoAvailable in ${s.beat}`);
      if (act.k === "photo" && (before.beat === "intro" || before.beat === "static") && (s.beat === before.beat)) {
        if (s.reading !== before.reading || JSON.stringify(s) !== beforeJson) throw new Error(`photo event before listener changed the story (${before.beat})`);
      }
      if (s.cassetteAvailable && !cutWithC) throw new Error("cassetteAvailable before the tape reached the historical cut");
      const isPlay = act.k === "action" && act.action === "Play the tape";
      if (tapeCues() > tapesBefore && !isPlay) throw new Error(`tape started by ${act.k} (beat ${before.beat} -> ${s.beat})`);
      if (before.beat !== "storm" && s.beat === "storm" && tapeCues() > tapesBefore) throw new Error("tape started on storm entry");
    }
    await h.settle();
  });
}

describe("Feature: story-progression-p0, Property 11: Bobo, desk note and cassette are never early", () => {
  it("Bobo, the desk note, photo events, the cassette and the tape never come before their conditions", async () => {
    const details = await run("P11 real", property11(), SEED_11);
    throwIfFailed(details);
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  }, 120_000);
});
