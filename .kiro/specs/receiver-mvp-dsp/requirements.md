# Requirements Document

## Scope change 2026-11-30: no loop antenna, no Task A (developer decision)

The competition MVP removes the separate AM loop antenna and Task A (Antenna Alignment). This section overrides any conflicting statement below; the rest of the text is kept for history and for a possible future antenna feature.

- **Four engineering tasks:** B (`static`), C (`storm`), D and E (`wait`). They keep their letters; they are not renumbered. "Five engineering tasks (A to E)" below reads as "four engineering tasks (B to E)" for the MVP.
- **Fixed antenna gain:** every story render uses a fixed linear gain of 1 for Station A and Station B (`MVP_ANTENNA_POLICY` in `src/receiver/antennaPolicy.ts`, the Milestone 1 equal-level two-station plan). `antennaAngleDeg` stays in Receiver_State for compatibility (Req 2) but does not change any story render. The player is never asked to adjust an antenna.
- **Kept:** the Noise_Source and the measured SNR (Req 9; SNR is informational in the MVP), the Station B adjacent whistle and the measured DIR (Req 5.6, 5.7), the antenna model module and its tests (Req 8, future use; not used by the MVP story).
- **Requirement 8 (antenna model):** retained as implemented code, not an MVP requirement. Req 8.10 ("one antenna function for Task A, Task C and the Final_Broadcast") reads as "the fixed policy for Task C and the Final_Broadcast".
- **Requirement 12.1 (`evaluateTaskA`):** the function and its tests stay. No story gate reads it and no fake PASS replaces it.
- **Requirement 4.16 / 12.3 (Task B):** the 3 dB rule is unchanged. Task B is the entry-level tuning task (find the station, read the spectrum and reception quality). Measured Pass_Region at Station A: WIDE and MEDIUM k = -5..+4, NARROW k = -2..+2 (Technical_Review §6a, corrected 2026-11-30).
- **Requirement 12.11 (two consecutive passes):** one commit gives one render, so the Game Host requests one confirmation render of the unchanged state after a `<task>.confirming` result; the player is never required to move a control again (`integration-contract.md` §0b item 6).
- **Requirement 13:** `static` waits for Task B (and its existing story conditions) only. `farewell` waits for Tasks B to E plus the existing companionship-wait condition.
- **Requirement 21:** Task C must stay a genuinely new problem with the fixed antenna. Re-verified by `tests/unit/taskCFixedAntenna.test.ts` (WIDE fails on interference, MEDIUM passes, NARROW fails the Speech_Fidelity gate); Req 21.1 and Property 22's Task A part no longer apply to the MVP.

## Introduction

This document specifies the Receiver MVP DSP feature of *Retro Radio Lab: Ghosts in the Frequency*. Milestone 1 (`am-receiver-prototype`) verified a noiseless offline AM chain: two DSB-LC stations, one fixed 5000 Hz band-pass, a rectifier plus low-pass detector, FFT metrics and playback. The game preview (`src/game-preview/*`, owned by Codex) does not import any of it. Its dial, signal meter and WIDE / MED / NARROW buttons are fictional and it produces no sound.

This feature turns the verified Milestone 1 modules into the receiver behind the game. It adds five player-facing engineering tasks, each a real reception problem solved with real DSP:

| Task | Story beat | Topic |
|---|---|---|
| A | `static` | Antenna Alignment |
| B | `static` | Spectrum Analysis and Frequency Tuning |
| C | `storm` | RF Band-pass Filtering and Adjacent-Channel Interference |
| D | `wait` (first part) | Envelope Detector Calibration (RC time constant, on a Service_Test_Signal) |
| E | `wait` (second part) | Audio Low-pass Filtering (high-frequency hiss) |

The `wait` beat sits in the second half of Stage 2. After Task D and Task E both pass, the Service_Analyzer closes and the player returns to the workshop and radio view for the original companionship wait with Bobo (about 12 s of hidden accumulated tuned time, no countdown). The `farewell` beat then plays the full good-night broadcast through the player's calibrated receive chain and needs no engineering operation. The `ending` beat is unchanged. The seven story beats, the four fixed stages, the single ending and the existing backstory do not change.

Requirements carry a priority tag. P0 delivers the documentation updates (first, before any implementation), confirms the real state of the code, and delivers a working shared state, tuning, filtering, demodulation, playback, render control and real graph data. P1 delivers the antenna model, the RC detector, the audio low-pass and the pass judgement of the five tasks. P2 covers the picture-book spec and notebook tutorials. P3 is optional. P2 and P3 are later batches.

**Scope freeze:** seven story beats, five engineering tasks (A to E), at most six story illustrations, one warm ending, an optional free experiment mode (P3), no Signal Generator device, and no modification of the Codex UI, Codex art or Codex's separate branches.

Hard constraints: reuse verified Milestone 1 modules and do not reimplement them; do not modify `src/game-preview/*`, `game-preview.html` or Codex art; add no eighth story beat, no sixth engineering task and no Signal Generator; use at most six story illustrations; show no mock data as a formal DSP result; no merge to `main`, no deployment.

**Scaled simulation note:** all frequencies in this feature are on the 48 kHz scaled plan of Milestone 1. The real 530-1700 kHz AM band is background reference only. The Game_Dial range in code is 600-1600 kHz, step 1 kHz (corrected from the step 10 of the first design pass; see Requirement 4 and the Technical_Review).

**Play time:** the target play time is about 10-15 minutes (revised from the original about 7 minutes), to hold five engineering tasks, seven beats and no story cuts. See Requirement 13 and `gameplay-flow.md`.

**Threshold note:** every numeric threshold marked *provisional* in this document is a candidate. The design phase SHALL confirm or replace it from measured results before implementation relies on it.

---

## Glossary

- **Receiver_Core**: The new pure TypeScript module (proposed `src/receiver/`) that holds the shared state types, the game-to-DSP mapping, the DSP Data Interface, the render controller and the task evaluators. It has no DOM or UI dependency.
- **Receiver_State**: The single shared state object. It extends `src/state/receiverState.ts` (`createReceiverState`, `get`, `set`, `subscribe`) and is read by the Vintage Radio View, the Service_Analyzer and the DSP chain.
- **DSP_Data_Interface**: The set of exported types and pure functions through which Codex reads DSP results (see Interface Catalogue).
- **Service_Analyzer**: The Modern SDR View: spectrum, waveform and parameter displays. It reads only DSP_Data_Interface data.
- **Service_Mode**: A mode of the existing receiver, not a separate device, in which the receiver can select the Service_Test_Signal as its input for Task D. It is closed after Task E passes.
- **Service_Test_Signal**: The AM calibration signal provided by Service_Mode for Task D. Its carrier is 8000 Hz, the same as Station A, so that the calibration transfers to the Final_Broadcast. The message tone and modulation index are fixed by the design phase by numerical verification (Requirement 10).
- **Game_Dial**: The fictional dial in `src/game-preview/radio-settings.ts`, 600-1600 kHz, step 1 kHz (corrected from the step 10 of the first design pass).
- **Tuning_Mapper**: The Receiver_Core function that maps a Game_Dial value to the scaled DSP carrier plan and to the band-pass centre, using the two Station_Window ranges and the Guard_Position.
- **Station_Window**: The 10 dial-kHz-wide local window around each station (A: 1075-1084; B: 1086-1095) inside which the mapping is linear at 400 Hz per dial-kHz.
- **Guard_Position**: The single dial value (1085) equidistant between the two Station_Windows, defined as off-band, so the two windows never touch or overlap.
- **Station_Search_View**: An optional schematic full-band view of the Game_Dial range with station markers. Every datum in it is tagged `illustrative`.
- **Local_Spectrum_View**: The Service_Analyzer spectrum of the real FFT around the tuned centre. Every datum in it is tagged `measured`.
- **Data_Tag**: A field attached to every displayed datum with the value `measured` (computed from a render of the receiver) or `illustrative` (schematic, not computed from a render).
- **RF_Filter**: The band-pass filter applied to the composite RF buffer. The three settings WIDE, MED and NARROW select real Butterworth band-pass bandwidths.
- **Antenna_Model**: A simplified loop-antenna directivity model with a figure-eight pattern.
- **Antenna_Angle**: The loop orientation `phi` in degrees, range [0, 180), wrapping.
- **Bearing**: The arrival direction `theta` of a station's wave in degrees, a fixed constant per station.
- **Station_Target**: The station the player is trying to receive (Station A for the story).
- **Station_Interferer**: The other station, treated as adjacent-channel interference (Station B for the story).
- **Noise_Source**: A seeded, deterministic white Gaussian noise generator added at RF after the antenna and independent of Antenna_Angle (receiver internal noise).
- **SNR**: Signal-to-noise ratio in dB, `10·log10(P_target / P_noise)`, measured in the RF_Filter output over the steady-state window. Each power comes from a separate render of the same graph (superposition).
- **SIR**: Signal-to-interference ratio in dB at RF, `10·log10(P_target / P_interferer)` in the RF_Filter output.
- **ACR**: Adjacent-channel rejection of the RF_Filter as defined in `am-receiver-prototype`.
- **DIR**: Demodulated interference ratio as defined in `am-receiver-prototype`.
- **RC_Detector**: A deterministic sample-by-sample diode-RC peak detector with time constant `tau` in microseconds.
- **Tau**: The RC_Detector time constant in microseconds.
- **Ripple_Ratio**: Peak-to-peak carrier-frequency ripple on the RC_Detector output divided by the mean envelope level, measured over the steady-state window.
- **Tracking_Error**: `sqrt(sum((y − e_ref)²) / sum(e_ref²))` between a signal `y` and the reference envelope `e_ref` passed through the same filters, after DC removal, alignment of a constant delay (best integer lag within ±8 samples) and least-squares gain fit. A constant detector delay of a few tens of microseconds is not distortion and is removed before the error is computed.
- **Raw_Metric**: A Ripple_Ratio or Tracking_Error computed on the RC_Detector output before the Detector_Chain. Raw metrics are shown to the player and are never used for a pass judgement.
- **Detector_Chain**: The fixed post-detector filters of Milestone 1 applied to the RC_Detector output: a 2500 Hz 4th-order low-pass followed by a 20 Hz 2nd-order high-pass. The Audio_LPF of Task E follows it.
- **Post_Chain_Metric**: A Tracking_Error computed after the Detector_Chain, with the Reference_Envelope passed through the same Detector_Chain. Task D is judged on Post_Chain_Metrics. When the Audio_LPF is part of the chain (the Broadcast_Safety_Check during Task E), the Reference_Envelope passes through it as well.
- **Detector_Efficiency**: `eta = mean(RC_Detector output) / mean(Reference_Envelope)` over the steady-state window. It measures how much of the carrier peak the detector delivers and sets the audio level against noise that is added after the detector (Hiss_Source).
- **Broadcast_Check_Clip**: A speech excerpt of at most 5 s taken from the Final_Broadcast, modulated on the Station A carrier with the Final_Broadcast modulation index, used to measure the Broadcast_Safety_Check.
- **Broadcast_Safety_Check**: The Post_Chain Tracking_Error and the Detector_Efficiency of the Broadcast_Check_Clip rendered through the player's current detector setting. It passes when the Tracking_Error is at most the Requirement 10 threshold and the Detector_Efficiency is at least its threshold.
- **Basic_Retention**: The RF_Filter gain at the target carrier ± 1000 Hz relative to its gain at the target carrier, in dB, evaluated at perfect tuning only (the band-pass centred on the target carrier). It is a property of the filter design (Requirement 5 criterion 4, Property 4). Its scope is perfect tuning only (developer-approved). Attenuation of a mistuned carrier is outside this specification: it is the physical effect Task B teaches.
- **Speech_Fidelity**: The demodulated level of the 1700 Hz component relative to the demodulated level of the 1000 Hz component, in dB, measured on a render of the current Receiver_State snapshot (`fidelity1700Db`; Milestone 1 detector chain, m = 0.5). It is a reception-quality measure used by the Task B and Task C evaluators and is distinct from Basic_Retention: Basic_Retention is a filter-gain figure at ± 1000 Hz at perfect tuning, Speech_Fidelity is a demodulated figure at ± 1700 Hz at the current tuning.
- **Missing_Value**: The single representation of a field that is not implemented yet or not computed for this render: JSON-compatible `null`. A field is never `undefined`, absent, `NaN` or a sentinel number such as 0.
- **Reference_Envelope**: `A_c(1 + m·x(t))` computed by the verification code from the known modulator. It is shown to the player for comparison and never feeds the detector.
- **Final_Broadcast**: The Station A Nov. 4 sign-off (about 35 s, speech pre-filtered at 1700 Hz, carrier 8000 Hz) played in the `farewell` beat. It is rendered through the same receive chain as every other reception, including the player's own RC_Detector setting.
- **Audio_LPF**: An adjustable low-pass filter placed after the Detector_Chain and independent of the RC_Detector smoothing.
- **Hiss_Source**: A seeded, deterministic generator of high-frequency electronic hiss injected after the Detector_Chain, before the output normalisation and before the Audio_LPF. Its spectrum is band-limited or high-pass-shaped noise concentrated above the voice band.
- **Task_Evaluator**: A pure Receiver_Core function that judges one engineering task from measured reception metrics.
- **Pass_Region**: The set of parameter values for which a Task_Evaluator reports PASS, derived from measured quality thresholds.
- **Render_Generation**: A monotonically increasing integer assigned to every render request, carried by the request and by its result.
- **Story_Director**: The game module described in `docs/game-design/integration-contract.md`. It consumes Task_Evaluator results.
- **Notebook**: Granddad's in-game notebook that holds the tutorial pages.
- **Technical_Review**: The document `docs/receiver-mvp-technical-review.md`.
- **Doc_Set**: `docs/project-brief.md`, `.kiro/steering/project-rules.md`, `docs/game-design/story-rewrite.md`, `gameplay-flow.md`, `audio-cue-sheet.md`, `integration-contract.md`, and `docs/handoff.md`.
- **Update_Policy**: The rule that DSP renders run on commit events, never per animation frame.

---

## Interface Catalogue

Normative list of the data that Receiver_Core exports. Ranges and rates here are the requirement baseline. The design phase may refine values but SHALL keep every field, unit and update trigger.

| Field | Kind | Type | Unit | Valid range | Update trigger | Frequency mapping |
|---|---|---|---|---|---|---|
| `power` | control | boolean | none | true / false | on user input | none |
| `tuningKhz` | control | number | Game_Dial kHz | Game_Dial min..max, multiple of the dial step | on user input; DSP on commit | Tuning_Mapper to scaled BPF centre in Hz |
| `volume` | control | number | linear | [0, 1] | on user input | playback gain only, not receiver DSP |
| `rfBandwidthSetting` | control | `"wide" \| "medium" \| "narrow"` | none | three values | on user input; DSP on commit | each value maps to one scaled `bpfBandwidthHz` |
| `antennaAngleDeg` | control | number | degrees | [0, 180) wrapping | on user input; DSP on commit | none |
| `serviceMode` | control | boolean | none | true / false | on user input | none (selects the Service_Test_Signal as input) |
| `detectorMode` | control | `"ideal" \| "rc"` | none | two values, default `"ideal"` | set to `"rc"` by the Story_Director when Task D is entered, then latched | none (`"ideal"` selects the Milestone 1 rectifier detector, `"rc"` selects the RC_Detector) |
| `detectorTauUs` | control | number | µs | design phase fixes the range so that both failure regions and the Pass_Region lie inside it (see Requirement 10); read only while `detectorMode` is `"rc"` | on user input; DSP on commit | none |
| `audioLpfCutoffHz` | control | number | Hz | design phase fixes the range, within (0, 24000) | on user input; DSP on commit | scaled audio Hz |
| `signalStrengthDb` | metric | `TaggedSeries<number>` or `null` | dB relative to maximum antenna gain (`20·log10(antennaGain)`, at most 0) | finite | after render resolves; `null` until the antenna model (P1, task 12.3) | measured |
| `snrDb` | metric | `TaggedSeries<number>` or `null` | dB | finite | after render resolves; `null` until the SNR measurement (P1, task 12.3) | measured |
| `tuningOffsetHz` | metric | `TaggedSeries<number>` | scaled Hz | finite | after render resolves | measured carrier peak minus `bpfCenterHz` (Requirement 4 criterion 14) |
| `tuningOffsetDialKhz` | metric | `TaggedSeries<number>` | Game_Dial kHz | finite | after render resolves | `tuningOffsetHz` divided by 400 Hz per dial-kHz |
| `renderGeneration` | metric | integer | none | non-negative | on every render request | none |
| `stale` | metadata | boolean | none | true / false | true only on the previous-result-kept-after-failure path | none |
| `rfInputSpectrum` | data | `{freqHz: Float64Array, dbfs: Float64Array}` | Hz, dBFS | 0..24000 Hz | after render resolves | scaled RF Hz (axis labelled scaled) |
| `rfFilteredSpectrum` | data | same | Hz, dBFS | 0..24000 Hz | after render resolves | scaled RF Hz |
| `filterResponse` | data | `{freqHz: Float64Array, magDb: Float64Array}` | Hz, dB | 0..24000 Hz | on state change | analytic response of the current RF_Filter |
| `amWaveform` | data | Float32Array plus start sample and sample rate | amplitude | [-1, 1] | after render resolves | time domain, 48 kHz |
| `referenceEnvelope` | data | Float32Array | amplitude | [0, 1] | after render resolves | time domain, 48 kHz |
| `detectorOutput` | data | Float32Array | amplitude | [-1, 1] | after render resolves | time domain, 48 kHz; raw RC_Detector output (before the Detector_Chain) |
| `postChainOutput` | data | Float32Array | amplitude | [-1, 1] | after render resolves | time domain, 48 kHz; output of the Detector_Chain, with the reference envelope passed through the same chain |
| `detectorMetrics` | metric | `TaggedSeries<{rippleRaw, trackingErrorRaw, efficiency, trackingErrorPost, broadcastTrackingErrorPost, broadcastEfficiency, broadcastIncludesAudioLpf}>` or `null` | ratios, none; `broadcastIncludesAudioLpf` is boolean | finite, non-negative | after render resolves; `null` while `detectorMode` is `"ideal"` | measured; raw values are for display, post and broadcast values are judged |
| `receptionMetrics` | metric | `TaggedSeries<{levelLossDb1000, fidelity1700Db, fidelityDeltaDb, dirDb, qualityDb, whistleLevelDb, hissReductionDb, voiceLossDb1000, voiceLossDb1700}>` (object always present, each member a number or `null`) | dB | finite | after render resolves; each member `null` until the task that first computes it (see the presence table below) | measured; inputs of the Task_Evaluators |
| `audioOutput` | data | AudioBuffer (48 kHz) | amplitude | [-1, 1] | after render resolves | time domain, 48 kHz |
| `dataTag` | metadata | `"measured" \| "illustrative"` | none | two values | the `tag` member of every `TaggedSeries` | none |

**Canonical result shape.** Every `RenderResult` field except `renderGeneration` and `stale` is a `TaggedSeries<T>` (members `data`, `tag`, `unit`, `axis`) or `null`. `unit` names the unit of the values in `data`; `axis` names the independent axis (`{label, unit}`, for example `"Simulated RF (scaled Hz)"` in Hz) and is `null` for a scalar. The full TypeScript definition is in design.md (DSP_Data_Interface) and `docs/game-design/integration-contract.md` section 5.

**Missing values.** A field that is not implemented yet or not computed is the Missing_Value `null`. Every key is always present in the object, so the shape never changes between P0 and P1 and a consumer needs one `=== null` check, not `undefined`, `NaN` or sentinel-0 handling. A numeric `0` always means a measured zero.

**Presence in `RenderResult`.**

| Fields | At P0 | First non-null |
|---|---|---|
| `renderGeneration`, `stale`, `tuningOffsetHz`, `tuningOffsetDialKhz`, `rfInputSpectrum`, `rfFilteredSpectrum`, `filterResponse`, `amWaveform`, `referenceEnvelope`, `detectorOutput`, `postChainOutput`, `audioOutput`, `receptionMetrics` (the object itself) | REQUIRED, never `null` | P0 (tasks 7.1, 8.1) |
| `signalStrengthDb`, `snrDb` | `null` | P1, task 12.3 |
| `detectorMetrics` | `null` | P1, task 13.4, and only while `detectorMode` is `"rc"` |
| `receptionMetrics.dirDb`, `.whistleLevelDb`, `.qualityDb` | `null` | P1, task 12.3 |
| `receptionMetrics.levelLossDb1000`, `.fidelity1700Db`, `.fidelityDeltaDb` | `null` | P1, task 15.1 |
| `receptionMetrics.hissReductionDb`, `.voiceLossDb1000`, `.voiceLossDb1700` | `null` | P1, task 14.3 |

An evaluator that needs a `null` input returns `NOT_YET` with a reason key ending in `.unavailable` and fabricates no metric.

---

## Requirements

### Requirement 19: Documentation updates before implementation (P0)

**User Story:** As a Codex UI developer, I want the formal documents and the integration contract updated before any code is written, so that I can build the hybrid prototype in parallel against a stable interface.

#### Acceptance Criteria

1. THE Doc_Set SHALL be updated and confirmed by the developer BEFORE any implementation task of this feature starts.
2. THE `docs/game-design/integration-contract.md` SHALL be updated first, as the highest-priority document, and SHALL define the Receiver_State fields, the DSP data types, the control parameters with ranges and units, the Data_Tag rule, the update policy (commit events, Render_Generation, stale-result rule), the tasks-to-Story_Director events and the `wait` beat change.
3. THE `docs/game-design/integration-contract.md` SHALL give Codex enough information to develop the immersive hybrid prototype against mock-free typed stubs without waiting for the DSP implementation.
4. THE `.kiro/steering/project-rules.md` SHALL be updated with the stage mapping of Requirement 13, the rule that Receiver_Core owns the receiver state, and the revision of DSP correctness rule 6 for WIDE, MED and NARROW once they drive the real band-pass.
5. THE `docs/project-brief.md` SHALL be updated with the MVP scope, the five engineering tasks, the six-illustration picture-book plan and the scope freeze.
6. THE `docs/game-design/story-rewrite.md` and `docs/game-design/gameplay-flow.md` SHALL be updated with the `wait` beat change of Requirement 13.
7. THE `docs/game-design/audio-cue-sheet.md` SHALL be updated with the real-band-pass wording, the Final_Broadcast calibrated-chain rule and the new cue labels.
8. THE `docs/handoff.md` SHALL be updated with the review result and the next task.
9. THE Doc_Set SHALL NOT claim real-time demodulation, continuous tuning or live filtering.
10. THE Doc_Set update SHALL NOT modify `src/game-preview/*`, `game-preview.html` or Codex art.

### Requirement 1: Confirm the actual state of the DSP and the integration branch (P0)

**User Story:** As a developer, I want a verified record of what the integration branch really contains, so that no feature is planned against assumed code.

#### Acceptance Criteria

1. WHEN this feature starts, THE Technical_Review SHALL record the integration branch name and commit, the file and test counts, and the actual output of `npm.cmd run typecheck`, `npm.cmd test` and `npm.cmd run build` executed in this phase.
2. THE Technical_Review SHALL list, for each Milestone 1 module named in the Introduction, its exported signatures as read from the source.
3. THE Technical_Review SHALL record that `src/game-preview/*` imports no module from `src/dsp`, `src/audio` or `src/state`, and that the game creates no `AudioContext`, with the grep or search used as evidence.
4. THE Technical_Review SHALL record the Game_Dial range (600-1600 kHz) and step read from `radio-settings.ts` and the fictional bandwidth values of WIDE, MED and NARROW.
5. THE Technical_Review SHALL record each statement in the Doc_Set that conflicts with the code or with this feature, with the file and line, including any statement of a different Game_Dial range.
6. IF a Milestone 1 module named in this document is missing or its signature differs from the one in the handoff, THEN THE Technical_Review SHALL report the difference before any design or task depends on the module.

### Requirement 2: Shared Receiver State (P0)

**User Story:** As a Codex UI developer, I want one shared receiver state with all control parameters, so that the Vintage Radio View and the Service_Analyzer never hold separate copies.

#### Acceptance Criteria

1. THE Receiver_State SHALL hold `power`, `tuningKhz`, `volume`, `rfBandwidthSetting`, `antennaAngleDeg`, `serviceMode`, `detectorMode`, `detectorTauUs` and `audioLpfCutoffHz` with the types, units and ranges of the Interface Catalogue.
2. THE Receiver_State SHALL keep the existing Milestone 1 fields `bpfCenterHz`, `bpfBandwidthHz`, `bpfSections` and `outputGain` as values derived from the new control parameters, so that `renderReceiver` is reused unchanged in signature.
3. WHEN a control parameter is set outside its valid range, THE Receiver_State SHALL throw a `RangeError` and leave the state unchanged.
4. WHEN a valid patch is applied, THE Receiver_State SHALL notify every subscriber exactly once with the committed state.
5. THE Receiver_State SHALL be the only owner of control parameter values; THE Receiver_Core SHALL contain no second copy.
6. THE Receiver_State SHALL load and serialise as JSON, and FOR ALL valid states, serialising then loading SHALL produce an equal state (round trip).
7. WHEN `set` is called with a patch containing unknown keys, THE Receiver_State SHALL ignore the unknown keys.
8. WHEN a subscriber throws, THE Receiver_State SHALL still notify all remaining subscribers.

### Requirement 3: DSP Data Interface export (P0)

**User Story:** As a Codex UI developer, I want typed, documented DSP data exports, so that I can draw the radio and the Service_Analyzer without touching Kiro's DSP code.

#### Acceptance Criteria

1. THE Receiver_Core SHALL export TypeScript types and pure functions for every field of the Interface Catalogue from a non-UI module path.
2. THE Receiver_Core SHALL import nothing from `src/game-preview/*`, the DOM or `window`.
3. THE Receiver_Core SHALL document, for every exported field, its type, unit, valid range, update trigger and frequency mapping in TSDoc and in `docs/game-design/integration-contract.md`.
4. WHEN a render resolves, THE Receiver_Core SHALL publish one result object containing `renderGeneration`, `stale`, `signalStrengthDb`, `snrDb`, `tuningOffsetHz`, `tuningOffsetDialKhz`, `rfInputSpectrum`, `rfFilteredSpectrum`, `filterResponse`, `amWaveform`, `referenceEnvelope`, `detectorOutput`, `postChainOutput`, `detectorMetrics`, `receptionMetrics` and `audioOutput`, all produced from the same render and the same Receiver_State snapshot, in the canonical shape and with the presence rules of the Interface Catalogue.
5. THE Receiver_Core SHALL label every spectrum axis as scaled DSP frequency in Hz and SHALL expose the Game_Dial value of the current tuning next to it.
6. IF a render fails, THEN THE Receiver_Core SHALL publish an error naming the failed stage and SHALL keep the previous result readable and marked stale.
7. THE Receiver_Core SHALL supply no value that originates from a mock, constant or random display generator as a DSP result.
8. THE Receiver_Core SHALL attach a Data_Tag to every datum it exports for display, with `measured` for data computed from a render and `illustrative` for schematic data.
9. THE Receiver_Core SHALL NOT tag any datum `measured` unless the datum is computed from a render of the current Receiver_State snapshot.
10. THE Receiver_Core SHALL represent every field that is not implemented yet or not computed for a render as the Missing_Value `null`, SHALL keep every key of the result present, and SHALL NOT use `undefined`, an absent key, `NaN` or a sentinel number for it.

### Requirement 4: Dial-to-carrier mapping and frequency tuning, Task B (P0)

**User Story:** As a player, I want turning the dial to move through a truthful spectrum, so that I can find a station by looking and listening.

#### Acceptance Criteria

1. THE Game_Dial step SHALL be 1 kHz (corrected from the step 10 of the first design pass), inside the unchanged 600-1600 kHz range and the unchanged radio art; THE Doc_Set SHALL record this as a Codex action item (knob gesture granularity, frequency display precision) in the integration contract.
2. THE Tuning_Mapper SHALL map each Game_Dial value in the range 600-1600 kHz to one scaled band-pass centre in Hz or to an off-band result, with a documented formula, a documented table of the two station dial values and the stated Nyquist margin.
3. THE Tuning_Mapper SHALL map the Station A dial value (1080) to a centre of 8000 Hz and the Station B dial value (1090) to a centre of 16000 Hz, so that the mapping stays consistent with the existing station plan.
4. THE Tuning_Mapper SHALL define two local windows, one 10 dial-kHz wide centred on each station (A: 1075-1084; B: 1086-1095), linear inside each window at 400 Hz per dial-kHz, and SHALL define the single guard position 1085 (equidistant between the two windows) as off-band, so that no dial value belongs to both windows and the mapping never has a discontinuity a player can tune into.
5. WHEN the dial moves by one dial step inside an on-band window, THE Tuning_Mapper SHALL change the centre by the same scaled amount (400 Hz) at every dial value, so that the Local_Spectrum_View shows a linear frequency axis.
6. THE design phase SHALL document the mismatch between the 10 kHz dial spacing of the two stations and the 8000 Hz scaled spacing, SHALL state the scaled Hz per dial step, and SHALL show that a linear mapping of the full 600-1600 kHz range leaves most dial positions off-band.
7. THE design phase SHALL evaluate at least two mapping options for the 600-1600 kHz range (for example a linear window around the stations, and a piecewise or per-station mapping), SHALL record for each option the on-band dial interval, the Hz per step and the filter-edge result, and SHALL select one before implementation.
8. IF the mapped centre or either filter edge for the selected RF_Filter setting falls outside (0, 24000) Hz with the documented margin, THEN THE Tuning_Mapper SHALL report the dial value as an off-band position that renders noise only, and SHALL NOT throw during normal dial movement. Off-band dial values, including the guard position 1085 and every position outside both windows, SHALL still resolve to a valid (if informationally unused) filter centre so that the Service_Analyzer overlay never breaks.
9. THE design phase SHALL evaluate separating a full-band Station_Search_View (schematic, every datum tagged `illustrative`) from the Local_Spectrum_View (real FFT, every datum tagged `measured`), and SHALL record the decision and the reason.
10. WHERE a Station_Search_View is built, THE Receiver_Core SHALL label it as illustrative and SHALL NOT present any of its data as a measurement.
11. THE Local_Spectrum_View SHALL show a correct scaled frequency axis, the carrier and both sidebands of each station present, and the current RF_Filter passband, all computed from the render.
12. WHEN the receiver is tuned off-station, THE Receiver_Core SHALL render the Noise_Source through the receive chain, so that the player hears static produced by the DSP.
13. WHEN a render resolves, THE Receiver_Core SHALL report the tuned Game_Dial value, the scaled centre and a reception-quality value derived from measured SNR and DIR.
14. THE Receiver_Core SHALL expose a tuning offset in scaled Hz, defined as the measured carrier frequency offset from the band-pass centre, from the FFT peak of the RF input spectrum, and SHALL also expose the same offset in dial-kHz for the clue text and the analyzer overlay (not for the Task B judgement, see criterion 16).
15. FOR ALL dial values on a station position, the measured spectral carrier peaks SHALL lie within 1 Hz of the mapped carrier (consistency with Core Test 1 of `am-receiver-prototype`).
16. THE Task_Evaluator for Task B SHALL report PASS only when, under the current RF_Filter setting, both measured conditions hold: (a) the demodulated level loss of the 1000 Hz component (`levelLossDb1000`, relative to the same setting at perfect tuning) is at most 3 dB, and (b) the Speech_Fidelity (`fidelity1700Db`, the demodulated 1700 Hz level relative to the 1000 Hz level) does not fall more than 3 dB below its value at perfect tuning (`fidelityDeltaDb` of at least -3). THE Task_Evaluator for Task B SHALL NOT use a tuning-offset-to-bandwidth ratio (the earlier "offset at most 5% of `bpfBandwidthHz`" condition is removed; it did not align with the 400 Hz dial-kHz grid, see Technical_Review §6a/T5). The tuning offset of criterion 14 remains available for the clue text and the analyzer overlay, not for the judgement. The Technical_Review §6a/T5 measured Pass_Region at Station A (offset in dial-kHz k from perfect tuning, 400 Hz per dial-kHz) is: WIDE k = −5..+4 (−2000 to +1600 scaled Hz), MEDIUM k = −5..+4 (−2000 to +1600 scaled Hz), NARROW k = −2..+2 (−800 to +800 scaled Hz). The perfect-tuning reference values are taken from a reference render of the same setting in the same snapshot, and the per-setting regions are re-measured with the shipped evaluator in task 15.3.
17. THE Technical_Review SHALL tabulate, for every valid tuning position on the 1 kHz dial and each of WIDE, MED and NARROW, the lower edge, the upper edge and the margin to 0 Hz and to the 24000 Hz Nyquist limit, per Requirement 5 criterion 13.

### Requirement 5: Selectable real RF bandwidths, Task C DSP (P0)

**User Story:** As a player, I want WIDE, MED and NARROW to change what the radio really lets through, so that choosing a filter has an audible and visible consequence.

#### Acceptance Criteria

1. THE RF_Filter SHALL implement WIDE, MED and NARROW as three distinct Butterworth band-pass designs from `src/dsp/sos.ts`, each with a documented nominal `bpfBandwidthHz` and `bpfSections`.
2. THE RF_Filter SHALL order the nominal bandwidths strictly as WIDE > MED > NARROW.
3. THE Receiver_Core SHALL keep every filter edge of every setting, at every valid 1 kHz-step tuning position across the full 600-1600 kHz Game_Dial, inside (0, 24000) Hz with a margin of at least 500 Hz to 0 Hz and to the 24000 Hz Nyquist limit, and SHALL document the scale relationship. WHERE the nominal bandwidth of a setting, applied at the mapped centre of a legal on-band or held off-band dial position, would place an edge outside this legal range, THE RF_Filter SHALL apply a documented boundary policy (clamping the effective bandwidth for that centre to the widest value that keeps both edges inside the legal range, never throwing and never silently building an illegal filter) rather than construct an invalid filter.
4. THE RF_Filter SHALL retain the Station_Target at perfect tuning: FOR ALL three settings, with the band-pass centred on the target carrier, the filter gain at the target carrier ± 1000 Hz SHALL be within 3 dB of the gain at the target carrier (Basic_Retention). This criterion is scoped to perfect tuning only (developer-approved); the attenuation of a mistuned carrier is Task B's teaching purpose and is not constrained here. This criterion does not judge speech fidelity at ± 1700 Hz, which criterion 9 and Requirement 12 handle.
5. WHEN tuned to Station A with NARROW selected, THE RF_Filter SHALL give an ACR of at least 30 dB and a DIR of at least 30 dB (provisional).
6. WHEN tuned to Station A with WIDE selected, THE RF_Filter SHALL pass the Station B lower sideband strongly enough that the measured DIR is at most 20 dB (provisional), so that the 1400 Hz whistle is measurable.
7. WHEN tuned to Station A with WIDE selected, THE Receiver_Core SHALL measure the level of the demodulated 1400 Hz whistle in `audioOutput` relative to the voice level, and the design phase SHALL confirm from that measurement that the whistle is audible after demodulation, recording the level and the audibility threshold used.
8. THE Receiver_Core SHALL report the ACR, DIR, Basic_Retention (at perfect tuning) and demodulated whistle level measured for each of the three settings at each of the two station tunings.
9. THE Receiver_Core SHALL measure and report, for MEDIUM and NARROW at perfect tuning on both stations, the Speech_Fidelity, that is the retention of the near-sideband speech components at the carrier ± 1700 Hz (both as an analytic filter-gain figure and as a demodulated-amplitude figure relative to the 1000 Hz tone; this is separate from the Basic_Retention of criterion 4), because the voice content extends to 1700 Hz (Milestone 1 speech pre-filter). THE Receiver_Core SHALL NOT designate NARROW as the only passing setting by construction; the pass judgement in Requirement 12 SHALL depend on measured DIR and retention, and IF the measurement shows that NARROW's 1700 Hz retention is markedly worse than MEDIUM's, THEN the design phase SHALL record this as a legitimate fidelity-versus-rejection trade-off rather than treat NARROW as automatically correct.
10. WHEN the RF_Filter setting changes, THE Receiver_Core SHALL build a new filter graph for the next render and SHALL NOT change coefficients inside a render.
11. THE analytic filter response of each setting SHALL match `IIRFilterNode.getFrequencyResponse` within 0.1 dB on a 5 Hz grid, and SHALL match a SciPy or NumPy reference design within 0.1 dB where that reference is available in the development environment; IF it is not available, THEN the Technical_Review SHALL record the environment limitation and mark the cross-check pending without blocking P0 (see Requirement 17 criterion 3).
12. IF a candidate bandwidth set cannot meet criteria 4 to 7 on the scaled plan, THEN the design phase SHALL propose a corrected set or plan and SHALL record the measured values before implementation proceeds.
13. THE Technical_Review SHALL tabulate, for every valid 1 kHz dial position and each of WIDE, MED and NARROW, the lower edge, the upper edge, the effective bandwidth actually built (nominal or clamped by criterion 3) and the margin to 0 Hz and to the 24000 Hz Nyquist limit, explicitly covering the dial positions nearest Station A and Station B where the nominal WIDE bandwidth would otherwise go negative on the low side or exceed Nyquist on the high side.

### Requirement 6: Demodulation and audio playback through the game receiver (P0)

**User Story:** As a player, I want to hear the station I tuned, so that the radio sounds real and every sound comes from the receiver.

#### Acceptance Criteria

1. WHEN the receiver is tuned to Station A, THE Receiver_Core SHALL render synthesis, RF_Filter and detector from the Receiver_State and SHALL provide the result as `audioOutput`.
2. THE Receiver_Core SHALL reuse `renderSynthesis`, `renderReceiver`, `normalizeDetectorOutput` and `createPlayer` from Milestone 1 and SHALL NOT reimplement them. WHILE `detectorMode` is `"ideal"`, THE Receiver_Core SHALL use the Milestone 1 detector output unchanged; WHILE `detectorMode` is `"rc"`, THE Receiver_Core SHALL replace the Milestone 1 rectifier by the RC_Detector of Requirement 10 on the RF_Filter output and SHALL keep the Milestone 1 Detector_Chain filters and `normalizeDetectorOutput` after it.
3. WHEN `power` is false, THE Receiver_Core SHALL produce no audio output and SHALL render no DSP.
4. WHEN `volume` changes, THE Receiver_Core SHALL apply it as playback gain only and SHALL leave the receiver DSP result unchanged.
5. WHEN the receiver is tuned to Station B, THE Receiver_Core SHALL provide the demodulated 1400 Hz tone as the `rx.whistle.1090` cue, superseding the earlier unimplemented whistle request.
6. THE Receiver_Core SHALL provide the Station A station-ID speech line through the existing speech path, pre-filtered at 1700 Hz, as the `rx.station.id` cue.
7. WHEN a looped cue is requested, THE Receiver_Core SHALL provide a buffer whose loop boundary introduces a discontinuity of at most 0.01 of the peak amplitude between the last and first sample.
8. THE Receiver_Core SHALL label every cue it provides as one of: AM pipeline render, pre-generated DSP output, pre-recorded audio, or playback mix, as defined in DSP correctness rule 5.
9. WHEN the Final_Broadcast is requested, THE Receiver_Core SHALL render it through the receive chain defined by the player's final Receiver_State (tuning, RF bandwidth, antenna angle, `detectorMode` (which is `"rc"` by then), `detectorTauUs`, `audioLpfCutoffHz`), by one long render or by sequential chunk renders, and SHALL NOT use a separate fixed detector for it.
10. THE Receiver_Core SHALL NOT play the clean source file of the Final_Broadcast directly at any point.
11. THE Technical_Review SHALL record the measured render time and peak memory of the 35 s Final_Broadcast for the chosen approach in Chrome.
12. IF the Final_Broadcast render exceeds 10 s on the developer's reference machine, THEN THE Receiver_Core SHALL pre-render the broadcast once with a visible loading state before the `farewell` beat, using the same calibrated chain.
13. WHILE the Final_Broadcast is rendering, THE Receiver_Core SHALL show a loading state and SHALL start playback only after the render resolves.
14. THE Receiver_Core SHALL start the live `AudioContext` only after a user gesture.

### Requirement 7: Real graph data for the Service Analyzer (P0)

**User Story:** As a player, I want the analyzer to show what the receiver really sees, so that I can learn from it.

#### Acceptance Criteria

1. THE Receiver_Core SHALL compute `rfInputSpectrum` by the Hann-window FFT of the composite RF buffer before the RF_Filter, using `src/dsp/fft.ts`.
2. THE Receiver_Core SHALL compute `rfFilteredSpectrum` by the same FFT settings applied to the RF_Filter output tap, so that both spectra share one axis and one dBFS scale.
3. THE Receiver_Core SHALL compute `filterResponse` from the current Receiver_State using the analytic `sosResponse` of the designed sections.
4. WHEN antenna angle or noise changes the RF input, THE Receiver_Core SHALL recompute `rfInputSpectrum` from the new render and SHALL NOT scale a stored spectrum.
5. THE Receiver_Core SHALL provide the spectrum with at most 5.86 Hz resolution and a dBFS floor of at most -100 dBFS.
6. FOR ALL renders, the carrier peak level of a station in `rfInputSpectrum` SHALL equal the expected `20·log10(A_c · antennaGain)` within 0.5 dB.
7. IF a spectrum or response array contains NaN or Infinity, THEN THE Receiver_Core SHALL throw a `StageError` naming the stage.

### Requirement 8: Antenna alignment model, Task A (P1)

**User Story:** As a player, I want rotating the antenna to change both my station and the interference, so that alignment is a real reception skill.

#### Acceptance Criteria

1. THE Antenna_Model SHALL compute the voltage gain of a station as `g(phi, theta) = max(|cos(theta − phi)|, g_floor)`, with a documented `g_floor` that represents finite null depth.
2. THE Antenna_Model SHALL assign a fixed Bearing to Station_Target and a different fixed Bearing to Station_Interferer, and SHALL document both and the separation.
3. WHEN the Antenna_Angle changes, THE Antenna_Model SHALL scale the amplitude of the Station_Target and the Station_Interferer in the composite RF buffer independently before the RF_Filter.
4. THE Antenna_Model SHALL leave the Noise_Source amplitude unchanged by Antenna_Angle.
5. THE Bearing separation SHALL be chosen so that a pair of angles exists where the SIR differs by at least 20 dB, and the SNR differs by at least 10 dB between the best and the worst Antenna_Angle (provisional).
6. THE Antenna_Model SHALL expose `signalStrengthDb`, defined as `20·log10(g)` of the Station_Target relative to its maximum gain.
7. WHEN a render resolves, THE Receiver_Core SHALL report the SNR measured per the Glossary definition and SHALL NOT compute it from the gain formula alone.
8. THE Receiver_Core SHALL document the assumptions and limits of the model: a single-plane far-field wave, no ground effect, no polarisation loss, no loop sense ambiguity handling (angle range 180°), and that the model is a simplification of a real ferrite or loop antenna.
9. FOR ALL Antenna_Angle values, the gain SHALL be in [g_floor, 1], and FOR ALL angles, `g(phi + 180, theta)` SHALL equal `g(phi, theta)`.
10. THE Antenna_Model SHALL be reused by every task; the Receiver_Core SHALL NOT provide a separate antenna control for any single task.

### Requirement 9: Noise source and SNR measurement (P1)

**User Story:** As a player, I want a visible noise floor, so that signal strength and SNR have a meaning I can see and hear.

#### Acceptance Criteria

1. THE Noise_Source SHALL generate white Gaussian noise from a seeded pseudo-random generator with a documented seed and RMS level, in an `AudioBuffer` at 48 kHz.
2. WHEN the same seed and parameters are used, THE Noise_Source SHALL produce an identical buffer.
3. THE Receiver_Core SHALL measure SNR from three renders of the same graph (target only, noise only, and the combination) over the steady-state window of `am-receiver-prototype` MC-1.
4. FOR ALL tested Receiver_State values, the SNR from separate renders SHALL equal the SNR from the superposition within 0.5 dB, as evidence that the chain is linear before the detector.
5. WHEN the NARROW setting replaces WIDE, THE measured RF noise power SHALL decrease in proportion to the bandwidth ratio within 1.5 dB.
6. THE Receiver_Core SHALL document the noise level so that, at the best Antenna_Angle with the correct tuning, the SNR is at least 25 dB, and at the worst angle at most 10 dB (provisional).
7. THE Noise_Source SHALL keep the composite RF peak below 1.0 so that the rectifier input is not clamped, and IF the peak reaches 1.0, THEN THE Receiver_Core SHALL throw a `StageError("bpf")`.

### Requirement 10: RC envelope detector calibration, Task D (P1)

**User Story:** As a player, I want to adjust the detector time constant on a test signal, see the carrier ripple and the clipping on the raw trace, and be judged on what survives the later filtering, so that I learn why the envelope detector needs a balanced time constant, and so that the final broadcast I hear is made by my own setting.

#### Acceptance Criteria

1. THE RC_Detector SHALL implement a half-wave diode-RC peak detector sample by sample: charge to the input when the input exceeds the held value, and otherwise decay by `exp(−1 / (Tau · fs))` per sample.
2. THE RC_Detector SHALL be a pure TypeScript function testable in Node without Web Audio.
3. THE Receiver_Core SHALL keep the Milestone 1 rectifier and 2500 Hz low-pass detector as the Milestone 1 regression reference and as the detector of every render while `detectorMode` is `"ideal"`, that is for every beat before Task D. WHEN the Story_Director enters Task D, it SHALL set `detectorMode` to `"rc"`, and from then on THE Receiver_Core SHALL use the RC_Detector with `detectorTauUs` for every render, including Station A and Station B reception, Service_Mode and the Final_Broadcast. THE Receiver_Core SHALL NOT use a separate fixed detector for the Final_Broadcast.
4. WHILE `detectorMode` is `"rc"`, THE Receiver_Core SHALL process the RF_Filter output through the RC_Detector, then the Detector_Chain (2500 Hz 4th-order low-pass and 20 Hz 2nd-order high-pass, with the Milestone 1 constants), then the Hiss_Source injection, then `normalizeDetectorOutput`, then the Audio_LPF. The Hiss_Source SHALL be added before `normalizeDetectorOutput` so that the normalisation does not cancel the Detector_Efficiency.
5. THE Receiver_Core SHALL expose `amWaveform`, `referenceEnvelope`, `detectorOutput` (raw RC_Detector output) and `postChainOutput` of the same render window for the Service_Analyzer, so that the player sees the raw trace and the judged trace together.
6. WHILE `serviceMode` is true, THE Receiver_Core SHALL feed the Service_Test_Signal to the existing receive chain as the input for Task D, and SHALL NOT introduce a separate Signal Generator device or control set.
7. THE Service_Test_Signal SHALL use the carrier 8000 Hz of Station A. THE design phase SHALL fix its message tone and modulation index by numerical verification so that the upper edge of its own pass interval (criterion 12 conditions (a) and (b)) lies within 10% below the upper edge of the Broadcast_Safety_Check pass interval and not above it, and SHALL record the verified values and the candidates rejected.
8. WHILE Tau lies anywhere in its range, THE RC_Detector raw output SHALL show carrier-frequency ripple on the Service_Test_Signal, and THE Receiver_Core SHALL display the raw Ripple_Ratio and the raw Tracking_Error as Raw_Metrics. THE Receiver_Core SHALL NOT use a Raw_Metric in any pass judgement, because the Detector_Chain removes the carrier ripple.
9. THE Receiver_Core SHALL record the analytic bounds with the numbers used: carrier ripple droop per carrier period is about `T_c / Tau`, and diagonal clipping begins when `Tau · 2π·fm · m / sqrt(1 − m²) ≥ 1`. For the 8000 Hz carrier the carrier period is 125 µs.
10. **Small-Tau failure:** BECAUSE the Detector_Chain removes the carrier ripple of a small Tau (the design phase records the measured residual carrier level and the Post_Chain Tracking_Error at small Tau), THE Receiver_Core SHALL judge a too-small Tau by the Detector_Efficiency, which is the detector output level that the later Hiss_Source must compete with. THE Task D condition SHALL be a Detector_Efficiency of at least 0.708 (a voice-to-hiss loss of at most 3 dB), measured on the Service_Test_Signal.
11. **Large-Tau failure:** WHILE Tau is above the clipping limit, THE RC_Detector SHALL cut the falling edges of the envelope (diagonal clipping), and THE Post_Chain Tracking_Error on the Service_Test_Signal SHALL exceed 0.08 (verified by the design phase, with the Tau at which it first does so recorded).
12. THE Task D conditions SHALL be: (a) the Post_Chain Tracking_Error on the Service_Test_Signal is at most 0.08; (b) the Detector_Efficiency on the Service_Test_Signal is at least 0.708; (c) the Broadcast_Safety_Check holds, that is the Post_Chain Tracking_Error of the Broadcast_Check_Clip is at most 0.10 and its Detector_Efficiency is at least 0.708. The thresholds are confirmed or replaced by the design phase from measurement.
13. THE Task D Pass_Region SHALL be the set of Tau for which all conditions of criterion 12 hold. THE design phase SHALL show that it is non-empty and physically reasonable, SHALL exclude visibly too-small Tau (low Detector_Efficiency) and too-large Tau (diagonal clipping), and SHALL record its edges at carrier phases 0°, 15°, 30° and 45° of the 8000 Hz carrier on the 48 kHz grid (six samples per carrier period).
14. THE Task D judgement SHALL use the Detector_Chain only and SHALL NOT include the Audio_LPF, which is not yet set during Task D. WHEN the Audio_LPF is later set in Task E, THE Task E condition of Requirement 11 criterion 13 SHALL re-evaluate the Broadcast_Safety_Check with the player's cutoff.
15. THE Tracking_Error SHALL be computed after alignment of a constant delay: THE Receiver_Core SHALL search the best lag within ±8 samples, refine it to a fractional lag by linear interpolation, and then remove DC and fit the gain by least squares. The design phase SHALL record that an unaligned Tracking_Error is dominated by the detector delay and SHALL NOT be used.
16. THE Receiver_Core SHALL define `detectorTauUs` with a range such that both failure regions and the Pass_Region lie inside it.
17. THE Receiver_Core SHALL use the Service_Test_Signal only inside Service_Mode and SHALL keep Station A and Station B of Milestone 1 unchanged for all other tasks.
18. **Feasibility gate:** BEFORE any Task D implementation, the design phase SHALL show with numbers that the Pass_Region of criterion 13 is non-empty, that both failure regimes produce failing judged metrics, and, if a candidate fails to do so, SHALL record the replacement.
19. FOR ALL Tau values in the range, THE RC_Detector output SHALL be finite and bounded by the input peak.
20. THE RC_Detector SHALL match a SciPy or NumPy reference implementation of the same recurrence within 1e-6 of the peak for Tau values in the range.

### Requirement 11: Audio low-pass filtering against hiss, Task E (P1)

**User Story:** As a player, I want to cut high-frequency hiss above the voice without making the voice dull, so that I learn how low-pass filtering trades noise against fidelity.

#### Acceptance Criteria

1. THE Audio_LPF SHALL be a Butterworth low-pass from `src/dsp/sos.ts` with an adjustable cutoff `audioLpfCutoffHz`, placed after the Detector_Chain of the RC_Detector or of the Milestone 1 detector.
2. THE Audio_LPF SHALL be independent of the RC_Detector: changing `audioLpfCutoffHz` SHALL NOT change `detectorOutput`, and changing `detectorTauUs` SHALL NOT change the Audio_LPF response.
3. THE Hiss_Source SHALL generate seeded, deterministic band-limited or high-pass-shaped noise whose power is concentrated above the voice band, with a documented seed, spectral shape, corner or band edges and RMS level, and the design phase SHALL document the physical story (for example electronic and detector-stage hiss).
4. WHEN the same seed and parameters are used, THE Hiss_Source SHALL produce an identical buffer.
5. THE Hiss_Source SHALL keep its spectrum below the Nyquist limit with a documented margin and SHALL inject the hiss after the Detector_Chain and before `normalizeDetectorOutput` and the Audio_LPF, at an absolute RMS level fixed relative to the audio component of the Reference_Envelope passed through the Detector_Chain and not relative to the detector output, so that a detector with a low Detector_Efficiency lowers the voice-to-hiss ratio.
6. WHEN the Audio_LPF cutoff is above the upper edge of the hiss band, THE Receiver_Core SHALL report the hiss level in the `audioOutput` spectrum, and the level relative to the voice level SHALL be recorded as the unfiltered reference.
7. WHILE the cutoff lies in the Pass_Region, THE Receiver_Core SHALL report a hiss power reduction of at least a threshold dB relative to the unfiltered hiss, and a voice-band loss of at most a threshold dB at 1000 Hz and at 1700 Hz. The candidate thresholds are 20 dB hiss reduction and 3 dB voice-band loss (provisional, to be confirmed by measurement in the design phase).
8. WHEN the Audio_LPF cutoff is below the voice band so that the voice-band loss exceeds its threshold, THE Receiver_Core SHALL report the Task E condition as NOT_YET with the failing metric (voice too dull).
9. THE design phase SHALL fix the Task E hiss reduction and voice-band loss thresholds from measured results, and SHALL record the measured values and the resulting `audioLpfCutoffHz` Pass_Region.
10. THE Receiver_Core SHALL expose the pre-filter and post-filter audio waveforms and spectra of the same render window.
11. THE Receiver_Core SHALL expose the analytic Audio_LPF response, and the response at 1000 Hz, at 1700 Hz and at the hiss band edges SHALL match `IIRFilterNode.getFrequencyResponse` within 0.1 dB.
12. IF the 1700 Hz speech pre-filter of Milestone 1 leaves no meaningful interval between the voice band and the hiss band for the cutoff to separate, THEN the design phase SHALL propose a corrected hiss band or voice band before implementation, and SHALL record it.
13. WHILE `detectorMode` is `"rc"`, THE Task E condition SHALL additionally require the Broadcast_Safety_Check of Requirement 10, evaluated with the player's current `detectorTauUs` and `audioLpfCutoffHz`, so that a later Audio_LPF choice cannot leave the Final_Broadcast in a state that Task D would have rejected.
14. THE Audio_LPF cutoff default SHALL lie outside the Task E Pass_Region, so that Task E starts as NOT_YET.

### Requirement 12: Task pass judgement from reception quality (P1)

**User Story:** As a player, I want each task to end when the radio actually receives well, so that I never have to guess a hidden preset number or compute a formula.

#### Acceptance Criteria

1. THE Receiver_Core SHALL provide one Task_Evaluator per engineering task A to E, each returning PASS or NOT_YET with the measured metrics and one plain-language reason key.
2. THE Task_Evaluator for Task A SHALL report PASS only when the measured SNR is at least 20 dB (provisional) with the correct tuning, regardless of the current RF_Filter setting. THE Task_Evaluator for Task A SHALL NOT require any particular RF_Filter setting (removing the earlier MED-or-NARROW condition), so that Task A is judged on antenna alignment and signal strength alone and does not pre-empt Task C's adjacent-channel problem.
3. THE Task_Evaluator for Task B SHALL report PASS only when the demodulated level loss and the Speech_Fidelity change meet their 3 dB limits, per Requirement 4 criterion 16, and SHALL NOT use a tuning-offset-to-bandwidth ratio.
4. THE Task_Evaluator for Task C SHALL report PASS only when the measured DIR is at least 30 dB (provisional) and the measured Speech_Fidelity `fidelity1700Db` is at least -3 dB (the 1700 Hz speech-fidelity condition of Requirement 5 criterion 9, measured at the current tuning; it is not the Basic_Retention of Requirement 5 criterion 4), for whichever RF_Filter setting and Antenna_Angle the player currently has; Task C's interferer (Requirement 5a) SHALL be introduced so that it is a genuinely new problem regardless of the RF_Filter setting and Antenna_Angle the player leaves `static` with, per Requirement 5a criterion 3.
5. THE Task_Evaluator for Task D SHALL report PASS only when, on the Service_Test_Signal, the Post_Chain Tracking_Error and the Detector_Efficiency meet their Requirement 10 limits, AND the Broadcast_Safety_Check of Requirement 10 holds. The Raw_Metrics SHALL NOT enter the judgement.
6. THE Task_Evaluator for Task E SHALL report PASS only when the conditions of Requirement 11 criteria 7 and 13 hold.
7. THE Task_Evaluator SHALL report PASS for any parameter value that meets the measured quality thresholds of its task, and SHALL NOT require a particular parameter value.
8. THE Pass_Region of each task SHALL be a physically reasonable interval derived from measurement, and WHERE physical correctness conflicts with Pass_Region width, THE design phase SHALL keep the physically correct region regardless of its width.
9. THE Task_Evaluator SHALL read only measured metrics from the render result and the Receiver_State, and SHALL NOT compare a parameter with a hard-coded knob value.
10. WHEN a Task_Evaluator reports NOT_YET, THE Receiver_Core SHALL return which metric fails and by how much, so that the Story_Director can offer a visual and an audio clue.
11. THE Receiver_Core SHALL require the pass condition to hold across two consecutive commit renders before reporting PASS, so that a single lucky commit does not complete a task.
12. THE design phase SHALL define for each task one recognisable reception problem, at least one visual clue and at least one audio clue, and the list of player-adjustable parameters.
13. THE Task_Evaluator functions SHALL be pure and testable in Node on synthetic metric inputs.

### Requirement 13: Story and task integration, stage mapping (P2)

**User Story:** As a developer, I want the five tasks mapped onto the fixed story without adding stages or beats, so that the game stays inside its scope.

#### Acceptance Criteria

1. THE Doc_Set SHALL map Task A and Task B to the `static` beat, Task C to the `storm` beat, and Task D and Task E to the `wait` beat.
2. THE Doc_Set SHALL keep the four fixed stages and SHALL place the `wait` beat in the second half of Stage 2, without adding a fifth stage.
3. THE Doc_Set SHALL record that the `wait` beat contains Task D, then Task E, and then the original companionship wait of about 12 s, with the hidden accumulated tuned time, no countdown, the blank-tape click and Bobo's waiting behaviour kept as in the existing design.
4. WHEN Task D and Task E have both passed, THE Story_Director SHALL close the Service_Analyzer and SHALL return the player to the existing workshop and radio view for the companionship wait.
5. THE Story_Director SHALL start the hidden accumulated tuned time of the companionship wait only after Task D and Task E have both passed.
6. WHILE any of the Task_Evaluators A to E reports NOT_YET, THE Story_Director SHALL keep the `farewell` beat locked.
7. WHEN all five Task_Evaluators report PASS and the companionship wait is complete, THE Story_Director SHALL unlock `farewell`.
8. WHEN the `farewell` beat plays, THE Receiver_Core SHALL play the Final_Broadcast through the receive chain with the player's final calibrated Receiver_State per Requirement 6, and SHALL require no engineering operation.
9. THE `ending` beat SHALL keep the warm ending in which Bobo stays in the workshop.
10. IF the player fails a task repeatedly, THEN THE Story_Director SHALL provide the existing clue ladder of `gameplay-flow.md` with task-specific text and SHALL NOT impose game over.
11. THE Doc_Set SHALL state that the free experiment mode does not affect core story completion.
12. THE Doc_Set SHALL record that `detectorMode` is `"ideal"` (Milestone 1 detector) for every beat before Task D, that the Story_Director sets it to `"rc"` when Task D is entered, and that it stays `"rc"` through Task E, the companionship wait and the `farewell` beat, so that the Final_Broadcast the player hears is the one produced by the detector setting the player chose.
13. THE Doc_Set SHALL describe, in the Task D and Task E player text and in the Notebook, which displays are raw (the RC_Detector output, with ripple) and which are judged (after the Detector_Chain), and SHALL explain that the carrier ripple of an RC detector is removed by the later low-pass filtering and that the time constant is therefore judged on what survives that filtering: diagonal clipping at a large Tau, and a weak output level (Detector_Efficiency) at a small Tau.

### Requirement 14: Picture-book story presentation spec (P2)

**User Story:** As a developer, I want the story illustration list fixed in a spec, so that art scope stays small.

#### Acceptance Criteria

1. THE Doc_Set SHALL define a story/asset spec listing at most six original illustrations: (1) the salvage-yard kitten beside the radio, (2) the kitten listening to the good-night broadcast under the stars, (3) the storm night with the kitten waiting for the broadcast, (4) the morning after the rain with the kitten as a ghost, (5) Granddad's recording workbench, which may be an old photo in the Notebook, (6) Bobo sleeping safely in the present-day workshop.
2. THE story/asset spec SHALL keep the host as voice only and SHALL show the host in no illustration.
3. THE story/asset spec SHALL keep the backstory of `story-rewrite.md`, including the dates of Nov. 3 and Nov. 4, 1978 and the recording source of Granddad's tape through the selectivity rig.
4. THE story/asset spec SHALL realise the storm cut-off by reusing illustration (3) with sound effect, lighting change and captions, and SHALL require no additional illustration.
5. THE story/asset spec SHALL state, for each illustration, the beat where it appears, the caption text key and the file name convention.
6. THE picture-book player SHALL be a later batch; this feature SHALL NOT produce the player or any art.

### Requirement 15: Notebook tutorial content (P2)

**User Story:** As a player with no radio knowledge, I want short notebook pages that explain what I am doing, so that I understand reception without formulas.

#### Acceptance Criteria

1. THE Notebook content spec SHALL define one page for each topic: Receiver Architecture; Using the Service Analyzer; Antenna Alignment; Signal and Noise; Frequency Tuning; Carrier and Sidebands; RF Filtering; Bandwidth and Sound Quality; Envelope Detection; RC Time Constant; Audio Low-pass Filtering; Engineer's Reference.
2. THE Notebook content spec SHALL give each page an everyday-language explanation, operation hints, and an optional advanced formula section, written in English with i18n keys.
3. THE Notebook content spec SHALL define an unlock condition for each page, based on a story beat or a task state.
4. THE Notebook content spec SHALL ensure that no task requires the player to read the advanced formula section or to calculate a value.
5. THE Notebook content spec SHALL state that the tutorials make no claim that violates DSP correctness rule 6.
6. THE Notebook pages "Envelope Detection" and "RC Time Constant" SHALL state in everyday language that the ripple visible on the raw detector trace is expected and is removed by the filtering that follows, that a time constant that is too large cuts the falling edges of the envelope (diagonal clipping) and distorts the voice, and that a time constant that is too small delivers a weak signal that the later hiss overwhelms, and SHALL NOT claim that ripple alone makes a time constant wrong.
7. THE Notebook content spec SHALL contain content and unlock conditions only and SHALL include no art.

### Requirement 16: Optional free experiment mode (P3)

**User Story:** As a curious player, I want to play with the receiver after the story, so that I can explore.

#### Acceptance Criteria

1. WHERE the free experiment mode is built, THE Receiver_Core SHALL allow all control parameters of the Interface Catalogue to change without any task gating.
2. WHERE the free experiment mode is built, THE Story_Director SHALL keep story progress and Task_Evaluator results unchanged by experiment-mode actions.
3. THE free experiment mode SHALL NOT include a Signal Generator.
4. THE free experiment mode SHALL be a later batch and SHALL NOT block any P0, P1 or P2 requirement.

### Requirement 17: Verification and sound-source labelling (P0, P1)

**User Story:** As a developer, I want every new DSP element verified against a reference, so that the technical write-up for the submission is honest.

#### Acceptance Criteria

1. THE Receiver_Core SHALL provide unit tests for the Tuning_Mapper, Antenna_Model, RC_Detector, Hiss_Source, Audio_LPF design, Task_Evaluators, SNR superposition, render generation handling and Receiver_State, running in Node with Vitest, using the approved `fast-check` library for every property-based test (installed as a devDependency in the task phase, not in this design phase).
2. THE project SHALL provide SciPy or NumPy reference data for the new band-pass bandwidths, the RC recurrence, the Audio_LPF and the loop gain formula, stored as JSON, and SHALL have the Node tests compare against that data, using reproducible scripts under `scripts/reference/*.py`.
3. THE design phase SHALL check whether Python, NumPy and SciPy are available in the current development environment and SHALL record the result (version numbers if present, the exact error if absent) in the Technical_Review, without fabricating a cross-check result. IF SciPy or NumPy is unavailable, THEN THE Technical_Review SHALL mark the independent cross-check **pending** (not done, not skipped) and SHALL record the reproducible `scripts/reference/*.py` script(s) and the manual procedure to run them once the dependency is installed; this pending status SHALL NOT block P0 or P1 implementation, and SHALL be scheduled as its own task in the tasks document.
4. THE Receiver_Core SHALL extend the m1-report regression (`runCoreTests`) so that Milestone 1 results still pass after this feature (ACR 43.5 dB tolerance of 1 dB with the original 5000 Hz setting).
5. THE tests SHALL pass typecheck, the test suite and the build, before any change is proposed for merge.
6. THE Receiver_Core SHALL label each cue and displayed value as AM pipeline render, pre-generated DSP output, pre-recorded audio or playback mix, and no label SHALL describe the playback mix as receiver DSP.
7. THE Technical_Review SHALL state which measurements run in Chrome manually and which run in Node, and SHALL classify every verification item into exactly one of: feasibility verification (Node scripts, already run in this design phase), formal implementation (Vitest unit and property tests, not yet started), or browser acceptance (manual Chrome procedure, pending). The 35 s Final_Broadcast render-time test, the short-block interactive-render latency test and the `IIRFilterNode.getFrequencyResponse` comparison SHALL each have a written, reproducible procedure recorded before implementation, even though they cannot be executed in this design phase.
8. THE Technical_Review SHALL record every threshold marked provisional in this document together with the measured value that confirms or replaces it.
9. THE Receiver_Core's property-based tests SHALL cover at least: legal filter parameters and Nyquist margins for every dial position and RF_Filter setting (Requirement 5 criterion 3); FFT frequency-axis correctness (bin `k` corresponds to `k·fs/N`, and the measured peak of a synthesized tone falls within one bin of its true frequency); Antenna_Model bounds, 180-degree symmetry and independence from the Noise_Source (Requirement 8 criteria 4 and 9); RC_Detector numerical stability (finite output bounded by the input peak, Detector_Efficiency non-decreasing in Tau); Receiver_State valid ranges (RangeError and unchanged state on invalid input, JSON round trip); and the Render_Generation stale-result guard under arbitrary interleavings of render requests and resolutions (Requirement 18 criteria 5 to 7).
10. THE design phase and the task phase SHALL record, in `docs/development-log.md`, every property test's pass/fail result and any shrunk counterexample `fast-check` reports during development, kept separate from narrative or design notes, for the Kiroween technical write-up.

### Requirement 18: Performance, responsiveness and update policy (P0)

**User Story:** As a player, I want the radio to respond without freezing the page and never show an outdated result, so that tuning feels usable.

#### Acceptance Criteria

1. THE Receiver_Core SHALL run DSP renders on commit events (drag release, step press, button press, task parameter commit) and SHALL NOT run a render per animation frame.
2. THE Receiver_Core SHALL reuse the existing offline rendering architecture and SHALL NOT introduce AudioWorklet or continuous tuning.
3. THE design phase SHALL evaluate short signal blocks for measurement updates (spectrum and metrics) against full-length renders, and SHALL record render time and result fidelity for each.
4. WHEN the user stops operating a control, THE Receiver_Core SHALL start the re-render only after a settle interval (debounce) whose length the design phase fixes by measurement.
5. THE Receiver_Core SHALL assign a Render_Generation to every render request and SHALL publish a result only when its Render_Generation equals the latest requested generation.
6. IF a render resolves with a Render_Generation older than the latest requested generation, THEN THE Receiver_Core SHALL discard the result and SHALL NOT overwrite the published result or the Task_Evaluator input.
7. WHILE a render is in progress, THE Receiver_Core SHALL queue at most one pending render and SHALL discard older pending requests.
8. THE Receiver_Core SHALL render the interactive preview at 1 second or less per render, inside the 1-5 s range validated by Milestone 1 (provisional).
9. THE Technical_Review SHALL record the measured preview render time in Chrome, and WHEN the median render time exceeds 1500 ms, THE design phase SHALL propose a reduction (shorter window, fewer sections or cached noise) before implementation proceeds.
10. THE Receiver_Core SHALL keep the immediate controls (dial position, antenna angle, knob display) readable from Receiver_State without waiting for a render.
11. THE Receiver_Core SHALL state in the design that continuous tuning, live filtering and AudioWorklet remain out of scope, and the Doc_Set SHALL NOT claim real-time demodulation.

### Requirement 20: Scope and process constraints (P0)

**User Story:** As the developer, I want fixed boundaries, so that competition time is not lost to expansion.

#### Acceptance Criteria

1. THE feature SHALL leave `src/game-preview/*`, `game-preview.html`, Codex art and Codex's separate branches unmodified.
2. THE feature SHALL keep the seven story beats, the five engineering tasks A to E, at most six story illustrations and the single warm ending, and SHALL add no story beat, no further engineering task and no Signal Generator.
3. THE feature SHALL add no npm package without the developer's approval. `fast-check` is approved as a devDependency for property-based testing and SHALL be installed only in the task phase, not during requirements or design.
4. THE feature SHALL include no commit, push, merge to `main` or deployment performed by an agent.
5. THE feature SHALL start implementation of a task only after the developer approves the requirements, the design and the tasks documents, and after the Doc_Set update of Requirement 19 is confirmed.
6. THE implementation SHALL be delivered in batches in the order P0, P1, P2, P3, and within P0 the Requirement 19 documentation update SHALL come first; P3 SHALL be cut first when time is short.
7. THE Receiver_Core SHALL contain no mock or fabricated value presented as a DSP result.

### Requirement 21: Honest Task A / Task C split and the storm interference scenario (P0, P1)

**User Story:** As a player, I want `static` and `storm` to each ask a genuinely different question, so that passing Task A does not quietly solve Task C for me and the game never resets a setting I chose.

#### Acceptance Criteria

1. THE Task_Evaluator for Task A (Requirement 12 criterion 2) SHALL depend only on measured SNR and correct tuning and SHALL NOT depend on `rfBandwidthSetting`, so that any RF_Filter setting the player used to pass Task A carries forward into `storm` unchanged.
2. THE Story_Director SHALL NOT reset `antennaAngleDeg`, `rfBandwidthSetting` or any other control parameter on entry to `storm` or at any other beat transition. Open issue O-5 of `docs/game-design/integration-contract.md` (the proposal to reset `rfBandwidthSetting` to `"wide"` on entering `storm`) is withdrawn and replaced by this requirement.
3. THE design phase SHALL verify, by measurement, that the Station_Interferer introduced in `storm` (the alignment-whistle channel) presents a DIR and Speech_Fidelity problem under at least one combination of `rfBandwidthSetting` and `antennaAngleDeg` that a player could plausibly carry over from a passed Task A, so that Task C (Requirement 12 criterion 4) is not automatically already passed for every player.
4. THE design phase SHALL record, from measurement, which RF_Filter setting or settings and which Antenna_Angle ranges let Task C PASS in the storm scenario, and SHALL document any setting for which Task C's DIR or retention condition cannot be met (for example if NARROW's Speech_Fidelity loss, per Requirement 5 criterion 9, is severe enough that NARROW itself fails Task C's Speech_Fidelity condition of Requirement 12 criterion 4) as an honest trade-off, not as a defect to hide.
5. WHEN the player enters `storm` with a RF_Filter setting and Antenna_Angle that already pass Task C's conditions, THE Story_Director SHALL report Task C as passing on the first qualifying pair of consecutive commit renders inside `storm`, exactly as Requirement 12 criterion 11 requires for any other starting point, and SHALL NOT treat this as a special case.
6. IF a change in Receiver_State (RF_Filter setting, Antenna_Angle, tuning or the interference scenario) changes the measured reception quality, THEN THE Story_Director SHALL give the player an observable story and operation response (a caption line, a Bobo reaction, or a Signal_Meter / interference-number change), per the existing cue system, and SHALL NEVER change a control parameter silently.
