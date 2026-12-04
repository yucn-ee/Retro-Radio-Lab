import { describe, expect, it } from "vitest";
import { FS } from "../../src/config/frequencyPlan";
import {
  COMPANIONSHIP_MS,
  FINAL_BROADCAST_STAND_IN_SOURCE,
  NOTEBOOK_UNLOCKS,
  STORY_BEATS,
  STORY_LINES,
  STORY_LINE_HOLD_MS,
  createFinalBroadcastPrerender,
  type FinalBroadcastPrerender,
} from "../../src/receiver";
import { createFakePrerender, createStoryHarness, playThrough, type StoryHarness } from "./helpers/storyHarness";

// Task 19.1 / story-progression-p0 task 5.1: the seven-beat Story_Director against a fake of Codex's
// GameSessionPort. A confirmed PASS only latches a task; the player presses `Begin calibration` /
// `Continue` to move on.

const CODEX_NOTEBOOK_IDS = [
  "receiver-architecture", "using-the-service-analyzer", "signal-and-noise", "frequency-tuning",
  "carrier-and-sidebands", "rf-filtering", "bandwidth-and-sound-quality", "envelope-detection",
  "rc-time-constant", "audio-low-pass-filtering", "engineers-reference",
];

describe("story data alignment with Codex", () => {
  it("seven beats; eleven notebook page ids identical to Codex's notebook-pages.ts", () => {
    expect(STORY_BEATS).toEqual(["intro", "static", "listener", "storm", "wait", "farewell", "ending"]);
    expect(Object.keys(NOTEBOOK_UNLOCKS).sort()).toEqual([...CODEX_NOTEBOOK_IDS].sort());
  });
});

// --- local helpers: drive the harness to the start of a beat with the player's own actions ----------

type Beat = "static" | "listener" | "storm" | "wait";

function press(h: StoryHarness, beat: Beat | "farewell", action: "Continue" | "Begin calibration" | "Play the tape"): void {
  h.send({ type: "chapter.actionPressed", beat, action });
}

/** Publishes a confirming update, then a PASS for the same settings (two valid renders). */
function pass(h: StoryHarness, ...ids: Array<"B" | "C" | "D" | "E">): void {
  const confirming: Partial<Record<"B" | "C" | "D" | "E", "confirming">> = {};
  const passing: Partial<Record<"B" | "C" | "D" | "E", "PASS">> = {};
  for (const id of ids) {
    confirming[id] = "confirming";
    passing[id] = "PASS";
  }
  h.tasks(confirming);
  h.tasks(passing);
}

/** Prologue, power on, tuned to 1080, Task B passed, station held 2 s. Still in `static`. */
function toStaticReady(h: StoryHarness): void {
  h.send({ type: "prologue.completed" });
  h.player({ power: true });
  h.player({ tuningKhz: 1080 });
  pass(h, "B");
  h.tick(2000);
}

/** Static -> `listener` by the player's Continue. */
function toListener(h: StoryHarness): void {
  toStaticReady(h);
  press(h, "static", "Continue");
}

/** Listener -> `storm`: greet, photo back (ill1), naming (ill2), then Continue. */
async function toStorm(h: StoryHarness): Promise<void> {
  toListener(h);
  h.send({ type: "bobo.clicked", presence: "visible" });
  h.openObject("desk-note", "back");
  h.closeObject("desk-note");
  await h.settle();
  press(h, "listener", "Continue");
  h.player({ rfBandwidthSetting: "medium" });
}

/** Storm -> `wait`: the tape runs to the cut with Task C latched, the case back is read, Continue. */
async function toWait(h: StoryHarness): Promise<void> {
  await toStorm(h);
  press(h, "storm", "Play the tape");
  pass(h, "C");
  await h.settle();
  const tape = h.lastCue("vo.nov3.signoff")!;
  h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: tape.runId, marker: "cut" });
  h.openObject("cassette-case", "back");
  h.closeObject("cassette-case");
  await h.settle();
  press(h, "storm", "Continue");
  pass(h, "C");
  press(h, "storm", "Continue");
  expect(h.director.getSnapshot().beat).toBe("wait");
}

/** Wait: Begin calibration and Continue for Task D, then for Task E. Ends in the companionship wait. */
function calibrate(h: StoryHarness): void {
  if (h.director.getSnapshot().beat === "storm") {
    pass(h, "C");
    press(h, "storm", "Continue");
  }
  press(h, "wait", "Begin calibration");
  h.player({ detectorTauUs: 200 });
  pass(h, "D");
  press(h, "wait", "Continue");
  press(h, "wait", "Begin calibration");
  h.player({ audioLpfCutoffHz: 2000 });
  pass(h, "D", "E");
  press(h, "wait", "Continue");
}

describe("full story path (happy path)", () => {
  it("runs intro to Home with Begin calibration / Continue, confirmed results only, the six illustrations and the calibrated broadcast", async () => {
    const h = createStoryHarness();
    await playThrough(h);
    const s = h.director.getSnapshot();
    expect(s.beat).toBe("ending");
    expect(s.tasks).toEqual({ B: true, C: true, D: true, E: true });
    expect(s.companionshipComplete).toBe(true);
    expect(s.farewellPhase).toBe("complete");
    expect(s.calibrationValid).toBe(true);
    expect(h.events.filter((e) => e.type === "beat.entered").map((e) => (e as { beat: string }).beat)).toEqual([
      "static", "listener", "storm", "wait", "farewell", "ending",
    ]);
    // Home only after the formal ending condition.
    expect(s.homeShown).toBe(false);
    expect(h.cutscenes.some((c) => c.request.id === "ill6")).toBe(false);
    h.player({ power: false });
    expect(h.director.getSnapshot().homeShown).toBe(true);
    const last = h.lastPresentation()!;
    expect(last.action).toBe("Play again");
    expect(last.bobo).toEqual({ presence: "visible", pose: 6 });

    const ids = h.cutscenes.map((c) => `${c.request.id}${c.request.mode ? ":" + c.request.mode : ""}`);
    expect(ids).toEqual(["ill1", "ill2", "ill3", "ill3:storm-cut", "ill4", "ill5", "ill6"]);
    const storm = h.cutscenes.filter((c) => c.request.id === "ill3");
    expect(storm.every((c) => c.stormRunId === "nov3-1")).toBe(true);
    expect([...h.director.getSnapshot().notebookUnlocked].sort()).toEqual([...CODEX_NOTEBOOK_IDS].filter((p) => p !== "using-the-service-analyzer").sort());

    // Engineering contexts in order (one per task start, plus the return to station reception).
    expect(h.calls.filter((c) => c.method === "setEngineeringTask").map((c) => c.arg)).toEqual(["B", "C", "D", "E", "C"]);
    expect(h.calls.filter((c) => c.method === "goTo").map((c) => c.arg)).toEqual(["analyzer", "analyzer", "radio"]);
    // Calibration kept: the farewell rendered with the player's settings.
    expect(h.receiver.get()).toMatchObject({ tuningKhz: 1080, rfBandwidthSetting: "medium", detectorTauUs: 200, audioLpfCutoffHz: 2000 });
    expect(h.director.getSnapshot().calibration).toEqual({ detectorTauUs: 200, audioLpfCutoffHz: 2000 });
    expect(h.prepared.length).toBe(1);
    expect(h.calls).toContainEqual({ method: "stopCue", arg: "vo.nov4.signoff" });
    // No Task A anywhere.
    expect(JSON.stringify(h.events)).not.toContain('"task":"A"');
  });

  it("holds the farewell lines for explicit reading, with a quiet pause and no idle auto-ending", async () => {
    const h = createStoryHarness();
    await playThrough(h, "farewell");
    const run = h.lastCue("vo.nov4.signoff")!;
    h.send({ type: "cue.ended", cueId: run.cueId as "vo.nov4.signoff", runId: run.runId });
    expect(h.lastPresentation()!.line).toBe(STORY_LINES.farewellDone.text);
    expect(h.director.getSnapshot().continueAvailable).toBe(false);
    h.tick(1799);
    press(h, "farewell", "Continue");
    expect(h.lastPresentation()!.line).toBe(STORY_LINES.farewellDone.text);
    h.tick(1);
    press(h, "farewell", "Continue");
    expect(h.lastPresentation()!.line).toBe(STORY_LINES.farewellGoodnight.text);
    h.tick(30000, 30000);
    expect(h.director.getSnapshot().beat).toBe("farewell");
    expect(h.lastPresentation()!.line).toBe(STORY_LINES.farewellGoodnight.text);
    press(h, "farewell", "Continue");
    h.tick(30000, 30000);
    expect(h.director.getSnapshot()).toMatchObject({ beat: "ending", homeShown: false });
    h.player({ power: false });
    expect(h.director.getSnapshot().homeShown).toBe(true);
  });

  it("the companionship wait shows no countdown, number or progress", async () => {
    const h = createStoryHarness();
    await playThrough(h, "farewell");
    const waitPresentations = h.presentations.filter((p) => p.beat === "wait");
    expect(waitPresentations.length).toBeGreaterThan(3);
    for (const p of waitPresentations) {
      expect(`${p.objective ?? ""} ${p.line ?? ""}`).not.toMatch(/\d/);
    }
  });
});

describe("gates", () => {
  it("static: only Task B's valid PASS latches it, and the story still waits for Continue", () => {
    const h = createStoryHarness();
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.player({ tuningKhz: 1080 });
    h.tasks({ B: "confirming", C: "PASS", D: "PASS", E: "PASS" });
    for (let i = 0; i < 10; i++) h.tick(1000);
    expect(h.director.getSnapshot().beat).toBe("static");
    expect(h.director.getSnapshot().tasks).toEqual({ B: false, C: false, D: false, E: false });
    expect(h.director.getSnapshot().continueAvailable).toBe(false);
    h.tasks({ B: "PASS" });
    expect(h.director.getSnapshot().tasks.B).toBe(true);
    expect(h.director.getSnapshot().taskStep).toBe("passed");
    for (let i = 0; i < 5; i++) h.tick(1000);
    // A confirmed PASS no longer advances the story.
    expect(h.director.getSnapshot().beat).toBe("static");
    expect(h.director.getSnapshot().continueAvailable).toBe(true);
    expect(h.lastPresentation()!.action).toBe("Continue");
    press(h, "static", "Continue");
    expect(h.director.getSnapshot().beat).toBe("listener");
  });

  it("static: Continue needs the station held tuned for 2 s continuously after the PASS", () => {
    const h = createStoryHarness();
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.player({ tuningKhz: 1080 });
    h.tasks({ B: "PASS" });
    h.tick(1500);
    h.player({ tuningKhz: 1085 });
    h.player({ tuningKhz: 1080 });
    h.tick(1500);
    expect(h.director.getSnapshot().continueAvailable).toBe(false);
    expect(h.director.getSnapshot().continueBlockedReason).toBe("story");
    press(h, "static", "Continue"); // not offered yet: ignored
    expect(h.director.getSnapshot().beat).toBe("static");
    h.tick(600);
    expect(h.director.getSnapshot().beat).toBe("static");
    expect(h.director.getSnapshot().continueAvailable).toBe(true);
    press(h, "static", "Continue");
    expect(h.director.getSnapshot().beat).toBe("listener");
  });

  it("storm: the historical cut unlocks the case before C; only a fresh C PASS after the memory permits Wait", async () => {
    const h = createStoryHarness();
    await toStorm(h);
    press(h, "storm", "Play the tape");
    h.openObject("cassette-case", "back");
    expect(h.director.getSnapshot().cassetteAvailable).toBe(false);
    pass(h, "C"); // out-of-context results cannot pass the later task
    expect(h.director.getSnapshot().tasks.C).toBe(false);
    h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: "old-run", marker: "cut" });
    expect(h.director.getSnapshot().cassetteAvailable).toBe(false);
    h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: "nov3-1", marker: "cut" });
    expect(h.lastPresentation()!.line).toBe(STORY_LINES.stormCut.text);
    expect(h.director.getSnapshot().cassetteAvailable).toBe(true);
    h.openObject("cassette-case", "back"); h.closeObject("cassette-case");
    await h.settle();
    expect(h.director.getSnapshot().continueAvailable).toBe(true);
    press(h, "storm", "Continue");
    expect(h.director.getSnapshot()).toMatchObject({ beat: "storm", taskStep: "active", activeTask: "C", tasks: { C: false } });
    press(h, "storm", "Continue");
    expect(h.director.getSnapshot().beat).toBe("storm");
    pass(h, "C");
    press(h, "storm", "Continue");
    expect(h.director.getSnapshot().beat).toBe("wait");
    expect(h.cues.filter((c) => c.cueId === "vo.nov3.signoff")).toHaveLength(1);
  });

  it("storm: an unavailable Nov. 3 cue falls back to the caption length", async () => {
    const h = createStoryHarness({ cueOutcome: (r) => (r.cueId === "vo.nov3.signoff" ? "unavailable" : "playing") });
    await toStorm(h);
    press(h, "storm", "Play the tape");
    pass(h, "C");
    await h.settle();
    for (let i = 0; i < 19; i++) h.tick(1000);
    expect(h.lastPresentation()!.cassetteAvailable).toBe(false);
    h.tick(1000);
    expect(h.lastPresentation()!.cassetteAvailable).toBe(true);
  });

  it("wait: D then E in order, each started by Begin calibration and ended by Continue; companionship counts only tuned time", async () => {
    const h = createStoryHarness();
    await toWait(h);
    expect(h.director.getSnapshot().waitPhase).toBe("D");
    expect(h.director.getSnapshot().taskStep).toBe("intro");
    // A PASS before Begin calibration is not latched (no D context was started).
    h.tasks({ D: "PASS" });
    expect(h.director.getSnapshot().tasks.D).toBe(false);
    press(h, "wait", "Begin calibration");
    h.player({ detectorTauUs: 200 });
    h.tasks({ E: "PASS" }); // E PASS before D is not latched
    expect(h.director.getSnapshot().tasks.E).toBe(false);
    pass(h, "D");
    expect(h.director.getSnapshot().tasks.D).toBe(true);
    expect(h.director.getSnapshot().waitPhase).toBe("D"); // still waiting for Continue
    press(h, "wait", "Continue");
    expect(h.director.getSnapshot().waitPhase).toBe("E");
    expect(h.director.getSnapshot().taskStep).toBe("intro");
    press(h, "wait", "Begin calibration");
    h.player({ audioLpfCutoffHz: 2000 });
    pass(h, "D", "E");
    expect(h.director.getSnapshot().tasks.E).toBe(true);
    expect(h.director.getSnapshot().waitPhase).toBe("E"); // the PASS alone does not leave the analyzer
    press(h, "wait", "Continue");
    expect(h.director.getSnapshot().waitPhase).toBe("companionship");
    for (let i = 0; i < 6; i++) h.tick(1000);
    h.player({ tuningKhz: 1090 }); // away: the hidden time pauses
    for (let i = 0; i < 10; i++) h.tick(1000);
    expect(h.director.getSnapshot().beat).toBe("wait");
    h.player({ tuningKhz: 1080 });
    for (let i = 0; i < 3; i++) h.tick(1000);
    await h.settle(); // the record-click illustration (about 9 s) pauses the hidden time until it closes
    for (let i = 0; i < 2; i++) h.tick(1000);
    expect(h.director.getSnapshot().beat).toBe("wait");
    h.tick(1000);
    expect(h.director.getSnapshot().beat).toBe("farewell");
    expect(COMPANIONSHIP_MS).toBe(12000);
    await h.settle();
  });
});

describe("farewell broadcast", () => {
  it("power off while playing: interrupted, then replayed on power on; Home is not shown outside ending", async () => {
    const h = createStoryHarness();
    await playThrough(h, "farewell");
    expect(h.director.getSnapshot().farewellPhase).toBe("playing");
    h.player({ power: false });
    expect(h.director.getSnapshot().homeShown).toBe(false);
    h.player({ power: true });
    await h.settle();
    expect(h.lastCue("vo.nov4.signoff")!.runId).toBe("nov4-2");
    expect(h.director.getSnapshot().farewellPhase).toBe("playing");
    h.tick(25000, 25000); // idle in farewell never ends the story
    expect(h.director.getSnapshot().beat).toBe("farewell");
  });

  it("a cue.ended of a superseded run does not complete the farewell", async () => {
    const h = createStoryHarness();
    await playThrough(h, "farewell");
    h.player({ power: false });
    h.player({ power: true });
    await h.settle();
    h.send({ type: "cue.ended", cueId: "vo.nov4.signoff", runId: "nov4-1" });
    expect(h.director.getSnapshot().farewellPhase).toBe("playing");
    h.send({ type: "cue.ended", cueId: "vo.nov4.signoff", runId: "nov4-2" });
    expect(h.director.getSnapshot().farewellPhase).toBe("complete");
  });

  it("detuning during playback ducks the voice by playback gain only (no re-render)", async () => {
    const h = createStoryHarness();
    await playThrough(h, "farewell");
    const renders = h.prepared.length;
    h.player({ tuningKhz: 1090 });
    expect(h.calls).toContainEqual({ method: "setGain", arg: ["vo.nov4.signoff", -18] });
    h.player({ tuningKhz: 1080 });
    expect(h.calls).toContainEqual({ method: "setGain", arg: ["vo.nov4.signoff", 0] });
    await h.settle();
    expect(h.prepared.length).toBe(renders);
  });

  it("an unavailable broadcast falls back to the transcript", async () => {
    const h = createStoryHarness({ cueOutcome: (r) => (r.cueId === "vo.nov4.signoff" ? "unavailable" : "playing") });
    await playThrough(h, "farewell");
    expect(h.director.getSnapshot().farewellPhase).toBe("unavailable");
    expect(h.lastPresentation()!.transcript).toBe("vo.nov4.signoff");
    h.send({ type: "transcript.completed", cueId: "vo.nov4.signoff" });
    expect(h.director.getSnapshot().farewellPhase).toBe("complete");
    h.tick(1800);
    expect(h.lastPresentation()!.action).toBe("Continue");
  });

  it("a receive-chain change after the warm pre-render makes it stale; playback uses a fresh render", async () => {
    const box: { pre?: ReturnType<typeof createFakePrerender> } = {};
    const h = createStoryHarness({ director: { createPrerender: (getState) => (box.pre = createFakePrerender(getState)) } });
    await toWait(h);
    calibrate(h);
    await h.settle();
    expect(h.director.getSnapshot().broadcastStatus).toBe("ready");
    expect(box.pre!.renders).toBe(1);
    // The RF setting is not part of the calibration, so the calibration stays valid but the render is stale.
    h.player({ rfBandwidthSetting: "narrow" });
    expect(h.director.getSnapshot().calibrationValid).toBe(true);
    expect(box.pre!.isStale()).toBe(true);
    for (let i = 0; i < 9; i++) h.tick(1000);
    await h.settle(); // the record-click illustration pauses the hidden time until it closes
    for (let i = 0; i < 3; i++) h.tick(1000);
    await h.settle();
    expect(h.director.getSnapshot().farewellPhase).toBe("playing");
    expect(box.pre!.renders).toBe(2);
    expect(box.pre!.result()!.params.rfBandwidthSetting).toBe("narrow");
  });
});

describe("Final_Broadcast through the real Task 16 chain", () => {
  it("prepares the Nov. 4 broadcast with the real pre-render and labels the stand-in source", async () => {
    const msg = new Float32Array(Math.round(0.5 * FS));
    for (let i = 0; i < msg.length; i++) msg[i] = 0.5 * Math.sin((2 * Math.PI * 400 * i) / FS);
    const box: { real?: FinalBroadcastPrerender } = {};
    const h = createStoryHarness({
      director: {
        createPrerender: (getState) =>
          (box.real = createFinalBroadcastPrerender(getState, {
            loadMessage: async () => msg,
            messageSource: FINAL_BROADCAST_STAND_IN_SOURCE,
          })),
      },
    });
    await playThrough(h, "farewell");
    await h.settle();
    expect(h.director.getSnapshot().farewellPhase).toBe("playing");
    const r = box.real!.result()!;
    expect(r.label).toBe("AM pipeline render");
    expect(r.params).toMatchObject({ tuningKhz: 1080, rfBandwidthSetting: "medium", detectorTauUs: 200, audioLpfCutoffHz: 2000 });
    expect(h.prepared[0].length).toBe(msg.length);
    expect(h.director.getSnapshot().broadcastIsStandIn).toBe(true);
  }, 30_000);
});

describe("lifecycle", () => {
  it("restart (port signal aborted) disposes the director; later events and results are ignored", () => {
    const h = createStoryHarness();
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.abort.abort();
    const before = h.presentations.length;
    h.player({ tuningKhz: 1080 });
    h.tasks({ B: "PASS" });
    h.tick(5000);
    expect(h.presentations.length).toBe(before);
    expect(h.director.getSnapshot().tasks.B).toBe(false);
  });

  it("events before prologue.completed are ignored", () => {
    const h = createStoryHarness();
    h.player({ power: true });
    expect(h.director.getSnapshot().beat).toBe("intro");
    h.send({ type: "prologue.completed" });
    expect(h.director.getSnapshot().beat).toBe("static");
  });
});

// story-progression-p0 task 5.2: task intros, steps and control availability (design P12).
describe("task intros, steps and controls (wait beat)", () => {
  const engineeringCalls = (h: StoryHarness): unknown[] =>
    h.calls.filter((c) => c.method === "setEngineeringTask").map((c) => c.arg);
  const goToCalls = (h: StoryHarness): unknown[] => h.calls.filter((c) => c.method === "goTo").map((c) => c.arg);

  it("the Task D intro selects no context and no view until Begin calibration", async () => {
    const h = createStoryHarness();
    await toWait(h);
    const s = h.director.getSnapshot();
    expect(s.waitPhase).toBe("D");
    expect(s.activeTask).toBe("D");
    expect(s.taskStep).toBe("intro");
    expect(s.continueAvailable).toBe(false);
    expect(engineeringCalls(h)).toEqual(["B", "C"]);
    expect(goToCalls(h)).toEqual(["analyzer"]);
    expect(h.receiver.get().serviceMode).toBe(false);
    const epochs = h.epochCalls;

    press(h, "wait", "Begin calibration");
    expect(h.director.getSnapshot().taskStep).toBe("active");
    expect(engineeringCalls(h)).toEqual(["B", "C", "D"]);
    expect(goToCalls(h)).toEqual(["analyzer", "analyzer"]);
    expect(h.receiver.get().serviceMode).toBe(true);
    expect(h.epochCalls).toBe(epochs + 1);
  });

  it("Continue after D shows the Task E intro with the analyzer still on D; Begin calibration selects E", async () => {
    const h = createStoryHarness();
    await toWait(h);
    press(h, "wait", "Begin calibration");
    h.player({ detectorTauUs: 200 });
    pass(h, "D");
    expect(h.director.getSnapshot().taskStep).toBe("passed");
    expect(h.director.getSnapshot().continueAvailable).toBe(true);
    press(h, "wait", "Continue");

    const s = h.director.getSnapshot();
    expect(s.waitPhase).toBe("E");
    expect(s.activeTask).toBe("E");
    expect(s.taskStep).toBe("intro");
    expect(s.continueAvailable).toBe(false);
    expect(engineeringCalls(h)).toEqual(["B", "C", "D"]); // E not selected yet
    expect(goToCalls(h)).toEqual(["analyzer", "analyzer"]); // still the analyzer, no return to the radio
    expect(h.receiver.get().serviceMode).toBe(true);

    const epochs = h.epochCalls;
    press(h, "wait", "Begin calibration");
    expect(h.director.getSnapshot().taskStep).toBe("active");
    expect(engineeringCalls(h)).toEqual(["B", "C", "D", "E"]);
    expect(h.epochCalls).toBe(epochs + 1);
  });

  it("Continue after E records the calibration, leaves Service Mode, returns to the radio and starts the companionship wait", async () => {
    const h = createStoryHarness();
    await toWait(h);
    press(h, "wait", "Begin calibration");
    h.player({ detectorTauUs: 200 });
    pass(h, "D");
    press(h, "wait", "Continue");
    press(h, "wait", "Begin calibration");
    h.player({ audioLpfCutoffHz: 2000 });
    pass(h, "D", "E");
    let s = h.director.getSnapshot();
    expect(s.taskStep).toBe("passed");
    expect(s.continueAvailable).toBe(true);
    expect(s.calibration).toBeNull();
    expect(s.waitPhase).toBe("E");

    press(h, "wait", "Continue");
    s = h.director.getSnapshot();
    expect(s.beat).toBe("wait");
    expect(s.waitPhase).toBe("companionship");
    expect(s.taskStep).toBeNull();
    expect(s.activeTask).toBeNull();
    expect(s.calibration).toEqual({ detectorTauUs: 200, audioLpfCutoffHz: 2000 });
    expect(s.calibrationValid).toBe(true);
    expect(s.tasks).toEqual({ B: true, C: true, D: true, E: true });
    expect(h.receiver.get().serviceMode).toBe(false);
    expect(engineeringCalls(h).slice(-1)).toEqual(["C"]);
    expect(goToCalls(h)).toEqual(["analyzer", "analyzer", "radio"]);
    await h.settle();
  });

  it("a Tau change during Task E returns the step to active and needs Task D to pass again", async () => {
    const h = createStoryHarness();
    await toWait(h);
    press(h, "wait", "Begin calibration");
    h.player({ detectorTauUs: 200 });
    pass(h, "D");
    press(h, "wait", "Continue");
    press(h, "wait", "Begin calibration");
    h.player({ audioLpfCutoffHz: 2000 });
    pass(h, "D", "E");
    expect(h.director.getSnapshot().taskStep).toBe("passed");

    h.player({ detectorTauUs: 300 });
    let s = h.director.getSnapshot();
    expect(s.waitPhase).toBe("E");
    expect(s.taskStep).toBe("active");
    expect(s.continueAvailable).toBe(false);
    expect(s.tasks.E).toBe(true); // the latched record is kept

    pass(h, "E"); // E alone is not enough: D no longer passes for the new Tau
    s = h.director.getSnapshot();
    expect(s.taskStep).toBe("active");
    expect(s.continueAvailable).toBe(false);
    press(h, "wait", "Continue"); // not offered: ignored
    expect(h.director.getSnapshot().waitPhase).toBe("E");

    pass(h, "D", "E");
    s = h.director.getSnapshot();
    expect(s.taskStep).toBe("passed");
    expect(s.continueAvailable).toBe(true);
  });

  it("control availability and reason keys follow the design table", async () => {
    const h = createStoryHarness();
    const on = { enabled: true, reasonKey: null };
    const off = (reasonKey: string) => ({ enabled: false, reasonKey });
    const controls = () => h.director.getSnapshot().controls;

    // Before `wait`: no calibration yet.
    const early = createStoryHarness();
    early.send({ type: "prologue.completed" });
    early.player({ power: true });
    expect(early.director.getSnapshot().beat).toBe("static");
    expect(early.director.getSnapshot().controls).toEqual({
      detectorTauUs: off("before-task-d"),
      audioLpfCutoffHz: off("before-task-e"),
    });

    await toWait(h);
    // Task D intro: press-begin.
    expect(controls()).toEqual({ detectorTauUs: off("press-begin"), audioLpfCutoffHz: off("press-begin") });
    // Task D active and passed: Tau on, cutoff waits for Task E.
    press(h, "wait", "Begin calibration");
    expect(controls()).toEqual({ detectorTauUs: on, audioLpfCutoffHz: off("before-task-e") });
    h.player({ detectorTauUs: 200 });
    pass(h, "D");
    expect(h.director.getSnapshot().taskStep).toBe("passed");
    expect(controls()).toEqual({ detectorTauUs: on, audioLpfCutoffHz: off("before-task-e") });
    // Task E intro: press-begin again.
    press(h, "wait", "Continue");
    expect(controls()).toEqual({ detectorTauUs: off("press-begin"), audioLpfCutoffHz: off("press-begin") });
    // Task E active and passed: both on.
    press(h, "wait", "Begin calibration");
    expect(controls()).toEqual({ detectorTauUs: on, audioLpfCutoffHz: on });
    h.player({ audioLpfCutoffHz: 2000 });
    pass(h, "D", "E");
    expect(h.director.getSnapshot().taskStep).toBe("passed");
    expect(controls()).toEqual({ detectorTauUs: on, audioLpfCutoffHz: on });
    // Calibration recorded, no recheck.
    press(h, "wait", "Continue");
    expect(controls()).toEqual({ detectorTauUs: off("calibration-complete"), audioLpfCutoffHz: off("calibration-complete") });

    // A changed Tau during the companionship wait: recheck needed (press-begin), then active and passed (both on).
    h.player({ detectorTauUs: 300 });
    expect(h.director.getSnapshot().recheck).toBe("needed");
    expect(controls()).toEqual({ detectorTauUs: off("press-begin"), audioLpfCutoffHz: off("press-begin") });
    press(h, "wait", "Begin calibration");
    expect(h.director.getSnapshot().recheck).toBe("active");
    expect(controls()).toEqual({ detectorTauUs: on, audioLpfCutoffHz: on });
    pass(h, "D", "E");
    expect(h.director.getSnapshot().recheck).toBe("passed");
    expect(controls()).toEqual({ detectorTauUs: on, audioLpfCutoffHz: on });
    await h.settle();
  });
});

// story-progression-p0 task 5.3: Continue availability and blocked reasons (Req 1.1, 1.7, 2.1, 2.6,
// 2.7, 2.10, 2.11, 2.12, 5.15).
describe("Continue and blocked reasons", () => {
  /** `static` with the radio on and tuned to 1080, before any Task B result. */
  function toStaticTuned(h: StoryHarness): void {
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.player({ tuningKhz: 1080 });
  }

  it("a valid PASS for the current settings shows Continue; the story moves only on the player's press", () => {
    const h = createStoryHarness();
    toStaticReady(h);
    const s = h.director.getSnapshot();
    expect(s.tasks.B).toBe(true);
    expect(s.taskStep).toBe("passed");
    expect(s.continueAvailable).toBe(true);
    expect(s.continueBlockedReason).toBeNull();
    expect(s.beat).toBe("static");
    press(h, "static", "Continue");
    expect(h.director.getSnapshot().beat).toBe("listener");
  });

  it("a PASS update without `state` never latches the task or enables Continue", () => {
    const h = createStoryHarness();
    toStaticTuned(h);
    h.tasks({ B: "confirming" }, { withState: false });
    h.tasks({ B: "PASS" }, { withState: false });
    h.tick(2000);
    const s = h.director.getSnapshot();
    expect(s.tasks.B).toBe(false);
    expect(s.taskStep).not.toBe("passed");
    expect(s.continueAvailable).toBe(false);
    expect(s.latestTaskResults?.matchesCurrentSettings).toBe(false);
    press(h, "static", "Continue"); // not offered: ignored
    expect(h.director.getSnapshot().beat).toBe("static");

    // The same PASS with a request snapshot latches.
    pass(h, "B");
    h.tick(2000);
    expect(h.director.getSnapshot().tasks.B).toBe(true);
    expect(h.director.getSnapshot().continueAvailable).toBe(true);
  });

  it("a PASS without `state` after the task is latched leaves Continue hidden as `confirming`", () => {
    const h = createStoryHarness();
    toStaticReady(h);
    h.tasks({ B: "PASS" }, { withState: false });
    const s = h.director.getSnapshot();
    expect(s.tasks.B).toBe(true);
    expect(s.continueAvailable).toBe(false);
    expect(s.continueBlockedReason).toBe("confirming");
  });

  it("settings-changed: a judgement-relevant setting change hides Continue until a new valid PASS", () => {
    const h = createStoryHarness();
    toStaticReady(h);
    expect(h.director.getSnapshot().continueAvailable).toBe(true);
    h.player({ rfBandwidthSetting: "medium" });
    let s = h.director.getSnapshot();
    expect(s.continueAvailable).toBe(false);
    expect(s.continueBlockedReason).toBe("settings-changed");
    expect(s.tasks.B).toBe(true);
    pass(h, "B"); // two renders for the new settings
    s = h.director.getSnapshot();
    expect(s.continueAvailable).toBe(true);
    expect(s.continueBlockedReason).toBeNull();
  });

  it("confirming and not-passed: a later failing result hides Continue but keeps the task record true", () => {
    const h = createStoryHarness();
    toStaticReady(h);
    h.tasks({ B: "confirming" });
    let s = h.director.getSnapshot();
    expect(s.continueAvailable).toBe(false);
    expect(s.continueBlockedReason).toBe("confirming");
    expect(s.tasks.B).toBe(true);

    h.tasks({ B: "NOT_YET" });
    s = h.director.getSnapshot();
    expect(s.continueAvailable).toBe(false);
    expect(s.continueBlockedReason).toBe("not-passed");
    expect(s.tasks.B).toBe(true);
    press(h, "static", "Continue"); // not offered: ignored
    expect(h.director.getSnapshot().beat).toBe("static");

    pass(h, "B");
    expect(h.director.getSnapshot().continueAvailable).toBe(true);
    expect(h.director.getSnapshot().tasks.B).toBe(true);
  });

  it("reading: an open tracked reader hides Continue and closing it restores it", () => {
    const h = createStoryHarness({ director: { trackReaders: true } });
    toStaticReady(h);
    expect(h.director.getSnapshot().continueAvailable).toBe(true);
    h.openObject("notebook");
    let s = h.director.getSnapshot();
    expect(s.reading).toBe(true);
    expect(s.continueAvailable).toBe(false);
    expect(s.continueBlockedReason).toBe("reading");
    h.closeObject("notebook");
    s = h.director.getSnapshot();
    expect(s.reading).toBe(false);
    expect(s.continueAvailable).toBe(true);
  });

  it("story: a valid PASS is not enough before the station has been held for 2 s", () => {
    const h = createStoryHarness();
    toStaticTuned(h);
    pass(h, "B");
    h.tick(1000);
    let s = h.director.getSnapshot();
    expect(s.tasks.B).toBe(true);
    expect(s.continueAvailable).toBe(false);
    expect(s.continueBlockedReason).toBe("story");
    press(h, "static", "Continue"); // not offered: ignored
    expect(h.director.getSnapshot().beat).toBe("static");
    h.tick(1000);
    s = h.director.getSnapshot();
    expect(s.continueAvailable).toBe(true);
    expect(s.continueBlockedReason).toBeNull();
  });

  it("a volume or antenna angle change leaves Continue, the blocked reason and recheck unchanged", async () => {
    const h = createStoryHarness();
    toStaticReady(h);
    const before = h.director.getSnapshot();
    h.player({ volume: 0.2 });
    h.receiver.set({ antennaAngleDeg: 90 });
    let after = h.director.getSnapshot();
    expect(after.continueAvailable).toBe(before.continueAvailable);
    expect(after.continueAvailable).toBe(true);
    expect(after.continueBlockedReason).toBe(before.continueBlockedReason);
    expect(after.recheck).toBe(before.recheck);
    expect(after.latestTaskResults?.matchesCurrentSettings).toBe(true);

    // A blocked reason is not changed by them either.
    h.tasks({ B: "NOT_YET" });
    expect(h.director.getSnapshot().continueBlockedReason).toBe("not-passed");
    h.player({ volume: 0.8 });
    h.receiver.set({ antennaAngleDeg: 45 });
    after = h.director.getSnapshot();
    expect(after.continueBlockedReason).toBe("not-passed");
    expect(after.continueAvailable).toBe(false);
    expect(after.recheck).toBe("none");

    // After the calibration is recorded, they do not ask for a recheck either.
    const g = createStoryHarness();
    await toWait(g);
    calibrate(g);
    expect(g.director.getSnapshot().calibrationValid).toBe(true);
    g.player({ volume: 0.9 });
    g.receiver.set({ antennaAngleDeg: 120 });
    const s = g.director.getSnapshot();
    expect(s.recheck).toBe("none");
    expect(s.calibrationValid).toBe(true);
    expect(s.continueAvailable).toBe(false);
    await g.settle();
  });
});

// story-progression-p0 task 5.4: narrative pacing (Req 7.1-7.10, 11.8).
describe("narrative pacing", () => {
  const nov3Cues = (h: StoryHarness) => h.cues.filter((c) => c.cueId === "vo.nov3.signoff");

  function toStaticTuned(h: StoryHarness): void {
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.player({ tuningKhz: 1080 });
  }

  it("static: Bobo stays hidden until Task B is latched and the station is tuned", () => {
    const h = createStoryHarness();
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    expect(h.lastPresentation()!.bobo!.presence).toBe("hidden"); // on, not tuned
    h.player({ tuningKhz: 1080 });
    expect(h.lastPresentation()!.bobo!.presence).toBe("hidden"); // tuned, B not latched
    h.tick(5000);
    expect(h.lastPresentation()!.bobo!.presence).toBe("hidden");
    pass(h, "B");
    expect(h.director.getSnapshot().tasks.B).toBe(true);
    expect(h.lastPresentation()!.bobo!.presence).toBe("visible"); // latched and tuned
    h.player({ tuningKhz: 1090 });
    expect(h.lastPresentation()!.bobo!.presence).toBe("hidden"); // tuned away
    h.player({ tuningKhz: 1080 });
    expect(h.lastPresentation()!.bobo!.presence).toBe("visible");
  });

  it("static: the 2 s hold does not count tuned time before Bobo is visible", () => {
    const h = createStoryHarness();
    toStaticTuned(h);
    h.tick(5000); // tuned, but B not latched: Bobo hidden, no hold time
    pass(h, "B");
    h.tick(1000);
    let s = h.director.getSnapshot();
    expect(s.continueAvailable).toBe(false);
    expect(s.continueBlockedReason).toBe("story");
    h.tick(1000);
    s = h.director.getSnapshot();
    expect(s.continueAvailable).toBe(true);
  });

  it("static: the 2 s hold does not count while a reader is open", () => {
    const h = createStoryHarness({ director: { trackReaders: true } });
    toStaticTuned(h);
    pass(h, "B");
    h.openObject("notebook");
    h.tick(5000);
    expect(h.director.getSnapshot().continueBlockedReason).toBe("reading");
    h.closeObject("notebook");
    h.tick(1000);
    let s = h.director.getSnapshot();
    expect(s.continueAvailable).toBe(false);
    expect(s.continueBlockedReason).toBe("story");
    h.tick(1000);
    s = h.director.getSnapshot();
    expect(s.continueAvailable).toBe(true);
  });

  it("basic notes are available from intro; private photo events are ignored until listener", async () => {
    const h = createStoryHarness({ director: { trackReaders: true } });
    toStaticReady(h);
    expect(h.director.getSnapshot().deskNoteAvailable).toBe(true);
    expect(h.director.getSnapshot().deskPhotoAvailable).toBe(false);
    expect(h.lastPresentation()!.deskPhotoAvailable).toBe(false);
    h.openObject("desk-note", "back");
    await h.settle();
    expect(h.cutscenes.some((c) => c.request.id === "ill1")).toBe(false);
    expect(h.director.getSnapshot().reading).toBe(false); // a stray open event never pauses the story
    expect(h.director.getSnapshot().continueAvailable).toBe(true);

    press(h, "static", "Continue");
    expect(h.director.getSnapshot().beat).toBe("listener");
    expect(h.director.getSnapshot().deskNoteAvailable).toBe(true);
    expect(h.lastPresentation()!.deskNoteAvailable).toBe(true);
    // The early event left no trace: the naming still waits for a greeting and a new photo view.
    h.send({ type: "bobo.clicked", presence: "visible" });
    await h.settle();
    expect(h.cutscenes.some((c) => c.request.id === "ill1" || c.request.id === "ill2")).toBe(false);
    h.openObject("desk-note", "back");
    h.closeObject("desk-note");
    await h.settle();
    expect(h.cutscenes.map((c) => c.request.id)).toEqual(["ill1", "ill2"]);
  });

  it("the cassette case is unavailable until the historical cut is heard, and the cut line introduces it", async () => {
    const h = createStoryHarness();
    await toStorm(h);
    expect(h.director.getSnapshot().cassetteAvailable).toBe(false);
    expect(h.lastPresentation()!.cassetteAvailable).toBe(false);

    // Out-of-context C results cannot latch before the memory.
    pass(h, "C");
    expect(h.director.getSnapshot().tasks.C).toBe(false);
    expect(h.director.getSnapshot().cassetteAvailable).toBe(false);
    h.openObject("cassette-case", "back"); // early: ignored
    await h.settle();
    expect(h.cutscenes.some((c) => c.request.id === "ill4")).toBe(false);

    press(h, "storm", "Play the tape");
    await h.settle();
    expect(h.director.getSnapshot().cassetteAvailable).toBe(false); // the tape is playing, no cut yet
    h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: nov3Cues(h)[0].runId, marker: "cut" });
    expect(h.director.getSnapshot().cassetteAvailable).toBe(true);
    const p = h.lastPresentation()!;
    expect(p.cassetteAvailable).toBe(true);
    expect(p.line).toBe(STORY_LINES.stormCut.text);
    expect(p.speaker).toBe(STORY_LINES.stormCut.speaker);
    await h.settle();
  });

  it("storm entry does not start the tape; Play the tape does", async () => {
    const h = createStoryHarness();
    await toStorm(h);
    h.tick(30000); // time alone never starts it
    expect(h.director.getSnapshot().beat).toBe("storm");
    expect(nov3Cues(h)).toEqual([]);
    expect(h.cutscenes.some((c) => c.request.id === "ill3")).toBe(false);
    expect(h.lastPresentation()!.action).toBe("Play the tape");

    press(h, "storm", "Play the tape");
    await h.settle();
    expect(nov3Cues(h).map((c) => c.runId)).toEqual(["nov3-1"]);
    expect(h.cutscenes.filter((c) => c.request.id === "ill3").map((c) => c.stormRunId)).toEqual(["nov3-1"]);
  });

  it("listener: naming offers Continue to storm", async () => {
    const h = createStoryHarness();
    toListener(h);
    expect(h.lastPresentation()!.action).toBeUndefined();
    h.send({ type: "bobo.clicked", presence: "visible" });
    h.openObject("desk-note", "back");
    h.closeObject("desk-note");
    await h.settle();
    expect(h.lastPresentation()!.line).toBe(STORY_LINES.listenerNaming.text);
    expect(h.lastPresentation()!.action).toBe("Continue");
    expect(h.director.getSnapshot().continueAvailable).toBe(true);
    expect(h.director.getSnapshot().beat).toBe("listener"); // naming alone does not advance
    press(h, "listener", "Continue");
    expect(h.director.getSnapshot().beat).toBe("storm");
  });
});

// story-progression-p0 task 5.5: reading, illustrations and lines (Req 8.1-8.8, 9.1-9.20, 11.7).
describe("reading, illustrations and lines", () => {
  type HarnessInit = Parameters<typeof createStoryHarness>[0];
  const OUTCOMES = ["finished", "skipped", "interrupted"] as const;

  /** Manual illustrations, in `listener` with Bobo greeted. */
  function listenerManual(init: HarnessInit = {}): StoryHarness {
    const h = createStoryHarness({ cutscenes: "manual", ...init });
    toListener(h);
    h.send({ type: "bobo.clicked", presence: "visible" });
    return h;
  }

  /** Manual illustrations, `storm`: the tape ran to the cut with Task C latched. ill4 is not yet opened. */
  async function stormManual(h: StoryHarness): Promise<void> {
    toListener(h);
    h.send({ type: "bobo.clicked", presence: "visible" });
    h.openObject("desk-note", "back");
    h.closeObject("desk-note");
    await h.settleCutscene("ill1");
    await h.settleCutscene("ill2");
    press(h, "listener", "Continue");
    press(h, "storm", "Play the tape");
    pass(h, "C");
    await h.settle();
    const tape = h.lastCue("vo.nov3.signoff")!;
    h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: tape.runId, marker: "cut" });
  }

  describe("illustrations", () => {
    it.each(OUTCOMES)("ill1 and ill2 pause the story until they settle with %s", async (outcome) => {
      const h = listenerManual();
      h.openObject("desk-note", "back");
      h.closeObject("desk-note");
      expect(h.pendingCutscenes()).toEqual(["ill1"]);
      expect(h.director.getSnapshot().reading).toBe(true);
      await h.settleCutscene("ill1", outcome);
      // The naming follows the first illustration and opens ill2.
      expect(h.pendingCutscenes()).toEqual(["ill2"]);
      expect(h.director.getSnapshot().reading).toBe(true);
      expect(h.director.getSnapshot().continueBlockedReason).toBe("reading");
      await h.settleCutscene("ill2", outcome);
      expect(h.pendingCutscenes()).toEqual([]);
      expect(h.director.getSnapshot().reading).toBe(false);
      expect(h.director.getSnapshot().continueAvailable).toBe(true);
    });

    it("a rejected illustration promise releases the story like a finished one", async () => {
      const h = listenerManual();
      h.openObject("desk-note", "back");
      await h.rejectCutscene("ill1");
      expect(h.pendingCutscenes()).toEqual(["ill2"]);
      await h.rejectCutscene("ill2");
      const s = h.director.getSnapshot();
      expect(s.reading).toBe(false);
      expect(s.continueAvailable).toBe(true);
      press(h, "listener", "Continue");
      expect(h.director.getSnapshot().beat).toBe("storm");
    });

    it("ill1 gates the naming: no naming line, ill2 or Continue before ill1 has settled", async () => {
      const h = listenerManual();
      h.openObject("desk-note", "back");
      h.closeObject("desk-note");
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.listenerPhoto.text);
      expect(h.cutscenes.map((c) => c.request.id)).toEqual(["ill1"]);
      expect(h.director.getSnapshot().continueAvailable).toBe(false);
      press(h, "listener", "Continue"); // ignored while nothing is offered
      expect(h.director.getSnapshot().beat).toBe("listener");
      await h.settleCutscene("ill1", "finished");
      expect(h.cutscenes.map((c) => c.request.id)).toEqual(["ill1", "ill2"]);
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.listenerNaming.text);
    });

    it("ill3 (the storm tape dock, also the storm-cut) does not pause the story", async () => {
      const h = createStoryHarness({ cutscenes: "manual" });
      await stormManual(h);
      const ill3 = h.cutscenes.filter((c) => c.request.id === "ill3");
      expect(ill3.map((c) => c.request.mode)).toEqual([undefined, "storm-cut"]);
      expect(h.pendingCutscenes().filter((id) => id === "ill3")).toHaveLength(2); // both still open
      expect(h.director.getSnapshot().reading).toBe(false);
      expect(h.director.getSnapshot().cassetteAvailable).toBe(true);
    });

    it("ill4 gates Continue: held while the illustration is open, offered after it settles", async () => {
      const h = createStoryHarness({ cutscenes: "manual" });
      await stormManual(h);
      expect(h.director.getSnapshot().continueAvailable).toBe(false); // the case back is not read yet
      h.openObject("cassette-case", "back");
      h.closeObject("cassette-case");
      expect(h.pendingCutscenes()).toContain("ill4");
      let s = h.director.getSnapshot();
      expect(s.reading).toBe(true);
      expect(s.continueAvailable).toBe(false);
      expect(s.continueBlockedReason).toBe("reading");
      press(h, "storm", "Continue");
      expect(h.director.getSnapshot().beat).toBe("storm");
      await h.settleCutscene("ill4", "skipped");
      s = h.director.getSnapshot();
      expect(s.reading).toBe(false);
      expect(s.continueAvailable).toBe(true);
      press(h, "storm", "Continue");
      expect(h.director.getSnapshot()).toMatchObject({ beat: "storm", activeTask: "C", taskStep: "active" });
      pass(h, "C");
      press(h, "storm", "Continue");
      expect(h.director.getSnapshot().beat).toBe("wait");
    });

    it("ill5 gates the farewell: the hidden wait stops while it is open and the farewell waits for it", async () => {
      const h = createStoryHarness({ cutscenes: "manual" });
      await stormManual(h);
      h.openObject("cassette-case", "back");
      await h.settleCutscene("ill4");
      press(h, "storm", "Continue");
      calibrate(h);
      expect(h.director.getSnapshot().waitPhase).toBe("companionship");
      for (let i = 0; i < 9; i++) h.tick(1000);
      expect(h.pendingCutscenes()).toContain("ill5");
      expect(h.director.getSnapshot().reading).toBe(true);
      // Far more than the remaining 3 s pass while the illustration is open: nothing advances.
      for (let i = 0; i < 20; i++) h.tick(1000);
      let s = h.director.getSnapshot();
      expect(s.beat).toBe("wait");
      expect(s.companionshipComplete).toBe(false);
      expect(s.farewellPhase).toBe("idle");
      await h.settleCutscene("ill5", "finished");
      h.tick(1000);
      expect(h.director.getSnapshot().beat).toBe("wait"); // only 10 s of tuned time so far
      h.tick(1000);
      h.tick(1000);
      s = h.director.getSnapshot();
      expect(s.companionshipComplete).toBe(true);
      expect(s.beat).toBe("farewell");
    });

    it("an ill5 promise that never settles keeps the story in the wait (the host must settle it)", async () => {
      const h = createStoryHarness({ cutscenes: "manual" });
      await stormManual(h);
      h.openObject("cassette-case", "back");
      await h.settleCutscene("ill4");
      press(h, "storm", "Continue");
      calibrate(h);
      for (let i = 0; i < 60; i++) h.tick(1000);
      expect(h.director.getSnapshot().beat).toBe("wait");
      expect(h.pendingCutscenes()).toContain("ill5");
    });
  });

  describe("readers", () => {
    it("without trackReaders an open reader never pauses the story", () => {
      const h = createStoryHarness();
      toStaticReady(h);
      h.openObject("notebook");
      expect(h.director.getSnapshot().reading).toBe(false);
      expect(h.events.some((e) => e.type === "reading.changed")).toBe(false);
      expect(h.director.getSnapshot().continueAvailable).toBe(true);
    });

    it("with trackReaders an open reader pauses until object.closed, and reading.changed reports both edges", () => {
      const h = createStoryHarness({ director: { trackReaders: true } });
      toStaticReady(h);
      h.openObject("notebook");
      expect(h.director.getSnapshot().reading).toBe(true);
      expect(h.director.getSnapshot().continueBlockedReason).toBe("reading");
      h.closeObject("notebook");
      expect(h.director.getSnapshot().reading).toBe(false);
      expect(h.director.getSnapshot().continueAvailable).toBe(true);
      const edges = h.events.filter((e) => e.type === "reading.changed").map((e) => (e as { reading: boolean }).reading);
      expect(edges).toEqual([true, false]);
    });

    it("view.changed clears every tracked reader", () => {
      const h = createStoryHarness({ director: { trackReaders: true } });
      toStaticReady(h);
      h.openObject("notebook");
      expect(h.director.getSnapshot().reading).toBe(true);
      h.send({ type: "view.changed", view: "analyzer" });
      expect(h.director.getSnapshot().reading).toBe(false);
    });

    it("a host that never sends object.closed cannot soft-lock the default director", async () => {
      const h = createStoryHarness();
      toStaticReady(h);
      h.openObject("notebook");
      press(h, "static", "Continue");
      expect(h.director.getSnapshot().beat).toBe("listener");
      h.send({ type: "bobo.clicked", presence: "visible" });
      h.openObject("desk-note", "back"); // never closed
      await h.settle();
      expect(h.director.getSnapshot().reading).toBe(false);
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.listenerNaming.text);
      press(h, "listener", "Continue");
      expect(h.director.getSnapshot().beat).toBe("storm");
    });
  });

  describe("story lines", () => {
    it("a player line replaces a young story line at once", () => {
      const h = createStoryHarness();
      toListener(h); // the listener entry line was just shown
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.listenerEntry.text);
      h.send({ type: "bobo.clicked", presence: "visible" });
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.listenerGreet1.text);
    });

    it("a player line caused during a reading is shown when the reader closes", () => {
      const h = createStoryHarness({ director: { trackReaders: true } });
      toListener(h);
      h.tick(STORY_LINE_HOLD_MS);
      h.openObject("notebook");
      h.send({ type: "bobo.clicked", presence: "visible" });
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.listenerEntry.text); // deferred
      h.closeObject("notebook");
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.listenerGreet1.text);
    });

    it("a measurement line waits for STORY_LINE_HOLD_MS and flushes on the next event", () => {
      const h = createStoryHarness();
      h.send({ type: "prologue.completed" });
      h.player({ power: true });
      h.player({ tuningKhz: 1080 });
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.staticEntry.text);
      pass(h, "B"); // Task B latches: the Bobo line is caused by a measurement
      expect(h.director.getSnapshot().tasks.B).toBe(true);
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.staticEntry.text); // held
      h.tick(STORY_LINE_HOLD_MS - 1);
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.staticEntry.text);
      h.tick(1);
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.staticBobo.text);
    });

    it("a deferred line also flushes on the next task update", () => {
      let t = 0;
      const h = createStoryHarness({ director: { now: () => t } });
      h.send({ type: "prologue.completed" });
      h.player({ power: true });
      h.player({ tuningKhz: 1080 });
      pass(h, "B");
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.staticEntry.text);
      t = STORY_LINE_HOLD_MS;
      h.tasks({ B: "PASS" }); // a task update, not a game event
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.staticBobo.text);
    });

    it("a reactive hint is dropped while a young story line is shown, and not replayed later", () => {
      const h = createStoryHarness();
      h.send({ type: "prologue.completed" });
      h.player({ power: true });
      h.player({ tuningKhz: 1080 }); // tuned, would hint staticTuned
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.staticEntry.text);
      h.tick(STORY_LINE_HOLD_MS + 1000);
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.staticEntry.text); // never queued
      // Once the story line is old, a hint shows.
      h.player({ tuningKhz: 1090 });
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.staticWhistle.text);
    });

    it("a reactive hint is dropped while something is read", () => {
      const h = createStoryHarness({ director: { trackReaders: true } });
      h.send({ type: "prologue.completed" });
      h.player({ power: true });
      h.player({ tuningKhz: 1080 });
      h.tick(STORY_LINE_HOLD_MS + 1000);
      h.openObject("notebook");
      h.player({ tuningKhz: 1090 });
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.staticEntry.text);
      h.closeObject("notebook");
      h.tick(STORY_LINE_HOLD_MS);
      expect(h.lastPresentation()!.line).toBe(STORY_LINES.staticEntry.text); // dropped, not deferred
    });
  });
});

// story-progression-p0 task 5.6: calibration validity and recheck (Req 6.1-6.14).
describe("calibration validity and recheck", () => {
  const nov4Cues = (h: StoryHarness) => h.cues.filter((c) => c.cueId === "vo.nov4.signoff");
  const nov4Stops = (h: StoryHarness) => h.calls.filter((c) => c.method === "stopCue" && c.arg === "vo.nov4.signoff");

  /** In the companionship wait with the calibration (Tau 200, cutoff 2000) recorded. */
  async function toCompanionship(h: StoryHarness): Promise<void> {
    await toWait(h);
    calibrate(h);
    expect(h.director.getSnapshot().calibration).toEqual({ detectorTauUs: 200, audioLpfCutoffHz: 2000 });
  }

  /** The farewell is entered and the broadcast is being prepared (not playing yet). */
  async function toFarewellPreparing(h: StoryHarness): Promise<void> {
    await toCompanionship(h);
    for (let i = 0; i < 9; i++) h.tick(1000);
    await h.settle(); // the record-click illustration pauses the hidden time until it closes
    for (let i = 0; i < 3; i++) h.tick(1000);
    const s = h.director.getSnapshot();
    expect(s.beat).toBe("farewell");
    expect(s.farewellPhase).toBe("preparing");
  }

  it("a Tau change during the companionship wait sets recheck needed, pauses time and holds the farewell (6.1, 6.3-6.5)", async () => {
    const h = createStoryHarness();
    await toCompanionship(h);
    h.tick(5000);
    h.player({ detectorTauUs: 300 });
    let s = h.director.getSnapshot();
    expect(s.recheck).toBe("needed");
    expect(s.calibrationValid).toBe(false);
    expect(s.farewellUnlocked).toBe(false);
    expect(h.lastPresentation()!.action).toBe("Begin calibration");
    for (let i = 0; i < 30; i++) h.tick(1000);
    s = h.director.getSnapshot();
    expect(s.beat).toBe("wait");
    expect(s.companionshipComplete).toBe(false);
    expect(nov4Cues(h)).toHaveLength(0);
  });

  it("a cutoff change during the companionship wait also sets recheck needed (6.1)", async () => {
    const h = createStoryHarness();
    await toCompanionship(h);
    h.player({ audioLpfCutoffHz: 3000 });
    expect(h.director.getSnapshot().recheck).toBe("needed");
  });

  it("returning to the recorded settings clears the hold and the paused time resumes (6.7)", async () => {
    const h = createStoryHarness();
    await toCompanionship(h);
    h.tick(5000);
    h.player({ detectorTauUs: 300 });
    expect(h.director.getSnapshot().recheck).toBe("needed");
    h.tick(20000); // paused
    h.player({ detectorTauUs: 200 });
    const s = h.director.getSnapshot();
    expect(s.recheck).toBe("none");
    expect(s.calibrationValid).toBe(true);
    expect(h.lastPresentation()!.action).toBeUndefined();
    // 5 s were counted before the hold: 4 s more reach the 9 s record click, 3 s more finish the 12 s wait.
    h.tick(4000);
    await h.settle();
    expect(h.director.getSnapshot().beat).toBe("wait");
    h.tick(3000);
    expect(h.director.getSnapshot().beat).toBe("farewell");
  });

  it("a cutoff change while the farewell is preparing sets recheck needed and cancels the preparing broadcast (6.2, 6.4, 6.6)", async () => {
    const h = createStoryHarness();
    await toFarewellPreparing(h);
    expect(nov4Cues(h)).toHaveLength(1);
    h.player({ audioLpfCutoffHz: 3000 });
    let s = h.director.getSnapshot();
    expect(s.recheck).toBe("needed");
    expect(s.farewellPhase).toBe("idle");
    expect(nov4Stops(h)).toHaveLength(1);
    expect(h.lastPresentation()!.action).toBe("Begin calibration");
    await h.settle();
    h.tick(20000);
    s = h.director.getSnapshot();
    expect(s.farewellPhase).toBe("idle");
    expect(nov4Cues(h)).toHaveLength(1); // held: no second start
    expect(h.calls.some((c) => c.method === "setGain")).toBe(false);
  });

  it("a Tau change while the farewell is idle (cancelled start) sets recheck needed (6.2)", async () => {
    const h = createStoryHarness({ cueOutcome: (r) => (r.cueId === "vo.nov4.signoff" ? "interrupted" : "playing") });
    await toFarewellPreparing(h);
    await h.settle(); // interrupted: back to idle, replayed on the next power on
    expect(h.director.getSnapshot().farewellPhase).toBe("idle");
    h.player({ detectorTauUs: 300 });
    expect(h.director.getSnapshot().recheck).toBe("needed");
  });

  it("Begin calibration for the recheck selects Task E in Service Mode with the RC detector (6.8)", async () => {
    const h = createStoryHarness();
    await toCompanionship(h);
    h.player({ detectorTauUs: 300 });
    const analyzerViews = () => h.calls.filter((c) => c.method === "goTo" && c.arg === "analyzer").length;
    const before = analyzerViews();
    press(h, "wait", "Begin calibration");
    const s = h.director.getSnapshot();
    expect(s.recheck).toBe("active");
    expect(s.activeTask).toBe("E");
    const engineering = h.calls.filter((c) => c.method === "setEngineeringTask").map((c) => c.arg);
    expect(engineering[engineering.length - 1]).toBe("E");
    expect(h.receiver.get()).toMatchObject({ serviceMode: true, detectorMode: "rc" });
    expect(analyzerViews()).toBe(before + 1);
  });

  it("Continue after the recheck needs a valid PASS for D and E, then records the new calibration (6.9, 6.10)", async () => {
    const h = createStoryHarness();
    await toCompanionship(h);
    h.player({ detectorTauUs: 300 });
    press(h, "wait", "Begin calibration");
    h.player({ audioLpfCutoffHz: 2500 });

    // Only E passes: not enough.
    pass(h, "E");
    let s = h.director.getSnapshot();
    expect(s.recheck).toBe("active");
    expect(s.continueAvailable).toBe(false);
    press(h, "wait", "Continue");
    expect(h.director.getSnapshot().recheck).toBe("active");
    expect(h.director.getSnapshot().calibration).toEqual({ detectorTauUs: 200, audioLpfCutoffHz: 2000 });

    // D and E both pass on the current settings.
    pass(h, "D", "E");
    s = h.director.getSnapshot();
    expect(s.recheck).toBe("passed");
    expect(s.continueAvailable).toBe(true);
    press(h, "wait", "Continue");
    s = h.director.getSnapshot();
    expect(s.recheck).toBe("none");
    expect(s.calibration).toEqual({ detectorTauUs: 300, audioLpfCutoffHz: 2500 });
    expect(s.calibrationValid).toBe(true);
    const engineering = h.calls.filter((c) => c.method === "setEngineeringTask").map((c) => c.arg);
    expect(engineering[engineering.length - 1]).toBe("C"); // back to station reception
  });

  it("a recheck from the farewell restarts the broadcast with the new calibration only after Continue (6.11, 6.13)", async () => {
    const h = createStoryHarness();
    await toFarewellPreparing(h);
    h.player({ audioLpfCutoffHz: 3000 });
    expect(h.director.getSnapshot().recheck).toBe("needed");
    press(h, "farewell", "Begin calibration");
    h.player({ detectorTauUs: 300 });
    pass(h, "D", "E");
    expect(h.director.getSnapshot().recheck).toBe("passed");
    expect(nov4Cues(h)).toHaveLength(1); // still held until Continue
    press(h, "farewell", "Continue");
    await h.settle();
    const s = h.director.getSnapshot();
    expect(s.recheck).toBe("none");
    expect(s.calibration).toEqual({ detectorTauUs: 300, audioLpfCutoffHz: 3000 });
    expect(s.farewellPhase).toBe("playing");
    expect(nov4Cues(h).map((c) => c.runId)).toEqual(["nov4-1", "nov4-2"]);
  });

  it("a calibration change while the broadcast is playing asks for no recheck and re-renders nothing; only detuning ducks (6.12)", async () => {
    const h = createStoryHarness();
    await playThrough(h, "farewell");
    expect(h.director.getSnapshot().farewellPhase).toBe("playing");
    const renders = h.prepared.length;
    const cues = nov4Cues(h).length;
    h.player({ detectorTauUs: 300 });
    h.player({ audioLpfCutoffHz: 3000 });
    let s = h.director.getSnapshot();
    expect(s.recheck).toBe("none");
    expect(s.farewellPhase).toBe("playing");
    expect(nov4Stops(h)).toHaveLength(0);
    h.player({ tuningKhz: 1090 });
    expect(h.calls).toContainEqual({ method: "setGain", arg: ["vo.nov4.signoff", -18] });
    await h.settle();
    s = h.director.getSnapshot();
    expect(s.farewellPhase).toBe("playing");
    expect(h.prepared.length).toBe(renders);
    expect(nov4Cues(h)).toHaveLength(cues);
  });

  it("a calibration change after the broadcast completed asks for no recheck and plays nothing again (6.12)", async () => {
    const h = createStoryHarness();
    await playThrough(h, "farewell");
    const nov4 = h.lastCue("vo.nov4.signoff")!;
    h.send({ type: "cue.ended", cueId: "vo.nov4.signoff", runId: nov4.runId });
    expect(h.director.getSnapshot().farewellPhase).toBe("complete");
    const renders = h.prepared.length;
    h.player({ detectorTauUs: 300 });
    await h.settle();
    const s = h.director.getSnapshot();
    expect(s.recheck).toBe("none");
    expect(s.farewellPhase).toBe("complete");
    expect(h.prepared.length).toBe(renders);
    expect(nov4Cues(h)).toHaveLength(1);
  });

  it("the Nov. 4 cue keeps its id and is always a prepared render; the clean file is never a cue (6.13, 6.14)", async () => {
    const h = createStoryHarness();
    await toFarewellPreparing(h);
    h.player({ audioLpfCutoffHz: 3000 });
    press(h, "farewell", "Begin calibration");
    pass(h, "D", "E");
    press(h, "farewell", "Continue");
    await h.settle();
    const allowed = ["vo.nov3.signoff", "sfx.tape.click", "vo.nov4.signoff"];
    expect(h.cues.every((c) => allowed.includes(c.cueId))).toBe(true);
    const nov4 = nov4Cues(h);
    expect(nov4.length).toBeGreaterThan(1);
    expect(nov4.every((c) => "prepare" in c && typeof c.prepare === "function")).toBe(true);
  });
});

// story-progression-p0 task 5.7: snapshot and event surface (Req 10.1-10.13).
describe("snapshot and event surface", () => {
  const types = (h: StoryHarness, type: string) => h.events.filter((e) => e.type === type);

  it("exposes every new snapshot field with documented types before any task", () => {
    const h = createStoryHarness();
    const s = h.director.getSnapshot();
    expect(s.activeTask).toBeNull();
    expect(s.taskStep).toBeNull();
    expect(s.continueAvailable).toBe(false);
    expect(s.continueBlockedReason).toBeNull();
    expect(s.recheck).toBe("none");
    expect(s.calibration).toBeNull();
    expect(s.calibrationValid).toBe(false);
    expect(s.reading).toBe(false);
    expect(s.deskPhotoAvailable).toBe(false);
    expect(s.cassetteAvailable).toBe(false);
    expect(s.latestTaskResults).toBeNull();
    expect(s.controls.detectorTauUs).toEqual({ enabled: false, reasonKey: "before-task-d" });
    expect(s.controls.audioLpfCutoffHz).toEqual({ enabled: false, reasonKey: "before-task-e" });
  });

  it("static after a valid Task B PASS: task step, Continue, latest results and event order", () => {
    const h = createStoryHarness();
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.player({ tuningKhz: 1080 });
    pass(h, "B");
    let s = h.director.getSnapshot();
    expect(s.activeTask).toBe("B");
    expect(s.taskStep).toBe("passed");
    expect(s.continueAvailable).toBe(false);
    expect(s.continueBlockedReason).toBe("story");
    expect(s.latestTaskResults).not.toBeNull();
    expect(typeof s.latestTaskResults!.generation).toBe("number");
    expect(s.latestTaskResults!.matchesCurrentSettings).toBe(true);
    expect(s.latestTaskResults!.confirmed.B.status).toBe("PASS");
    expect(s.latestTaskResults!.confirmed.C.status).toBe("NOT_YET");
    expect(types(h, "task.step")).toContainEqual({ type: "task.step", task: "B", step: "passed" });

    h.tick(2000);
    s = h.director.getSnapshot();
    expect(s.continueAvailable).toBe(true);
    expect(s.continueBlockedReason).toBeNull();
    expect(types(h, "continue.changed").at(-1)).toEqual({ type: "continue.changed", available: true });

    h.player({ tuningKhz: 1081 });
    expect(h.director.getSnapshot().continueAvailable).toBe(false);
    expect(h.director.getSnapshot().latestTaskResults!.matchesCurrentSettings).toBe(false);
    expect(types(h, "continue.changed").at(-1)).toEqual({ type: "continue.changed", available: false });
  });

  it("Continue is accepted; the desk note becomes available in listener, the cassette only after the cut", async () => {
    const h = createStoryHarness();
    toListener(h);
    const s = h.director.getSnapshot();
    expect(s.beat).toBe("listener");
    expect(s.activeTask).toBeNull();
    expect(s.deskNoteAvailable).toBe(true);
    expect(s.cassetteAvailable).toBe(false);
    expect(h.lastPresentation()?.deskNoteAvailable).toBe(true);
  });

  it("object.opened / object.closed with trackReaders toggle reading and emit reading.changed", () => {
    const h = createStoryHarness({ director: { trackReaders: true } });
    toListener(h);
    h.openObject("desk-note", "front");
    expect(h.director.getSnapshot().reading).toBe(true);
    h.closeObject("desk-note");
    expect(h.director.getSnapshot().reading).toBe(false);
    const changes = types(h, "reading.changed");
    expect(changes).toContainEqual({ type: "reading.changed", reading: true });
    expect(changes.at(-1)).toEqual({ type: "reading.changed", reading: false });
  });

  it("wait: Begin calibration / Continue steps, calibration record and control reason keys", async () => {
    const h = createStoryHarness({ director: { trackReaders: true } });
    await toWait(h);
    let s = h.director.getSnapshot();
    expect(s.activeTask).toBe("D");
    expect(s.taskStep).toBe("intro");
    expect(s.controls.detectorTauUs).toEqual({ enabled: false, reasonKey: "press-begin" });
    expect(s.controls.audioLpfCutoffHz).toEqual({ enabled: false, reasonKey: "press-begin" });

    press(h, "wait", "Begin calibration");
    s = h.director.getSnapshot();
    expect(s.taskStep).toBe("active");
    expect(s.controls.detectorTauUs).toEqual({ enabled: true, reasonKey: null });
    expect(s.controls.audioLpfCutoffHz).toEqual({ enabled: false, reasonKey: "before-task-e" });
    expect(types(h, "task.step")).toContainEqual({ type: "task.step", task: "D", step: "active" });

    h.player({ detectorTauUs: 200 });
    pass(h, "D");
    expect(h.director.getSnapshot().taskStep).toBe("passed");
    expect(h.director.getSnapshot().continueAvailable).toBe(true);
    press(h, "wait", "Continue");
    s = h.director.getSnapshot();
    expect(s.activeTask).toBe("E");
    expect(s.taskStep).toBe("intro");

    press(h, "wait", "Begin calibration");
    h.player({ audioLpfCutoffHz: 2000 });
    pass(h, "D", "E");
    press(h, "wait", "Continue");
    s = h.director.getSnapshot();
    expect(s.calibration).toEqual({ detectorTauUs: 200, audioLpfCutoffHz: 2000 });
    expect(s.calibrationValid).toBe(true);
    expect(s.recheck).toBe("none");
    expect(s.controls.detectorTauUs).toEqual({ enabled: false, reasonKey: "calibration-complete" });
    expect(s.controls.audioLpfCutoffHz).toEqual({ enabled: false, reasonKey: "calibration-complete" });
    expect(s.tasks).toEqual({ B: true, C: true, D: true, E: true });
    expect(s.cassetteAvailable).toBe(true);
    expect(types(h, "task.step")).toContainEqual({ type: "task.step", task: "E", step: "passed" });
  });
});

// Phase 1 stabilization, part A: illustration promise lifecycle (Req 9.1-9.4, 9.20, S2) and playCue
// rejections in the storm tape and the farewell broadcast.
describe("stabilization: illustrations and audio failures", () => {
  type How = "finished" | "skipped" | "interrupted" | "rejected";
  const HOWS: readonly How[] = ["finished", "skipped", "interrupted", "rejected"];
  type HarnessInit = Parameters<typeof createStoryHarness>[0];

  async function settleBy(h: StoryHarness, id: "ill1" | "ill2" | "ill4" | "ill5", how: How): Promise<void> {
    if (how === "rejected") await h.rejectCutscene(id);
    else await h.settleCutscene(id, how);
  }

  /** Manual illustrations, `listener` with Bobo greeted. */
  function listenerManual(init: HarnessInit = {}): StoryHarness {
    const h = createStoryHarness({ cutscenes: "manual", ...init });
    toListener(h);
    h.send({ type: "bobo.clicked", presence: "visible" });
    return h;
  }

  /** Manual illustrations, `storm`: the tape ran to the cut with Task C latched. */
  async function stormManual(): Promise<StoryHarness> {
    const h = listenerManual();
    h.openObject("desk-note", "back");
    await h.settleCutscene("ill1");
    await h.settleCutscene("ill2");
    press(h, "listener", "Continue");
    press(h, "storm", "Play the tape");
    pass(h, "C");
    await h.settle();
    h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: h.lastCue("vo.nov3.signoff")!.runId, marker: "cut" });
    return h;
  }

  /** `wait` companionship at 9 s with ill5 pending. */
  async function ill5Pending(): Promise<StoryHarness> {
    const h = await stormManual();
    h.openObject("cassette-case", "back");
    await h.settleCutscene("ill4");
    press(h, "storm", "Continue");
    calibrate(h);
    for (let i = 0; i < 9; i++) h.tick(1000);
    expect(h.pendingCutscenes()).toContain("ill5");
    return h;
  }

  describe("illustration gates", () => {
    it.each(HOWS)("ill1 releases the naming gate when it settles as %s", async (how) => {
      const h = listenerManual();
      h.openObject("desk-note", "back");
      expect(h.director.getSnapshot().reading).toBe(true);
      await settleBy(h, "ill1", how);
      expect(h.pendingCutscenes()).toEqual(["ill2"]); // naming started
      await h.settleCutscene("ill2");
      expect(h.director.getSnapshot().reading).toBe(false);
    });

    it.each(HOWS)("ill4 releases Continue when it settles as %s", async (how) => {
      const h = await stormManual();
      h.openObject("cassette-case", "back");
      expect(h.director.getSnapshot().continueBlockedReason).toBe("reading");
      await settleBy(h, "ill4", how);
      expect(h.director.getSnapshot().reading).toBe(false);
      expect(h.director.getSnapshot().continueAvailable).toBe(true);
    });

    it.each(HOWS)("ill5 releases the farewell gate when it settles as %s", async (how) => {
      const h = await ill5Pending();
      await settleBy(h, "ill5", how);
      for (let i = 0; i < 3; i++) h.tick(1000);
      expect(h.director.getSnapshot().beat).toBe("farewell");
    });

    it("a pending illustration with no settle is never force-skipped by time", async () => {
      const h = listenerManual();
      h.openObject("desk-note", "back");
      for (let i = 0; i < 10; i++) h.tick(60000);
      expect(h.director.getSnapshot().reading).toBe(true);
      expect(h.pendingCutscenes()).toEqual(["ill1"]);
      expect(h.director.getSnapshot().beat).toBe("listener");
    });
  });

  describe("power off, dispose and restart", () => {
    it("power off while ill4 is pending clears the gate; a late settle never touches ill5; Continue is reachable", async () => {
      const h = await stormManual();
      h.openObject("cassette-case", "back");
      expect(h.director.getSnapshot().reading).toBe(true);
      h.player({ power: false });
      expect(h.director.getSnapshot().reading).toBe(false);
      h.player({ power: true });
      pass(h, "C");
      expect(h.director.getSnapshot().continueAvailable).toBe(true);
      press(h, "storm", "Continue");
      expect(h.director.getSnapshot().activeTask).toBe("C");
      pass(h, "C");
      press(h, "storm", "Continue");
      expect(h.director.getSnapshot().beat).toBe("wait");
      calibrate(h);
      for (let i = 0; i < 9; i++) h.tick(1000);
      expect(h.pendingCutscenes()).toContain("ill5");
      expect(h.pendingCutscenes()).toContain("ill4"); // the host promise is still open
      await h.settleCutscene("ill4", "interrupted"); // late settle of the cleared token
      expect(h.director.getSnapshot().reading).toBe(true); // ill5 still holds the story
      await h.settleCutscene("ill5");
      expect(h.director.getSnapshot().reading).toBe(false);
    });

    it("power off while ill5 is pending clears the gate; the farewell is reachable after power on without a replay", async () => {
      const h = await ill5Pending();
      h.player({ power: false });
      expect(h.director.getSnapshot().reading).toBe(false);
      h.player({ power: true });
      for (let i = 0; i < 3; i++) h.tick(1000);
      await h.settle();
      expect(h.director.getSnapshot().beat).toBe("farewell");
      expect(h.cutscenes.filter((c) => c.request.id === "ill5")).toHaveLength(1);
      await h.settleCutscene("ill5", "interrupted"); // late settle: no throw, no effect
      expect(h.director.getSnapshot().beat).toBe("farewell");
    });

    it("dispose with a pending illustration: a later settle neither throws nor emits", async () => {
      const h = listenerManual();
      h.openObject("desk-note", "back");
      h.director.dispose();
      const presented = h.presentations.length;
      const emitted = h.events.length;
      await h.settleCutscene("ill1", "finished");
      expect(h.presentations.length).toBe(presented);
      expect(h.events.length).toBe(emitted);
    });

    it("a new director is not blocked by the old director's unsettled illustration", async () => {
      const old = listenerManual();
      old.openObject("desk-note", "back");
      old.abort.abort(); // restart: the old port signal disposes the old director
      const h = listenerManual();
      expect(h.director.getSnapshot().reading).toBe(false);
      h.openObject("desk-note", "back");
      await old.settleCutscene("ill1");
      expect(h.director.getSnapshot().reading).toBe(true); // only its own illustration holds it
      await h.settleCutscene("ill1");
      expect(h.pendingCutscenes()).toEqual(["ill2"]);
    });
  });

  describe("playCue rejections", () => {
    it("a rejected Nov. 3 cue on the current run takes the unavailable fallback and reaches the cut", async () => {
      const h = createStoryHarness({ cueRejects: (r) => r.cueId === "vo.nov3.signoff" });
      await toStorm(h);
      press(h, "storm", "Play the tape");
      pass(h, "C");
      await h.settle();
      for (let i = 0; i < 19; i++) h.tick(1000);
      expect(h.director.getSnapshot().cassetteAvailable).toBe(false);
      h.tick(1000); // NOV3_FALLBACK_CUT_MS
      expect(h.director.getSnapshot().cassetteAvailable).toBe(true);
      h.openObject("cassette-case", "back");
      await h.settle();
      expect(h.director.getSnapshot().continueAvailable).toBe(true);
    });

    it("a rejection for a superseded Nov. 3 run is ignored", async () => {
      const h = createStoryHarness({ cueRejects: (r) => r.runId === "nov3-1" });
      await toStorm(h);
      press(h, "storm", "Play the tape"); // run 1: its rejection is still queued
      h.player({ power: false }); // supersedes run 1
      h.player({ power: true });
      press(h, "storm", "Play the tape"); // run 2 plays
      await h.settle();
      for (let i = 0; i < 40; i++) h.tick(1000);
      expect(h.lastCue("vo.nov3.signoff")!.runId).toBe("nov3-2");
      expect(h.director.getSnapshot().cassetteAvailable).toBe(false); // no fallback cut from run 1
    });

    it("a rejected Nov. 4 cue leaves preparing for the transcript path; no clean file is played", async () => {
      const h = createStoryHarness({ cueRejects: (r) => r.cueId === "vo.nov4.signoff" });
      await playThrough(h, "farewell");
      const s = h.director.getSnapshot();
      expect(s.farewellPhase).toBe("unavailable");
      expect(h.lastPresentation()!.transcript).toBe("vo.nov4.signoff");
      expect(h.prepared).toHaveLength(0);
      expect(h.cues.filter((c) => c.cueId === "vo.nov4.signoff").every((c) => typeof c.prepare === "function")).toBe(true);
      h.send({ type: "transcript.completed", cueId: "vo.nov4.signoff" });
      expect(h.director.getSnapshot().farewellPhase).toBe("complete");
      h.tick(1800);
    expect(h.lastPresentation()!.action).toBe("Continue");
      press(h, "farewell", "Continue");
      press(h, "farewell", "Continue");
      expect(h.director.getSnapshot().beat).toBe("ending");
    });
  });
});
