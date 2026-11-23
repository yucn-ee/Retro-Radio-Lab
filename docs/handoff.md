# Handoff

## Current state

- Task 7.1 is done. Browser run by the developer in Chrome 157 on Windows: both Play buttons produced sound with no playback errors. A: audioBufferSampleRate 48000, audioContextSampleRate 48000, expectedMs 1000, measuredMs 1014, outputGain 1. B: audioBufferSampleRate 48000, audioContextSampleRate 48000, expectedMs 1000, measuredMs 991.1000000238419, outputGain 1.
- Task 7.2 is done (Task 7 complete). Developer listening in Chrome 157: tuned A gives a steady single pure tone; tuned B a steady single pure tone, clearly higher than A; no other-station tone, hum or noise heard; both about 1 s. This is subjective only, not a frequency measurement: the actual audio frequency and distortion are not yet measured (Task 10).
- Spec `am-receiver-prototype`: tasks 1.x to 7.x (7.1, 7.2) and the Task 8 checkpoint are done. Also done, developed by Codex and merged via GitHub PRs #1-#3: 9.1 (FFT/DFT), 12.1 (spectrum view module and unit tests; no browser visual check yet), 13.2 (listening log template).
- Task 6.2 browser check run by the developer in Chrome 157 on Windows, real `OfflineAudioContext`: PASS. Taps (tuned A): BPF peak 0.45458903908729553, min -0.4428504407405853; rectifier peak 0.45458900928497314, min 0, mean 0.16038973321020603; LPF peak 0.3081882894039154, mean 0.16038346053980923; HPF peak 0.29762428998947144, mean 0.000010645269758247385; lpfMeanSteady 0.16040316102069077; hpfMeanSteady -1.5778084397660912e-7; all finite.
- Task 6.3 browser check run by the developer in Chrome 157 on Windows, real `OfflineAudioContext`: PASS. Normalised output: steadyPeak 0.7079457640647888 (steadyPeakDbfs -3.0000002493010487), fadePeak 0.707862138748169 (-3.001026321087355 dBFS), gain 5.555075822248091; all taps finite. The gain uses the steady-state HPF peak (samples 4800 to end, about 0.12744), not the whole-buffer HPF peak 0.2976, which lies in the start-up transient.
- Core Test 1, 2 and 3 have each passed as separate Chrome runs (Chrome 157, Windows). Tasks 10.1, 10.2 and 10.3 stay in progress until their results are combined in the m1-report JSON (Task 10.4). Limits: Core Test 2 is noiseless and single-station; DIR is a noiseless simulation result; none of this predicts real hardware. Task 7.2 listening is subjective only.
- Task 6.1 browser check run by the developer in Chrome 157 on Windows, real `OfflineAudioContext`: PASS. BPF check (tuned A, 8000 Hz, 5000 Hz, 4 sections): sampleRate 48000, length 48000, 1 channel, peak 0.45458903908729553, peakRatio 0.5970632982384502 (informational, not ACR), all finite. Synthesis check re-run: PASS, peak 0.7613749504089355.
- Task 5.3 browser check (Chrome 157, Windows): PASS, sampleRate 48000, length 48000, 1 channel, peak 0.7613749504089355, all finite.
- Modules:
  - `src/config/frequencyPlan.ts`: frequency plan constants and Nyquist helpers.
  - `src/state/receiverState.ts`: Receiver_State (single source of truth).
  - `src/dsp/sos.ts`: Butterworth band-pass, low-pass, high-pass SOS designs and analytic `sosResponse`.
  - `src/audio/offline.ts`: StageError, ConfigError, assertFinite, renderOffline (48 kHz fixed, injectable context factory).
  - `src/audio/synthesis.ts`: StationConfig, validateStation, buildStationGraph, renderSynthesis (async), defaultStations.
  - `src/audio/receiver.ts`: normalizeDetectorOutput (6.3: -3 dBFS steady peak, raised-cosine 100 ms fade-in, no limiter), bpfSosFor, buildSosChain / buildBandpassChain (one IIRFilterNode per SOS row, in series), renderBandpass, renderReceiver (BPF -> WaveShaper rectifier -> LPF -> HPF, four taps through a ChannelMergerNode(4)).
  - `src/verify/synthesisCheck.ts`, `src/verify/bpfCheck.ts`, `src/verify/receiverCheck.ts`: pure checks used by the page buttons.
  - `src/dsp/fft.ts` (`fftHann`), `src/dsp/dft.ts` (`dftBins`): Task 9.1, by Codex.
  - `src/verify/metrics.ts`: Tasks 9.2 and 9.3. Exports `measureSinad`, `measureThd`, `measureNre`, `measureDir`, `dirFromPowers`, `measureAcr` (async, 1 s tone renders through the BPF), `toneAmplitude`, `acrFromAmplitudes`, `classifySelectivity`, `classifyOverall`, `MetricStatus`. Coherent rectangular analysis over samples 4800..28799. Unit and stub tested only; not yet applied to receiver output (Tasks 10.2, 10.3).
  - `src/ui/spectrumView.ts`: Task 12.1, by Codex; not imported by the page yet (12.2).
  - `docs/m1-listening-log.md`: Task 13.2 template, by Codex.
  - `src/audio/player.ts`: Task 7.1. `createPlayer` (lazy live AudioContext without sampleRate option, resume when suspended, source -> GainNode(outputGain) -> destination, rejects with `PlaybackBusyError` while busy, logs `[playback] start` / `[playback] ended`), `toPlaybackBuffer` (48 kHz mono, no resampler).
  - `src/verify/coreTests.ts`: Task 10.1. `MetricResult` and `CoreTestReport` types (full design shape), `coreTest1(rf)` (Hann FFT N = 16384 of samples 4800..21183, six peaks, parabolic interpolation, PASS only if all six pass) and pure `coreTest1FromSpectrum`. Task 10.2 adds `evaluateRecovery`, `sidebandAsymmetry`, `assembleCoreTest2` and async `runCoreTest2` (Station-A-only gated recovery test plus Station-B-only diagnostic on the real receiver output). Task 10.3 adds `passbandFromResponse`, `combineSectionResponses`, `browserBpfResponseDb`, `assemblePassbandTuning`, `evaluateSelectivity` and async `runCoreTest3` (injectable render options, response context and pipeline steps). `runCoreTests` and the m1-report object come in 10.4.
  - `src/main.ts`, `index.html`: temporary page with "Synthesis check", "BPF check (tuned A)", "Receiver taps check (tuned A)", "Play tuned A", "Play tuned B", "Core Test 1 (carrier and sidebands)", "Core Test 2 (recovery quality)" and "Core Test 3 (passband, ACR, DIR)" buttons.
- Tasks 9.2 and 9.3 are done (Task 9 complete): SINAD, THD, NRE, DIR, ACR and classification in `src/verify/metrics.ts`.
- Task 10.1 code and Chrome check have both passed (Chrome 157, Windows, real `OfflineAudioContext`): status PASS, reasons []. Measured peaks: 7000.045535 Hz / -19.847034 dBFS, 7999.954900 Hz / -11.888366 dBFS, 9000.000290 Hz / -20.000005 dBFS, 14600.015423 Hz / -19.713930 dBFS, 16000.045796 Hz / -11.888151 dBFS, 17400.041132 Hz / -19.943079 dBFS. All 12 MetricResults PASS; largest frequency error about 0.0458 Hz. No DSP code needs to change. Task 10.1 stays unchecked in tasks.md until its result appears in the m1-report JSON (Task 10.4).
- Task 10.2 code, unit tests and Chrome check have all passed (Chrome 157, Windows, real `OfflineAudioContext`): status PASS, reasons [], investigate [], stationBInvestigate []. Station A: SINAD 85.91331211559043 dB, NRE 0.012069046045825399 %, THD 0.000022358074380134093 %, dominant 1000 Hz, delay 0.32751293097196654 ms. Station B diagnostic: SINAD 80.81666959758459 dB, NRE 0.017529631716496796 %, THD 0.000013353709697054456 % (2800 Hz harmonic, informational), delay 0.3406323411708597 ms, dominant 1400 Hz, LSB gain -0.07926381830715154 dB, USB gain -0.01039943416639424 dB, asymmetry +0.0688643841407573 dB (expected +0.069). Conditions: noiseless, Station-A-only and Station-B-only renders; not a multi-station interference result (that is DIR, Task 10.3). No DSP code needs to change. 10.2 stays in progress until its results are in the m1-report JSON (10.4). Design summary: Station A is gated (SINAD >= 30 dB, NRE <= 5 %, THD <= 5 %, dominant frequency 1000 Hz; delay reported). Station B is a diagnostic only (all REPORT; THD uses the 2800 Hz harmonic, outside the 20-2500 Hz SINAD band; LSB/USB gain asymmetry at 14.6/17.4 kHz reported).
- Task 10.3 code and Chrome check have passed (Chrome 157, Windows, real `OfflineAudioContext`): status PASS, acrOverall PASS, dirOverall PASS, reasons [], goalNotMet [], investigate []. ACR A 43.49544063582379 dB, B 43.49543604276836 dB (analytic 43.4954375073206 dB). DIR A (0,0) 126.10594732809216, (0,pi/2) 126.0168274797767, (0.7,2.1) 140.04676037918517, (1.3,0.4) 59.335360053736764 dB, worst 59.335360053736764 dB; DIR B 121.47938191432877, 125.15565506296798, 121.67714147243504, 129.54317746991558 dB, worst 121.47938191432877 dB. Passband A 5499.999858510914-10500.000074201525 Hz (width 5000.000215690611 Hz, ripple 0.8151342998335226 dB, maxAbsDiffDb 6.76e-6); B 13500.000191262796-18500.000383959537 Hz (width 5000.000192696742 Hz, ripple 0.8151378238868467 dB, maxAbsDiffDb 1.53e-5); status REPORT, no investigate. All ACR and DIR values exceed the 40 dB design goal. The very high DIR values are likely near the simulation measurement floor and say nothing about real hardware.
- Last automated results (Task 10.3 code): typecheck exit 0; test exit 0 (19 files, 320 tests); build exit 0 (18 modules).
- Installed: vite 8.3.8, typescript 5.9.3, vitest 5.1.1. `npm.cmd install` is already done.

## Git state

- Branch `feat/am-receiver-m1`, origin `https://github.com/yucn-ee/rrl.git`. Last pushed commit is 60a8018. The Task 10.3 changes (`src/verify/coreTests.ts`, `tests/unit/coreTest3.test.ts`, `src/main.ts`, `index.html`, docs including the Chrome result, tasks.md, tasks.meta.json) are uncommitted.
- `stash@{0}` ("Save Kiro work before Codex preview") still exists: it was restored with `git stash apply`, not `pop`. The developer decides whether to drop it. The developer commits and pushes; the agent does not.
- The remote branch `codex/game-prototype` exists and is not merged; do not fetch, merge or check it out without the developer's approval.
- Collaboration: Codex works on `codex/*` branches and opens PRs into `feat/am-receiver-m1`; the developer merges.

## How to run

Run from the project root. Use `npm.cmd`, not `npm`.

- Dev server (the developer starts it manually): `npm.cmd run dev`, open the printed URL, open the browser console, click "Synthesis check", "BPF check (tuned A)" or "Receiver taps check (tuned A)". Each logs a summary object, then PASS, FAIL with reasons, or ERROR. The receiver check logs `[receiver-check]` (per-tap peak/min/max/mean/finite, `tapPeaks` linear and dBFS, `normalized` {steadyPeak, steadyPeakDbfs, fadePeak, fadePeakDbfs, gain}, informational `lpfMeanSteady` and `hpfMeanSteady`, BPF settings, userAgent), then `[receiver-check] PASS`, `[receiver-check] FAIL` with reasons, or `[receiver-check] ERROR`.
- Core Test 1: click "Core Test 1 (carrier and sidebands)". The console shows `[core-test-1]` (peaks: two MetricResults per frequency; details: expectedHz, measuredHz, offsetHz, levelDbfs, expectedLevelDbfs, pass, reasons; status; userAgent), then `[core-test-1] PASS`, `[core-test-1] FAIL` with reasons, or `[core-test-1] ERROR`. Expect measured frequencies within about 1 Hz of 7000, 8000, 9000, 14600, 16000, 17400, carrier levels near -12.04 dBFS and sidebands near -20.0 dBFS (report-only).
- Core Test 2: click "Core Test 2 (recovery quality)". The console shows `[core-test-2]` (Station A gated metrics, Station B diagnostic, asymmetry, investigate flags, userAgent), then `[core-test-2] PASS`, `[core-test-2] FAIL` with reasons, or `[core-test-2] ERROR`. No audio is played.
- Core Test 3: click "Core Test 3 (passband, ACR, DIR)". About 18 offline renders; the page shows "Running…" and may take a few seconds. The console shows `[core-test-3]` with `{ passband, coreTest3, userAgent }`, then `[core-test-3] PASS`, `[core-test-3] PASS (design goal not met)`, `[core-test-3] FAIL` with reasons, or `[core-test-3] ERROR`. No audio is played. Report: `coreTest3.status`, `acrOverall`, `dirOverall`, `reasons`, `goalNotMet`, `investigate`; `acrA.value`, `acrB.value` (and their `expectedDb`); all four `dirA[*].value` and `dirB[*].value`; `dirWorstA.value`, `dirWorstB.value`; for each `passband.tunings[*]`: lowHz, highHz, widthHz, rippleDb, centerGainDb, maxAbsDiffDb and the `analytic` values; userAgent. Copy the full JSON from the page if possible.
- Playback: with the dev server running, click "Play tuned A" or "Play tuned B" (a click is needed for the browser to allow audio). The console shows `[playback] start` (audioBufferSampleRate 48000, audioContextSampleRate = device rate, durationExpectedMs) and `[playback] ended` (expectedMs, measuredMs). The page shows the same result JSON, or the error.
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

- Core Test 3 has passed in Chrome. DIR values of 120-140 dB are likely near the numerical floor of the noiseless float32 simulation; they do not predict real hardware, channel noise or real broadcast interference. ACR (43.5 dB) remains the binding selectivity figure.
- Carrier and sideband positions: verified in Chrome (10.1 PASS). Remaining for 10.1: inclusion in the m1-report JSON (10.4).
- Spectrum view (12.1): no browser visual check yet; done in 12.2 by the developer.
- Actual audio frequency and distortion of the demodulated tones (Task 10); 7.2 confirmed by ear only that A and B are steady tones and B is higher. Native sample-rate conversion for a device rate other than 48000 Hz has not been exercised (this device ran at 48000 Hz).
- Recovery quality under multi-station interference: DIR (10.3 Chrome run pending). The 10.2 SINAD/NRE/THD results are single-station, noiseless only. The 6.2 browser check only confirmed finite taps, BPF peak < 1, non-negative rectifier output and DC removal by the HPF.
- float32 effects between nodes versus the double-precision analytic model.

## Next task

- Core Test 3 Chrome run is done (PASS).
- Then 10.4 (runCoreTests, reproducibility, m1-report). Wait for the developer's go-ahead.

## Open items / risks
- Spec wording (open, for the developer): Requirement 2.6 and task 10.1 say "all five peak checks", but criteria 2.2-2.5 list six frequencies (8000, 7000, 9000, 16000, 14600, 17400 Hz). Core Test 1 checks and gates on all six. requirements.md and tasks.md are not edited.

- Receiver_State: a subscriber that throws propagates out of `set()` after the state is committed, and later subscribers are skipped. Handle during UI integration. Not covered by a test on purpose.