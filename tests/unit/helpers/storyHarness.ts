/**
 * Test harness for the Story_Director: a fake of Codex's `GameSessionPort` (8ecf430) and a fast
 * fake pre-render. The fake port's `setEngineeringTask` mirrors Codex's `bench.setEngineeringTask`:
 * D and E select Service Mode and `detectorMode = "rc"`, B and C leave Service Mode and keep the
 * current `detectorMode`. It never touches any other control.
 */
import {
  connectStoryDirector,
  createReceiverState,
  finalBroadcastParamsOf,
  type ControlPatch,
  type FinalBroadcastPrerender,
  type FinalBroadcastResult,
  type FinalBroadcastState,
  type FinalBroadcastStatus,
  type MvpTaskId,
  type ReceiverStateData,
  type StoryCueRequest,
  type StoryCueStart,
  type StoryDirectorAdapter,
  type StoryDirectorEvent,
  type StoryDirectorOptions,
  type StoryGameEvent,
  type StoryPort,
  type StoryPresentation,
  type CutsceneId,
  type CutsceneOutcome,
  type CutsceneRequest,
  type StoryObjectId,
  type StoryAction,
  type StoryBeat,
  type TaskMonitorUpdate,
  type TaskResult,
} from "../../../src/receiver";

export type Status = "PASS" | "NOT_YET" | "confirming";

export interface PortCall {
  method: string;
  arg?: unknown;
}

export interface HarnessOptions {
  /** Outcome of every `playCue` (default "playing"; "interrupted" while power is off, as in Codex). */
  cueOutcome?: (request: StoryCueRequest) => StoryCueStart;
  /** Additive: when it returns true for a request, that `playCue` promise rejects (host failure). */
  cueRejects?: (request: StoryCueRequest) => boolean;
  /** Replace the host's engineering-task behaviour (mutant checks). */
  setEngineeringTask?: (receiver: ReturnType<typeof createReceiverState>, task: MvpTaskId) => void;
  director?: StoryDirectorOptions;
  /**
   * Illustration control. Default "auto": every `showCutscene` resolves "finished" at once. "manual":
   * every `showCutscene` stays pending until the test calls `settleCutscene` / `rejectCutscene`
   * (or never, to test a story that waits on an illustration). Switchable later with `setCutsceneMode`.
   */
  cutscenes?: "auto" | "manual";
  /**
   * Whether the port provides the optional `beginTaskEpoch` (default true). Pass false to test the
   * fallback path where only the director-side floor applies. Switchable later with `setEpochSupport`.
   */
  beginTaskEpoch?: boolean;
  /** Extra behaviour run inside the spy (for example `monitor.beginEpoch()` in integration tests). */
  onBeginTaskEpoch?: () => void;
}

function result(id: MvpTaskId, status: Status): TaskResult {
  if (status === "PASS") return { status: "PASS", reasonKey: "", metrics: {} };
  if (status === "confirming") return { status: "NOT_YET", reasonKey: `task${id}.confirming`, metrics: {} };
  return { status: "NOT_YET", reasonKey: `task${id}.unavailable`, metrics: {} };
}

export function createStoryHarness(options: HarnessOptions = {}) {
  const receiver = createReceiverState();
  const abort = new AbortController();
  let clock = 0;
  let generation = 0;
  let taskUpdate: TaskMonitorUpdate | null = null;
  const taskListeners = new Set<(u: TaskMonitorUpdate | null) => void>();
  const calls: PortCall[] = [];
  const presentations: StoryPresentation[] = [];
  const cutscenes: Array<{ request: CutsceneRequest; stormRunId?: string }> = [];
  // Manual illustration control: one entry per `showCutscene` call made while in manual mode.
  let cutsceneMode: "auto" | "manual" = options.cutscenes ?? "auto";
  const manualCutscenes: Array<{
    request: CutsceneRequest;
    stormRunId?: string;
    settled: boolean;
    resolve: (outcome: CutsceneOutcome) => void;
    reject: (reason?: unknown) => void;
  }> = [];
  const cues: StoryCueRequest[] = [];
  const cueStarts: Array<Promise<StoryCueStart>> = [];
  const prepared: AudioBuffer[] = [];
  const events: StoryDirectorEvent[] = [];

  const port: StoryPort = {
    signal: abort.signal,
    getReceiver: () => receiver.get(),
    getTaskResults: () => taskUpdate,
    onTaskResults(fn) {
      taskListeners.add(fn);
      return () => {
        taskListeners.delete(fn);
      };
    },
    setEngineeringTask(task) {
      calls.push({ method: "setEngineeringTask", arg: task });
      if (options.setEngineeringTask) return options.setEngineeringTask(receiver, task);
      const service = task === "D" || task === "E";
      receiver.set({ serviceMode: service, detectorMode: service ? "rc" : receiver.get().detectorMode });
    },
    goTo(view) {
      calls.push({ method: "goTo", arg: view });
    },
    present(p) {
      presentations.push(p);
    },
    showCutscene(request, stormRunId) {
      cutscenes.push({ request, stormRunId });
      if (cutsceneMode === "auto") return Promise.resolve("finished");
      return new Promise<CutsceneOutcome>((resolve, reject) => {
        manualCutscenes.push({ request, stormRunId, settled: false, resolve, reject });
      });
    },
    playCue(request) {
      cues.push(request);
      const start = (async (): Promise<StoryCueStart> => {
        if (!receiver.get().power) return "interrupted";
        if (options.cueRejects?.(request)) throw new Error(`playCue failed: ${request.cueId}`);
        if (request.cueId === "vo.nov4.signoff") {
          const ctl = new AbortController();
          try {
            prepared.push(await request.prepare(ctl.signal));
          } catch {
            return "unavailable";
          }
        }
        return options.cueOutcome ? options.cueOutcome(request) : "playing";
      })();
      cueStarts.push(start.catch((): StoryCueStart => "unavailable")); // keeps settle() from throwing
      return start;
    },
    stopCue(cueId) {
      calls.push({ method: "stopCue", arg: cueId });
    },
    setGain(cueId, gainDb) {
      calls.push({ method: "setGain", arg: [cueId, gainDb] });
    },
  };

  // Spy for the optional `StoryPort.beginTaskEpoch`. The member exists on the port only while enabled.
  const epoch = { count: 0 };
  const epochSpy = (): void => {
    epoch.count++;
    calls.push({ method: "beginTaskEpoch" });
    options.onBeginTaskEpoch?.();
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

  /** Latest unsettled manual illustration for `id` (the last one requested). */
  const pendingCutscene = (id: CutsceneId) =>
    [...manualCutscenes].reverse().find((c) => c.request.id === id && !c.settled);

  return {
    receiver,
    port,
    director,
    calls,
    /** Number of `beginTaskEpoch` calls seen by the spy. */
    get epochCalls() {
      return epoch.count;
    },
    /** Enables or disables the port's optional `beginTaskEpoch` (off = director-side floor only). */
    setEpochSupport,
    presentations,
    cutscenes,
    cues,
    prepared,
    events,
    abort,
    send,
    get now() {
      return clock;
    },
    /** Moves the clock and delivers the host's idle tick. */
    tick(ms: number, idleMs = ms): void {
      clock += ms;
      send({ type: "idle.tick", idleMs });
    },
    /** Player control change (the only writer of calibration controls) plus the host's event. */
    player(patch: ControlPatch): void {
      const before = receiver.get();
      receiver.set(patch);
      const s = receiver.get();
      if (patch.power !== undefined && patch.power !== before.power) send({ type: "power.changed", on: s.power });
      if (patch.tuningKhz !== undefined && patch.tuningKhz !== before.tuningKhz) {
        send({ type: "tuning.changed", frequencyKhz: s.tuningKhz, strength: null, locked: false });
        send({ type: "tuning.committed", frequencyKhz: s.tuningKhz, locked: false });
      }
      if (patch.rfBandwidthSetting !== undefined) send({ type: "filter.changed", bandwidth: s.rfBandwidthSetting });
      if (patch.detectorTauUs !== undefined) send({ type: "detector.committed", tauUs: s.detectorTauUs });
      if (patch.audioLpfCutoffHz !== undefined) send({ type: "audioFilter.committed", cutoffHz: s.audioLpfCutoffHz });
    },
    /**
     * Publishes a Task Monitor update (confirmed results) through `onTaskResults`. The update carries
     * `state` (a copy of the current harness receiver); pass `{ withState: false }` to omit it, or
     * `{ state }` to publish an explicit request snapshot that differs from the live receiver (the
     * director's own view of the receiver is left untouched).
     */
    tasks(
      statuses: Partial<Record<MvpTaskId, Status>>,
      opts: { withState?: boolean; state?: Readonly<ReceiverStateData> } = {},
    ): void {
      generation++;
      const confirmed = {
        B: result("B", statuses.B ?? "NOT_YET"),
        C: result("C", statuses.C ?? "NOT_YET"),
        D: result("D", statuses.D ?? "NOT_YET"),
        E: result("E", statuses.E ?? "NOT_YET"),
      };
      // `state` is a copy of the receiver at request time; `withState: false` builds an update without it.
      taskUpdate =
        opts.withState === false
          ? { generation, single: confirmed, confirmed }
          : { generation, single: confirmed, confirmed, state: { ...(opts.state ?? receiver.get()) } };
      for (const fn of [...taskListeners]) fn(taskUpdate);
    },
    /** Switches illustrations between auto-finish and manual control (affects later calls only). */
    setCutsceneMode(mode: "auto" | "manual"): void {
      cutsceneMode = mode;
    },
    /** Ids of manual illustrations that are still pending, in request order. */
    pendingCutscenes(): CutsceneId[] {
      return manualCutscenes.filter((c) => !c.settled).map((c) => c.request.id);
    },
    /**
     * Settles the latest pending manual illustration `id` with `finished`, `skipped` or `interrupted`.
     * Throws when none is pending so a test cannot silently settle nothing. Awaits microtasks after.
     */
    async settleCutscene(id: CutsceneId, outcome: CutsceneOutcome = "finished"): Promise<void> {
      const c = pendingCutscene(id);
      if (!c) throw new Error(`no pending manual illustration ${id}`);
      c.settled = true;
      c.resolve(outcome);
      await new Promise((r) => setTimeout(r, 0));
    },
    /** Rejects the latest pending manual illustration `id`. */
    async rejectCutscene(id: CutsceneId, reason: unknown = new Error("cutscene failed")): Promise<void> {
      const c = pendingCutscene(id);
      if (!c) throw new Error(`no pending manual illustration ${id}`);
      c.settled = true;
      c.reject(reason);
      await new Promise((r) => setTimeout(r, 0));
    },
    /** Emits `object.opened` (what a host sends when a reader opens). */
    openObject(id: StoryObjectId, side?: "front" | "back", page?: string): void {
      send({ type: "object.opened", id, ...(side ? { side } : {}), ...(page ? { page } : {}) });
    },
    /** Emits `object.closed` (only meaningful with `director: { trackReaders: true }`). */
    closeObject(id: StoryObjectId): void {
      send({ type: "object.closed", id });
    },
    lastPresentation(): StoryPresentation | undefined {
      return presentations[presentations.length - 1];
    },
    lastCue(cueId: string): StoryCueRequest | undefined {
      return [...cues].reverse().find((c) => c.cueId === cueId);
    },
    async settle(): Promise<void> {
      for (let i = 0; i < 6; i++) {
        await Promise.all(cueStarts);
        await new Promise((r) => setTimeout(r, 0));
      }
    },
  };
}

export type StoryHarness = ReturnType<typeof createStoryHarness>;

/** Fast stand-in for `createFinalBroadcastPrerender`: no DSP, same status, stale and cancel rules. */
export function createFakePrerender(
  getState: () => Readonly<FinalBroadcastState>,
  messageSource = "test signal (fake pre-render)",
): FinalBroadcastPrerender & { renders: number } {
  let status: FinalBroadcastStatus = "idle";
  let result: FinalBroadcastResult | null = null;
  let promise: Promise<FinalBroadcastResult | null> | null = null;
  let run = 0;
  const listeners = new Set<(s: FinalBroadcastStatus) => void>();
  const set = (s: FinalBroadcastStatus): void => {
    status = s;
    for (const fn of [...listeners]) fn(s);
  };
  const self = {
    renders: 0,
    status: () => status,
    start(): Promise<FinalBroadcastResult | null> {
      if (promise && (status === "loading" || status === "ready")) return promise;
      return begin();
    },
    ready(): Promise<FinalBroadcastResult | null> {
      return self.start();
    },
    restart(): Promise<FinalBroadcastResult | null> {
      self.cancel();
      return begin();
    },
    cancel(): void {
      run++;
      promise = null;
      result = null;
      if (status === "loading" || status === "ready") set("cancelled");
    },
    result: () => (status === "ready" ? result : null),
    isStale(): boolean {
      if (status !== "ready" || result === null) return false;
      const s = getState();
      if (!s.power) return true;
      const p = finalBroadcastParamsOf(s);
      return (
        p.tuningKhz !== result.params.tuningKhz ||
        p.rfBandwidthSetting !== result.params.rfBandwidthSetting ||
        p.detectorTauUs !== result.params.detectorTauUs ||
        p.audioLpfCutoffHz !== result.params.audioLpfCutoffHz
      );
    },
    error: () => null,
    subscribe(fn: (s: FinalBroadcastStatus) => void) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
  function begin(): Promise<FinalBroadcastResult | null> {
    const id = ++run;
    set("loading");
    promise = (async () => {
      await new Promise((r) => setTimeout(r, 0));
      if (id !== run) throw new Error("cancelled");
      const s = getState();
      self.renders++;
      const r: FinalBroadcastResult | null = s.power
        ? {
            samples: new Float32Array(480),
            sampleRate: 48000,
            lengthSamples: 480,
            durationS: 0.01,
            label: "AM pipeline render",
            inputLabel: "pre-recorded audio",
            messageSource,
            params: finalBroadcastParamsOf(s),
            renderMs: 0,
          }
        : null;
      result = r;
      set("ready");
      return r;
    })();
    promise.catch(() => undefined);
    return promise;
  }
  return self;
}

/** Resolves an illustration: settles it when the harness holds it (manual mode), else lets auto mode finish. */
async function resolveIllustration(h: StoryHarness, id: CutsceneId): Promise<void> {
  if (h.pendingCutscenes().includes(id)) await h.settleCutscene(id, "finished");
  else await h.settle();
}

/** Publishes a confirming update, then a PASS for the same settings (two valid renders). */
function passTasks(h: StoryHarness, statuses: Partial<Record<MvpTaskId, Status>>): void {
  const confirming: Partial<Record<MvpTaskId, Status>> = {};
  for (const id of Object.keys(statuses) as MvpTaskId[]) confirming[id] = "confirming";
  h.tasks(confirming);
  h.tasks(statuses);
}

/**
 * Drives a harness from power on to the end of `ending` along the intended story (story-progression-p0):
 * Continue after B (held 2 s), the listener readers and illustrations, `Play the tape`, the cassette
 * case, `Begin calibration` / `Continue` for D and E, the hidden companionship wait, then the farewell.
 * Works with illustrations in "auto" or "manual" mode and with or without `trackReaders`.
 */
export async function playThrough(h: StoryHarness, stopAt?: "farewell" | "ending"): Promise<void> {
  const press = (beat: StoryBeat, action: StoryAction): void => h.send({ type: "chapter.actionPressed", beat, action });

  // Prologue and `static` (Task B).
  h.send({ type: "prologue.completed" });
  h.player({ power: true });
  h.player({ tuningKhz: 1080, rfBandwidthSetting: "wide" });
  passTasks(h, { B: "PASS" });
  h.tick(1000);
  h.tick(1000);
  press("static", "Continue");

  // `listener`: greet, photo back, ill1, naming, ill2.
  h.send({ type: "bobo.clicked", presence: "visible" });
  h.openObject("desk-note", "back");
  h.closeObject("desk-note");
  await resolveIllustration(h, "ill1");
  await resolveIllustration(h, "ill2");
  press("listener", "Continue");

  // `storm` (Task C): the tape runs to the cut with C latched, then the cassette case back and ill4.
  h.player({ rfBandwidthSetting: "medium" });
  press("storm", "Play the tape");
  passTasks(h, { C: "PASS" });
  await h.settle();
  const tape = h.lastCue("vo.nov3.signoff")!;
  h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: tape.runId, marker: "cut" });
  h.openObject("cassette-case", "back");
  h.closeObject("cassette-case");
  await resolveIllustration(h, "ill4");
  press("storm", "Continue"); // start a fresh C epoch after the memory
  passTasks(h, { C: "PASS" });
  press("storm", "Continue");

  // `wait`: Task D, then Task E, each started by Begin calibration and ended by Continue.
  press("wait", "Begin calibration");
  h.player({ detectorTauUs: 200 });
  passTasks(h, { D: "PASS" });
  press("wait", "Continue");
  press("wait", "Begin calibration");
  h.player({ audioLpfCutoffHz: 2000 });
  passTasks(h, { D: "PASS", E: "PASS" });
  press("wait", "Continue");

  // Hidden companionship wait: 12 s of tuned time; ill5 opens at about 9 s and pauses the clock.
  for (let i = 0; i < 12; i++) {
    h.tick(1000);
    if (h.pendingCutscenes().includes("ill5")) await h.settleCutscene("ill5", "finished");
  }
  await h.settle();
  for (let i = 0; i < 3 && !h.director.getSnapshot().companionshipComplete; i++) {
    h.tick(1000);
    await h.settle();
  }
  if (stopAt === "farewell") return;
  const nov4 = h.lastCue("vo.nov4.signoff")!;
  h.send({ type: "cue.ended", cueId: "vo.nov4.signoff", runId: nov4.runId });
  h.tick(1800);
  press("farewell", "Continue");
  press("farewell", "Continue");
}
