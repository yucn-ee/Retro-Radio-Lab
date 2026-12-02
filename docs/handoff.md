# Handoff

## Current: final player experience revision

`codex/final-experience-overhaul` builds on `0e3c6e7`. See
[the revision record](ui/final-experience-overhaul.md) and integration contract §0g.
The historical Storm memory now precedes a fresh C epoch; genuine B–E, D/E Begin/Continue,
calibration rechecks and receiver DSP remain required and unchanged. Basic repair notes and
private photos have separate availability. Session BGM, actual nightly playback, fixed-gain
speech comparisons and explicit final reading replace the prior ownership/pacing problems.

Formal assets/captions/builds remain ignored and private. Existing Windows runtime assets can
be retained in place while switching code branches; see the record's safe update instructions.
No main merge, deployment, new art, voice recording, evaluator or task.

## Previous: local final-media release candidate

`integration/rrl-release-candidate` now supports the supplied six paintings, four voice inputs,
Forget Me Not and six edited SFX through the existing formal host. See
[the release-candidate record](ui/release-candidate.md) for exact local paths, actual durations,
source classes, ASR-caption limitations, initial mix and browser evidence. §0f records the binding.
Receiver/Director algorithms, thresholds, task gates and frozen art/layout remain unchanged.

**All 17 assets lack confirmed redistribution permissions.** Binary inputs/derivatives, generated
captions, source records, screenshots and the built bundle stay local/ignored. Source-only Git
changes do not make the formal media available on GitHub. No deployment. Human transcript/cut,
subjective mix and physical-device acceptance remain separate from automated Chromium QA.

## Previous verified base: Phase 3 final gameplay integration — 2026-12-01

Branch `integration/rrl-final-gameplay` combines Kiro Phase 1/2 `2893667` with UI polish `7e080f5`. Open `/game.html`. All eleven Phase 1 and seven Phase 2 handoff bindings are implemented; see [the final integration record](ui/final-gameplay-integration.md) for the item-by-item map, verification, sources, conflict handling and remaining formal media slots. §0d and §5c remain the formal rules; §0e records this binding.

The real Core supplies task epochs, B–E results and measurements; the Director supplies task steps, controls and Continue. D/E require Begin calibration then Continue, readers/illustrations pause progress, hidden time is excluded, and transcript completion cancels pending playback preparation. There is no fallback epoch in production, fake PASS, Task A, parameter auto-calibration or clean-source broadcast playback. Phase 2 tasks 13.6/13.7 stay deferred.

All prior handoff and Kiro notes below are historical; “not wired/not verified” statements are superseded only to the extent covered by the final acceptance record. Formal story paintings and speech/music/effects remain for the next media round. No main merge or deployment.


## Playable MVP — 2026-11-30

`integration/rrl-playable-mvp` integrates notebook/UI `fd03326` with Receiver Core, Final Broadcast and Story Director `524eb218`. Open `/game.html` after `npm run dev`. Seven beats and real B–E gates, six replaceable story illustrations, eleven unlocked notebook lessons, shared state/audio and replay are connected. Task A and loop antenna remain absent. Formal story art/voices are pending; captions/placeholders and clearly labelled Core test speech allow acceptance of the flow.

See [the current MVP handoff](ui/playable-mvp-handoff.md) for source commits, semantic merge decisions, actual Chromium walks/measurements, Chrome 35 s render/memory figures, reproduction scripts, missing filenames and known limits. The sections below preserve the historical Milestone 1 handoff and do not replace §0b/§0c of the latest integration contract. No main merge or deployment was performed.

## Milestone 1 final handoff (AM receiver technical prototype)

Milestone 1 is complete (Tasks 1-14, 2026-11-23). Task 15 is optional later hardening and not started.

### Verified DSP features and evidence

- Two genuine DSB-LC AM stations built from Web Audio nodes in an `OfflineAudioContext` at 48 kHz: A = 8000 Hz carrier with a 1000 Hz tone, B = 16000 Hz carrier with a 1400 Hz tone, A_c 0.25, m 0.8.
- Station selection by a tunable 4-section (8th-order) Butterworth band-pass applied directly to the composite signal (no mixer, BFO or LO).
- Envelope detector: WaveShaper full-wave rectifier, 2500 Hz 4th-order low-pass, 20 Hz 2nd-order DC block, then -3 dBFS normalisation with a 100 ms raised-cosine fade-in.
- Playback through a live `AudioContext` (no custom resampler); speech pre-filter (Render P) and speech AM run.
- Evidence:
  - Formal report `docs/m1-report-2026-11-23.json` (Chrome 157, Windows): overall PASS. Core Test 1: six spectral peaks within 0.046 Hz. Core Test 2: SINAD 85.9 dB, NRE 0.012 %, THD 0.00002 %. Core Test 3: ACR 43.5 dB for both tunings, worst DIR 59.3 dB (A) and 121.5 dB (B). Passband 5500-10500 / 13500-18500 Hz, ripple 0.815 dB. Reproducibility bit-identical over 240000 samples.
  - Listening log `docs/m1-listening-log.md`: tuned-A speech intelligible, subjective PASS.
  - Automated: typecheck, 356 unit tests (22 files) and build pass.

### Main modules and integration interfaces

- `src/config/frequencyPlan.ts`: plan constants (`FS`, carriers, tones, `MOD_INDEX`, `CARRIER_AMPLITUDE`, analysis window) and Nyquist helpers.
- `src/state/receiverState.ts`: `createReceiverState(init?)` returns `{ get, set, subscribe }`, the single source of truth for `bpfCenterHz`, `bpfBandwidthHz`, `bpfSections` and `outputGain`; `set` validates and throws `RangeError`. The Vintage and SDR views should both read this object.
- `src/audio/synthesis.ts`: `defaultStations(overrides?)`, `renderSynthesis(stations, lengthSamples)` (async; carrier phase and buffer modulators supported).
- `src/audio/receiver.ts`: `renderReceiver(rf, state)` returns taps `{ bpf, rectifier, lpf, hpf }`; `normalizeDetectorOutput(hpf, fs)`; `bpfSosFor(state)`; `renderBandpass`.
- `src/audio/player.ts`: `createPlayer()` with `play(buffer, outputGain, label)` (rejects with `PlaybackBusyError` while busy); `toPlaybackBuffer(samples)`.
- `src/audio/speech.ts`: `loadSpeechClip`, `renderSpeechPrefilter`, `runSpeechRun(modulator, "A" | "B")`.
- `src/ui/spectrumView.ts`: `drawSpectrum(ctx, compositeRf, state)` and pure helpers for the SDR view.
- `src/verify/metrics.ts`, `src/verify/coreTests.ts`: metrics and `runCoreTests(state)` producing the m1-report (use it as a regression check after future DSP changes).
- `src/audio/offline.ts`: `renderOffline`, `StageError`, `ConfigError`, `assertFinite`.

### Limits of the 48 kHz scaled frequency model

- Carriers at 8 and 16 kHz are audio-band proxies for real AM; the 530-1700 kHz band is background reference only.
- The baseband is limited to 0-2000 Hz and speech is pre-filtered at 1700 Hz, so voice sounds muffled by design.
- The exact rectifier behaviour relies on carriers at fs/6 and fs/3. Arbitrary tuning frequencies (a continuous dial) will alias rectifier harmonics; this is not yet measured.
- Rendering is offline and short (about 1-5 s per render). Continuous knob tuning (latency, audio continuity, CPU cost) is not verified; AudioWorklet is a candidate, not a decision.
- All results are noiseless simulations in Chrome 157 on Windows. The very high DIR values are near the simulation's numerical floor. Nothing here predicts real AM hardware, channels, noise or interference.
- Automated browser tests are not set up; the browser checks were manual.

### Next phase

- Task 15 (property-based tests, reference model, Playwright, performance, Python reference) is optional and needs separate approval for any new package or download.
- Next phase: integrate this receiver with the game interface on `codex/game-prototype` (Vintage Radio View and Modern SDR View sharing one Receiver_State). Before that, measure continuous tuning and rectifier aliasing for the dial (see limits above). Merging or checking out `codex/game-prototype` needs the developer's approval.

## Current state

- Task 14 (Final checkpoint - Milestone 1 complete) is done: required Tasks 1-13 all checked; m1-report overall PASS (unchanged); listening log subjective PASS; speech clip and SOURCE.md present (WAV SHA-256 unchanged). typecheck exit 0; test exit 0 (22 files, 356 tests); build exit 0 (22 modules). Milestone 1 is complete.
- Task 13 is complete (13.1-13.4). 13.3: synthetic clip `public/test-audio/speech-test.wav` (Piper 1.2.0, voice en_US-ljspeech-medium, LJ Speech public domain; PCM 16-bit mono 22050 Hz, 4.8466 s) with `public/test-audio/SOURCE.md`; all three speech buttons work in Chrome 157 on Windows. 13.4: developer listening recorded in `docs/m1-listening-log.md`: tuned A sentence intelligible YES, slightly muffled (expected from the 1700 Hz low-pass), no whistling, no tone leakage, no clicks; overall PASS (subjective; does not replace the m1-report). Piper engine and model stay in `%TEMP%\rrl-piper\`, outside Git (can be deleted).
- Task 13.1 is done (Render P and speech run in `src/audio/speech.ts`, speech section in the page). Chrome check by the developer (Chrome 157, Windows) with no clip: all three speech buttons show "speech clip not provided" and become usable again; Play tuned A/B, Run tests, spectrum and tuning are unaffected; no audio file was added. The real decode, Render P, reference playback and demodulated speech listening are not verified yet (need a clip: 13.3 blocked on licence, then 13.4). Automated: typecheck exit 0; test exit 0 (22 files, 356 tests); build exit 0 (22 modules).
- Tasks 12.1 and 12.2 are done (Task 12 complete). 12.2 Chrome check by the developer (Chrome 157, Windows): six peaks at the expected positions; overlay Tune A 5500-10500 Hz, Tune B 13500-18500 Hz, manual 12000 Hz 9500-14500 Hz; the spectrum stays the same while the overlay moves; full m1-report PASS with Tune A and with Tune B (reproducibility maxAbsDiff 0); invalid-input validation, results table and Play A/B work. One page-level Receiver_State is shared by the tuning controls, the overlay and Run tests; the other check buttons keep fixed test tunings. Automated: typecheck exit 0; test exit 0 (21 files, 340 tests); build exit 0 (21 modules).
- Task 11 (Checkpoint - Core verifications) is done: the formal m1-report in `docs/m1-report-2026-11-23.json` shows overall PASS with empty reasons, goalNotMet and investigate; Core Tests 1-3 PASS; reproducibility PASS (maxAbsDiff 0). Re-check: typecheck exit 0, test exit 0 (20 files, 334 tests), build exit 0 (18 modules). The core verification phase (Tasks 1-11) is complete.
- Task 10 is complete (10.1-10.5). Formal m1-report run in Chrome 157 on Windows (generatedAt 2026-11-23T09:00:47.334Z), stored unchanged in `docs/m1-report-2026-11-23.json`: status PASS, reasons [], goalNotMet [], investigate []. Core Test 1 PASS (six peaks); Core Test 2 PASS (SINAD 85.91331211559043 dB, NRE 0.012069046045825399 %, THD 0.000022358074380134093 %, dominant 1000 Hz); Core Test 3 PASS (ACR A 43.49544063582379 dB, ACR B 43.49543604276836 dB, worst DIR A 59.335360053736764 dB, worst DIR B 121.47938191432877 dB); reproducibility PASS (identical, maxAbsDiff 0, 240000 samples). Valid only for the ideal noiseless 48 kHz simulation in Chrome; not a statement about real AM hardware.
- Task 7.1 is done. Browser run by the developer in Chrome 157 on Windows: both Play buttons produced sound with no playback errors. A: audioBufferSampleRate 48000, audioContextSampleRate 48000, expectedMs 1000, measuredMs 1014, outputGain 1. B: audioBufferSampleRate 48000, audioContextSampleRate 48000, expectedMs 1000, measuredMs 991.1000000238419, outputGain 1.
- Task 7.2 is done (Task 7 complete). Developer listening in Chrome 157: tuned A gives a steady single pure tone; tuned B a steady single pure tone, clearly higher than A; no other-station tone, hum or noise heard; both about 1 s. This is subjective only, not a frequency measurement: the actual audio frequency and distortion are not yet measured (Task 10).
- Spec `am-receiver-prototype`: tasks 1.x to 7.x (7.1, 7.2) and the Task 8 checkpoint are done. Also done, developed by Codex and merged via GitHub PRs #1-#3: 9.1 (FFT/DFT), 12.1 (spectrum view module and unit tests; no browser visual check yet), 13.2 (listening log template).
- Task 6.2 browser check run by the developer in Chrome 157 on Windows, real `OfflineAudioContext`: PASS. Taps (tuned A): BPF peak 0.45458903908729553, min -0.4428504407405853; rectifier peak 0.45458900928497314, min 0, mean 0.16038973321020603; LPF peak 0.3081882894039154, mean 0.16038346053980923; HPF peak 0.29762428998947144, mean 0.000010645269758247385; lpfMeanSteady 0.16040316102069077; hpfMeanSteady -1.5778084397660912e-7; all finite.
- Task 6.3 browser check run by the developer in Chrome 157 on Windows, real `OfflineAudioContext`: PASS. Normalised output: steadyPeak 0.7079457640647888 (steadyPeakDbfs -3.0000002493010487), fadePeak 0.707862138748169 (-3.001026321087355 dBFS), gain 5.555075822248091; all taps finite. The gain uses the steady-state HPF peak (samples 4800 to end, about 0.12744), not the whole-buffer HPF peak 0.2976, which lies in the start-up transient.
- Task 10.4 code is done (unit-tested with stubs only): `runCoreTests`, the reproducibility check and the "Run tests" button. The full m1-report has NOT been run in Chrome. Earlier separate Chrome results for Core Tests 1-3 are not results of this report. Tasks 10.1-10.4 stay in progress until the developer provides the Chrome m1-report (Task 10.5).
- Core Test 1, 2 and 3 passed as separate Chrome runs and again in the formal m1-report. Limits: Core Test 2 is noiseless and single-station; DIR is a noiseless simulation result; none of this predicts real hardware. Task 7.2 listening is subjective only.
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
  - `src/ui/spectrumView.ts`: Task 12.1, by Codex; used by the page since 12.2 (`drawSpectrum`).
  - `src/ui/resultsTable.ts`: Task 12.2. Pure `reportToRows(report)` (test, metric, value, unit, threshold, status; null/NaN shown as an em dash), `formatNumber`, DOM `renderRows(table, rows)`.
  - `src/ui/tuningInput.ts`: Task 12.2. `parseCenterInput(text)` (empty -> NaN); range checks stay in Receiver_State.
  - `docs/m1-listening-log.md`: Task 13.2 template, by Codex.
  - `src/audio/speech.ts`: Task 13.1. `loadSpeechClip` (fetch `/test-audio/speech-test.wav`; `SpeechClipMissingError` for 404, network error, text/* or empty), `renderSpeechPrefilter` (Render P: decode at 48 kHz, TS mono average, 80 Hz 2nd-order HPF, 1700 Hz 8th-order LPF, source started at 0.1 s, peak-normalise to 1), `runSpeechRun(modulator, "A" | "B")` (A carries speech, B keeps its 1400 Hz tone, output = normalised HPF tap only), `referencePlaybackSamples` (separate -3 dBFS copy for the reference button), `peakNormalize`, `downmixToMono`, `speechLengthSamples`.
  - `src/audio/player.ts`: Task 7.1. `createPlayer` (lazy live AudioContext without sampleRate option, resume when suspended, source -> GainNode(outputGain) -> destination, rejects with `PlaybackBusyError` while busy, logs `[playback] start` / `[playback] ended`), `toPlaybackBuffer` (48 kHz mono, no resampler).
  - `src/verify/coreTests.ts`: Task 10.1. `MetricResult` and `CoreTestReport` types (full design shape), `coreTest1(rf)` (Hann FFT N = 16384 of samples 4800..21183, six peaks, parabolic interpolation, PASS only if all six pass) and pure `coreTest1FromSpectrum`. Task 10.2 adds `evaluateRecovery`, `sidebandAsymmetry`, `assembleCoreTest2` and async `runCoreTest2` (Station-A-only gated recovery test plus Station-B-only diagnostic on the real receiver output). Task 10.3 adds `passbandFromResponse`, `combineSectionResponses`, `browserBpfResponseDb`, `assemblePassbandTuning`, `evaluateSelectivity` and async `runCoreTest3` (injectable render options, response context and pipeline steps). Task 10.4 adds `compareBuffers`, `reproStatus`, `assembleReproducibility`, `assembleReport` and async `runCoreTests(state, options?)` (injectable render options and steps), plus the extended `CoreTestReport` (status, reasons, goalNotMet, investigate, config, notes, generatedAt). Tests: `tests/unit/coreReport.test.ts`.
  - `src/main.ts`, `index.html`: page with the "Spectrum and tuning" section and results table (12.2; one shared page-level Receiver_State), plus the temporary "Synthesis check", "BPF check (tuned A)", "Receiver taps check (tuned A)", "Play tuned A", "Play tuned B", "Core Test 1 (carrier and sidebands)", "Core Test 2 (recovery quality)" and "Core Test 3 (passband, ACR, DIR)" buttons.
- Tasks 9.2 and 9.3 are done (Task 9 complete): SINAD, THD, NRE, DIR, ACR and classification in `src/verify/metrics.ts`.
- Task 10.1 code and Chrome check have both passed (Chrome 157, Windows, real `OfflineAudioContext`): status PASS, reasons []. Measured peaks: 7000.045535 Hz / -19.847034 dBFS, 7999.954900 Hz / -11.888366 dBFS, 9000.000290 Hz / -20.000005 dBFS, 14600.015423 Hz / -19.713930 dBFS, 16000.045796 Hz / -11.888151 dBFS, 17400.041132 Hz / -19.943079 dBFS. All 12 MetricResults PASS; largest frequency error about 0.0458 Hz. No DSP code needs to change. Task 10.1 stays unchecked in tasks.md until its result appears in the m1-report JSON (Task 10.4).
- Task 10.2 code, unit tests and Chrome check have all passed (Chrome 157, Windows, real `OfflineAudioContext`): status PASS, reasons [], investigate [], stationBInvestigate []. Station A: SINAD 85.91331211559043 dB, NRE 0.012069046045825399 %, THD 0.000022358074380134093 %, dominant 1000 Hz, delay 0.32751293097196654 ms. Station B diagnostic: SINAD 80.81666959758459 dB, NRE 0.017529631716496796 %, THD 0.000013353709697054456 % (2800 Hz harmonic, informational), delay 0.3406323411708597 ms, dominant 1400 Hz, LSB gain -0.07926381830715154 dB, USB gain -0.01039943416639424 dB, asymmetry +0.0688643841407573 dB (expected +0.069). Conditions: noiseless, Station-A-only and Station-B-only renders; not a multi-station interference result (that is DIR, Task 10.3). No DSP code needs to change. 10.2 stays in progress until its results are in the m1-report JSON (10.4). Design summary: Station A is gated (SINAD >= 30 dB, NRE <= 5 %, THD <= 5 %, dominant frequency 1000 Hz; delay reported). Station B is a diagnostic only (all REPORT; THD uses the 2800 Hz harmonic, outside the 20-2500 Hz SINAD band; LSB/USB gain asymmetry at 14.6/17.4 kHz reported).
- Task 10.3 code and Chrome check have passed (Chrome 157, Windows, real `OfflineAudioContext`): status PASS, acrOverall PASS, dirOverall PASS, reasons [], goalNotMet [], investigate []. ACR A 43.49544063582379 dB, B 43.49543604276836 dB (analytic 43.4954375073206 dB). DIR A (0,0) 126.10594732809216, (0,pi/2) 126.0168274797767, (0.7,2.1) 140.04676037918517, (1.3,0.4) 59.335360053736764 dB, worst 59.335360053736764 dB; DIR B 121.47938191432877, 125.15565506296798, 121.67714147243504, 129.54317746991558 dB, worst 121.47938191432877 dB. Passband A 5499.999858510914-10500.000074201525 Hz (width 5000.000215690611 Hz, ripple 0.8151342998335226 dB, maxAbsDiffDb 6.76e-6); B 13500.000191262796-18500.000383959537 Hz (width 5000.000192696742 Hz, ripple 0.8151378238868467 dB, maxAbsDiffDb 1.53e-5); status REPORT, no investigate. All ACR and DIR values exceed the 40 dB design goal. The very high DIR values are likely near the simulation measurement floor and say nothing about real hardware.
- Last automated results (Task 12.2 code): typecheck exit 0; test exit 0 (21 files, 340 tests); build exit 0 (21 modules).
- Installed: vite 8.3.8, typescript 5.9.3, vitest 5.1.1. `npm.cmd install` is already done.

## Git state

- Branch `feat/am-receiver-m1`, origin `https://github.com/yucn-ee/rrl.git`. Last pushed commit is bdd72a5. Uncommitted: the Task 14 docs, tasks.md and tasks.meta.json. Do not commit anything from `%TEMP%\rrl-piper\`. The developer commits and pushes; the agent does not.
- `stash@{0}` ("Save Kiro work before Codex preview") still exists: it was restored with `git stash apply`, not `pop`. The developer decides whether to drop it. The developer commits and pushes; the agent does not.
- The remote branch `codex/game-prototype` exists and is not merged; do not fetch, merge or check it out without the developer's approval.
- Collaboration: Codex works on `codex/*` branches and opens PRs into `feat/am-receiver-m1`; the developer merges.

## How to run

Run from the project root. Use `npm.cmd`, not `npm`.

- Dev server (the developer starts it manually): `npm.cmd run dev`, open the printed URL, open the browser console, click "Synthesis check", "BPF check (tuned A)" or "Receiver taps check (tuned A)". Each logs a summary object, then PASS, FAIL with reasons, or ERROR. The receiver check logs `[receiver-check]` (per-tap peak/min/max/mean/finite, `tapPeaks` linear and dBFS, `normalized` {steadyPeak, steadyPeakDbfs, fadePeak, fadePeakDbfs, gain}, informational `lpfMeanSteady` and `hpfMeanSteady`, BPF settings, userAgent), then `[receiver-check] PASS`, `[receiver-check] FAIL` with reasons, or `[receiver-check] ERROR`.
- Spectrum and tuning (Task 12.2): the canvas shows placeholder text until "Render spectrum" is clicked (nothing renders on load; the button is disabled while rendering). After the render, the spectrum of both stations is drawn with the amber passband overlay. "Tune A (8000 Hz)" and "Tune B (16000 Hz)" move the overlay. The numeric "Band-pass center (Hz)" input applies on "Apply" or Enter. Invalid values (empty, non-numeric, or outside the Receiver_State range, for example 1000 or 23000) show the RangeError message next to the input and leave the state unchanged. The readout line shows the centre, bandwidth, sections and edges. After "Run tests", the results table lists every metric with value, unit, threshold and status.
- Run tests (Task 10.4): click "Run tests" (below the spectrum section; it is disabled while running; about 30 offline renders, a few seconds, no audio). The console shows one `[m1-report]` object (type "m1-report": sampleRateOffline, sampleRatePlayback (null, core tests play no audio), userAgent, coreTest1, coreTest2, coreTest3, passband, reproducibility, status, reasons, goalNotMet, investigate, config, notes), then a summary line `[m1-report] PASS`, `[m1-report] PASS (design goal not met)`, `[m1-report] FAIL` with reasons, or `[m1-report] ERROR`. The page shows the same JSON in a text block; "Copy report" copies it to the clipboard (enabled after a finished run). JSON.stringify turns NaN and Infinity into null.
- Core Test 1: click "Core Test 1 (carrier and sidebands)". The console shows `[core-test-1]` (peaks: two MetricResults per frequency; details: expectedHz, measuredHz, offsetHz, levelDbfs, expectedLevelDbfs, pass, reasons; status; userAgent), then `[core-test-1] PASS`, `[core-test-1] FAIL` with reasons, or `[core-test-1] ERROR`. Expect measured frequencies within about 1 Hz of 7000, 8000, 9000, 14600, 16000, 17400, carrier levels near -12.04 dBFS and sidebands near -20.0 dBFS (report-only).
- Core Test 2: click "Core Test 2 (recovery quality)". The console shows `[core-test-2]` (Station A gated metrics, Station B diagnostic, asymmetry, investigate flags, userAgent), then `[core-test-2] PASS`, `[core-test-2] FAIL` with reasons, or `[core-test-2] ERROR`. No audio is played.
- Core Test 3: click "Core Test 3 (passband, ACR, DIR)". About 18 offline renders; the page shows "Running…" and may take a few seconds. The console shows `[core-test-3]` with `{ passband, coreTest3, userAgent }`, then `[core-test-3] PASS`, `[core-test-3] PASS (design goal not met)`, `[core-test-3] FAIL` with reasons, or `[core-test-3] ERROR`. No audio is played. Report: `coreTest3.status`, `acrOverall`, `dirOverall`, `reasons`, `goalNotMet`, `investigate`; `acrA.value`, `acrB.value` (and their `expectedDb`); all four `dirA[*].value` and `dirB[*].value`; `dirWorstA.value`, `dirWorstB.value`; for each `passband.tunings[*]`: lowHz, highHz, widthHz, rippleDb, centerGainDb, maxAbsDiffDb and the `analytic` values; userAgent. Copy the full JSON from the page if possible.
- Playback: with the dev server running, click "Play tuned A" or "Play tuned B" (a click is needed for the browser to allow audio). The console shows `[playback] start` (audioBufferSampleRate 48000, audioContextSampleRate = device rate, durationExpectedMs) and `[playback] ended` (expectedMs, measuredMs). The page shows the same result JSON, or the error.
- Speech listening test (Task 13.1): the "Speech listening test" section has three buttons: "Play reference (band-limited, not demodulated)", "Play demodulated, tuned to A", "Play demodulated, tuned to B". Nothing is fetched on page load. The first click loads `/test-audio/speech-test.wav` and runs Render P (cached afterwards). Without the clip, `#speech-status` shows "speech clip not provided" and nothing else on the page changes. With a clip, A/B render the speech run (Station A speech, Station B 1400 Hz tone) and play it through the shared player; the reference plays the band-limited clip itself, separately. Speech is muffled by design (1.7 kHz limit). Results go into `docs/m1-listening-log.md` (13.4).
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

- Speech section: done (13.1 missing-clip check, 13.3 clip playback, 13.4 listening PASS). Live `audioContext.sampleRate` and output device for the listening session were not reported.
- Core Test 3 has passed in Chrome. DIR values of 120-140 dB are likely near the numerical floor of the noiseless float32 simulation; they do not predict real hardware, channel noise or real broadcast interference. ACR (43.5 dB) remains the binding selectivity figure.
- Carrier and sideband positions: verified in Chrome and in the formal m1-report (10.1 done).
- Spectrum view (12.1/12.2): no browser visual check yet; the developer does it as the 12.2 Chrome check.
- Actual audio frequency and distortion of the demodulated tones (Task 10); 7.2 confirmed by ear only that A and B are steady tones and B is higher. Native sample-rate conversion for a device rate other than 48000 Hz has not been exercised (this device ran at 48000 Hz).
- Recovery quality under multi-station interference: DIR (10.3 Chrome run pending). The 10.2 SINAD/NRE/THD results are single-station, noiseless only. The 6.2 browser check only confirmed finite taps, BPF peak < 1, non-negative rectifier output and DC removal by the HPF.
- float32 effects between nodes versus the double-precision analytic model.

## Next task

- Feature `receiver-mvp-dsp` (`.kiro/specs/receiver-mvp-dsp/`; requirements, design and tasks approved; implementation phase started, task 1 and task 2 done): the Doc_Set update of Requirement 19 (`docs/game-design/integration-contract.md` first, then brief, story, gameplay flow, handoff) is confirmed by the developer's instruction to proceed with tasks 1-5. Steering rule 6 and `audio-cue-sheet.md` wording change in task 11.2, once the band-pass exists. Technical review: `docs/receiver-mvp-technical-review.md` (§6a added). No `src/receiver/` code exists yet. Open issues O-1 and O-5 are resolved in this revision; O-2, O-3, O-4 remain open, listed in `integration-contract.md` section 14.
- **This revision's corrections (developer-approved, not yet implemented):** Game_Dial step 10 -> 1 kHz; two 10-dial-kHz Station_Windows with an explicit guard position 1085; RF_Filter boundary (clamping) policy so no filter edge is ever built outside [500, 23500] Hz; measured 1.7 kHz near-sideband retention of MEDIUM (-0.49 dB) and NARROW (-6.62 dB) as an honest fidelity-vs-rejection trade-off; Task A's RF_Filter condition dropped, no control parameter ever reset on a beat transition, and a measured storm interference scenario (Technical_Review §6a/T6) confirming Task C stays a genuine new problem; play-time target revised from 5-10 to about 10-15 minutes; `fast-check` approved as a devDependency, to be installed only in the task phase; `scripts/reference/*.py` SciPy/NumPy cross-check scripts planned but not yet written (Python present, numpy/scipy still not installed, confirmed again — see Technical_Review §14a); `docs/development-log.md` updated with this revision's decisions (see its "2026-11-20 revision" entry).
- Milestone 1 is complete. Optional: Task 15 (later hardening). Next phase: integration with the `codex/game-prototype` game interface (see "Milestone 1 final handoff"). Wait for the developer's go-ahead.

## Open items / risks
- Spec wording (open, for the developer): Requirement 2.6 and task 10.1 say "all five peak checks", but criteria 2.2-2.5 list six frequencies (8000, 7000, 9000, 16000, 14600, 17400 Hz). Core Test 1 checks and gates on all six. requirements.md and tasks.md are not edited.

- Receiver_State: a subscriber that throws propagates out of `set()` after the state is committed, and later subscribers are skipped. Not covered by a test on purpose. The 12.2 page subscriber catches its own redraw errors, so it does not trigger this.


## Handoff note for Codex: story-progression-p0 (Phase 1)

Kiro's Phase 1 changes are in `src/receiver/storyDirector.ts`, `src/receiver/taskMonitor.ts` (`state` field, `beginEpoch()`) and `src/receiver/dataInterface.ts` (exported `beginTaskEpoch`). The interface is documented in `docs/game-design/integration-contract.md` and in `.kiro/specs/story-progression-p0/design.md` ("Contract changes for Codex (Phase 1)"). Kiro did not touch `src/game-host/*`, `src/service-bench/*`, `src/game-preview/*` or `src/storybook/*`.

`Begin calibration` and `Continue` arrive as `chapter.actionPressed` with the matching `beat`. The director ignores an action whose beat differs from the current beat.

Codex changes needed for correct behavior (not part of Phase 1):

1. Widen `StoryAction` in `src/game-host/contracts.ts` with `"Begin calibration" | "Continue"`.
2. Emit `object.closed` when the desk note, cassette case or notebook closes, and pass `trackReaders: true` to `connectStoryDirector`. Until then, reader pause is inactive.
3. Implement `beginTaskEpoch` in `makePort` by calling the export from `../receiver`. Without it, monitor history is not isolated across epochs.
4. Render `presentation.deskNoteAvailable`.
5. Use `snapshot.controls` to lock the Tau and cutoff knobs, showing the reason keys, and read `continueAvailable` and `continueBlockedReason` for the action button.

Host-side items from the stabilization pass (details in `integration-contract.md` §0d items 12 to 17; Codex files were not changed by Kiro):

6. Always settle `showCutscene`, including on a load failure (reject, or resolve `skipped`). Dismiss the illustration UI on power off and on restart. The director has no timeout: a promise that never settles holds the story.
7. Reject `playCue` on a real failure, or resolve `"unavailable"`. The director treats a rejection of the current run as `"unavailable"`.
8. Keep the single 1000 ms `idle.tick` interval (one interval only, no second timer). The director has no timer of its own. The current host stops ticking while `document.hidden`; the director's clock itself does not exclude hidden time (open point in §0d).
9. Send `transcript.completed` from the transcript UI. The director completes the farewell from it only when `recheck === "none"`.
10. Wire `beginTaskEpoch` (item 3). The director-floor fallback is not acceptable production protection.
11. Emit `object.closed` and set `trackReaders: true` (item 2).

None of items 6 to 11 is implemented or verified in a browser. Calibration changes while the broadcast is `playing` or `complete` neither duck nor recheck; only detuning ducks (-18 dB).

The Codex branch `codex/player-experience-polish` (`7e080f574fafe8a44486c286fd277ff38d213b46`) is not merged. Integration waits for a stable, documented interface (see `docs/game-design/integration-contract.md` section 0d).

Verification: typecheck, tests and build have not been run by the agents for this phase, and no pass is claimed. The developer runs them. The later stabilization changes (director illustration and audio-failure handling, these documentation updates) have not yet been run by the developer either.

## Codex wiring for Phase 2 measurements (story-progression-p0)

Kiro's Phase 2 (lean scope) changes are in `src/receiver/carrierLoss.ts`, `src/receiver/calibrationHints.ts`, `dataInterface.ts`, `spectra.ts` and `detectorStage.ts`, exported from `src/receiver/index.ts`. Field table, signs, tags and null cases: `docs/game-design/integration-contract.md` §5c. Kiro did not touch `src/game-host/*`, `src/game-preview/*`, `src/storybook/*` or `src/ui/*`.

1. **Signal meter.**
   - Drive it from `carrierLossDb`. `null` means no value, not 0.
   - Show `tuningErrorDialKhz`, labelled as derived from the dial (it is `illustrative`).
   - When `carrierLossResolution(setting).data.carrierLossFlat` is true, show the offset instead of the meter loss.
   - Signs are opposite: positive `tuningOffsetDialKhz` (carrier minus filter centre) means the dial is below the station, turn up; positive `tuningErrorDialKhz` (dial minus station centre) means above, turn down. Prefer `calibrationHint` for the direction. `carrierLossDb` gives magnitude only. Off-band and 1085 mean "search".
2. **Detector plot.**
   - `detectorOutput`, labelled by `detectorOutputSource` (`"rc-raw"` or `"rectifier"`; never call the rectifier trace "RC").
   - `postChainOutput`, the judged trace.
   - `detectorReference`, drawn shifted by `detectorAlignment.data.lagSamples` (draw `data[k]` at the time of `postChainOutput` sample `k + lagSamples`). It can be `null`.
   - Use three visual classes: measured (`detectorOutput`, `postChainOutput`, `detectorAlignment`), analytic (`detectorReference`) and the illustrative `referenceEnvelope`.
   - Ripple is display only. It is never a Task D failure and never a direction.
3. **Audio spectrum.** Build it from `audioFilter` (`preSpectrum`, `postSpectrum`, `response`, `cutoffHz`) on an audio Hz axis, not the scaled RF axis. Show `response` as analytic. `audioFilter` is `null` in ideal mode, so handle null.
4. **`src/ui/receiverCorePanel.ts:280`.** Replace `s.bpfCenterHz` with `r.rfFilterCentreHz.data`, labelled "scaled Hz". In Service_Mode the value is 8000 whatever the dial says.
5. **Hints.**
   - Call `calibrationHint(task, {reasonKey, status, result, state})` with the render result of the same generation as the task result.
   - Localise `messageKey`; the strings do not exist yet.
   - Show a direction only when `direction` is not `none-clear`.
   - Never show a number or a target value.
   - Task C at MEDIUM gives `none-clear` / `calibrationHint.C.adjust` for both C keys; a direction comes only from WIDE (narrower) or NARROW (wider).
6. **Typed literals.** Add the new required `RenderResult` keys (`carrierLossDb`, `tuningErrorDialKhz`, `rfFilterCentreHz`, `detectorOutputSource`, `detectorReference`, `detectorAlignment`) to any typed `RenderResult` literal. `DataTag` gains `analytic`; handle it in any exhaustive switch or tag label map. `audioFilter.response` is now `analytic`.
7. **`analytic` tag in the UI.** Check that `seriesCaption` in `src/ui/receiverCorePanel.ts`, and any legend that colours or labels by tag, handle `analytic`. `filterResponse`, `audioFilter.response`, `rfFilterCentreHz` and `detectorReference` are now `analytic` and must not be shown as measured.

None of this is wired or verified in a browser. Typecheck, tests and build have not been run for Phase 2; the developer runs them.
