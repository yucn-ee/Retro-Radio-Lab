import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ControlPatch, MvpTaskId, RfBandwidthSetting, StoryAction, StoryBeat } from "../../src/receiver";
import { createStoryHarness, type HarnessOptions, type Status, type StoryHarness } from "./helpers/storyHarness";

// Feature: receiver-mvp-dsp, Property 22: Task A is independent of the RF_Filter setting; no silent parameter reset
// **Validates: Requirements 21.1, 21.2** (MVP: the no-silent-reset part; Task A is removed, its part is future-only)
// Feature: receiver-mvp-dsp, Property 20: detectorMode latch
// **Validates: Requirements 10.3**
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
    { k: "action", beat: "current", action: "Play the tape" },
    { k: "action", beat: "current", action: "Stay with Bobo" },
    { k: "view", view: "analyzer" },
  ),
);

/** The intended story path as acts. */
const SCRIPT: Act[] = [
  { k: "prologue" },
  { k: "player", patch: { power: true } },
  { k: "player", patch: { tuningKhz: 1080 } },
  { k: "player", patch: { rfBandwidthSetting: "wide" } },
  { k: "tasks", statuses: { B: "PASS" } },
  { k: "tick", ms: 2500, idleMs: 0 },
  { k: "bobo" },
  { k: "photo" },
  { k: "action", beat: "listener", action: "Play the tape" },
  { k: "player", patch: { rfBandwidthSetting: "medium" } },
  { k: "tasks", statuses: { B: "PASS", C: "PASS" } },
  { k: "tapeCut" },
  { k: "caseBack" },
  { k: "player", patch: { detectorTauUs: 200 } },
  { k: "tasks", statuses: { D: "PASS" } },
  { k: "player", patch: { audioLpfCutoffHz: 2000 } },
  { k: "tasks", statuses: { D: "PASS", E: "PASS" } },
  ...Array.from({ length: 13 }, (): Act => ({ k: "tick", ms: 1000, idleMs: 0 })),
  { k: "nov4End" },
  { k: "action", beat: "farewell", action: "Stay with Bobo" },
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

const ALLOWED_PORT_CALLS = new Set(["setEngineeringTask", "goTo", "stopCue", "setGain"]);

function storyProperty(options: HarnessOptions, check: "P22" | "P20") {
  return fc.asyncProperty(runArb, async (noise) => {
    const h = createStoryHarness(options);
    const seenPass = new Set<MvpTaskId>();
    let enteredWait = false;
    const violations: string[] = [];
    h.director.subscribe((e, s) => {
      if (e.type === "beat.entered" && e.beat === "wait") enteredWait = true;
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
        const want = enteredWait ? "rc" : "ideal";
        if (s.detectorMode !== want) throw new Error(`detectorMode ${s.detectorMode} (expected ${want}, wait entered: ${enteredWait})`);
      }
      if (violations.length) throw new Error(violations.join("; "));
      if ("A" in h.director.getSnapshot().tasks) throw new Error("Task A present");
    }
    await h.settle();
  });
}

function run(label: string, prop: ReturnType<typeof storyProperty>, seed: number) {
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

describe("Feature: receiver-mvp-dsp, Property 22: no silent parameter reset (MVP part)", () => {
  it("the director never changes a calibration control on any beat transition", async () => {
    const details = await run("P22 real", storyProperty({}, "P22"), SEED_22);
    if (details.failed) throw new Error(fc.defaultReportMessage(details) ?? "property failed");
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  }, 120_000);

  it("detects a host that resets the RF filter on a context change (mutant check)", async () => {
    expect((await run("P22 mutant resetsFilter", storyProperty(resetsFilter, "P22"), SEED_22)).failed).toBe(true);
  }, 120_000);
});

describe("Feature: receiver-mvp-dsp, Property 20: detectorMode latch", () => {
  it("detectorMode is ideal before the Task D entry and rc in every state after it", async () => {
    const details = await run("P20 real", storyProperty({}, "P20"), SEED_20);
    if (details.failed) throw new Error(fc.defaultReportMessage(details) ?? "property failed");
    expect(details.numRuns).toBeGreaterThanOrEqual(100);
  }, 120_000);

  it("detects a host that sets detectorMode back to ideal after Task E (mutant check)", async () => {
    expect((await run("P20 mutant unlatchesDetector", storyProperty(unlatchesDetector, "P20"), SEED_20)).failed).toBe(true);
  }, 120_000);
});
