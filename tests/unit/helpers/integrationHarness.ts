/**
 * Integration harness for the Story_Director with the REAL Task_Monitor (story-progression-p0, task 7.1).
 *
 * - Real `createTaskMonitor` and real `connectStoryDirector`.
 * - A port whose `beginTaskEpoch` calls `monitor.beginEpoch()` (switchable off with `setEpochSupport(false)`)
 *   and whose `setEngineeringTask` records the context (same receiver effect as Codex's bench).
 * - A confirmation re-render driver mimicking `src/service-bench/measurement-feed.ts`: after a
 *   `taskX.confirming` result for the active task with unchanged settings, another render is requested
 *   (`noteRequest`, then `ingest`) 180 ms later, with no player input. Any new request cancels it.
 * - Hand-built `RenderResult` fixtures with measured metric values on either side of the evaluator
 *   thresholds (style of `taskMonitor.test.ts`). They make no DSP claim.
 *
 * Time is fake: nothing here uses real timers. `advance(ms)` moves the clock, fires due re-renders and
 * delivers the host's 1 s `idle.tick` to the director.
 */
import {
  connectStoryDirector,
  createReceiverState,
  type ControlPatch,
  type MvpTaskId,
  type StoryAction,
  type StoryBeat,
  type StoryDirectorAdapter,
  type StoryDirectorEvent,
  type StoryDirectorOptions,
  type StoryGameEvent,
  type StoryPort,
  type StoryPresentation,
  type TaskMonitorUpdate,
} from "../../../src/receiver";
import type { DetectorMetrics, ReceptionMetrics, RenderResult } from "../../../src/receiver/dataInterface";
import { createTaskMonitor, type TaskMonitor } from "../../../src/receiver/taskMonitor";
import { createFakePrerender } from "./storyHarness";

/** Delay of the host's confirmation re-render (measurement-feed.ts). */
export const CONFIRM_RERENDER_MS = 180;

/** Metrics that pass every evaluator (measured-style numbers well inside the thresholds). */
export const GOOD_RECEPTION: ReceptionMetrics = {
  levelLossDb1000: 0.2,
  fidelity1700Db: -0.5,
  fidelityDeltaDb: -0.1,
  dirDb: 45,
  qualityDb: 26,
  whistleLevelDb: -45,
  hissReductionDb: 25,
  voiceLossDb1000: 0.1,
  voiceLossDb1700: 1.5,
};
export const GOOD_DETECTOR: DetectorMetrics = {
  rippleRaw: 0.8,
  trackingErrorRaw: 0.37,
  efficiency: 0.74,
  trackingErrorPost: 0.01,
  broadcastTrackingErrorPost: 0.05,
  broadcastEfficiency: 0.74,
  broadcastIncludesAudioLpf: true,
};

/** One value just on the failing side of a threshold for each task (same fixtures as taskMonitor.test.ts). */
export const FAILING_RECEPTION: Readonly<Record<MvpTaskId, Partial<ReceptionMetrics>>> = {
  B: { levelLossDb1000: 4 },
  C: { dirDb: 20 },
  D: {},
  E: { voiceLossDb1700: 4 },
};
export const FAILING_DETECTOR: Partial<DetectorMetrics> = { efficiency: 0.64 };

export interface Fixture {
  readonly reception?: Partial<ReceptionMetrics>;
  readonly detector?: Partial<DetectorMetrics> | null;
  readonly stale?: boolean;
}

/** Hand-built RenderResult holding only the fields the evaluators read. */
export function renderResult(generation: number, fixture: Fixture = {}): RenderResult {
  const { reception = {}, detector = {}, stale = false } = fixture;
  return {
    renderGeneration: generation,
    stale,
    receptionMetrics: { data: { ...GOOD_RECEPTION, ...reception }, tag: "measured", unit: "dB", axis: null },
    detectorMetrics:
      detector === null ? null : { data: { ...GOOD_DETECTOR, ...detector }, tag: "measured", unit: "ratio", axis: null },
  } as unknown as RenderResult;
}

/** Fixture that fails exactly the given tasks (reception and detector sides). */
export function failingFixture(...tasks: MvpTaskId[]): Fixture {
  let reception: Partial<ReceptionMetrics> = {};
  for (const t of tasks) reception = { ...reception, ...FAILING_RECEPTION[t] };
  return { reception, detector: tasks.includes("D") ? FAILING_DETECTOR : {} };
}

export interface IntegrationOptions {
  /** Initial receiver controls (for example `{ detectorTauUs: 200, audioLpfCutoffHz: 2000 }`). */
  receiver?: ControlPatch;
  /** Whether the port offers `beginTaskEpoch` (default true, calls `monitor.beginEpoch()`). */
  beginTaskEpoch?: boolean;
  director?: StoryDirectorOptions;
}

const JUDGED_KEYS = [
  "power",
  "tuningKhz",
  "rfBandwidthSetting",
  "serviceMode",
  "detectorMode",
  "detectorTauUs",
  "audioLpfCutoffHz",
] as const;

export function createIntegrationHarness(options: IntegrationOptions = {}) {
  const receiver = createReceiverState(options.receiver);
  const monitor: TaskMonitor = createTaskMonitor();
  const abort = new AbortController();
  const listeners = new Set<(u: TaskMonitorUpdate | null) => void>();
  const presentations: StoryPresentation[] = [];
  const events: StoryDirectorEvent[] = [];
  /** Every engineering context the director selected, in order. */
  const engineeringTasks: MvpTaskId[] = [];
  /** Every `goTo` view, in order. */
  const views: string[] = [];
  const epoch = { count: 0 };

  let clock = 0;
  let sinceIdleTick = 0;
  let generation = 0;
  let activeTask: MvpTaskId = "B";
  /** What the next render measures; replace per test or per call. */
  let fixtureFor: (state: ReturnType<typeof receiver.get>) => Fixture = () => ({});
  /** Pending confirmation re-render (one at most, like the feed). */
  let confirmation: { due: number; task: MvpTaskId; settings: ReturnType<typeof receiver.get> } | null = null;
  let autoConfirm = true;
  const renders: number[] = [];

  const same = (a: ReturnType<typeof receiver.get>, b: ReturnType<typeof receiver.get>): boolean =>
    JUDGED_KEYS.every((k) => a[k] === b[k]);

  monitor.subscribe((u) => {
    for (const fn of [...listeners]) fn(u);
  });

  const port: StoryPort = {
    signal: abort.signal,
    getReceiver: () => receiver.get(),
    getTaskResults: () => monitor.latest(),
    onTaskResults(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    setEngineeringTask(task) {
      engineeringTasks.push(task);
      activeTask = task;
      const service = task === "D" || task === "E";
      receiver.set({ serviceMode: service, detectorMode: service ? "rc" : receiver.get().detectorMode });
    },
    goTo(view) {
      views.push(view);
    },
    present(p) {
      presentations.push(p);
    },
    showCutscene: () => Promise.resolve("finished"),
    playCue: (request) => {
      cues.push(request);
      return Promise.resolve("playing");
    },
    stopCue() {},
    setGain() {},
  };
  const cues: Array<Parameters<StoryPort["playCue"]>[0]> = [];

  const epochSpy = (): void => {
    epoch.count++;
    monitor.beginEpoch();
  };
  const setEpochSupport = (on: boolean): void => {
    if (on) port.beginTaskEpoch = epochSpy;
    else delete port.beginTaskEpoch;
  };
  setEpochSupport(options.beginTaskEpoch !== false);

  const director: StoryDirectorAdapter = connectStoryDirector(port, {
    now: () => clock,
    toAudioBuffer: (samples) => ({ length: samples.length, samples }) as unknown as AudioBuffer,
    createPrerender: (getState) => createFakePrerender(getState),
    ...options.director,
  });
  director.subscribe((e) => events.push(e));

  const send = (event: StoryGameEvent): void => director.onEvent(event);

  /** Delivers an update (or `null`) to the director through the host update channel, bypassing the monitor. */
  const deliver = (update: TaskMonitorUpdate | null): void => {
    for (const fn of [...listeners]) fn(update);
  };

  /**
   * One render: request (`noteRequest`) then ingest of a hand-built result for the CURRENT settings.
   * `generation` defaults to a new one; pass it to replay a stale or old generation. Returns the update
   * (or null when the monitor ignored it). Cancels a pending confirmation like `request` in the feed.
   */
  function render(fixture?: Fixture, opts: { generation?: number; request?: boolean } = {}): TaskMonitorUpdate | null {
    confirmation = null;
    const state = { ...receiver.get() };
    const g = opts.generation ?? ++generation;
    if (opts.generation === undefined) generation = g;
    if (opts.request !== false) monitor.noteRequest(g, { state, broadcastIncludesAudioLpf: true });
    renders.push(g);
    const update = monitor.ingest(renderResult(g, fixture ?? fixtureFor(state)));
    if (update && autoConfirm) {
      const reasonKey = update.confirmed[activeTask].reasonKey;
      if (reasonKey === `task${activeTask}.confirming` && update.state && same(update.state, receiver.get())) {
        confirmation = { due: clock + CONFIRM_RERENDER_MS, task: activeTask, settings: { ...receiver.get() } };
      }
    }
    return update;
  }

  /** Requests a render without ingesting it (a render still in flight); returns its generation. */
  function requestOnly(): number {
    const g = ++generation;
    monitor.noteRequest(g, { state: { ...receiver.get() }, broadcastIncludesAudioLpf: true });
    return g;
  }

  /** Two consecutive renders for the current settings (a confirmed PASS if the fixtures pass). */
  function confirm(fixture?: Fixture): TaskMonitorUpdate | null {
    render(fixture);
    return render(fixture);
  }

  function fireConfirmation(): void {
    const c = confirmation;
    confirmation = null;
    if (!c) return;
    const current = receiver.get();
    if (current.power && same(current, c.settings) && activeTask === c.task) render();
  }

  return {
    receiver,
    monitor,
    port,
    director,
    presentations,
    events,
    engineeringTasks,
    views,
    cues,
    renders,
    abort,
    send,
    deliver,
    render,
    requestOnly,
    confirm,
    setEpochSupport,
    get epochCalls() {
      return epoch.count;
    },
    get now() {
      return clock;
    },
    get activeTask() {
      return activeTask;
    },
    get pendingConfirmation() {
      return confirmation !== null;
    },
    /** Chooses what each later render measures, from the settings it was requested with. */
    setFixture(fn: Fixture | ((state: ReturnType<typeof receiver.get>) => Fixture)): void {
      fixtureFor = typeof fn === "function" ? fn : () => fn;
    },
    /** Turns the automatic 180 ms confirmation re-render driver on or off (default on). */
    setAutoConfirm(on: boolean): void {
      autoConfirm = on;
      if (!on) confirmation = null;
    },
    /**
     * Fake time: runs `ms`, firing a due confirmation re-render at its exact time and the host's
     * 1 s `idle.tick` (with `now` already advanced). No player input is produced.
     */
    advance(ms: number): void {
      const end = clock + ms;
      while (clock < end) {
        const nextTick = clock + (1000 - sinceIdleTick);
        const nextConfirm = confirmation ? confirmation.due : Infinity;
        const next = Math.min(end, nextTick, Math.max(clock, nextConfirm));
        sinceIdleTick += next - clock;
        clock = next;
        if (confirmation && confirmation.due <= clock) fireConfirmation();
        if (sinceIdleTick >= 1000) {
          sinceIdleTick = 0;
          send({ type: "idle.tick", idleMs: 1000 });
        }
      }
    },
    /** Player control change plus the host events it causes (the only writer of controls). */
    player(patch: ControlPatch): void {
      const before = receiver.get();
      receiver.set(patch);
      const s = receiver.get();
      if (patch.power !== undefined && patch.power !== before.power) {
        if (!s.power) {
          // Power off: the data interface resets the shared monitor and publishes `null`.
          monitor.reset();
          confirmation = null;
          for (const fn of [...listeners]) fn(null);
        }
        send({ type: "power.changed", on: s.power });
      }
      if (patch.tuningKhz !== undefined && patch.tuningKhz !== before.tuningKhz) {
        send({ type: "tuning.changed", frequencyKhz: s.tuningKhz, strength: null, locked: false });
        send({ type: "tuning.committed", frequencyKhz: s.tuningKhz, locked: false });
      }
      if (patch.rfBandwidthSetting !== undefined) send({ type: "filter.changed", bandwidth: s.rfBandwidthSetting });
      if (patch.detectorTauUs !== undefined) send({ type: "detector.committed", tauUs: s.detectorTauUs });
      if (patch.audioLpfCutoffHz !== undefined) send({ type: "audioFilter.committed", cutoffHz: s.audioLpfCutoffHz });
    },
    /** `chapter.actionPressed` for the given beat (what the host returns for the action button). */
    press(beat: StoryBeat, action: StoryAction): void {
      send({ type: "chapter.actionPressed", beat, action });
    },
    lastPresentation(): StoryPresentation | undefined {
      return presentations[presentations.length - 1];
    },
    async settle(): Promise<void> {
      for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0));
    },
  };
}

export type IntegrationHarness = ReturnType<typeof createIntegrationHarness>;

/**
 * Plays the story from power on to the `wait` beat with real renders and no calibration input:
 * Task B (confirmed, held 2 s, Continue), greeting, notes and illustrations (auto-finished), naming,
 * `storm` (tape, cut, case, Task C confirmed, Continue). Any Tau or cutoff preset is left untouched.
 * Illustrations must be in the default auto mode (the integration port always finishes them).
 */
export async function reachWait(h: IntegrationHarness): Promise<void> {
  const expectState = (stage: string, want: (s: ReturnType<IntegrationHarness["director"]["getSnapshot"]>) => boolean): void => {
    const s = h.director.getSnapshot();
    if (want(s)) return;
    throw new Error(
      `reachWait: ${stage} failed. beat=${s.beat} taskStep=${s.taskStep} continueAvailable=${s.continueAvailable} ` +
        `continueBlockedReason=${s.continueBlockedReason} reading=${s.reading} tasks=${JSON.stringify(s.tasks)}`,
    );
  };

  h.send({ type: "prologue.completed" });
  h.player({ power: true });
  h.player({ tuningKhz: 1080, rfBandwidthSetting: "wide" });
  h.confirm();
  h.advance(2000);
  expectState("Task B pass + hold", (s) => s.beat === "static" && s.tasks.B && s.continueAvailable);
  h.press("static", "Continue");
  expectState("Continue to listener", (s) => s.beat === "listener");

  h.send({ type: "bobo.clicked", presence: "visible" });
  h.send({ type: "object.opened", id: "desk-note", side: "back" });
  h.send({ type: "object.closed", id: "desk-note" });
  await h.settle();
  expectState("listener naming", (s) => s.beat === "listener" && s.continueAvailable && !s.reading);
  h.press("listener", "Continue");
  expectState("Continue to storm", (s) => s.beat === "storm");

  // Task C must be latched BEFORE the tape's cut marker (otherwise the cut is "heard without C" and the
  // cassette case stays unavailable). enterStorm started a new epoch, so this pair is requested after it.
  h.player({ rfBandwidthSetting: "medium" });
  h.confirm();
  expectState("Task C pass", (s) => s.beat === "storm" && s.tasks.C && s.taskStep === "passed");

  h.press("storm", "Play the tape");
  await h.settle();
  const tape = [...h.cues].reverse().find((c) => c.cueId === "vo.nov3.signoff");
  if (!tape) throw new Error("reachWait: the tape cue was never requested after Play the tape");
  h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: tape.runId, marker: "cut" });
  await h.settle();
  expectState("tape cut with Task C latched", (s) => s.beat === "storm" && s.cassetteAvailable);

  h.send({ type: "object.opened", id: "cassette-case", side: "back" });
  h.send({ type: "object.closed", id: "cassette-case" });
  await h.settle();
  expectState("cassette case read", (s) => s.beat === "storm" && s.continueAvailable && !s.reading);

  h.press("storm", "Continue");
  expectState("Continue to wait", (s) => s.beat === "wait" && s.waitPhase === "D" && s.taskStep === "intro");
}
