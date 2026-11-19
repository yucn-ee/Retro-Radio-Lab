# Handoff

## Current state

- Spec `am-receiver-prototype`: tasks 1.x, 2.x, 3.x, 4.x, 5.1, 5.2 and 5.3 done; 5.3 browser check run by the developer in Chrome 157 on Windows: PASS (sampleRate 48000, length 48000, 1 channel, peak 0.7613749504089355, all finite); `src/audio/synthesis.ts` (StationConfig, validateStation, buildStationGraph, renderSynthesis, defaultStations) has now rendered in a real browser; `renderSynthesis` is `async`, so all errors are rejected Promises; `tests/unit/synthesis.test.ts` has 57 tests (config validation plus stub graph wiring) (the tasks.md checkboxes are left to the orchestrator); `src/audio/offline.ts` holds StageError, ConfigError, assertFinite and renderOffline (injectable context factory); `tests/unit/offline.test.ts` has 27 Node stub tests. Vite + TypeScript (strict) + Vitest scaffold works; `src/config/frequencyPlan.ts` holds the frequency plan; `src/state/receiverState.ts` holds Receiver_State; `src/dsp/sos.ts` holds the SOS designs (bandpass, low-pass, high-pass) and `sosResponse`; `tests/unit/receiverState.test.ts` has 68 example tests; `tests/unit/sos.test.ts` has 14 tests (closed-form and Jury-stability independent checks).
- Last results (after 5.3 code): typecheck exit 0; test exit 0 (7 files, 178 tests); build exit 0 (8 modules).
- Installed: vite 8.3.8, typescript 5.9.3, vitest 5.1.1. `npm.cmd install` is already done.

## Git state

- Branch `feat/am-receiver-m1`, origin `https://github.com/yucn-ee/rrl.git`. Last pushed commit 95d924e (HEAD). Task 5.3 changes are uncommitted (modified `index.html`, `src/main.ts`, development-log.md, handoff.md, tasks.md, tasks.meta.json; new `src/verify/synthesisCheck.ts`, `tests/unit/synthesisCheck.test.ts`). The developer commits and pushes; the agent does not.

## How to run

Run from the project root. Use `npm.cmd`, not `npm`.

- Dev server (the developer starts it manually): `npm.cmd run dev`
- Tests: `npm.cmd run test`
- Type check: `npm.cmd run typecheck`
- Build: `npm.cmd run build`

## Environment notes

- PowerShell Execution Policy blocks `npm.ps1`; use `npm.cmd`. Policy is unchanged.
- Do not use `-ExecutionPolicy Bypass`, change the Execution Policy, or elevate privileges. Report terminal problems to the developer first.
- Foreground terminal output can be garbled; redirect to `.tmp-logs/*.log` and read the file (include the exit code). `console.log` inside vitest is not shown in the log; write to a file instead.
- Not installed: Playwright, fast-check, Python packages, `@types/node` (tests cannot import `node:fs` under typecheck).
- `.tmp-logs/` holds temporary command logs and is git-ignored.

## Still to verify

- Carrier and sideband positions are unverified until the FFT check in task 10.1. Task 5.3 checked only length, sample rate, channel count, peak bound and finite samples of the real browser render.
- Receiver chain (BPF, envelope detector), demodulation quality and adjacent-channel rejection are not built or verified yet (tasks 6 and 10).
- Task 10: browser `IIRFilterNode.getFrequencyResponse` versus the analytic `sosResponse`, and float32 effects between nodes. All filter values so far are TypeScript analytic (double precision).

## Next task

- 6.1 BPF graph in `src/audio/receiver.ts` (not started). Wait for the developer's go-ahead.

## Open items / risks

- Receiver_State: a subscriber that throws propagates out of `set()` after the state is committed, and later subscribers are skipped. Handle during UI integration. Not covered by a test on purpose.

