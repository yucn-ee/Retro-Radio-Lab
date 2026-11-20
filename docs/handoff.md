# Handoff

## Current state

- Spec `am-receiver-prototype`: tasks 1.x to 5.x and 6.1 are done. Also done, developed by Codex and merged via GitHub PRs #1-#3: 9.1 (FFT/DFT), 12.1 (spectrum view module and unit tests; no browser visual check yet), 13.2 (listening log template). Next core receiver task: 6.2 (not started).
- Task 6.1 browser check run by the developer in Chrome 157 on Windows, real `OfflineAudioContext`: PASS. BPF check (tuned A, 8000 Hz, 5000 Hz, 4 sections): sampleRate 48000, length 48000, 1 channel, peak 0.45458903908729553, peakRatio 0.5970632982384502 (informational, not ACR), all finite. Synthesis check re-run: PASS, peak 0.7613749504089355.
- Task 5.3 browser check (Chrome 157, Windows): PASS, sampleRate 48000, length 48000, 1 channel, peak 0.7613749504089355, all finite.
- Modules:
  - `src/config/frequencyPlan.ts`: frequency plan constants and Nyquist helpers.
  - `src/state/receiverState.ts`: Receiver_State (single source of truth).
  - `src/dsp/sos.ts`: Butterworth band-pass, low-pass, high-pass SOS designs and analytic `sosResponse`.
  - `src/audio/offline.ts`: StageError, ConfigError, assertFinite, renderOffline (48 kHz fixed, injectable context factory).
  - `src/audio/synthesis.ts`: StationConfig, validateStation, buildStationGraph, renderSynthesis (async), defaultStations.
  - `src/audio/receiver.ts`: bpfSosFor, buildBandpassChain (one IIRFilterNode per SOS row, in series), renderBandpass.
  - `src/verify/synthesisCheck.ts`, `src/verify/bpfCheck.ts`: pure checks used by the page buttons.
  - `src/dsp/fft.ts` (`fftHann`), `src/dsp/dft.ts` (`dftBins`): Task 9.1, by Codex.
  - `src/ui/spectrumView.ts`: Task 12.1, by Codex; not imported by the page yet (12.2).
  - `docs/m1-listening-log.md`: Task 13.2 template, by Codex.
  - `src/main.ts`, `index.html`: temporary page with "Synthesis check" and "BPF check (tuned A)" buttons.
- Last automated results (after merging PRs #1-#3, HEAD 25c9ce2): typecheck exit 0; test exit 0 (11 files, 203 tests); build exit 0 (12 modules).
- Installed: vite 8.3.8, typescript 5.9.3, vitest 5.1.1. `npm.cmd install` is already done.

## Git state

- Branch `feat/am-receiver-m1`, origin `https://github.com/yucn-ee/rrl.git`. HEAD 25c9ce2 (merge of PR #3), in sync with origin. Uncommitted after this step: tasks.md, tasks.meta.json, development-log.md, handoff.md (status and docs for 9.1, 12.1, 13.2). The developer commits and pushes; the agent does not.
- Collaboration: Codex works on `codex/*` branches and opens PRs into `feat/am-receiver-m1`; the developer merges.

## How to run

Run from the project root. Use `npm.cmd`, not `npm`.

- Dev server (the developer starts it manually): `npm.cmd run dev`, open the printed URL, open the browser console, click "Synthesis check" or "BPF check (tuned A)". Each logs a summary object, then PASS, FAIL with reasons, or ERROR.
- Tests: `npm.cmd run test`
- Type check: `npm.cmd run typecheck`
- Build: `npm.cmd run build`

## Environment notes

- PowerShell Execution Policy blocks `npm.ps1`; use `npm.cmd`. Policy is unchanged.
- Do not use `-ExecutionPolicy Bypass`, change the Execution Policy, or elevate privileges. Report terminal problems to the developer first.
- Foreground terminal output can be garbled; redirect to `.tmp-logs/*.log` and read the file (include the exit code). `console.log` inside vitest is not shown in the default log; use `--reporter=verbose` if values must be seen. Tests cannot write files with `node:fs` (no `@types/node`).
- Not installed: Playwright, fast-check, Python packages, `@types/node`.
- `.tmp-logs/` holds temporary command logs and is git-ignored.

## Still to verify

- ACR and the real browser frequency response of the IIRFilterNode chain: task 10.3 (steady-state tone renders, compared with `getFrequencyResponse` and the analytic `sosResponse`). The 43.5 dB figure is still a TypeScript analytic value. The 6.1 peakRatio is not ACR.
- Carrier and sideband positions: FFT check in task 10.1.
- Spectrum view (12.1): no browser visual check yet; done in 12.2 by the developer.
- Envelope detector, taps and normalisation (6.2, 6.3), demodulation quality (10.2), DIR (10.3).
- float32 effects between nodes versus the double-precision analytic model.

## Next task

- 6.2 Envelope detector graph and taps in `src/audio/receiver.ts` (not started). Wait for the developer's go-ahead.

## Open items / risks

- Receiver_State: a subscriber that throws propagates out of `set()` after the state is committed, and later subscribers are skipped. Handle during UI integration. Not covered by a test on purpose.