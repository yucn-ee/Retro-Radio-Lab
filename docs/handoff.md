# Handoff

## Current state

- Spec `am-receiver-prototype`: tasks 1.1, 1.2, 1.3, 2.1 and 2.2 done. Vite + TypeScript (strict) + Vitest scaffold works; `src/config/frequencyPlan.ts` holds the frequency plan constants and Nyquist helpers; `src/state/receiverState.ts` holds Receiver_State (validated, frozen snapshots, subscribe, unknown patch keys ignored); `tests/unit/receiverState.test.ts` has 68 example tests.
- Last results: typecheck exit 0; test exit 0 (3 files, 76 tests); build exit 0.
- Installed: vite 8.3.8, typescript 5.9.3, vitest 5.1.1. `npm.cmd install` is already done.

## Git state

- Repo is on branch `feat/am-receiver-m1`, origin `https://github.com/yucn-ee/rrl.git`. The branch had 1 local commit (036f666) not yet pushed at the last check. Task 2.1 and 2.2 changes are uncommitted. The developer commits and pushes; the agent does not.

## How to run

Run from the project root. Use `npm.cmd`, not `npm`.

- Dev server (the developer starts it manually): `npm.cmd run dev`
- Tests: `npm.cmd run test`
- Type check: `npm.cmd run typecheck`
- Build: `npm.cmd run build`

## Environment notes

- PowerShell Execution Policy blocks `npm.ps1`; use `npm.cmd`. Policy is unchanged.
- Do not use `-ExecutionPolicy Bypass`, change the Execution Policy, or elevate privileges. Report terminal problems to the developer first.
- Foreground terminal output can be garbled; redirect to `.tmp-logs/*.log` and read the file (include the exit code).
- Not installed: Playwright, fast-check, Python packages.
- `.tmp-logs/` holds temporary command logs and is git-ignored.

## Next task

- 3.1 Implement `src/dsp/sos.ts`. Not started.

## Open items / risks

- Receiver_State: a subscriber that throws propagates out of `set()` after the state is committed, and later subscribers are skipped. Handle during UI integration. Not covered by a test on purpose.
