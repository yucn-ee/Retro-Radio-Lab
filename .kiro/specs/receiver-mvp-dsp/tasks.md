# Implementation Plan: receiver-mvp-dsp

## Overview

Implementation language: TypeScript (strict), as used by `design.md`. All new code lives in `src/receiver/` (pure TypeScript, no DOM, no import from `src/game-preview/*`), with tests under `tests/`. Milestone 1 modules (`renderSynthesis`, `renderReceiver`, `normalizeDetectorOutput`, `createPlayer`, `src/dsp/*`, `src/state/receiverState.ts`) are reused, not rewritten.

Batches run in priority order P0, P1, P2, P3. Inside P0, each top-level task is independently verifiable (Vitest in Node where possible, browser checks through the existing Milestone 1 test page `index.html`, never `game-preview.html`), so Codex can start integrating against the typed exports early.

Rules that apply to every task:

- Do not modify `src/game-preview/*`, `game-preview.html`, Codex assets or Codex branches. No Signal Generator, no sixth task, no eighth beat, no AudioWorklet, no continuous tuning.
- Before a task is marked complete, `npm.cmd run typecheck`, `npm.cmd test` (single run, no watch) and `npm.cmd run build` must pass. Never use `-ExecutionPolicy Bypass`.
- Agents do not commit, push, merge or deploy unless the developer asks. When the developer commits, the message references the task ID (for example `receiver-mvp-dsp 4.1`).
- Property-based tests use `fast-check` (minimum 100 runs) with the tag `Feature: receiver-mvp-dsp, Property N: <text>`. Each PBT sub-task appends a subsection to `docs/development-log.md` under "Property test results" with: pass/fail, seed, run count, and a representative shrunk counterexample (from a deliberately broken variant, or the real one if the test failed). Never invent a result.
- Dev-log entries keep three categories separate: feasibility verification, formal implementation, browser acceptance.
- Never present a mock, constant or random value as a DSP result; tag every exported datum `measured` or `illustrative`.

## Tasks

- [x] 1. [P0] Install fast-check as a devDependency
  - Run `npm.cmd install --save-dev --save-exact fast-check@<current stable version>` in the workspace root. Do not use `-ExecutionPolicy Bypass`.
  - Confirm `package.json` pins the exact version (no `^`) and that `package-lock.json` changed only for this package.
  - Add a one-line smoke test `tests/unit/fast-check-smoke.test.ts` that runs a trivial property so the toolchain is acceptance-testable on its own.
  - Record the installed version in `docs/development-log.md` (formal implementation section).
  - _Requirements: 17.1, 20.3_

- [x] 2. [P0] Documentation update before implementation (Requirement 19)
  - Update `docs/game-design/integration-contract.md` first: Receiver_State field table, Data_Tag rule, Update_Policy (commit events, `renderGeneration`, stale rule), five task events, `wait` beat change, Option B detector contract, Game_Dial step 1 kHz Codex action item, Req 21 no-silent-reset rule (withdraw open issue O-5). Provide typed, mock-free stubs for Codex.
  - Update `docs/project-brief.md`, `docs/game-design/story-rewrite.md` and `gameplay-flow.md` (Task D then Task E before the companionship wait; `detectorMode` timeline; raw versus judged explanation), and `docs/handoff.md`. Fix the 540 to 600 kHz dial range wherever repeated.
  - Do not claim real-time demodulation, continuous tuning or live filtering. Do not touch `src/game-preview/*`.
  - Steering rule 6 and `audio-cue-sheet.md` wording changes are done in task 11.2, once the band-pass really exists.
  - Ask the developer to confirm the Doc_Set before task 3 starts.
  - _Requirements: 19.1, 19.2, 19.3, 19.5, 19.6, 19.8, 19.9, 19.10, 4.1, 13.1, 13.2, 13.3, 13.12, 13.13, 21.2_

- [x] 3. [P0] Receiver_Core types and shared Receiver_State extension
  - [x] 3.1 Create `src/receiver/state.ts`, `src/receiver/dataInterface.ts` (types only: `DataTag`, `TaggedSeries`, `RenderResult`, `DetectorMetrics`, `TaskResult`, `STATION_SEARCH_VIEW` tagged `illustrative`) and `src/receiver/index.ts`
    - Extend `ReceiverStateData` with `power`, `tuningKhz` (default 820), `volume`, `rfBandwidthSetting`, `antennaAngleDeg`, `serviceMode`, `detectorMode`, `detectorTauUs` (default 1000, range [20, 2000]), `audioLpfCutoffHz` (default 6000, range [1200, 6000]). Extend the existing `receiverState.ts` pattern (allow-list of keys, `RangeError` and unchanged state on invalid patch, snapshot iteration of subscribers); do not replace it.
    - Implement `deriveM1State` as a pure function with a temporary stub for the tuning mapper import that is replaced in task 5.1; keep `bpfCenterHz`, `bpfBandwidthHz`, `bpfSections`, `outputGain` derived.
    - No import from `src/game-preview/*`, DOM or `window`. Add TSDoc (type, unit, range, update trigger, frequency mapping) for every exported field.
    - Acceptance: `npm.cmd test` passes example tests for defaults, `RangeError` on every new field, unknown-key drop, throwing-subscriber isolation and JSON round trip; typecheck and build pass.
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 3.1, 3.2, 3.3, 3.8_

  - [x]* 3.2 Write property test for Receiver_State validation and round trip
    - **Property 11: Receiver_State extension validation and round trip**
    - **Validates: Requirements 2.3, 2.4, 2.6, 2.7, 2.8**
    - Record results and a representative shrunk counterexample in `docs/development-log.md`.

- [x] 4. [P0] Tuning_Mapper (1 kHz step, two windows, guard 1085)
  - [x] 4.1 Create `src/receiver/tuningMapper.ts`
    - `GAME_DIAL = { min: 600, max: 1600, step: 1 }`, `STATION_WINDOWS` (A 1075-1084 around 1080 to 8000 Hz; B 1086-1095 around 1090 to 16000 Hz; 400 Hz per dial-kHz), `GUARD_DIAL_KHZ = 1085`, `mapDialToScaled`, `scaledOffsetHz`.
    - Off-band policy: `onBand = false` for 1085 and every dial value outside both windows; `centreHz` held at the nearest window edge value (6000, 9600, 14400 or 18000 Hz); never throws.
    - Wire `deriveM1State` in `state.ts` to the real mapper (replace the stub from 3.1).
    - Acceptance: unit tests for anchors (1080 to 8000, 1090 to 16000), linearity, guard 1085, all 1001 dial values resolve, and `GAME_DIAL` equals the values in `src/game-preview/radio-settings.ts` read as text (no import) except `step`, which is asserted as 1 here and recorded as the Codex action item.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.15, 2.2_

  - [x]* 4.2 Write property test for tuning mapper linearity and anchors
    - **Property 1: Tuning_Mapper linearity and station anchors**
    - **Validates: Requirements 4.2, 4.3, 4.5, 4.8**
    - Record results and shrunk counterexample in `docs/development-log.md`.

- [x] 5. [P0] RF filter set with boundary policy
  - [x] 5.1 Create `src/receiver/rfFilter.ts`
    - `RF_FILTER_TABLE` (wide 14000 Hz x3, medium 5000 Hz x4, narrow 3000 Hz x4), `EDGE_MARGIN_HZ = 500`, `effectiveBandwidthHz(centre, nominal) = min(nominal, 2*(centre-500), 2*(23500-centre))`, `bpfSosForSetting` designed from the effective bandwidth via `designButterworthBandpass`, `rfFilterResponse` via `sosResponse`.
    - Update `deriveM1State` so `bpfBandwidthHz` and `bpfSections` come from the table (effective bandwidth at the mapped centre).
    - Acceptance: unit tests that medium at 8000/16000 Hz equals the Milestone 1 5000 Hz design, ordering wide > medium > narrow, WIDE clamps at dial 1075-1078 and 1092-1095, and a table dump script output for all 1001 dial values and 3 settings (lower edge, upper edge, effective bandwidth, margins) is saved as the data for Technical_Review §6a; no throw anywhere.
    - _Requirements: 5.1, 5.2, 5.3, 5.10, 5.13, 4.17_

  - [x]* 5.2 Write property test for legal filter parameters at all 1001 dial positions x 3 settings
    - **Property 2: RF_Filter legality and Nyquist margin for every dial position and setting**
    - Enumerate every dial value 600..1600 and every setting; assert positive effective bandwidth not above nominal, both edges inside [500, 23500] Hz, poles inside the unit circle, never throws.
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.10**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [x]* 5.3 Write property test and regression for target retention
    - **Property 4: RF_Filter target retention**
    - Also add the Milestone 1 regression: `runCoreTests` still passes with `rfBandwidthSetting = "medium"` at the Station A and B tunings (ACR 43.5 dB within 1 dB).
    - Scope (developer-approved): Basic_Retention at perfect tuning only (centre on the target carrier, carrier ± 1000 Hz within 3 dB). The 1700 Hz Speech_Fidelity is a separate measure judged by the Task B and Task C evaluators (task 15), not by this property.
    - **Validates: Requirements 5.4, 17.4**
    - Record results and shrunk counterexample in `docs/development-log.md`.

- [x] 6. [P0] Render scheduler with debounce and renderGeneration stale guard
  - [x] 6.1 Create `src/receiver/renderScheduler.ts`
    - `createRenderScheduler({ run, debounceMs = 150 })` with monotonic generation, debounce reset on each commit, at most one in-flight plus one pending request (older pending replaced), discard of any result whose generation is not the latest requested, `onResult` subscription. Injectable timer so tests run without real time.
    - Immediate controls stay readable from `ReceiverState.get()` and never wait on the scheduler. No per-animation-frame renders.
    - Acceptance: Node unit tests with a fake `run` that resolves out of order show only the newest result is published; failed run keeps the previous result marked `stale: true` and fires the error callback.
    - _Requirements: 18.1, 18.2, 18.4, 18.5, 18.6, 18.7, 18.10, 3.6_

  - [x]* 6.2 Write property test for the stale-result guard
    - **Property 15: Render_Generation stale-result guard**
    - Arbitrary interleavings of requests and resolutions; a resolved older generation never overwrites the published result.
    - **Validates: Requirements 18.5, 18.6, 18.7**
    - Record results and shrunk counterexample in `docs/development-log.md`.

- [x] 7. [P0] Receive-chain render reusing Milestone 1 (ideal detector mode)
  - [x] 7.1 Create `src/receiver/renderPipeline.ts`
    - Build one commit-triggered render from a `ReceiverStateData` snapshot by calling `renderSynthesis`, `renderReceiver` and `normalizeDetectorOutput` unchanged in signature, using the derived Milestone 1 fields and `detectorMode = "ideal"`. `power = false` renders nothing. `volume` is playback gain only and never changes the render.
    - Off-band tuning renders the Noise_Source only, so the player hears DSP static. Use a minimal seeded noise function now (`generateNoise` in `src/receiver/noiseSource.ts`, seed 12345, sigma 0.022, deterministic); task 12.2 extends this file with SNR helpers.
    - Wrap in `publishRenderResult(state, generation)` returning a `RenderResult` skeleton; fields filled by later tasks stay absent or `null`, never faked.
    - Acceptance: Node tests run the pure parts (derivation, power-off, volume invariance); the browser check is in 8.4.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 4.12, 9.1, 9.2_

  - [x] 7.2 Create `src/receiver/cues.ts` for station cues using `createPlayer`
    - `rx.whistle.1090` (demodulated 1400 Hz tone from Station B), `rx.station.id` (Station A speech, pre-filtered at 1700 Hz, through the existing speech path), DSP static for off-band, loop buffers with first/last sample discontinuity at most 0.01 of peak, and a source label on every cue (`AM pipeline render`, `pre-generated DSP output`, `pre-recorded audio`, `playback mix`). Lazy `AudioContext` start on user gesture only.
    - Acceptance: Node unit tests for loop-boundary discontinuity and labels; browser audition in task 8.4.
    - _Requirements: 6.5, 6.6, 6.7, 6.8, 6.14_

  - [x]* 7.3 Write unit tests for the receive chain
    - Test power-off silence, volume invariance of the render, off-band noise-only result, station A render passes the Milestone 1 core checks, and cue labels.
    - _Requirements: 6.3, 6.4, 6.8, 4.12_

- [x] 8. [P0] Measured spectra, filter response, Data_Tag and published result
  - [x] 8.1 Create `src/receiver/spectra.ts` and complete `publishRenderResult` in `dataInterface.ts`
    - `rfInputSpectrum` and `rfFilteredSpectrum` by Hann FFT (`src/dsp/fft.ts`) on the composite RF buffer and on the RF_Filter tap with the same settings, axis in scaled Hz, at most 5.86 Hz resolution, floor at most -100 dBFS. `filterResponse` from `sosResponse` of the current state (analytic, also readable on state change). `tuningOffsetHz` from the measured carrier peak minus `bpfCenterHz`, plus the same offset in dial-kHz. `amWaveform`, `referenceEnvelope`, `detectorOutput`, `postChainOutput` (the Milestone 1 Detector_Chain output in `"ideal"` mode), `audioOutput`.
    - First apply the canonical data interface to `src/receiver/dataInterface.ts` (design.md DSP_Data_Interface, Req 3.10): add `SeriesAxis`, `Spectrum`, `FilterResponse`, `ReceptionMetrics`; extend `TaggedSeries<T>` with `unit: string` and `axis: SeriesAxis | null`; change `signalStrengthDb` and `snrDb` from `number` to `TaggedSeries<number> | null`; change `tuningOffsetHz` from `number` to `TaggedSeries<number>` and add `tuningOffsetDialKhz: TaggedSeries<number>`; change `detectorMetrics` to `TaggedSeries<DetectorMetrics> | null`; add `receptionMetrics: TaggedSeries<ReceptionMetrics>`; give every `STATION_SEARCH_VIEW` entry `unit: "dial kHz"` and `axis: null`. Missing values are `null` only, every key always present; P0 required fields and the P1-null fields are listed in the design presence rules.
    - Tag every series `measured` only when computed from this snapshot's render; `STATION_SEARCH_VIEW` stays `illustrative`. NaN or Infinity throws `StageError` naming the stage. Expose `onRenderResult` and `onRenderError`.
    - Acceptance: Node tests that a synthesized station carrier peak in `rfInputSpectrum` equals `20*log10(A_c*antennaGain)` within 0.5 dB (gain 1 until task 12), carrier within 1 Hz of the mapped carrier, and that arrays are finite.
    - _Requirements: 3.4, 3.5, 3.6, 3.8, 3.9, 3.10, 4.11, 4.14, 4.15, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7_

  - [x]* 8.2 Write property test for FFT frequency-axis correctness
    - **Property 3: FFT frequency-axis correctness**
    - **Validates: Requirements 7.1, 7.2, 7.5**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [x]* 8.3 Write property test for Data_Tag faithfulness
    - **Property 16: Data_Tag faithfulness**
    - **Validates: Requirements 3.8, 3.9, 4.8**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [x] 8.4 Extend the Milestone 1 test page (`index.html` and its script under `src/`) with a Receiver_Core section
    - Add controls for dial (1 kHz step), RF bandwidth, power, volume and a Render button that calls `publishRenderResult` and draws the local spectrum, filter response and tag labels (axes labelled "Simulated RF (scaled Hz)" and "Dial kHz"). Add buttons to audition `rx.whistle.1090`, `rx.station.id` and DSP static.
    - Do not touch `game-preview.html` or `src/game-preview/*`. Record the manual browser acceptance steps and outcome in `docs/development-log.md` under "Browser acceptance" (not fabricated if not run).
    - _Requirements: 3.5, 4.11, 6.5, 6.6, 7.1, 7.2, 17.7_

- [x] 9. [P0] Checkpoint - Ensure all tests pass
  - Ensure `npm.cmd run typecheck`, `npm.cmd test` and `npm.cmd run build` pass. Confirm `src/receiver/` has no import from `src/game-preview/*`, DOM or `window`. Ask the user if questions arise.

- [ ] 10. [P0] Scheduled verification tasks (do not block P0 development)
  - [x] 10.1 Create `scripts/reference/` Python scripts and the Node comparison test for the RF band-pass
    - `scripts/reference/bandpass_reference.py` (SciPy `butter(..., output="sos")`) writes `tests/reference/bandpass.json` for the three settings at several centres. A Node test compares `sosResponse` of `bpfSosForSetting` to the JSON within 0.1 dB when the JSON exists.
    - The environment currently lacks NumPy and SciPy. Do not fabricate the JSON. If it cannot be generated, the test is skipped with an explicit "pending" message, and the limitation plus the exact manual procedure (`py -m pip install numpy scipy`, then run the script) is recorded in `docs/receiver-mvp-technical-review.md` §14a and `docs/development-log.md` as "cross-check pending".
    - _Requirements: 17.2, 17.3, 5.11_

  - [x] 10.2 Add a browser check page section comparing `IIRFilterNode.getFrequencyResponse` with analytic `sosResponse`
    - In the Milestone 1 test page, for WIDE/MED/NARROW at Station A and B centres on a 5 Hz grid, display the maximum difference in dB and a pass/fail against 0.1 dB. Procedure recorded in the Technical_Review; the Chrome result is entered only after a real run (browser acceptance, pending until run).
    - _Requirements: 5.11, 17.7_

  - [x] 10.3 Add a browser short-block render latency measurement to the test page
    - Run the interactive preview render (1 s or less) N times, display the median and worst time, and record the result in Technical_Review §12. If the median exceeds 1500 ms, record the proposed reduction (shorter window, fewer sections, cached noise) and the debounce constant decision for `renderScheduler.ts`. Result pending until run in Chrome; never invented.
    - _Requirements: 18.3, 18.4, 18.8, 18.9, 17.7_

  - [~] 10.4 Add a browser 35 s Final_Broadcast render time and peak memory measurement to the test page
    - Runs after task 16.1 exists. Follow Technical_Review §11 steps; record time and memory in Chrome, and decide the pre-render branch of Requirement 6.12 (more than 10 s on the reference machine). Result pending until run.
    - _Requirements: 6.11, 6.12, 17.7_

- [x] 11. [P0] Documentation sync after the P0 batch
  - [x] 11.1 Sync `docs/game-design/integration-contract.md` with the implemented `src/receiver/` exports
    - Match the shipped type names, field ranges, `deriveM1State`, scheduler behaviour, cue labels and tag rules. List any difference from the earlier stub as a change note for Codex.
    - _Requirements: 19.2, 19.3, 3.3_

  - [x] 11.2 Update `.kiro/steering/project-rules.md` DSP rule 6 and `docs/game-design/audio-cue-sheet.md`
    - State that WIDE/MED/NARROW now drive the real Butterworth band-pass (nominal 14000/5000/3000 Hz with clamped effective bandwidth), only after tasks 5.1 and 5.2 pass. Correct the dial range to 600-1600, record the Final_Broadcast calibrated-chain rule and cue labels; distinguish the whistle-leak playback mix gain from the measured DIR of each setting.
    - Do not claim real-time demodulation, continuous tuning or live filtering.
    - _Requirements: 19.4, 19.7, 19.9_

  - [x] 11.3 Write the P0 entry in `docs/development-log.md`
    - Sections "Feasibility verification", "Formal implementation" (task IDs, test counts, command results) and "Browser acceptance" (done or pending), kept separate.
    - _Requirements: 17.7, 17.10_

- [x] 12. [P1] Antenna model, noise source and measured SNR (Task A; Task A removed from the MVP 2026-11-30, see 12.7)
  - [x] 12.1 Create `src/receiver/antennaModel.ts`
    - `antennaGain(angle, bearing) = max(|cos(bearing-angle)|, 0.05)`, `BEARING_TARGET_DEG = 30`, `BEARING_INTERFERER_DEG = 70`, `signalStrengthDb`. Document model limits in TSDoc (single plane, no ground effect, no polarisation loss, 180 degree range).
    - _Requirements: 8.1, 8.2, 8.5, 8.6, 8.8, 8.9, 8.10_

  - [x] 12.2 Complete `src/receiver/noiseSource.ts` and add `src/receiver/snr.ts`
    - Keep the seeded Box-Muller generator from 7.1. Add the peak guard (`StageError("bpf")` if the composite RF peak reaches 1.0) and SNR from three renders (target only, noise only, combined) over the steady-state window. Antenna angle never changes noise amplitude.
    - _Requirements: 9.1, 9.2, 9.3, 9.6, 9.7, 8.4_

  - [x] 12.3 Wire antenna gain per station and SNR into `renderPipeline.ts`
    - Apply a per-station gain before summing, report `signalStrengthDb` and measured `snrDb` in `RenderResult`, and make the `rfInputSpectrum` carrier check use `20*log10(A_c*antennaGain)`. Extend the test page to show them.
    - Acceptance: at the best angle with correct tuning SNR is at least 25 dB and at the worst at most 10 dB (provisional); record measured values in the Technical_Review.
    - _Requirements: 8.3, 8.4, 8.7, 9.3, 9.6, 7.6_

  - [x]* 12.4 Write property test for antenna gain bounds, symmetry and noise independence
    - **Property 5: Antenna gain bounds, symmetry and noise independence**
    - **Validates: Requirements 8.1, 8.4, 8.9**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [x]* 12.5 Write property test for SNR superposition linearity
    - **Property 7: SNR superposition linearity**
    - **Validates: Requirements 9.4**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [x]* 12.6 Write property test for noise power versus bandwidth
    - **Property 8: Noise power scales with bandwidth**
    - **Validates: Requirements 9.5**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [-] 12.7 MVP scope change: fixed antenna, no Task A (developer decision 2026-11-30)
    - New `src/receiver/antennaPolicy.ts` (`MVP_ANTENNA_POLICY` fixed gains A = B = 1, `DIRECTIONAL_ANTENNA_POLICY`, `antennaGainsFor`). `planRender(state, antenna)`; `runRenderChain` / `publishRenderResult` / `requestRender` use the fixed policy. `antennaAngleDeg` kept in Receiver_State, not read by story renders. `antennaModel.ts`, its tests and tasks 12.1-12.6 stay for future use.
    - Keep the Noise_Source, measured SNR, Station B whistle and DIR. Re-verify Task C with the fixed gains (`tests/unit/taskCFixedAntenna.test.ts`) and the fixed policy itself (`tests/unit/antennaPolicy.test.ts`).
    - Sync requirements, design, tasks, integration contract, gameplay flow, project brief and steering. Task B to E keep their letters.
    - Pending: developer test run.
    - _Requirements: 8 (retained, not MVP), 9, 13, 21_

- [x] 13. [P1] RC detector and Service_Mode test signal (Task D)
  - [x] 13.1 Create `src/receiver/rcDetector.ts`
    - Pure `rcDetect(x, tauUs, fs)`, `rcDecayFactor`, `detectorChain` (Milestone 1 `DETECTOR_LPF_HZ`/`DETECTOR_HPF_HZ` constants imported from `src/audio/receiver.ts`). Non-finite input or tau outside [20, 2000] throws (`StageError("detector")` or `RangeError`).
    - _Requirements: 10.1, 10.2, 10.4, 10.19_

  - [x] 13.2 Create `src/receiver/detectorMetrics.ts`
    - `alignedTrackingError` (integer lag within +-8 samples, 0.1-sample linear refinement, DC removal, least-squares gain; silent output returns `Infinity`), `detectorEfficiency`, `rawRippleRatio`.
    - _Requirements: 10.8, 10.10, 10.15_

  - [x] 13.3 Create `src/receiver/serviceSignal.ts` and the Broadcast_Check_Clip helper
    - `SERVICE_SIGNAL = { carrierHz: 8000, toneHz: 1200, modIndex: 0.6, carrierAmplitude: 0.25 }`, `serviceStationConfig()` for `renderSynthesis`, and a Broadcast_Check_Clip (at most 5 s, Station A, m 0.8) built from the Final_Broadcast speech buffer. Missing clip throws `SpeechClipMissingError` and leaves Task D NOT_YET (`taskD.broadcastUnavailable`); no fabricated metric.
    - _Requirements: 10.6, 10.7, 10.17, 3.7_

  - [x] 13.4 Add `detectorMode = "rc"` to `renderPipeline.ts`
    - In `"rc"` mode run `rcDetect` then `detectorChain` on the RF_Filter tap, then (later) hiss, `normalizeDetectorOutput`, Audio_LPF, using the same chain for Station A/B, Service_Mode and the Final_Broadcast. `"ideal"` mode unchanged. In Service_Mode feed only the service signal (no antenna, no noise, no Station A/B). Publish `detectorOutput` (raw), `postChainOutput` (judged), `referenceEnvelope`, `detectorMetrics` (raw and judged, broadcast check without Audio_LPF during Task D). Extend the test page with a Tau control and the raw versus judged traces.
    - Acceptance (provisional until measured in the build): joint pass region about 158-335 us at carrier phase 0 (service tone: post-chain TE at most 0.08; eta at least 0.708; broadcast TE at most 0.10, eta at least 0.708); record measured edges at carrier phases 0, 15, 30 and 45 degrees in the Technical_Review.
    - _Requirements: 10.3, 10.4, 10.5, 10.6, 10.8, 10.12, 10.13, 10.14, 10.16, 10.18, 6.2, 6.9_

  - [ ]* 13.5 Write property test for RC detector boundedness and finiteness
    - **Property 9: RC_Detector boundedness and finiteness**
    - **Validates: Requirements 10.1, 10.19**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [ ]* 13.6 Write property test for RC detector reference recurrence
    - **Property 10: RC_Detector matches the reference recurrence**
    - **Validates: Requirements 10.20**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [ ]* 13.7 Write property test that detector output grows with Tau
    - **Property 18: Detector output grows with Tau**
    - **Validates: Requirements 10.10**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [ ]* 13.8 Write property test for delay-aligned Tracking_Error
    - **Property 19: Delay-aligned Tracking_Error ignores delay, gain and offset**
    - **Validates: Requirements 10.15**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [ ]* 13.9 Write unit tests for the Task D regression numbers
    - Clean service tone and Broadcast_Check_Clip at carrier phase 0: Tau 200 us passes; 100 us fails with weak output (eta about 0.64); 400 us fails with clipping (post-chain TE about 0.11); edges within one grid step of 158 and 335 us. Default Tau 1000 us is NOT_YET. Changing `detectorTauUs` changes the rc-mode output; in ideal mode it does not.
    - _Requirements: 10.10, 10.11, 10.12, 10.13, 10.16_

- [x] 14. [P1] Hiss source and Audio_LPF (Task E)
  - [x] 14.1 Create `src/receiver/hissSource.ts`
    - Seeded (777) shaped noise, 3000 Hz high-pass and 10000 Hz low-pass (order 4 each), RMS fixed at -18 dB relative to the voice component of the Reference_Envelope through the Detector_Chain (not taken from the detector output). Document the physical story and Nyquist margin.
    - _Requirements: 11.3, 11.4, 11.5_

  - [x] 14.2 Create `src/receiver/audioLpf.ts`
    - `audioLpfSos(cutoffHz)` as an 8th-order Butterworth low-pass via `designButterworthLowpass`, analytic response, independent of `detectorTauUs`.
    - _Requirements: 11.1, 11.2, 11.11_

  - [x] 14.3 Add hiss injection and Audio_LPF to `renderPipeline.ts`
    - Order: Detector_Chain, hiss, `normalizeDetectorOutput`, Audio_LPF. Expose pre-filter and post-filter audio waveform and spectrum, hiss reduction and voice loss at 1000 and 1700 Hz, and the Broadcast_Safety_Check re-run with the player's cutoff (`broadcastIncludesAudioLpf = true` during Task E). Extend the test page with a cutoff control.
    - Provisional Pass_Region [1725, 2425] Hz (hiss reduction at least 20 dB, voice loss at most 3 dB); record measured values.
    - _Requirements: 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.13, 11.14, 10.14_

  - [ ]* 14.4 Write property test for noise and hiss determinism
    - **Property 6: Noise and hiss determinism**
    - **Validates: Requirements 9.2, 11.4**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [ ]* 14.5 Write property test for Audio_LPF and RC_Detector independence
    - **Property 12: Audio_LPF and RC_Detector independence**
    - **Validates: Requirements 11.2, 10.14**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [ ]* 14.6 Write property test for the single rc-mode pipeline
    - **Property 17: One detector pipeline for every input in rc mode**
    - **Validates: Requirements 6.2, 6.9, 10.4, 10.5, 11.1**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [ ]* 14.7 Write property test for fixed hiss level
    - **Property 21: Hiss level is fixed, not taken from the detector output**
    - **Validates: Requirements 11.5, 10.10**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [ ]* 14.8 Write unit tests for Task E numbers
    - Tau 300 us and cutoff 2000 Hz pass the broadcast check; Tau 400 us gives `taskE.broadcastDistorted`; default cutoff 6000 Hz is NOT_YET.
    - _Requirements: 11.7, 11.13, 11.14_

- [ ] 15. [P1] Task_Evaluators (MVP: B, C, D, E; `evaluateTaskA` kept, not used by the story)
  - [-] 15.1 Create `src/receiver/taskEvaluators.ts`
    - `evaluateTaskA(snrDb)` (SNR at least 20 dB with correct tuning, no dependence on `rfBandwidthSetting`), `evaluateTaskB(levelLossDb1000, fidelityDeltaDb)` (level loss at most 3 dB and Speech_Fidelity change at least -3 dB versus perfect tuning; no offset-to-bandwidth condition), `evaluateTaskC(dirDb, fidelity1700Db)` (DIR at least 30 dB and `fidelity1700Db` at least -3 dB; this is the Speech_Fidelity gate, not the Basic_Retention of Property 4), a `null` input gives `NOT_YET` with a `.unavailable` reason key; this task also computes `levelLossDb1000`, `fidelity1700Db` and `fidelityDeltaDb` in `receptionMetrics` (perfect-tuning reference render of the same setting), `evaluateTaskD` and `evaluateTaskE` per design. Pure functions reading only measured metrics, never a hard-coded knob value. Each `NOT_YET` returns the failing metric key and its shortfall.
    - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 12.9, 12.10, 12.13_

  - [-] 15.2 Add `withConsecutivePass` to `taskEvaluators.ts`
    - Two consecutive qualifying commit renders are required before PASS is reported, independent of wall-clock time.
    - Added with the task result interface: `src/receiver/taskMonitor.ts` (`evaluateMvpTask` with context checks, `createTaskMonitor`, `MVP_TASK_IDS`, `BEAT_TASK_GATES`) and `onTaskResults` / `getTaskResults` / `requestRender(state, { broadcastIncludesAudioLpf })` in `dataInterface.ts`. Stale copies, duplicate or older generations and renders requested before power off never count. Tests: `tests/unit/taskMonitor.test.ts`. Pending: developer test run.
    - _Requirements: 12.11, 21.5_

  - [-]* 15.3 Write unit tests for Task B offset and the storm scenario
    - Task B: offset 0 passes for every setting; Pass_Region from Technical_Review §6a/T5 at Station A (corrected 2026-11-30): WIDE k = -5..+4, MEDIUM k = -5..+4, NARROW k = -2..+2 (k in dial-kHz, 400 Hz each); re-measure with the shipped evaluator point by point against the T5 record and record the numbers. Keep real failing positions (NARROW k = -5, -4, -3, +3, +4) and off-band positions as counterexamples. Storm (MVP, fixed antenna A = B = 1): `wide` carried over from `static` gives Task C NOT_YET (DIR below 30 dB); `medium` passes; `narrow` fails the Speech_Fidelity gate (`fidelity1700Db` about -6.6 dB). Record any difference between measured and expected honestly as a trade-off.
    - Written: `tests/unit/taskCFixedAntenna.test.ts` (also the Task B to Task C flow check). First run: Task C storm scenario passed; Task B failed on the old, mis-transcribed MEDIUM/NARROW regions (development log 2026-11-30). Corrected; pending: developer re-run and the measured numbers.
    - _Requirements: 4.16, 5.9, 21.3, 21.4_

  - [-]* 15.4 Write property test for evaluator threshold boundaries
    - **Property 13: Task_Evaluator threshold boundaries**
    - **Validates: Requirements 10.8, 10.12, 11.13, 12.2, 12.3, 12.4, 12.5, 12.6, 12.10**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [-]* 15.5 Write property test for two consecutive passes
    - **Property 14: Two consecutive passes required**
    - **Validates: Requirements 12.11**
    - Record results and shrunk counterexample in `docs/development-log.md`.

- [ ] 16. [P1] Final broadcast through the player's calibrated chain
  - [x] 16.1 Create `src/receiver/finalBroadcast.ts`
    - 2026-11-30 update: fixed MVP antenna (`MVP_ANTENNA_POLICY`), the player's tuning (RF_Filter centre from the dial; off-band noise only, Station B tuning gives the whistle station), `FinalBroadcastCancelledError` and `AbortSignal` checks between stages, pre-render `cancel()` / `restart()` / `isStale()` with run ids, `finalBroadcastParamsOf`, `messageSource` (`FINAL_BROADCAST_STAND_IN_SOURCE` for the default loader). Accepted on the developer's targeted run (development log, Task 16); typecheck, full suite and build to pass before the commit. The Nov. 4 sign-off audio and the Chrome timing (10.4) remain open.
    - Render the Nov. 4 sign-off (Station A, 8000 Hz, m 0.8) through the antenna, noise, RF_Filter, rc detector at the live `detectorTauUs`, hiss, Audio_LPF at the live cutoff, using one long render or sequential chunk renders. Never play the clean source file. If the measured render exceeds 10 s (task 10.4 decides), expose a pre-render with a loading state and start playback only after it resolves. Label the output `AM pipeline render`.
    - _Requirements: 6.9, 6.10, 6.12, 6.13, 13.8_

  - [x]* 16.2 Write unit tests for the final broadcast
    - Written: `tests/unit/finalBroadcast.test.ts` (reproducible two-tone test signal, not broadcast material; tone-fit SINAD quality metric; Task D x E pass-region corners; failing settings; calibration, antenna, off-band; pre-render loading, cancel, supersede, stale, error; 35 s render and mid-render cancel in Node). `src/receiver/finalBroadcast.test.ts` is outside the vitest include pattern and never ran; kept compiling, delete on the developer's decision. Developer run: 17 tests passed; corners 18.82-19.76 dB, calibrated 19.31 dB, failing settings 11.81 / 16.08 / 1.11 dB, 35 s tail 19.47 dB.
    - Changing `detectorTauUs` changes the final broadcast output in rc mode; the clean source buffer is never returned; loading state precedes playback.
    - _Requirements: 6.9, 6.10, 6.13_

- [~] 17. [P1] Checkpoint - Ensure all tests pass
  - Ensure typecheck, `npm.cmd test` and `npm.cmd run build` pass. Confirm provisional thresholds (Task C DIR 30 dB with the fixed antenna, Task D region, Task E region; Task A SNR 20 dB is no longer an MVP gate) are recorded with measured values in the Technical_Review. Ask the user if questions arise.

- [ ] 18. [P1] Documentation and verification sync after the P1 batch
  - [~] 18.1 Sync `docs/game-design/integration-contract.md` with P1 exports
    - Task evaluator signatures and reason keys, `detectorMode` timeline and latch, raw versus judged fields, final broadcast API, no-silent-reset rule.
    - _Requirements: 19.2, 21.2, 21.6_

  - [~] 18.2 Write the P1 entry in `docs/development-log.md`
    - Separate sections for feasibility, formal implementation and browser acceptance; list every provisional threshold with its measured confirmation.
    - _Requirements: 17.7, 17.8, 17.10_

  - [~] 18.3 Extend `scripts/reference/` and the Node comparison tests for the RC recurrence, Audio_LPF and loop gain
    - Same rules as 10.1: reproducible scripts, JSON only from a real run, tests skip with a "pending" message while NumPy/SciPy are missing, limitation reported, nothing fabricated.
    - _Requirements: 17.2, 17.3, 10.20, 11.11_

- [ ] 19. [P2] Story director support code in `src/receiver/` (no game-preview changes)
  - [-] 19.1 Create `src/receiver/storyDirector.ts`
    - 2026-11-30: written against Codex's `GameSessionPort` (8ecf430). `connectStoryDirector(port, options)`, seven beats, gates from confirmed Task Monitor results (B, C, D, E), hidden companionship wait, Task 16 pre-render with stale / cancel / interrupted / unavailable handling, six illustrations and eleven notebook ids aligned with Codex. Tests: `tests/unit/storyDirector.test.ts`. Pending: developer test run.
    - Pure, DOM-free state machine over the seven beats and the MVP tasks B to E (`BEAT_TASK_GATES`, confirmed results from `onTaskResults`; no Task A): task gating of beats (`static` waits for Task B only), `detectorMode` set to `"rc"` on Task D entry and latched, `wait` order Task D then Task E then companionship wait (hidden accumulated tuned time, no countdown), `requestRender(state, { broadcastIncludesAudioLpf: true })` during Task E, `farewell` locked until Tasks B to E PASS and the wait completes, closes the Service_Analyzer after D and E. Never resets any control parameter on a beat transition; any change that affects reception quality emits an observable response event (caption key or meter change), never a silent change. No new beat, task or stage. Codex consumes it; do not edit `src/game-preview/*`.
    - _Requirements: 13.4, 13.5, 13.6, 13.7, 10.3, 21.2, 21.5, 21.6_

  - [-]* 19.2 Write property test for Task A independence and no silent reset
    - **Property 22: Task A is independent of the RF_Filter setting; no silent parameter reset**
    - MVP: only the no-silent-reset part is required; the Task A part is future-only (Task A removed 2026-11-30).
    - Written: `tests/unit/storyDirector.property.test.ts` (seed 20260422, 100 runs, host mutant `resetsFilter`). Pending: developer test run.
    - **Validates: Requirements 21.1, 21.2**
    - Record results and shrunk counterexample in `docs/development-log.md`.

  - [-]* 19.3 Write property test for the detectorMode latch
    - Written: `tests/unit/storyDirector.property.test.ts` (seed 20260420, 100 runs, host mutant `unlatchesDetector`). Pending: developer test run.
    - **Property 20: detectorMode latch**
    - **Validates: Requirements 10.3**
    - Record results and shrunk counterexample in `docs/development-log.md`.

- [ ] 20. [P2] Picture-book cutscene spec support (data only)
  - [~] 20.1 Create `src/receiver/cutscenes.ts` with typed data for at most six illustrations
    - Each entry: id, beat, caption i18n key, file name convention. The storm cut-off reuses illustration 3 with no seventh entry; the host appears in none. No images, no player.
    - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5, 14.6_

- [ ] 21. [P2] Notebook tutorial content data and unlock conditions
  - [~] 21.1 Create `src/receiver/notebook.ts` with the twelve pages as data
    - Page ids, English text keys, everyday explanation, operation hint, optional advanced section, unlock condition from a beat or task state. "Envelope Detection" and "RC Time Constant" explain that raw ripple is expected and removed by later filtering, that large Tau clips falling edges, and that small Tau gives a weak signal; never claim ripple alone makes Tau wrong. No art.
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6, 15.7_

  - [ ]* 21.2 Write unit tests for the cutscene and notebook data
    - At most six cutscenes; twelve notebook pages; every unlock condition refers to an existing beat or task; no page requires a calculation.
    - _Requirements: 14.1, 15.1, 15.3, 15.4_

- [~] 22. [P2] Documentation sync after the P2 batch
  - Sync `integration-contract.md` with the story director, cutscene and notebook exports. Write the P2 entry in `docs/development-log.md` with the three separate categories.
  - _Requirements: 19.2, 17.7_

- [~] 23. [P2] Checkpoint - Ensure all tests pass
  - Ensure typecheck, `npm.cmd test` and `npm.cmd run build` pass. Ask the user if questions arise.

- [ ] 24. [P3] Optional: free experiment mode and extra visuals (cut first)
  - [ ]* 24.1 Create `src/receiver/experimentMode.ts`
    - All control parameters adjustable with no task gating; story progress and evaluator results unchanged by experiment actions; no Signal Generator.
    - _Requirements: 16.1, 16.2, 16.3, 16.4_

  - [ ]* 24.2 Create `src/receiver/visualHelpers.ts`
    - Data-only helpers for extra analyzer visuals (waveform decimation, spectrum peak labels); tags preserved, no new DSP claims.
    - _Requirements: 16.4, 3.8_

- [~] 25. Final checkpoint - Ensure all tests pass
  - Ensure typecheck, `npm.cmd test` and `npm.cmd run build` pass. Confirm no file under `src/game-preview/*`, `game-preview.html` or Codex assets changed. Ask the user if questions arise.

## Notes

- Tasks marked `*` are optional. All of P3 is optional and cut first.
- Browser-only results (Chrome timing, `getFrequencyResponse` comparison, whistle audibility) stay "pending" until actually run. SciPy/NumPy cross-checks stay "pending" while the packages are missing. Nothing is fabricated.
- Property numbers refer to `design.md` Correctness Properties. Each property has exactly one PBT sub-task.
- Same-file edits (`renderPipeline.ts`, `index.html` test page, `docs/development-log.md`, `integration-contract.md`) are in separate waves.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2"] },
    { "id": 2, "tasks": ["3.1"] },
    { "id": 3, "tasks": ["3.2", "4.1", "6.1"] },
    { "id": 4, "tasks": ["4.2", "5.1"] },
    { "id": 5, "tasks": ["5.2", "7.1"] },
    { "id": 6, "tasks": ["5.3", "7.2", "8.1"] },
    { "id": 7, "tasks": ["6.2", "7.3", "8.4"] },
    { "id": 8, "tasks": ["8.2"] },
    { "id": 9, "tasks": ["8.3"] },
    { "id": 10, "tasks": ["9"] },
    { "id": 11, "tasks": ["10.1", "10.2", "11.1", "11.2", "12.1", "12.2", "13.1", "13.2"] },
    { "id": 12, "tasks": ["10.3", "11.3", "12.3", "13.3"] },
    { "id": 13, "tasks": ["12.4", "13.4", "14.1", "14.2"] },
    { "id": 14, "tasks": ["12.5", "14.3"] },
    { "id": 15, "tasks": ["12.6", "15.1", "16.1"] },
    { "id": 16, "tasks": ["13.5", "15.2", "16.2"] },
    { "id": 17, "tasks": ["10.4", "13.6", "13.9", "15.3"] },
    { "id": 18, "tasks": ["13.7"] },
    { "id": 19, "tasks": ["13.8", "14.8"] },
    { "id": 20, "tasks": ["14.4"] },
    { "id": 21, "tasks": ["14.5"] },
    { "id": 22, "tasks": ["14.6"] },
    { "id": 23, "tasks": ["14.7"] },
    { "id": 24, "tasks": ["15.4"] },
    { "id": 25, "tasks": ["15.5"] },
    { "id": 26, "tasks": ["17"] },
    { "id": 27, "tasks": ["18.1", "18.2", "18.3", "19.1", "20.1", "21.1"] },
    { "id": 28, "tasks": ["19.2", "21.2"] },
    { "id": 29, "tasks": ["19.3"] },
    { "id": 30, "tasks": ["22"] },
    { "id": 31, "tasks": ["23"] },
    { "id": 32, "tasks": ["24.1", "24.2"] },
    { "id": 33, "tasks": ["25"] }
  ]
}
```
