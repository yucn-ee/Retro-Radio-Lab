# Handoff

## Current state

- Spec `am-receiver-prototype`: tasks 1.1, 1.2 and 1.3 done. Vite + TypeScript (strict) + Vitest scaffold works; `src/config/frequencyPlan.ts` holds the frequency plan constants and Nyquist helpers.
- Installed: vite 8.3.8, typescript 5.9.3, vitest 5.1.1. `npm.cmd install` is already done.

## Git state

- Repo is on `main`, origin `https://github.com/yucn-ee/rrl.git`. Changes from task 1.3 are uncommitted. The developer commits and pushes; the agent does not.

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

- 2.1 Implement `src/state/receiverState.ts`. Not started.

## Open items

- None.
