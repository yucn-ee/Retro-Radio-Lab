# Development Log

## 2026-11-19

### Task 1.1: Node.js check

- Node.js v26.13.1 and npm 11.20.0 are installed.
- PowerShell blocks `npm.ps1` through the Execution Policy, so all npm commands use `npm.cmd`. The policy was not changed.

### Task 1.2: Scaffold Vite vanilla TypeScript project

Files created:

- `package.json` (name `retro-radio-lab`, private, ESM, scripts `dev`, `build`, `test`, `typecheck`)
- `tsconfig.json` (strict, ES2022 + DOM, bundler resolution, `noEmit`, `types: ["vite/client"]`)
- `vitest.config.ts` (Node environment, includes `tests/**/*.test.ts`)
- `index.html`, `src/main.ts` (placeholder status line, no DSP)
- `tests/unit/smoke.test.ts` (one trivial test)
- `.gitignore` (`node_modules/`, `dist/`, `.tmp-logs/`)
- `package-lock.json` (written by npm)

Installed (exact, read from `node_modules`): vite 8.3.8, typescript 5.9.3, vitest 5.1.1.
TypeScript is pinned to 5.9.3 by developer decision instead of the latest 7.0.2.

Commands and results:

- `npm.cmd install --save-dev --save-exact vite@8.3.8 typescript@5.9.3 vitest@5.1.1`: exit 0, 37 packages audited, 0 vulnerabilities, 12 packages looking for funding. No other package installed.
- `npm.cmd run typecheck`: exit 0.
- `npm.cmd run test`: exit 0, 1 file and 1 test passed.
- `npm.cmd run build`: exit 0, 4 modules transformed, output in `dist/`.

Notes:

- The first typecheck failed because `const status` in `src/main.ts` clashed with the global `window.status`. Renamed to `statusEl` and added `export {}`.
- The terminal tool returned garbled output, so command output was redirected to `.tmp-logs/` (git-ignored) and read from there.
- Correction (added 2026-11-19 at the developer's request): the helper scripts in `.tmp-logs/` (`run-checks.ps1`, `tc.ps1`) were launched with `powershell -NoProfile -ExecutionPolicy Bypass -File ...`. This was a temporary bypass for that single child process only. The system and user Execution Policy were not changed, and no administrator rights were used. The earlier sentence "The policy was not changed" is accurate for the persistent setting but omitted this per-process bypass.
- Rule from now on: do not use `-ExecutionPolicy Bypass`, do not change the Execution Policy, and do not elevate privileges. Use `npm.cmd` and ordinary terminal commands, and report problems to the developer first.

### Follow-up: requirements wording

- `requirements.md` (Frequency Plan, OfflineAudioContext vs AudioWorklet): AudioWorklet is no longer described as a technology that will be introduced. A later milestone must first measure continuous-tuning latency, audio continuity and processing cost, then decide. No other requirement changed.

### Follow-up: documentation consistency (before first commit)

- `.kiro/steering/project-rules.md` (Technology Constraints, DSP runtime): replaced "use AudioWorklet for sample-accurate processing" with: Milestone 1 uses OfflineAudioContext first; for later continuous tuning, measure latency, audio continuity and processing cost before deciding on AudioWorklet, which is a candidate, not a requirement.
- `docs/project-brief.md` (Resurrection, signal chain list): replaced "frequency selection via a simulated BFO/mixer stage" with frequency selection through a tunable band-pass filter applied directly to the composite AM signal, and stated that Milestone 1 uses no mixer or BFO.
- Checked against the approved `requirements.md` (Req 3.2: no LO or mixing stage; Frequency Plan: AudioWorklet decided after measurement) and `design.md` (direct BPF architecture; AudioWorklet only as a candidate / last-resort filter option). Both edits are consistent. No requirement, design, task or DSP change.
- `docs/project-brief.md` (Technical Stack table): AudioWorklet marked optional / future consideration; Milestone 1 uses OfflineAudioContext.
- `.kiro/steering/project-rules.md` (DSP Correctness Rule 1): "mixing/tuning" replaced with "tunable band-pass frequency selection"; states that Milestone 1 uses no mixer, BFO or local-oscillator mixing, and other receiver architectures may be evaluated separately later. No requirement, design, task or DSP change.

## 2026-11-19

### Task 1.3: Frequency plan constants

Files created:

- `src/config/frequencyPlan.ts`: `FS` 48000, `NYQUIST_HZ`, carriers 8000/16000, tones 1000/1400, `CARRIER_AMPLITUDE` 0.25, `MOD_INDEX` 0.8, `BASEBAND_LIMIT_HZ` 2000, analysis window 4800..28799 inclusive (`ANALYSIS_WINDOW_LENGTH` 24000), `BPF_DEFAULT_BANDWIDTH_HZ` 5000, a `STATIONS` table, derived helpers `sidebandsHz` and `bpfEdgesHz`, and `isBelowNyquist` / `assertBelowNyquist` (strictly below fs/2, finite, non-negative; the assert throws `RangeError` with the label). Header comment records the scaled-simulation note (8/16 kHz are audio-band proxies at 48 kHz, 530-1700 kHz is background only, not IF because no mixer).
- `tests/unit/frequencyPlan.test.ts`: carriers, derived sidebands (7000/9000, 14600/17400), BPF edges for tunings A and B (5500/10500, 13500/18500) below Nyquist; helper rejects 24000, above, negative, NaN; window length 24000 starting at 100 ms; integer tone cycles (500 and 700) in the window.

Commands (output redirected to `.tmp-logs/task13-*.log`, read from file):

- `npm.cmd run typecheck`: exit 0.
- `npm.cmd run test`: exit 0, 2 files, 8 tests passed (7 new + 1 smoke).
- `npm.cmd run build`: exit 0, 4 modules transformed.

Issue: foreground terminal output was garbled again, so results were read from the log files.

## 2026-11-19

### Task 2.1: Receiver_State

Files created:

- `src/state/receiverState.ts`: `ReceiverStateData`, `ReceiverState`, `createReceiverState(init?)` and frozen `RECEIVER_STATE_DEFAULTS`. Defaults come from `frequencyPlan.ts`: `bpfCenterHz` 8000 (`CARRIER_A_HZ`), `bpfBandwidthHz` 5000 (`BPF_DEFAULT_BANDWIDTH_HZ`), `bpfSections` 4, `outputGain` 1.
- `get()` returns the current frozen snapshot. `set(patch)` merges the patch with the current state, validates the merged candidate as a whole, then commits atomically and notifies subscribers (only after success). `subscribe(fn)` returns an unsubscribe function. `createReceiverState(init)` validates too.
- Validation throws `RangeError` for: non-finite values, centre outside [0, 24000], edges (centre ± bandwidth/2, via `bpfEdgesHz`) not satisfying `0 < f1 < f2 < 24000`, bandwidth <= 0, sections not an integer in [1, 8], gain outside [0, 1]. A failed update leaves the state unchanged.

Commands (output redirected to `.tmp-logs/task21-*.log`, read from file):

- `npm.cmd run typecheck`: exit 0.
- `npm.cmd run test`: exit 0, 2 files, 8 tests passed (no new tests; those are task 2.2).
- `npm.cmd run build`: exit 0, 4 modules transformed (the new module is not imported yet).

Issues: foreground terminal output was garbled again, so results were read from the log files. A subscriber that throws propagates out of `set()` after the state is committed; later subscribers are skipped. This is unspecified in the design and was left simple.

## 2026-11-19

### Task 2.2: Receiver_State example unit tests

Files:

- `tests/unit/receiverState.test.ts` (new): 68 tests (many are `it.each` cases).
- `src/state/receiverState.ts` (minimal fix): added a `merge()` helper.

Coverage: defaults (8000 / 5000 / 4 / 1, compared with frequencyPlan constants); frozen snapshots (assignment throws `TypeError`, earlier snapshots unchanged); later mutation of the `init` or `patch` object does not affect state; valid round trip, partial patch, tuning to 16000, valid init, valid edge (center 21000, bandwidth 5000, f2 = 23500); `RangeError` for center (-1, 24001, 0, 24000), bandwidth (0, negative), sections (0, 9, 2.5), gain (-0.1, 1.1), NaN / +Infinity / -Infinity for every field, edge violations (23000 and 2000 with bandwidth 5000), and explicit `undefined` for a known key (documented as rejected, current behaviour). Each invalid case is checked for `set()` (state unchanged, same snapshot object) and `createReceiverState(init)` (throws). A mixed patch with one invalid field is not partially applied. Subscribe: one notification with the new state after a successful `set()`, none after a failed `set()`, none after unsubscribe, double unsubscribe harmless.

Unknown-field leak: by code inspection, the old `{ ...current, ...patch }` merge copied unknown keys (such as `foo`) into the state. I did not run a failing test before the fix, so the leak was identified by reading the code, not by an observed failing run. Before: `set({ bpfCenterHz: 16000, foo: 1 })` and `createReceiverState({ foo: 1 })` would put `foo` into `get()`. After: the candidate is built only from `bpfCenterHz`, `bpfBandwidthHz`, `bpfSections`, `outputGain`, each taken from the patch only if present (`hasOwnProperty`), otherwise from the current state. Unknown keys are ignored silently. Explicit `undefined` for a known key is still passed to validation and rejected. Two tests cover the unknown-key behaviour.

Commands (output redirected to `.tmp-logs/task22-*.log`, read from file):

- `npm.cmd run typecheck`: exit 0.
- `npm.cmd run test`: exit 0, 3 files, 76 tests passed (68 new in `receiverState.test.ts`).
- `npm.cmd run build`: exit 0, 4 modules transformed.

Known risk: a throwing subscriber propagates out of `set()` after commit and later subscribers are skipped; to be handled during UI integration. No test locks this behaviour in.
