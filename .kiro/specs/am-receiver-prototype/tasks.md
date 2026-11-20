# Implementation Plan: AM Receiver Prototype (Milestone 1)

## Overview

This plan implements the approved `requirements.md` and `design.md` in TypeScript (Vite, strict mode). The order is: environment setup, AM signal generation, bandpass filter, envelope detector, real audio playback, measurement primitives, the three core verifications, FFT spectrum view and simple UI, speech listening test, final checkpoint.

The DSP chain is exercised first from a minimal page with console output. The spectrum canvas and full UI come only after the chain works. Milestone 1 tests are plain example-based Vitest tests in Node for pure TypeScript modules, plus `runCoreTests()` run from the prototype page in a locally installed browser, reading the `m1-report` JSON from the console. Property-based tests, the reference model, browser automation and optimisation are optional later hardening (task 15).

## Tasks

- [x] 1. Project setup
  - [x] 1.1 Blocking check: confirm Node.js LTS is installed
    - Run `node --version` and `npm --version`.
    - If either is missing, STOP and ask the developer to install Node.js LTS or to explicitly approve its installation. Do not install software or change system settings without explicit permission.
    - Done when: both commands print versions, or the developer has installed or approved installation.
    - _Requirements: none (environment prerequisite, design "Implementation prerequisites")_

  - [x] 1.2 Scaffold Vite vanilla TypeScript project
    - Ask the developer for approval before the first `npm install` of dev dependencies (vite, typescript, vitest). Do not download browser test tools (for example Playwright browsers).
    - Create `package.json`, `tsconfig.json` (`strict: true`), `vitest.config.ts` (Node environment), `index.html` (minimal page), `src/main.ts` (placeholder).
    - Add npm scripts: `dev`, `build`, `test` (`vitest --run`), `typecheck` (`tsc --noEmit`).
    - Remind the developer that the dev server (`npm run dev`) is started manually by the developer; do not start it from the agent.
    - Done when: `npm run typecheck`, `npm run test` (passes with a trivial smoke test or no-tests allowed), and `npm run build` succeed.
    - _Requirements: none (project infrastructure, steering Technology Constraints)_

  - [x] 1.3 Frequency plan constants
    - Create `src/config/frequencyPlan.ts` with `FS = 48000`, Nyquist, carriers 8000/16000, tones 1000/1400, `A_c = 0.25`, `m = 0.80`, baseband limit 2000, analysis window `[4800, 28799]`, BPF default bandwidth 5000, with a comment recording the scaled-simulation note.
    - Add a Nyquist check helper and a unit test `tests/unit/frequencyPlan.test.ts` asserting all carriers, sidebands and BPF edges are below Nyquist.
    - Done when: `npm run test` and `npm run typecheck` pass.
    - _Requirements: 1.1, 1.2, 2.2, 2.3, 2.4, 2.5, Frequency Plan_

- [x] 2. Receiver_State
  - [x] 2.1 Implement `src/state/receiverState.ts`
    - Defaults: `bpfCenterHz` 8000, `bpfBandwidthHz` 5000, `bpfSections` 4, `outputGain` 1.
    - `get()`, `set(patch)`, `subscribe(fn)`; throw `RangeError` for centre outside [0, 24000], edges violating `0 < f1 < f2 < 24000`, non-positive bandwidth, sections not an integer in [1, 8], gain outside [0, 1]. An invalid update leaves the state unchanged.
    - Done when: `npm run typecheck` passes.
    - _Requirements: 3.1, 3.5, 3.6_

  - [x] 2.2 Example unit tests for Receiver_State
    - Create `tests/unit/receiverState.test.ts`: defaults, valid round trip, each invalid input throws `RangeError` and leaves state unchanged, subscribe notification.
    - Done when: `npm run test` passes with these tests.
    - _Requirements: 3.1, 3.5, 3.6_

- [x] 3. SOS filter design module
  - [x] 3.1 Implement `src/dsp/sos.ts`
    - `Sos` type, cookbook low-pass/high-pass sections with linear Q (Q tables from the design), Butterworth bandpass design (prototype poles, bandpass transform, bilinear with prewarping, normalised at the warped geometric centre), `sosResponse` analytic magnitude and phase.
    - Done when: `npm run typecheck` passes.
    - _Requirements: 3.3, 3.4, 4.1, 4.2, 4.8_

  - [x] 3.2 Unit tests for the filter designs
    - Create `tests/unit/sos.test.ts`: 4-section A and B bandpass poles inside the unit circle; -3 dB edges at 5500/10500 Hz and 13500/18500 Hz within ±0.05 dB; analytic ACR about 43.5 dB (within 1 dB) for both tunings; detector LPF (4th-order, 2500 Hz), DC-block HPF (2nd-order, 20 Hz) and speech pre-filter (8th-order, 1700 Hz) attenuation values match the design table within 0.1 dB.
    - Done when: `npm run test` passes with these tests.
    - _Requirements: 3.3, 3.4, 4.2, 4.5, 5.1_

- [x] 4. Offline render helpers
  - [x] 4.1 Implement `src/audio/offline.ts`
    - `StageError(stage, cause)`, `ConfigError`, `assertFinite(stage, buf)`, and `renderOffline(stage, config, build)` that creates the `OfflineAudioContext` with `sampleRate: 48000`, awaits `startRendering()`, and wraps a rejection as `StageError(stage)`.
    - Done when: `npm run typecheck` passes.
    - _Requirements: 1.3, 10.1, 10.4, 10.5, 10.8_

  - [x] 4.2 Unit tests for helpers
    - Create `tests/unit/offline.test.ts`: `assertFinite` throws naming the stage for NaN, +Infinity and -Infinity and passes finite buffers; `renderOffline` with a stub context that rejects yields `StageError` carrying the stage name; awaits happen in order with a resolving stub.
    - Done when: `npm run test` passes with these tests.
    - _Requirements: 10.4, 10.5, 10.6, 10.7, 10.8_

- [x] 5. AM signal synthesis
  - [x] 5.1 Implement `src/audio/synthesis.ts`
    - `StationConfig` validation (`m` finite and in [0, 1], else `ConfigError`; carrier and sideband below Nyquist), `renderSynthesis(stations, lengthSamples)`.
    - Per station: carrier `OscillatorNode` with a `PeriodicWave` carrying phase, `GainNode amGain` (`gain = A_c`), modulator (tone `OscillatorNode` or buffer source) into `GainNode depth` (`gain = A_c·m`) connected to `amGain.gain`. Both stations connect to the destination so native summing gives the composite. Station enable flags. Render length 48000 samples for tone tests.
    - Done when: `npm run typecheck` passes.
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6_

  - [x] 5.2 Unit tests for station configuration
    - Create `tests/unit/synthesis.test.ts`: `m > 1.0` and non-finite `m` throw `ConfigError`; `m = 1.0` and `m = 0.8` accepted; a sideband at or above Nyquist is rejected.
    - Done when: `npm run test` passes with these tests.
    - _Requirements: 1.6_

  - [x] 5.3 Temporary console check from the page
    - Edit `src/main.ts` and `index.html` to add a "Synthesis check" button that renders both stations and logs: composite length 48000, `sampleRate` 48000, peak ≤ 0.9, all values finite.
    - Done when: the developer clicks the button in a local browser and the console shows these values, or the logged values are confirmed by the developer.
    - _Requirements: 1.3, 1.4, 1.5, 10.4_

- [ ] 6. Bandpass filter and envelope detector graph
  - [x] 6.1 Bandpass filter graph in `src/audio/receiver.ts`
    - Build N `IIRFilterNode` sections from the Receiver_State via `designButterworthBandpass`; a new graph is built on each render. No oscillator multiplication or mixer stage.
    - Done when: `npm run typecheck` passes and a render with tuned-A state produces a finite BPF output buffer.
    - _Requirements: 3.2, 3.3, 3.4, 4.1, 4.9_

  - [ ] 6.2 Envelope detector graph and taps in `src/audio/receiver.ts`
    - `WaveShaperNode` with curve `[1, 0, 1]`, `oversample = 'none'`; 4th-order LPF at 2500 Hz (2 sections); 2nd-order HPF at 20 Hz (1 section); `ChannelMergerNode(4)` taps (BPF, rectifier, LPF, HPF) into a 4-channel destination via `renderReceiver(rf, state)`.
    - Per-tap `assertFinite` and a check that BPF peak < 1.0, else `StageError("bpf")`. The detector reads only the BPF output.
    - Done when: `npm run typecheck` passes and the taps return four finite buffers at 48000 Hz.
    - _Requirements: 5.1, 5.2, 5.3, 10.2, 10.4, 10.8_

  - [ ] 6.3 Normalisation function, tests and page logging
    - Add the pure function `normalizeDetectorOutput(hpf, fs)` in `src/audio/receiver.ts`: gain so the steady-state peak (100 ms to end) is -3 dBFS, with a raised-cosine fade-in over the first 100 ms.
    - Create `tests/unit/normalize.test.ts`: steady-state peak equals `10^(-3/20)` within 1e-6 and steady shape is unchanged; fade-in keeps the first 100 ms below 0 dBFS.
    - Extend the `src/main.ts` page check to render tuned-A and log per-tap peaks and the normalised output peak in dBFS.
    - Done when: `npm run test` passes and the console shows per-tap peaks and a normalised output peak of -3 dBFS.
    - _Requirements: 5.1, 5.4, 10.2_

- [ ] 7. Real audio playback
  - [ ] 7.1 Implement `src/audio/player.ts` and Play buttons
    - Live `AudioContext` created without a `sampleRate` option; `resume()` on click when suspended; `AudioBufferSourceNode` to `GainNode(outputGain)` to destination; the recovered `AudioBuffer` keeps `sampleRate` 48000; no custom resampler.
    - Log `audioBuffer.sampleRate` and `audioContext.sampleRate` at start and playback duration in ms on `ended`.
    - Add "Play tuned A" and "Play tuned B" buttons in `src/main.ts`.
    - Done when: `npm run typecheck` passes and the console shows both sample rates and the duration after playback.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.7, 9.8_

  - [ ] 7.2 Developer step: listening confirmation
    - The developer starts the dev server manually (`npm run dev`), clicks Play for tuned A, and confirms the 1 kHz tone is audible; repeats for tuned B and confirms the 1.4 kHz tone.
    - Done when: the developer confirms both tones are audible and the console shows both sample rates and the duration.
    - _Requirements: 9.2, 9.4, 9.7_

- [ ] 8. Checkpoint - Playback works
  - Ensure `npm run test` and `npm run typecheck` pass. Ask the developer to confirm audio playback works before the verification tasks start.

- [ ] 9. Measurement primitives
  - [x] 9.1 FFT and DFT modules
    - Create `src/dsp/fft.ts` (radix-2 FFT, N = 16384, Hann window, `dBFS = 20·log10(2|X[k]| / Σw)`) and `src/dsp/dft.ts` (direct DFT for selected bins).
    - Create `tests/unit/fft.test.ts`: known sinusoid of amplitude 0.5 gives about -6.02 dBFS at the expected bin; `dftBins` on an integer-cycle tone matches the known amplitude.
    - Done when: `npm run test` passes with these tests.
    - _Requirements: 2.1, 6 MC-4, 8.2_

  - [ ] 9.2 SINAD, THD and NRE in `src/verify/metrics.ts`
    - Coherent rectangular analysis over window `[4800, 28799]` with mean removed. SINAD uses bins k0-1..k0+1 against the band 20-2500 Hz. THD is an amplitude ratio at 2000 Hz over the fundamental, in percent. NRE uses an integer lag search of ±240 samples, parabolic refinement, analytic `x_ref` at the fractional delay, and a least-squares gain fit with DC removed; delay reported in ms modulo the tone period.
    - Create `tests/unit/metrics.test.ts`: tone plus a known 2nd harmonic gives THD `100·h` within tolerance; a fractional-delay tone gives NRE < 0.1 %; scaling by a gain leaves SINAD, THD and NRE unchanged; a clean tone gives a high SINAD.
    - Done when: `npm run test` passes with these tests.
    - _Requirements: 6.1, 6.2, 6.4, 6 MC-1, 6 MC-2, 6 MC-3, 6 MC-4_

  - [ ] 9.3 ACR, DIR and classification in `src/verify/metrics.ts`
    - `classifySelectivity(valueDb)` returns `FAIL` below 30, `PASS (design goal not met)` for 30 to below 40, `PASS` at 40 or more; an overall helper returns FAIL if either tuning case fails. `measureDir` uses `10·log10(P_desired / P_interferer)` from the same buffer. `measureAcr` uses `20·log10(|H(desired)| / |H(interferer)|)` from steady-state tone renders.
    - Extend `tests/unit/metrics.test.ts`: boundaries at 29.99, 30, 39.99, 40; overall FAIL when either case fails; swapping desired and interferer negates the dB value; DIR on a synthetic buffer with known tone powers.
    - Done when: `npm run test` passes with these tests.
    - _Requirements: 4.4, 4.5, 4.6, 4.7, 7.3, 7.4, 7.5, 7.6, 7.7_

- [ ] 10. Core verifications
  - [ ] 10.1 Core Test 1: carrier and sidebands
    - Create `src/verify/coreTests.ts` with the `CoreTestReport` types and the Core Test 1 function: FFT of the composite RF buffer (N = 16384, Hann); local maxima within ±10 Hz of 8000, 7000, 9000, 16000, 14600, 17400 Hz above -60 dBFS; report measured frequency (parabolic) and level; PASS only if all five peak checks (carriers and sidebands per Req 2.2-2.5) succeed.
    - Done when: the result appears in the `m1-report` JSON with value, threshold and status for each peak.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6_

  - [ ] 10.2 Core Test 2: recovery quality
    - In `src/verify/coreTests.ts`: Station-A-only render through the tuned-A receiver; report SINAD, NRE, THD, delay (ms) against thresholds 30 dB, 5 %, 5 %; check the dominant detector output frequency is 1000 Hz. Add the Station-B-only diagnostic (1400 Hz tone, tuned B) with the same metrics, LSB/USB gain asymmetry at 14.6/17.4 kHz, reported without gating. The detector never reads `x_ref`; only the harness does.
    - Done when: SINAD, NRE, THD and delay for Station A and the Station B diagnostic appear in the `m1-report` JSON with value, threshold and status.
    - _Requirements: 5.4, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8_

  - [ ] 10.3 Core Test 3: passband, ACR and DIR
    - In `src/verify/coreTests.ts`: passband -3 dB width and ripple via `getFrequencyResponse` on a 5 Hz grid, cross-checked with the analytic response. ACR by tone renders for both tuning cases, cross-checked against the analytic `H` (flag a difference above 1 dB). DIR for both tuning cases over the four carrier-phase combinations (0,0), (0,π/2), (0.7,2.1), (1.3,0.4); gate on the worst (minimum) DIR per case. Report ACR and DIR side by side with signed values and the three-level status.
    - Done when: passband width and ripple, ACR (A and B), and all DIR values with worst-case status appear in the `m1-report` JSON.
    - _Requirements: 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8_

  - [ ] 10.4 Reproducibility check and structured report
    - In `src/verify/coreTests.ts`: render the same graph twice with the same parameters and report identical flag and `maxAbsDiff`. Implement `runCoreTests(state)` that awaits each render in order and logs one `console.info` object of type `"m1-report"` with sample rates, user agent, all test results, and non-gating "investigate" flags from the design expected-values table (SINAD < 60 dB, NRE > 1 %, THD > 1 %, ACR differing from analytic by > 1 dB, DIR < 40 dB).
    - Add a "Run tests" button in `src/main.ts` that calls `runCoreTests()`, disabled while running.
    - Done when: clicking Run logs one `m1-report` JSON containing coreTest1, coreTest2, coreTest3, passband and reproducibility.
    - _Requirements: 6.8, 10.5, 10.6, 10.7, 10.9_

  - [ ] 10.5 Developer step: run the core tests in a local browser
    - The developer runs `runCoreTests()` from the page and records the `m1-report` JSON (paste into the session or save under `docs/`).
    - Conditional instruction: if any gate shows FAIL, follow the design Fallback plan in order. First compare `getFrequencyResponse` with the analytic response to find coefficient bugs, then set `bpfSections` to 5, then 6. Re-measure after each change. This is not a pre-planned feature.
    - Done when: the report is recorded and shows PASS for the three core tests.
    - _Requirements: 2.6, 4.5, 4.8, 6.5, 6.6, 6.7, 7.5_

- [ ] 11. Checkpoint - Core verifications
  - Ensure all required unit tests pass (`npm run test`, `npm run typecheck`) and the report shows PASS for the three core tests. Ask the developer if questions arise.

- [ ] 12. FFT spectrum view and simple UI
  - [x] 12.1 Spectrum drawing helpers and canvas view
    - Create `src/ui/spectrumView.ts`: pure helpers mapping frequency to x (0-24000 Hz), dBFS to y (-100 to 0), tick positions at 0/4000/8000/12000/16000/20000 Hz, and passband overlay rectangle from Receiver_State edges; a Canvas 2D `drawSpectrum` using `fftHann` of the composite RF buffer. The view reads only Receiver_State and keeps no copy of tuning state.
    - Create `tests/unit/spectrumView.test.ts` for the pure helpers (tick x positions, overlay edges for tuned A and B).
    - Done when: `npm run test` passes with these tests.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.6, 8.7_

  - [ ] 12.2 Controls wiring in `src/main.ts` and `index.html`
    - Add a canvas, tuning presets A (8000 Hz) and B (16000 Hz), numeric `bpfCenterHz` input (invalid values show the `RangeError` message), results table (value, threshold, status), playback buttons. Redraw the spectrum after the render Promise resolves and redraw the overlay on Receiver_State change. Run is disabled while running. No story, character, art or i18n content.
    - Done when: `npm run typecheck` and `npm run build` pass, and the developer confirms in a local browser that the spectrum shows peaks at 7/8/9 kHz and 14.6/16/17.4 kHz and the overlay moves with the tuning.
    - _Requirements: 3.5, 3.6, 8.1, 8.3, 8.4, 8.5, 8.6, 8.7, 10.6_

- [ ] 13. Speech listening test
  - [ ] 13.1 Render P and speech run in `src/audio/speech.ts`
    - Pipeline: `decodeAudioData` into the 48 kHz offline context, mono downmix, 80 Hz 2nd-order HPF, 8th-order Butterworth LPF at 1700 Hz, render, peak-normalise to max |x| = 1. Speech run: Station A carries speech from t = 0.1 s, Station B carries its 1400 Hz tone, render length = clip duration + 0.2 s.
    - If `public/test-audio/speech-test.wav` is absent or decoding fails, the page shows "speech clip not provided" and the tone tests continue to run (`StageError("speech")` shown only in the speech section).
    - Add three buttons in `src/main.ts`: "Play reference (band-limited, not demodulated)" clearly labelled and played separately, never mixed into demodulated output; "Play demodulated, tuned to A"; "Play demodulated, tuned to B".
    - Done when: `npm run typecheck` and `npm run build` pass, and the page shows "speech clip not provided" when no clip exists.
    - _Requirements: 5.2, 9.9, 9.10, 9.12, 9.13, 9.14_

  - [x] 13.2 Listening log template
    - Create `docs/m1-listening-log.md` with fields: date, browser and version, `audioContext.sampleRate`, output device, clip source, intelligible (yes/no), notes on muffling, whistle or tone leakage, clicks. Include a statement that muffled speech is a known consequence of the 0-2000 Hz scaled plan and that the test is qualitative only.
    - Done when: the file exists with the template.
    - _Requirements: 9.10, 9.12, 9.14_

  - [ ] 13.3 Developer step (BLOCKED until the developer confirms source and licence): add the speech clip
    - Do not add any audio file until the developer confirms the clip source and licence, including whether a self-recording may be published in a public repository.
    - After confirmation, add `public/test-audio/speech-test.wav` (mono, 3-5 s, neutral English test phrase, no story content) and `public/test-audio/SOURCE.md` recording who, when, device or tool, and licence.
    - Done when: the developer has confirmed source and licence and both files exist, or this step is marked pending licence.
    - _Requirements: 9.9, 9.11_

  - [ ] 13.4 Developer step: perform the listening test and record the result
    - The developer plays the three buttons with the interfering station present and records intelligible or not intelligible plus notes in `docs/m1-listening-log.md`.
    - Done when: the log entry is recorded, or this step is marked pending licence.
    - _Requirements: 9.12, 9.13, 9.14_

- [ ] 14. Final checkpoint - Milestone 1 complete
  - Ensure `npm run typecheck`, `npm run test` and `npm run build` pass, the report shows PASS, and the listening log is recorded or marked pending licence. Ask the developer if questions arise.

- [ ] 15. Later hardening (optional, none is a prerequisite for required tasks)
  - [ ]* 15.1 Property tests for pure modules with fast-check
    - Requires developer approval to install `fast-check`. At least 100 runs each, tagged `Feature: am-receiver-prototype, Property N: ...`.
    - **Property 1: FFT correctness**; **Property 4: Metric gain invariance**; **Property 7: ACR and DIR antisymmetry**; **Property 9: Rectifier formula**; **Property 10: Normalisation level**.
    - **Validates: Requirements 2.1, 8.2, 6.1, 6.2, 6.4, 4.4, 7.3, 7.4, 5.1**

  - [ ]* 15.2 TypeScript reference model
    - Create `tests/support/referenceModel.ts`: test-only implementation of AM synthesis, SOS processing, `|x|` and the detector, used as an oracle.
    - _Requirements: 1.1, 1.2, 5.1, 10.2_

  - [ ]* 15.3 Convert Milestone 1 example tests to property tests
    - **Property 2: Butterworth bandpass design**; **Property 3: AM synthesis spectrum**; **Property 5: NRE delay compensation**; **Property 6: THD of a known harmonic**; **Property 8: Three-level classification**; **Property 11: Receiver_State validation and round trip**; **Property 12: Modulation index validation**; **Property 13: Non-finite detection**.
    - **Validates: Requirements 3.3, 3.4, 4.2, 1.1, 1.2, 2.2, 2.3, 2.4, 2.5, 6.2, 6.4, 4.5, 4.6, 7.5, 7.6, 3.1, 3.5, 3.6, 1.6, 10.4**

  - [ ]* 15.4 Browser automation with Vitest Browser Mode and Playwright
    - Requires explicit developer approval before any Playwright Chromium download. Implement browser-only properties.
    - **Property 14: Render reproducibility (browser)**; **Property 15: Web Audio matches reference model (browser)**.
    - **Validates: Requirements 10.9, 3.3, 3.4, 5.1, 5.4, 10.2**

  - [ ]* 15.5 Performance measurement and optimisation
    - Measure render and metric run time of `runCoreTests()`; optimise only if a concrete problem is found.
    - _Requirements: 10.5, 10.6_

  - [ ]* 15.6 Python/SciPy reference implementation
    - Non-blocking, offline only, never bundled in the browser build. Requires a non-MSYS2 Python distribution where numpy and scipy install; ask the developer before installing anything. CLI parameters for carrier, modulation index, tone and BPF centre; JSON output of SINAD, NRE and THD.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5_

## Notes

- Tasks marked with `*` (all under task 15) are later hardening and can be skipped. None is a prerequisite for required tasks.
- Milestone 1 example tests are required (not marked `*`) by developer decision; they are plain Vitest tests in Node for pure TypeScript modules.
- Developer-approval gates: Node.js installation (1.1), first `npm install` (1.2), any `fast-check` or Playwright download (15.1, 15.4), any Python installation (15.6), and the speech clip source and licence (13.3).
- The agent does not start the dev server; the developer runs `npm run dev` manually.
- Tasks 7.2, 10.5, 13.3 and 13.4 are developer steps and cannot be completed by a coding agent.
- No game content: no story, Bobo character, art assets, i18n or extra features are in scope.
- Each task references requirement numbers for traceability.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["1.3"] },
    { "id": 3, "tasks": ["2.1", "3.1", "4.1"] },
    { "id": 4, "tasks": ["2.2", "3.2", "4.2"] },
    { "id": 5, "tasks": ["5.1"] },
    { "id": 6, "tasks": ["5.2", "5.3"] },
    { "id": 7, "tasks": ["6.1"] },
    { "id": 8, "tasks": ["6.2"] },
    { "id": 9, "tasks": ["6.3"] },
    { "id": 10, "tasks": ["7.1"] },
    { "id": 11, "tasks": ["7.2"] },
    { "id": 12, "tasks": ["8"] },
    { "id": 13, "tasks": ["9.1"] },
    { "id": 14, "tasks": ["9.2"] },
    { "id": 15, "tasks": ["9.3"] },
    { "id": 16, "tasks": ["10.1"] },
    { "id": 17, "tasks": ["10.2"] },
    { "id": 18, "tasks": ["10.3"] },
    { "id": 19, "tasks": ["10.4"] },
    { "id": 20, "tasks": ["10.5"] },
    { "id": 21, "tasks": ["11"] },
    { "id": 22, "tasks": ["12.1"] },
    { "id": 23, "tasks": ["12.2"] },
    { "id": 24, "tasks": ["13.1", "13.2"] },
    { "id": 25, "tasks": ["13.3"] },
    { "id": 26, "tasks": ["13.4"] },
    { "id": 27, "tasks": ["14"] },
    { "id": 28, "tasks": ["15.1", "15.2", "15.5", "15.6"] },
    { "id": 29, "tasks": ["15.3", "15.4"] }
  ]
}
```
