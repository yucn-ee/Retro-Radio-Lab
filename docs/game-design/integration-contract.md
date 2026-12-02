# Integration Contract: Story, Gameplay, Receiver and Audio

Current integrated evidence: §0e records verified gameplay and §0f the local media binding.
§0d and §5c remain the formal gameplay/measurement interfaces. Older status notes are historical.

Status: contract for Codex, updated for the feature `receiver-mvp-dsp` (`.kiro/specs/receiver-mvp-dsp/`, requirements and design approved). Names are proposals; Codex may rename them as long as the mapping stays one-to-one. Types below are the typed stubs Codex can build against before the DSP exists.

Related: `story-rewrite.md` (text, timeline, illustrations), `gameplay-flow.md` (rules, tasks, Notebook), `audio-cue-sheet.md` (cues), `../project-brief.md`, `../receiver-mvp-technical-review.md` (numbers behind every threshold).

## 0. Implementation status legend

| Tag | Meaning |
|---|---|
| **[TODAY]** | Exists in the repository now. |
| **[P0]** | To be implemented in batch P0 (shared state, tuning, filtering, demodulation, playback, render control, graph data). |
| **[P1]** | To be implemented in batch P1 (antenna, noise, RC detector, audio low-pass, task evaluators). |
| **[P2]** / **[P3]** | Later batches (picture book, Notebook content, free experiment mode). |

What exists today, stated plainly:

- **[TODAY]** Milestone 1 modules (`src/config`, `src/state/receiverState.ts`, `src/dsp`, `src/audio`, `src/verify`, `src/ui/spectrumView.ts`). Receiver_State there holds only `bpfCenterHz`, `bpfBandwidthHz`, `bpfSections`, `outputGain`.
- **[TODAY]** The game preview (`src/game-preview/*`, owned by Codex) imports **no** DSP, audio or state module and creates no `AudioContext`. Its dial (600-1600, step 10 today), signal meter and WIDE / MED / NARROW values (10 / 6 / 3, unitless) are fictional and make no sound.
- **[P0, shipped, tasks 3 to 8]** `src/receiver/index.ts` now exports the Receiver_State (`createReceiverState`, `ReceiverStateData`, `deriveM1State`, ranges and defaults), the Tuning_Mapper (`GAME_DIAL` with step 1, `STATION_WINDOWS`, `GUARD_DIAL_KHZ`, `mapDialToScaled`), the RF filter set (`RF_FILTER_TABLE`, `effectiveBandwidthHz`, `bpfSosForSetting`, `rfFilterResponse`), the render scheduler, `generateNoise`, the render pipeline (`ideal` detector mode only), measured spectra, `publishRenderResult`, `requestRender`, `onRenderResult`, `onRenderError`, `disposeRenderScheduler`, and the station cues (`cues.ts`, labelled by source). Not yet shipped (P1): antenna model, SNR, RC detector, hiss and Audio_LPF, the Task_Evaluators (`onTaskResults`), and the final broadcast. Browser acceptance of the P0 render path is pending (development log, Task 8.4). Codex can replace the section 6 stubs for the P0 parts.
- Nothing here claims real-time demodulation, continuous tuning or live filtering. All DSP runs as offline renders triggered by commit events (section 7).

### 0a. Codex action items from this revision (developer-approved corrections)

1. **Dial step: 10 → 1 kHz.** `src/game-preview/radio-settings.ts`'s `dial.step` changes from `10` to `1`; the range (600-1600) and the existing radio art are unchanged. This needs: (a) the knob drag/step-button gesture to quantise ten times finer (one dial-kHz per step instead of ten); (b) the frequency readout to show one more digit of precision so a 1 kHz change is visible; (c) `tuningKhz` validation in Receiver_State to accept any integer multiple of 1 kHz in range, not multiples of 10. No other control, view or asset changes.
2. **No RF_Filter setting is ever reset by the Story_Director.** The earlier open issue O-5 proposal (reset `rfBandwidthSetting` to `"wide"` on entering `storm`) is withdrawn. `antennaAngleDeg`, `rfBandwidthSetting` and every other control parameter carry over unchanged across every beat transition. If Codex's current story director code resets any control parameter on a beat transition, that code is removed.
3. **Task A no longer requires a specific RF_Filter setting.** `evaluateTaskA` depends only on measured SNR and correct tuning. Any UI hint text referencing "a narrower filter" for Task A should be reworded to reference the antenna only (see `gameplay-flow.md` Task A).
4. **Play time target: "5-10 minutes" → "about 10-15 minutes".** No UI text currently states a target time to the player; this affects only design documents and the submission write-up, not in-game content.

### 0b. MVP scope change 2026-11-30: no loop antenna, no Task A (overrides conflicting text in this contract)

Developer decision for the competition MVP. Item 3 of §0a no longer applies.

1. **Tasks are B, C, D, E** (letters unchanged). Gates (`BEAT_TASK_GATES` in `src/receiver/taskMonitor.ts`): `static` waits for Task B plus its existing story conditions; `storm` for Task C; `wait` for Task D then Task E, then the companionship wait; `farewell` for Tasks B to E plus the companionship wait. There is no Task A event, no Task A gate and no substitute PASS.
2. **Fixed antenna.** Story renders use `MVP_ANTENNA_POLICY` (gain 1 for Station A and B). `antennaAngleDeg` stays in `ReceiverStateData` and still validates `[0, 180)`, but changing it has no effect on any story render. The UI should not show an antenna control in the story. `antennaModel.ts`, `DIRECTIONAL_ANTENNA_POLICY` and `evaluateTaskA` exist for future use only.
3. **Still real:** Noise_Source, `snrDb` (measured, informational), `signalStrengthDb` (measured; 0 dB with the fixed gain), the Station B whistle, `dirDb`, `whistleLevelDb`, `qualityDb`.
4. **Task result interface (task 15, Receiver_Core, shipped in code, developer test run pending):**

```ts
import {
  requestRender,          // (state, request?: { broadcastIncludesAudioLpf?: boolean }) => generation
  onTaskResults,          // (fn: (u: TaskMonitorUpdate) => void) => unsubscribe
  getTaskResults,         // () => TaskMonitorUpdate | null
  notifyPowerChanged,     // (power: boolean) => void; false also resets task results
  MVP_TASK_IDS,           // ["B", "C", "D", "E"]
  BEAT_TASK_GATES,        // { static: ["B"], storm: ["C"], wait: ["D", "E"], farewell: ["B", "C", "D", "E"] }
  type TaskMonitorUpdate, // { generation, single: Record<"B"|"C"|"D"|"E", TaskResult>, confirmed: same }
} from "../receiver";
```

- Act on `confirmed`. `single` is the one-render result, for hints only.
- A task is `confirmed` PASS only after two consecutive valid renders both pass. `<task>.confirming` means the latest render passed and one more is needed.
- Never counted: a stale copy (it also clears the streak), a duplicate or older generation, a result whose generation was not requested through `requestRender`, any render requested before the last power off.
- Context reason keys, in addition to the evaluator keys: `taskB.offStation`, `taskC.offStation` (needs dial 1075-1084, Service_Mode off), `taskD.notServiceMode` (needs `serviceMode` and `detectorMode = "rc"`), `taskE.notRcMode`, `taskE.offStation` (needs the service signal or Station A), `task<X>.powerOff`.
- During Task E, call `requestRender(state, { broadcastIncludesAudioLpf: true })` for every commit, otherwise Task E stays `taskE.unavailable`.
- The monitor does not latch: the story director latches a PASS when it advances the beat.

5. **Task B is the entry-level tuning task** (developer decision 2026-11-30, option (a); 3 dB rule unchanged). Measured Pass_Region at Station A: WIDE and MEDIUM every window position (k = -5..+4, dial 1075..1084), NARROW k = -2..+2 (dial 1078..1082). Off-band positions, the guard 1085 and Station B never pass. Hint text should be about finding the station and reading the meter, spectrum and reception quality, not about precise fine-tuning. An earlier revision of this contract chain quoted MEDIUM k = -2..+1 and NARROW k = -1..+1; those were transcription errors (Technical_Review §6a).
6. **Confirmation render (Game Host action item).** One commit event gives one render, and a task needs two consecutive valid renders. So when the player has stopped on a passing setting there is only one result and `confirmed` stays `<task>.confirming`. The Game Host must then request the confirmation render itself; the player must never be asked to move a control again:
   - On an update whose `confirmed[id].reasonKey === "task<id>.confirming"` for a task of the current beat, call `requestRender(store.get(), sameOptions)` once for the unchanged state.
   - Send it after that update arrived, not in the same tick as the commit: two requests inside the 150 ms debounce collapse into one render.
   - Do it at most once per `confirming` update; if the state changed in between, the normal commit render already counts.
   - The DSP is deterministic (seeded noise), so the confirmation render of the same snapshot reproduces the first numbers. What the rule guards against is a single result that was stale, superseded, from before a power cycle or from a state the player had already left; it is not a second random draw.
7. **Task B to Task C flow.** Task B passes with any filter setting the player happens to use, and the setting carries over into `storm` unchanged. With WIDE carried over, Task C fails on interference at perfect tuning; switching to MEDIUM passes at dial 1078..1082 at least (MEDIUM's fidelity1700 is -3.23 dB at dial 1083, so a player there may need to tune back by one step, which Task B tolerates). This is a normal operation, not a dead end; measured in `tests/unit/taskCFixedAntenna.test.ts` ("Task B to Task C flow").
8. **Final_Broadcast (task 16, Receiver_Core; Node tests passed, browser playback and Chrome timing pending).** Rendered through the player's calibrated receive chain, never the clean file:

```ts
import {
  createFinalBroadcastPrerender, // (getState, deps?) => FinalBroadcastPrerender
  renderFinalBroadcast,          // (state, message, { antenna?, signal?, messageSource? }) => Promise<FinalBroadcastResult | null>
  finalBroadcastParamsOf,        // (state) => FinalBroadcastParams (pure, no render)
  FinalBroadcastCancelledError,
  FINAL_BROADCAST_LABEL,         // "AM pipeline render"
  FINAL_BROADCAST_STAND_IN_SOURCE,
  toAudioBuffer,                 // (samples) => AudioBuffer (browser), for playback
  type FinalBroadcastResult,     // { samples, sampleRate, lengthSamples, durationS, label, inputLabel, messageSource, params, renderMs }
  type FinalBroadcastStatus,     // "idle" | "loading" | "ready" | "error" | "cancelled"
} from "../receiver";

const pre = createFinalBroadcastPrerender(() => store.get()); // default loader: stand-in clip
```

   - Reads `power`, `tuningKhz`, `rfBandwidthSetting`, `detectorTauUs`, `audioLpfCutoffHz` from `getState()` when a render starts. Fixed antenna; `antennaAngleDeg` and `detectorMode` are not read (the RC detector is always used).
   - Chain: Station A carries the message (8000 Hz, m 0.8), Station B whistle and the seeded noise are present as in any station render. The RF_Filter sits at the player's dial: off-band (including 1085) the output is noise only; on the Station B window it is the whistle station. The story director should enter `farewell` only with the radio tuned to Station A (Task B to E already require it).
   - Start the pre-render when `farewell` becomes reachable (for example once Task E is confirmed and the companionship wait starts), show a loading state while `status()` is `loading`, and start playback only after `ready()` resolves.
   - Before playback: if `pre.isStale()` (the player changed tuning, RF setting, Tau or cutoff, or power is off), call `pre.restart()` and wait again. Never play a stale result.
   - `pre.cancel()` on power off or when leaving `farewell`: the loading render rejects with `FinalBroadcastCancelledError` (ignore it), its result is never published, and a later `start()` renders again. A superseded run (after `restart()`) never overwrites the newer one.
   - `status() === "error"`: show the failure (for example a missing clip) and offer a retry (`start()`).
   - `result.messageSource` is `FINAL_BROADCAST_STAND_IN_SOURCE` until the Nov. 4 sign-off audio exists: do not ship or describe it as the final broadcast. Pass the final audio through `deps.loadMessage` (|x| <= 1, 48 kHz, speech pre-filtered at 1700 Hz) and a `deps.messageSource` naming it.
   - Playback: `toAudioBuffer(result.samples)`; volume and fades are the playback mix. Render time for 35 s in Chrome is task 10.4 (pending); keep the loading state regardless.
- Interface check: the items above were checked against Codex's `codex/p1-receiver-integration` (8ecf430, exported to `.tmp-logs/codex/`): `src/game-host/contracts.ts`, `host.ts`, `audio.ts`, `src/service-bench/bench.ts`, `measurement-feed.ts`, `notebook-pages.ts`, `src/storybook/scenes.ts`, `docs/ui/game-host.md`, `p1-receiver-integration.md`, `storybook-player.md`, `storybook-integration-audit.md`. Codex already implements item 6 (confirmation render 180 ms after a `confirming` update of the selected engineering task).

9. **Story_Director (task 19.1, Receiver_Core; developer test run pending).** `src/receiver/storyDirector.ts`, exported from `src/receiver/index.ts`. It replaces the beat state machine of §11 for the MVP (no Task A).

```ts
import { connectStoryDirector } from "../receiver";
mountGameHost((port) => connectStoryDirector(port));            // default: stand-in Nov. 4 clip
// When the Nov. 4 sign-off exists:
mountGameHost((port) => connectStoryDirector(port, {
  loadMessage: loadNov4Signoff,                                  // Float32Array, |x| <= 1, 48 kHz, speech pre-filtered at 1700 Hz
  messageSource: "Nov. 4 sign-off, final",
}));
```

   - **Port.** `connectStoryDirector(port: StoryPort, options?)` uses only these `GameSessionPort` members: `signal`, `getReceiver`, `getTaskResults`, `onTaskResults`, `setEngineeringTask`, `goTo`, `present`, `showCutscene`, `playCue`, `stopCue`, `setGain`. The types (`StoryGameEvent`, `StoryPresentation`, `StoryCueRequest`, `CutsceneRequest`, ...) are structurally identical to `src/game-host/contracts.ts`; they carry a `Story` prefix only because `src/receiver/cues.ts` already exports `CueId`. The returned adapter satisfies `DirectorAdapter` (`onEvent`, `getTaskResult`, `dispose`) and adds `getSnapshot()` and `subscribe(listener)`. It disposes itself when `port.signal` aborts (Play again).
   - **Inputs it reads.** `prologue.completed`, `power.changed`, `tuning.changed` / `tuning.committed`, `view.changed`, `bobo.clicked`, `object.opened` (`desk-note` back, `cassette-case` back), `chapter.actionPressed`, `cue.marker` / `cue.ended` / `cue.unavailable`, `transcript.completed`, `idle.tick`, and `port.onTaskResults` (`confirmed` only). It reads `port.getReceiver()` for power and tuning (`tuned` = power and dial inside the Station A window 1075-1084). Events before `prologue.completed` are ignored.
   - **Beats and gates.**

| Beat | On entry (port calls) | Leaves when |
|---|---|---|
| `intro` | none | `power.changed{on}` after the prologue |
| `static` | `setEngineeringTask("B")` | Task B confirmed PASS AND the station held tuned 2000 ms continuously |
| `listener` | none | naming done (one `bobo.clicked{visible}` while tuned AND desk note back viewed), then `chapter.actionPressed{listener, "Play the tape"}` |
| `storm` | `setEngineeringTask("C")`, `playCue vo.nov3.signoff` (runId `nov3-<n>`), `showCutscene(ill3, runId)` | Task C confirmed PASS AND a tape run reached its cut while C was latched AND the cassette case back was read |
| `wait` | `setEngineeringTask("D")`, `goTo("analyzer")` | D confirmed -> `setEngineeringTask("E")`; E confirmed -> `setEngineeringTask("C")` (leaves Service Mode), `goTo("radio")`, pre-render starts; then 12000 ms accumulated tuned time |
| `farewell` | `playCue vo.nov4.signoff` with `prepare(signal)` (Task 16 pre-render) | Current-run end or accepted transcript, quiet pause, then two explicit Continue actions (§0g) |
| `ending` | `stopCue("vo.nov4.signoff")` | `power.changed{off}` or `idle.tick{idleMs >= 20000}` -> Home (`ill6`), action "Play again" (the host restarts) |

   - **Task results.** A task is latched only from an `onTaskResults` update whose `confirmed[task].status` is `"PASS"`, and only while the beat waits for it (`static` B, `storm` C, `wait` D then E). A PASS of another task, `<task>.confirming`, `NOT_YET` or `null` never latches anything. Latched tasks are never un-latched. No PASS is ever synthesised. Task A does not exist.
   - **Controls.** The director never writes a receiver control. `setEngineeringTask` is its only receiver-side call; per Codex's implementation it changes only `serviceMode` and (D, E) `detectorMode = "rc"`, which then stays `"rc"` because B and C keep the current mode. Covered by Property 22 (no-silent-reset part) and Property 20 (latch) in `tests/unit/storyDirector.property.test.ts`, each with a host mutant that the property detects. If the host ever changes `setEngineeringTask` to reset `detectorMode` on B or C, the latch breaks: keep the current behaviour.
   - **Companionship wait.** Accumulated only while tuned, from `now()` at each event (the host's 1 s `idle.tick` keeps it moving). No number is ever presented: objective "Stay with Bobo.", lines at 5 s and 9 s, `sfx.tape.click` and `ill5` at 9 s. Leaving the station pauses it.
   - **Final_Broadcast.** The pre-render (`createFinalBroadcastPrerender(() => port.getReceiver())`) starts when Task E is confirmed. `prepare(signal)` waits for it, restarts it if it is stale (any calibration change) or empty (rendered with the radio off), and returns `toAudioBuffer(result.samples)`; an abort cancels a loading render. `"interrupted"` (power off) returns the farewell to idle and the next power on starts a new run (`nov4-<n>`); a `cue.ended` of an older run is ignored. `"unavailable"` shows the transcript fallback; `transcript.completed` completes the farewell. Detuning during playback only calls `setGain(vo.nov4.signoff, -18)` (back to 0 dB when tuned); there is no re-render. `getSnapshot().broadcastIsStandIn` is true while the message is `FINAL_BROADCAST_STAND_IN_SOURCE`: do not describe that audio as the final broadcast.
   - **Nov. 3 tape.** `cue.marker{cut}` (or `cue.ended`) of the current run is the cut; markers of an older run are ignored. If the cue is `"unavailable"`, the cut is assumed 20000 ms after the start (caption fallback). A cut before Task C passes shows "Again. I missed the end." and the "Play the tape" action (new run id, as often as needed). Power off before the cut drops the run and offers the action again.
   - **Illustrations** (Codex `scenes.ts` ids): `ill1` desk note back viewed (listener); `ill2` naming (listener); `ill3` Play the tape, `ill3` with `mode: "storm-cut"` at the cut (both with the tape run id); `ill4` cassette back read (storm, after the cut); `ill5` 9 s into the companionship wait; `ill6` Home (ending only). Each is requested once, except `ill3` per tape run.
   - **Notebook** (Codex's 11 page ids; there is no port method yet, so the director emits `{ type: "notebook.unlocked", page }` through `subscribe` and lists them in `getSnapshot().notebookUnlocked`): `receiver-architecture` prologue, `using-the-service-analyzer` first `view.changed{analyzer}`, `signal-and-noise` and `frequency-tuning` static, `carrier-and-sidebands` Task B latched, `rf-filtering` storm, `bandwidth-and-sound-quality` Task C latched, `envelope-detection` and `rc-time-constant` wait (Task D), `audio-low-pass-filtering` Task D latched (Task E starts), `engineers-reference` ending.
   - **Presentation.** Every state change calls `port.present` with `beat`, `title`, `objective`, `line` and `speaker` (English text from `story-rewrite.md` §6, Task A lines removed), `action`, `transcript` (`vo.nov3.signoff` in storm, `vo.nov4.signoff` in farewell and ending), `cassetteAvailable` (after the first cut) and `bobo` (`hidden` with the radio off or in intro; `static` visible pose 8 only while tuned; later beats visible while tuned, faint otherwise; Home visible pose 6). Clue ladders and i18n keys are not part of this revision.
   - **Not done in this revision.** No host change, no UI change, no notebook unlock port method, no clue ladder; Task 20 (cutscene data module) and Task 21 (notebook content module) still have to be reconciled with Codex's existing `scenes.ts` (6 scenes) and `notebook-pages.ts` (11 pages; the tasks.md text says twelve because it predates the antenna removal).

## 0c. Playable host integration — 2026-11-30

Integration branch `integration/rrl-playable-mvp` combines UI/curriculum `fd03326f956b7b731582ca4caaec616041102906` with Receiver/Director `524eb218cf7f18076faefd34be9c860332f5422b`. No textual conflicts; Kiro's `src/receiver/`, algorithms, thresholds and tests are retained unchanged. This section records the host binding, not a new DSP contract. Full evidence and missing assets: [Playable MVP handoff](../ui/playable-mvp-handoff.md).

- The formal entry is `/game.html`. Its host calls the public `connectStoryDirector(port, options)` through `src/game-host/story-connection.ts`. The adapter supplies the public `createFinalBroadcastPrerender`; it owns only ready/loading cache cancellation on power off, session abort and departure from Farewell. No story evaluator is substituted.
- One ReceiverState, measurement subscription and render lifecycle span all views. `setEngineeringTask` is selected by the Director, not a required manual menu. D/E choose RC/service automatically; leaving service preserves RC and the player's tuning, RF width, Tau, LPF and volume. The guarded 180 ms confirmation render satisfies §0b item 6. Physical receiver settings, task, power and generation must still match; a playback-only volume change may replace the store object without cancelling the already-needed confirmation. Volume does not independently trigger rendering.
- The host consumes the initial `getSnapshot()` and `subscribe` events, including `notebook.unlocked`. It also refreshes the snapshot after an input event because a presentation-only change need not emit a separate status event. All eleven IDs remain. Reading/math/references are optional.
- Queued memories prevent synchronous `ill1`/`ill2` requests from replacing one another. Director-driven view changes preserve queued `ill4`; local readers close even if the target analyzer scene was already selected. Storm remains nonmodal and a late cut cannot reopen a skipped run.
- UI/audio slots preserve one program owner and distinct music/rain/effect owners. The Nov. 4 master is input-only: `src/receiver/assets/vo-nov4-signoff.ogg` (or `.wav`) is discovered by the host, prefiltered with the existing speech API and passed to the public calibrated render. Until supplied, the Core's M1 speech stand-in is explicitly labelled as test speech. Missing audio uses the authored transcript/fallback; it never creates a task PASS.
- Chromium full real-gate walks reached Home and replay at 1920×1080, 1366×768 and 390×844. Extra checks covered power during confirmation/playback, stale cache disposal, failed parameters, HOLD/COMPARE, skipped Storm, missing final audio/transcript completion and the real idle Home path. No Debug, forced clock or fake PASS was used.
- Chrome's 35 s benchmark took 804.2 ms (809 ms wall clock) using a benchmark-only repeated test clip. A concurrent UI click took 559 ms; typed-array backing storage snapshots rose from 14,471,511 to 176,559,315 bytes. These are not peak RSS or final-audio listening evidence. Formal voice/illustrations and physical mobile/audio mixing acceptance remain pending.

## 0d. Story progression P0, Phase 1 interface (feature `story-progression-p0`)

Spec: `.kiro/specs/story-progression-p0/` (requirements, design). Source: `src/receiver/storyDirector.ts`, `src/receiver/taskMonitor.ts`, `src/receiver/dataInterface.ts`, tests under `tests/unit/`. This section is the Phase 1 interface only (Req 12). It supersedes the parts of §0b item 9 that say a confirmed PASS advances the beat ("Leaves when ...", "The monitor does not latch: the story director latches a PASS when it advances the beat"): a PASS now only moves the task step to `passed`, and the story moves on the player's `Continue`.

**Verification status.** Nothing in this section is verified. No agent has run typecheck, tests or build for it. Treat every statement as "implemented in code or spec, not yet confirmed" until the developer runs `npm.cmd run typecheck`, `npm.cmd run test` and `npm.cmd run build` and reports the result.

**Why.** Tau 200 us and cutoff 2000 Hz carried over from `storm` already lie inside the Task D and Task E pass regions, and the host's 180 ms confirmation re-render (§0b item 6) supplied the second valid render. D and E latched with zero player input and the story reached `farewell`. Engineering judgement and story progression are now separate.

**Change note (Phase 1, additive).** Every existing export, signature and type keeps its shape; the items below are additions or widenings.

1. `StoryAction` is widened: `"Play the tape" | "Stay with Bobo" | "Play again" | "Begin calibration" | "Continue"`. The last two are new. Both arrive as `chapter.actionPressed` with the `beat` they were presented in. The director ignores an action whose `beat` differs from the current beat. The host already shows `presentation.action` as a generic button label.
2. New game event `{ type: "object.closed"; id: StoryObjectId }`, the counterpart of `object.opened`. `view.changed` clears all tracked readers.
3. New director option `trackReaders?: boolean` (default `false`). When `true`, `object.opened` adds the object to the open readers and `object.closed` removes it. While a tracked reader is open, the static hold and the companionship time do not accumulate, Continue is hidden, and naming and the farewell wait. When not set, readers pause nothing, so a host that emits no close events cannot soft-lock the story.
4. New optional port method `StoryPort.beginTaskEpoch?(): void`. The director calls it before `setEngineeringTask` whenever it starts an epoch (entry to `static`, starting C after the Storm memory, `Begin calibration`, leaving Service Mode after Task E, power off). Without it the director uses only its own epoch floor: updates at or below the floor are ignored, but the monitor's two-render history is not cleared, so a confirmed PASS can combine one pre-epoch and one post-epoch render. History isolation is guaranteed only when the host implements the method. A throwing method is caught.
5. New export `beginTaskEpoch(): void` from `src/receiver/dataInterface.ts`, re-exported by `src/receiver/index.ts`. It calls `TaskMonitor.beginEpoch()`: clears the consecutive-PASS history and the recorded request contexts and raises the generation floor. Idempotent. It touches no receiver control and no story record. A render already in flight is dropped by the monitor but still completes for display.
6. `TaskMonitorUpdate.state?: Readonly<ReceiverStateData>` is new: the snapshot the generation was requested with. Optional so older fakes compile. The director never counts an update without it. New `TaskMonitor.beginEpoch(): void`. The two-consecutive-valid-render rule, evaluators, thresholds and frequency mapping are unchanged.
7. New types: `TaskStep = "intro" | "active" | "passed"`, `RecheckState = "none" | "needed" | "active" | "passed"`, `ContinueBlockedReason = "confirming" | "settings-changed" | "not-passed" | "reading" | "story"`, `ControlLockReason = "before-task-d" | "before-task-e" | "press-begin" | "calibration-complete"`, `ControlAvailability { enabled: boolean; reasonKey: ControlLockReason | null }`, `Calibration { detectorTauUs: number; audioLpfCutoffHz: number }`, `LatestTaskResults { generation: number; matchesCurrentSettings: boolean; confirmed: Record<MvpTaskId, { status; reasonKey }> }`.
8. `StoryDirectorSnapshot` gains (existing fields unchanged):

| Field | Type | Meaning |
|---|---|---|
| `activeTask` | `MvpTaskId \| null` | Task the current step waits for; `"E"` during a recheck |
| `taskStep` | `TaskStep \| null` | `intro`, `active` or `passed` |
| `continueAvailable` | boolean | A Valid PASS holds for the current settings for every task the step needs, nothing is being read, the story condition holds |
| `continueBlockedReason` | `ContinueBlockedReason \| null` | `null` when available or when the step has no Continue |
| `recheck` | `RecheckState` | Calibration recheck state |
| `calibration` | `Calibration \| null` | Tau and cutoff recorded on Continue after Task E (or after a recheck) |
| `calibrationValid` | boolean | Live Tau and cutoff equal the record |
| `reading` | boolean | An illustration other than `ill3` is on screen, or a tracked reader is open |
| `deskNoteAvailable` | boolean | Basic repair notes are available from Intro (§0g); independent of the private photo |
| `deskPhotoAvailable` | boolean | True from Listener; earlier photo events are ignored |
| `stormStage` | optional string | `tape`, `aftermath` or `calibration`, for UI/weather ownership (§0g) |
| `cassetteAvailable` | boolean | True after the current historical tape reaches its cut; independent of Task C (§0g) |
| `latestTaskResults` | `LatestTaskResults \| null` | Newest accepted update, reduced |
| `controls` | `{ detectorTauUs, audioLpfCutoffHz }: ControlAvailability` | Lock state of the two analyzer knobs |

9. `StoryDirectorEvent` (through `subscribe`) gains `{ type: "task.step"; task; step }`, `{ type: "continue.changed"; available }` and `{ type: "reading.changed"; reading }`. `StoryPresentation` gains `deskNoteAvailable?: boolean`.
10. Valid PASS (what `continueAvailable` and task latching use): the newest accepted update has `generation` above the epoch floor, carries `state`, `state` equals the live receiver on `power`, `tuningKhz`, `rfBandwidthSetting`, `serviceMode`, `detectorMode`, `detectorTauUs`, `audioLpfCutoffHz`, and `confirmed[task].status === "PASS"`. `volume` and `antennaAngleDeg` are not compared. Because the comparison is made against the live receiver, a change of a relevant setting hides Continue at once, before any new render. A later failure never clears a latched task record.
11. `STORY_LINE_HOLD_MS = 4000` is only the minimum display time of ordinary ambient and reactive lines. Task intros, the photo, the cassette case, illustrations, naming and the farewell are never skipped by a timer.

**Change note (stabilization: host timing, illustration promises, audio failures).** Behaviour of `storyDirector.ts` as read from the code; not run, not verified in a browser.

12. **`idle.tick` is the host's timing responsibility.** The director has no timer of its own. It reads its monotonic `now()` whenever an event or a task update arrives, so the time-based rules (static 2000 ms hold, 12 s companionship time, `NOV3_FALLBACK_CUT_MS` 20 s when the Nov. 3 cue is unavailable, the `STORY_LINE_HOLD_MS` pending-line flush) advance only when something reaches the director. `idle.tick` is the only event that arrives without player input, and `ENDING_IDLE_MS` (20 s) is judged from its `idleMs` field. The host must run exactly one interval at about 1000 ms that emits `{ type: "idle.tick", idleMs }`, and must not add another timer in or beside the director. The current `src/game-host/host.ts` does this with one `window.setInterval(..., 1000)` and emits nothing while `document.hidden`.
13. **Hidden tab.** The director does not know about page visibility. While the tab is hidden the host sends no ticks. The director's clock keeps running, so the first event after the tab returns sees the whole gap as one interval. Whether that time then counts depends only on the state at that moment (tuned, not reading); the code does not exclude hidden time. See the open point below.
14. **Reading pause.** `advanceClock` adds nothing to the static hold or the companionship time while `reading()` is true: a blocking illustration (any `ill*` except `ill3`) is pending, or, with `trackReaders: true`, a reader is open. The interval is also not counted when the player is not tuned. The static hold also needs Task B latched; the companionship time also needs `recheck === "none"`. When an illustration settles, the pending entry is removed first and the clock is advanced afterwards, so at most the time since the last event (about one tick) is counted for that settle.
15. **Calibration change versus playback.** See "Calibration validity" above. In short: a change during the companionship wait or while farewell is `idle` or `preparing` sets `recheck` to `needed`, pauses time and cancels a preparing broadcast; a change while farewell is `playing` or `complete` does nothing; only detuning ducks.
16. **Illustration promise lifecycle.** Each blocking illustration gets a token held in `pendingCuts`. `showCutscene` resolving `finished`, `skipped` or `interrupted`, or rejecting (for example a load failure), releases the gate. Power off and `dispose` clear every pending token; a settle that arrives after that is ignored, so it cannot touch a newer illustration. Interrupted illustrations are not replayed (the gating flags such as `photoViewed`, `named`, `caseBackRead`, `line9` are already set, so the story gates stay satisfied). There is no timeout: a promise that never settles holds the story (`reading` stays true), so the host must always settle it. `ill3` (the storm dock) is not tracked and never pauses the story; a rejection of its promise is swallowed.
17. **`playCue` failures.** A `playCue` call that rejects or throws for the current run counts as `"unavailable"`. Nov. 3 tape: the caption fallback is used and the cut is assumed after 20 s of `idle.tick`-driven evaluation (`NOV3_FALLBACK_CUT_MS`). Nov. 4 broadcast (including a failing `prepare`): the farewell phase becomes `unavailable` and the transcript path is offered. A result for a superseded run (different `runId`) is ignored. Cue ids are unchanged and the clean source file is never played. The `sfx.tape.click` call is fire-and-forget and its rejection is ignored.

**Open point (not resolvable from code).** Item 13: if the developer wants hidden-tab time never to count, the code needs a change (for example the host re-baselining the director clock on `visibilitychange`, or the director ignoring a gap larger than a few ticks). This note describes the present behaviour only.

**Changed flow (replaces the `static` / `storm` / `wait` rows of the §0b item 9 table).**

| Beat / phase | Step | Action shown | Continue needs | On Continue |
|---|---|---|---|---|
| `static` | active, passed | `Continue` | Valid PASS B, power, tuned, hold 2000 ms, not reading | `listener` |
| `listener` | none | `Continue` | named, not reading | `storm`, historical tape |
| `storm`, memory | none | `Play the tape`, then `Continue` | current tape cut, cassette back read, ill4 settled | fresh epoch C, analyzer |
| `storm`, calibration | active, passed | `Continue` | Valid PASS C for current settings | `wait`, Task D `intro` |
| `wait`, Task D | intro, active, passed | `Begin calibration`, `Continue` | Valid PASS D | Task E `intro` (analyzer stays on D) |
| `wait`, Task E | intro, active, passed | `Begin calibration`, `Continue` | Valid PASS D and E | record calibration, epoch, leave Service Mode, `goTo("radio")`, companionship wait |
| recheck | needed, active, passed | `Begin calibration`, `Continue` | Valid PASS D and E | record calibration, epoch, `goTo("radio")` |

- Bobo stays `hidden` in `static` until Task B is latched and the station is tuned. `storm` entry no longer starts the tape; `Play the tape` does.
- `Begin calibration` for Task D starts an epoch, calls `setEngineeringTask("D")` and `goTo("analyzer")`. For Task E it starts an epoch and calls `setEngineeringTask("E")`. A recheck calls `setEngineeringTask("E")` (Service Mode, RC detector), so D and E are both judged on its renders. During an intro no context is selected.
- If Tau changes during Task E, a Valid PASS for Task D is needed again before Continue.
- Calibration validity: if Tau or cutoff differs from the record during the companionship wait or while `farewell` is idle or preparing, `recheck` becomes `needed`, the wait pauses, the farewell is held, a preparing broadcast is cancelled, and `Begin calibration` is offered. Returning the settings to the record before a recheck starts clears the hold. A Tau or cutoff change while `farewellPhase` is `playing` or `complete` is not checked at all: it sets no recheck, does not stop, re-render or replay the broadcast, and does not duck. The -18 dB duck (`FAREWELL_DUCK_DB`, `setGain("vo.nov4.signoff", -18)`) belongs only to detuning: it is applied when the station is detuned while `playing` (or when playback starts while detuned) and restored to 0 dB when the station is tuned again. `setGain` is a no-op in the host unless that cue is the current run. `transcript.completed` finishes the farewell only when `recheck === "none"`. The final broadcast starts only with a valid calibration. Cue id `vo.nov4.signoff`, the pre-render and the audio wiring are unchanged. The clean source file is never played.

**Control locks (snapshot only; the director writes no receiver control, the UI enforces the lock).**

| Situation | `detectorTauUs` | `audioLpfCutoffHz` |
|---|---|---|
| Before `wait` | off, `before-task-d` | off, `before-task-e` |
| Task D or E intro, recheck `needed` | off, `press-begin` | off, `press-begin` |
| Task D active or passed | on | off, `before-task-e` |
| Task E active or passed, recheck active or passed | on | on |
| Calibration recorded, no recheck | off, `calibration-complete` | off, `calibration-complete` |

**What the host needs (not done in Phase 1; `src/game-host`, `src/service-bench`, `src/game-preview` and `src/storybook` are unchanged by this feature).** Until Codex does these, the director works through the existing generic action button, but the behaviours marked below are inactive or can mislead:

1. Widen `StoryAction` in `src/game-host/contracts.ts` with `"Begin calibration" | "Continue"` (typing; the button already passes the label through).
2. Emit `object.closed` when the desk note, cassette case or notebook closes, and pass `trackReaders: true` to `connectStoryDirector`. Without both, reader pause is inactive.
3. Implement `beginTaskEpoch` in `makePort` (`beginTaskEpoch() { if (!signal.aborted) beginTaskEpoch(); }`, imported from `../receiver`). Without it the monitor history is not isolated across epochs (item 4 above).
4. Lock the Tau and cutoff knobs from `snapshot.controls` (disabled state and the reason key text). Without it the player can move a locked knob.
5. Render `presentation.deskNoteAvailable` (the desk note and photo are unavailable before `listener`), and use `continueAvailable` and `continueBlockedReason` for the action button state.
6. Illustration promises must settle on finish, player skip, dismissal and clear (power off, restart), and on a load failure (reject, or resolve `skipped`). A promise that never settles pauses the story, because the director has no timeout. Dismiss the illustration UI on power off and restart. Not verified in a browser.
7. Reject `playCue` on a real failure, or resolve `"unavailable"`. Keep the single 1000 ms `idle.tick` interval (items 12 and 13 of the stabilization note). Send `transcript.completed` from the transcript UI. The `beginTaskEpoch` fallback (director floor only) is not acceptable production protection; wire item 3. None of items 1 to 7 is implemented or verified in a browser.

New placeholder lines (`waitIntroE`, `calibrationChanged`, recheck objectives) are pending story review. `gameplay-flow.md` and `story-rewrite.md` still describe Bobo appearing while tuned and the tape starting on `storm` entry; they are synced in Phase 3. Browser acceptance of this flow is pending. The Codex branch `codex/player-experience-polish` (`7e080f574fafe8a44486c286fd277ff38d213b46`) is not merged.

## 0e. Final gameplay host binding — 2026-12-01

`integration/rrl-final-gameplay` merges Kiro `28936670a862f6ef01b855dbbead61819d7f244d`
with Codex UI `7e080f574fafe8a44486c286fd277ff38d213b46` (common ancestor `78fdc9b`).
This section supersedes historical “host not wired / unverified” status notes in §0d/§5c;
it does not replace their formal rules. Full checklist, executed acceptance and asset
slots: [Final gameplay integration](../ui/final-gameplay-integration.md).

- The official Host supplies `beginTaskEpoch` (Core API + UI pending-confirmation invalidation),
  `trackReaders: true`, matched object open/close events, snapshot-driven knob locks and
  Continue availability. D/E require Begin calibration and an explicit Continue. Parameters
  are retained, not adjusted or reinitialized by the UI.
- Host and Director use the same real monotonic clock excluding hidden-document intervals,
  through the existing `now` option. The Host still owns exactly one 1 s idle.tick timer.
  This closes the hidden-gap issue in §0d item 13 without changing Director rules.
- Accepted Nov.4 transcript completion stops the shared playback slot and invalidates the
  public prerender cache. A cancelled `ready()` rejects at the Host ownership boundary so
  the Director cannot restart an obsolete prepare from a null result. Abort/run guards remain.
- Blocked memories use a single queued player; readers close before them and every finish,
  skip, broken supplied image, power-off/restart/page exit settles the promise. Absent art
  remains a labelled manually readable placeholder. Storm tuck/reopen remains view-only.
- §5c bindings use actual carrier loss (null never means 0 dB), flat-loss dial-error guidance,
  detectorOutputSource, measured post-chain/alignment, analytic lag-shifted reference and
  audio response/cutoff on an audio-Hz axis. Service RF centre comes from the publication.
  Generation/current-settings guards prevent stale calibration directions. The original
  illustrative full-band/local search, fine tuning, HOLD/COMPARE and developer diagnostics remain.
- Source audit: `computeFilterResponse` in Kiro `2893667` already publishes **analytic**,
  matching `audioFilter.response`, `detectorReference` and `rfFilterCentreHz`. The earlier
  §5c “RF response still measured” sentence was outdated; no DSP retagging was needed here.
- `.kiro/`, Kiro formal tests and records, Receiver Core/Director/Task Monitor, DSP algorithms,
  engineering thresholds and frequency mapping are retained. No Task A. Tasks 13.6/13.7
  remain deferred. No main merge or deployment.

## 0f. Local final-media binding (redistribution not cleared)

Media integration on `integration/rrl-release-candidate` is a presentation/playback adapter,
not a change to §0d, §5c, DSP algorithms or task gates. See [the RC record](../ui/release-candidate.md).
All 17 supplied assets and recording-derived captions remain local/ignored pending rights clearance.

- Station ID and nightly input MP3s are optional `src/game-host/assets/voice/` slots. The host
  composes existing synthesis/receiver/prefilter APIs with the current ReceiverState. These speech
  outputs are playback only; task/CRT publications still come from the unmodified formal core.
- Nov.3 remains a recorded tape asset, explicitly not a measured RF waveform. The local cut uses
  content-aligned master timing (16.14 s), preserves the master, and emits the existing run-scoped
  marker from the real media end. The missing-cue fallback in the Director is unchanged.
- Nov.4 prefers the optional supplied MP3 master, then preserves the old OGG/WAV input slots.
  `loadMessage` feeds the existing prefilter and calibrated public prerender. Actual decoded length
  determines completion (22.561 s with existing lead/tail), never the historical 35 s benchmark.
- The existing shared audio owner handles music/rain/effects, programme ducking, 1 s ambience fades,
  SFX cooldown/once-per-session triggers and cleanup. The −18 dB Nov.4 detuning contract remains.
- Routine power-off uses `notifyPowerChanged(false)` and detaches UI subscriptions without disposing
  the shared scheduler. Its generations must remain monotonic while the Director retains its evidence
  floor. Recreating it at generation zero could strand a genuine post-power-cycle PASS. Weather is
  restored on power-on only when the current Storm/Wait presentation still needs it.
- Optional time-coded `assets/media-captions.json` replaces test subtitles/transcripts when supplied.
  Current local text/cut alignment is ASR-derived and awaits human review; it is not a licence grant
  or a human listening result. Missing media still offers the formal transcript/fallback lifecycle.

## 0g. Final player experience revision — 2026-12-02

Based on release candidate `0e3c6e7`, branch `codex/final-experience-overhaul`. This developer-
authorized narrative revision supersedes historical C-before-tape, desk-note-lock and idle-ending
rules in §0b/§0d/§7 below. DSP algorithms, monitor, numerical gates, frequency mapping and receiver
state are unchanged. See [implementation/verification record](../ui/final-experience-overhaul.md).

- Intro exposes the repair record/1080 clue. `deskPhotoAvailable` separately exposes the personal
  photo from Listener. A locked photo event cannot mark it read or hold the reader lifecycle.
- Listener queues ill1 then ill2. The formal host keeps ill2 Continue inactive while the actual
  nightly DSP buffer is preparing/playing. Natural end enables reading on; explicit Skip remains.
  Unavailable speech retains the supplied transcript fallback. This is player presentation, not a
  new engineering gate.
- Storm first tells the Nov.3 tape story. A valid current-run cut unlocks the cassette and ill4
  without requiring C. Continue after ill4 starts a **fresh C epoch** and selects the analyzer.
  Early C updates cannot latch this future task. C PASS plus Continue is still required for Wait;
  true B/C/D/E, the calibration record and recheck rules still gate Farewell. No historical rewind
  is required to repair today's receiver.
- `stormStage` is `tape` / `aftermath` / `calibration`. Rain belongs only to the tape stage and is
  faded out after the historical cut, not carried into C/D/E engineering.
- Granddad's ill5 explanation has six manually advanced paragraphs, using the existing painting.
  Nov.4 uses the same original master and public calibrated receiver path. Natural end or accepted
  transcript completion starts `FAREWELL_SILENCE_MS=1800` on the existing visible clock. Continue
  reads the player's goodnight; another Continue offers power-off. Only the player's power-off
  opens Home. `ENDING_IDLE_MS` is retained as a legacy export but no longer advances Home.
- Music belongs to the game session, not an illustration. It starts on the prologue's first valid
  interaction, ducks under actual speech, remains silent through the final pause/reading, and
  resumes the same track in Home. Restart/pagehide clear all owners. Radio power stops receiver,
  spoken program and rain, preserving session BGM for Home. Idle measurement playback fades to
  zero after 1400 ms and immediately on reading; measured arrays/noise remain untouched.
- C/D/E listening is a **playback-only audition**, composed from existing published synthesis,
  RF, detector and LPF stages using the same six-second supplied Station ID input. Fixed seeded
  noise/interferer, shared factor 1.5 and unchanged player volume; no per-output normalization.
  Before C/D = settings captured on task start, after = current settings; E = identical signal
  immediately before/after LPF. These buffers never enter TaskMonitor or CRT data. Changing
  settings cancels obsolete auditions. A genuine first PASS auditions the current result before
  the host enables Continue; unavailable playback releases this presentation hold without PASS.
- Player criteria use the matching current publication's existing evaluator metrics and thresholds.
  Detector Broadcast Safety Check remains mandatory. Audio Spectrum defaults to measured pre/post
  curves; COMPARE adds the labelled analytic response. No trace-fitting target or synthetic plot.
- Notebook outer dimensions remain stable; content scrolls inside. Previous/Next/Contents/KaTeX,
  photos and original page IDs remain. Backdrop, Escape, Back and mobile tab departure close the
  reader once; moving a reader during responsive layout does not pretend it was closed.


## 1. Ownership

- The game UI (Codex) owns DOM, input and views. It writes **control** fields into Receiver_State and reads everything else.
- **Receiver_Core** (`src/receiver/`, Kiro, pure TypeScript, no DOM, no `window`, no import from `src/game-preview/*`) owns the Receiver_State object, the DSP render, the data interface and the task evaluators.
- The formal Story Director (Kiro, `src/receiver/storyDirector.ts`) reads game events and confirmed task results and emits requests (§0b/§0c). Codex owns its host/UI binding. It never calls DSP functions per frame.
- **One state object.** The Vintage Radio View, the Service Analyzer (Modern SDR View) and the DSP chain all read the same Receiver_State. Nobody keeps a copy (steering DSP rule 2). During parallel development Codex's radio settings object (`frequencyKhz`, `bandwidth`, `power`) may be an adapter over a stub of this state; the mapping is `frequencyKhz -> tuningKhz`, `bandwidth -> rfBandwidthSetting`, `power -> power`, and the adapter is removed when P0 lands.

## 2. Data tag rule

Every datum the receiver exports for display carries a tag:

```ts
export type DataTag = "measured" | "analytic" | "illustrative";
export interface SeriesAxis { label: string; unit: string; }
export interface TaggedSeries<T> { data: T; tag: DataTag; unit: string; axis: SeriesAxis | null; } // canonical; same in section 5
```

- `measured`: computed from a render of the exact Receiver_State snapshot that produced the result.
- `analytic`: theoretical/source/filter math, including designed responses and the detector reference; not a measurement.
- `illustrative`: schematic (for example the full-band search strip). Never presented as a measurement.
- No value from a mock, a constant or a random display generator may appear as a DSP result. UI-only animation (needle wobble, glow) is allowed but must not be shown in the analyzer as data.
- While a stub is in use during parallel development, stub data must be tagged `illustrative` and the UI must not label it as measured.

## 3. Receiver_State (shared, one object) [P0]

```ts
export type RfBandwidthSetting = "wide" | "medium" | "narrow";

export interface ReceiverStateData {
  // Milestone 1 fields [TODAY]. Derived by Receiver_Core from the controls below. UI never writes them.
  bpfCenterHz: number;      // derived: Tuning_Mapper(tuningKhz); valid only when on-band
  bpfBandwidthHz: number;   // derived: effective bandwidth, nominal 14000 / 5000 / 3000 for wide / medium / narrow, clamped near window edges (section 4)
  bpfSections: number;      // derived: 3 / 4 / 4
  outputGain: number;       // derived: = volume

  // Controls [P0 unless noted]
  power: boolean;
  tuningKhz: number;
  volume: number;
  rfBandwidthSetting: RfBandwidthSetting;
  antennaAngleDeg: number;       // used by the antenna model [P1]; stored from P0
  serviceMode: boolean;
  detectorMode: "ideal" | "rc";  // "rc" is used from P1
  detectorTauUs: number;         // [P1]
  audioLpfCutoffHz: number;      // [P1]
}
```

| Field | Type | Unit | Valid range | Default | Written by | Update trigger |
|---|---|---|---|---|---|---|
| `power` | boolean | none | true / false | `false` | UI (power switch) | immediate on input; renders start on commit |
| `tuningKhz` | number | Game_Dial kHz | 600..1600, multiple of **1** (corrected from 10; see §0a item 1) | `820` | UI (dial, step buttons) | immediate on input; DSP on commit (drag release, step press) |
| `volume` | number | linear | [0, 1] | `0.5` | UI (volume control) | immediate; playback gain only, never re-renders |
| `rfBandwidthSetting` | `"wide" \| "medium" \| "narrow"` | none | three values | `"wide"` | UI (WIDE / MED / NARROW buttons) | immediate on input; DSP on commit |
| `antennaAngleDeg` | number | degrees | [0, 180), wraps | `0` | UI (antenna knob) | immediate on input; DSP on commit |
| `serviceMode` | boolean | none | true / false | `false` | UI (service switch); Story_Director sets it `false` when the analyzer closes | immediate; DSP on commit |
| `detectorMode` | `"ideal" \| "rc"` | none | two values | `"ideal"` | **Story_Director only**: sets `"rc"` on entering Task D; latched, never set back during the story | on write |
| `detectorTauUs` | number | microseconds | [20, 2000]; log-scaled knob recommended | `1000` | UI (detector Tau knob in the analyzer) | immediate; DSP on commit; read only while `detectorMode === "rc"` |
| `audioLpfCutoffHz` | number | Hz | [1200, 6000] | `6000` | UI (audio filter knob in the analyzer) | immediate; DSP on commit |

Rules:

- Methods: `get()`, `set(patch)`, `subscribe(fn)` as in Milestone 1. `set` with a value outside its range throws `RangeError` and leaves state unchanged. Unknown patch keys are ignored. Each valid patch notifies every subscriber exactly once. A throwing subscriber does not stop the others.
- The UI must clamp and snap before calling `set` (dial to step 1, Tau to [20, 2000]) so a `RangeError` is a bug, not flow control.
- The state serialises as JSON and loads back equal. (No save system exists; this is for tests and the experiment mode.)
- **Semantics of `detectorTauUs`:** a real receiver parameter, not a Task D mini-game value. While `detectorMode` is `"rc"` it changes every render: Station A and B reception, the Service Test Signal and the final broadcast. While `"ideal"` it is stored and ignored. Codex must not cache a "Task D result" separately; the final broadcast reads the live state at `farewell`.
- `volume` and `power` changes never invalidate a render result. `power: false` means no render and no audio.
- Immediate controls (dial, antenna angle, knob art) are read straight from `get()` and never wait on a render.

## 4. Frequency mapping (Game_Dial to scaled DSP) [P0]

The dial is fictional; the DSP uses a 48 kHz scaled plan. Real AM band numbers are background only.

**Chosen mapping: piecewise per-station window** (design Option B), **with the dial step corrected to 1 kHz** (§0a item 1). This closes open issue O-1 of the first revision: with a 1 kHz step, each station has 10 distinct on-band dial positions, so the meter, spectrum and reception-quality readouts change visibly as the player tunes. Task B itself is the entry-level tuning task (developer decision 2026-11-30): with WIDE or MEDIUM every position inside the Station A window passes, with NARROW only k = -2..+2; off-band positions never pass (§0b item 5).

| Station | Dial anchor | Scaled carrier | Window (10 dial-kHz wide) | Scaled range | Hz per dial-kHz |
|---|---|---|---|---|---|
| A (speech, "Moonlight Radio") | 1080 | 8000 Hz | 1075..1084 | 6000..9600 Hz | 400 |
| B (alignment whistle) | 1090 | 16000 Hz | 1086..1095 | 14400..18000 Hz | 400 |

- Inside a window the band-pass centre is `carrier + 400 * (dialKhz - stationDial)`, linear.
- **Guard position 1085**: exactly equidistant between the two stations (5 kHz from each). It belongs to neither window and is always off-band, so the two windows never touch and there is no discontinuity a player can tune into.
- **Off-band** (the Guard position, and every dial value outside both windows, 600..1074 and 1096..1600): an explicit return value, not an error. The receiver renders the Noise_Source only through the chain, so the player hears DSP-produced static. The meter shows low signal. The held `centreHz` used for filter-graph continuity at an off-band position is clamped to the nearest window's own edge value, never extrapolated past it.
- Frequency display precision: with the finer step, the readout needs one more digit so a 1 kHz change is visible to the player.

**RF_Filter boundary (clamping) policy**, needed because the nominal WIDE bandwidth (14000 Hz) would place an edge outside the legal [500, 23500] Hz range at the four outer dial positions nearest each window's far edge (1075-1078 and 1092-1095): the *effective* bandwidth built at any centre is `min(nominal, 2·(centre - 500), 2·(23500 - centre))`. This never produces an illegal filter; it narrows WIDE (making it a little less deliberately leaky) only at those few far-edge positions, never at the station centres themselves (1080, 1090) where the task gameplay happens. MEDIUM and NARROW never clamp inside either window. See the Technical_Review §6a for the full measured table.

```ts
export interface TuningMapping {
  onBand: boolean;
  centreHz: number;            // valid only when onBand
  stationId: "A" | "B" | null;
}
export function mapDialToScaled(dialKhz: number): TuningMapping;
```

**Spectrum views (two separate things):**

| View | Content | Tag |
|---|---|---|
| Station search strip | Fixed, schematic strip of 600..1600 with markers at 1080 "Moonlight Radio" and 1090 "Alignment whistle". No live data. | `illustrative` (every entry) |
| Local spectrum | Real FFT of the composite RF buffer and of the RF_Filter output around the tuned centre, with the analytic filter response overlay. Axis in scaled DSP Hz, with the Game_Dial value shown next to it. | `measured` |

```ts
export interface StationSearchEntry { dialKhz: number; label: string; }
export const STATION_SEARCH_VIEW: ReadonlyArray<TaggedSeries<StationSearchEntry>>; // all "illustrative"
```

### 4a. Frequency unit conversion table (illustrative vs measured, Req 5 of this revision)

Four distinct quantities appear across the two views; none may be presented as another:

| Quantity | Meaning | Where shown | Data_Tag |
|---|---|---|---|
| Game frequency (dial kHz) | The fictional Game_Dial reading, 600-1600, step 1 | Vintage Radio View frequency readout; Station_Search_View | `illustrative` on the Station_Search_View; the live dial readout is a direct echo of player input, not a DSP result, and carries no Data_Tag |
| Simulated RF frequency (scaled Hz) | The 48 kHz scaled-plan frequency axis of the DSP (0..24000 Hz) | Local_Spectrum_View x-axis, `filterResponse`, `rfInputSpectrum`, `rfFilteredSpectrum` | `measured` |
| Bandwidth (Hz) | RF_Filter width on the scaled plan: WIDE 14000 (nominal, may clamp near a window edge — see §4), MEDIUM 5000, NARROW 3000 | Service_Analyzer filter panel | `measured` (the built, possibly-clamped value) |
| FFT axis (bin index to Hz) | `freqHz[k] = k · fs / N` for the chosen FFT size `N` at `fs = 48000` | Internal to `rfInputSpectrum`/`rfFilteredSpectrum`; Codex reads `freqHz` directly and never hard-codes `N` or the bin spacing | `measured` |

**Conversion formulas:**

- Game dial kHz to simulated RF Hz, inside a Station_Window: `scaledHz = carrierHz + 400 * (dialKhz - stationDialKhz)` (§4).
- Simulated RF Hz to FFT bin index: `k = round(scaledHz * N / fs)`; inverse: `scaledHz = k * fs / N`.
- Dial-kHz tuning offset to scaled-Hz tuning offset: `offsetHz = 400 * offsetDialKhz` (used for the clue text and the analyzer overlay only; the Task B evaluator judges demodulated level loss and Speech_Fidelity change, not the offset; see `receiver-mvp-dsp` design.md §Task_Evaluators).

**UI wording rule** (also in `.kiro/steering/project-rules.md`): never present a simulated-plan value as a real-world RF measurement. Any axis that shows scaled DSP Hz must be labelled distinctly from the Game_Dial kHz value shown alongside it — for example `"Simulated RF (scaled Hz)"` next to `"Dial kHz"` — so a player (or a reviewer) cannot mistake 8000 Hz for a real AM carrier frequency.

**RF filter settings (real band-pass once P0 lands):**

| Setting | Bandwidth | Sections | Notes |
|---|---|---|---|
| WIDE | 14000 Hz | 3 | Passes much of the Station B sideband: measured DIR 9.7..14.5 dB at Station A, so the 1400 Hz whistle is audible. |
| MED | 5000 Hz | 4 | Identical to the Milestone 1 default. |
| NARROW | 3000 Hz | 4 | ACR 61.4 dB, DIR >= 85 dB at Station A. |

`rfBandwidthSetting` now drives the real band-pass in the shipped render (`bpfSosForSetting`; unit-tested in Node, Chrome check against `IIRFilterNode` and SciPy still pending, tasks 10.1 and 10.2). The preview UI (`src/game-preview/*`) still has fictional 10 / 6 / 3 values until Codex wires it to the store. Do not claim real-time filtering: every change takes effect on the next commit render.

## 5. DSP data interface [P0 / P1]

All arrays are at the 48 kHz scaled plan. `freqHz` axes are scaled DSP Hz (0..24000), not Game_Dial kHz. **UI wording rule**: any axis or readout built from these arrays must label itself as simulated, never as a real-world RF measurement — for example an axis pair labelled `"Simulated RF (scaled Hz)"` alongside `"Dial kHz"`, not `"Frequency (kHz)"` alone. See §4a for the full frequency-unit conversion table and this wording rule in the steering document.

```ts
export interface SeriesAxis { label: string; unit: string; }                  // e.g. { label: "Simulated RF (scaled Hz)", unit: "scaled Hz" }
/** The one wrapper for every exported datum. `unit` = unit of the values in `data` ("dBFS", "dB", "scaled Hz",
 *  "amplitude", "dial kHz"); `axis` = independent axis of array data, `null` for a scalar. */
export interface TaggedSeries<T> { data: T; tag: DataTag; unit: string; axis: SeriesAxis | null; }
export interface Spectrum { freqHz: Float64Array; dbfs: Float64Array; }       // Hann FFT, <= 5.86 Hz/bin, floor <= -100 dBFS
export interface FilterResponse { freqHz: Float64Array; magDb: Float64Array; } // analytic, 0..24000 Hz

export interface DetectorMetrics {          // present only while detectorMode === "rc" [P1]
  // display only (raw detector output; never judged)
  rippleRaw: number;                         // ratio, >= 0
  trackingErrorRaw: number;                  // ratio, >= 0
  // judged (after the fixed post-detector filter)
  efficiency: number;                        // eta = mean(detector output) / mean(reference envelope); pass >= 0.708
  trackingErrorPost: number;                 // delay-aligned, after the Detector_Chain; pass <= 0.08 on the service signal
  broadcastTrackingErrorPost: number;        // Broadcast_Check_Clip, same Tau; pass <= 0.10
  broadcastEfficiency: number;               // pass >= 0.708
  broadcastIncludesAudioLpf: boolean;        // false during Task D, true during Task E
}

export interface ReceptionMetrics {          // inputs of the evaluators; object always present, every member number | null
  levelLossDb1000: number | null;            // Task B: demodulated 1000 Hz level below its perfect-tuning value, dB (loss, >= 0); [P1] task 15.1
  fidelity1700Db: number | null;             // Speech_Fidelity: demodulated 1700 Hz level re 1000 Hz, dB; Task C gate >= -3; [P1] task 15.1
  fidelityDeltaDb: number | null;            // Task B: fidelity1700Db minus its perfect-tuning value, dB; Task B gate >= -3; [P1] task 15.1
  dirDb: number | null;                      // demodulated interference ratio (Task C); [P1] task 12.3
  qualityDb: number | null;                  // informational reception quality from measured SNR and DIR; [P1] task 12.3
  whistleLevelDb: number | null;             // demodulated 1400 Hz whistle relative to voice, informational; [P1] task 12.3
  hissReductionDb: number | null;            // Task E; [P1] task 14.3
  voiceLossDb1000: number | null;            // Task E; [P1] task 14.3
  voiceLossDb1700: number | null;            // Task E; [P1] task 14.3
}

// Missing values: `null` only. Every key is always present; never undefined, absent, NaN or a sentinel 0.
// Every RenderResult field except renderGeneration and stale is a TaggedSeries or null.
export interface RenderResult {
  renderGeneration: number;                  // see section 7
  stale: boolean;                            // true only when this is the previous result kept after a failed render
  signalStrengthDb: TaggedSeries<number> | null; // 20*log10(antenna gain of the target), dB, <= 0; null until P1 task 12.3
  snrDb: TaggedSeries<number> | null;        // dB, from three superposition renders, never from the gain formula alone; null until P1 task 12.3
  tuningOffsetHz: TaggedSeries<number>;      // scaled Hz: measured carrier peak minus bpfCenterHz
  tuningOffsetDialKhz: TaggedSeries<number>; // Game_Dial kHz: tuningOffsetHz / 400
  rfInputSpectrum: TaggedSeries<Spectrum>;
  rfFilteredSpectrum: TaggedSeries<Spectrum>;
  filterResponse: TaggedSeries<FilterResponse>;   // also readable on state change, without a render
  amWaveform: TaggedSeries<{ samples: Float32Array; startSample: number; sampleRate: 48000 }>;
  referenceEnvelope: TaggedSeries<Float32Array>;  // A_c(1 + m x(t)); shown for comparison, never feeds the detector
  detectorOutput: TaggedSeries<Float32Array>;     // RAW detector output (ripple visible). Shown only.
  postChainOutput: TaggedSeries<Float32Array>;    // after the fixed post-detector filter. This is the judged trace.
  detectorMetrics: TaggedSeries<DetectorMetrics> | null; // null while detectorMode === "ideal"
  receptionMetrics: TaggedSeries<ReceptionMetrics>;
  audioOutput: TaggedSeries<AudioBuffer>;         // 48 kHz mono
}
```

**Missing-value rule.** The only representation is `null`. It survives `JSON.stringify` (`undefined` is dropped, `NaN` silently becomes `null`), narrows with one `=== null` check under strict TypeScript, keeps the result shape identical from P0 to P1 (no code change in the UI when a field goes live), and keeps a measured 0 distinguishable from "not measured" (the earlier "0 before the antenna model" is withdrawn). Arrays inside a non-null series hold only finite values.

**Presence.** REQUIRED non-null from P0: `renderGeneration`, `stale`, `tuningOffsetHz`, `tuningOffsetDialKhz`, `rfInputSpectrum`, `rfFilteredSpectrum`, `filterResponse`, `amWaveform`, `referenceEnvelope`, `detectorOutput`, `postChainOutput`, `audioOutput`, and the `receptionMetrics` object itself. `null` until P1: `signalStrengthDb`, `snrDb`, `receptionMetrics.dirDb/qualityDb/whistleLevelDb` (task 12.3); `receptionMetrics.levelLossDb1000/fidelity1700Db/fidelityDeltaDb` (task 15.1); `receptionMetrics.hissReductionDb/voiceLossDb1000/voiceLossDb1700` (task 14.3); `detectorMetrics` (task 13.4, and only while `detectorMode` is `"rc"`). An evaluator with a `null` input returns `NOT_YET` with a reason key ending `.unavailable`.

Units, lengths and rates:

- `signalStrengthDb`, `snrDb`, `*Db` fields: dB, finite. `rippleRaw`, `trackingError*`, `efficiency`: unitless ratios, finite, non-negative.
- Spectra: 0..24000 Hz, Hann window, at most 5.86 Hz per bin. The proposed size is a 16384-point FFT (about 2.93 Hz per bin, 8193 bins). **Codex must read `freqHz.length` and never hard-code a bin count.**
- `filterResponse`: analytic, proposed 5 Hz grid (4801 points). Read `freqHz.length`.
- Time-domain arrays: 48000 samples per second. The window length is chosen by the render and is not fixed by this contract; read `samples.length`. Preview renders target 1 s or less (provisional; Chrome measurement pending), inside the 1-5 s range validated in Milestone 1.
- `amWaveform`, `referenceEnvelope`, `detectorOutput`, `postChainOutput` come from the same render window and the same state snapshot. All fields of one `RenderResult` come from one render.
- If a spectrum or response contains NaN or Infinity, the render fails (see below); the UI never receives such an array. An exact-zero spectrum bin (-Infinity dBFS) is held at the floor, `-160` dBFS (`SPECTRUM_FLOOR_DBFS`).
- **Tags as shipped (P0, task 8.1).** `measured`: both spectra, `amWaveform` (the RF_Filter output, 4800 samples from sample 4800), `detectorOutput` (raw rectifier tap), `postChainOutput` (Milestone 1 Detector_Chain output), `audioOutput`, and `tuningOffsetHz` / `tuningOffsetDialKhz` **on-band**. `illustrative`: `referenceEnvelope` (computed from the known synthesis parameters, not from the render; all zeros off-band) and `tuningOffset*` **off-band** (no carrier peak exists in a noise-only render, so the field holds the plan offset between the nearest station's carrier and the held filter centre; check `tag` before using it as a measurement). `receptionMetrics` is present with every member `null`.
- Spectrum and waveform windows start at sample 4800 (after the 100 ms settling region). Spectra are 16384-point Hann FFTs (8193 bins, 2.93 Hz); axis `{ label: "Simulated RF (scaled Hz)", unit: "scaled Hz" }`. Time series use axis `{ label: "Time", unit: "s" }`. `src/receiver` also exports `DIAL_HZ_PER_KHZ` (400), `dialKhzToScaledHz`, `scaledHzToDialKhz`, `mapDialToScaled` and `findSpectrumPeak` (Hann-interpolated line peak, for example the carrier).
- `publishRenderResult(state, generation)` rejects with `RangeError` when `power` is false (no render, no audio) and with `StageError` (field `stage`) on NaN or Infinity in an exported array.

Task results (pure evaluators over `RenderResult`; see section 9):

```ts
export type TaskId = "A" | "B" | "C" | "D" | "E";
export type TaskStatus = "PASS" | "NOT_YET";
export interface TaskResult {
  status: TaskStatus;
  reasonKey: string;                         // plain-language i18n key naming the failing metric, e.g. "taskD.tooLargeClipping"
  metrics: Record<string, number>;           // the measured values and thresholds used, for the clue text
}
export type TaskResults = Record<TaskId, TaskResult>;
```

Functions and callbacks Codex calls (the module path is `src/receiver/index.ts`; signatures are fixed by design, the wrapper names for tasks are proposals):

```ts
export function createReceiverStore(init?: Partial<ReceiverStateData>): { // shipped as createReceiverState(init?: ControlPatch): ReceiverState
  get(): Readonly<ReceiverStateData>;
  set(patch: Partial<ReceiverStateData>): void;       // throws RangeError on invalid values
  subscribe(fn: (s: Readonly<ReceiverStateData>) => void): () => void;
};
export function requestRender(state: Readonly<ReceiverStateData>): number; // call on every commit event; debounced and guarded; returns the generation; no-op while power is false
export function onRenderResult(fn: (r: RenderResult) => void): () => void;
export function onRenderError(fn: (stage: string, keepingStale: RenderResult | null) => void): () => void;
export function onTaskResults(fn: (t: TaskResults) => void): () => void;  // [P1, NOT shipped yet] PASS only after two consecutive qualifying commit renders
// Also shipped: publishRenderResult(state, generation, options?): Promise<RenderResult> (rejects RangeError when power is false),
// computeFilterResponse(state) (render-free), disposeRenderScheduler(), and the cue builders / createCueController (cues.ts).
// Added (power-off invalidation): notifyPowerChanged(power: boolean): void; Scheduler.invalidate(): void (renderScheduler.ts).
// `TaskId`, `TaskResults` and the evaluators arrive with task 15; `TaskResult` and `TaskStatus` types are exported now.
```

Error and stale flags:

- A failed render publishes `onRenderError(stageName, previousResult)` and keeps the previous result readable with `stale: true`. Show a small "reading is out of date" state; never show stale data as current.
- A missing speech clip or broadcast clip surfaces as a NOT_YET with reason (`taskD.broadcastUnavailable`) and no fabricated metric.
- Off-band tuning is a normal result (noise only), not an error.

Note on `receptionMetrics`: the evaluators' inputs are grouped in this one typed object (field names now fixed by `receiver-mvp-dsp` design.md, matching this section; this closes the naming part of open issue O-2). Two different "retention" ideas are kept apart: the basic RF filter specification (gain at the target carrier ± 1000 Hz within 3 dB, at perfect tuning only; a filter-design property, not a `RenderResult` field) and `fidelity1700Db` (demodulated 1700 Hz level relative to 1000 Hz, measured at the current tuning), which the Task B and Task C evaluators use.

**Change note (power-off invalidation).** Only additions; every existing export and signature is unchanged.

- New export `notifyPowerChanged(power: boolean): void`. Call it when power changes. With `false` it invalidates the shared scheduler; with `true` it does nothing. Idempotent.
- `requestRender(state)` with `state.power === false` now also invalidates (before, it only returned the current generation). Behaviour visible to consumers: a render that was in flight or pending when power went off never reaches `onRenderResult` or `onRenderError` (no result, no error, no stale copy), and the previous result is forgotten, so after power-on the next published result is always from a request made after power-on. A render in flight at power-off still runs to completion (it cannot be aborted), so a new request after power-on starts only when it ends.
- The generation counter is bumped by an invalidation that had something to drop (pending request, timer, in-flight run of the current generation or a published result), so `requestRender` after an invalidation returns a generation higher than before. It is still monotonic; do not assume consecutive values. With nothing to drop, `requestRender(power false)` returns the generation unchanged (0 on a fresh scheduler), as before.
- `Scheduler<R>` (renderScheduler.ts) gains `invalidate(): void`. Code that implements the `Scheduler` interface itself (test doubles) must add it.
- Stale rule: after power-off, `onRenderError`'s `keepingStale` is `null` for the next failure, because no previous result is kept across a power cycle. UI should clear its displayed result on power-off.

### 5a. Shipped P0 API (`src/receiver/index.ts`, task 11.1 sync)

Everything below is exported from `src/receiver/index.ts` and matches the code. Where this section and an earlier part of the contract differ, this section wins. Pure TypeScript, no DOM access at module load, no import from `src/game-preview/*`. Browser-only functions are marked (browser).

**State (`state.ts`).**

| Export | Signature or value |
|---|---|
| `createReceiverState` | `(init?: ControlPatch) => ReceiverState`; `get()`, `set(patch)` (RangeError, state unchanged), `subscribe(fn)` returns unsubscribe |
| `ReceiverStateData` | M1 fields (derived) + 9 controls, see §3 |
| `deriveM1State` | `(s: Pick<ReceiverStateData, "tuningKhz" \| "rfBandwidthSetting" \| "volume">) => DerivedM1State`. Pure. `bpfCenterHz` = `mapDialToScaled(tuningKhz).centreHz` (held at the window edge when off-band); `bpfBandwidthHz` = the **effective** (clamped) bandwidth, not always 14000 / 5000 / 3000; `bpfSections` 3 / 4 / 4; `outputGain` = `volume`. The four derived keys cannot be patched. |
| `ControlPatch`, `RfBandwidthSetting`, `DetectorMode`, `DerivedM1State` | types |
| `CONTROL_KEYS`, `STATE_RANGES`, `RECEIVER_CONTROL_DEFAULTS`, `RECEIVER_STATE_DEFAULTS` | constants. Ranges: `tuningKhz` 600..1600 step 1 (default 820); `volume` [0, 1] (0.5); `antennaAngleDeg` [0, 180) (0); `detectorTauUs` [20, 2000] (1000); `audioLpfCutoffHz` [1200, 6000] (6000); `rfBandwidthSetting` default `"wide"`; `power` / `serviceMode` default false; `detectorMode` default `"ideal"` |

**Tuning and RF filter.** `GAME_DIAL` ({600, 1600, 1}), `STATION_WINDOWS` (A: dial 1080, 8000 Hz, 1075..1084; B: dial 1090, 16000 Hz, 1086..1095; 400 Hz per dial-kHz), `GUARD_DIAL_KHZ` (1085), `mapDialToScaled(dialKhz): { onBand, centreHz, stationId }` (never throws), `scaledOffsetHz(dialKhz)`, `RF_FILTER_TABLE`, `EDGE_MARGIN_HZ` (500), `effectiveBandwidthHz(centreHz, nominalHz)`, `rfFilterParams(centreHz, setting)`, `bpfSosForSetting(centreHz, setting)`, `rfFilterResponse(centreHz, setting, freqsHz)`.

**Render and data interface.**

| Export | Signature and behaviour |
|---|---|
| `requestRender` | `(state) => number`. Commit-event entry point, debounced and generation-guarded. With `power` false it invalidates the scheduler and returns the current generation. |
| `notifyPowerChanged` | `(power: boolean) => void`. `false` invalidates; `true` is a no-op; idempotent. |
| `onRenderResult` / `onRenderError` | `(fn) => unsubscribe`. Error callback: `(stage: string, keepingStale: RenderResult \| null)`. |
| `publishRenderResult` (browser) | `(state, generation, options?) => Promise<RenderResult>`. Rejects `RangeError` for a bad generation or `power: false`; `StageError` (field `stage`) on NaN or Infinity in an exported array. |
| `computeFilterResponse` | `(state) => TaggedSeries<FilterResponse>`. Render-free. |
| `disposeRenderScheduler` | `() => void`. Drops listeners; a later call recreates the scheduler. |
| `STATION_SEARCH_VIEW` | `ReadonlyArray<TaggedSeries<StationSearchEntry>>`: 1080 "Moonlight Radio", 1090 "Alignment whistle"; every entry `tag: "illustrative"`, `unit: "dial kHz"`, `axis: null`. |
| Spectra helpers | `computeSpectrum`, `findSpectrumPeak`, `emptyReceptionMetrics`, `dialKhzToScaledHz`, `scaledHzToDialKhz`, `assembleRenderResult`, constants `SPECTRUM_FFT_SIZE` (16384), `SPECTRUM_FLOOR_DBFS` (-160), `DIAL_HZ_PER_KHZ` (400), `SIMULATED_RF_AXIS`, `DIAL_KHZ_AXIS`, `TIME_AXIS` |
| Pipeline | `planRender`, `runRenderChain` (browser), `toAudioBuffer` (browser), `RENDER_LENGTH_SAMPLES` (48000). Only `power`, `tuningKhz` and `rfBandwidthSetting` affect a P0 render; `volume` is playback gain and never enters it. `detectorMode "rc"`, `serviceMode`, `antennaAngleDeg`, `audioLpfCutoffHz` are stored but ignored until P1. |
| Noise | `generateNoise(lengthSamples, seed = NOISE_SEED (12345), sigma = NOISE_SIGMA (0.022))` seeded, bit-identical per arguments |
| Types | `DataTag`, `SeriesAxis`, `TaggedSeries<T>`, `Spectrum`, `FilterResponse`, `ReceptionMetrics`, `DetectorMetrics`, `RenderResult`, `TaskStatus`, `TaskResult`, `StationSearchEntry`, `Scheduler<R>`, `SchedulableResult`, `RenderPlan`, `RenderChainOutput` |

**`RenderResult` fields, tags and null rule (as shipped).** `DataTag` stays `"measured" | "illustrative"`; no third value exists.

| Field | Shipped value | Tag, unit, axis |
|---|---|---|
| `renderGeneration`, `stale` | generation of the request; `stale` true only on the kept-after-failure copy | plain values |
| `signalStrengthDb` | task 12.3, on-band: carrier peak of the tuned station in this render's `rfInputSpectrum` relative to the unscaled carrier amplitude (so 0 dB at the station's best antenna angle, <= 0 always). `null` off-band | `measured`, `"dB"`, axis `null` |
| `snrDb` | task 12.3, on-band: `10*log10(P_target / P_noise)` of the RF_Filter output over the 100-600 ms window, target = the tuned station alone (after its antenna gain), noise = the seeded Noise_Source; never from the gain formula. `null` off-band | `measured`, `"dB"`, axis `null` |
| `tuningOffsetHz` | on-band: measured carrier peak minus `bpfCenterHz` | `measured`, `"scaled Hz"`, axis `null` |
| `tuningOffsetDialKhz` | `tuningOffsetHz / 400`, same tag as `tuningOffsetHz` | `"dial kHz"`, axis `null` |
| off-band `tuningOffset*` | developer-approved: the plan offset between the nearest station's carrier and the held filter centre (no carrier peak exists in a noise-only render) | **`illustrative`**; check `tag` before treating it as a measurement |
| `rfInputSpectrum`, `rfFilteredSpectrum` | 16384-point Hann FFT from sample 4800 (8193 bins) | `measured`, `"dBFS"`, `SIMULATED_RF_AXIS` |
| `filterResponse` | analytic, 5 Hz grid (4801 points), from the coefficients the render used | **`analytic`** (retagged from `measured` in the Phase 2 review), `"dB"`, `SIMULATED_RF_AXIS` |
| `amWaveform` | `{ samples (RF_Filter output, 4800 samples from sample 4800), startSample: 4800, sampleRate: 48000 }` | `measured`, `"amplitude"`, `TIME_AXIS` |
| `referenceEnvelope` | theoretical envelope computed from the known modulator (never from the render, never read by the detector); all zeros off-band | **`illustrative`**, `"amplitude"`, `TIME_AXIS`. Describe it to players as a theoretical envelope, not a measurement. |
| `detectorOutput`, `postChainOutput` | raw rectifier tap, and the M1 Detector_Chain output (4800 samples each, same window) | `measured`, `"amplitude"`, `TIME_AXIS` |
| `detectorMetrics` | `null` until P1 task 13.4, and only while `detectorMode` is `"rc"` | n/a |
| `receptionMetrics` | always present; since task 12.3 `dirDb`, `qualityDb` and `whistleLevelDb` are numbers on-band and `null` off-band; the other members stay `null` until tasks 14.3 and 15.1 | `measured`, `"dB"`, axis `null` |
| `audioOutput` | 48 kHz mono `AudioBuffer`, peak -3 dBFS, no playback gain applied | `measured`, `"amplitude"`, `TIME_AXIS` |

Null rule: a field that is not implemented or not computed is `null`; every key is always present; never `undefined`, absent, `NaN` or a sentinel 0. Arrays inside a non-null series are finite (exact-zero spectrum bins are held at -160 dBFS).

**P1 fields that are `null` now, and who fills them.** Tasks 12 to 15 only replace these nulls and add controls; no type changes shape, no field is removed or renamed, and no existing tag changes.

| Field | Filled by |
|---|---|
| `signalStrengthDb`, `snrDb` | task 12.3 (antenna model and noise superposition): **shipped**, `null` off-band |
| `receptionMetrics.dirDb`, `qualityDb`, `whistleLevelDb` | task 12.3: **shipped**, `null` off-band. `dirDb = 10*log10(P_desired/P_interferer)` of the 1000 Hz and 1400 Hz tones in the demodulated output (desired = tuned station's tone); `whistleLevelDb = 10*log10(P_1400/P_1000)`; `qualityDb = min(snrDb, dirDb)` (informational) |
| `detectorMetrics` (stays `null` while `detectorMode` is `"ideal"`) | task 13.4 |
| `receptionMetrics.hissReductionDb`, `voiceLossDb1000`, `voiceLossDb1700` | task 14.3 |
| `receptionMetrics.levelLossDb1000`, `fidelity1700Db`, `fidelityDeltaDb` | task 15.1 |
| `onTaskResults`, `TaskId`, `TaskResults`, evaluators | task 15 (new exports, additive) |

The controls `antennaAngleDeg`, `serviceMode`, `detectorMode`, `detectorTauUs` and `audioLpfCutoffHz` already exist in Receiver_State and validate today; Codex can bind them now, and they start changing renders when the P1 task that reads them lands. Until then the UI must not claim an effect from them.

**Scheduler semantics (`renderScheduler.ts`).** `createRenderScheduler({ run, debounceMs = 150, timer? })` returns `{ requestRender, onResult, onError, getLatest, getGeneration, dispose, invalidate }`; `DEFAULT_RENDER_DEBOUNCE_MS` is 150 (provisional until the Chrome measurement).

- Every `requestRender` increments the generation, replaces the single pending request and restarts the 150 ms debounce timer. At most one render is in flight and one pending.
- A result or failure is published only if its generation still equals the latest one; otherwise it is dropped silently.
- A failure publishes `onError(stage, keptResult | null)` and re-publishes the previous result with `stale: true` through `onResult`.
- `invalidate()` (power off): clears the timer and pending request, forgets the latest result, drops the in-flight result or failure. The generation is bumped only if something was pending, in flight for the current generation, or published; repeated calls are idempotent. Generation values are strictly increasing but **not consecutive** after an invalidation; do not assume `+1`.
- The scheduler has no animation-frame loop. Immediate controls are read from `get()` and never wait on it.

**Station cues (`cues.ts`).** Each cue is an `AM pipeline render` (labelled in `CueData.label`); fades and gain are the `playback mix` (`CueData.playbackLabel`).

| Cue id | Channel | Label | Content |
|---|---|---|---|
| `rx.whistle.1090` | `rx` | AM pipeline render | Station B 1400 Hz tone, receiver tuned to dial 1090, loop (1 s render) |
| `rx.station.id` | `rx` | AM pipeline render; `inputLabel` `pre-recorded audio` | Station A carrying the M1 speech test clip, not the final station-ID line |
| `amb.static.loop` | `amb` | AM pipeline render | Seeded Noise_Source through the receive chain, off-band dial 820, loop (4.5 s render) |

Exports: `CUE_SOURCE_LABELS` (`"AM pipeline render"`, `"pre-generated DSP output"`, `"pre-recorded audio"`, `"playback mix"`), `CUE_DEFINITIONS`, `CueId`, `CueChannel` (`"rx" | "amb"`), `CueData`, `buildWhistleCue(options?)`, `buildStationIdCue(options?, fetchClip?)`, `buildStaticCue(options?)` (all browser, return `Promise<CueData>`), `makeLoopCue`, `findLoopPoints`, `loopDiscontinuity`, `createCueController(options?)`. The controller has `start(cue, gain)` (call from a user gesture; one active cue per channel; a new cue fades the old one out), `stop(channel)`, `stopAll()`, `active(channel)`, `contextCreated`; `gain` must be in [0, 1] or `ConfigError`. Not shipped: `rx.whistle.leak` (P1), the final broadcast.

### 5b. Change notes for Codex (design-phase stub to shipped P0)

1. `RenderResultSkeleton` is removed. `publishRenderResult` returns the canonical `RenderResult`.
2. `TaggedSeries<T>` has `unit` and `axis` (`SeriesAxis | null`) in addition to `data` and `tag`. Axis labels: `"Simulated RF (scaled Hz)"`, `"Dial kHz"`, `"Time"`. `SeriesAxis.unit` for the RF axis is `"scaled Hz"`, not `"Hz"`.
3. `tuningOffsetHz` and `tuningOffsetDialKhz` are `TaggedSeries<number>` (not plain numbers). Tag is `measured` on-band and `illustrative` off-band (approved).
4. `referenceEnvelope` is tagged `illustrative` (approved): a theoretical envelope from the known modulator. `DataTag` has no new value.
5. `receptionMetrics` is added: always present as a `TaggedSeries<ReceptionMetrics>`, every member `null` until its P1 task. `signalStrengthDb`, `snrDb` and `detectorMetrics` are `TaggedSeries<...> | null` and `null` at P0.
6. `requestRender`, `onRenderResult`, `onRenderError`, `disposeRenderScheduler` are shipped. `requestRender` returns the generation and does nothing while power is off.
7. Power-off invalidation: new `notifyPowerChanged(power)` and `Scheduler.invalidate()`. After power-off no pending or in-flight result or error is delivered, and the previous result is forgotten (clear the display on power-off). Generations are not consecutive after an invalidation. Test doubles that implement `Scheduler` need `invalidate`.
8. `publishRenderResult` rejects with `RangeError` while `power` is false (the earlier all-null skeleton result for power-off is gone). Do not call it with power off.
9. `STATION_SEARCH_VIEW` entries now carry `unit: "dial kHz"` and `axis: null`.
10. `deriveM1State` takes the dial mapping from `mapDialToScaled` and the bandwidth from `rfFilterParams`, so `bpfBandwidthHz` is the effective (clamped) value near a window's far edge.
11. `createReceiverStore` is shipped as `createReceiverState(init?: ControlPatch)`; `ControlPatch` accepts only the nine control keys.
12. Dial step is 1 kHz in `src/receiver` (`GAME_DIAL.step`); `src/game-preview/radio-settings.ts` still has 10 (Codex action item §0a-1).
13. Cues (`cues.ts`) and the `createCueController` playback controller are shipped, with the source labels above.
14. Still not shipped: `onTaskResults`, `TaskId`, `TaskResults`, evaluators, RC detector, Audio_LPF, final broadcast (`prepareFinalBroadcast`). See the P1 table above.
15. Task 12.3 (additive, no type or tag changed): `antennaAngleDeg` now changes the render. On-band, Station A is scaled by `antennaGain(angle, 30)` and Station B by `antennaGain(angle, 70)` before the sum, the seeded Noise_Source (sigma 0.022, angle independent) is added, and `signalStrengthDb`, `snrDb`, `receptionMetrics.dirDb/qualityDb/whistleLevelDb` become `measured` numbers. They stay `null` off-band (no carrier, no target signal), so check `=== null`. `planRender`'s on-band plan gains `antennaGains` and `noise`; `RenderChainOutput` gains the optional `rfTarget` and `rfNoise`; new export `applySosFloat64`. `referenceEnvelope` scales with the tuned station's antenna gain (still `illustrative`). On-band renders now include one extra synthesis (the tuned station alone) and noise, so the on-band render is somewhat slower than the P0 figure (browser timing pending). A UI that showed 0 dB or "no noise" for on-band renders must read the new fields.

### 5c. Phase 2 measurements (story-progression-p0, lean scope)

Spec: `.kiro/specs/story-progression-p0/` task 13.1 to 13.5. Source: `src/receiver/carrierLoss.ts`, `calibrationHints.ts`, `dataInterface.ts`, `spectra.ts`, `detectorStage.ts`, all exported from `src/receiver/index.ts`. This section is additive: it records what the code does. **Nothing here is verified until the developer runs typecheck, tests and build, and nothing is wired or checked in a browser.** No threshold, evaluator, reason key, DSP algorithm, frequency mapping or PASS rule changed. Tasks 13.6 and 13.7 are deferred (lean release scope).

**Data tag.** `DataTag` is now `"measured" | "analytic" | "illustrative"`. `analytic` means computed from the known source and the filter or detector math, not read from a render output. It is never a measurement. It is used by `detectorReference`, `rfFilterCentreHz` and `audioFilter.response`.

**New or changed `RenderResult` fields** (all required keys on the type; add them to any typed `RenderResult` literal):

| Name | Type | Unit | Sign | Tag | Source | Null cases |
|---|---|---|---|---|---|---|
| `carrierLossDb` | `TaggedSeries<number> \| null` | dB, axis `null` | 0 = as good as perfect tuning of the same bandwidth setting; negative = carrier lost. Not clamped: it can read slightly above 0 (the unit test tolerance is +0.25 dB). Not assumed monotonic in the dial. | measured | `20*log10((post/pre) / perfectTuningCarrierGain(setting, carrierHz))`. `pre` and `post` are Hann-windowed single-bin carrier levels (16384 samples from sample 4800) of the render's RF input (`out.rf`) and RF_Filter output (`out.taps.bpf`). The reference is a pure carrier through the same setting's filter centred on that carrier (`bpfSosForSetting`, so the effective-bandwidth clamp applies). | `null` off-band, in Service_Mode, and when a level or the reference gain is not positive and finite. Never 0 as a placeholder. `signalStrengthDb` is unchanged. |
| `tuningErrorDialKhz` | `TaggedSeries<number> \| null` | dial kHz, axis `null` | Dial minus the centre of the nearest station window (1080 or 1090). Positive = dial above the station. | illustrative (derived from the mapping, not from a render) | `tuningErrorDialKhz(dialKhz)` in `carrierLoss.ts`. The guard 1085 and below count to Station A, above to Station B. | Present off-band (guard 1085 reads +5, Station A). `null` in Service_Mode (the dial is ignored) and for a non-finite dial. |
| `detectorReference` | `TaggedSeries<Float32Array> \| null` | amplitude, time axis | n/a | analytic | The Reference_Envelope after the RF_Filter's envelope response and the Detector_Chain, placed with the lag, gain and means of the `trackingErrorPost` fit (`computeDetectorReference`, `judgedTrackingFit`). Window samples 4800..9599, indexed by reference time. To overlay, draw `data[k]` at the time of `postChainOutput` sample `k + lagSamples`. | `null` in ideal mode, off-band, and when no honest fit exists (non-finite numbers). |
| `detectorAlignment` | `TaggedSeries<{lagSamples, gain, meanPost, meanReference}> \| null` | axis `null` | `lagSamples`: post-chain output is read at `i + lagSamples` against the reference at `i`. | measured (fitted to this render's post-chain output) | The same fit that produced `trackingErrorPost`. | `null` exactly when `detectorReference` is `null`. |
| `detectorOutputSource` | `"rc-raw" \| "rectifier"` | n/a | n/a | n/a (label) | `"rc-raw"` iff the render ran the RC detector (`detectorMode === "rc"`); `"rectifier"` is the Milestone 1 rectifier tap. | Always present. |
| `rfFilterCentreHz` | `TaggedSeries<number>` | scaled Hz, axis `null` | n/a | analytic (designed filter centre) | Centre of the RF_Filter this render used (`filterState.bpfCenterHz`). 8000 in Service_Mode whatever the dial says. Same centre as `filterResponse`. | Always present. |

**Retag.** `audioFilter.response` changed from `measured` to `analytic` (the designed Audio_LPF magnitude, dB, 5 Hz grid, 0 to 24000 Hz, audio Hz axis). `filterResponse` (the RF response) is also `analytic` in the actual Kiro `2893667` source (confirmed during Phase 3); earlier prose saying measured was outdated.

**Audio spectrum fields to reuse (already existed, no new field).** `audioFilter.preSpectrum` and `audioFilter.postSpectrum` (measured, dBFS, Hann FFT of the same window as the other spectra, audio Hz axis), `audioFilter.response` (analytic, dB, audio Hz axis) and `audioFilter.cutoffHz` (the cutoff that was applied). `audioFilter` is `null` while `detectorMode === "ideal"`. Frequencies are post-detector audio Hz, not scaled RF.

**New exports.**

| Name | Returns | Tag, unit | Notes |
|---|---|---|---|
| `carrierLossResolution(setting)` | `TaggedSeries<{worstLossDb, carrierLossFlat}>` | illustrative, dB, axis `null` | Computed from the real filter responses (`rfFilterResponse` of `bpfSosForSetting`, clamp included) at the carrier of each window for every on-band dial position, not from a render. `worstLossDb` is the most negative loss. `carrierLossFlat` is `worstLossDb > -1` (threshold `CARRIER_LOSS_FLAT_THRESHOLD_DB = 1`). The code comment expects this for WIDE; the values are not run. |
| `calibrationHint(task, input)` | `CalibrationHint {task, reasonKey, parameter, direction, basis, messageKey}` | n/a | Pure. `input` is `{reasonKey, status, result, state}`. `direction` is `"increase" \| "decrease" \| "none-clear"`; `basis` is `null` exactly when `none-clear`. `messageKey` is a stable key for localisation. It never carries a number or a target value. |
| `CALIBRATION_HINT_RULES` | `ReadonlyMap<string, CalibrationHintRule>` | n/a | Every reason key the hints know, with its rule. |
| `TUNING_OFFSET_DEAD_BAND_DIAL_KHZ` | `0.25` | dial kHz | A measured on-band offset smaller than this gives no direction (`calibrationHint.B.onStation`). |

**Tuning direction.**
- The two fields have opposite signs. `tuningOffsetDialKhz` = station carrier minus filter centre: positive means the dial is below the station (turn up), negative means above (turn down); dial 1082 reads about -2, dial 700 reads +5. `tuningErrorDialKhz` = dial minus station centre: positive means the dial is above the station (turn down), negative means below (turn up).
- `carrierLossDb` gives magnitude only. Do not infer a direction from it.
- When `carrierLossResolution(setting).data.carrierLossFlat` is true, show the offset, not the meter loss.
- Off-band dials and the guard 1085 mean "search". A direction may then come only from `tuningErrorDialKhz`, shown as illustrative.

**Hint rules.** PASS gives `none-clear` / `calibrationHint.hold`. A `*.confirming` key gives `none-clear` / `calibrationHint.confirming`. A `null` result gives `calibrationHint.noResult`, a `stale` result `calibrationHint.stale`, and an unknown key or a key of another task `calibrationHint.unknownReason`, all `none-clear`. A direction needs the reason key and a measured cross-check that the other side is fine, and a control that can still move that way; otherwise the hint is `none-clear` with the task's neutral message.

| Reason key | Parameter | Direction | Basis | Cross-check before a direction is returned |
|---|---|---|---|---|
| `taskB.levelLoss`, `taskB.fidelityLoss` | `tuningKhz` | by `tuningOffsetDialKhz` sign (positive, dial below the station: increase; negative, dial above: decrease) | measured | Service_Mode off, dial on-band, `tuningOffsetDialKhz` measured and finite, `abs(offset) >= 0.25` |
| `taskC.interference` | `rfBandwidthSetting` | decrease (narrower), only at WIDE; MEDIUM and NARROW give `none-clear` / `calibrationHint.C.adjust` | reasonKey | measured `fidelity1700Db >= TASK_C.fidelity1700MinDb`; setting is WIDE |
| `taskC.fidelityLoss` | `rfBandwidthSetting` | increase (wider), only at NARROW; MEDIUM and WIDE give `none-clear` / `calibrationHint.C.adjust` | reasonKey | measured `dirDb >= TASK_C.dirMinDb`; setting is NARROW |
| `taskD.tooSmallWeak` | `detectorTauUs` | increase | reasonKey | measured `trackingErrorPost <= TASK_D.serviceTeMax`; tau below its maximum |
| `taskD.tooLargeClipping` | `detectorTauUs` | decrease | reasonKey | measured `efficiency >= TASK_D.etaMin`; tau above its minimum |
| `taskE.tooMuchHiss` | `audioLpfCutoffHz` | decrease | reasonKey | measured voice losses (1000 and 1700 Hz) not above `TASK_E.voiceLossMaxDb`; cutoff above its minimum |
| `taskE.tooDull` | `audioLpfCutoffHz` | increase | reasonKey | measured `hissReductionDb >= TASK_E.hissReductionMinDb`; cutoff below its maximum |

`none-clear` by setting: `taskC.interference` and `taskC.fidelityLoss` at MEDIUM (the side is unclear; this stops hints sending the player between WIDE and NARROW).

Always `none-clear` (they never carry a direction): `taskB.unavailable`, `taskB.offStation` (search message), `taskC.unavailable`, `taskC.offStation`, `taskD.broadcastDistorted` (side unknown), `taskD.broadcastUnavailable`, `taskD.unavailable`, `taskD.notServiceMode`, `taskE.broadcastDistorted` (side unknown), `taskE.unavailable`, `taskE.notRcMode`, `taskE.offStation`, `task<B|C|D|E>.powerOff`, `task<B|C|D|E>.confirming`. The `mapping` basis exists in the type but no rule uses it. The Task B hint reads only measured data (`tuningOffsetDialKhz` with tag `measured`), so an off-band offset (tagged illustrative) never gives a direction.

**Ripple is display only.** `rippleRaw` and `trackingErrorRaw` are shown, never read by a hint, and never a Task D failure or a direction (steering rule 9). Task D is judged on `postChainOutput` against the reference after the same chain.

**What did not change.** No threshold, evaluator, reason key, DSP algorithm, frequency mapping or PASS rule changed in Phase 2. **Unverified:** typecheck, tests and build have not been run for these changes, no numeric value in this section was measured, and no browser check was made.

## 6. Mock-free stubs for parallel development

Until P0 and P1 land, Codex may use a stub store and a stub `requestRender` that:

1. Implements section 3 exactly (ranges, `RangeError`, one notification per patch).
2. Resolves a `RenderResult` after a fixed delay in the canonical section 5 shape (every `TaggedSeries` tagged `illustrative`, fields not yet implemented `null`) and `audioOutput` silent.
3. Returns `TaskResult` values driven by a developer debug switch, never by invented DSP numbers.

The UI must render the same layouts either way. The stub is deleted when `src/receiver/` merges. Nothing built on the stub may be described as DSP.

## 7. Update policy

| Rule | Value |
|---|---|
| What triggers a render | Commit events only: dial drag released, step button pressed, WIDE / MED / NARROW pressed, antenna knob released, Tau or audio-filter knob released, service switch, or entering a task. Never a render per animation frame. |
| Debounce | After the last commit, wait a settle interval before starting the render. Default 150 ms (provisional; Chrome measurement fixes it). A new commit resets the timer. |
| Immediate (no render) | Needle and knob art, dial readout, volume, power lamp, Bobo animation, the schematic search strip, `filterResponse` (analytic, available on state change). |
| Per frame | Only UI animation (CSS transitions, canvas redraw of an already published result). No DSP, no `set` calls. |
| Preview render | One short offline render (about 1 s or less of signal) producing the spectra, waveforms, metrics and `audioOutput` loop. Short measurement blocks are used for the analyzer; the audio loop is the same render. |
| Full render | Only the final broadcast (about 35 s). See "Final broadcast" below. |
| Generation guard | Every request gets a monotonically increasing `renderGeneration`. A result is published only if its generation equals the latest requested one. An older result that resolves late is discarded and never overwrites the published result or the evaluator input. |
| Queue | One render in flight plus at most one pending request. A newer request replaces an older pending one. |
| Two-pass rule | A task reports PASS to the director only after two consecutive qualifying commit renders. One lucky commit does not complete a task. |
| Power off | No render, no audio. |
| Audio context | Created only after a user gesture. |

**Final broadcast (`farewell`):** the Nov. 4 sign-off is rendered through the player's final Receiver_State (tuning, RF bandwidth, antenna angle, `detectorMode "rc"`, `detectorTauUs`, `audioLpfCutoffHz`). The clean source file is never played. If the render is slow (decided by a Chrome measurement, threshold 10 s), it is pre-rendered once with a visible loading state before `farewell` starts, and playback starts only after the render resolves. Proposed API (name may change): `prepareFinalBroadcast(state): Promise<AudioBuffer>` plus a `finalBroadcast.loading` state for the UI.

## 8. Game events (UI -> director)

Existing events that still apply are kept. New and changed rows are marked.

| Event | Payload | Fired when | Source |
|---|---|---|---|
| `power.changed` | `{ on: boolean }` | Power switch toggled | `receiver-power` |
| `tuning.changed` | `{ frequencyKhz: number, strength: number, locked: boolean }` | Every dial change | `onChange` + `previewTuningFeedback` today; from P0 `strength` and `locked` come from the last measured result |
| `tuning.committed` | `{ frequencyKhz: number, locked: boolean }` | Drag released or step pressed | `onCommit("tuning")` |
| `filter.changed` | `{ bandwidth: "wide" \| "medium" \| "narrow" }` | RF filter button | `onCommit("filter")` |
| `antenna.committed` (new) | `{ angleDeg: number }` | Antenna knob released | analyzer |
| `detector.committed` (new) | `{ tauUs: number }` | Tau knob released | analyzer |
| `audioFilter.committed` (new) | `{ cutoffHz: number }` | Audio filter knob released | analyzer |
| `service.changed` (new) | `{ on: boolean }` | Service switch | analyzer |
| `task.result` (new) | `{ task: TaskId, result: TaskResult }` | A task changes status (after the two-pass rule) | Receiver_Core via `onTaskResults` |
| `bobo.clicked` | `{ presence: "hidden" \| "faint" \| "visible" }` | Bobo clicked | `bobo` |
| `object.opened` | `{ id: "desk-note" \| "cassette-case" \| "tag" \| "notebook", side?: "front" \| "back", page?: string }` | Note reader page shown, radio inspected, notebook page opened | `desk-note`, `note-reader`, `inspect-radio` |
| `view.changed` | `{ view: "workshop" \| "radio" \| "analyzer" }` | View switch (`analyzer` is new) | `inspect-radio`, `return-workshop`, analyzer |
| `transcript.opened` | `{ cueId }` | Transcript button | `read-farewell` |
| `clue.requested` | `{}` | Hint button | `show-clue` |
| `idle.tick` | `{ idleMs: number }` | Once per second without input | timer |
| `cue.marker` | `{ cueId, marker: string }` | Audio reaches a named marker | audio layer |
| `cue.ended` | `{ cueId }` | Audio cue finished | audio layer |
| `chapter.actionPressed` | `{ beat }` | `chapter-action` button | `chapter-action` |

Derived signals computed by the director (not new UI state):

- `tuned` = `power && mapDialToScaled(tuningKhz).stationId === "A"` (today: `frequencyKhz === 1080`)
- `near` = `power && strength >= 0.5` for 1080 (from P0, from the measured reception quality)
- `whistle` = `power && stationId === "B"` (dial 1090)
- `tunedMs` = hidden accumulated time while `tuned`, per beat. **Never rendered.**

## 9. Tasks A to E: events and evaluator outputs [P1]

Stage mapping: A and B in `static`, C in `storm`, D then E in `wait`. The evaluators are pure functions of measured metrics; they never compare a knob with a hidden preset. Thresholds marked *provisional* are confirmed from measurement in `../receiver-mvp-technical-review.md`.

| Task | Beat | Evaluator input | PASS when | Reason keys when NOT_YET |
|---|---|---|---|---|
| A Antenna Alignment | `static` | `snrDb` | `snrDb >= 20` with correct tuning (provisional). **No RF_Filter condition** (corrected: the earlier MED-or-NARROW requirement is dropped so Task A never pre-empts Task C) | `taskA.snrLow` (proposed) |
| B Frequency Tuning | `static` | `receptionMetrics.levelLossDb1000`, `receptionMetrics.fidelityDeltaDb` | `levelLossDb1000 <= 3` (demodulated 1000 Hz level loss versus perfect tuning) AND `fidelityDeltaDb >= -3` (Speech_Fidelity, the demodulated 1700 Hz level relative to 1000 Hz, versus its perfect-tuning value). No offset-to-bandwidth condition (the earlier "offset <= 5% of bandwidth" rule is removed). Measured Pass_Region at Station A (Technical_Review §6a/T5, k = dial-kHz from perfect tuning): WIDE k = −5..+4 (−2000 to +1600 scaled Hz), MEDIUM k = −5..+4 (−2000 to +1600 scaled Hz), NARROW k = −2..+2 (−800 to +800 scaled Hz); re-measured with the shipped evaluator in task 15.3. | `taskB.levelLoss`, `taskB.fidelityLoss`, `taskB.unavailable` (proposed) |
| C RF Filtering | `storm` | `receptionMetrics.dirDb`, `receptionMetrics.fidelity1700Db` | `dirDb >= 30` (provisional) AND `fidelity1700Db >= -3` (Speech_Fidelity gate at the current tuning, about -6.6 dB for NARROW so NARROW fails; this is not the basic RF filter retention at carrier ± 1000 Hz) | `taskC.interference`, `taskC.fidelityLoss`, `taskC.unavailable` (proposed) |
| D Envelope Detector Calibration | `wait` (first) | `DetectorMetrics` | `trackingErrorPost <= 0.08`, `efficiency >= 0.708`, `broadcastTrackingErrorPost <= 0.10`, `broadcastEfficiency >= 0.708`. Raw values are ignored. Measured pass region [158, 335] us (provisional, phase 0). | `taskD.tooSmallWeak`, `taskD.tooLargeClipping`, `taskD.broadcastDistorted`, `taskD.noSignal`, `taskD.broadcastUnavailable` |
| E Audio Low-pass Filtering | `wait` (second) | `hissReductionDb`, `voiceLossDb1000`, `voiceLossDb1700`, `DetectorMetrics` | `hissReductionDb >= 20`, both voice losses `<= 3`, and the broadcast check re-run with the player's cutoff passes (`broadcastIncludesAudioLpf` true, TE <= 0.10, eta >= 0.708). Measured pass region 1725..2425 Hz (provisional). | `taskE.tooDull`, `taskE.tooMuchHiss`, `taskE.broadcastDistorted` |

Defaults start tasks D and E as NOT_YET (`detectorTauUs` 1000, `audioLpfCutoffHz` 6000). Tau stays editable during Task E; a Task E `taskE.broadcastDistorted` result tells the director to point the player back at the Tau knob (Task D is not reset).

Each `TaskResult.metrics` carries the failing metric and its distance from the threshold, so the director can pick a visual clue (analyzer highlight) and an audio clue (the audible symptom) from `gameplay-flow.md`.

**Task D honest wording rule (for any text, caption or tooltip):** the raw detector trace always shows carrier ripple; that is expected. The fixed post-detector filter removes it. The time constant is judged on what survives: a large Tau cuts the falling edges of the envelope (diagonal clipping), and a small Tau gives a weak output that the later hiss overwhelms. Never say ripple alone makes a Tau wrong, and never describe a small Tau as "audible ripple".

## 10. Director requests (director -> UI / audio)

| Request | Payload | Handled by |
|---|---|---|
| `showLine` | `{ lineId, speaker: "narration" \| "you" \| "bobo" \| "host" \| "object", captionId? }` | `story-narration`, `dialogue`, `bobo-response` |
| `setObjective` | `{ text }` | `objective-text` |
| `setClue` | `{ index: 0..2, text }` | `story-clue` |
| `setBobo` | `{ presence: "hidden" \| "faint" \| "visible", pose: 1..8 }` | `bobo` (asset suffix -1 to -8) |
| `setNote` | `{ id: "desk-note" \| "cassette-case", available: boolean }` | `desk-note` |
| `setAnalyzer` (new) | `{ open: boolean, panels: ("antenna" \| "spectrum" \| "filter" \| "detector" \| "audio")[] }` | analyzer view |
| `setReceiver` (new) | `{ detectorMode?: "rc", serviceMode?: boolean }` | Receiver_State (the director is the only writer of `detectorMode`) |
| `showCutscene` (new) | `{ id: "ill1" \| "ill2" \| "ill3" \| "ill4" \| "ill5" \| "ill6", captionId, mode?: "storm-cut" }` | picture-book layer [P2] |
| `unlockNotebook` (new) | `{ page: string }` | notebook [P2] |
| `playCue` | `{ cueId, loop?: boolean }` | audio layer |
| `stopCue` | `{ cueId, fadeMs?: number }` | audio layer |
| `setGain` | `{ cueId, db: number, rampMs: number }` | audio layer |
| `showAction` | `{ label: "Play the tape" \| "Stay with Bobo" \| "Play again" }` | `chapter-action` |

Line ids follow `line.<beat>.<n>`, caption ids `cap.<beat>.<n>`, Notebook keys `notebook.<page>.<part>`. The text of each id is the matching line in `story-rewrite.md`, stored in the i18n key-value table (English first).

## 11. Beat state machine

**Superseded for the MVP by §0b item 9 (Story_Director, no Task A).** The diagram below is kept for history; its Task A conditions at `static` and `farewell` and the antenna carry-over no longer apply.

The seven beats are story states inside the four fixed stages. No beat is added. `wait` now contains Task D, Task E, then the original hidden companionship wait.

```
intro    --power.changed{on}-------------------------------------------------> static
static   --task.result A PASS && B PASS && tuned held 2000 ms (Bobo visible)--> listener
listener --bobo.clicked once && object.opened{desk-note, back}---------------> naming lines, showAction "Play the tape"
listener --chapter.actionPressed---------------------------------------------> storm
storm    --Task C PASS && cue.ended{vo.nov3.signoff} && case back read--------> wait   (see "storm" below)
wait     --setReceiver{detectorMode:"rc", serviceMode:true}; Task D PASS------> Task E starts
wait     --Task E PASS---------------------------------------------------------> setAnalyzer{open:false}, serviceMode false, back to radio view
wait     --(after D and E both PASS) tunedMs >= 12000--------------------------> farewell
farewell --final broadcast rendered through the calibrated chain, then
           cue.ended{final broadcast} || transcript read to end---------------> showAction "Stay with Bobo"
farewell --chapter.actionPressed---------------------------------------------> ending
ending   --power.changed{off} || idleMs >= 20000-----------------------------> final
final    --chapter.actionPressed{"Play again"}---------------------------------> intro (full reset, including detectorMode "ideal")
```

Gating rules:

- `farewell` is locked while any of Tasks A to E is NOT_YET (a later change that would regress a task, for example moving the dial, does not re-lock a task already passed; the final broadcast simply uses the final state).
- The hidden `tunedMs` timer of `wait` starts counting only after Task D and Task E have both passed and the analyzer has closed. It is never shown. Leaving the station pauses it; idle while tuned still counts.
- `ending --power.changed{off}` sends `setBobo{ presence: "visible", pose: 6 }`. This is the only transition where Bobo stays visible without power; everywhere else `power.changed{off}` sends `setBobo{ presence: "hidden" }`.
- Cutscenes (section 9 of `story-rewrite.md` lists the six) are shown as director requests at the beats named there. They never block a task.

**`static` (Tasks A and B).** The analyzer is available from entry. Presentation order is Codex's choice; the evaluators are independent. Bobo fades in while `tuned` as before; the beat completes when both tasks have passed and the station has been tuned for 2 s.

**`storm` (Task C).** "Play the tape" starts the deck. The player's `rfBandwidthSetting` and `antennaAngleDeg` are **carried over unchanged from `static`**, never reset (§0a item 2). The station A voice and the station B whistle interferer are rendered by the DSP through the player's current RF filter and antenna angle, so the whistle level is the measured one for whatever the player left those controls at. Measured (Technical_Review §6a/T6): MEDIUM passes Task C's DIR condition at nearly every antenna angle; WIDE only passes in a narrow wedge of antenna angles; NARROW, despite its very high rejection, fails Task C's Speech_Fidelity gate (`fidelity1700Db >= -3`) everywhere in this scenario because of its measured 1.7 kHz fidelity loss (§6a) — so the player is not steered toward one "correct" setting by construction. The pre-recorded Nov. 3 sign-off (`vo.nov3.signoff`, about 20 s, rain baked in, ends at "good n--") is a pre-recorded asset. The whistle under it is the DSP-rendered, demodulated Station B component (`rx.whistle.leak`, level set by the real RF filter, so it is the measured level); mixing it under the pre-recorded voice is a playback mix and is labelled so (see open issue O-3). Replaced behaviour: the old `narrowAtLast` test and the "second miss advances anyway" rule are removed, because `farewell` stays locked until Task C passes. If the tape reaches the cut without Task C PASS, the director offers "rewind" (replay from the start, no limit) and the clue ladder; there is no game over. Task C passes on any setting that meets the measured DIR and retention thresholds, not only NARROW.

**`wait` (Tasks D and E, then companionship wait).** On entry the director sets `detectorMode: "rc"` (latched) and opens the analyzer in service mode. Task D uses the Service Test Signal (8000 Hz carrier, 1200 Hz tone, modulation index 0.6) fed through the existing receive chain; no separate signal generator device exists. Task E follows with the audio low-pass. When both have passed the analyzer closes and the player returns to the radio view for the hidden 12 s wait with Bobo, unchanged from the earlier design (blank tape hiss, record click at about 9 s, Bobo waiting pose, no timer).

**`farewell`.** No engineering operation. The final broadcast is rendered through the player's calibrated chain once, with a loading state if needed, then played. Dial and filter changes during playback do not re-render; they only duck the voice by playback gain as before (`tuned` false -> voice -18 dB, static up, no restart). The transcript button stays available.

## 12. Cue triggers (MVP)

| Condition | Requests |
|---|---|
| `power.changed{on}` | `sfx.power.on`, then the DSP static (noise source through the chain, see `audio-cue-sheet.md`) |
| `power.changed{off}` | `sfx.power.off`, stop all loops and voices |
| `tuning.committed` (step) | `sfx.knob.tick` |
| `filter.changed` | `sfx.filter.switch`; from P0 the DSP re-render changes the whistle level (measured). Before P0, no sound change may be claimed. |
| `whistle` | `rx.whistle.1090` at 0 dB, loop |
| `tuned` in `static` / `listener` | `rx.station.id`, loop |
| "Play the tape" | `sfx.tape.click`, then `vo.nov3.signoff` |
| marker `cut` | `sfx.tape.click`; static at low gain as hiss |
| Task D entered | hiss audible under reception (hiss source, see cue sheet) |
| `wait`, `tunedMs >= 9000` | `sfx.tape.click` (record click) |
| enter `farewell` | final broadcast render (loading state), then play |
| `tuned` becomes false during a voice | `setGain` voice -18 dB, static up. Do not stop or restart the voice. |

Optional cues from `audio-cue-sheet.md` section 4 attach to the same events.

## 13. Fallback and accessibility

- Missing or failed audio: the director continues on text. `cue.marker` and `cue.ended` are synthesised from a caption timing table, so no beat can stall on audio.
- DSP render failure: keep the last result marked stale (section 5). For the final broadcast, fall back to the exported file of the same render only if one was generated earlier by the same chain; the clean source file is never the fallback. If no render is possible, show the transcript and continue the story on text.
- Captions are on by default; non-verbal cues have bracketed captions.
- The transcript button gives the full text of both sign-offs.
- No beat needs fast reflexes. Knob commits are discrete; `wait` shows no timer.
- Respect `prefers-reduced-motion` for Bobo fades and cutscene transitions.

## 14. Open issues and contradictions

| Id | Issue | Proposed handling |
|---|---|---|
| O-1 | ~~With dial step 10 and +-5 windows, the only on-band dial values are 1080 and 1090, so Task B had no graded offset.~~ | **Resolved.** The developer approved the dial step correction to 1 kHz (§0a item 1). Each Station_Window now has 10 on-band dial positions, and Task B is judged on a graded offset (Technical_Review §6a/T5). Closed. |
| O-2 | `design.md` lists evaluator inputs but not named `RenderResult` fields for `qualityDb`, `dirDb`, hiss and voice-loss figures. | **Resolved (spec correction before Task 8).** Grouped as `receptionMetrics` with fixed names (section 5); `retentionOk` is replaced by `fidelity1700Db`, `fidelityDeltaDb` and `levelLossDb1000`. Closed. |
| O-3 | The Nov. 3 sign-off is pre-recorded, while Task C is judged on a DSP render. Mixing them needs a rule. | Proposed: whistle leak level follows the measured whistle level of the current RF setting, labelled as playback mix. Confirm. |
| O-5 | ~~Task A passed only with a MED or NARROW RF filter, which would already remove the neighbour's whistle before `storm` and empty Task C.~~ | **Resolved.** The developer chose the alternative: Task A's filter condition is dropped (`evaluateTaskA` depends only on SNR and tuning). No reset of any control parameter happens on entry to `storm` or any other beat. Task C's interferer scenario was measured and confirmed genuinely new under a carried-over WIDE or a typical antenna angle (Technical_Review §6a/T6, requirements.md Requirement 21). Closed. |
| O-4 | Which signal Task E measures (Station A speech reception or the service signal) is not fixed in design.md. | Decide in the tasks document. The evaluator inputs do not depend on it. |

## 15. First implementation batches for Codex

**Batch 1 (needs no DSP; use the stubs):**

1. Story director module and the beat state machine (section 11), replacing the current five chapters.
2. Seven beats of text from `story-rewrite.md` in the i18n table; clue text per beat from `gameplay-flow.md`.
3. Bobo presence and pose mapping (`setBobo`); hidden accumulated tuned timer.
4. Cassette case as a second note-reader content; tag and rig label as narration lines.
5. Service Analyzer shell (antenna, spectrum, filter, detector, audio panels) reading the stub `RenderResult`; every value tagged and labelled.
6. Task flow with stub `TaskResult`, reason keys and clue text.
7. Ending power-off branch and 20 s idle.
8. Audio layer with the MVP cues, gain control, ducking and a text-only fallback.

**Batch 2 (after P0/P1 land):** replace the stubs with `src/receiver/`; cutscene layer and Notebook (P2); real cues.

**Batch 3 (if time allows):** free experiment mode (P3, optional) and items from `audio-cue-sheet.md` section 4.

## 16. Out of this contract

- No AudioWorklet, no continuous tuning, no live filtering, no real-time demodulation claim.
- No Signal Generator device. The Service Test Signal is a mode of the existing receiver.
- No save system, no extra endings, no new stages, no eighth beat, no sixth task, at most six story illustrations.
- The seven beats map onto the fixed stages: `intro` = Prologue; `static`, `listener` = Stage 1 Tune; `storm`, `wait` = Stage 2 Filter; `farewell`, `ending` = Ending.
