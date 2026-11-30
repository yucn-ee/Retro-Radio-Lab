# Kiro Development Record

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
| Custom Agent: RF & DSP Reviewer | Configured, not yet run |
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
| (pending) | | | | | |

## 3. MCP and Powers evaluation (Chrome DevTools)

Status: **evaluation only. Nothing installed, no `mcp.json` written.** Checked on this machine on 2026-12-01:
- Node.js v26.13.1, npm/npx 11.20.0 (the MCP server needs a Node LTS).
- Google Chrome 158.0.8127.37 at `C:\Program Files\Google\Chrome\Application\chrome.exe` (the server officially supports Chrome stable and Chrome for Testing).
- No workspace or user `mcp.json` exists. No Powers directory was found (`C:\Users\yujin\.kiro\powers` returned nothing), so no Power appears to be installed.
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
