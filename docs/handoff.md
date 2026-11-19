# Handoff

## Current state

- Spec `am-receiver-prototype`: tasks 1.x, 2.x and 3.x done (3.2 tests written; the tasks.md checkbox is left to the orchestrator). Vite + TypeScript (strict) + Vitest scaffold works; `src/config/frequencyPlan.ts` holds the frequency plan; `src/state/receiverState.ts` holds Receiver_State; `src/dsp/sos.ts` holds the SOS designs (bandpass, low-pass, high-pass) and `sosResponse`; `tests/unit/receiverState.test.ts` has 68 example tests; `tests/unit/sos.test.ts` has 14 tests (closed-form and Jury-stability independent checks).
- Last results: typecheck exit 0; test exit 0 (4 files, 90 tests); build exit 0.
- Installed: vite 8.3.8, typescript 5.9.3, vitest 5.1.1. `npm.cmd install` is already done.

## Git state

- Branch `feat/am-receiver-m1`, origin `https://github.com/yucn-ee/rrl.git`. Last pushed commit 78f85b1. Task 3.1 and 3.2 changes are uncommitted (`git status --short`: modified tasks.md, tasks.meta.json, development-log.md, handoff.md; untracked `src/dsp/`, `tests/unit/sos.test.ts`). The developer commits and pushes; the agent does not.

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

- Task 10: browser `IIRFilterNode.getFrequencyResponse` versus the analytic `sosResponse`, and float32 effects between nodes. All filter values so far are TypeScript analytic (double precision).

## Next task

- 4.1 Implement `src/audio/offline.ts`. Not started.

## Open items / risks

- Receiver_State: a subscriber that throws propagates out of `set()` after the state is committed, and later subscribers are skipped. Handle during UI integration. Not covered by a test on purpose.
