import type { ReceiverStateData, RenderResult, RfBandwidthSetting, TaskResult, TaskMonitorUpdate, StoryDirectorSnapshot, StoryDirectorEvent } from "../receiver";
import type { CutsceneOutcome, CutsceneRequest } from "../storybook/scenes";

export type StoryBeat = "intro" | "static" | "listener" | "storm" | "wait" | "farewell" | "ending";
export type GameView = "workshop" | "radio" | "analyzer";
export type StoryAction = "Play the tape" | "Stay with Bobo" | "Play again" | "Begin calibration" | "Continue";
export type Presence = "hidden" | "faint" | "visible";
export type BoboPose = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type BroadcastCue = "vo.nov3.signoff" | "vo.nov4.signoff";
export type CueId = BroadcastCue | "music.storybook" | "amb.rain.loop" | "sfx.tape.click";
export type TaskId = "B" | "C" | "D" | "E";

export type GameEvent =
  | { type: "prologue.completed" }
  | { type: "power.changed"; on: boolean }
  | { type: "tuning.changed"; frequencyKhz: number; strength: number | null; locked: boolean }
  | { type: "tuning.committed"; frequencyKhz: number; locked: boolean }
  | { type: "filter.changed"; bandwidth: RfBandwidthSetting }
  | { type: "detector.committed"; tauUs: number }
  | { type: "audioFilter.committed"; cutoffHz: number }
  | { type: "view.changed"; view: GameView }
  | { type: "object.opened"; id: "desk-note" | "cassette-case" | "notebook"; side?: "front" | "back"; page?: string }
  | { type: "object.closed"; id: "desk-note" | "cassette-case" | "notebook" }
  | { type: "bobo.clicked"; presence: Presence }
  | { type: "chapter.actionPressed"; beat: StoryBeat; action: StoryAction }
  | { type: "transcript.opened" | "transcript.completed"; cueId: BroadcastCue }
  | { type: "cue.marker"; cueId: CueId; runId: string; marker: "cut" }
  | { type: "cue.ended"; cueId: CueId; runId: string }
  | { type: "cue.unavailable"; cueId: CueId; runId: string }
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
  deskNoteAvailable?: boolean;
  deskPhotoAvailable?: boolean;
  stormStage?: "tape" | "aftermath" | "calibration";
  bobo?: { presence: Presence; pose: BoboPose };
};

export type CueRequest =
  | { cueId: Exclude<CueId, "vo.nov4.signoff">; runId: string }
  | { cueId: "vo.nov4.signoff"; runId: string; prepare(signal: AbortSignal): Promise<AudioBuffer> };

export type CueStart = "playing" | "unavailable" | "interrupted";

export interface GameSessionPort {
  readonly signal: AbortSignal;
  getReceiver(): Readonly<ReceiverStateData>;
  getMeasurement(): RenderResult | null;
  getTaskResults(): TaskMonitorUpdate | null;
  onTaskResults(listener: (update: TaskMonitorUpdate | null) => void): () => void;
  beginTaskEpoch(): void;
  now(): number;
  setEngineeringTask(task: TaskId): void;
  onMeasurement(listener: (result: RenderResult | null) => void): () => void;
  goTo(view: GameView): void;
  present(story: StoryPresentation): void;
  showCutscene(request: CutsceneRequest, stormRunId?: string): Promise<CutsceneOutcome>;
  openRecordingPhoto(): Promise<CutsceneOutcome>;
  playCue(request: CueRequest): Promise<CueStart>;
  stopCue(cueId: CueId): void;
  setGain(cueId: CueId, gainDb: number): void;
  restart(): void;
}

export interface DirectorAdapter {
  onEvent(event: GameEvent): void;
  // P1 adapters may expose only results from the live receiver session.
  getTaskResult?(task: TaskId): TaskResult | undefined;
  getSnapshot?(): StoryDirectorSnapshot;
  subscribe?(listener: (event: StoryDirectorEvent, snapshot: StoryDirectorSnapshot) => void): () => void;
  dispose?(): void;
}

export type ConnectDirector = (port: GameSessionPort) => DirectorAdapter;
