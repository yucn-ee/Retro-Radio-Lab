import { describe, expect, it } from "vitest";
import { FS } from "../../src/config/frequencyPlan";
import {
  COMPANIONSHIP_MS,
  FINAL_BROADCAST_STAND_IN_SOURCE,
  NOTEBOOK_UNLOCKS,
  STORY_BEATS,
  createFinalBroadcastPrerender,
  type FinalBroadcastPrerender,
} from "../../src/receiver";
import { createFakePrerender, createStoryHarness, playThrough } from "./helpers/storyHarness";

// Task 19.1: the seven-beat Story_Director against a fake of Codex's GameSessionPort (8ecf430).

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

describe("full story path (happy path)", () => {
  it("runs intro to Home with confirmed results only, the six illustrations and the calibrated broadcast", async () => {
    const h = createStoryHarness();
    await playThrough(h);
    const s = h.director.getSnapshot();
    expect(s.beat).toBe("ending");
    expect(s.tasks).toEqual({ B: true, C: true, D: true, E: true });
    expect(s.companionshipComplete).toBe(true);
    expect(s.farewellPhase).toBe("complete");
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

    // Engineering contexts in order; nothing else touches the receiver.
    expect(h.calls.filter((c) => c.method === "setEngineeringTask").map((c) => c.arg)).toEqual(["B", "C", "D", "E", "C"]);
    expect(h.calls.filter((c) => c.method === "goTo").map((c) => c.arg)).toEqual(["analyzer", "radio"]);
    // Calibration kept: the farewell rendered with the player's settings.
    expect(h.receiver.get()).toMatchObject({ tuningKhz: 1080, rfBandwidthSetting: "medium", detectorTauUs: 200, audioLpfCutoffHz: 2000 });
    expect(h.prepared.length).toBe(1);
    expect(h.calls).toContainEqual({ method: "stopCue", arg: "vo.nov4.signoff" });
    // No Task A anywhere.
    expect(JSON.stringify(h.events)).not.toContain('"task":"A"');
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
  it("static needs Task B confirmed PASS: confirming, NOT_YET or another task's PASS never advance it", () => {
    const h = createStoryHarness();
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.player({ tuningKhz: 1080 });
    h.tasks({ B: "confirming", C: "PASS", D: "PASS", E: "PASS" });
    for (let i = 0; i < 10; i++) h.tick(1000);
    expect(h.director.getSnapshot().beat).toBe("static");
    expect(h.director.getSnapshot().tasks).toEqual({ B: false, C: false, D: false, E: false });
    h.tasks({ B: "PASS" });
    h.tick(1000);
    expect(h.director.getSnapshot().beat).toBe("listener");
  });

  it("static needs the station held tuned for 2 s continuously", () => {
    const h = createStoryHarness();
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.player({ tuningKhz: 1080 });
    h.tasks({ B: "PASS" });
    h.tick(1500);
    h.player({ tuningKhz: 1085 });
    h.player({ tuningKhz: 1080 });
    h.tick(1500);
    expect(h.director.getSnapshot().beat).toBe("static");
    h.tick(600);
    expect(h.director.getSnapshot().beat).toBe("listener");
  });

  it("storm: a cut before Task C passes asks for a rewind; the cassette back before the cut is ignored", async () => {
    const h = createStoryHarness();
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.player({ tuningKhz: 1080 });
    h.tasks({ B: "PASS" });
    h.tick(2000);
    h.send({ type: "bobo.clicked", presence: "visible" });
    h.send({ type: "object.opened", id: "desk-note", side: "back" });
    h.send({ type: "chapter.actionPressed", beat: "listener", action: "Play the tape" });
    h.send({ type: "object.opened", id: "cassette-case", side: "back" }); // not available yet
    h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: "nov3-1", marker: "cut" });
    expect(h.lastPresentation()!.line).toBe("Again. I missed the end.");
    expect(h.lastPresentation()!.action).toBe("Play the tape");
    expect(h.lastPresentation()!.cassetteAvailable).toBe(true);
    h.send({ type: "object.opened", id: "cassette-case", side: "back" });
    expect(h.director.getSnapshot().beat).toBe("storm"); // C not passed, cut not heard with C
    h.player({ rfBandwidthSetting: "medium" });
    h.tasks({ B: "PASS", C: "PASS" });
    h.send({ type: "chapter.actionPressed", beat: "storm", action: "Play the tape" });
    expect(h.lastCue("vo.nov3.signoff")!.runId).toBe("nov3-2");
    h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: "nov3-1", marker: "cut" }); // old run: ignored
    expect(h.director.getSnapshot().beat).toBe("storm");
    h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: "nov3-2", marker: "cut" });
    expect(h.director.getSnapshot().beat).toBe("wait");
    await h.settle();
  });

  it("storm: an unavailable Nov. 3 cue falls back to the caption length", async () => {
    const h = createStoryHarness({ cueOutcome: (r) => (r.cueId === "vo.nov3.signoff" ? "unavailable" : "playing") });
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.player({ tuningKhz: 1080, rfBandwidthSetting: "medium" });
    h.tasks({ B: "PASS" });
    h.tick(2000);
    h.send({ type: "bobo.clicked", presence: "visible" });
    h.send({ type: "object.opened", id: "desk-note", side: "back" });
    h.send({ type: "chapter.actionPressed", beat: "listener", action: "Play the tape" });
    h.tasks({ B: "PASS", C: "PASS" });
    await h.settle();
    for (let i = 0; i < 19; i++) h.tick(1000);
    expect(h.lastPresentation()!.cassetteAvailable).toBe(false);
    h.tick(1000);
    expect(h.lastPresentation()!.cassetteAvailable).toBe(true);
  });

  it("wait: D then E in order (E PASS before D is not latched); companionship counts only tuned time", async () => {
    const h = createStoryHarness();
    await playThroughToWait(h);
    h.tasks({ E: "PASS" });
    expect(h.director.getSnapshot().tasks.E).toBe(false);
    h.tasks({ D: "PASS" });
    expect(h.director.getSnapshot().waitPhase).toBe("E");
    h.tasks({ D: "PASS", E: "PASS" });
    expect(h.director.getSnapshot().waitPhase).toBe("companionship");
    for (let i = 0; i < 6; i++) h.tick(1000);
    h.player({ tuningKhz: 1090 }); // away: the hidden time pauses
    for (let i = 0; i < 10; i++) h.tick(1000);
    expect(h.director.getSnapshot().beat).toBe("wait");
    h.player({ tuningKhz: 1080 });
    for (let i = 0; i < 5; i++) h.tick(1000);
    expect(h.director.getSnapshot().beat).toBe("wait");
    h.tick(1000);
    expect(h.director.getSnapshot().beat).toBe("farewell");
    expect(COMPANIONSHIP_MS).toBe(12000);
    await h.settle();
  });
});

async function playThroughToWait(h: ReturnType<typeof createStoryHarness>): Promise<void> {
  h.send({ type: "prologue.completed" });
  h.player({ power: true });
  h.player({ tuningKhz: 1080, rfBandwidthSetting: "medium" });
  h.tasks({ B: "PASS" });
  h.tick(2000);
  h.send({ type: "bobo.clicked", presence: "visible" });
  h.send({ type: "object.opened", id: "desk-note", side: "back" });
  h.send({ type: "chapter.actionPressed", beat: "listener", action: "Play the tape" });
  h.tasks({ B: "PASS", C: "PASS" });
  h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: "nov3-1", marker: "cut" });
  h.send({ type: "object.opened", id: "cassette-case", side: "back" });
  await h.settle();
  expect(h.director.getSnapshot().beat).toBe("wait");
}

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
    expect(h.lastPresentation()!.action).toBe("Stay with Bobo");
  });

  it("a calibration change after the warm pre-render makes it stale; playback uses a fresh render", async () => {
    const box: { pre?: ReturnType<typeof createFakePrerender> } = {};
    const h = createStoryHarness({ director: { createPrerender: (getState) => (box.pre = createFakePrerender(getState)) } });
    await playThroughToWait(h);
    h.tasks({ D: "PASS" });
    h.tasks({ D: "PASS", E: "PASS" });
    await h.settle();
    expect(h.director.getSnapshot().broadcastStatus).toBe("ready");
    expect(box.pre!.renders).toBe(1);
    h.player({ audioLpfCutoffHz: 2200 });
    expect(box.pre!.isStale()).toBe(true);
    for (let i = 0; i < 12; i++) h.tick(1000);
    await h.settle();
    expect(h.director.getSnapshot().farewellPhase).toBe("playing");
    expect(box.pre!.renders).toBe(2);
    expect(box.pre!.result()!.params.audioLpfCutoffHz).toBe(2200);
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
