import { describe, expect, it } from "vitest";
import { connectStoryDirector } from "../../src/receiver";
import type { ControlPatch, StoryPort, TaskMonitorUpdate } from "../../src/receiver";
import {
  CONFIRM_RERENDER_MS,
  createIntegrationHarness,
  failingFixture,
  reachWait,
  renderResult,
  type IntegrationHarness,
} from "./helpers/integrationHarness";
import { createFakePrerender } from "./helpers/storyHarness";

// story-progression-p0, task 7.1: harness smoke tests. Scenarios 7.2 to 7.7 reuse the harness in
// ./helpers/integrationHarness.ts. The RenderResult fixtures are hand-built measured values placed on
// either side of the evaluator thresholds; they make no DSP claim.

describe("integration harness smoke", () => {
  it("two passing renders confirm Task B with the real Task_Monitor; one does not", () => {
    const h = createIntegrationHarness();
    h.player({ power: true });
    h.player({ tuningKhz: 1080, rfBandwidthSetting: "medium" });
    const first = h.render();
    expect(first?.confirmed.B.reasonKey).toBe("taskB.confirming");
    const second = h.render();
    expect(second?.confirmed.B.status).toBe("PASS");
    expect(second?.state?.tuningKhz).toBe(1080);
  });

  it("a failing fixture gives the evaluator reason", () => {
    const h = createIntegrationHarness();
    h.player({ power: true });
    h.player({ tuningKhz: 1080, rfBandwidthSetting: "medium" });
    expect(h.render(failingFixture("B"))?.confirmed.B.reasonKey).toBe("taskB.levelLoss");
  });

  it("re-renders by itself 180 ms after a confirming result with unchanged settings", () => {
    const h = createIntegrationHarness();
    h.player({ power: true });
    h.player({ tuningKhz: 1080, rfBandwidthSetting: "medium" });
    h.render();
    expect(h.pendingConfirmation).toBe(true);
    const before = h.renders.length;
    h.advance(CONFIRM_RERENDER_MS - 1);
    expect(h.renders.length).toBe(before);
    h.advance(1);
    expect(h.renders.length).toBe(before + 1);
    expect(h.monitor.latest()?.confirmed.B.status).toBe("PASS");
    expect(h.pendingConfirmation).toBe(false);
  });

  it("a changed setting cancels the automatic re-render", () => {
    const h = createIntegrationHarness();
    h.player({ power: true });
    h.player({ tuningKhz: 1080, rfBandwidthSetting: "medium" });
    h.render();
    h.player({ tuningKhz: 1081 });
    const before = h.renders.length;
    h.advance(1000);
    expect(h.renders.length).toBe(before);
  });

  it("beginTaskEpoch reaches the monitor, and can be switched off", () => {
    const h = createIntegrationHarness();
    h.player({ power: true });
    h.player({ tuningKhz: 1080, rfBandwidthSetting: "medium" });
    h.confirm();
    h.send({ type: "prologue.completed" });
    expect(h.port.beginTaskEpoch).toBeTypeOf("function");
    h.setEpochSupport(false);
    expect(h.port.beginTaskEpoch).toBeUndefined();
  });

  it("reaches the wait beat with no calibration input, leaving the Tau and cutoff preset alone", async () => {
    const h = createIntegrationHarness({ receiver: { detectorTauUs: 200, audioLpfCutoffHz: 2000 } });
    await reachWait(h);
    expect(h.director.getSnapshot().beat).toBe("wait");
    expect(h.receiver.get().detectorTauUs).toBe(200);
    expect(h.receiver.get().audioLpfCutoffHz).toBe(2000);
  });
});

describe("zero input: Tau 200 us and cutoff 2000 Hz preset", () => {
  // Task 7.2. **Validates: Requirements 3.1, 3.2, 5.17, 5.18, 11.1, 11.2** (design Property 10)
  it("stays in wait at the Task D intro with only automatic re-renders and time; Begin calibration then needs Continue", async () => {
    const h = createIntegrationHarness({ receiver: { detectorTauUs: 200, audioLpfCutoffHz: 2000 } });
    await reachWait(h);
    expect(h.director.getSnapshot().beat).toBe("wait");

    // No player input: one render, its automatic confirmation re-render, then a long stretch of fake time.
    h.render();
    h.advance(CONFIRM_RERENDER_MS);
    h.advance(120_000);

    let snap = h.director.getSnapshot();
    expect(snap.beat).toBe("wait");
    expect(snap.waitPhase).toBe("D");
    expect(snap.taskStep).toBe("intro");
    expect(snap.tasks.D).toBe(false);
    expect(h.events.some((e) => e.type === "beat.entered" && e.beat === "farewell")).toBe(false);
    expect(h.receiver.get().detectorTauUs).toBe(200);
    expect(h.receiver.get().audioLpfCutoffHz).toBe(2000);

    // Begin calibration: two valid renders pass Task D, but the story waits for Continue.
    h.press("wait", "Begin calibration");
    expect(h.engineeringTasks[h.engineeringTasks.length - 1]).toBe("D");
    h.confirm();
    h.advance(CONFIRM_RERENDER_MS);

    snap = h.director.getSnapshot();
    expect(snap.tasks.D).toBe(true);
    expect(snap.beat).toBe("wait");
    expect(snap.waitPhase).toBe("D");
    expect(snap.taskStep).toBe("passed");
    expect(h.events.some((e) => e.type === "beat.entered" && e.beat === "farewell")).toBe(false);
  });
});

describe("D PASS and E PASS need Continue", () => {
  // Task 7.3. **Validates: Requirements 1.6, 1.7, 3.6, 3.9, 3.10, 3.11, 11.3, 11.4**
  it("a Task D PASS does not reach Task E without Continue", async () => {
    const h = createIntegrationHarness();
    await reachWait(h);
    h.press("wait", "Begin calibration");
    h.confirm();
    h.advance(10_000);

    let snap = h.director.getSnapshot();
    expect(snap.tasks.D).toBe(true);
    expect(snap.taskStep).toBe("passed");
    expect(snap.continueAvailable).toBe(true);

    // Long stretch of time and further renders: still Task D, analyzer context unchanged.
    h.render();
    h.advance(60_000);
    snap = h.director.getSnapshot();
    expect(snap.beat).toBe("wait");
    expect(snap.waitPhase).toBe("D");
    expect(snap.taskStep).toBe("passed");
    expect(h.engineeringTasks[h.engineeringTasks.length - 1]).toBe("D");
    expect(h.receiver.get().serviceMode).toBe(true);

    // Continue moves to the Task E intro; the analyzer context stays on D until Begin calibration.
    h.press("wait", "Continue");
    snap = h.director.getSnapshot();
    expect(snap.waitPhase).toBe("E");
    expect(snap.taskStep).toBe("intro");
    expect(snap.tasks.E).toBe(false);
    expect(h.engineeringTasks[h.engineeringTasks.length - 1]).toBe("D");
    expect(h.receiver.get().serviceMode).toBe(true);
  });

  it("a Task E PASS does not leave the analyzer without Continue", async () => {
    const h = createIntegrationHarness();
    await reachWait(h);
    h.press("wait", "Begin calibration");
    h.confirm();
    h.advance(10_000);
    h.press("wait", "Continue");
    h.press("wait", "Begin calibration");
    expect(h.engineeringTasks[h.engineeringTasks.length - 1]).toBe("E");
    h.confirm();
    h.advance(10_000);

    let snap = h.director.getSnapshot();
    expect(snap.tasks.E).toBe(true);
    expect(snap.waitPhase).toBe("E");
    expect(snap.taskStep).toBe("passed");
    expect(snap.continueAvailable).toBe(true);

    // Without Continue: analyzer and Service Mode stay, the wait is not in the companionship phase.
    const viewsBefore = h.views.length;
    const tasksBefore = h.engineeringTasks.length;
    h.render();
    h.advance(60_000);
    snap = h.director.getSnapshot();
    expect(snap.beat).toBe("wait");
    expect(snap.waitPhase).toBe("E");
    expect(snap.waitPhase).not.toBe("companionship");
    expect(snap.companionshipComplete).toBe(false);
    expect(h.receiver.get().serviceMode).toBe(true);
    expect(h.views.length).toBe(viewsBefore);
    expect(h.engineeringTasks.length).toBe(tasksBefore);
    expect(h.events.some((e) => e.type === "beat.entered" && e.beat === "farewell")).toBe(false);

    // Continue leaves the analyzer and starts the companionship wait.
    h.press("wait", "Continue");
    snap = h.director.getSnapshot();
    expect(snap.waitPhase).toBe("companionship");
    expect(h.receiver.get().serviceMode).toBe(false);
    expect(h.views[h.views.length - 1]).toBe("radio");
  });
});

describe("out of range after PASS", () => {
  // Task 7.4. **Validates: Requirements 2.8, 2.9, 11.5**
  it("a setting moved after the Task D PASS hides Continue until a new Valid PASS for the new settings", async () => {
    const h = createIntegrationHarness();
    await reachWait(h);
    h.press("wait", "Begin calibration");
    h.confirm();
    h.advance(10_000);

    let snap = h.director.getSnapshot();
    expect(snap.tasks.D).toBe(true);
    expect(snap.taskStep).toBe("passed");
    expect(snap.continueAvailable).toBe(true);
    expect(snap.continueBlockedReason).toBeNull();

    // Move the time constant: the PASS no longer describes the current settings.
    // Legal Tau (range [20, 2000] us). Whether Task D fails is decided by the fixture of the next render
    // (`failingFixture("D")`, efficiency 0.64), not by the Tau value: the harness fixtures do not depend on Tau.
    const tau = h.receiver.get().detectorTauUs;
    h.player({ detectorTauUs: tau === 1000 ? 200 : 1000 });
    snap = h.director.getSnapshot();
    expect(snap.continueAvailable).toBe(false);
    expect(snap.continueBlockedReason).toBe("settings-changed");
    expect(snap.tasks.D).toBe(true);

    // A Continue press is ignored while it is hidden.
    const tasksBefore = h.engineeringTasks.length;
    h.press("wait", "Continue");
    snap = h.director.getSnapshot();
    expect(snap.beat).toBe("wait");
    expect(snap.waitPhase).toBe("D");
    expect(snap.tasks.D).toBe(true);
    expect(snap.continueAvailable).toBe(false);
    expect(h.engineeringTasks.length).toBe(tasksBefore);

    // A failing render for the new settings keeps Continue hidden; the latched record stays true.
    h.render(failingFixture("D"));
    snap = h.director.getSnapshot();
    expect(snap.continueAvailable).toBe(false);
    expect(snap.tasks.D).toBe(true);
    h.press("wait", "Continue");
    expect(h.director.getSnapshot().waitPhase).toBe("D");

    // A new Valid PASS for the new settings (two consecutive renders) shows Continue again.
    h.confirm();
    h.advance(CONFIRM_RERENDER_MS);
    snap = h.director.getSnapshot();
    expect(snap.continueAvailable).toBe(true);
    expect(snap.continueBlockedReason).toBeNull();
    expect(snap.tasks.D).toBe(true);

    h.press("wait", "Continue");
    expect(h.director.getSnapshot().waitPhase).toBe("E");
  });
});

describe("old results never advance", () => {
  // Task 7.5. **Validates: Requirements 5.13, 5.14, 11.6**
  const view = (h: ReturnType<typeof createIntegrationHarness>) => {
    const s = h.director.getSnapshot();
    return { beat: s.beat, tasks: { ...s.tasks }, continueAvailable: s.continueAvailable, taskStep: s.taskStep };
  };

  it("an old-epoch result (requested before beginEpoch) never latches Task D or advances the wait", async () => {
    const h = createIntegrationHarness();
    await reachWait(h);

    // Two passing renders are still in flight when the epoch begins (Begin calibration).
    const g1 = h.requestOnly();
    const g2 = h.requestOnly();
    h.press("wait", "Begin calibration");
    expect(h.engineeringTasks[h.engineeringTasks.length - 1]).toBe("D");
    const before = view(h);
    expect(before.tasks.D).toBe(false);

    expect(h.monitor.ingest(renderResult(g1))).toBeNull();
    expect(h.monitor.ingest(renderResult(g2))).toBeNull();
    h.advance(10_000);

    expect(view(h)).toEqual(before);
    expect(h.director.getSnapshot().tasks.D).toBe(false);
    expect(h.events.some((e) => e.type === "beat.entered" && e.beat === "farewell")).toBe(false);
  });

  it("a stale generation never changes a latched task, Continue or the beat", () => {
    const h = createIntegrationHarness();
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.player({ tuningKhz: 1080, rfBandwidthSetting: "medium" });
    h.confirm();
    h.advance(2000);

    const before = view(h);
    expect(before.tasks.B).toBe(true);
    expect(before.continueAvailable).toBe(true);

    // Replays of generations that were already ingested, even failing ones, are ignored.
    for (const g of h.renders) {
      expect(h.monitor.ingest(renderResult(g, failingFixture("B")))).toBeNull();
    }
    h.advance(1000);
    expect(view(h)).toEqual(before);
  });

  it("a result requested before power off never latches a task after the radio is switched off", () => {
    const h = createIntegrationHarness();
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.player({ tuningKhz: 1080, rfBandwidthSetting: "medium" });
    h.render(); // first of two passes only (confirming)
    const g1 = h.requestOnly();
    const g2 = h.requestOnly();

    h.player({ power: false });
    const before = view(h);
    expect(before.tasks.B).toBe(false);
    expect(before.continueAvailable).toBe(false);

    expect(h.monitor.ingest(renderResult(g1))).toBeNull();
    expect(h.monitor.ingest(renderResult(g2))).toBeNull();
    h.advance(5000);

    expect(view(h)).toEqual(before);
    expect(h.director.getSnapshot().tasks.B).toBe(false);
    expect(h.monitor.latest()).toBeNull();
  });
});

describe("an update that does not describe the current settings never latches", () => {
  // Task 7.6. **Validates: Requirements 5.15, 5.16**
  it("an update without `state` never latches Task B or enables Continue", () => {
    const h = createIntegrationHarness();
    // A second director on the same receiver and monitor, whose update channel the test controls,
    // so an update with the `state` field removed can reach a real Story_Director.
    let deliver: ((u: TaskMonitorUpdate | null) => void) | null = null;
    let newest: TaskMonitorUpdate | null = null;
    const port: StoryPort = {
      ...h.port,
      getTaskResults: () => newest,
      onTaskResults(fn) {
        deliver = fn;
        return () => {
          deliver = null;
        };
      },
    };
    const director = connectStoryDirector(port, {
      now: () => h.now,
      toAudioBuffer: (samples) => ({ length: samples.length, samples }) as unknown as AudioBuffer,
      createPrerender: (getState) => createFakePrerender(getState),
    });
    const inject = (u: TaskMonitorUpdate): void => {
      newest = u;
      deliver?.(u);
    };

    director.onEvent({ type: "prologue.completed" });
    h.receiver.set({ power: true, tuningKhz: 1080, rfBandwidthSetting: "medium" });
    director.onEvent({ type: "power.changed", on: true });
    director.onEvent({ type: "tuning.committed", frequencyKhz: 1080, locked: false });

    const real = h.confirm();
    expect(real?.confirmed.B.status).toBe("PASS");
    expect(real?.state).toBeDefined();

    inject({ ...real!, state: undefined });
    h.advance(5000);
    let snap = director.getSnapshot();
    expect(snap.tasks.B).toBe(false);
    expect(snap.continueAvailable).toBe(false);
    director.onEvent({ type: "chapter.actionPressed", beat: "static", action: "Continue" });
    snap = director.getSnapshot();
    expect(snap.beat).toBe("static");
    expect(snap.tasks.B).toBe(false);

    // Control: the same update with its request snapshot latches Task B.
    inject(real!);
    expect(director.getSnapshot().tasks.B).toBe(true);
    director.dispose();
  });

  const OTHER: ReadonlyArray<readonly [string, (s: ReturnType<IntegrationHarness["receiver"]["get"]>) => ControlPatch]> = [
    ["power", () => ({ power: false })],
    ["tuningKhz", (s) => ({ tuningKhz: s.tuningKhz + 1 })],
    ["rfBandwidthSetting", (s) => ({ rfBandwidthSetting: s.rfBandwidthSetting === "narrow" ? "wide" : "narrow" })],
    ["serviceMode", (s) => ({ serviceMode: !s.serviceMode })],
    ["detectorMode", (s) => ({ detectorMode: s.detectorMode === "rc" ? "ideal" : "rc" })],
    ["detectorTauUs", (s) => ({ detectorTauUs: s.detectorTauUs === 1000 ? 200 : 1000 })],
    ["audioLpfCutoffHz", (s) => ({ audioLpfCutoffHz: s.audioLpfCutoffHz === 3000 ? 4000 : 3000 })],
  ];

  it.each(OTHER)("a `state` that differs on %s never latches Task B or enables Continue", (_key, other) => {
    const h = createIntegrationHarness();
    h.send({ type: "prologue.completed" });
    h.player({ power: true });
    h.player({ tuningKhz: 1080, rfBandwidthSetting: "medium" });

    // Two consecutive renders requested with a snapshot that differs from the current settings.
    const mismatched = { ...h.receiver.get(), ...other(h.receiver.get()) };
    const asRequested = (): number => {
      const g = h.requestOnly();
      h.monitor.noteRequest(g, { state: mismatched, broadcastIncludesAudioLpf: true });
      return g;
    };
    h.monitor.ingest(renderResult(asRequested()));
    h.monitor.ingest(renderResult(asRequested()));
    h.advance(5000);

    let snap = h.director.getSnapshot();
    expect(snap.tasks.B).toBe(false);
    expect(snap.continueAvailable).toBe(false);
    h.press("static", "Continue");
    snap = h.director.getSnapshot();
    expect(snap.beat).toBe("static");
    expect(snap.tasks.B).toBe(false);

    // Control: renders that match the current settings do latch Task B and show Continue.
    h.confirm();
    h.advance(2000);
    snap = h.director.getSnapshot();
    expect(snap.tasks.B).toBe(true);
    expect(snap.continueAvailable).toBe(true);
  });
});

describe("both epoch paths", () => {
  // The fallback path (port without `beginTaskEpoch`) is tested only as a safety net. The real game must
  // wire `beginTaskEpoch` (docs/handoff.md, integration-contract §0d); the fallback is not acceptable
  // protection for production.
  // Task 7.7. **Validates: Requirements 5.2, 5.3, 5.4, 5.5, 5.6, 5.14** (design "Two-level guarantee")
  it("with beginTaskEpoch: a pre-epoch passing render does not count toward the confirmed pair", async () => {
    const h = createIntegrationHarness(); // port offers beginTaskEpoch -> monitor.beginEpoch()
    await reachWait(h);
    h.setAutoConfirm(false);

    const pre = h.render(); // a passing render requested before the epoch
    expect(pre).not.toBeNull();
    const epochsBefore = h.epochCalls;
    h.press("wait", "Begin calibration");
    expect(h.epochCalls).toBe(epochsBefore + 1);
    expect(h.engineeringTasks[h.engineeringTasks.length - 1]).toBe("D");
    // The monitor dropped the pre-epoch request context and history.
    expect(h.monitor.contextOf(pre!.generation)).toBeNull();
    expect(h.monitor.latest()).toBeNull();

    // First post-epoch render: only one valid render in this epoch, so no confirmed PASS yet.
    const first = h.render();
    expect(first!.generation).toBeGreaterThan(pre!.generation);
    expect(first!.confirmed.D.status).not.toBe("PASS");
    expect(first!.confirmed.D.reasonKey).toBe("taskD.confirming");
    expect(h.director.getSnapshot().tasks.D).toBe(false);

    // Second post-epoch render: both renders of the pair were requested after the epoch.
    const second = h.render();
    expect(second!.generation).toBeGreaterThan(first!.generation);
    expect(second!.confirmed.D.status).toBe("PASS");
    const snap = h.director.getSnapshot();
    expect(snap.tasks.D).toBe(true);
    expect(snap.taskStep).toBe("passed");
  });

  it("without beginTaskEpoch: the weaker guarantee (director floor, equal state; monitor history survives but a non-Task-D render never pairs)", async () => {
    const h = createIntegrationHarness();
    h.setEpochSupport(false);
    expect(h.port.beginTaskEpoch).toBeUndefined();
    await reachWait(h);
    h.setAutoConfirm(false);

    // A render in flight at the epoch (requested before, delivered after) and one already delivered.
    const pre = h.render();
    expect(pre).not.toBeNull();
    const inFlight = h.requestOnly();
    const epochsBefore = h.epochCalls;
    h.press("wait", "Begin calibration");
    expect(h.epochCalls).toBe(epochsBefore); // the monitor was not told about the epoch
    expect(h.engineeringTasks[h.engineeringTasks.length - 1]).toBe("D");
    expect(h.monitor.latest()?.generation).toBe(pre!.generation); // monitor history survives

    // State-equal guarantee: the in-flight render describes the pre-epoch settings (service mode off),
    // so the director does not latch Task D from it even though its generation is above the floor.
    const late = h.monitor.ingest(renderResult(inFlight));
    expect(late).not.toBeNull();
    expect(late!.generation).toBeGreaterThan(pre!.generation);
    expect(late!.state).not.toEqual(h.receiver.get());
    expect(h.director.getSnapshot().tasks.D).toBe(false);

    // The pre-epoch and in-flight renders were requested in the wait intro (Task C context, Service
    // Mode off, ideal detector), so for Task D they are `taskD.notServiceMode` and can never be half
    // of a Task D pair. Formal rule: two consecutive VALID Task D renders.
    expect(late!.single.D.reasonKey).toBe("taskD.notServiceMode");
    expect(late!.state!.serviceMode).toBe(false);

    // First post-epoch render (generation above the director floor, state equal): valid and passing on
    // its own, but its predecessor is not a Task D render, so it is only confirming.
    const post = h.render();
    expect(post!.generation).toBeGreaterThan(pre!.generation);
    expect(post!.state).toEqual(h.receiver.get());
    expect(post!.state!.serviceMode).toBe(true);
    expect(post!.state!.detectorMode).toBe("rc");
    expect(post!.single.D.status).toBe("PASS");
    expect(post!.confirmed.D.status).toBe("NOT_YET");
    expect(post!.confirmed.D.reasonKey).toBe("taskD.confirming");
    expect(h.director.getSnapshot().tasks.D).toBe(false);

    // Second valid post-epoch render confirms PASS and the director latches Task D only now.
    const post2 = h.render();
    expect(post2!.generation).toBeGreaterThan(post!.generation);
    expect(post2!.state).toEqual(h.receiver.get());
    expect(post2!.confirmed.D.status).toBe("PASS");
    const snap = h.director.getSnapshot();
    expect(snap.tasks.D).toBe(true);
    expect(snap.taskStep).toBe("passed");
  });

  it("without beginTaskEpoch: results at or below the director floor are ignored", () => {
    const h = createIntegrationHarness();
    h.setEpochSupport(false);
    h.setAutoConfirm(false);
    // A second director on the same receiver and monitor, with an update channel the test controls,
    // so an update at or below its floor can be replayed (the real monitor never re-emits one).
    let deliver: ((u: TaskMonitorUpdate | null) => void) | null = null;
    let newest: TaskMonitorUpdate | null = null;
    const port: StoryPort = {
      ...h.port,
      getTaskResults: () => newest,
      onTaskResults(fn) {
        deliver = fn;
        return () => {
          deliver = null;
        };
      },
    };
    expect(port.beginTaskEpoch).toBeUndefined();
    const director = connectStoryDirector(port, {
      now: () => h.now,
      toAudioBuffer: (samples) => ({ length: samples.length, samples }) as unknown as AudioBuffer,
      createPrerender: (getState) => createFakePrerender(getState),
    });
    const inject = (u: TaskMonitorUpdate): void => {
      newest = u;
      deliver?.(u);
    };

    director.onEvent({ type: "prologue.completed" });
    h.receiver.set({ power: true, tuningKhz: 1080, rfBandwidthSetting: "medium" });
    director.onEvent({ type: "power.changed", on: true });
    director.onEvent({ type: "tuning.committed", frequencyKhz: 1080, locked: false });

    const first = h.render()!; // confirming
    const second = h.render()!; // confirmed PASS for the current settings
    expect(second.confirmed.B.status).toBe("PASS");
    inject(first); // the director has now seen `first.generation`

    // A new epoch (power off then on): the director floor rises to the newest generation it has seen.
    director.onEvent({ type: "power.changed", on: false });
    director.onEvent({ type: "power.changed", on: true });

    // A PASS update at the floor generation is ignored, as is one below it.
    inject({ ...second, generation: first.generation });
    expect(director.getSnapshot().tasks.B).toBe(false);
    inject({ ...second, generation: first.generation - 1 });
    expect(director.getSnapshot().tasks.B).toBe(false);
    expect(director.getSnapshot().continueAvailable).toBe(false);

    // Control: the real PASS update, above the floor with equal state, latches Task B.
    inject(second);
    expect(director.getSnapshot().tasks.B).toBe(true);
    director.dispose();
  });
});

describe("Task E passed, then an RC or LPF change", () => {
  // Phase 1 stabilization, part C. Legal values only: Tau in [20, 2000] us, cutoff in [1200, 6000] Hz
  // (src/receiver/state.ts). The harness fixtures do not depend on Tau or cutoff: whether a render passes
  // is chosen by the fixture of that render (`failingFixture`), not by the control value.

  /** wait beat, Task D passed, Continue, Task E passed (both with Valid PASSes). Continue is on offer. */
  async function reachEPassed(h: IntegrationHarness): Promise<void> {
    await reachWait(h);
    h.press("wait", "Begin calibration");
    h.confirm();
    expect(h.director.getSnapshot().tasks.D).toBe(true);
    h.press("wait", "Continue");
    h.press("wait", "Begin calibration");
    expect(h.engineeringTasks[h.engineeringTasks.length - 1]).toBe("E");
    h.confirm();
    const snap = h.director.getSnapshot();
    expect(snap.waitPhase).toBe("E");
    expect(snap.tasks.D).toBe(true);
    expect(snap.tasks.E).toBe(true);
    expect(snap.taskStep).toBe("passed");
    expect(snap.continueAvailable).toBe(true);
    expect(snap.continueBlockedReason).toBeNull();
  }

  const cases = [
    {
      name: "(a) detectorTauUs changed to another legal value",
      change: (h: IntegrationHarness): void => {
        const tau = h.receiver.get().detectorTauUs;
        h.player({ detectorTauUs: tau === 1000 ? 200 : 1000 });
      },
      failing: failingFixture("D"),
    },
    {
      name: "(b) audioLpfCutoffHz changed to another legal value",
      change: (h: IntegrationHarness): void => {
        const cutoff = h.receiver.get().audioLpfCutoffHz;
        h.player({ audioLpfCutoffHz: cutoff === 1500 ? 2400 : 1500 });
      },
      failing: failingFixture("E"),
    },
  ];

  for (const c of cases) {
    it(`${c.name}: Continue is hidden at once, a render at the new settings decides, a new Valid PASS restores it`, async () => {
      const h = createIntegrationHarness();
      await reachEPassed(h);
      const beforeSettings = { tau: h.receiver.get().detectorTauUs, cutoff: h.receiver.get().audioLpfCutoffHz };

      // Immediately after the change.
      c.change(h);
      const after = h.receiver.get();
      expect(after.detectorTauUs !== beforeSettings.tau || after.audioLpfCutoffHz !== beforeSettings.cutoff).toBe(true);
      let snap = h.director.getSnapshot();
      expect(snap.continueAvailable).toBe(false);
      expect(snap.continueBlockedReason).toBe("settings-changed");
      expect(snap.tasks.D).toBe(true);
      expect(snap.tasks.E).toBe(true);
      expect(snap.taskStep).toBe("active");

      // A Continue press is ignored.
      const contexts = h.engineeringTasks.length;
      const views = h.views.length;
      h.press("wait", "Continue");
      snap = h.director.getSnapshot();
      expect(snap.beat).toBe("wait");
      expect(snap.waitPhase).toBe("E");
      expect(snap.continueAvailable).toBe(false);
      expect(snap.tasks.D).toBe(true);
      expect(snap.tasks.E).toBe(true);
      expect(h.engineeringTasks.length).toBe(contexts);
      expect(h.views.length).toBe(views);

      // One render at the new settings. A failing fixture decides it (the previous render passed, so a
      // passing fixture would already complete the pair): not-passed, and still hidden.
      h.render(c.failing);
      snap = h.director.getSnapshot();
      expect(snap.continueAvailable).toBe(false);
      expect(snap.continueBlockedReason).toBe("not-passed");
      expect(snap.taskStep).toBe("active");
      expect(snap.tasks.D).toBe(true);
      expect(snap.tasks.E).toBe(true);
      h.press("wait", "Continue");
      expect(h.director.getSnapshot().waitPhase).toBe("E");

      // A passing render after the failing one is only the first of a pair: confirming.
      h.render();
      snap = h.director.getSnapshot();
      expect(snap.continueAvailable).toBe(false);
      expect(snap.continueBlockedReason).toBe("confirming");

      // The second consecutive passing render at the new settings is a new Valid PASS for D and E.
      h.render();
      snap = h.director.getSnapshot();
      expect(snap.continueAvailable).toBe(true);
      expect(snap.continueBlockedReason).toBeNull();
      expect(snap.taskStep).toBe("passed");
      expect(snap.tasks.D).toBe(true);
      expect(snap.tasks.E).toBe(true);

      h.press("wait", "Continue");
      snap = h.director.getSnapshot();
      expect(snap.beat).toBe("wait");
      expect(snap.waitPhase).toBe("companionship");
    });
  }
});
