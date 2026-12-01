# Design Document

## Overview

Feature: `story-progression-p0`, Phase 1 (Story_Director, task epoch, port wiring, tests, Phase 1 contract text). Phases 2 and 3 are listed under "Later phases".

Root cause (review 2, 2026-12-01): `onTasks` latched a confirmed PASS and, in the same call, changed the engineering context, the view and the wait phase. Tau 200 us and cutoff 2000 Hz, carried over from `storm`, already lie inside the Task D and Task E pass regions. The host measurement feed (`src/service-bench/measurement-feed.ts`) requests a confirmation re-render 180 ms after a `taskX.confirming` result when the settings are unchanged, with no player input. Tasks D and E therefore latched back to back and the companionship wait started on its own. Illustrations were fire-and-forget, so they paused nothing. Bobo showed in `static` before Task B, and the storm tape started on `storm` entry.

Design in one paragraph: engineering judgement and story progression are separate (D1). A task is latched from a Valid PASS and that only moves its step to `passed`. The story advances only on the player's `Continue`, which is offered only while a Valid PASS still holds for the current settings (D2) and nothing is being read. Tasks D and E start only on `Begin calibration`. Each task context starts a new epoch. The calibration (Tau, cutoff) is recorded on the Continue after Task E and the farewell starts only while it is valid (D3). No receiver control is ever written (D4).

Scope and ownership:

- Changed by Kiro: `src/receiver/storyDirector.ts`, `src/receiver/taskMonitor.ts` (`state` field, `beginEpoch()`), `src/receiver/dataInterface.ts` (one exported function, `beginTaskEpoch`), tests under `tests/unit/`, and `docs/game-design/integration-contract.md` plus handoff docs (documentation only).
- Not changed: `src/game-host/*`, `src/service-bench/*`, `src/game-preview/*`, `src/storybook/*` (Codex). DSP algorithms, thresholds, evaluators, `withConsecutivePass`, frequency mapping, cue ids, beat list, task list (Req 1.8, 1.9, 12.2, 12.3).
- The host already renders `presentation.action` as a generic button label and returns it as `chapter.actionPressed`, so `Begin calibration` and `Continue` work at runtime without host changes. Typing, `object.closed`, `trackReaders`, the epoch method and control locking need Codex changes (see "Contract changes for Codex (Phase 1)").
- Agents do not run typecheck, tests or build, and make no claim that they pass (Req 12.6).

## Architecture

```mermaid
flowchart LR
  UI[Player UI\nradio, analyzer, readers, illustrations]
  Host[Game Host - Codex\nmountGameHost, makePort]
  SD[Story_Director\nconnectStoryDirector]
  DI[Data interface\ndataInterface.ts]
  TM[Task_Monitor\nshared monitor]
  RS[Render scheduler\nrequestRender]
  Feed[Measurement feed\n180 ms confirmation re-render]

  UI -- controls, committed events --> Host
  Host -- StoryGameEvent --> SD
  SD -- present, goTo, showCutscene, playCue,\nsetEngineeringTask, beginTaskEpoch? --> Host
  Host -- getTaskResults, onTaskResults --> DI
  Host -- beginTaskEpoch --> DI
  DI -- beginEpoch --> TM
  Feed -- requestRender --> DI
  DI --> RS
  RS -- RenderResult --> TM
  TM -- TaskMonitorUpdate with state --> DI
  DI -- updates --> Host
  Host -- onTaskResults --> SD
```

The director never imports the host and never writes a receiver control. Its only receiver-side calls are `setEngineeringTask` and the optional `beginTaskEpoch`.

### Beat and task-step flow

```mermaid
stateDiagram-v2
  [*] --> static_active: power on, enterStatic (epoch B)
  static_active --> static_passed: valid PASS B
  static_passed --> static_active: settings leave pass region (Continue hidden)
  static_passed --> listener: Continue (B valid, Bobo held 2 s)
  listener --> storm: Continue (named)
  storm --> storm_passed: valid PASS C (epoch C on entry)
  storm_passed --> wait_D_intro: Continue (C valid, cut heard, case read)
  wait_D_intro --> wait_D_active: Begin calibration (epoch D, analyzer)
  wait_D_active --> wait_D_passed: valid PASS D
  wait_D_passed --> wait_E_intro: Continue (D valid)
  wait_E_intro --> wait_E_active: Begin calibration (epoch E)
  wait_E_active --> wait_E_passed: valid PASS E
  wait_E_passed --> companionship: Continue (D and E valid), record calibration, epoch C, radio view
  companionship --> farewell: 12 s tuned time, B to E latched, calibration valid, not reading
  companionship --> recheck_needed: Tau or cutoff differs from calibration
  farewell --> recheck_needed: differs while idle or preparing (broadcast cancelled)
  recheck_needed --> companionship: settings return to calibration
  recheck_needed --> recheck_active: Begin calibration (epoch E, analyzer)
  recheck_active --> recheck_passed: valid PASS D and E
  recheck_passed --> companionship: Continue, record calibration
  farewell --> ending: Stay with Bobo (broadcast complete)
  ending --> [*]: Play again
```

`recheck_passed` returns to whichever of companionship or farewell was current. Completed task records are never cleared (Req 2.12, 5.8).

## Components and Interfaces

### Story_Director (`src/receiver/storyDirector.ts`)

`connectStoryDirector(port, options): StoryDirectorAdapter`. Pure TypeScript, no DOM.

**Valid PASS (Req 5.14 to 5.16).** `validPass(task)` is true when all hold:

1. The newest accepted update `latest` has `generation > floor` (the epoch floor).
2. `latest.state` is present. A missing `state` never counts.
3. `latest.state` equals the current receiver on the judgement-relevant keys `power`, `tuningKhz`, `rfBandwidthSetting`, `serviceMode`, `detectorMode`, `detectorTauUs`, `audioLpfCutoffHz` (`sameRenderEvidence`). Volume and antenna angle are not compared (MVP fixed antenna).
4. `latest.confirmed[task].status === "PASS"` (two consecutive valid renders, `withConsecutivePass`, unchanged).

Because the comparison is made on every `snapshot()` and `render()` against the live receiver, a change of a relevant setting hides Continue at once, before any new render (Req 2.8). `continueBlockedReason`: `reading`, `story` (story condition not met, such as the 2 s hold or naming), `confirming` (no snapshot yet, or reason key ends in `.confirming`), `settings-changed` (snapshot differs), `not-passed`.

**Task steps and Continue (Req 1, 2, 3).**

| Beat / phase | Step | Action shown | Continue needs | On Continue |
|---|---|---|---|---|
| `static` | active, passed | `Continue` | valid PASS B, power, tuned, hold >= 2 s | `listener` |
| `listener` | none | `Continue` | named, not reading | `storm` (epoch C) |
| `storm` | active, passed | `Play the tape`, then `Continue` | valid PASS C, cut heard with C latched, case back read | `wait` (step D `intro`) |
| `wait` D | intro, active, passed | `Begin calibration`, `Continue` | valid PASS D | Task E intro |
| `wait` E | intro, active, passed | `Begin calibration`, `Continue` | valid PASS D and E | record calibration, epoch C, `radio`, companionship |
| recheck | needed, active, passed | `Begin calibration`, `Continue` | valid PASS D and E | record calibration, epoch C, `radio` |

`beginD` runs `engineering("D")`, which starts an epoch and selects Task D, then `goTo("analyzer")`. `beginE` starts an epoch and selects Task E; the analyzer stays open. `beginRecheck` selects Task E, which is Service Mode with the RC detector, so both D and E are judged on its renders. `detectorMode "rc"` is latched by the host from the first Task D context and the director never clears it (Property 20).

**Epoch (Req 5).** `engineering(task)`:

1. `floor = max(floor, lastSeen)`; `latest = null`. This is the director-side floor (always applied).
2. `port.beginTaskEpoch?.()` is called when the port provides it. This clears the shared monitor's history (see below).
3. `port.setEngineeringTask(task)`.

The order matters: the epoch is started before the context is selected, so the render the context change triggers belongs to the new epoch. An epoch also starts on power off (director-side floor, plus `notifyPowerChanged(false)` in the data interface, which already resets the monitor). The director never resets a control and never clears latched tasks, notebook pages or cutscene records.

**Two-level guarantee.**

- With `beginTaskEpoch` on the port: both renders of a confirmed PASS were requested after the epoch (Req 5.2 to 5.4, Property P3 full).
- Without it (older host, or a port that omits it): only the director-side floor applies. Updates at or below the floor are ignored, but the monitor's two-render history is not cleared. A confirmed PASS can then be built from one render requested before the epoch and one after. It still requires `generation > floor` for the update, `state` equal to current settings, and the pre-epoch render passing in its own recorded context. History isolation is guaranteed only when the port method exists. Phase 1 tests cover both paths and assert the weaker guarantee explicitly rather than hiding it.

**Reading (Req 9).** `reading() = overlays > 0 || (trackReaders && readers.size > 0)`.

- `overlays` counts illustration promises in flight except `ill3` (the storm tape dock runs beside the tape). Each promise decrements when it settles with `finished`, a player skip or `interrupted`, or when it rejects.
- `readers` holds ids from `object.opened`, removed by `object.closed`, cleared by `view.changed`. It is used only when `trackReaders: true`. Without it a host that emits no close events cannot soft-lock the story (Req 9.15).
- While reading: the static hold and the companionship time do not accumulate (`advanceClock`), Continue is hidden, naming and the farewell start wait, and story lines are deferred.

**Lines (Req 8).** `say` (player caused): shown at once, or deferred while reading. `sayAuto` (measurement or timer caused): deferred while reading or while the current story line is younger than `STORY_LINE_HOLD_MS` (4000 ms). `hint` (reactive tuning feedback): dropped in those cases. Deferred lines flush on the next event, task update or the host's 1 s `idle.tick`. The hold is only a minimum display time. Task intros, the photo, the cassette case, illustrations, naming and the farewell wait for player confirmation or an illustration outcome and are never skipped by a timer.

**Calibration validity (Req 6).** `calibration = { detectorTauUs, audioLpfCutoffHz }` is recorded on the Continue after Task E and after a recheck. `calibrationValid()` compares it with the live receiver. `checkCalibration()` runs on every event and update:

- companionship or farewell with `farewellPhase` idle or preparing, and `recheck === "none"`: a mismatch sets `recheck = "needed"`, cancels a preparing broadcast (`stopCue`, `prerender.cancel()`), and pauses the companionship time.
- `recheck === "needed"` and the settings return to the record: `recheck = "none"`.
- Broadcast playing or complete: a change only ducks (`FAREWELL_DUCK_DB`), with no re-render.
- `startBroadcast` requires `power && calibrationValid()`. `farewellUnlocked` requires B to E latched, `waitPhase === "complete"` and `calibrationValid()`. The cue id `vo.nov4.signoff`, the pre-render and the host audio wiring are unchanged. The clean source file is never played.

**Control availability (snapshot only; the UI enforces it, Req 4).**

| Situation | Tau | Cutoff |
|---|---|---|
| Before `wait` (no calibration yet) | off, `before-task-d` | off, `before-task-e` |
| Task D or E intro, recheck `needed` | off, `press-begin` | off, `press-begin` |
| Task D active or passed | on | off, `before-task-e` |
| Task E active or passed | on | on |
| Recheck active or passed | on | on |
| Calibration recorded, no recheck | off, `calibration-complete` | off, `calibration-complete` |

**Narrative pacing (Req 7).** Bobo is `hidden` in `static` until B is latched and the station is tuned. The desk note and photo are available from `listener` (`deskNoteAvailable`); photo events before `listener` are ignored. The cassette case is available only after the tape reached the cut with C latched (`cutHeardWithC`), or later beats after a cut. `storm` entry no longer starts the tape; `Play the tape` does (Req 7.8, 7.9). Naming (`ill2`) waits until `ill1` closes and nothing is read; the farewell waits while `ill5` is open.

### Task_Monitor epoch API (`src/receiver/taskMonitor.ts`)

- `TaskMonitorUpdate.state?: Readonly<ReceiverStateData>`: the snapshot the generation was requested with (`entry.context.state`). Optional so older fakes compile; the director rejects an update without it.
- `TaskMonitor.beginEpoch(): void`: clears the two-render history and `last`, sets `floor = max(floor, newestRequested, lastIngested)`, clears the recorded contexts. Same effect as `reset()`; the separate name documents intent (Req 5.1 to 5.4). Results of generations requested before it are ignored by `ingest` because their context is gone and `g <= floor`. It touches no receiver control.
- The two-consecutive-valid-render rule, evaluators and thresholds are unchanged (Req 1.8).

### Data-interface export (`src/receiver/dataInterface.ts`)

```ts
/** New task epoch (story-progression-p0): clears the shared Task_Monitor history and context records.
 *  Receiver controls and story records are untouched. Idempotent. */
export function beginTaskEpoch(): void {
  monitor().beginEpoch();
}
```

It is re-exported through `src/receiver/index.ts` (`export * from "./dataInterface"`), so `service-bench` and `game-host` can import it from `../receiver`. A render already in flight when the epoch starts is requested before the epoch: `ingest` drops it (its context was cleared). The scheduler is not cancelled, so the pending render of the same generation still completes for the display.

### StoryPort addition (`StoryPort` in `storyDirector.ts`)

Chosen design: an optional port method.

```ts
export interface StoryPort {
  // ...existing members unchanged...
  /** Optional. Starts a new Task_Monitor epoch (history and contexts cleared). The director calls it
   *  before setEngineeringTask. When absent, the director relies on its own epoch floor only. */
  beginTaskEpoch?(): void;
}
```

Alternatives considered:

| Option | Result |
|---|---|
| Required port method | Breaks Codex's current `GameSessionPort` type and every existing fake. Rejected (Req 12.1: additive). |
| Director imports `beginTaskEpoch` directly from `dataInterface` | Couples the pure director to the shared singleton monitor and breaks isolated tests. Rejected. |
| Optional port method, director floor as fallback | Additive, testable with fakes, strongest guarantee when the host wires it. **Chosen.** |

Codex's host implements it in `makePort`: `beginTaskEpoch() { if (!signal.aborted) beginTaskEpoch(); }` using the export from `../receiver`.

## Data Models

```ts
export type StoryAction =
  | "Play the tape" | "Stay with Bobo" | "Play again"
  | "Begin calibration" | "Continue";                       // last two new

export type TaskStep = "intro" | "active" | "passed";
export type RecheckState = "none" | "needed" | "active" | "passed";
export type ContinueBlockedReason = "confirming" | "settings-changed" | "not-passed" | "reading" | "story";
export type ControlLockReason = "before-task-d" | "before-task-e" | "press-begin" | "calibration-complete";

export interface ControlAvailability { readonly enabled: boolean; readonly reasonKey: ControlLockReason | null }
export interface Calibration { readonly detectorTauUs: number; readonly audioLpfCutoffHz: number }
export interface LatestTaskResults {
  readonly generation: number;
  readonly matchesCurrentSettings: boolean;   // update.state equals current judgement-relevant settings
  readonly confirmed: Readonly<Record<MvpTaskId, { status: TaskResult["status"]; reasonKey: string }>>;
}

// StoryDirectorSnapshot, additions (existing fields unchanged)
readonly activeTask: MvpTaskId | null;        // D or E during a recheck: "E"
readonly taskStep: TaskStep | null;
readonly continueAvailable: boolean;
readonly continueBlockedReason: ContinueBlockedReason | null;   // null when available or no Continue step
readonly recheck: RecheckState;
readonly calibration: Calibration | null;
readonly calibrationValid: boolean;
readonly reading: boolean;
readonly deskNoteAvailable: boolean;
readonly cassetteAvailable: boolean;
readonly latestTaskResults: LatestTaskResults | null;
readonly controls: Readonly<{ detectorTauUs: ControlAvailability; audioLpfCutoffHz: ControlAvailability }>;

// Events and options (additions)
StoryGameEvent:        { type: "object.closed"; id: StoryObjectId }
StoryDirectorEvent:    { type: "task.step"; task; step } | { type: "continue.changed"; available }
                     | { type: "reading.changed"; reading }
StoryPresentation:     deskNoteAvailable?: boolean
StoryDirectorOptions:  trackReaders?: boolean            // default false
StoryPort:             beginTaskEpoch?(): void
TaskMonitorUpdate:     state?: Readonly<ReceiverStateData>
TaskMonitor:           beginEpoch(): void
dataInterface:         beginTaskEpoch(): void
```

Constants: `STORY_LINE_HOLD_MS = 4000`, `STATIC_HOLD_MS = 2000`, `COMPANIONSHIP_MS = 12000`. New placeholder lines (`waitIntroE`, `calibrationChanged`, `recheckIntro`) are pending story review.

## Correctness Properties

*A property is a characteristic that holds across all valid executions.* Each is tagged **PBT** (fast-check, at least 100 runs, seeds recorded in the test output and the test file) or **Example/Integration** (fixed scenario).

1. **P1 (PBT). Progression only by player action or the hidden timer.** *For any* sequence of task updates, power events, tuning events and settings, the beat, the view (`goTo`) and the engineering context (`setEngineeringTask`) change only as a result of `Continue`, `Begin calibration`, `Play the tape`, `Stay with Bobo`, `Play again`, or the hidden companionship timer reaching 12 s with every gate satisfied. A task update alone never changes any of them. **Validates: Requirements 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 5.18**
2. **P2 (PBT). A task is latched only from a Valid PASS.** *For any* sequence of updates (including updates with no `state`, `generation <= floor`, `state` differing on a judgement-relevant key, or an unconfirmed status), `snapshot.tasks[t]` becomes true only when the newest accepted update has `confirmed[t].status === "PASS"`, `generation > floor`, `state` present and equal to the current settings on `power`, `tuningKhz`, `rfBandwidthSetting`, `serviceMode`, `detectorMode`, `detectorTauUs`, `audioLpfCutoffHz`. Once true it stays true (a later failure does not clear it). **Validates: Requirements 1.1, 2.12, 5.14, 5.15, 5.16**
3. **P3 (PBT with the real Task_Monitor). Epoch isolation.** *For any* interleaving of `noteRequest`, `ingest`, `beginEpoch` and results of old generations, a confirmed PASS reported after `beginEpoch()` has both of its renders requested after the epoch, and no result of a generation requested before the epoch is ever reported. With a port that lacks `beginTaskEpoch`, only the weaker director-side statement holds (update generation above the floor) and a test asserts exactly that. **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.14**
4. **P4 (PBT). Continue implies a Valid PASS and no reading.** *For any* reachable state, `continueAvailable === true` implies a Valid PASS for every task the current step needs (B in `static`, C in `storm`, D after D, D and E after E and in a recheck), no illustration or tracked reader is open, and the story condition of the step holds. **Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 6.9, 9.6, 9.18**
5. **P5 (PBT). Setting changes versus Continue.** *For any* state where Continue is available and *for any* change of `power`, `tuningKhz`, `rfBandwidthSetting`, `serviceMode`, `detectorMode`, `detectorTauUs` or `audioLpfCutoffHz` that alters the value, `continueAvailable` becomes false immediately and stays false until a newer Valid PASS for the new settings. *For any* change of only `volume` or `antennaAngleDeg`, `continueAvailable`, `recheck` and `continueBlockedReason` are unchanged. **Validates: Requirements 2.8, 2.9, 2.10, 2.11**
6. **P6 (PBT). Final broadcast needs a valid calibration.** *For any* sequence of Tau and cutoff changes during the companionship wait and `farewell`, `playCue({ cueId: "vo.nov4.signoff" })` is requested only while `calibrationValid` holds. A change while idle or preparing sets `recheck` to `needed`, pauses the companionship time and cancels a preparing broadcast. A change while playing or complete only ducks and triggers no re-render. **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.6, 6.11, 6.12**
7. **P7 (PBT). No hidden time while reading.** *For any* sequence of events with illustration promises (open, settle with `finished`, skip, `interrupted`) and tracked readers (open, close, `view.changed`), the static hold and the companionship time do not advance while an illustration other than `ill3` is on screen or a tracked reader is open. Naming and the farewell start only after the reading ends. **Validates: Requirements 7.2, 9.5, 9.7, 9.8, 9.10, 9.11, 9.16, 9.17, 9.19**
8. **P8 (PBT). The director never writes a receiver control** (existing Property 22, kept). *For any* event sequence, no receiver control (tuning, RF setting, Tau, cutoff, volume, antenna angle, power) differs from what the player set, and the port exposes no setter for them. Epochs and calibration records never reset a control. **Validates: Requirements 4.10, 5.7, 10.14**
9. **P9 (PBT with mutants). `detectorMode` stays `rc` from the first Task D context** (existing Property 20, kept). *For any* sequence after the first `setEngineeringTask("D")`, the director never requests a context that clears `detectorMode`. The existing mutant tests that remove the latch must still fail. **Validates: Requirements 5.19**
10. **P10 (Integration, real Task_Monitor and director). Zero player input never reaches `farewell`.** *For any* preset of Tau 200 us and cutoff 2000 Hz (carried over from `storm`), entering `wait` and then delivering only automatic confirmation re-renders (a new render after each `confirming` result with unchanged settings) and time, the story stays in `wait` with D at step `intro` and never reaches `farewell`. After `Begin calibration`, the pass is allowed after two valid renders and the story still waits for `Continue`. **Validates: Requirements 3.1, 3.2, 5.17, 5.18, 11.1, 11.2**
11. **P11 (PBT for availability flags, Example for the rest). Bobo, desk note and cassette are never early.** *For any* event sequence, Bobo stays `hidden` in `static` until Task B is latched and the station is tuned. `deskNoteAvailable` is false before `listener` and photo events before `listener` are ignored. `cassetteAvailable` is false until the tape reached the cut with Task C latched. The tape does not start on `storm` entry. **Validates: Requirements 7.1, 7.4, 7.5, 7.6, 7.8, 7.9**
12. **P12 (Example). Intro, controls and flow.** The Task D and E intros select no context until `Begin calibration`; Continue after D shows the E intro with the analyzer still on D; Continue after E records the calibration, leaves Service Mode, returns to `radio` and starts the companionship wait; a Tau change during Task E needs Task D to pass again; control availability and reason keys follow the table above. **Validates: Requirements 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 3.13, 3.14, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9**
13. **P13 (Example). Lines and snapshot.** Player-caused lines show at once, measurement-caused lines wait for `STORY_LINE_HOLD_MS`, hints are dropped while a young story line or a reader is up, deferred lines flush on the next event, and the snapshot and events listed in the data model are exposed. **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 10.12, 10.13, 10.15**

## Error Handling

- Update without `state`, or `state` differing on a judgement-relevant key: never counts; `continueBlockedReason` is `confirming` (no snapshot) or `settings-changed`.
- Update with `generation <= floor`, or an older generation than `latest`: ignored.
- `update === null` from the host (power off, invalidation, failed render clears the monitor): `latest = null`, nothing is judged, Continue hides.
- Illustration promise rejects or the host throws in `showCutscene`: treated as settled (`interrupted`), so the story cannot soft-lock (Req 9.20). A promise that never settles is a residual risk (see Risks).
- `port.beginTaskEpoch` absent or throwing: the director catches the exception, keeps the director-side floor and continues.
- `playCue` unavailable or interrupted: existing behavior kept (`farewellUnavailable` line with transcript, replay on next power on, `NOV3_FALLBACK_CUT_MS`).
- Power off: new epoch, `latest = null`, static hold reset, preparing broadcast cancelled. A render finishing after power off is dropped by the monitor floor and by the director floor.
- A throwing subscriber does not stop other subscribers (existing isolation).
- `dispose()` and abort remove listeners and cancel a loading pre-render.

## Testing Strategy

Agents do not run the commands. The developer runs, in order: `npm.cmd run typecheck`, `npm.cmd run test`, `npm.cmd run build`. Nothing is claimed as passing until then (Req 12.6).

### Update existing tests (Req 11.11, 11.12)

- `tests/unit/helpers/storyHarness.ts`:
  - `TaskMonitorUpdate` fakes include `state` (a copy of the harness receiver at request time). A flag allows building an update without `state` for the rejection test.
  - The port gets an optional `beginTaskEpoch` (spy, can be switched off to test the fallback path).
  - `playThrough` is rewritten to the new flow: power on, tune and pass B, hold 2 s, `Continue`; greet, open photo back, resolve `ill1` and `ill2`, `Continue`; `Play the tape`, deliver the cut marker, open the cassette back, resolve `ill4`, pass C, `Continue`; `Begin calibration`, pass D, `Continue`; `Begin calibration`, pass E, `Continue`; resolve `ill5` and advance 12 s of tuned time.
  - Illustration outcomes are controllable: `showCutscene` returns a promise the test resolves with `finished`, `skipped` or `interrupted`, or leaves pending to test the reading gate.
- `tests/unit/storyDirector.test.ts`: existing expectations moved to the `Begin calibration` / `Continue` flow. Kept: cancellation tests, nov3 and nov4 run-ID tests, Property 22 (no control written), Property 20 with mutants. New examples for P11 and P12, plus a test that an update built without `state` never latches or enables Continue.
- `tests/unit/storyDirector.property.test.ts`: fast-check properties P1, P2, P4, P5, P6, P7, P8, P9 with at least 100 runs each and the seed printed or fixed in the file (`{ numRuns: 100, seed }`). Generators produce event sequences, updates (with or without `state`, various generations) and setting changes.
- `tests/unit/taskMonitor.test.ts`: new tests for `beginEpoch()` (history cleared, floor raised, contexts cleared, results of earlier generations ignored, a confirmed PASS needs two renders after the epoch, `state` present on updates, controls untouched).

### New integration test (Req 11.1, 11.2, 11.14)

`tests/unit/storyDirector.integration.test.ts`:

- Real `createTaskMonitor`, real `connectStoryDirector`, a harness port whose `beginTaskEpoch` calls `monitor.beginEpoch()` and whose `setEngineeringTask` records the context.
- A small confirmation re-render driver mimicking `measurement-feed.ts`: when the latest update has `taskX.confirming` for the active task and the settings are unchanged, request another render (`noteRequest` then `ingest`) after 180 ms of fake time.
- Hand-built `RenderResult` fixtures supply only measured metric values, placed on either side of the evaluator thresholds, in the style of `taskMonitor.test.ts`. These fixtures make no DSP claim; DSP behavior is covered by the existing evaluator and SciPy reference tests.
- Scenarios: P10 (Tau 200 us, cutoff 2000 Hz preset, `wait` entered, zero input, never `farewell`); D PASS needs `Continue` to reach E; E PASS needs `Continue` to leave the analyzer; a setting moved out of the pass region hides Continue until a new Valid PASS; an old-epoch result, a stale generation and a pre-power-off result never advance the story; both paths of the epoch guarantee (`beginTaskEpoch` present and absent) with the weaker guarantee asserted explicitly.

### Coverage map

| Requirement group | Tests |
|---|---|
| 1, 2 | P1, P2, P4, P5, integration |
| 3, 4 | P12 examples |
| 5 | P3, taskMonitor `beginEpoch` tests, integration |
| 6 | P6, calibration examples |
| 7, 8 | P11, P13 examples |
| 9 | P7, controllable illustration promise |
| 10, 12 | P13, contract text review |
| 11 | all of the above, existing kept tests |

## Contract changes for Codex (Phase 1)

`docs/game-design/integration-contract.md` (and the handoff docs) must state:

- The additive Phase 1 interface listed in "Data Models" and the optional `StoryPort.beginTaskEpoch`.
- `Begin calibration` and `Continue` arrive as `chapter.actionPressed` with the matching `beat`; the director ignores an action whose beat differs from the current beat.
- The host needs, for correct behavior: the widened `StoryAction` union, `object.closed` emission together with `trackReaders: true`, `beginTaskEpoch` implemented in the port, the snapshot read to lock controls, and `deskNoteAvailable` rendered.
- That Phase 1 is not verified until the developer runs typecheck, tests and build.

Codex must change later (not in Phase 1, Req 12.3):

1. Widen `StoryAction` in `src/game-host/contracts.ts` with `"Begin calibration" | "Continue"`.
2. Emit `object.closed` when the desk note, cassette case or notebook closes, and pass `trackReaders: true` to `connectStoryDirector`.
3. Implement `beginTaskEpoch` in `makePort` by calling the export from `../receiver`.
4. Render `presentation.deskNoteAvailable`.
5. Use `snapshot.controls` to lock the Tau and cutoff knobs with the reason keys, and read `continueAvailable` and `continueBlockedReason` for the action button.

The Codex branch `codex/player-experience-polish` (`7e080f574fafe8a44486c286fd277ff38d213b46`) is not merged. Integration waits for a stable, documented interface.

## Risks

- A host illustration promise that never settles would pause the story. The host queue is expected to resolve on dismiss and clear (power off, restart); not verified in the browser.
- Reader pause is inactive until Codex emits `object.closed` and passes `trackReaders: true`.
- Without `beginTaskEpoch` on the port, monitor history is not isolated across epochs (see "Two-level guarantee").
- New lines (`waitIntroE`, `calibrationChanged`, recheck objectives) are placeholders for story review.
- `gameplay-flow.md` and `story-rewrite.md` still say Bobo appears while tuned and the tape starts on entry. They are synced in Phase 3.

## Later phases

- Phase 2, Receiver Core measurements (`carrierLossDb`, detector reference consistency, hint data, review-1 items): see Requirement 13. Refined before it starts, only after Phase 1 is verified.
- Phase 3, contracts and handoff (wiring spec, document sync, reviewer records): see Requirement 14. Refined before it starts.
