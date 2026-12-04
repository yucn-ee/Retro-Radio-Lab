/**
 * Story_Director (task 19.1; Req 13.4-13.7, 10.3, 21.2, 21.5, 21.6; story-progression-p0 Phase 1).
 *
 * The seven-beat story state machine of the competition MVP (Tasks B to E, no Task A), independent of
 * the UI. Pure TypeScript: no DOM, no Web Audio at module load, no import from `src/game-preview/*`
 * or `src/game-host/*`. It talks to the game only through a port whose shape matches Codex's
 * `GameSessionPort` (`src/game-host/contracts.ts`), so Codex connects it with
 * `mountGameHost((port) => connectStoryDirector(port))`.
 *
 * Rules it enforces:
 * - Beats: intro -> static -> listener -> storm -> wait -> farewell -> ending. No beat is added.
 * - Engineering judgement and story progression are separate (story-progression-p0 D1). A task is
 *   latched only from a VALID PASS: `confirmed[task].status === "PASS"` from the Task Monitor (two
 *   consecutive valid renders, unchanged), in an update newer than the current task epoch floor and
 *   whose request snapshot (`update.state`) equals the current receiver settings. An update without a
 *   snapshot, from an older epoch or for other settings never counts. Nothing synthesises a PASS.
 * - A latched task moves its step to `passed` and changes nothing else. The story advances only on
 *   the player's `Continue`, offered only while the valid PASS still holds (D2) and nothing is being
 *   read. Tasks D and E start only on the player's `Begin calibration`.
 * - It never writes a receiver control. Its only receiver-side calls are `port.setEngineeringTask`,
 *   which selects the measurement context (Service Mode for D and E; `detectorMode` "rc" from the
 *   first Task D context on, latched by the host), and the optional `port.beginTaskEpoch`, which
 *   only resets the Task_Monitor history and contexts (it changes no control). Tuning, RF setting, Tau, cutoff, volume and antenna
 *   angle stay the player's (Property 22, no-silent-reset part; D4).
 * - The calibration (Tau, cutoff) is recorded on the Continue after Task E. The farewell starts only
 *   while it is still valid; a change before the broadcast plays asks for a recheck (D3).
 * - The companionship wait (about 12 s of accumulated tuned time after D and E) is never shown as a
 *   number, and does not accumulate while an illustration or a tracked reader is open.
 * - `farewell` unlocks only when B, C, D and E are latched, the companionship wait is complete and the
 *   calibration is valid. The Nov. 4 sign-off is the Task 16 pre-render of the live calibrated chain
 *   (never a file).
 * - Home (`ill6`) is shown only in `ending`, after the player switches the radio off.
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
import { MVP_TASK_IDS, type MvpTaskId, type TaskMonitorUpdate } from "./taskMonitor";
import { mapDialToScaled } from "./tuningMapper";

// ---------------------------------------------------------------------------------------------
// Port types (structurally compatible with Codex's game-host contracts)
// ---------------------------------------------------------------------------------------------

export type StoryBeat = "intro" | "static" | "listener" | "storm" | "wait" | "farewell" | "ending";
export const STORY_BEATS: ReadonlyArray<StoryBeat> = Object.freeze([
  "intro", "static", "listener", "storm", "wait", "farewell", "ending",
] as const);
export type StoryView = "workshop" | "radio" | "analyzer";
export type StoryAction = "Play the tape" | "Stay with Bobo" | "Play again" | "Begin calibration" | "Continue";
export type BoboPresence = "hidden" | "faint" | "visible";
export type BoboPose = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type BroadcastCue = "vo.nov3.signoff" | "vo.nov4.signoff";
export type StoryCueId = BroadcastCue | "music.storybook" | "amb.rain.loop" | "sfx.tape.click";
export type StoryCueStart = "playing" | "unavailable" | "interrupted";
export type CutsceneId = "ill1" | "ill2" | "ill3" | "ill4" | "ill5" | "ill6";
export type CutsceneOutcome = "finished" | "skipped" | "interrupted";
export type CutsceneRequest = Readonly<{ id: CutsceneId; captionId: string; mode?: "storm-cut" }>;
export type StoryObjectId = "desk-note" | "cassette-case" | "notebook";

export type StoryGameEvent =
  | { type: "prologue.completed" }
  | { type: "power.changed"; on: boolean }
  | { type: "tuning.changed"; frequencyKhz: number; strength: number | null; locked: boolean }
  | { type: "tuning.committed"; frequencyKhz: number; locked: boolean }
  | { type: "filter.changed"; bandwidth: RfBandwidthSetting }
  | { type: "detector.committed"; tauUs: number }
  | { type: "audioFilter.committed"; cutoffHz: number }
  | { type: "view.changed"; view: StoryView }
  | { type: "object.opened"; id: StoryObjectId; side?: "front" | "back"; page?: string }
  /** New (story-progression-p0): a reader was closed. Used only with `trackReaders: true`. */
  | { type: "object.closed"; id: StoryObjectId }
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
  /** Basic repair notes are available from Intro; the personal photo unlocks separately. */
  deskNoteAvailable?: boolean;
  deskPhotoAvailable?: boolean;
  stormStage?: "tape" | "aftermath" | "calibration";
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
  /**
   * Optional. Starts a new Task_Monitor epoch (history and contexts cleared). The director calls
   * it before setEngineeringTask. When absent, the director relies on its own epoch floor only.
   */
  beginTaskEpoch?(): void;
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

/** When each page unlocks (gameplay-flow §7). "Started" means the player pressed Begin calibration. */
export const NOTEBOOK_UNLOCKS: Readonly<Record<NotebookPageId, string>> = Object.freeze({
  "receiver-architecture": "prologue complete (radio may still be off)",
  "using-the-service-analyzer": "first time the analyzer view opens",
  "signal-and-noise": "static entered",
  "frequency-tuning": "static entered (Task B started)",
  "carrier-and-sidebands": "Task B confirmed PASS",
  "rf-filtering": "after The Morning After, player continues to Task C",
  "bandwidth-and-sound-quality": "Task C confirmed PASS",
  "envelope-detection": "Task D started",
  "rc-time-constant": "Task D started",
  "audio-low-pass-filtering": "Task E started",
  "engineers-reference": "ending entered",
});

/** Where each of the six illustrations is requested (story-rewrite §9). */
export const CUTSCENE_TRIGGERS: Readonly<Record<CutsceneId, string>> = Object.freeze({
  ill1: "listener: after the desk note photo (back) is viewed",
  ill2: "listener: at the naming, after ill1 has closed",
  ill3: "storm: on Play the tape (stormRunId = tape run); storm-cut at the tape's cut marker",
  ill4: "storm: after the cassette case back is read",
  ill5: "wait: at about 9 s of the companionship wait (record click)",
  ill6: "ending: on explicit power off (Home)",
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

/**
 * Lines from `story-rewrite.md` §6. `waitIntroE`, `calibrationChanged` and `recheckIntro` are new
 * placeholders of story-progression-p0, pending story review.
 */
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
  listenerNaming: { speaker: YOU, text: "Bobo. Every night, you waited for her to say good night. Granddad kept a tape from the night of the storm." },
  stormRig: { text: "Granddad left a recording dated November 3, 1978. It was the night of the storm. Perhaps this is the voice Bobo has been waiting for." },
  stormCut: { speaker: YOU, text: "The storm took the station off the air. Right before the good night." },
  stormRepair: { speaker: YOU, text: "We can’t change that night. But perhaps we can help this radio carry her voice clearly again." },
  stormTaskC: { speaker: YOU, text: "The whistle is gone and she's still there." },
  stormCase: { speaker: YOU, text: "It never heard the end." },
  waitEntry: { text: "The whistle is under control. Now help the radio recover the shape and strength of her voice." },
  waitTaskD: { speaker: YOU, text: "That's the one. The shape holds and the level is good." },
  waitIntroE: { text: "The detector holds. Next, the hiss: trim it with the audio filter without dulling her voice." },
  waitTaskE: { speaker: YOU, text: "Clear enough. The tape should sound like this." },
  waitAway: { speaker: BOBO, text: "Bobo's ears turn toward the dial, then back to you." },
  wait5s: { speaker: YOU, text: "...You think there's more?" },
  wait9s: { text: "There is another recording. November fourth. Beside it, a few lines in Granddad’s handwriting." },
  calibrationChanged: { text: "The detector settings moved. Check them again on the analyzer before the tape goes on." },
  recheckIntro: { text: "SERVICE again. Bring the detector and the audio filter back into range." },
  farewellLoading: { text: "The deck rewinds to the second recording." },
  farewellPlaying: { speaker: HOST, text: "Good evening. Or good morning, depending on where you are. This is Moonlight Radio, ten-eighty." },
  farewellUnavailable: { text: "The recording will not play. Read the transcript to hear what she said." },
  farewellDone: { text: "Bobo’s ears relax. For the first time tonight, the little cat stops looking at the radio." },
  farewellGoodnight: { speaker: YOU, text: "There it is, Bobo. The goodnight you’ve been waiting for." },
  endingEntry: { text: "You rest your hand beside the power button. There is no need to keep searching tonight." },
  endingHome: { speaker: YOU, text: "You can stay here, you know. I’ll leave the lamp on. Good night, Bobo." },
} satisfies Record<string, Line>);

const OBJECTIVES: Readonly<Record<StoryBeat, string>> = {
  intro: "Check Granddad’s notebook, then switch the radio on.",
  static: "Turn the dial slowly and watch the needle.",
  listener: "Get to know your visitor.",
  storm: "Listen to Granddad's tape.",
  wait: "Adjust RC to recover a steady, strong voice.",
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
/** Legacy export. Ending now waits for explicit power-off; this value no longer advances Home. */
export const ENDING_IDLE_MS = 20000; // retained public constant; Home now requires explicit power-off
export const FAREWELL_SILENCE_MS = 1800;
/** `storm`: when the Nov. 3 cue is unavailable, the cut is assumed after the sign-off length, ms. */
export const NOV3_FALLBACK_CUT_MS = 20000;
/** `farewell`: playback gain while the station is not tuned (voice ducked, not restarted). */
export const FAREWELL_DUCK_DB = -18;
/**
 * A story line stays at least this long before a reactive hint or an automatic (measurement- or
 * timer-caused) story line may replace it, ms. Design choice of story-progression-p0, not a DSP value.
 */
export const STORY_LINE_HOLD_MS = 4000;

// ---------------------------------------------------------------------------------------------
// Public snapshot and events
// ---------------------------------------------------------------------------------------------

export type WaitPhase = "D" | "E" | "companionship" | "complete";
export type FarewellPhase = "idle" | "preparing" | "playing" | "unavailable" | "complete";
/** Step of the task the current beat waits for. `intro` only for Tasks D and E. */
export type TaskStep = "intro" | "active" | "passed";
/** Calibration recheck before the final broadcast. */
export type RecheckState = "none" | "needed" | "active" | "passed";
export type ContinueBlockedReason = "confirming" | "settings-changed" | "not-passed" | "reading" | "story";
export type ControlLockReason = "before-task-d" | "before-task-e" | "press-begin" | "calibration-complete";

export interface ControlAvailability {
  readonly enabled: boolean;
  /** Why the control is locked, or `null` when enabled. The director does not lock it; the UI does. */
  readonly reasonKey: ControlLockReason | null;
}

export interface Calibration {
  readonly detectorTauUs: number;
  readonly audioLpfCutoffHz: number;
}

export interface LatestTaskResults {
  readonly generation: number;
  /** True when the update's request snapshot equals the current receiver settings. */
  readonly matchesCurrentSettings: boolean;
  readonly confirmed: Readonly<Record<MvpTaskId, { status: TaskResult["status"]; reasonKey: string }>>;
}

export interface StoryDirectorSnapshot {
  readonly beat: StoryBeat;
  /** Latched confirmed PASS per MVP task (never set without a valid PASS from the Task Monitor). */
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
  // --- story-progression-p0 ---
  /** Task the current step belongs to (D or E during a recheck: "E"), or `null`. */
  readonly activeTask: MvpTaskId | null;
  readonly taskStep: TaskStep | null;
  readonly continueAvailable: boolean;
  /** Why Continue is hidden while a Continue step is current, else `null`. */
  readonly continueBlockedReason: ContinueBlockedReason | null;
  readonly recheck: RecheckState;
  readonly calibration: Calibration | null;
  readonly calibrationValid: boolean;
  /** An illustration (not the storm dock) or a tracked reader is open. */
  readonly reading: boolean;
  readonly deskNoteAvailable: boolean;
  readonly deskPhotoAvailable?: boolean;
  readonly stormStage?: "tape" | "aftermath" | "calibration";
  readonly cassetteAvailable: boolean;
  /** Newest accepted task update (newer than the epoch floor), or `null`. */
  readonly latestTaskResults: LatestTaskResults | null;
  readonly controls: Readonly<{ detectorTauUs: ControlAvailability; audioLpfCutoffHz: ControlAvailability }>;
}

export type StoryDirectorEvent =
  | { type: "beat.entered"; beat: StoryBeat }
  | { type: "task.latched"; task: MvpTaskId; result: TaskResult }
  | { type: "task.step"; task: MvpTaskId; step: TaskStep }
  | { type: "continue.changed"; available: boolean }
  | { type: "reading.changed"; reading: boolean }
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
  /**
   * Pause the story while a reader is open (`object.opened` until `object.closed`). Default false:
   * enable only when the host emits `object.closed`, otherwise an open reader would never close.
   */
  trackReaders?: boolean;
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
// Helpers
// ---------------------------------------------------------------------------------------------

const defaultNow = (): number => (typeof performance !== "undefined" ? performance.now() : Date.now());

function noTasks(): Record<MvpTaskId, boolean> {
  return { B: false, C: false, D: false, E: false };
}

/** Receiver fields that decide what a render measured. Volume and antenna angle do not (MVP fixed antenna). */
const EVIDENCE_KEYS = [
  "power", "tuningKhz", "rfBandwidthSetting", "serviceMode", "detectorMode", "detectorTauUs", "audioLpfCutoffHz",
] as const;

/** True when two receiver snapshots would give the same render evidence. */
export function sameRenderEvidence(a: Readonly<ReceiverStateData>, b: Readonly<ReceiverStateData>): boolean {
  return EVIDENCE_KEYS.every((k) => a[k] === b[k]);
}

const BEAT_INDEX: Readonly<Record<StoryBeat, number>> = Object.fromEntries(
  STORY_BEATS.map((b, i) => [b, i]),
) as Record<StoryBeat, number>;

// ---------------------------------------------------------------------------------------------
// Director
// ---------------------------------------------------------------------------------------------

export function connectStoryDirector(port: StoryPort, options: StoryDirectorOptions = {}): StoryDirectorAdapter {
  const now = options.now ?? defaultNow;
  const toBuffer = options.toAudioBuffer ?? defaultToAudioBuffer;
  const trackReaders = options.trackReaders === true;
  const listeners = new Set<(event: StoryDirectorEvent, snapshot: StoryDirectorSnapshot) => void>();

  let disposed = false;
  let begun = false;
  let beat: StoryBeat = "intro";
  const tasks = noTasks();
  let lastNow = now();
  let tuned = false;
  let power = false;
  const notebook: NotebookPageId[] = [];
  const cutscenesShown = new Set<CutsceneId>();

  // lines
  let line: Line = STORY_LINES.introEntry;
  let lineIsStory = true;
  let lineShownAt = lastNow;
  let pendingLine: Line | null = null;

  // task lifecycle
  let step: TaskStep | null = null;
  let floor = -1;
  let lastSeen = -1;
  let latest: TaskMonitorUpdate | null = null;
  let calibration: Calibration | null = null;
  let recheck: RecheckState = "none";
  let lastContinue = false;

  // reading
  // Pending blocking illustrations, keyed by a per-request token. A late settle of a cleared token is ignored.
  let cutGen = 0;
  const pendingCuts = new Map<number, CutsceneId>();
  const readers = new Set<StoryObjectId>();
  let lastReading = false;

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
  let farewellDoneAt = 0;
  let farewellReadStep = 0;

  // --- derived state ------------------------------------------------------------------------

  const allTasks = (): boolean => MVP_TASK_IDS.every((t) => tasks[t]);
  const reading = (): boolean => pendingCuts.size > 0 || (trackReaders && readers.size > 0);

  function calibrationValid(): boolean {
    if (calibration === null) return false;
    const s = port.getReceiver();
    return s.detectorTauUs === calibration.detectorTauUs && s.audioLpfCutoffHz === calibration.audioLpfCutoffHz;
  }

  function latestMatches(): boolean {
    return latest !== null && latest.state !== undefined && sameRenderEvidence(latest.state, port.getReceiver());
  }

  /** Valid PASS: newest accepted update, newer than the epoch floor, for the current settings. */
  function validPass(id: MvpTaskId): boolean {
    return latestMatches() && latest!.confirmed[id]?.status === "PASS";
  }

  function activeTask(): MvpTaskId | null {
    if (recheck === "active" || recheck === "passed") return "E";
    if (beat === "static") return "B";
    if (beat === "storm" && step !== null) return "C";
    if (beat === "wait" && (waitPhase === "D" || waitPhase === "E")) return waitPhase;
    return null;
  }

  /** Tasks that must hold a valid PASS for the Continue of the current step, and the story condition. */
  function continueNeeds(): { tasks: MvpTaskId[]; story: boolean } | null {
    if (recheck === "active" || recheck === "passed") return { tasks: ["D", "E"], story: recheck === "passed" };
    if (beat === "static" && step === "passed") {
      return { tasks: ["B"], story: power && tuned && heldMs >= STATIC_HOLD_MS };
    }
    if (beat === "listener") return named ? { tasks: [], story: true } : null;
    if (beat === "storm" && caseBackRead && step === null) return { tasks: [], story: cutReached };
    if (beat === "storm" && step === "passed") return { tasks: ["C"], story: cutReached && caseBackRead };
    if (beat === "farewell" && farewellPhase === "complete") return { tasks: [], story: now() - farewellDoneAt >= FAREWELL_SILENCE_MS };
    // `step === "active"` with the task already latched means a Tau or cutoff change moved the step back
    // from `passed` (see `judge`). Continue was on offer, so the hidden Continue keeps reporting its reason
    // (Req 2.7, 2.8) until a Valid PASS for the new settings returns the step to `passed`.
    const fellBack = step === "active" && beat === "wait" && (waitPhase === "D" || waitPhase === "E") && tasks[waitPhase];
    if (beat === "wait" && waitPhase === "D" && (step === "passed" || fellBack)) return { tasks: ["D"], story: true };
    if (beat === "wait" && waitPhase === "E" && (step === "passed" || fellBack)) return { tasks: ["D", "E"], story: true };
    return null;
  }

  function continueState(): { available: boolean; reason: ContinueBlockedReason | null } {
    const needs = continueNeeds();
    if (needs === null) return { available: false, reason: null };
    if (reading()) return { available: false, reason: "reading" };
    if (!needs.story) return { available: false, reason: "story" };
    if (needs.tasks.length === 0) return { available: true, reason: null };
    if (latest === null || latest.state === undefined) return { available: false, reason: "confirming" };
    if (!latestMatches()) return { available: false, reason: "settings-changed" };
    for (const id of needs.tasks) {
      const r = latest.confirmed[id];
      if (!r || r.status !== "PASS") {
        return { available: false, reason: r && r.reasonKey.endsWith(".confirming") ? "confirming" : "not-passed" };
      }
    }
    return { available: true, reason: null };
  }

  function controlState(): StoryDirectorSnapshot["controls"] {
    const on: ControlAvailability = { enabled: true, reasonKey: null };
    const off = (reasonKey: ControlLockReason): ControlAvailability => ({ enabled: false, reasonKey });
    if (recheck === "active" || recheck === "passed") return { detectorTauUs: on, audioLpfCutoffHz: on };
    if (recheck === "needed") return { detectorTauUs: off("press-begin"), audioLpfCutoffHz: off("press-begin") };
    if (beat === "wait" && (waitPhase === "D" || waitPhase === "E") && step === "intro") {
      // Task intros: no calibration control until the player presses Begin calibration.
      return { detectorTauUs: off("press-begin"), audioLpfCutoffHz: off("press-begin") };
    }
    if (beat === "wait" && waitPhase === "D") return { detectorTauUs: on, audioLpfCutoffHz: off("before-task-e") };
    if (beat === "wait" && waitPhase === "E") return { detectorTauUs: on, audioLpfCutoffHz: on };
    if (calibration !== null) {
      return { detectorTauUs: off("calibration-complete"), audioLpfCutoffHz: off("calibration-complete") };
    }
    return { detectorTauUs: off("before-task-d"), audioLpfCutoffHz: off("before-task-e") };
  }

  function latestSummary(): LatestTaskResults | null {
    if (latest === null) return null;
    const confirmed = {} as Record<MvpTaskId, { status: TaskResult["status"]; reasonKey: string }>;
    for (const id of MVP_TASK_IDS) {
      const r = latest.confirmed[id];
      confirmed[id] = { status: r?.status ?? "NOT_YET", reasonKey: r?.reasonKey ?? "" };
    }
    return { generation: latest.generation, matchesCurrentSettings: latestMatches(), confirmed };
  }

  const deskNoteAvailable = (): boolean => true;
  const deskPhotoAvailable = (): boolean => BEAT_INDEX[beat] >= BEAT_INDEX.listener;
  const cassetteAvailable = (): boolean => cutReached;
  const stormStage = (): "tape" | "aftermath" | "calibration" => step !== null ? "calibration" : cutReached ? "aftermath" : "tape";

  const snapshot = (): StoryDirectorSnapshot => {
    const c = continueState();
    return {
      beat,
      tasks: { ...tasks },
      waitPhase,
      companionshipComplete: waitPhase === "complete",
      farewellUnlocked: allTasks() && waitPhase === "complete" && calibrationValid(),
      farewellPhase,
      broadcastStatus: prerender ? prerender.status() : "idle",
      broadcastMessageSource: broadcastSource,
      broadcastIsStandIn: broadcastSource === FINAL_BROADCAST_STAND_IN_SOURCE,
      homeShown,
      notebookUnlocked: [...notebook],
      activeTask: activeTask(),
      taskStep: recheck === "active" ? "active" : recheck === "passed" ? "passed" : step,
      continueAvailable: c.available,
      continueBlockedReason: c.reason,
      recheck,
      calibration,
      calibrationValid: calibrationValid(),
      reading: reading(),
      deskNoteAvailable: deskNoteAvailable(),
      deskPhotoAvailable: deskPhotoAvailable(),
      ...(beat === "storm" ? { stormStage: stormStage() } : {}),
      cassetteAvailable: cassetteAvailable(),
      latestTaskResults: latestSummary(),
      controls: controlState(),
    };
  };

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

  function readTuned(): void {
    const s = port.getReceiver();
    power = s.power;
    tuned = s.power && mapDialToScaled(s.tuningKhz).stationId === "A";
  }

  /** Accumulates hidden time for the interval since the last event, using the state of that interval. */
  function advanceClock(): void {
    const t = now();
    const dt = Math.max(0, t - lastNow);
    lastNow = t;
    if (!tuned || reading()) return;
    if (beat === "static" && tasks.B) heldMs += dt;
    if (beat === "wait" && waitPhase === "companionship" && recheck === "none") companionMs += dt;
  }

  function unlock(page: NotebookPageId): void {
    if (notebook.includes(page)) return;
    notebook.push(page);
    emit({ type: "notebook.unlocked", page });
  }

  // --- lines ----------------------------------------------------------------------------------

  function show(next: Line, story: boolean): void {
    line = next;
    lineIsStory = story;
    lineShownAt = now();
  }

  const storyHeld = (): boolean => lineIsStory && now() - lineShownAt < STORY_LINE_HOLD_MS;

  /** Story line caused by the player: shown now, or after the reading ends. */
  function say(next: Line): void {
    if (reading()) pendingLine = next;
    else {
      pendingLine = null;
      show(next, true);
    }
  }

  /** Story line caused by a measurement or the hidden timer: never cuts a young story line. */
  function sayAuto(next: Line): void {
    if (reading() || storyHeld()) pendingLine = next;
    else {
      pendingLine = null;
      show(next, true);
    }
  }

  /** Reactive tuning feedback: dropped while reading or while a young story line is shown. */
  function hint(next: Line): void {
    if (reading() || storyHeld() || pendingLine !== null) return;
    show(next, false);
  }

  function flushLine(): void {
    if (pendingLine !== null && !reading() && !storyHeld()) {
      show(pendingLine, true);
      pendingLine = null;
    }
  }

  // --- presentation ---------------------------------------------------------------------------

  function bobo(): { presence: BoboPresence; pose: BoboPose } {
    if (beat === "ending" && homeShown) return { presence: "visible", pose: 6 };
    if (beat === "intro") return { presence: "hidden", pose: 1 };
    if (!power) return { presence: "hidden", pose: 1 };
    if (beat === "ending") return { presence: "visible", pose: 1 };
    if (beat === "static") return tasks.B && tuned ? { presence: "visible", pose: 8 } : { presence: "hidden", pose: 8 };
    const pose: BoboPose =
      beat === "listener" ? (photoViewed ? 5 : greetings > 0 ? 4 : 2)
      : beat === "storm" ? (tapeRun?.cut ? 5 : 3)
      : beat === "wait" ? 7
      : farewellPhase === "complete" ? 6 : 3;
    return { presence: tuned ? "visible" : "faint", pose };
  }

  function objective(c: { available: boolean; reason: ContinueBlockedReason | null }): string {
    if (recheck === "needed") return "Check the detector settings again on the analyzer.";
    if (recheck === "active") return "Bring the detector and the audio filter back into range.";
    if (recheck === "passed") return c.available ? "Back in range. Continue when you are ready." : holdObjective(c.reason);
    if (beat === "static" && step === "passed") {
      return c.available ? "Continue when you are ready." : "Keep the station tuned.";
    }
    if (beat === "storm") {
      if (!cutReached) return tapeRun ? "Listen to the storm recording." : "Play the recording Granddad made on November 3, 1978.";
      if (!caseBackRead) return "Read the back of the cassette case.";
      if (step === null) return "Help Bobo hear the end. Continue to the analyzer.";
      if (step === "passed") return c.available ? "The voice is clearer. Listen, then Continue." : holdObjective(c.reason);
      return "Reduce the nearby whistle while keeping her voice clear.";
    }
    if (beat === "farewell" && farewellPhase === "complete") return c.available ? "Take your time. Continue when you are ready." : "A quiet moment with Bobo.";
    if (beat === "wait") {
      if (waitPhase === "D") {
        if (step === "intro") return "Press Begin calibration to check the detector by the test tone.";
        if (step === "passed") return c.available ? "The detector passes. Continue when you are ready." : holdObjective(c.reason);
        return OBJECTIVES.wait;
      }
      if (waitPhase === "E") {
        if (step === "intro") return "Press Begin calibration to check the audio filter.";
        if (step === "passed") return c.available ? "Clear. Continue when you are ready." : holdObjective(c.reason);
        return "Trim the hiss without dulling her.";
      }
      if (waitPhase === "companionship" || waitPhase === "complete") return "Stay with Bobo.";
    }
    if (beat === "ending" && homeShown) return "Good night, Bobo.";
    return OBJECTIVES[beat];
  }

  function holdObjective(reason: ContinueBlockedReason | null): string {
    if (reason === "not-passed") return "The last check did not pass. Adjust and let the analyzer check again.";
    if (reason === "reading") return "Take your time.";
    return "Hold the settings while the analyzer checks them.";
  }

  function action(c: { available: boolean }): StoryAction | undefined {
    if (recheck === "needed") return "Begin calibration";
    if (recheck === "active" || recheck === "passed") return c.available ? "Continue" : undefined;
    if (beat === "static" || beat === "listener") return c.available ? "Continue" : undefined;
    if (beat === "storm") {
      if (tapeRun === null && !cutReached) return "Play the tape";
      return c.available ? "Continue" : undefined;
    }
    if (beat === "wait" && (waitPhase === "D" || waitPhase === "E")) {
      if (step === "intro") return "Begin calibration";
      return c.available ? "Continue" : undefined;
    }
    if (beat === "farewell" && farewellPhase === "complete") return c.available ? "Continue" : undefined;
    if (beat === "ending" && homeShown) return "Play again";
    return undefined;
  }

  function render(): void {
    if (disposed) return;
    flushLine();
    const c = continueState();
    const r = reading();
    port.present({
      beat,
      title: TITLES[beat],
      objective: objective(c),
      line: line.text,
      speaker: line.speaker,
      action: action(c),
      transcript: beat === "farewell" || beat === "ending" ? "vo.nov4.signoff" : beat === "storm" ? "vo.nov3.signoff" : undefined,
      cassetteAvailable: cassetteAvailable(),
      deskNoteAvailable: deskNoteAvailable(),
      deskPhotoAvailable: deskPhotoAvailable(),
      ...(beat === "storm" ? { stormStage: stormStage() } : {}),
      bobo: bobo(),
    });
    if (c.available !== lastContinue) {
      lastContinue = c.available;
      emit({ type: "continue.changed", available: c.available });
    }
    if (r !== lastReading) {
      lastReading = r;
      emit({ type: "reading.changed", reading: r });
    }
  }

  function setStep(task: MvpTaskId, next: TaskStep | null): void {
    step = next;
    if (next !== null) emit({ type: "task.step", task, step: next });
  }

  function cutscene(request: CutsceneRequest, stormRunId?: string): void {
    if (request.mode !== "storm-cut") {
      if (cutscenesShown.has(request.id) && request.id !== "ill3") return;
      cutscenesShown.add(request.id);
    }
    emit({ type: "cutscene.requested", request });
    // The storm tape dock (ill3) runs beside the tape and does not pause the story.
    const blocking = request.id !== "ill3";
    const token = ++cutGen;
    if (blocking) {
      advanceClock();
      pendingCuts.set(token, request.id);
    }
    let promise: Promise<CutsceneOutcome>;
    try {
      promise = port.showCutscene(request, stormRunId);
    } catch {
      promise = Promise.resolve("interrupted");
    }
    if (!blocking) {
      void promise.catch(() => undefined);
      return;
    }
    // Any settle (finished, skipped, interrupted, or a load-failure rejection) releases the gate. A token
    // cleared by power off or dispose is ignored, so a late settle never touches a newer illustration.
    const settled = (): void => {
      if (disposed || !pendingCuts.delete(token)) return;
      advanceClock();
      progress();
      render();
    };
    promise.then(settled, settled);
  }

  function enter(next: StoryBeat): void {
    beat = next;
    emit({ type: "beat.entered", beat: next });
  }

  /**
   * Starts a new task epoch: the director-side floor always applies; the port's monitor reset is
   * looked up at call time and optional. A throw keeps the floor and the story continues.
   */
  function startEpoch(): void {
    floor = Math.max(floor, lastSeen);
    latest = null;
    try {
      port.beginTaskEpoch?.();
    } catch {
      // Director-side floor still holds.
    }
  }

  /** Starts a new task epoch, then selects the engineering context. */
  function engineering(task: MvpTaskId): void {
    startEpoch();
    port.setEngineeringTask(task);
  }

  // --- beat entries ---------------------------------------------------------------------------

  function enterStatic(): void {
    enter("static");
    say(STORY_LINES.staticEntry);
    unlock("signal-and-noise");
    unlock("frequency-tuning");
    engineering("B");
    setStep("B", "active");
    heldMs = 0;
  }

  function enterListener(): void {
    enter("listener");
    step = null;
    say(STORY_LINES.listenerEntry);
  }

  function enterStorm(): void {
    enter("storm");
    say(STORY_LINES.stormRig);
    step = null; // Understand the tape and the kitten before any RF calibration.
  }

  function beginC(): void {
    say(STORY_LINES.stormRepair);
    unlock("rf-filtering");
    engineering("C");
    setStep("C", "active");
    port.goTo("analyzer");
  }

  function enterWait(): void {
    enter("wait");
    say(STORY_LINES.waitEntry);
    waitPhase = "D";
    companionMs = 0;
    setStep("D", "intro");
  }

  function beginD(): void {
    setStep("D", "active");
    unlock("envelope-detection");
    unlock("rc-time-constant");
    engineering("D");
    port.goTo("analyzer");
  }

  function beginE(): void {
    setStep("E", "active");
    unlock("audio-low-pass-filtering");
    engineering("E");
  }

  function recordCalibration(): void {
    const s = port.getReceiver();
    calibration = { detectorTauUs: s.detectorTauUs, audioLpfCutoffHz: s.audioLpfCutoffHz };
  }

  function finishCalibration(): void {
    recordCalibration();
    engineering("C"); // leave Service Mode: station reception for the companionship wait
    port.goTo("radio");
    warmBroadcast();
  }

  function enterFarewell(): void {
    enter("farewell");
    sayAuto(STORY_LINES.farewellLoading);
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
    const applyStart = (start: StoryCueStart): void => {
      if (disposed || tapeRun?.runId !== runId) return;
      if (start === "unavailable") {
        tapeRun.unavailable = true;
        tapeRun.startedAt = now();
      } else if (start === "interrupted" && !tapeRun.cut) {
        tapeRun = null; // power off or restart before the cut: offer Play the tape again
        render();
      }
    };
    // A rejected or throwing playCue of the current run is the same as "unavailable"; a stale run is ignored.
    let started: Promise<StoryCueStart>;
    try {
      started = port.playCue({ cueId: "vo.nov3.signoff", runId });
    } catch (error) {
      started = Promise.reject(error);
    }
    started.then(applyStart, () => applyStart("unavailable"));
  }

  function tapeCut(runId: string): void {
    if (!tapeRun || tapeRun.runId !== runId || tapeRun.cut) return;
    tapeRun.cut = true;
    cutReached = true;
    cutscene({ id: "ill3", captionId: "cap.ill3.cut", mode: "storm-cut" }, runId);
    say(STORY_LINES.stormCut);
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
    if (farewellPhase !== "idle" || broadcastRun !== null || !power || !calibrationValid()) return;
    const runId = `nov4-${++broadcastCount}`;
    broadcastRun = runId;
    farewellPhase = "preparing";
    const applyStart = (start: StoryCueStart): void => {
        if (disposed || broadcastRun !== runId || farewellPhase === "complete") return;
        if (start === "playing") {
          farewellPhase = "playing";
          sayAuto(STORY_LINES.farewellPlaying);
          if (!tuned) port.setGain("vo.nov4.signoff", FAREWELL_DUCK_DB);
        } else if (start === "unavailable") {
          farewellPhase = "unavailable";
          broadcastRun = null;
          sayAuto(STORY_LINES.farewellUnavailable);
        } else {
          farewellPhase = "idle"; // interrupted (power off, restart): replayed on the next power on
          broadcastRun = null;
        }
        emit({ type: "broadcast.status", status: prerender ? prerender.status() : "idle", phase: farewellPhase });
        render();
    };
    // A rejected or throwing playCue (including a failing prepare/render) of the current run is the same
    // as "unavailable" (transcript path); a superseded run is ignored by the runId check above.
    let started: Promise<StoryCueStart>;
    try {
      started = port.playCue({ cueId: "vo.nov4.signoff", runId, prepare: (signal) => freshBuffer(signal) });
    } catch (error) {
      started = Promise.reject(error);
    }
    started.then(applyStart, () => applyStart("unavailable"));
  }

  /** Cancels a broadcast that has not started playing (calibration changed while preparing). */
  function cancelPreparingBroadcast(): void {
    if (farewellPhase !== "preparing") return;
    broadcastRun = null;
    farewellPhase = "idle";
    port.stopCue("vo.nov4.signoff");
    if (prerender && prerender.status() === "loading") prerender.cancel();
    emit({ type: "broadcast.status", status: prerender ? prerender.status() : "idle", phase: farewellPhase });
  }

  function farewellComplete(): void {
    if (farewellPhase === "complete") return;
    farewellPhase = "complete";
    broadcastRun = null;
    farewellDoneAt = now();
    farewellReadStep = 0;
    pendingLine = null;
    say(STORY_LINES.farewellDone);
  }

  // --- calibration validity -------------------------------------------------------------------

  function checkCalibration(): void {
    if (calibration === null || recheck === "active" || recheck === "passed") return;
    const relevant =
      (beat === "wait" && (waitPhase === "companionship" || waitPhase === "complete")) ||
      (beat === "farewell" && (farewellPhase === "idle" || farewellPhase === "preparing"));
    if (!relevant) return;
    const valid = calibrationValid();
    if (!valid && recheck === "none") {
      recheck = "needed";
      cancelPreparingBroadcast();
      say(STORY_LINES.calibrationChanged);
    } else if (valid && recheck === "needed") {
      recheck = "none";
    }
  }

  function beginRecheck(): void {
    recheck = "active";
    say(STORY_LINES.recheckIntro);
    engineering("E"); // Service Mode with the RC detector; D and E are both judged on these renders
    port.goTo("analyzer");
  }

  function finishRecheck(): void {
    recheck = "none";
    finishCalibration();
  }

  // --- task results ---------------------------------------------------------------------------

  /** Latches the task the current step waits for when a valid PASS holds. Never changes beat or view. */
  function judge(): void {
    if (latest === null) return;
    if (recheck === "active") {
      if (validPass("D") && validPass("E")) {
        recheck = "passed";
        sayAuto(STORY_LINES.waitTaskE);
      }
      return;
    }
    const id = activeTask();
    if (id === null) return;
    // Task E is only passed together with Task D, both judged on the Service Mode render (S1).
    const holds = validPass(id) && (id !== "E" || validPass("D"));
    // A Tau or cutoff change after a pass returns the step to `active`: D (and for E, D too) must pass again.
    if (step === "passed" && (id === "D" || id === "E") && !holds) setStep(id, "active");
    if (step !== "active" || !holds) return;
    const fresh = !tasks[id];
    if (fresh) {
      tasks[id] = true;
      emit({ type: "task.latched", task: id, result: latest.confirmed[id] });
    }
    setStep(id, "passed");
    if (id === "B") {
      unlock("carrier-and-sidebands");
      if (tuned && !boboSeen) {
        boboSeen = true;
        sayAuto(STORY_LINES.staticBobo);
      }
    }
    if (id === "C") {
      sayAuto(STORY_LINES.stormTaskC);
      unlock("bandwidth-and-sound-quality");
    }
    if (id === "D" && fresh) sayAuto(STORY_LINES.waitTaskD);
    if (id === "E" && fresh) sayAuto(STORY_LINES.waitTaskE);
  }

  function onTasks(update: TaskMonitorUpdate | null): void {
    if (disposed || !begun) return;
    advanceClock();
    readTuned();
    if (update === null) {
      latest = null; // the host reset its results (power off, invalidation): nothing to judge
    } else {
      lastSeen = Math.max(lastSeen, update.generation);
      if (update.generation > floor && (latest === null || update.generation >= latest.generation)) latest = update;
    }
    judge();
    progress();
    render();
  }

  // --- transitions ----------------------------------------------------------------------------

  function checkNaming(): void {
    if (beat !== "listener" || named || reading() || greetings === 0 || !photoViewed) return;
    named = true;
    say(STORY_LINES.listenerNaming);
    cutscene({ id: "ill2", captionId: "cap.ill2" });
  }

  function progress(): void {
    checkCalibration();
    for (let guard = 0; guard < 8; guard++) {
      const before = beat;
      checkNaming();
      if (beat === "wait" && waitPhase === "companionship" && recheck === "none") {
        if (companionMs >= COMPANIONSHIP_LINE_1_MS && !line5) {
          line5 = true;
          sayAuto(STORY_LINES.wait5s);
        }
        if (companionMs >= COMPANIONSHIP_LINE_2_MS && !line9) {
          line9 = true;
          sayAuto(STORY_LINES.wait9s);
          void port.playCue({ cueId: "sfx.tape.click", runId: "wait-record-click" }).catch(() => undefined);
          cutscene({ id: "ill5", captionId: "cap.ill5" });
        }
        if (companionMs >= COMPANIONSHIP_MS) waitPhase = "complete";
      }
      if (beat === "wait" && waitPhase === "complete" && recheck === "none" && allTasks() && calibrationValid() && !reading()) {
        enterFarewell();
      }
      if (beat === "farewell" && farewellPhase === "idle" && recheck === "none" && !reading()) startBroadcast();
      if (beat === "storm" && tapeRun && tapeRun.unavailable && !tapeRun.cut && now() - tapeRun.startedAt >= NOV3_FALLBACK_CUT_MS) {
        tapeCut(tapeRun.runId);
      }
      if (beat === before) return;
    }
  }

  function onContinue(): void {
    if (!continueState().available) return;
    if (recheck === "passed") {
      finishRecheck();
      return;
    }
    if (beat === "static") enterListener();
    else if (beat === "listener") enterStorm();
    else if (beat === "storm") {
      if (step === null) beginC();
      else enterWait();
    }
    else if (beat === "farewell" && farewellPhase === "complete") {
      if (farewellReadStep++ === 0) say(STORY_LINES.farewellGoodnight);
      else enterEnding();
    }
    else if (beat === "wait" && waitPhase === "D") {
      waitPhase = "E";
      setStep("E", "intro");
      say(STORY_LINES.waitIntroE);
    } else if (beat === "wait" && waitPhase === "E") {
      waitPhase = "companionship";
      step = null;
      companionMs = 0;
      finishCalibration();
    }
  }

  function onBegin(): void {
    if (recheck === "needed") beginRecheck();
    else if (beat === "wait" && waitPhase === "D" && step === "intro") beginD();
    else if (beat === "wait" && waitPhase === "E" && step === "intro") beginE();
  }

  function showHome(): void {
    if (beat !== "ending" || homeShown) return;
    homeShown = true;
    say(STORY_LINES.endingHome);
    cutscene({ id: "ill6", captionId: "cap.ill6" });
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
          // The host clears every illustration on power off: the promises count as settled (Req 9.20).
          // Their flags (photoViewed, named, caseBackRead, line9) already hold, so no gate needs a replay.
          pendingCuts.clear();
          // New epoch: no render requested before the power off may count.
          startEpoch();
          if (beat === "static") heldMs = 0;
          if (beat === "storm" && tapeRun && !tapeRun.cut) tapeRun = null; // the host cleared the tape audio
          if (beat === "wait" && waitPhase === "companionship" && prerender?.status() === "loading") prerender.cancel();
          if (beat === "farewell" && farewellPhase !== "complete") {
            broadcastRun = null;
            farewellPhase = "idle";
          }
          if (beat === "ending") showHome();
        }
        break;
      case "view.changed":
        if (event.view === "analyzer") unlock("using-the-service-analyzer");
        readers.clear(); // the host closes every reader on a view change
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
        // Basic repair notes are always available. The cassette unlocks after its cut, independent
        // of engineering; unavailable objects cannot pause the story.
        if (trackReaders && (event.id !== "desk-note" || deskNoteAvailable() && (event.side !== "back" || deskPhotoAvailable())) && (event.id !== "cassette-case" || cassetteAvailable())) {
          readers.add(event.id);
        }
        break;
      case "object.closed":
        readers.delete(event.id);
        break;
      case "chapter.actionPressed":
        if (event.beat !== beat) break;
        if (event.action === "Continue") onContinue();
        else if (event.action === "Begin calibration") onBegin();
        else if (beat === "storm" && event.action === "Play the tape" && (tapeRun === null || tapeRun.cut) && !cutReached) startTape();
        else if (beat === "farewell" && event.action === "Stay with Bobo" && farewellPhase === "complete") onContinue();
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
          sayAuto(STORY_LINES.farewellUnavailable);
        }
        break;
      case "transcript.completed":
        // Req 6.4, 6.11: while a calibration recheck is pending or running the farewell is held, so a
        // transcript end must not complete it (it would also leave `recheck` stuck at `needed`).
        if (event.cueId === "vo.nov4.signoff" && beat === "farewell" && recheck === "none") farewellComplete();
        break;
      case "idle.tick":
        // Important ending lines remain until the player continues and switches off.
        break;
      default:
        break;
    }

    // Tuned-state reactions (no control is ever written).
    if (wasTuned !== tuned) {
      if (beat === "static") {
        if (!tuned) heldMs = 0;
        if (tuned && tasks.B && !boboSeen) {
          boboSeen = true;
          say(STORY_LINES.staticBobo);
        } else if (tuned) hint(STORY_LINES.staticTuned);
        else if (boboSeen) hint(STORY_LINES.staticLost);
      } else if (beat === "listener" && !tuned && power) hint(STORY_LINES.listenerLost);
      else if (beat === "wait" && waitPhase === "companionship" && !tuned && power) hint(STORY_LINES.waitAway);
      else if (beat === "farewell" && farewellPhase === "playing") port.setGain("vo.nov4.signoff", tuned ? 0 : FAREWELL_DUCK_DB);
    }
    if (beat === "static" && power && !tuned && event.type === "tuning.committed") {
      hint(mapDialToScaled(event.frequencyKhz).stationId === "B" ? STORY_LINES.staticWhistle : STORY_LINES.staticTaskB);
    }
    judge();
    progress();
    render();
  }

  const unsubscribeTasks = port.onTaskResults(onTasks);
  const onAbort = (): void => dispose();
  port.signal.addEventListener("abort", onAbort, { once: true });

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    pendingCuts.clear();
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
