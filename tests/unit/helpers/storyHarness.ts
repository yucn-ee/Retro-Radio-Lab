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
  type StoryCueRequest,
  type StoryCueStart,
  type StoryDirectorAdapter,
  type StoryDirectorEvent,
  type StoryDirectorOptions,
  type StoryGameEvent,
  type StoryPort,
  type StoryPresentation,
  type CutsceneRequest,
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
  /** Replace the host's engineering-task behaviour (mutant checks). */
  setEngineeringTask?: (receiver: ReturnType<typeof createReceiverState>, task: MvpTaskId) => void;
  director?: StoryDirectorOptions;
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
      return Promise.resolve("finished");
    },
    playCue(request) {
      cues.push(request);
      const start = (async (): Promise<StoryCueStart> => {
        if (!receiver.get().power) return "interrupted";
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
      cueStarts.push(start);
      return start;
    },
    stopCue(cueId) {
      calls.push({ method: "stopCue", arg: cueId });
    },
    setGain(cueId, gainDb) {
      calls.push({ method: "setGain", arg: [cueId, gainDb] });
    },
  };

  const director: StoryDirectorAdapter = connectStoryDirector(port, {
    now: () => clock,
    toAudioBuffer: (samples) => ({ length: samples.length, samples }) as unknown as AudioBuffer,
    createPrerender: (getState) => createFakePrerender(getState),
    ...options.director,
  });
  director.subscribe((e) => events.push(e));

  const send = (event: StoryGameEvent): void => director.onEvent(event);

  return {
    receiver,
    port,
    director,
    calls,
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
    /** Publishes a Task Monitor update (confirmed results) through `onTaskResults`. */
    tasks(statuses: Partial<Record<MvpTaskId, Status>>): void {
      generation++;
      const confirmed = {
        B: result("B", statuses.B ?? "NOT_YET"),
        C: result("C", statuses.C ?? "NOT_YET"),
        D: result("D", statuses.D ?? "NOT_YET"),
        E: result("E", statuses.E ?? "NOT_YET"),
      };
      taskUpdate = { generation, single: confirmed, confirmed };
      for (const fn of [...taskListeners]) fn(taskUpdate);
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

/** Drives a harness from power on to the end of `ending` along the intended story. */
export async function playThrough(h: StoryHarness, stopAt?: "farewell" | "ending"): Promise<void> {
  h.send({ type: "prologue.completed" });
  h.player({ power: true });
  h.player({ tuningKhz: 1080, rfBandwidthSetting: "wide" });
  h.tasks({ B: "confirming" });
  h.tasks({ B: "PASS" });
  h.tick(1000);
  h.tick(1000);
  h.send({ type: "bobo.clicked", presence: "visible" });
  h.send({ type: "object.opened", id: "desk-note", side: "back" });
  h.send({ type: "chapter.actionPressed", beat: "listener", action: "Play the tape" });
  h.player({ rfBandwidthSetting: "medium" });
  h.tasks({ B: "PASS", C: "PASS" });
  await h.settle();
  const tape = h.lastCue("vo.nov3.signoff")!;
  h.send({ type: "cue.marker", cueId: "vo.nov3.signoff", runId: tape.runId, marker: "cut" });
  h.send({ type: "cue.ended", cueId: "vo.nov3.signoff", runId: tape.runId });
  h.send({ type: "object.opened", id: "cassette-case", side: "back" });
  h.player({ detectorTauUs: 200 });
  h.tasks({ D: "PASS" });
  h.player({ audioLpfCutoffHz: 2000 });
  h.tasks({ D: "PASS", E: "PASS" });
  for (let i = 0; i < 12; i++) h.tick(1000);
  await h.settle();
  if (stopAt === "farewell") return;
  const nov4 = h.lastCue("vo.nov4.signoff")!;
  h.send({ type: "cue.ended", cueId: "vo.nov4.signoff", runId: nov4.runId });
  h.send({ type: "chapter.actionPressed", beat: "farewell", action: "Stay with Bobo" });
}
