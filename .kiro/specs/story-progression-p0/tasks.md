# Implementation Plan: story-progression-p0

## Overview

Fixes the P0 blockers of review 2 (2026-12-01): story progression separated from engineering judgement, Begin calibration / Continue steps, task epochs, calibration validity before the final broadcast, narrative pacing. Implementation language: TypeScript (strict). Design: `design.md`. Requirements: `requirements.md`.

Rules for every task:

- Agents do not use the terminal, commit, push or merge. The developer runs `npm.cmd run typecheck`, `npm.cmd run test` and `npm.cmd run build` manually. Nothing is marked verified before the developer reports the results.
- No change to `src/game-host`, `src/service-bench`, `src/game-preview` or `src/storybook` (Codex). Phase 1 changes are limited to `src/receiver/*`, tests and documentation.
- No change to DSP algorithms, thresholds, evaluators, frequency mapping, cue ids or audio assets. The two-consecutive-valid-render rule stays.
- Property tests use fast-check with at least 100 runs (`{ numRuns: 100, seed }`) and a recorded seed. Each carries the tag `Feature: story-progression-p0, Property N: <text>`.
- Development-log entries record real results only. A `[x]` below means the code is present in the repository; it does not mean typecheck, tests or build passed.

## Tasks

- [ ] 1. Phase 1: Task_Monitor and Story_Director core
  - [x] 1.1 Add `TaskMonitorUpdate.state` to `src/receiver/taskMonitor.ts`
    - Optional `state?: Readonly<ReceiverStateData>` field, documented (present in the code, line 77).
    - _Requirements: 10.15_
  - [x] 1.2 Add `TaskMonitor.beginEpoch()` to `src/receiver/taskMonitor.ts`
    - Clears the history, raises the floor to `max(floor, newestRequested, lastIngested)`, clears the contexts (present in the code).
    - _Requirements: 5.1, 5.2, 5.3, 5.4_
  - [x] 1.3 Rewrite `src/receiver/storyDirector.ts`: task steps and actions
    - `TaskStep`, `Begin calibration` and `Continue` actions, `object.closed` event, `task.step`, `continue.changed` and `reading.changed` events, `trackReaders` option, `deskNoteAvailable` presentation field (present in the code).
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 10.11, 10.12, 10.13_
  - [x] 1.4 Valid PASS check and director-side epoch floor in `storyDirector.ts`
    - `validPass` / `latestMatches` use `sameRenderEvidence` on `update.state`; `engineering()` raises `floor` and clears `latest`; power off raises the floor; updates at or below the floor are ignored (present in the code).
    - Partly outside this item: the call to the port's `beginTaskEpoch` is task 2.3.
    - _Requirements: 2.8, 2.9, 5.6, 5.13, 5.14, 5.15, 5.16_
  - [x] 1.5 Reading gate, line hold, calibration validity and recheck in `storyDirector.ts`
    - `reading()` from illustration promises and tracked readers; `STORY_LINE_HOLD_MS`; `calibrationValid()`, `recheck` states, `checkCalibration` hold and cancel; `farewellUnlocked` requires a valid calibration (present in the code).
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.12, 9.13, 9.14, 9.15, 9.16, 9.17, 9.18_
  - [x] 1.6 Snapshot fields and simplified `controlState`
    - `activeTask`, `taskStep`, `continueAvailable`, `continueBlockedReason`, `recheck`, `calibration`, `calibrationValid`, `reading`, `deskNoteAvailable`, `cassetteAvailable`, `latestTaskResults`, `controls` with reason keys (present in the code).
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.14_

- [x] 2. Epoch wiring
  - [x] 2.1 Export `beginTaskEpoch()` from `src/receiver/dataInterface.ts`
    - `export function beginTaskEpoch(): void { monitor().beginEpoch(); }` with the doc comment from the design. Missing today.
    - Confirm `src/receiver/index.ts` re-exports it (`export * from "./dataInterface"`); do not touch the render scheduler.
    - _Requirements: 5.5_
  - [x] 2.2 Add the optional `beginTaskEpoch?(): void` member to `StoryPort` in `storyDirector.ts`
    - Additive, documented as in the design. Missing today.
    - _Requirements: 5.5, 12.1_
  - [x] 2.3 Call the port method from `engineering()` before `port.setEngineeringTask`
    - Wrap in try/catch; on a throw keep the director-side floor and continue.
    - Also call it on power off, next to the existing floor raise.
    - Check that `static` entry and `storm` entry start an epoch (the call goes through `engineering()` or an equivalent path) and that `Begin calibration`, recheck and the leave of Service Mode after Task E do too.
    - _Requirements: 3.3, 3.8, 5.6, 5.9, 5.10, 5.11, 5.12, 5.13_

- [x] 3. Review the director against the frozen decisions S1 to S4
  - [x] 3.1 Review `storyDirector.ts` and fix any gap found
    - S1: a Tau change during Task E needs Task D to pass again (`continueNeeds` for `E` lists D and E; check `step` returns to `active` and Task D is judged on the Service Mode render); controls follow the availability table.
    - S2: no timer auto-skips task intros, the photo, the cassette case, illustrations, naming or the farewell; the 4000 ms hold only defers ordinary lines.
    - S3: epoch starts at `static`, `storm`, Begin calibration, leave of Service Mode and power off; no control is reset and no latched task or notebook record is cleared.
    - S4: a change of `power`, `tuningKhz`, `rfBandwidthSetting`, `serviceMode`, `detectorMode`, `detectorTauUs` or `audioLpfCutoffHz` hides Continue at once; volume and antenna angle never affect Continue, `recheck` or the blocked reason.
    - Pacing: Bobo hidden in `static` until B is latched and tuned; desk note and photo from `listener` only, earlier photo events ignored; cassette only after the cut with C latched; `storm` entry does not start the tape.
    - Record what was checked and what was changed in the task notes of the development log (task 12).
    - _Requirements: 2.8, 2.9, 2.10, 2.11, 3.13, 3.14, 5.7, 5.8, 7.1, 7.2, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 8.7, 8.8_

- [x] 4. Test harness update (`tests/unit/helpers/storyHarness.ts`)
  - [x] 4.1 Put `state` into the fake `TaskMonitorUpdate`s
    - A copy of the harness receiver at request time; an option to build an update without `state`.
    - _Requirements: 11.12_
  - [x] 4.2 Add a `beginTaskEpoch` spy to the harness port
    - Optional, switchable off to test the fallback path (director-side floor only).
    - _Requirements: 5.5, 11.12_
  - [x] 4.3 Controllable illustration promises and `trackReaders` option
    - `showCutscene` returns a promise the test settles with `finished`, `skipped` or `interrupted`, or leaves pending, or rejects.
    - Pass `director: { trackReaders }` through; add helpers to emit `object.opened` and `object.closed`.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.12, 9.13, 9.20, 11.7_
  - [x] 4.4 Rewrite `playThrough` for the new flow
    - Power on, tune and pass B, hold 2 s, `Continue`; greet, open photo back, resolve `ill1` and `ill2`, `Continue`; `Play the tape`, deliver the cut marker, open the cassette back, resolve `ill4`, pass C, `Continue`; `Begin calibration`, pass D, `Continue`; `Begin calibration`, pass E, `Continue`; resolve `ill5`, advance 12 s of tuned time.
    - _Requirements: 11.12_

- [x] 5. Update and extend example tests (`tests/unit/storyDirector.test.ts`)
  - [x] 5.1 Move existing expectations to the `Begin calibration` / `Continue` flow
    - Keep unchanged: cancellation tests, nov3 and nov4 run-ID tests, ducking tests, Property 22 (no control written), Property 20 with mutants.
    - _Requirements: 11.9, 11.10, 11.11, 11.12_
  - [x] 5.2 Example tests for the task intros, steps and controls
    - D and E intros select no context until `Begin calibration`; Continue after D shows the E intro with the analyzer still on D; Continue after E records the calibration, leaves Service Mode, returns to `radio` and starts the companionship wait; a Tau change during E needs D to pass again; control availability and reason keys follow the design table.
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11, 3.12, 3.13, 3.14, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9_
  - [x] 5.3 Example tests for Continue and blocked reasons
    - Valid PASS shows Continue; a PASS without `state` never latches or enables Continue; `settings-changed`, `confirming`, `not-passed`, `reading` and `story` reasons; a later failing result keeps the task record `true`; a volume or antenna change leaves Continue and `recheck` unchanged.
    - _Requirements: 1.1, 1.7, 2.1, 2.6, 2.7, 2.10, 2.11, 2.12, 5.15_
  - [x] 5.4 Example tests for narrative pacing
    - Bobo hidden in `static` until B is latched and tuned; the 2 s hold counts only while Bobo is visible and nothing is read; the desk note and photo are unavailable before `listener` and early photo events are ignored; the cassette case is unavailable until the cut with C latched and is introduced by the cut line; `storm` entry does not start the tape and `Play the tape` does; naming offers `Continue` to `storm`.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 11.8_
  - [x] 5.5 Example tests for reading, illustrations and lines
    - Illustration count, `ill3` excluded, settle by finish, skip, `interrupted` and reject; `ill1` gates naming, `ill4` gates Continue, `ill5` gates the farewell; readers tracked only with `trackReaders`, cleared by `view.changed`; no host without close events soft-locks; player lines show at once, measurement lines wait for `STORY_LINE_HOLD_MS`, hints are dropped, deferred lines flush on the next event or task update.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8, 9.9, 9.10, 9.11, 9.12, 9.13, 9.14, 9.15, 9.16, 9.17, 9.18, 9.19, 9.20, 11.7_
  - [x] 5.6 Example tests for calibration validity and recheck
    - Mismatch during the companionship wait or idle/preparing farewell sets `recheck` to `needed`, pauses time, cancels a preparing broadcast; return to the record clears the hold; Begin calibration for the recheck selects Task E; Continue after the recheck needs D and E and records the new calibration; a change while playing or complete only ducks (-18 dB) with no re-render; the cue id `vo.nov4.signoff` and the clean-file rule are unchanged.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13, 6.14_
  - [x] 5.7 Snapshot and event surface test
    - All new snapshot fields and the events `task.step`, `continue.changed`, `reading.changed` are exposed.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8, 10.9, 10.10, 10.11, 10.12, 10.13_

- [x] 6. Task_Monitor epoch tests (`tests/unit/taskMonitor.test.ts`)
  - [x] 6.1 Add `beginEpoch()` tests
    - History cleared, floor raised, contexts cleared; results of earlier generations ignored; a confirmed PASS needs two renders requested after the epoch; `state` present on updates and equal to the request snapshot; no receiver control touched; two-consecutive-valid-render rule unchanged.
    - _Requirements: 1.8, 5.1, 5.2, 5.3, 5.4, 10.15_

- [x] 7. Integration tests (`tests/unit/storyDirector.integration.test.ts`)
  - [x] 7.1 Create the integration harness
    - Real `createTaskMonitor`, real `connectStoryDirector`, a port whose `beginTaskEpoch` calls `monitor.beginEpoch()` (switchable off) and whose `setEngineeringTask` records the context.
    - A confirmation re-render driver mimicking `measurement-feed.ts`: after a `taskX.confirming` result with unchanged settings, request another render after 180 ms of fake time.
    - Hand-built `RenderResult` fixtures with measured metric values on either side of the thresholds, in the style of `taskMonitor.test.ts`; no DSP claim.
    - _Requirements: 11.2, 11.14_
  - [x] 7.2 Zero-input test
    - Tau 200 us and cutoff 2000 Hz preset, `wait` entered, only automatic confirmation re-renders and time: the story stays in `wait`, Task D stays at `intro`, `farewell` is never reached. After `Begin calibration` a pass is allowed after two valid renders and the story still waits for `Continue`.
    - **Validates: Requirements 3.1, 3.2, 5.17, 5.18, 11.1, 11.2** (design Property 10)
    - _Requirements: 3.1, 3.2, 5.17, 5.18, 11.1, 11.2_
  - [x] 7.3 D PASS needs Continue, E PASS needs Continue
    - A Task D PASS does not reach Task E without `Continue`; a Task E PASS does not leave the analyzer without `Continue`.
    - _Requirements: 1.6, 1.7, 3.6, 3.9, 3.10, 3.11, 11.3, 11.4_
  - [x] 7.4 Out of range after PASS
    - A setting moved out of the pass region after PASS hides Continue until a new Valid PASS for the new settings.
    - _Requirements: 2.8, 2.9, 11.5_
  - [x] 7.5 Old results never advance
    - An old-epoch result, a stale generation and a pre-power-off result never advance the story or latch a task.
    - _Requirements: 5.13, 5.14, 11.6_
  - [x] 7.6 Update without `state` never latches
    - Also covers a `state` that differs on a judgement-relevant key.
    - _Requirements: 5.15, 5.16_
  - [x] 7.7 Both epoch paths
    - With `beginTaskEpoch` on the port: both renders of a confirmed PASS were requested after the epoch. Without it: assert explicitly the weaker guarantee (update generation above the director floor, state equal, pre-epoch render passing in its own context).
    - _Requirements: 5.2, 5.3, 5.4, 5.5, 5.6, 5.14_

- [x] 8. Property tests (`tests/unit/storyDirector.property.test.ts`, fast-check, at least 100 runs, seed recorded)
  - [x] 8.1 Keep Property 22 (no control written) and Property 20 (`detectorMode` latched) with their mutant checks
    - **Validates: Requirements 4.10, 5.7, 5.19, 10.14, 11.9, 11.10**
    - _Requirements: 4.10, 5.7, 5.19, 10.14, 11.9, 11.10_
  - [x] 8.2 Property 1: progression only by player action or the hidden timer
    - Beat, view and engineering context change only on `Continue`, `Begin calibration`, `Play the tape`, `Stay with Bobo`, `Play again` or the 12 s timer with every gate satisfied. Mutant check: a director that advances on a PASS must fail.
    - **Validates: Requirements 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 5.18**
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 5.18, 11.13_
  - [x] 8.3 Property 2: a task is latched only from a Valid PASS
    - Generators include updates without `state`, `generation <= floor`, state differing on a judgement-relevant key and unconfirmed status. Once latched it stays latched.
    - **Validates: Requirements 1.1, 2.12, 5.14, 5.15, 5.16**
    - _Requirements: 1.1, 2.12, 5.14, 5.15, 5.16, 11.13_
  - [x] 8.4 Property 3: epoch isolation with the real Task_Monitor
    - Interleaving of `noteRequest`, `ingest`, `beginEpoch` and old-generation results; no result requested before the epoch is reported.
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.14**
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.14, 11.13_
  - [x] 8.5 Property 4: Continue implies a Valid PASS and no reading
    - **Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 6.9, 9.6, 9.18**
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 6.9, 9.6, 9.18, 11.13_
  - [x] 8.6 Property 5: setting changes versus Continue
    - Any value-changing edit of a judgement-relevant setting hides Continue at once; volume and antenna angle leave `continueAvailable`, `recheck` and the blocked reason unchanged.
    - **Validates: Requirements 2.8, 2.9, 2.10, 2.11**
    - _Requirements: 2.8, 2.9, 2.10, 2.11, 11.13_
  - [x] 8.7 Property 6: final broadcast needs a valid calibration
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.6, 6.11, 6.12**
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.6, 6.11, 6.12, 11.13_
  - [x] 8.8 Property 7: no hidden time while reading
    - **Validates: Requirements 7.2, 9.5, 9.7, 9.8, 9.10, 9.11, 9.16, 9.17, 9.19**
    - _Requirements: 7.2, 9.5, 9.7, 9.8, 9.10, 9.11, 9.16, 9.17, 9.19, 11.7, 11.13_
  - [x] 8.9 Property 11: Bobo, desk note and cassette are never early
    - **Validates: Requirements 7.1, 7.4, 7.5, 7.6, 7.8, 7.9**
    - _Requirements: 7.1, 7.4, 7.5, 7.6, 7.8, 7.9, 11.8, 11.13_

- [x] 9. Phase 1 contract and Codex handoff (documentation only)
  - [x] 9.1 Update `docs/game-design/integration-contract.md` for the Phase 1 interface only
    - Additive types from the design's Data Models, the optional `StoryPort.beginTaskEpoch`, `Begin calibration` and `Continue` as `chapter.actionPressed` with a matching `beat`, `object.closed` with `trackReaders: true`, snapshot fields, control reason keys, `TaskMonitorUpdate.state`.
    - State that the host needs the widened `StoryAction` union, `object.closed` emission, `trackReaders: true`, `beginTaskEpoch` in `makePort`, control locking from `snapshot.controls` and `deskNoteAvailable` rendering.
    - State that nothing is verified until the developer runs typecheck, tests and build.
    - _Requirements: 12.1, 12.4, 12.5, 12.6_
  - [x] 9.2 Add a handoff note for Codex in `docs/handoff.md`
    - List the five Codex changes from the design ("Contract changes for Codex (Phase 1)"). Mention that `codex/player-experience-polish` (`7e080f574fafe8a44486c286fd277ff38d213b46`) is not merged and integration waits for a stable, documented interface.
    - _Requirements: 12.3, 12.4, 12.5, 12.6_

- [x] 10. Independent review of the actual diff
  - [x] 10.1 Run the RF & DSP Reviewer on `src/receiver/*` and the tests
    - Check measurement honesty, contract drift, test quality, unchanged thresholds and evaluators.
    - _Requirements: 14.11_
  - [x] 10.2 Run the Gameplay & Audio QA Reviewer on the story flow
    - Check beat gating, soft-locks (illustration promise, reader close), captions, audio lifecycle and honest wording.
    - _Requirements: 14.11_
  - [x] 10.3 Record the findings and the DSP Contract Guard triggers in `docs/kiro-development.md`
    - Real findings and real hook triggers of this feature only; fix or log each finding.
    - _Requirements: 14.11_

- [x] 11. Development log
  - [x] 11.1 Add a `development-log` entry for Phase 1
    - What changed, what was reviewed, what the developer ran and its real result. No claim before the developer reports.
    - _Requirements: 12.6, 14.9_

- [x] 12. Checkpoint: Phase 1
  - Ask the developer to run `npm.cmd run typecheck`, `npm.cmd run test` and `npm.cmd run build` and report the results. Do not run them. Do not start Phase 2 or Phase 3 until the results are reported and Phase 1 is accepted. Stop here.
  - Verification: developer reported final manual verification passed (typecheck, tests, build) after the Property 4 illustration-lifecycle model fix; browser and Codex host wiring not verified (see docs/kiro-development.md §9.8).
  - _Requirements: 12.6, 13.1_

- [ ] 13. Phase 2: Receiver Core measurements
  - Starts only after the Phase 1 checkpoint is verified; refine before starting.
  - [x] 13.1 `carrierLossDb` from real pre-filter and post-filter carrier levels
    - Against a perfect-tuning reference for the same bandwidth; document sign and unit; measure per 1 kHz dial position for WIDE, MED, NARROW and both windows; do not assume monotonic; keep `signalStrengthDb` unchanged; no fake spectrum or signal strength.
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.7, 13.21_
    - Implemented (lean scope); tests unrun until developer verification
  - [x] 13.2 WIDE flatness reporting and tuning-offset direction hint note
    - _Requirements: 13.6, 13.8_
    - Implemented (lean scope); tests unrun until developer verification
  - [x] 13.3 Detector data
    - `detectorReference` consistent with the `trackingErrorPost` alignment and gain; keep RC raw, post-chain and `rippleRaw`; tag each datum `measured`, `analytic` or `illustrative`; ripple alone never fails Task D; fix the RC raw against the Rectifier label.
    - _Requirements: 13.9, 13.10, 13.11, 13.12, 13.15_
    - Implemented (lean scope); tests unrun until developer verification
  - [x] 13.4 Audio_LPF data and Service Mode centre
    - Pre-filter and post-filter spectrum, response and `cutoffHz` confirmed for Codex; fix the Service Mode effective filter centre against its label.
    - _Requirements: 13.13, 13.14_
    - Implemented (lean scope); tests unrun until developer verification
  - [-] 13.5 Direction hints from formal reason keys and metrics
    - Return "no clear direction" when unreliable.
    - _Requirements: 13.16, 13.17_
    - Implemented (lean scope); tests unrun until developer verification
  - [ ] 13.6 Review-1 items
    - Off-band hint data, parked filter label data, Station Search cursor data, the wrong 14400 comment in `tuningMapper.ts`.
    - _Requirements: 13.19, 13.20_
    - Deferred (lean release scope, developer decision)
  - [ ] 13.7 Per-position full-render tests and data-tag tests
    - _Requirements: 13.18_
    - Deferred (lean release scope, developer decision)
    - Exists: per-position `carrierLossDb` tests (`tests/unit/carrierLoss.test.ts`), and detector and audio tag tests (`detectorReference.test.ts`, `audioStage.test.ts`).
    - Does not exist: full per-position render tests, and `dataTag.property.test.ts` coverage of the new series.

- [ ] 14. Phase 3: contracts and handoff
  - Starts only after the Phase 1 checkpoint is verified (and Phase 2 where the wiring spec depends on it); refine before starting.
  - [ ] 14.1 Wiring spec for Codex
    - Task sub-steps, `Begin calibration` and `Continue` events, control availability and reasons, reader open/close events, latest measurement and PASS state, `carrierLossDb`, `detectorReference` and direction hints, notebook objects and illustration unlock conditions.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8_
  - [ ] 14.2 Sync documents
    - `integration-contract`, requirements, design, tasks, `development-log`, `kiro-development`.
    - _Requirements: 14.9_
  - [ ] 14.3 Clean up `docs/game-design/gameplay-flow.md` and `docs/game-design/story-rewrite.md`
    - Remove leftover Task A text and outdated rules; fix the Bobo appearance rule (hidden until Task B is latched and tuned), the tape start rule (`Play the tape`, not on `storm` entry) and add the `Begin calibration` / `Continue` flow.
    - _Requirements: 14.10_
  - [ ] 14.4 Record reviewer use in `docs/kiro-development.md`
    - Real use of the RF & DSP Reviewer and the Gameplay & Audio QA Reviewer, including DSP Contract Guard hook triggers, for Phases 2 and 3.
    - _Requirements: 14.11_

## Notes

- Codex follow-ups (not in Phase 1): widen `StoryAction` in `src/game-host/contracts.ts` with `"Begin calibration" | "Continue"`; emit `object.closed` and pass `trackReaders: true`; implement `beginTaskEpoch` in `makePort`; render `presentation.deskNoteAvailable`; lock the Tau and cutoff knobs from `snapshot.controls` and read `continueAvailable` and `continueBlockedReason`. The host already renders `presentation.action` as a generic button and returns it as `chapter.actionPressed`.
- Without `beginTaskEpoch` on the port, the monitor history is not isolated across epochs; only the director floor applies (design, "Two-level guarantee").
- Reader pause stays inactive until Codex emits `object.closed` and passes `trackReaders: true`. An illustration promise that never settles would pause the story; not verified in the browser.
- The placeholder lines `waitIntroE`, `calibrationChanged` and `recheckIntro` wait for story review.
- Items marked `[x]` exist in the code but are unverified: no typecheck, test or build has been reported for them.
- All Phase 1 property tests are required (developer decision S5). No Phase 1 task is optional.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "2.1", "2.2"] },
    { "id": 1, "tasks": ["1.3", "4.1", "4.2", "6.1"] },
    { "id": 2, "tasks": ["1.4"] },
    { "id": 3, "tasks": ["1.5"] },
    { "id": 4, "tasks": ["1.6"] },
    { "id": 5, "tasks": ["2.3", "4.3"] },
    { "id": 6, "tasks": ["3.1", "4.4", "9.1"] },
    { "id": 7, "tasks": ["5.1", "7.1", "8.1", "9.2"] },
    { "id": 8, "tasks": ["5.2", "7.2", "8.2"] },
    { "id": 9, "tasks": ["5.3", "7.3", "8.3"] },
    { "id": 10, "tasks": ["5.4", "7.4", "8.4"] },
    { "id": 11, "tasks": ["5.5", "7.5", "8.5"] },
    { "id": 12, "tasks": ["5.6", "7.6", "8.6"] },
    { "id": 13, "tasks": ["5.7", "7.7", "8.7"] },
    { "id": 14, "tasks": ["8.8"] },
    { "id": 15, "tasks": ["8.9"] },
    { "id": 16, "tasks": ["10.1", "10.2"] },
    { "id": 17, "tasks": ["10.3"] },
    { "id": 18, "tasks": ["11.1"] },
    { "id": 19, "tasks": ["12"] },
    { "id": 20, "tasks": ["13.1"] },
    { "id": 21, "tasks": ["13.2"] },
    { "id": 22, "tasks": ["13.3"] },
    { "id": 23, "tasks": ["13.4"] },
    { "id": 24, "tasks": ["13.5"] },
    { "id": 25, "tasks": ["13.6"] },
    { "id": 26, "tasks": ["13.7"] },
    { "id": 27, "tasks": ["14.1", "14.3"] },
    { "id": 28, "tasks": ["14.2", "14.4"] }
  ]
}
```
