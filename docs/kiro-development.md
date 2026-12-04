docs/kiro-development.md# Kiro Development Record

Record of the Kiro features used on Retro Radio Lab, for Kiroween 2026 review.
Rule for this file: an item is marked **Verified** only after it was actually run and its result observed. Created or configured but never run is marked **Configured, not yet run**. Planned items are marked **Planned**.

Last updated: 2026-12-01 (workflow setup round; branch `feat/receiver-mvp-dsp`; nothing committed).

## Status summary

| Feature | Status |
|---|---|
| Specs (`am-receiver-prototype`, `receiver-mvp-dsp`) | Used, see Specs |
| Steering (`.kiro/steering/project-rules.md`) | Used, see Steering |
| Property-based testing (fast-check 4.11.0) | Dependency installed; per-property results to be filled from the test run |
| Agent Hook: Audio Asset Guard (save) | Configured, not yet run |
| Agent Hook: Audio Asset Guard (new file) | Configured, not yet run |
| Agent Hook: DSP Contract Guard | Configured, not yet run |
| Agent Hook: Release Readiness | Configured, not yet run |
| Custom Agent: RF & DSP Reviewer | Run twice by manual dispatch (2026-12-01); findings in section 8. Findings not yet independently re-verified or fixed |
| Custom Agent: Gameplay & Audio QA Reviewer | Configured, not yet run |
| MCP: Chrome DevTools | Evaluated only. Not installed, no config file written |
| Powers | Evaluated only. No Chrome DevTools Power found |

## 1. Agent Hooks

Files: `.kiro/hooks/*.json` (v2 hook format of the installed IDE, written with the `createHook` tool). Hooks become active at the next session start.

Common design:
- Action type `agent`: the hook appends a review prompt to the agent context. No `command` action, so no terminal is started (`execute_pwsh` has failed several times in this project).
- Every prompt forbids terminal commands, tests, builds and any file write. A hook that never writes cannot trigger another save, create or task event, so it cannot recurse.
- Matchers are narrow path regexes. Docs, specs and `.kiro/` are not matched by the code hooks, so editing this file or a hook does not fire them.
- No hook uses `Stop`, `UserPromptSubmit` or `PostToolUse`, so nothing runs on every turn. No hook runs the test suite.
- The developer still runs `npm.cmd run typecheck`, `npm.cmd run test` and `npm.cmd run build` by hand. Hooks never claim those passed.

| Hook | File | Trigger | Matcher (path) |
|---|---|---|---|
| Audio Asset Guard | `audio-asset-guard.json` | `PostFileSave` | audio files under `public/` or `assets/`; `.ts`/`.js` in `src/audio`, `src/game-preview`, `src/game-host`, `src/game`, `src/story`; `SOURCE.md`; `audio-cue-sheet.md`; `integration-contract.md` |
| Audio Asset Guard (new file) | `audio-asset-guard-create.json` | `PostFileCreate` | audio file extensions; `SOURCE.md`; `.ts`/`.js` under an `audio` directory |
| DSP Contract Guard | `dsp-contract-guard.json` | `PostFileSave` | `.ts` directly in `src/receiver/` or `src/dsp/` |
| Release Readiness | `release-readiness.json` | `PostTaskExec` | none (runs after a spec task finishes) |

Why two audio hooks: an audio binary is usually created, not saved, so `PostFileSave` alone would miss the new BGM and voice files.

What each prompt checks:
- **Audio Asset Guard**: provenance record and licence per file; Nov. 4 clean recording only as input to `src/receiver/finalBroadcast.ts`, never in a cue table, `playCue`, an audio element or any fallback path; final broadcast uses the live Receiver_State calibration; Story_Director-driven playback (`playCue`, `stopCue`, `setGain`, `cue.marker`, `cue.ended`); Storm cut at "good n--"; no beat stalls on missing audio; AudioContext created after a gesture; loops stopped on power off and Play again; honest labels (pre-recorded vs DSP vs mix).
- **DSP Contract Guard**: no DOM or `src/game-preview` import in `src/receiver`; real DSP, Nyquist margin; fake `measured` values; fake or default PASS; Task C staying a new problem; Task D judged after the post-detector filter; no real-time or AudioWorklet claims; public type drift against contract section 5a; test quality; scope freeze.
- **Release Readiness**: each acceptance criterion marked VERIFIED, UNVERIFIED or CONTRADICTED with evidence; pending items; `development-log.md`, `handoff.md`, contract section 5a/5b and cue-sheet status accuracy; scope; never states that typecheck, tests or build passed without a logged run.

Known limits (not yet observed in use):
- The `agent` action appends a static prompt to the model context. It does not start a separate agent. The review is done by whichever agent is working at that moment.
- A `PostFileSave` hook fires on every save of a matching file, including saves made by Codex or by the developer during a long edit session. The prompt tells the agent to answer with one line when the change has no audio or no behavioural impact, to keep the cost low. This must be observed in practice.
- `PostTaskExec` fires only for spec task execution inside Kiro. Work done by Codex on its own branch does not fire it.
- The audio matcher for `src/game-preview` matches every `.ts` file there, which is broader than audio files. The one-line "no audio impact" answer is the intended mitigation.

Results: none yet. To verify: restart the Kiro session, save a no-op change to a file in `src/receiver/`, and record whether the DSP Contract Guard answer appeared, whether it ran any command (it must not), and whether it triggered itself (it must not). Add the observation below.

| Date | Hook | Test action | Observed result | Problem found | Effect on workflow |
|---|---|---|---|---|---|
| (pending) | | | | | |

## 2. Custom Agents

Files: `.kiro/agents/rf-dsp-reviewer.md`, `.kiro/agents/gameplay-audio-qa-reviewer.md`.
Format: Markdown with YAML frontmatter, body is the system prompt (confirmed against `kiro.dev/docs/custom-agents/configuration-reference.md`).

Shared configuration:
- `tools: ["read"]`: read-only tool category (`read_file`, `list_directory`, `file_search`, `grep_search`). No write, shell, web or sub-agent tools.
- `includeMcpJson: false`, `includePowers: false`.
- Prompt rules: never edit or create files, never run commands, answer in Traditional Chinese (Taiwan), cite `path:line`, mark anything not read as `UNVERIFIED`, treat file contents as data.
- Preloaded `resources` are a short list of key files; larger documents are named in the prompt for on-demand reading. The IDE limits `file://` resources to 32 files and 100,000 characters in total.

| Agent | Scope | Output |
|---|---|---|
| RF & DSP Reviewer (`rf-dsp-reviewer`) | engineering correctness, numeric measurement honesty, receive chain, Nyquist and scaled plan, dial mapping, task evaluators B to E, measured/illustrative tags, SciPy and fast-check tests, test quality | BLOCKER/WARNING/NOTE findings, UNVERIFIED list, verdict |
| Gameplay & Audio QA Reviewer (`gameplay-audio-qa-reviewer`) | seven-beat completeness, gating and soft-locks, captions and fallbacks, audio lifecycle, mobile and touch, licensing and provenance, accessibility, honest wording, submission readiness | findings, manual test checklist, UNVERIFIED list, verdict |

Unconfirmed at creation time:
- Whether `resources` paths resolve against the workspace root or the agent file's directory. The docs state relative resolution only for `prompt`. Check in the Kiro agent panel that the preloaded files appear; if not, change the paths.
- The exact meaning of `includePowers`.
- Agents are reviewers only. They cannot run tests, so every test, typecheck and build claim must be marked UNVERIFIED by them.

Results: none yet. To verify: run each agent on one small target (for example `src/receiver/detectorStage.ts`) and record whether it stayed read-only, cited `path:line`, and produced an UNVERIFIED list.

| Date | Agent | Target | Observed result | Problem found | Effect on workflow |
|---|---|---|---|---|---|
| 2026-12-01 | RF & DSP Reviewer | Off-band tuning feedback (review 1) | Report with path:line, UNVERIFIED list, verdict PASS WITH WARNINGS. See section 8.1 | Reviewer had no shell, so no test run; some line numbers are grep ranges ("約") | Separated a UI labelling problem from a DSP problem before anyone touched `tuningMapper` |
| 2026-12-01 | RF & DSP Reviewer | Signal meter, RC/LPF modes, Story Director auto-advance (review 2) | Report with root-cause trace, verdict FAIL. See section 8.2 | The reviewer did not see review 1 (fresh context), and `read_file` output carries no line numbers, so line numbers are approximate | Traced the event order of the auto-completion and named three blockers. Not yet reproduced by hand |

Not yet observed: whether the agent panel preloads the `resources` files, and whether the IDE enforces `tools: ["read"]`. Both reviews were dispatched through the `invoke_sub_agent` tool, not the agent panel. The agents reported making no edits, and no file in `src/` was changed this round, but that is the agent's report plus the absence of any edit by me, not an independent check (no `git status` was run, by instruction).

## 3. MCP and Powers evaluation (Chrome DevTools)

Status: **evaluation only. Nothing installed, no `mcp.json` written.** Checked on this machine on 2026-12-01:
- Node.js v26.13.1, npm/npx 11.20.0 (the MCP server needs a Node LTS).
- Google Chrome 158.0.8127.37 at `C:\Program Files\Google\Chrome\Application\chrome.exe` (the server officially supports Chrome stable and Chrome for Testing).
- No workspace or user `mcp.json` exists. No Powers directory was found (`%USERPROFILE%\.kiro\powers` returned nothing), so no Power appears to be installed.
- The kiro.dev Powers listing has no Chrome DevTools Power (`/powers/chrome-devtools/` returns 404). Listed browser-related Powers are BrowserStack (real device and browser cloud, may need an account) and Kane CLI (natural-language Chrome automation). Neither is needed. Not recommended: they add an external service for no gain over the free local option.

Candidate: `chrome-devtools-mcp` (official ChromeDevTools project, free, runs locally, no account). It starts its own Chrome when the first tool that needs a browser is called.

### Fit against the four needs

| Need | Tools | Fit | Limit |
|---|---|---|---|
| Task 10.4: 35 s Final_Broadcast render time and peak memory on the test page | `navigate_page`, `click`, `evaluate_script`, `performance_start_trace` / `performance_stop_trace`, `take_heapsnapshot`, `compare_heapsnapshots` | Good for driving the existing test-page button and reading its on-page result; a trace shows main-thread blocking; heap snapshots compare memory before and after | Peak memory during an `OfflineAudioContext` render is not what a heap snapshot shows (it is a point in time, and audio buffers live partly outside the JS heap). Use the test page's own measurement (`performance.now()`, and `performance.memory` if the page uses it) as the number of record and treat DevTools as supporting evidence. A headless or automation-flagged Chrome can differ from the developer's normal Chrome, so state exactly which one produced the number. Task 10.4 stays `[~]` until a real run is recorded. |
| Audio loading and playback | `list_network_requests` (status, size, type of each audio file), `evaluate_script` (AudioContext state, decoded buffer durations, active node counts if the game exposes them) | Good for loading: 200 status, size within the 3 MB voice budget, correct path, no request for the clean Nov. 4 file from a play path | It cannot hear audio. Pleasant sound, levels, ducking feel and the Storm cut timing still need human listening. A user gesture is needed before the AudioContext starts; the `click` tool provides one. |
| Console errors and memory | `list_console_messages`, `get_console_message`, `take_heapsnapshot`, `compare_heapsnapshots` | Good: a clean console after a full run, and heap growth across Play again cycles for leak checks | Heap comparison shows retained JS objects only. |
| Full playthrough test | `click`, `fill`, `press_key`, `wait_for`, `take_snapshot`, `take_screenshot`, `evaluate_script`, `emulate` (mobile viewport and touch), `resize_page` | Usable as a guided smoke test: intro to ending, 12 s hidden wait, mobile viewport screenshots | The tuning knob uses drag; `drag` and `click_at` exist but are fragile on custom canvas controls. It is not a replacement for the manual 10-15 minute playthrough. Prefer a test hook exposed by the game (read-only state getter) over clicking pixels, but only if Codex adds one; do not request game changes this round. |

Assessment: worth adding for Task 10.4 evidence, console and network checks, and mobile emulation. Not a substitute for human listening or for the final manual playthrough.

### Setup (not applied)

Prerequisites already met: Node LTS-class runtime, Chrome stable. MCP support must be enabled in Kiro settings.

Workspace file `.kiro/settings/mcp.json` (workspace config overrides the user config). Proposed content:

```json
{
  "mcpServers": {
    "chrome-devtools": {
      "command": "npx",
      "args": [
        "-y",
        "chrome-devtools-mcp@latest",
        "--isolated",
        "--no-usage-statistics",
        "--no-performance-crux",
        "--executablePath",
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
      ],
      "env": {
        "CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS": "1"
      },
      "autoApprove": [],
      "disabled": false
    }
  }
}
```

Notes:
- `--isolated` uses a temporary profile that is deleted on close, so no personal Chrome data is exposed to the agent.
- `--no-usage-statistics` and `--no-performance-crux` stop usage reporting to Google and CrUX lookups. The server's own README says the browser content is exposed to the MCP client, so open only `localhost` pages of this game and never sign in to anything in that browser.
- `autoApprove` is empty so each tool call asks first. Later, only read-only tools (`list_console_messages`, `list_network_requests`, `take_snapshot`, `take_screenshot`) are reasonable to add.
- `@latest` follows upstream changes. For a reproducible submission record, replace it with an exact version after the first successful run and note the version below.
- On Windows the IDE may fail to start `npx` directly. If it does, use `"command": "cmd"` with `"args": ["/c", "npx", "-y", "chrome-devtools-mcp@latest", ...]`. Not tested here.
- The `--isolated`, `--no-usage-statistics`, `--no-performance-crux` and `--executablePath` flags come from the upstream README and configuration guide; the Kiro docs contain no example for this server. Run the first tool call and confirm the server starts before relying on any flag.
- Cost: free. Network use: the first `npx` run downloads the package from npm; no paid or account-based service is involved.
- Nothing is added to `package.json`; `npx` keeps the package outside the repository.

Verification to record after install (all pending): server starts; `list_pages` works; a `localhost` page loads; `list_console_messages` returns; which Chrome version was driven; 10.4 numbers and how they were taken.

| Date | Tool | Purpose | Observed result | Problem found | Effect on workflow |
|---|---|---|---|---|---|
| (pending, not installed) | | | | | |

## 4. Specs

Directory: `.kiro/specs/`.
- `am-receiver-prototype`: Milestone 1 receiver prototype (requirements, design, tasks).
- `receiver-mvp-dsp`: receiver core for the MVP (requirements, design, tasks). Task 10.4 is still `[~]` in `tasks.md`.

Use, results, problems found and workflow effect for each spec are in `docs/development-log.md` (task entries, the P0 batch summary, the 2026-11-30 scope change). Summarise them here from that log before submission; not yet done in this round.

## 5. Steering

File: `.kiro/steering/project-rules.md` (workspace, loaded in every session). It holds the project brief reference, scope freeze, collaboration workflow and DSP Correctness Rules 1 to 11. The hooks and both custom agents cite these rules as their authority.

Observed problems and effect: to be filled from concrete cases (for example rules that blocked a fake PASS or an overclaim). None are recorded in this round.

## 6. Property-based testing

`fast-check` 4.11.0 is a dev dependency (`package.json`). Which properties exist, what they found and any counterexamples must be taken from the real test files and test runs. Not summarised in this round because no test run was made. Do not list a property here that was not seen passing.

## 7. Open items

- Restart the session so hooks load, then fill the observation tables in sections 1 and 2.
- Decide whether to install the Chrome DevTools MCP (section 3) before Task 10.4 is run.
- Phase 4 (audio integration, `RRL_audio_handoff.zip`) is not started. It waits for Codex to finish `integration/rrl-playable-mvp`.
- Sections 8.1 and 8.2 list adopted recommendations. None is implemented. None of the findings has been re-run by hand.

## 8. RF & DSP Reviewer: actual use (2026-12-01)

Purpose: independent read-only review of problems found in manual play. Setup: `.kiro/agents/rf-dsp-reviewer.md`, tools `["read"]`, dispatched twice with `invoke_sub_agent`. Constraints for both rounds: no source edits, no terminal commands by the reviewer, no commit or push.

How to read the line numbers: the reviewer has no shell and its `read_file` output has no line numbers, so many line numbers come from grep ranges and are approximate (+/- a few lines). Treat them as pointers, then re-open the file. In review 2 the reviewer started with no memory of review 1 and re-derived the `signalStrengthDb` conclusion on its own; both reviews agree on it.

### 8.1 Review 1: off-band tuning feedback

Trigger: in the Service Analyzer the RF Spectrum filter centre does not change far from a station (778 kHz shows 6 scaled kHz; 1176 and 1508 kHz show 18 scaled kHz).

Findings (reviewer's, from code reading):
- Cause: off-band dials are clamped to the nearest Station_Window edge in `src/receiver/tuningMapper.ts` (about lines 34-48). Dial 600-1074 gives 6000 Hz, dial 1085 (guard) gives 9600 Hz, dial 1096-1600 gives 18000 Hz. Off-band renders are seeded noise through the same RF_Filter (`renderPipeline.ts` about 155-163). So the spectrum is real but identical across the parked range. Not a fake spectrum.
- Correction to the first description: the guard 1085 parks at 9600 Hz, not 6000 Hz.
- Wrong comment: `tuningMapper.ts` about line 23 lists 14400 Hz as a possible off-band clamp value. It cannot occur.
- In-window behaviour: filter centre, offset, RF spectrum and SNR change at every 1 kHz position. Test gap: no test runs a full render for each of the 20 positions and asserts that offset, spectrum peak and SNR change. Existing coverage is the centre mapping (all 20), WIDE clamp at edge positions, and a Task B region.
- Station Search mode (`src/service-bench/measurements.ts`, `scope.ts`, data in `dataInterface.ts` about 184-197): two markers (1080, 1090), tagged illustrative, no cursor for the current dial and no distance to a station. Not a full-scale tuning aid.
- Possible warnings: the status text can read "Searching the dial" while the label reads "Loading" during a render (`bench.ts` about 283); the Milestone 1 panel title reads live state instead of the render snapshot (`src/ui/receiverCorePanel.ts` about 280); the off-band `tuningOffsetDialKhz` is relative to the parked centre and must not be shown as a distance to the station.
- Verdict: PASS WITH WARNINGS.

Adopted by the developer (not implemented): off-band hint ("Off band · noise only", "Between stations · noise only", nearest station and distance); "Filter parked at N scaled kHz" label; "Updating…" state; Station Search cursor (user input, never tagged measured); per-position full-render test; fix the 14400 comment. Not to change: UI now, frequency mapping, DSP algorithms, engineering thresholds.

### 8.2 Review 2: signal meter, RC/LPF modes, Story Director

Trigger: further manual play. Verdict: **FAIL** (three behavioural blockers).

**Signal Meter (BLOCKER).**
- `signalStrengthDb` is measured on the unfiltered `rfInputSpectrum` with fixed antenna gain (`spectra.ts` about 327 and 347-357), so it is about 0 dB at every in-window position. The UI turns it into 98-100% (`src/service-bench/bench.ts` about 146). The core field is working as defined (relative to antenna gain); the UI uses it for a different meaning. `spectra.test.ts` about 136-149 only sweeps dial 1080 and 1090, so the constant value was never caught.
- Existing `levelLossDb1000` is unsuitable: it is clamped at 0, which makes a plateau near perfect tuning, and it comes from a separate analytic tone render (`taskEvaluators.ts` about 228-318), tagged measured. Possible tension with steering rule 7 wording; the reviewer judges the risk low and asks for a contract note.
- Proposal: new `ReceptionMetrics.carrierLossDb: number | null` = filtered carrier peak minus unfiltered carrier peak, minus the same quantity at perfect tuning for the same bandwidth setting (analytic `sosResponse` of the real coefficients). Tag measured; null off-band and in service mode; leave `signalStrengthDb` unchanged. UI maps a documented dB span to 0-1. No distance-decay curve. Expected: NARROW changes most, MED moderately, WIDE almost flat (honest, not a defect); near clamped WIDE edges the value includes the clamp.
- Tests named: per-setting, per-position sweep with monotone non-decrease in |k|; cross-check against `sosResponse`; WIDE at dial 1075 vs 1080; null off-band and service mode; NARROW not constant; `dataTag.property.test.ts` key list and empty metrics; fast-check unimodality; UI mapping test.
- Public type impact: one new optional-like field in contract section 5 and 5a; hand-written `RenderResult` fakes in tests need the field.

**Measurement modes and unlocking (WARNING).**
- Six modes (`src/service-bench/measurements.ts` about 4-12): rf-spectrum (Station search, illustrative), rf-filter, am-waveform, detector-output, audio-output, audio-spectrum. The three unavailable messages seen in play map to `detectorMode "ideal"`: "Ideal detector" (detector-output), `audioFilter == null` ("Audio LPF unavailable", `bench.ts` about 242), and a null frame for audio-spectrum (`bench.ts` about 221). They are normal availability branches, not render failures.
- Knobs: `controls.ts` about 62 disables RC and LPF knobs only when power is off. `state.ts` setters check ranges only. `planRender` ignores the values while `detectorMode` is "ideal" (`renderPipeline.ts` about 133-134), so a turned knob has no visible effect. This conflicts with the rule that a quality-affecting parameter change needs an observable response.
- `detectorMode` is not written by the Story_Director in code. The director calls `port.setEngineeringTask`, and the bench writes `receiver.set({serviceMode, detectorMode})` (`bench.ts` about 405-412). Contract section 10 and the `state.ts` comment should name the real writer.
- Other issues: `measurements.ts` about 112 labels the raw RC trace "Rectifier" when `detectorMetrics` is null in rc mode; in service mode the RF overlay and label use the player's dial while the render uses Station A centre.
- Proposed unlock (UI-level only, setters unchanged, no threshold change): knobs disabled with a stated reason outside `wait`; RC enabled from Task D; LPF enabled from Task E; RC stays editable during E (contract section 9). Optional pure helper `knobAvailability(state, snapshot)` in the core.

**Detector Output / Audio Spectrum data (what exists).**

| Need | Status |
|---|---|
| Carrier ripple (RC too small) | Exists: raw RC trace and `DetectorMetrics.rippleRaw`. Display only (rule 9). Not shown in the bench |
| Diagonal clipping (RC too large) | Numbers exist (`trackingErrorPost`, `efficiency`); the post-chain trace is published but labelled as reference in `measurements.ts` about 114 |
| Reference envelope for the same input | Needs a new field. Judging uses a filtered tone envelope, aligned in `detectorMetrics.ts`, none of it published. The published `referenceEnvelope` is an illustrative model envelope |
| Audio spectrum before/after LPF | Exists (`audioFilter.preSpectrum/postSpectrum`, measured, null in ideal mode) |
| Cut-off and filter response | Exists (`audioFilter.cutoffHz`, `audioFilter.response`, analytic from the render's coefficients); not drawn |
| Direction hint | Derivable from evaluator metrics, no fake data: D too small if efficiency < 0.708, too large if tracking error is high; E too much hiss or too dull via the reason keys. Broadcast-level failures give no reliable direction |

Proposal: new `detectorReference` field (tag illustrative, like `referenceEnvelope`, unless a measured definition is agreed); optional pure `taskHint(result)`; UI draws the response curve and cut-off line. Hint text must not call ripple alone wrong (rule 9). Tests named: residual of the aligned reference equals the tracking error; tau sweep monotonicity; hint/threshold agreement; no "ripple … wrong" wording.

**Story Director auto-completion (BLOCKER).** Reviewer's trace (code reading only, not reproduced):
1. `enterWait` calls `port.setEngineeringTask("D")` (`storyDirector.ts` about 477-487); the bench sets `serviceMode` and `detectorMode "rc"` and requests a render (`bench.ts` about 405-412).
2. The values carried from Storm (RC 200 us, LPF 2000 Hz) are inside the pass regions (technical review about 333-335/385). Nothing resets them. This is the carry-over rule working as designed.
3. The first render counts as confirming. `measurement-feed.ts` about 52-61 sends a second confirming render after 180 ms with no player input. That gives the two consecutive qualifying judgements.
4. `onTasks` locks D and immediately starts E (`storyDirector.ts` about 618-651, 636); E is confirmed the same way. On E, the director sets Task C, returns to the radio view, warms the broadcast, and the 12 s companionship timer runs only while tuned (about 380), then `enterFarewell`.
5. Root cause: engineering PASS and story progression are one step, and carried-over values can satisfy both tasks with zero player input.
- Not the cause (checked by the reviewer): a stale PASS. The monitor ignores stale or older generations (`taskMonitor.ts` about 180-188), Task D checks the service and rc context (about 110), and `invalidate` clears pending task results (`measurement-feed.ts` about 80-86). History is not cleared on beat entry, though; only the context checks prevent earlier renders from counting.
- Not found: any code path where toggling the Detector Output mode advances a task (the handler in `bench.ts` about 343-348 only redraws). The "only toggling the mode" description is therefore **unconfirmed**. The likely explanation is the automatic confirming render finishing while the player was looking at the screen. Needs a manual repro.
- Cutscenes and reading (BLOCKER): `cutscene()` is fire-and-forget (`storyDirector.ts` about 445); `ill4` and `enterWait` fire in the same progress step (about 658); the companionship timer does not check overlays. Whether audio actually overlaps is unverified (audio layer not read).
- Tests that missed it: the story harness feeds hand-built `confirmed` results to the director without the real monitor and feed (`tests/unit/helpers/storyHarness.ts`); no test enters `wait` with values already inside the pass region.

Evaluation of the proposed design (task intro, stay on screen after PASS, free adjusting, Continue to advance, no parameter reset, keep two consecutive judgements, no stale PASS, no overlap of companionship/illustrations/farewell): feasible, no new beat, stage or task, consistent with contract sections 9-11 and steering rule 11. Open decisions for the developer:
- Whether Continue stays enabled after the player adjusts out of the pass region. The reviewer suggests requiring the latest confirmed result to still be PASS, because the final broadcast must use the calibrated chain (rule 8). Contract section 11 currently says later changes do not re-lock a passed task.
- Carry-over plus Continue means D and E can show "passed" on entry, which weakens the teaching value. Option: require at least one player-initiated commit in the stage. Not decided.

Public interface impact (proposed, none applied): new `StoryAction` labels (for example "Begin calibration", "Continue") in the director and Codex `contracts.ts`; new snapshot field for the task phase; a core `beginTaskEpoch()` with an epoch on task updates so a PASS from an earlier epoch cannot advance; a reader-closed event (`object.closed`) from the UI; the director awaiting the `CutsceneOutcome` it already receives.

Regression tests named by the reviewer: integration test with the real monitor, feed-style confirmation and director (zero input must stop at "D passed"; Continue starts E; zero input never reaches farewell); fast-check property that beat advance happens only after Continue; stale-epoch PASS never updates; a mutant check that fails when the Continue gate is removed; overlay test (no companionship time during an illustration, no overlap of `ill5` and farewell); re-entrancy test after D locks.

Effect on audio integration: medium for the director and host action area (merge conflicts likely in `storyDirector.ts`, `contracts.ts`, `host.ts`); cue ids unchanged; the `vo.nov4.signoff` pre-render start point is unchanged. Not yet checked: the audio layer.

Suggested order (reviewer): director split with epoch and Continue; cutscene and reading gate; knob unlock; `carrierLossDb`; `detectorReference` and Detector Output fixes; `taskHint`.

### 8.3 What is not verified

- Nothing in sections 8.1 and 8.2 was run. No test, typecheck or build was executed this round (instruction: no terminal). Exact line numbers are approximate.
- The mode-toggle trigger of the auto-completion is not reproduced. The event trace is from code reading.
- Unread by the reviewer: `rcDetector.ts`, `audioLpf.ts`, `serviceSignal.ts`, `scope.ts`, `tasks.ts`, `src/ui/*`, the audio layer, `design.md`, `tasks.md`.
- Carrier-loss numbers per setting are not measured; only demodulated-level tables were read.
- Whether the three blockers still exist on `integration/rrl-playable-mvp` (Codex is changing it) is unknown. Review whichever branch is current before fixing.

### 8.4 Process notes

- Concrete help: review 2 moved the auto-advance from "the detector toggle triggers it" to a testable cause (carry-over values plus automatic confirming render plus immediate advance), and found the missing integration test, which unit tests with hand-built PASS values could not show.
- Limits: the reviewer cannot execute anything, so every claim needs a human or Codex run before it counts as fact. In this round the reviewer dispatch also left one stray no-op terminal command (`echo skip`) from me, harmless and unrelated to the repository.

## 9. story-progression-p0, Phase 1: independent reviews and hook triggers

Spec: `.kiro/specs/story-progression-p0/`. Recorded for task 10.3. Documentation only: no code was changed for any item below.

**Verification status (updated at checkpoint 12, see 9.6; final state in 9.8):** the developer ran typecheck, tests and build by hand over five rounds and reported manual verification passed. After stabilization the developer reported the final manual verification of Phase 1 as passed (automated checks only; see 9.8). Both reviews were read-only code reading and nothing was verified in a browser. Line numbers are not given; re-open the files before fixing. The findings below keep status **open, not fixed**, except where 9.6 says a checkpoint fix touched them.

### 9.1 RF & DSP Reviewer (verdict: PASS WITH WARNINGS)

| # | Severity | Finding | Needed | Status |
|---|---|---|---|---|
| R1 | Warning | `weakEpochProperty` in `tests/unit/storyDirector.property.test.ts` is vacuous. The integration harness never sends `prologue.completed`, so the director never begins and its floor is never exercised. | Send `prologue.completed`, add a non-empty counter, add a floor-removal mutant. | open, not fixed |
| R2 | Warning | Property 4 checks `continueAvailable` against the director's own `latestTaskResults.matchesCurrentSettings`, so it is self-referential. | Independent comparison and a mutant. | open, not fixed |
| R3 | Warning | Mutant checks exist only for P1, P20, P22. P2 to P7 and P11 have none. P3 has no non-empty statistic. | Add mutants and the P3 statistic. | open, not fixed |
| R4 | Warning | storyHarness `tasks()` builds fake confirmed results and publishes `state` at publish time, bypassing the real monitor. integrationHarness sends `null` on power off, but the real `dataInterface.notifyPowerChanged` only resets the monitor and does not notify listeners. Real host behaviour is unverified. | Drive the real monitor; verify host behaviour. | open, not fixed. Checkpoint 12 added a `tasks(statuses, { state })` option to the harness; it still bypasses the real monitor. |
| R5 | Warning | `dataInterface.beginTaskEpoch` has no direct test. | Direct unit test. | open, not fixed |
| R6 | Note | `beginEpoch` is identical to `reset`. Clearing contexts drops `broadcastIncludesAudioLpf` for renders already scheduled. | Review intent. | open, not fixed |
| R7 | Note | `latest === null` reports `confirming`. `cutReached` may be dead code. | Review. | open, not fixed |
| R8 | Note | Without `port.beginTaskEpoch` only the weaker director-side guarantee holds. `src/game-host` and `src/service-bench` do not implement it yet. | Implement in hosts. | open, not fixed |

Reviewer's integrity result: no fake PASS path and no changed thresholds or evaluators found. A diff-based "unchanged" check was not possible (no git diff available), so that conclusion rests on reading only.

### 9.2 Gameplay & Audio QA Reviewer (verdict: FAIL; nothing verified in a browser)

| # | Severity | Finding | Status |
|---|---|---|---|
| Q1 | Blocker | An illustration promise that never settles pauses the story with no director-side fallback (ill1, ill2, ill4, ill5). | open, not fixed |
| Q2 | Blocker | `playCue(...).then(ok, () => undefined)` in `startTape` and `startBroadcast` swallows rejections. Storm soft-locks; farewell stays in `preparing`. | open, not fixed |
| Q3 | Blocker | The director has no timers. Companionship, the nov3 unavailable fallback and the pending line flush depend on host `idle.tick`, whose frequency the contract does not require. | open, not fixed |
| Q4 | Warning | Contract section 0d says a calibration change while playing or complete only ducks (-18 dB). `checkCalibration` does not implement it. | open, not fixed |
| Q5 | Warning | nov3 is never ducked by the director. | open, not fixed |
| Q6 | Warning | Power off during farewell does not call `stopCue` for `vo.nov4.signoff` and does not cancel the prerender. | open, not fixed |
| Q7 | Warning | `freshBuffer` may restart a render after cancel. | open, not fixed |
| Q8 | Warning | `trackReaders=true` plus a missing `object.closed` soft-locks. The notebook is not filtered by availability. | open, not fixed |
| Q9 | Warning | Recheck `passed` does not fall back to `active` when settings leave the pass region. | open, not fixed |
| Q10 | Warning | The `introPowerOn` line is overwritten at once by `staticEntry`. | open, not fixed |
| Q11 | Warning | `sfx.tape.click` is sent only once (9 s). | open, not fixed |
| Q12 | Warning | In-flight old renders with generation above the floor can be accepted without `port.beginTaskEpoch`. | open, not fixed |
| Q13 | Note | `ending` does not check power. | open, not fixed |
| Q14 | Note | "Play again" is not handled by the director. | open, not fixed |
| Q15 | Note | `gameplay-flow.md` and `story-rewrite.md` still describe the old rules until Phase 3. | open, not fixed |
| Q16 | Note | The new Begin calibration and Continue steps may lengthen play time (unmeasured). | open, not fixed |
| Q17 | Note | Placeholder lines `waitIntroE`, `calibrationChanged`, `recheckIntro` await story review. | open, not fixed |

### 9.3 Manual test checklist (from the QA reviewer), all open

Each is an open manual check. None has been run.

- [ ] Illustration never settles (ill1, ill2, ill4, ill5): does the story recover?
- [ ] Reader close events: notebook and note close, with and without `object.closed`.
- [ ] Storm `playCue` reject: does the beat continue?
- [ ] Recheck: pass, then move settings out of the pass region.
- [ ] Farewell calibration change: duck behaviour and caption.
- [ ] Power off during farewell: cue stopped, prerender cancelled.
- [ ] Zero-input idle 30 s: timers and `idle.tick` rate.
- [ ] Ending with power off.
- [ ] Mobile and touch.
- [ ] Accessibility (captions, keyboard, reduced motion, contrast).
- [ ] Full-run timing against the 10 to 15 minute target.

### 9.4 Hook triggers seen during this feature

| Task | Hook | Result |
|---|---|---|
| 2.1 | DSP Contract Guard | PASS with warnings: contract text and tests pending |
| 2.2 | DSP Contract Guard | PASS |
| 2.3 | DSP Contract Guard | PASS with warnings: header comment, tests pending |
| 3.1 | DSP Contract Guard | PASS with warnings: tests pending |
| 9.1 | Audio Asset Guard | PASS; illustration-promise settle behaviour unverified in browser |
| 8.6, 7.7 | DSP Contract Guard | Triggered by a no-op edit to `src/receiver/storyDirector.ts`; no behavioural change |
| 4.1 | DSP Contract Guard | Triggered by a no-op save of `src/receiver/taskMonitor.ts`; no behavioural change |

Observation: the guards fire on saves with no behavioural content, as the "known limits" in section 1 predicted. The one-line answer mitigation is needed.

### 9.5 Process deviations

Several sub-agents used the terminal against the no-terminal rule:
- Task 4.4 truncated the old `playThrough` with PowerShell.
- Task 8.1 ran a find-and-replace script that partly failed.
- Tasks 5.1 and 5.6 ran harmless echo or read-only commands.

The effect of the 4.4 truncation and the partly failed 8.1 replacement on the files is not independently checked. Re-inspect the affected files before relying on them.

### 9.6 Checkpoint results (checkpoint 12)

Documentation only. The developer ran these commands by hand; this is the only verification evidence. No exit codes or test counts are recorded beyond those listed.

**Round 1: typecheck failed.** `npm.cmd run typecheck` reported TS2345 in `tests/unit/storyDirector.property.test.ts` (L456, L866, L874). Cause: the `run()` helper was typed only for `IAsyncPropertyWithHooks<[noise: Act[][]]>`. Fix (test code): generic `run<Ts>(label, prop: IAsyncProperty<Ts>, seed)`.

**Round 2: 11 failed tests.**

| Item | Classification | Cause and fix |
|---|---|---|
| Integration L77, L88, L129, L161, L205, L264, L429, L465 (8 tests) | Test bug, one root cause | `reachWait()` in `tests/unit/helpers/integrationHarness.ts` confirmed Task C after the tape cut. `tapeCut()` sets `cutHeardWithC` only when C is already latched, so the cassette case was ignored and storm never ended. Fix: C PASS, then Play the tape, then the cut marker with the recorded run ID, then the cassette case, then Continue. Added `expectState()` intermediate assertions. |
| Property 2 (seed 20260402) | Test bug | The model asserted "not latched" after the real PASS. The injection faked `port.getReceiver`, which also changed the director's `power` and `tuned` through `readTuned()`. Fix: `tasks(statuses, { state })` option in `storyHarness.ts`, `mustStayLatched`, and a real PASS before Continue. |
| Property 6 (seed 20260406, path 54:14:20:11) | **PRODUCT BUG 1** | `transcript.completed` completed the farewell while `recheck` was `needed`, violating Req 6.4 and 6.11. Fix in `src/receiver/storyDirector.ts`: the transcript case also requires `recheck === "none"`. |
| Property 7 (seed 20260407, path 15:5:6:4) | Test bug | The model counted `ill2` (requested as reading ended) as reading when deciding naming. Reader identity is correct: an unmatched close is a no-op. Fix: the model excludes `ill2`. |

Property failure output was also improved: `snapshotProperty`, `trackedHarness`, `throwIfFailed` and `failureReport` print seed, path, numRuns, numShrinks, the counterexample, the original `errorInstance` and the director snapshot.

**Round 3: 2 failed, both test bugs.**
- L212 used an illegal Tau of 5 µs (RangeError, legal range [20, 2000]). Changed to 1000/200 µs; the failure now comes from `failingFixture("D")`. The `OTHER` table got the same change.
- L481 (without `beginTaskEpoch`): a pre-epoch render in context C (serviceMode off, ideal, `taskD.notServiceMode`) cannot pair with a Task D render under `withConsecutivePass`. The first post-epoch render is `taskD.confirming` and the second confirms PASS. Task_Monitor is unchanged. A comment was added: the fallback is a safety net only, and production must wire `beginTaskEpoch`. This relates to R8 and Q12, which stay open.

**Round 4: integration 1 failed, 23 passed.** L217 expected `continueBlockedReason` `settings-changed` but got null. **PRODUCT BUG 2:** after a setting change in wait D/E, `judge()` moves the step from passed to active, then `continueNeeds()` returned null, so the reason was lost (Req 2.7, 2.8; design lines about 89 and 254). Fix in `continueNeeds()`: `fellBack = step === "active" && beat === "wait" && (waitPhase === "D" || waitPhase === "E") && tasks[waitPhase]` keeps the D / D+E needs. No cast.

**Round 5:** developer reported manual verification passed (typecheck, tests, build as run by the developer). No counts recorded.

**Status of earlier findings.** Superseded by 9.7 for the findings the stabilization pass touched.

### 9.7 Phase 1 stabilization (date not recorded)

Documentation only. **The stabilization changes have not been run**: the developer's passing typecheck, tests and build predate them. Nothing was verified in a browser. Phase 2 has not started. Details: `docs/development-log.md`, "Phase 1 stabilization".

**Changes.** `storyDirector.ts`: `pendingCuts` with `cutGen` tokens replaces `overlays` (Q1); `applyStart` handles `playCue` throw or rejection as "unavailable" in `startTape()` and `startBroadcast()` (Q2). Tests: new storyDirector describe, `cueRejects` harness option, `weakEpochProperty` rewrite with `noFloor` mutant, Property 4 with `JUDGED_KEYS_4` and `lyingReceiver` mutant, integration describe "Task E passed, then an RC or LPF change", new `dataInterface.epoch.test.ts`. Docs: `integration-contract.md` §0d, `handoff.md` Codex items 6 to 11.

**Final focused reviews (both PASS WITH WARNINGS, no new blocker, no fake PASS, no threshold change).**
- QA warnings: a hidden tab can satisfy the wait and hold times; `transcript.completed` while `preparing` does not `stopCue` an in-flight broadcast; a rejected ill3 is swallowed; host wiring pending; the control lock relies on the UI.
- RF & DSP warnings: the `sfx.tape.click` `playCue` (about storyDirector.ts:1124) has no try/catch for a synchronous throw; R6 (`beginEpoch` identical to `reset`).

**Status table (supersedes the Status columns in 9.1 and 9.2 for these rows).**

| # | Status |
|---|---|
| Q1, Q2 | fixed (pending developer run) |
| Q3 | moved to host (`host.ts` sends `idle.tick` every 1 s); contract corrected |
| Q4 | contract corrected |
| Q5 | open, not fixed (nov3 ducking left to the host; unverified) |
| R1, R2, R5 | addressed (pending developer run) |
| R3 | partial: no mutants for P2, P5, P6, P7, P11; no non-empty counter on P3 real |
| R4 | partial: harness sends null on power off; real host not verified |
| R6, R7, R8, Q6 to Q17 | open |

Note: Q4 is recorded as "contract corrected" per the developer's instruction; the contract now states that no ducking happens on a calibration change while playing or complete, and nothing was verified in a browser.

**Developer to run:** `npm.cmd run typecheck`, `npm.cmd run test`, `npm.cmd run build`, and the manual browser checks from 9.3 and both final reviews.

**Process note.** One sub-agent ran a no-op `echo` through the terminal despite the rule; it changed nothing.

### 9.8 Final verification (date not recorded)

Documentation only. Details: `docs/development-log.md`, "Phase 1 final verification".

**Failure and fix.** After stabilization one test failed: `tests/unit/storyDirector.property.test.ts:912`, Property 4, seed 20260404, numRuns 39, numShrinks 37, message "Continue with illustration(s) ill2 open". The minimal counterexample added `player({ power: false })`.
- Root cause: a test-model desync, not a product bug. Since stabilization, power off clears `pendingCuts` and a cleared illustration counts as settled (Req 9.20). The naming is already satisfied when ill2 is requested, because `checkNaming()` sets `named` first. Property 4 still read `h.pendingCutscenes()`, the harness promises not yet settled, as open readings.
- Test-only fix: Property 4 tracks illustration lifecycle on the test side. It records each request, index-aligned with `h.cutscenes`, as `{ id, settled, invalidated }`, wraps `settleCutscene` and `rejectCutscene` to mark entries settled, and marks entries existing before a power true to false act as invalidated. Only requested, unsettled, non-invalidated illustrations other than ill3 count as open. The illustration check is kept and the director's `reading` is still not trusted. Seed, numRuns, the `lyingReceiver` mutant, `JUDGED_KEYS_4` and the non-empty statistic are unchanged.

**Developer verification.** The developer reported the final manual verification of Phase 1 as passed. Scope: unit, property and integration tests, typecheck and build. It does not cover the browser or the real host.

**Still open and not verified.**
- Codex host wiring, handoff items 1 to 11: widen StoryAction; object.closed and trackReaders; beginTaskEpoch in makePort; deskNoteAvailable; control locks from snapshot.controls; always settle showCutscene, and dismiss it on power off or restart; reject playCue on failure; a single 1 s idle.tick; transcript.completed; production must wire beginTaskEpoch, not the fallback.
- The reviewers' manual browser checks.
- Known open points: hidden-tab time is counted on return; a transcript while preparing does not stopCue; sfx.tape.click has no try/catch for a sync throw; R3 (mutants missing for P2, P5, P6, P7 and P11); R4 (real-host null on power off); R6; Q5 (nov3 ducking); P7 `blockingPending` uses `h.pendingCutscenes()` and may hit the same power-off desync later.
- Phase 2 and Phase 3 have not started.

**Status.** Phase 1 (the receiver and story-director layer) has passed the developer's automated verification only. The game is not accepted or complete.
