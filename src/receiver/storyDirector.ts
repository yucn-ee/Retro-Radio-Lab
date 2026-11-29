/**
 * Story_Director (task 19.1; Req 13.4-13.7, 10.3, 21.2, 21.5, 21.6).
 *
 * The seven-beat story state machine of the competition MVP (Tasks B to E, no Task A), independent of
 * the UI. Pure TypeScript: no DOM, no Web Audio at module load, no import from `src/game-preview/*`
 * or `src/game-host/*`. It talks to the game only through a port whose shape matches Codex's
 * `GameSessionPort` (`src/game-host/contracts.ts` on `codex/p1-receiver-integration`, 8ecf430), so
 * Codex connects it with `mountGameHost((port) => connectStoryDirector(port))`.
 *
 * Rules it enforces:
 * - Beats: intro -> static -> listener -> storm -> wait -> farewell -> ending. No beat is added.
 * - A task counts only from `port.onTaskResults` updates whose `confirmed[task].status` is "PASS" (the
 *   Task Monitor's two-consecutive-render result), and only while the beat waits for that task
 *   (`static` B, `storm` C, `wait` D then E). A PASS is latched; nothing ever synthesises one.
 * - It never writes a receiver control. Its only receiver-side call is `port.setEngineeringTask`,
 *   which selects the measurement context (Service Mode for D and E; `detectorMode` "rc" from Task D
 *   on, latched by the host). Tuning, RF setting, Tau, cutoff, volume and antenna angle stay the
 *   player's (Property 22, no-silent-reset part).
 * - The companionship wait (about 12 s of accumulated tuned time after D and E) is never shown as a
 *   number. Time is taken from `now()` at each event; the host's 1 s `idle.tick` keeps it moving.
 * - `farewell` unlocks only when B, C, D and E are latched AND the companionship wait is complete.
 *   The Nov. 4 sign-off is the Task 16 pre-render of the live calibrated chain (never a file).
 * - Home (`ill6`) is shown only in `ending`, on power off or 20 s idle.
 */
import type { TaskResult } from "./dataInterface";
import {
  FINAL_BROADCAST_STAND_IN_SOURCE,
  createFinalBroadcastPrerender,
  type FinalBroadcastPrerender,
  type FinalBroadcastState,
  type FinalBroadcastStatus,
} from "./finalBroadcast";
import { toAudioBuffer as defaultToAudioBuffer } from "./renderPipeline";
import type { ReceiverStateData, RfBandwidthSetting } from "./state";
import { BEAT_TASK_GATES, MVP_TASK_IDS, type MvpTaskId, type TaskMonitorUpdate } from "./taskMonitor";
import { mapDialToScaled } from "./tuningMapper";

// ---------------------------------------------------------------------------------------------
// Port types (structurally identical to Codex's game-host contracts at 8ecf430)
// ---------------------------------------------------------------------------------------------

export type StoryBeat = "intro" | "static" | "listener" | "storm" | "wait" | "farewell" | "ending";
export const STORY_BEATS: ReadonlyArray<StoryBeat> = Object.freeze([
  "intro", "static", "listener", "storm", "wait", "farewell", "ending",
] as const);
export type StoryView = "workshop" | "radio" | "analyzer";
export type StoryAction = "Play the tape" | "Stay with Bobo" | "Play again";
export type BoboPresence = "hidden" | "faint" | "visible";
export type BoboPose = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type BroadcastCue = "vo.nov3.signoff" | "vo.nov4.signoff";
export type StoryCueId = BroadcastCue | "music.storybook" | "amb.rain.loop" | "sfx.tape.click";
export type StoryCueStart = "playing" | "unavailable" | "interrupted";
export type CutsceneId = "ill1" | "ill2" | "ill3" | "ill4" | "ill5" | "ill6";
export type CutsceneOutcome = "finished" | "skipped" | "interrupted";
export type CutsceneRequest = Readonly<{ id: CutsceneId; captionId: string; mode?: "storm-cut" }>;

export type StoryGameEvent =
  | { type: "prologue.completed" }
  | { type: "power.changed"; on: boolean }
  | { type: "tuning.changed"; frequencyKhz: number; strength: number | null; locked: boolean }
  | { type: "tuning.committed"; frequencyKhz: number; locked: boolean }
  | { type: "filter.changed"; bandwidth: RfBandwidthSetting }
  | { type: "detector.committed"; tauUs: number }
  | { type: "audioFilter.committed"; cutoffHz: number }
  | { type: "view.changed"; view: StoryView }
  | { type: "object.opened"; id: "desk-note" | "cassette-case" | "notebook"; side?: "front" | "back"; page?: string }
  | { type: "bobo.clicked"; presence: BoboPresence }
  | { type: "chapter.actionPressed"; beat: StoryBeat; action: StoryAction }
  | { type: "transcript.opened" | "transcript.completed"; cueId: BroadcastCue }
  | { type: "cue.marker"; cueId: StoryCueId; runId: string; marker: "cut" }
  | { type: "cue.ended"; cueId: StoryCueId; runId: string }
  | { type: "cue.unavailable"; cueId: StoryCueId; runId: string }
  | { type: "idle.tick"; idleMs: number };

export type StoryPresentation = {
  beat: StoryBeat;
  title: string;
  objective?: string;
  line?: string;
  speaker?: string;
  action?: StoryAction;
  transcript?: BroadcastCue;
  cassetteAvailable?: boolean;
  bobo?: { presence: BoboPresence; pose: BoboPose };
};

export type StoryCueRequest =
  | { cueId: Exclude<StoryCueId, "vo.nov4.signoff">; runId: string }
  | { cueId: "vo.nov4.signoff"; runId: string; prepare(signal: AbortSignal): Promise<AudioBuffer> };

/** The part of Codex's `GameSessionPort` the director uses. */
export interface StoryPort {
  readonly signal: AbortSignal;
  getReceiver(): Readonly<ReceiverStateData>;
  getTaskResults(): TaskMonitorUpdate | null;
  onTaskResults(listener: (update: TaskMonitorUpdate | null) => void): () => void;
  setEngineeringTask(task: MvpTaskId): void;
  goTo(view: StoryView): void;
  present(story: StoryPresentation): void;
  showCutscene(request: CutsceneRequest, stormRunId?: string): Promise<CutsceneOutcome>;
  playCue(request: StoryCueRequest): Promise<StoryCueStart>;
  stopCue(cueId: StoryCueId): void;
  setGain(cueId: StoryCueId, gainDb: number): void;
}

// ---------------------------------------------------------------------------------------------
// Story data (ids aligned with Codex: six scenes in `src/storybook/scenes.ts`, eleven notebook
// pages in `src/service-bench/notebook-pages.ts`)
// ---------------------------------------------------------------------------------------------

/** Notebook page ids of Codex's notebook (11 pages; no antenna page in the MVP). */
export type NotebookPageId =
  | "receiver-architecture"
  | "using-the-service-analyzer"
  | "signal-and-noise"
  | "frequency-tuning"
  | "carrier-and-sidebands"
  | "rf-filtering"
  | "bandwidth-and-sound-quality"
  | "envelope-detection"
  | "rc-time-constant"
  | "audio-low-pass-filtering"
  | "engineers-reference";

/** When each page unlocks (gameplay-flow §7, Task A rows mapped onto Task B / `static`). */
export const NOTEBOOK_UNLOCKS: Readonly<Record<NotebookPageId, string>> = Object.freeze({
  "receiver-architecture": "intro complete (radio on)",
  "using-the-service-analyzer": "first time the analyzer view opens",
  "signal-and-noise": "static entered",
  "frequency-tuning": "static entered (Task B started)",
  "carrier-and-sidebands": "Task B confirmed PASS",
  "rf-filtering": "storm entered (Task C started)",
  "bandwidth-and-sound-quality": "Task C confirmed PASS",
  "envelope-detection": "Task D started",
  "rc-time-constant": "Task D started",
  "audio-low-pass-filtering": "Task E started",
  "engineers-reference": "ending entered",
});

/** Where each of the six illustrations is requested (story-rewrite §9). */
export const CUTSCENE_TRIGGERS: Readonly<Record<CutsceneId, string>> = Object.freeze({
  ill1: "listener: after the desk note photo (back) is viewed",
  ill2: "listener: at the naming, before Play the tape",
  ill3: "storm: on Play the tape (stormRunId = tape run); storm-cut at the tape's cut marker",
  ill4: "storm: after the cassette case back is read",
  ill5: "wait: at about 9 s of the companionship wait (record click)",
  ill6: "ending: on power off or 20 s idle (Home)",
});

const TITLES: Readonly<Record<StoryBeat, string>> = {
  intro: "The last repair",
  static: "Something in the static",
  listener: "A little listener",
  storm: "The storm night",
  wait: "Stay tuned",
  farewell: "One more good night",
  ending: "A place to stay",
};

interface Line {
  readonly speaker?: string;
  readonly text: string;
}
const YOU = "You";
const BOBO = "Bobo";
const HOST = "Moonlight Radio";

/** Lines from `story-rewrite.md` §6 (Task A lines removed). */
export const STORY_LINES = Object.freeze({
  introEntry: { text: "Granddad's workshop. It still smells of solder and dust." },
  introPowerOn: { speaker: YOU, text: "It works. He must have finished it." },
  staticEntry: { text: "Static, wall to wall." },
  staticTuned: { speaker: HOST, text: "...Moonlight Radio, ten-eighty on your dial... keeping you company until midnight." },
  staticBobo: { text: "Something small is sitting beside the speaker. It wasn't there a second ago." },
  staticLost: { text: "When the voice slips away, so does the cat." },
  staticWhistle: { speaker: YOU, text: "Just a whistle. Some kind of test tone, right next door." },
  staticTaskB: { speaker: YOU, text: "The bench scope shows where the carrier sits. Line the filter up with it." },
  listenerEntry: { speaker: YOU, text: "You're not a cat. Not exactly." },
  listenerGreet1: { speaker: BOBO, text: "The cat flinches, then sniffs your hand. Your fingers feel cold where its nose was." },
  listenerGreet2: { speaker: BOBO, text: "It blinks at you, slowly. In cat, that's a yes." },
  listenerPhoto: { speaker: YOU, text: "Same white patch over one eye. Same radio." },
  listenerLost: { speaker: BOBO, text: "The cat flickers. It only stays while the station plays." },
  listenerNaming: { speaker: YOU, text: "...Bobo. Is that all right? That voice is on Granddad's tape. Let's hear the rest." },
  stormRig: { text: "SELECTIVITY RIG. CH1: TAPE -> 1080. CH2: TONE -> 1090. If a set can't tell them apart, it isn't fixed." },
  stormCut: { speaker: YOU, text: "The storm took the station off the air. Right before the good night." },
  stormAgain: { speaker: YOU, text: "Again. I missed the end." },
  stormTaskC: { speaker: YOU, text: "The whistle is gone and she's still there." },
  stormCase: { speaker: YOU, text: "It never heard the end." },
  waitEntry: { text: "SERVICE. Steady test tone in place of the tape. Set the detector by it, then trim the hiss." },
  waitTaskD: { speaker: YOU, text: "That's the one. The shape holds and the level is good." },
  waitTaskE: { speaker: YOU, text: "Clear enough. The tape should sound like this." },
  waitAway: { speaker: BOBO, text: "Bobo's ears turn toward the dial, then back to you." },
  wait5s: { speaker: YOU, text: "...You think there's more?" },
  wait9s: { text: "Under the hiss, a click. The deck is recording again." },
  farewellLoading: { text: "The deck rewinds to the second recording." },
  farewellPlaying: { speaker: HOST, text: "Good evening. Or good morning, depending on where you are. This is Moonlight Radio, ten-eighty." },
  farewellUnavailable: { text: "The recording will not play. Read the transcript to hear what she said." },
  farewellDone: { speaker: YOU, text: "She was talking to everyone. Tonight it's just for you." },
  endingEntry: { speaker: YOU, text: "You heard it. You can go, if you want." },
  endingHome: { speaker: YOU, text: "Okay. You can stay. I'll leave the lamp on." },
} satisfies Record<string, Line>);

const OBJECTIVES: Readonly<Record<StoryBeat, string>> = {
  intro: "Switch the radio on.",
  static: "Turn the dial slowly and watch the needle.",
  listener: "Get to know your visitor.",
  storm: "Listen to Granddad's tape.",
  wait: "Set the detector by the test tone.",
  farewell: "Listen.",
  ending: "Switch the radio off.",
};

// ---------------------------------------------------------------------------------------------
// Timing constants (gameplay-flow §5)
// ---------------------------------------------------------------------------------------------

/** `static`: station held tuned with Bobo visible, ms. */
export const STATIC_HOLD_MS = 2000;
/** `wait`: accumulated tuned companionship time, ms (never displayed). */
export const COMPANIONSHIP_MS = 12000;
export const COMPANIONSHIP_LINE_1_MS = 5000;
export const COMPANIONSHIP_LINE_2_MS = 9000;
/** `ending`: idle time that ends the story instead of a power off, ms. */
export const ENDING_IDLE_MS = 20000;
/** `storm`: when the Nov. 3 cue is unavailable, the cut is assumed after the sign-off length, ms. */
export const NOV3_FALLBACK_CUT_MS = 20000;
/** `farewell`: playback gain while the station is not tuned (voice ducked, not restarted). */
export const FAREWELL_DUCK_DB = -18;

// ---------------------------------------------------------------------------------------------
// Public snapshot and events
// ---------------------------------------------------------------------------------------------

export type WaitPhase = "D" | "E" | "companionship" | "complete";
export type FarewellPhase = "idle" | "preparing" | "playing" | "unavailable" | "complete";

export interface StoryDirectorSnapshot {
  readonly beat: StoryBeat;
  /** Latched confirmed PASS per MVP task (never set without a confirmed PASS from the Task Monitor). */
  readonly tasks: Readonly<Record<MvpTaskId, boolean>>;
  readonly waitPhase: WaitPhase | null;
  /** True once the hidden companionship time is complete. Never shown as a number. */
  readonly companionshipComplete: boolean;
  readonly farewellUnlocked: boolean;
  readonly farewellPhase: FarewellPhase;
  /** Pre-render status of the Nov. 4 broadcast (`idle` before it is first started). */
  readonly broadcastStatus: FinalBroadcastStatus;
  /** `messageSource` of the last broadcast render, or `null`. */
  readonly broadcastMessageSource: string | null;
  /** True while the broadcast message is the stand-in test clip: not final broadcast material. */
  readonly broadcastIsStandIn: boolean;
  readonly homeShown: boolean;
  readonly notebookUnlocked: ReadonlyArray<NotebookPageId>;
}

export type StoryDirectorEvent =
  | { type: "beat.entered"; beat: StoryBeat }
  | { type: "task.latched"; task: MvpTaskId; result: TaskResult }
  | { type: "notebook.unlocked"; page: NotebookPageId }
  | { type: "cutscene.requested"; request: CutsceneRequest }
  | { type: "broadcast.status"; status: FinalBroadcastStatus; phase: FarewellPhase }
  | { type: "home.shown" };

export interface StoryDirectorOptions {
  /** Monotonic clock, ms. Default `performance.now()` (or `Date.now()`). */
  now?: () => number;
  /** Pre-render factory. Default `createFinalBroadcastPrerender(getState, { loadMessage, messageSource })`. */
  createPrerender?: (getState: () => Readonly<FinalBroadcastState>) => FinalBroadcastPrerender;
  /** Final audio loader (|x| <= 1, 48 kHz). Default: the stand-in clip of `finalBroadcast.ts`. */
  loadMessage?: () => Promise<Float32Array>;
  /** Name of `loadMessage`'s material, recorded in the broadcast result. */
  messageSource?: string;
  /** Samples to an AudioBuffer for playback. Default `toAudioBuffer` (browser). */
  toAudioBuffer?: (samples: Float32Array) => AudioBuffer;
}

/** What `mountGameHost` expects back (Codex `DirectorAdapter`), plus the director's own state API. */
export interface StoryDirectorAdapter {
  onEvent(event: StoryGameEvent): void;
  getTaskResult(task: MvpTaskId): TaskResult | undefined;
  dispose(): void;
  getSnapshot(): StoryDirectorSnapshot;
  subscribe(listener: (event: StoryDirectorEvent, snapshot: StoryDirectorSnapshot) => void): () => void;
}

// ---------------------------------------------------------------------------------------------
// Director
// ---------------------------------------------------------------------------------------------

const defaultNow = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

function noTasks(): Record<MvpTaskId, boolean> {
  return { B: false, C: false, D: false, E: false };
}

export function connectStoryDirector(port: StoryPort, options: StoryDirectorOptions = {}): StoryDirectorAdapter {
  const now = options.now ?? defaultNow;
  const toBuffer = options.toAudioBuffer ?? defaultToAudioBuffer;
  const listeners = new Set<(event: StoryDirectorEvent, snapshot: StoryDirectorSnapshot) => void>();

  let disposed = false;
  let begun = false;
  let beat: StoryBeat = "intro";
  const tasks = noTasks();
  let line: Line = STORY_LINES.introEntry;
  let lastNow = now();
  let tuned = false;
  let power = false;
  const notebook: NotebookPageId[] = [];
  const cutscenesShown = new Set<CutsceneId>();

  // static
  let heldMs = 0;
  let boboSeen = false;
  // listener
  let greetings = 0;
  let photoViewed = false;
  let named = false;
  // storm
  let tapeRun: { runId: string; startedAt: number; unavailable: boolean; cut: boolean } | null = null;
  let tapeCount = 0;
  let cutReached = false;
  let cutHeardWithC = false;
  let caseBackRead = false;
  // wait
  let waitPhase: WaitPhase | null = null;
  let companionMs = 0;
  let line5 = false;
  let line9 = false;
  // farewell
  let prerender: FinalBroadcastPrerender | null = null;
  let broadcastRun: string | null = null;
  let broadcastCount = 0;
  let farewellPhase: FarewellPhase = "idle";
  let broadcastSource: string | null = null;
  let unsubscribePrerender: (() => void) | null = null;
  // ending
  let homeShown = false;

  const snapshot = (): StoryDirectorSnapshot => ({
    beat,
    tasks: { ...tasks },
    waitPhase,
    companionshipComplete: waitPhase === "complete",
    farewellUnlocked: allTasks() && waitPhase === "complete",
    farewellPhase,
    broadcastStatus: prerender ? prerender.status() : "idle",
    broadcastMessageSource: broadcastSource,
    broadcastIsStandIn: broadcastSource === FINAL_BROADCAST_STAND_IN_SOURCE,
    homeShown,
    notebookUnlocked: [...notebook],
  });

  const emit = (event: StoryDirectorEvent): void => {
    const s = snapshot();
    for (const fn of [...listeners]) {
      try {
        fn(event, s);
      } catch {
        // Isolated on purpose.
      }
    }
  };

  const allTasks = (): boolean => MVP_TASK_IDS.every((t) => tasks[t]);

  function readTuned(): void {
    const s = port.getReceiver();
    power = s.power;
    tuned = s.power && mapDialToScaled(s.tuningKhz).stationId === "A";
  }

  /** Accumulates hidden time for the interval since the last event, using the tuned state of that interval. */
  function advanceClock(): void {
    const t = now();
    const dt = Math.max(0, t - lastNow);
    lastNow = t;
    if (!tuned) return;
    if (beat === "static") heldMs += dt;
    if (beat === "wait" && waitPhase === "companionship") companionMs += dt;
  }

  function unlock(page: NotebookPageId): void {
    if (notebook.includes(page)) return;
    notebook.push(page);
    emit({ type: "notebook.unlocked", page });
  }

  function say(next: Line): void {
    line = next;
  }

  function bobo(): { presence: BoboPresence; pose: BoboPose } {
    if (beat === "ending" && homeShown) return { presence: "visible", pose: 6 };
    if (beat === "intro") return { presence: "hidden", pose: 1 };
    if (!power) return { presence: "hidden", pose: 1 };
    if (beat === "ending") return { presence: "visible", pose: 1 };
    if (beat === "static") return tuned ? { presence: "visible", pose: 8 } : { presence: "hidden", pose: 8 };
    const pose: BoboPose =
      beat === "listener" ? (photoViewed ? 5 : greetings > 0 ? 4 : 2)
      : beat === "storm" ? (tapeRun?.cut ? 5 : 3)
      : beat === "wait" ? 7
      : farewellPhase === "complete" ? 6 : 3;
    return { presence: tuned ? "visible" : "faint", pose };
  }

  function objective(): string {
    if (beat === "wait") {
      if (waitPhase === "E") return "Trim the hiss without dulling her.";
      if (waitPhase === "companionship" || waitPhase === "complete") return "Stay with Bobo.";
    }
    if (beat === "ending" && homeShown) return "Good night, Bobo.";
    return OBJECTIVES[beat];
  }

  function action(): StoryAction | undefined {
    if (beat === "listener" && named) return "Play the tape";
    if (beat === "storm" && (tapeRun === null || tapeRun.cut) && !cutHeardWithC) return "Play the tape";
    if (beat === "farewell" && farewellPhase === "complete") return "Stay with Bobo";
    if (beat === "ending" && homeShown) return "Play again";
    return undefined;
  }

  function render(): void {
    if (disposed) return;
    port.present({
      beat,
      title: TITLES[beat],
      objective: objective(),
      line: line.text,
      speaker: line.speaker,
      action: action(),
      transcript: beat === "farewell" || beat === "ending" ? "vo.nov4.signoff" : beat === "storm" ? "vo.nov3.signoff" : undefined,
      cassetteAvailable: cutReached,
      bobo: bobo(),
    });
  }

  function cutscene(request: CutsceneRequest, stormRunId?: string): void {
    if (request.mode !== "storm-cut") {
      if (cutscenesShown.has(request.id) && request.id !== "ill3") return;
      cutscenesShown.add(request.id);
    }
    emit({ type: "cutscene.requested", request });
    void port.showCutscene(request, stormRunId).catch(() => undefined);
  }

  function enter(next: StoryBeat): void {
    beat = next;
    emit({ type: "beat.entered", beat: next });
  }

  // --- beat entries ---------------------------------------------------------------------------

  function enterStatic(): void {
    enter("static");
    say(STORY_LINES.staticEntry);
    unlock("signal-and-noise");
    unlock("frequency-tuning");
    port.setEngineeringTask("B");
    heldMs = 0;
  }

  function enterListener(): void {
    enter("listener");
    say(STORY_LINES.listenerEntry);
  }

  function enterStorm(): void {
    enter("storm");
    say(STORY_LINES.stormRig);
    unlock("rf-filtering");
    port.setEngineeringTask("C");
    startTape();
  }

  function enterWait(): void {
    enter("wait");
    say(STORY_LINES.waitEntry);
    waitPhase = "D";
    companionMs = 0;
    unlock("envelope-detection");
    unlock("rc-time-constant");
    port.setEngineeringTask("D");
    port.goTo("analyzer");
  }

  function enterFarewell(): void {
    enter("farewell");
    say(STORY_LINES.farewellLoading);
    startBroadcast();
  }

  function enterEnding(): void {
    enter("ending");
    say(STORY_LINES.endingEntry);
    unlock("engineers-reference");
    port.stopCue("vo.nov4.signoff");
  }

  // --- storm tape -----------------------------------------------------------------------------

  function startTape(): void {
    const runId = `nov3-${++tapeCount}`;
    tapeRun = { runId, startedAt: now(), unavailable: false, cut: false };
    cutscene({ id: "ill3", captionId: "cap.ill3" }, runId);
    void port.playCue({ cueId: "vo.nov3.signoff", runId }).then((start) => {
      if (disposed || tapeRun?.runId !== runId) return;
      if (start === "unavailable") {
        tapeRun.unavailable = true;
        tapeRun.startedAt = now();
      } else if (start === "interrupted" && !tapeRun.cut) {
        tapeRun = null; // power off or restart before the cut: offer Play the tape again
        render();
      }
    }, () => undefined);
  }

  function tapeCut(runId: string): void {
    if (!tapeRun || tapeRun.runId !== runId || tapeRun.cut) return;
    tapeRun.cut = true;
    cutReached = true;
    cutscene({ id: "ill3", captionId: "cap.ill3.cut", mode: "storm-cut" }, runId);
    if (tasks.C) {
      cutHeardWithC = true;
      say(STORY_LINES.stormCut);
    } else {
      say(STORY_LINES.stormAgain);
    }
  }

  // --- farewell broadcast ---------------------------------------------------------------------

  function ensurePrerender(): FinalBroadcastPrerender {
    if (prerender) return prerender;
    const getState = (): Readonly<FinalBroadcastState> => port.getReceiver();
    prerender = options.createPrerender
      ? options.createPrerender(getState)
      : createFinalBroadcastPrerender(getState, {
          ...(options.loadMessage ? { loadMessage: options.loadMessage } : {}),
          ...(options.messageSource ? { messageSource: options.messageSource } : {}),
        });
    unsubscribePrerender = prerender.subscribe((status) => {
      const r = prerender?.result();
      if (r) broadcastSource = r.messageSource;
      emit({ type: "broadcast.status", status, phase: farewellPhase });
    });
    return prerender;
  }

  /** Starts (or reuses) the pre-render early, when `farewell` becomes reachable. */
  function warmBroadcast(): void {
    const pre = ensurePrerender();
    if (pre.status() === "ready" && (pre.isStale() || pre.result() === null)) void pre.restart().catch(() => undefined);
    else void pre.start().catch(() => undefined);
  }

  async function freshBuffer(signal: AbortSignal): Promise<AudioBuffer> {
    const pre = ensurePrerender();
    const onAbort = (): void => {
      if (pre.status() === "loading") pre.cancel();
    };
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      let r = await pre.ready();
      if (r === null || pre.isStale()) r = await pre.restart();
      if (r === null) throw new Error("Final_Broadcast: the radio is off");
      broadcastSource = r.messageSource;
      return toBuffer(r.samples);
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }

  function startBroadcast(): void {
    if (farewellPhase === "complete" || broadcastRun !== null || !power) return;
    const runId = `nov4-${++broadcastCount}`;
    broadcastRun = runId;
    farewellPhase = "preparing";
    void port
      .playCue({ cueId: "vo.nov4.signoff", runId, prepare: (signal) => freshBuffer(signal) })
      .then((start) => {
        if (disposed || broadcastRun !== runId || farewellPhase === "complete") return;
        if (start === "playing") {
          farewellPhase = "playing";
          say(STORY_LINES.farewellPlaying);
          if (!tuned) port.setGain("vo.nov4.signoff", FAREWELL_DUCK_DB);
        } else if (start === "unavailable") {
          farewellPhase = "unavailable";
          broadcastRun = null;
          say(STORY_LINES.farewellUnavailable);
        } else {
          farewellPhase = "idle"; // interrupted (power off, restart): replayed on the next power on
          broadcastRun = null;
        }
        emit({ type: "broadcast.status", status: prerender ? prerender.status() : "idle", phase: farewellPhase });
        render();
      }, () => undefined);
  }

  function farewellComplete(): void {
    if (farewellPhase === "complete") return;
    farewellPhase = "complete";
    broadcastRun = null;
    say(STORY_LINES.farewellDone);
  }

  // --- task results ---------------------------------------------------------------------------

  function gate(): ReadonlyArray<MvpTaskId> {
    if (beat === "static") return BEAT_TASK_GATES.static;
    if (beat === "storm") return BEAT_TASK_GATES.storm;
    if (beat === "wait" && waitPhase === "D") return ["D"];
    if (beat === "wait" && waitPhase === "E") return ["E"];
    return [];
  }

  function onTasks(update: TaskMonitorUpdate | null): void {
    if (disposed || !begun || update === null) return;
    advanceClock();
    readTuned();
    for (const id of gate()) {
      const r = update.confirmed[id];
      if (r && r.status === "PASS" && !tasks[id]) {
        tasks[id] = true;
        emit({ type: "task.latched", task: id, result: r });
        if (id === "B") unlock("carrier-and-sidebands");
        if (id === "C") {
          say(STORY_LINES.stormTaskC);
          unlock("bandwidth-and-sound-quality");
        }
        if (id === "D") {
          say(STORY_LINES.waitTaskD);
          waitPhase = "E";
          unlock("audio-low-pass-filtering");
          port.setEngineeringTask("E");
        }
        if (id === "E") {
          say(STORY_LINES.waitTaskE);
          waitPhase = "companionship";
          companionMs = 0;
          port.setEngineeringTask("C"); // leave Service Mode: station reception for the companionship wait
          port.goTo("radio");
          warmBroadcast();
        }
      }
    }
    progress();
    render();
  }

  // --- transitions ----------------------------------------------------------------------------

  function progress(): void {
    for (let guard = 0; guard < 8; guard++) {
      const before = beat;
      if (beat === "static" && tasks.B && heldMs >= STATIC_HOLD_MS) enterListener();
      else if (beat === "storm" && tasks.C && cutHeardWithC && caseBackRead) enterWait();
      else if (beat === "wait" && waitPhase === "companionship") {
        if (companionMs >= COMPANIONSHIP_LINE_1_MS && !line5) {
          line5 = true;
          say(STORY_LINES.wait5s);
        }
        if (companionMs >= COMPANIONSHIP_LINE_2_MS && !line9) {
          line9 = true;
          say(STORY_LINES.wait9s);
          void port.playCue({ cueId: "sfx.tape.click", runId: "wait-record-click" }).catch(() => undefined);
          cutscene({ id: "ill5", captionId: "cap.ill5" });
        }
        if (companionMs >= COMPANIONSHIP_MS) {
          waitPhase = "complete";
          if (allTasks()) enterFarewell();
        }
      }
      if (beat === "storm" && tapeRun && tapeRun.unavailable && !tapeRun.cut && now() - tapeRun.startedAt >= NOV3_FALLBACK_CUT_MS) {
        tapeCut(tapeRun.runId);
      }
      if (beat === before) return;
    }
  }

  function showHome(): void {
    if (beat !== "ending" || homeShown) return;
    homeShown = true;
    cutscene({ id: "ill6", captionId: "cap.ill6" });
    say(STORY_LINES.endingHome);
    emit({ type: "home.shown" });
  }

  // --- events ---------------------------------------------------------------------------------

  function onEvent(event: StoryGameEvent): void {
    if (disposed) return;
    if (event.type === "prologue.completed") {
      begun = true;
      lastNow = now();
      readTuned();
      unlock("receiver-architecture");
      say(STORY_LINES.introEntry);
      if (beat === "intro" && power) enterStatic();
      render();
      return;
    }
    if (!begun) return;
    const wasTuned = tuned;
    advanceClock();
    readTuned();

    switch (event.type) {
      case "power.changed":
        if (beat === "intro" && event.on) {
          say(STORY_LINES.introPowerOn);
          unlock("receiver-architecture");
          enterStatic();
        } else if (!event.on) {
          if (beat === "static") heldMs = 0;
          if (beat === "storm" && tapeRun && !tapeRun.cut) tapeRun = null; // the host cleared the tape audio
          if (beat === "wait" && waitPhase === "companionship" && prerender?.status() === "loading") prerender.cancel();
          if (beat === "farewell" && farewellPhase !== "complete") {
            broadcastRun = null;
            farewellPhase = "idle";
          }
          if (beat === "ending") showHome();
        } else if (event.on && beat === "farewell") {
          startBroadcast();
        }
        break;
      case "view.changed":
        if (event.view === "analyzer") unlock("using-the-service-analyzer");
        break;
      case "bobo.clicked":
        if (beat === "listener" && event.presence === "visible" && tuned) {
          greetings++;
          say(greetings === 1 ? STORY_LINES.listenerGreet1 : STORY_LINES.listenerGreet2);
        }
        break;
      case "object.opened":
        if (event.id === "desk-note" && event.side === "back" && beat === "listener" && !photoViewed) {
          photoViewed = true;
          say(STORY_LINES.listenerPhoto);
          cutscene({ id: "ill1", captionId: "cap.ill1" });
        }
        if (event.id === "cassette-case" && event.side === "back" && beat === "storm" && cutReached && !caseBackRead) {
          caseBackRead = true;
          say(STORY_LINES.stormCase);
          cutscene({ id: "ill4", captionId: "cap.ill4" });
        }
        break;
      case "chapter.actionPressed":
        if (event.beat !== beat) break;
        if (beat === "listener" && event.action === "Play the tape" && named) enterStorm();
        else if (beat === "storm" && event.action === "Play the tape" && (tapeRun === null || tapeRun.cut) && !cutHeardWithC) startTape();
        else if (beat === "farewell" && event.action === "Stay with Bobo" && farewellPhase === "complete") enterEnding();
        break;
      case "cue.marker":
        if (event.cueId === "vo.nov3.signoff" && event.marker === "cut" && beat === "storm") tapeCut(event.runId);
        break;
      case "cue.ended":
        if (event.cueId === "vo.nov3.signoff" && beat === "storm") tapeCut(event.runId);
        if (event.cueId === "vo.nov4.signoff" && beat === "farewell" && event.runId === broadcastRun) farewellComplete();
        break;
      case "cue.unavailable":
        if (event.cueId === "vo.nov3.signoff" && tapeRun?.runId === event.runId) {
          tapeRun.unavailable = true;
          tapeRun.startedAt = now();
        }
        if (event.cueId === "vo.nov4.signoff" && event.runId === broadcastRun && farewellPhase !== "complete") {
          farewellPhase = "unavailable";
          broadcastRun = null;
          say(STORY_LINES.farewellUnavailable);
        }
        break;
      case "transcript.completed":
        if (event.cueId === "vo.nov4.signoff" && beat === "farewell") farewellComplete();
        break;
      case "idle.tick":
        if (beat === "ending" && event.idleMs >= ENDING_IDLE_MS) showHome();
        break;
      default:
        break;
    }

    // Tuned-state reactions (no control is ever written).
    if (wasTuned !== tuned) {
      if (beat === "static") {
        if (!tuned) heldMs = 0;
        if (tuned && !boboSeen) {
          boboSeen = true;
          say(STORY_LINES.staticBobo);
        } else say(tuned ? STORY_LINES.staticTuned : STORY_LINES.staticLost);
      } else if (beat === "listener" && !tuned && power) say(STORY_LINES.listenerLost);
      else if (beat === "wait" && waitPhase === "companionship" && !tuned && power) say(STORY_LINES.waitAway);
      else if (beat === "farewell" && farewellPhase === "playing") port.setGain("vo.nov4.signoff", tuned ? 0 : FAREWELL_DUCK_DB);
    }
    if (beat === "static" && power && !tuned && event.type === "tuning.committed") {
      say(mapDialToScaled(event.frequencyKhz).stationId === "B" ? STORY_LINES.staticWhistle : STORY_LINES.staticTaskB);
    }
    if (beat === "listener" && greetings > 0 && photoViewed && !named) {
      named = true;
      say(STORY_LINES.listenerNaming);
      cutscene({ id: "ill2", captionId: "cap.ill2" });
    }
    progress();
    render();
  }

  const unsubscribeTasks = port.onTaskResults(onTasks);
  const onAbort = (): void => dispose();
  port.signal.addEventListener("abort", onAbort, { once: true });

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    unsubscribeTasks();
    port.signal.removeEventListener("abort", onAbort);
    if (prerender && prerender.status() === "loading") prerender.cancel();
    unsubscribePrerender?.();
    listeners.clear();
  }

  return {
    onEvent,
    getTaskResult(task) {
      return port.getTaskResults()?.confirmed[task];
    },
    dispose,
    getSnapshot: snapshot,
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
