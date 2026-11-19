# Handoff

## Current state

- Spec `am-receiver-prototype`: tasks 1.1 and 1.2 done. Vite + TypeScript (strict) + Vitest scaffold works.
- Installed: vite 8.3.8, typescript 5.9.3, vitest 5.1.1. `npm.cmd install` is already done.

## How to run

Run from the project root. Use `npm.cmd`, not `npm`.

- Dev server (the developer starts it manually): `npm.cmd run dev`
- Tests: `npm.cmd run test`
- Type check: `npm.cmd run typecheck`
- Build: `npm.cmd run build`

## Environment notes

- PowerShell Execution Policy blocks `npm.ps1`; use `npm.cmd`. Policy is unchanged.
- Do not use `-ExecutionPolicy Bypass`, change the Execution Policy, or elevate privileges. Task 1.2 helper scripts used a one-off per-process bypass; see `docs/development-log.md`. Report terminal problems to the developer first.
- Not installed: Playwright, fast-check, Python packages.
- `.tmp-logs/` holds temporary command logs and is git-ignored.

## Next task

- 1.3 Frequency plan constants (`src/config/frequencyPlan.ts` and `tests/unit/frequencyPlan.test.ts`). Not started.

## Open items

- No git repository yet. The developer will create the GitHub repository and make the first commit. The agent does not commit or push.
- requirements.md AudioWorklet wording: resolved. AudioWorklet is a candidate to be decided after measuring continuous tuning in a later milestone.
