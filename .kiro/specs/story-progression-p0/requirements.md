# Requirements Document

## Introduction

This feature fixes the P0 release blockers found by the RF & DSP Reviewer in review 2 (2026-12-01, `docs/kiro-development.md` §8.2), accepted by the developer.

Observed failure: the Story_Director advanced the story directly on a confirmed PASS. Tau 200 us and Audio_LPF cutoff 2000 Hz, carried over from `storm`, already lie inside the pass regions of Tasks D and E. The host measurement feed sends an automatic confirmation re-render 180 ms after a `confirming` result, so D and E latched and the story reached `farewell` with zero player input. Illustrations were fire-and-forget and did not pause the companionship timer. Bobo appeared in `static` before Task B, and the storm tape started automatically on `storm` entry.

This feature separates engineering judgement from story progression, adds task intro steps and an explicit Continue, isolates task epochs, validates the calibration before the final broadcast, and fixes the narrative pacing. Seven beats, four tasks (B to E; Task A was removed on 2026-11-30), the formal DSP algorithms and the engineering thresholds are unchanged.

### Developer decisions (frozen)

- **D1.** Engineering judgement and story progression are separate.
- **D2.** Continue is usable only while the latest formal confirmed result for the current settings is PASS.
- **D3.** Completed-task records and unlocked content are kept, but an invalid calibration never completes the final broadcast.
- **D4.** Player settings are never reset and the player is never forced to change a correct setting. The player begins a calibration, observes the result and confirms Continue.
- **D5.** Seven beats, four tasks B to E, the formal DSP algorithms and the existing engineering thresholds are unchanged. The formal two-consecutive-valid-render rule is kept.
- **S1.** Tasks D and E each have an intro step. During an intro the Tau and cutoff controls are locked (reason `press-begin`). After `Begin calibration`, Task D unlocks Tau (cutoff stays locked, `before-task-e`) and Task E unlocks both. A Tau change during Task E requires Task D to be rechecked: Continue after E needs a valid PASS for D and E.
- **S2.** `STORY_LINE_HOLD_MS = 4000` is only the minimum display time of ordinary ambient and reactive lines. Important story content (task intros, the photo, the cassette case, illustrations, naming, farewell) waits for player confirmation or an explicit illustration outcome (`finished`, skipped by the player, `interrupted`) and is never auto-skipped by a timer.
- **S3.** Task epoch isolation: a new epoch never reuses the previous epoch's consecutive-PASS history. `TaskMonitor.beginEpoch()` clears the history, raises the generation floor and clears the contexts, and is reachable from the Story_Director through the port / data interface. Starting an epoch never resets player controls and never clears completed story records.
- **S4.** A player change of a judgement-relevant setting disables Continue at once until a new valid confirmed PASS for the new settings. Volume and antenna angle never do.
- **S5.** Tests verify the full new behaviour, not only changed expectations.

### Ownership and process

- Kiro changes `src/receiver/*` and tests. Codex owns `src/game-host`, `src/service-bench`, `src/game-preview` and `src/storybook`. The Codex branch `codex/player-experience-polish` (`7e080f574fafe8a44486c286fd277ff38d213b46`) is not merged. Kiro's interface must be stable and documented in `docs/game-design/integration-contract.md` and the handoff docs before integration.
- The RF & DSP Reviewer and the Gameplay & Audio QA Reviewer review the actual changes. Their real use is recorded in `docs/kiro-development.md`, including DSP Contract Guard hook triggers.
- Nothing is claimed verified until the developer manually runs typecheck, tests and build. Agents do not use the terminal, commit, push or merge.

### Phases

- **Phase 1 (this checkpoint):** Story_Director, epoch, port wiring, tests, and the contract update for the Phase 1 interface (Requirements 1 to 12).
- **Phase 2 (later phase, refined before it starts; only after Phase 1 is verified):** Receiver Core measurements (Requirement 13).
- **Phase 3 (later phase, refined before it starts):** contracts and handoff (Requirement 14).

## Glossary

- **Story_Director**: the module in `src/receiver/storyDirector.ts` that owns beat progression, task steps, calibration records and story lines. It never writes a receiver control.
- **Task_Monitor**: the module in `src/receiver/taskMonitor.ts` that pairs published render results with their request context and reports confirmed task status.
- **Confirmed PASS**: `TaskMonitorUpdate.confirmed[task].status === "PASS"`, produced by two consecutive valid renders (`withConsecutivePass`, unchanged).
- **Judgement-relevant settings**: `power`, `tuningKhz`, `rfBandwidthSetting`, `serviceMode`, `detectorMode`, `detectorTauUs`, `audioLpfCutoffHz`.
- **Valid PASS**: a Confirmed PASS from an update whose generation is newer than the epoch floor and whose request snapshot (`TaskMonitorUpdate.state`) equals the current receiver on the judgement-relevant settings.
- **Task epoch**: the period that starts when the Story_Director selects a task context, begins a calibration, leaves Service Mode after Task E, or the power is switched off.
- **Epoch floor**: the highest generation seen when an epoch began. Updates with a generation at or below it are ignored.
- **Task step**: `intro`, `active` or `passed` for the task the current beat waits for.
- **Begin calibration**: the story action that starts a task epoch for Task D, Task E or a recheck.
- **Continue**: the story action that advances from a passed step.
- **Reading**: an illustration (other than the storm tape dock `ill3`) is on screen, or a tracked reader (desk note, cassette case, notebook) is open.
- **Calibration**: the detector Tau and Audio_LPF cutoff recorded when the player presses Continue after Task E (or after a recheck).
- **Recheck**: a repeated Task D and E judgement started with Begin calibration after the calibration became invalid.
- **STORY_LINE_HOLD_MS**: 4000 ms, the minimum display time of ordinary ambient and reactive lines.
- **Snapshot**: the `StoryDirectorSnapshot` read by the UI.

## Requirements

### Requirement 1: Separate engineering judgement from progression

**User Story:** As a player, I want the story to move only when I confirm it, so that a carried-over correct setting cannot skip a task.

#### Acceptance Criteria

1. WHEN a Valid PASS for a task arrives, THE Story_Director SHALL latch the task and set its step to `passed`.
2. WHEN a Valid PASS latches a task, THE Story_Director SHALL NOT change the beat.
3. WHEN a Valid PASS latches a task, THE Story_Director SHALL NOT change the view.
4. WHEN a Valid PASS latches a task, THE Story_Director SHALL NOT change the engineering context.
5. WHEN a Valid PASS latches a task, THE Story_Director SHALL NOT change the wait phase.
6. WHEN `chapter.actionPressed` with action `Continue` arrives and the step is `passed`, THE Story_Director SHALL advance from that step.
7. THE Story_Director SHALL NOT advance from a `passed` step on any other input.
8. THE Task_Monitor SHALL keep the two-consecutive-valid-render rule unchanged.
9. THE Story_Director SHALL NOT change thresholds, evaluators or the frequency mapping.

### Requirement 2: Continue availability

**User Story:** As a player, I want Continue to appear only while my current settings pass, so that I never continue on a result that no longer applies.

#### Acceptance Criteria

1. WHILE the latest Valid PASS holds for every task the current step needs and nothing is being read, THE Story_Director SHALL offer Continue.
2. THE Story_Director SHALL require Task B in `static`.
3. THE Story_Director SHALL require Task C in `storm`.
4. THE Story_Director SHALL require Task D after Task D.
5. THE Story_Director SHALL require Tasks D and E after Task E and during a recheck.
6. IF the latest result is not a Valid PASS, THEN THE Story_Director SHALL hide Continue.
7. IF Continue is hidden, THEN THE Story_Director SHALL report one reason in the Snapshot: `confirming`, `settings-changed`, `not-passed`, `reading` or `story`.
8. WHEN a player changes a judgement-relevant setting, THE Story_Director SHALL disable Continue at once.
9. WHILE the new settings have no Valid PASS, THE Story_Director SHALL keep Continue disabled.
10. WHEN the player changes only volume or antenna angle, THE Story_Director SHALL keep Continue unchanged.
11. WHEN the player changes only volume or antenna angle, THE Story_Director SHALL NOT start a recheck.
12. WHEN a task is latched and a later result fails, THE Story_Director SHALL keep the task record `true` (D3).

### Requirement 3: Task intro and Begin calibration (Tasks D and E)

**User Story:** As a player, I want to start each calibration task myself, so that I observe the result before confirming.

#### Acceptance Criteria

1. WHEN `wait` is entered, THE Story_Director SHALL show the Task D intro with step `intro` and action `Begin calibration`.
2. WHILE the Task D intro is shown, THE Story_Director SHALL NOT select the Task D context.
3. WHEN the player presses `Begin calibration` in the Task D intro, THE Story_Director SHALL start a new task epoch.
4. WHEN the player presses `Begin calibration` in the Task D intro, THE Story_Director SHALL select Task D.
5. WHEN the player presses `Begin calibration` in the Task D intro, THE Story_Director SHALL open the analyzer.
6. WHEN the player presses Continue after Task D, THE Story_Director SHALL show the Task E intro with the analyzer still on Task D.
7. WHILE the Task E intro is shown, THE Story_Director SHALL NOT select the Task E context.
8. WHEN the player presses `Begin calibration` in the Task E intro, THE Story_Director SHALL start a new task epoch and select Task E.
9. WHEN the player presses Continue after Task E, THE Story_Director SHALL record the calibration.
10. WHEN the player presses Continue after Task E, THE Story_Director SHALL leave Service Mode.
11. WHEN the player presses Continue after Task E, THE Story_Director SHALL return to the radio view.
12. WHEN the player presses Continue after Task E, THE Story_Director SHALL start the companionship wait.
13. THE Story_Director SHALL accept Continue after Task E only with a Valid PASS for both D and E.
14. IF the Tau changes during Task E, THEN THE Story_Director SHALL require a Valid PASS for Task D again before Continue.

### Requirement 4: Control availability

**User Story:** As a player, I want the calibration controls to unlock in step with the tasks, so that I know which control matters now.

#### Acceptance Criteria

1. WHILE a Task D or Task E intro is shown, THE Story_Director SHALL report the Tau control as unavailable with reason `press-begin`.
2. WHILE a Task D or Task E intro is shown, THE Story_Director SHALL report the cutoff control as unavailable with reason `press-begin`.
3. WHILE the Task D step is `active` or `passed`, THE Story_Director SHALL report the Tau control as available.
4. WHILE the Task D step is `active` or `passed`, THE Story_Director SHALL report the cutoff control as unavailable with reason `before-task-e`.
5. WHILE the Task E step is `active` or `passed`, THE Story_Director SHALL report both controls as available.
6. WHILE no wait step has begun, THE Story_Director SHALL report the Tau control as unavailable with reason `before-task-d`.
7. WHILE no wait step has begun, THE Story_Director SHALL report the cutoff control as unavailable with reason `before-task-e`.
8. WHILE a recheck is `active` or `passed`, THE Story_Director SHALL report both controls as available.
9. WHEN the calibration is complete, THE Story_Director SHALL report both controls as unavailable with reason `calibration-complete`.
10. THE Story_Director SHALL NOT write any receiver control; the UI enforces the locks.

### Requirement 5: Task epoch isolation

**User Story:** As a player, I want each task judged from its own start, so that earlier renders cannot confirm a task I have not begun.

#### Acceptance Criteria

1. THE Task_Monitor SHALL provide `beginEpoch()`.
2. WHEN `beginEpoch()` is called, THE Task_Monitor SHALL clear the consecutive-PASS history.
3. WHEN `beginEpoch()` is called, THE Task_Monitor SHALL raise the generation floor.
4. WHEN `beginEpoch()` is called, THE Task_Monitor SHALL clear the recorded request contexts.
5. THE Story_Director SHALL be able to call `beginEpoch()` through the port / data interface.
6. WHEN the Story_Director starts an epoch, THE Story_Director SHALL raise its own epoch floor to the last seen generation.
7. WHEN an epoch starts, THE Story_Director SHALL NOT reset any player control.
8. WHEN an epoch starts, THE Story_Director SHALL NOT clear completed story records.
9. WHEN `static` is entered, THE Story_Director SHALL start an epoch for Task B.
10. WHEN `storm` is entered, THE Story_Director SHALL start an epoch for Task C.
11. WHEN the player presses `Begin calibration` for Task D, Task E or a recheck, THE Story_Director SHALL start an epoch.
12. WHEN Service Mode is left after Task E, THE Story_Director SHALL start an epoch.
13. WHEN the power is switched off, THE Story_Director SHALL start an epoch.
14. THE Story_Director SHALL ignore an update whose generation is not newer than the epoch floor.
15. THE Story_Director SHALL ignore an update with no request snapshot.
16. THE Story_Director SHALL ignore an update whose request snapshot differs from the current receiver on a judgement-relevant setting.
17. WHEN settings carried over from an earlier beat already lie in a pass region, THE Story_Director SHALL allow a pass after `Begin calibration` and two valid renders.
18. WHEN settings carried over from an earlier beat already lie in a pass region, THE Story_Director SHALL NOT advance the story without Continue.
19. THE Story_Director SHALL keep `detectorMode` latched from the first Task D context (Property 20).

### Requirement 6: Calibration validity before the final broadcast

**User Story:** As a player, I want the final good night to play only through a receiver I calibrated, so that the broadcast reflects my work.

#### Acceptance Criteria

1. IF Tau or cutoff differs from the recorded calibration during the companionship wait, THEN THE Story_Director SHALL set `recheck` to `needed`.
2. IF Tau or cutoff differs from the recorded calibration while `farewell` is idle or preparing, THEN THE Story_Director SHALL set `recheck` to `needed`.
3. WHILE `recheck` is `needed`, THE Story_Director SHALL pause the companionship time.
4. WHILE `recheck` is `needed`, THE Story_Director SHALL hold the farewell.
5. WHILE `recheck` is `needed`, THE Story_Director SHALL offer `Begin calibration`.
6. IF the broadcast is still preparing when `recheck` becomes `needed`, THEN THE Story_Director SHALL cancel the preparing broadcast.
7. WHEN the settings return to the recorded calibration before a recheck starts, THE Story_Director SHALL clear the hold.
8. WHEN the player presses `Begin calibration` for a recheck, THE Story_Director SHALL select Task E in Service Mode with the RC detector.
9. WHEN the player presses Continue after a recheck, THE Story_Director SHALL require a Valid PASS for D and E.
10. WHEN the player presses Continue after a recheck, THE Story_Director SHALL record the new calibration.
11. THE Story_Director SHALL start the final broadcast only with a valid calibration.
12. WHILE the broadcast is playing or complete, THE Story_Director SHALL treat a calibration change as ducking only (-18 dB) and SHALL NOT re-render.
13. THE Story_Director SHALL keep the cue id `vo.nov4.signoff`, the pre-render and the host audio wiring unchanged.
14. THE Story_Director SHALL NOT play the clean Nov. 4 source file.

### Requirement 7: Narrative pacing of Bobo and objects

**User Story:** As a player, I want Bobo, the photo and the cassette case to appear when the story introduces them, so that the story reads in order.

#### Acceptance Criteria

1. WHILE Task B is not latched or the station is not tuned in `static`, THE Story_Director SHALL keep Bobo hidden.
2. WHILE Bobo is visible and nothing is being read, THE Story_Director SHALL count the 2 s static hold.
3. WHEN the static hold completes and the Valid PASS for B holds, THE Story_Director SHALL offer Continue to `listener`.
4. THE Story_Director SHALL report the desk note and its photo available only from `listener`.
5. THE Story_Director SHALL ignore photo events received before `listener`.
6. THE Story_Director SHALL report the cassette case available only after the tape reached the cut with Task C passed.
7. THE Story_Director SHALL introduce the cassette case with the cut line.
8. WHEN `storm` is entered, THE Story_Director SHALL NOT start the tape.
9. WHEN the player presses `Play the tape` in `storm`, THE Story_Director SHALL start the tape.
10. WHEN naming is complete in `listener`, THE Story_Director SHALL offer the action `Continue` to `storm`.

### Requirement 8: Story lines and timing

**User Story:** As a player, I want important story content to wait for me, so that no timer skips what matters.

#### Acceptance Criteria

1. WHEN a story line triggered by the player arrives and nothing is being read, THE Story_Director SHALL show it at once.
2. WHEN a story line triggered by a measurement or the hidden timer arrives while the current story line is younger than `STORY_LINE_HOLD_MS`, THE Story_Director SHALL defer it.
3. WHEN a reactive hint line arrives while the current story line is younger than `STORY_LINE_HOLD_MS`, THE Story_Director SHALL drop it.
4. WHEN a story line arrives while reading, THE Story_Director SHALL defer it until the reading ends.
5. WHEN a reactive hint line arrives while reading, THE Story_Director SHALL drop it.
6. WHEN a deferred line is due, THE Story_Director SHALL flush it on the next event or task update.
7. THE Story_Director SHALL treat `STORY_LINE_HOLD_MS` only as the minimum display time of ordinary ambient and reactive lines.
8. THE Story_Director SHALL NOT auto-skip task intros, the photo, the cassette case, illustrations, naming or the farewell on a timer.

### Requirement 9: Illustrations and reading

**User Story:** As a player, I want the story to pause while I look at an illustration or open a reader, so that nothing happens behind it.

#### Acceptance Criteria

1. THE Story_Director SHALL count each illustration promise in flight, except `ill3`.
2. WHEN an illustration promise settles with `finished`, THE Story_Director SHALL decrement the count.
3. WHEN an illustration promise settles with a player skip, THE Story_Director SHALL decrement the count.
4. WHEN an illustration promise settles with `interrupted`, THE Story_Director SHALL decrement the count.
5. WHILE an illustration other than `ill3` is on screen, THE Story_Director SHALL NOT accumulate companionship time.
6. WHILE an illustration other than `ill3` is on screen, THE Story_Director SHALL hide Continue.
7. WHEN `ill1` closes, THE Story_Director SHALL allow naming to start.
8. WHILE `ill1` is open, THE Story_Director SHALL NOT start naming.
9. WHEN `ill4` closes, THE Story_Director SHALL allow Continue to be offered.
10. WHEN `ill5` closes, THE Story_Director SHALL allow the farewell to start.
11. WHILE `ill5` is open, THE Story_Director SHALL NOT start the farewell.
12. WHEN the option `trackReaders` is true and `object.opened` arrives, THE Story_Director SHALL add the object to the open readers.
13. WHEN the option `trackReaders` is true and `object.closed` arrives, THE Story_Director SHALL remove the object from the open readers.
14. WHEN `view.changed` arrives, THE Story_Director SHALL clear all tracked readers.
15. IF the option `trackReaders` is not set, THEN THE Story_Director SHALL NOT pause the story for readers, so a host without close events cannot soft-lock the story.
16. WHILE a tracked reader is open, THE Story_Director SHALL NOT accumulate the static hold.
17. WHILE a tracked reader is open, THE Story_Director SHALL NOT accumulate companionship time.
18. WHILE a tracked reader is open, THE Story_Director SHALL hide Continue.
19. WHILE a tracked reader is open, THE Story_Director SHALL NOT start naming or the farewell.
20. WHEN the host clears or dismisses an illustration (power off, restart), THE Story_Director SHALL treat the promise as settled.

### Requirement 10: Snapshot for the UI

**User Story:** As a UI developer, I want the Story_Director state in one snapshot, so that the UI can show and lock controls without guessing.

#### Acceptance Criteria

1. THE Snapshot SHALL expose `activeTask`.
2. THE Snapshot SHALL expose `taskStep`.
3. THE Snapshot SHALL expose `continueAvailable`.
4. THE Snapshot SHALL expose `continueBlockedReason` with one of `confirming`, `settings-changed`, `not-passed`, `reading`, `story`.
5. THE Snapshot SHALL expose `recheck` with one of `none`, `needed`, `active`, `passed`.
6. THE Snapshot SHALL expose `calibration` and `calibrationValid`.
7. THE Snapshot SHALL expose `reading`.
8. THE Snapshot SHALL expose `deskNoteAvailable` and `cassetteAvailable`.
9. THE Snapshot SHALL expose `latestTaskResults`.
10. THE Snapshot SHALL expose the availability of the Tau and cutoff controls with a reason key: `before-task-d`, `before-task-e`, `press-begin` or `calibration-complete`.
11. THE Story_Director SHALL emit the events `task.step`, `continue.changed` and `reading.changed`.
12. THE Story_Director SHALL accept the story actions `Begin calibration` and `Continue`.
13. THE Story_Director SHALL accept the game event `object.closed`.
14. THE Story_Director SHALL NOT write a receiver control (Property 22 unchanged).
15. THE Task_Monitor SHALL include the request snapshot in `TaskMonitorUpdate.state`.

### Requirement 11: Regression and property tests (Phase 1)

**User Story:** As a developer, I want tests of the full new behaviour, so that the zero-input skip cannot return.

#### Acceptance Criteria

1. THE test suite SHALL include a test with Tau 200 us and cutoff 2000 Hz preset, `wait` entered and zero input, in which the story never reaches `farewell`.
2. THE zero-input test SHALL use the real `createTaskMonitor`, a confirmation re-render and the real Story_Director.
3. THE test suite SHALL verify that a Task D PASS needs Continue to reach Task E.
4. THE test suite SHALL verify that a Task E PASS needs Continue to leave the analyzer.
5. THE test suite SHALL verify that a setting moved out of the pass region after PASS hides Continue until a new Valid PASS.
6. THE test suite SHALL verify that an old-epoch result, a stale generation and a pre-power-off result never advance the story.
7. THE test suite SHALL verify that no companionship time accumulates during an illustration or while reading.
8. THE test suite SHALL verify that Bobo, the photo and the cassette case are never available early.
9. THE test suite SHALL verify that player settings are never reset (Property 22).
10. THE test suite SHALL verify that `detectorMode` stays latched from the first Task D context (Property 20).
11. THE test suite SHALL keep the existing cancellation and audio run-ID tests.
12. THE test suite SHALL update existing tests to the `Begin calibration` / `Continue` flow.
13. THE test suite SHALL include property tests with fast-check and at least 100 runs.
14. THE test suite SHALL include integration tests that combine the real `createTaskMonitor`, a confirmation re-render and the real Story_Director.

### Requirement 12: Phase 1 interface and documentation

**User Story:** As Codex, I want a stable, documented Phase 1 interface, so that I can integrate it without guessing.

#### Acceptance Criteria

1. THE Phase 1 interface SHALL be additive to the existing public types.
2. THE Phase 1 changes SHALL be limited to `src/receiver/*` and tests.
3. THE Phase 1 changes SHALL NOT modify `src/game-host`, `src/service-bench`, `src/game-preview` or `src/storybook`.
4. THE Phase 1 interface SHALL be documented in `docs/game-design/integration-contract.md` and the handoff docs before Codex integrates it.
5. THE documentation SHALL state that the host currently needs the widened `StoryAction` union, `object.closed` events and `trackReaders: true`.
6. THE documentation SHALL NOT claim that typecheck, tests or build passed until the developer has run them.

### Requirement 13: Phase 2, Receiver Core measurements (later phase, refined before it starts)

**User Story:** As a player, I want tuning and calibration hints based on real measurements, so that the UI never shows fake data.

#### Acceptance Criteria

1. THE Phase 2 work SHALL start only after Phase 1 is verified.
2. THE Receiver Core SHALL provide `carrierLossDb` computed from real pre-filter and post-filter carrier levels against a perfect-tuning reference for the same bandwidth.
3. THE documentation SHALL state the sign and unit of `carrierLossDb`.
4. THE Receiver Core SHALL measure `carrierLossDb` per 1 kHz dial position for WIDE, MED and NARROW and for both station windows.
5. THE Receiver Core SHALL NOT assume `carrierLossDb` is monotonic.
6. THE Receiver Core SHALL keep WIDE flatness reporting honest.
7. THE Receiver Core SHALL keep `signalStrengthDb` semantics unchanged.
8. THE interface SHALL include a note for a tuning-offset direction hint.
9. THE Receiver Core SHALL make `detectorReference` consistent with the `trackingErrorPost` alignment and gain.
10. THE Receiver Core SHALL keep RC raw, post-chain and `rippleRaw` outputs.
11. THE Receiver Core SHALL tag each detector datum as `measured`, `analytic` or `illustrative`.
12. THE Receiver Core SHALL NOT treat ripple alone as a Task D failure.
13. THE Receiver Core SHALL provide the Audio_LPF pre-filter and post-filter spectrum, the response and `cutoffHz`, confirmed for Codex.
14. THE Receiver Core SHALL fix the Service Mode effective filter centre against its label.
15. THE Receiver Core SHALL fix the RC raw against the Rectifier label.
16. THE Receiver Core SHALL derive direction hints only from formal reason keys and metrics.
17. IF a direction is unreliable, THEN THE Receiver Core SHALL return "no clear direction".
18. THE test suite SHALL include per-position full-render tests and data-tag tests.
19. THE Phase 2 work SHALL address the review-1 items: off-band hint data, parked filter label data, Station Search cursor data and the wrong 14400 comment in `tuningMapper.ts`.
20. THE Phase 2 work SHALL NOT change the frequency mapping, the DSP algorithms or the thresholds.
21. THE Phase 2 work SHALL NOT show a fake spectrum or fake signal strength.

### Requirement 14: Phase 3, contracts and handoff (later phase, refined before it starts)

**User Story:** As Codex, I want one wiring spec, so that the host and the Story_Director agree.

#### Acceptance Criteria

1. THE Phase 3 work SHALL provide a wiring spec for Codex.
2. THE wiring spec SHALL cover the task sub-steps.
3. THE wiring spec SHALL cover the `Begin calibration` and `Continue` events.
4. THE wiring spec SHALL cover control availability and reasons.
5. THE wiring spec SHALL cover reader open and close events.
6. THE wiring spec SHALL cover the latest measurement and PASS state.
7. THE wiring spec SHALL cover `carrierLossDb`, `detectorReference` and direction hints.
8. THE wiring spec SHALL cover notebook objects and illustration unlock conditions.
9. THE Phase 3 work SHALL sync `integration-contract`, requirements, design, tasks, `development-log` and `kiro-development`.
10. THE Phase 3 work SHALL remove leftover Task A text and outdated rules from `docs/game-design/gameplay-flow.md` and `docs/game-design/story-rewrite.md`.
11. THE Phase 3 work SHALL record the real use of the RF & DSP Reviewer and the Gameplay & Audio QA Reviewer, including DSP Contract Guard hook triggers, in `docs/kiro-development.md`.
