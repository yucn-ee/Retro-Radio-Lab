# Receiver MVP DSP — Technical Review

This document satisfies Requirement 1 of `receiver-mvp-dsp` and carries the measurement tables required by Requirements 4, 5, 6, 10, 11, 17 and 18. All numeric feasibility work in this document was computed with a non-shipped Node script set under `scripts/feasibility/` (plain double-precision TypeScript/JS, importing `src/dsp/sos.ts` directly; no new dependency; not part of the Vite build and not imported by `src/`). Numbers measured inside a real browser (Chrome, `OfflineAudioContext`, `IIRFilterNode.getFrequencyResponse`) are marked **(pending Chrome measurement)** and are not invented here, per the environment rules.

## 1. Branch, commit and automated results (Req 1.1)

- Branch: `feat/receiver-mvp-dsp`, based on `origin/integration/rrl-mvp` at `bf94174` ("Merge origin/codex/workshop-prologue into integration/rrl-mvp").
- `npm.cmd run typecheck`: exit 0 (`tsc --noEmit`, no output).
- `npm.cmd test` (`vitest --run`): exit 0. 23 test files, 361 tests passed, duration 28.01 s.
- `npm.cmd run build` (`vite build`): exit 0. 63 modules transformed; `dist/index.html`, `dist/game-preview.html` and the bundled Codex art/fonts/game-preview assets were emitted.
- Source tree: 77 files under `src/` (counted with `Get-ChildItem src -Recurse -File`). `tests/unit/` holds 25 spec files.
- Node v26.13.1. Python is present (MSYS2 `python`/`python3` 3.14.7; the `py` launcher with `-V:3.14` and `-V:3.13`) but `numpy`/`scipy` are **not installed** on any of them (`ModuleNotFoundError: No module named 'numpy'`), re-confirmed in this revision (§14a). No Python reference was produced in this phase; all feasibility numbers below are pure double-precision TypeScript/JS, computed with the same `designButterworthBandpass`/`designButterworthLowpass`/`designButterworthHighpass`/`sosResponse` functions that ship in `src/dsp/sos.ts`, so they are internally consistent with the Milestone 1 implementation (not an independent third-party cross-check; that remains open and pending, same as Milestone 1's Req 11, see §14a for the reproducible procedure).
- **This revision (developer-approved corrections)** adds: the Game_Dial step correction from 10 to 1 kHz, the two Station_Window/Guard_Position definitions, the RF_Filter boundary (clamping) policy for centres near a window's outer edge, the measured 1.7 kHz near-sideband retention of MEDIUM and NARROW, the Task B tuning-offset evaluator rule, and the Task A/Task C split with a measured storm interference scenario (§6a). It also records the approved play-time retarget to about 10-15 minutes and the approved `fast-check` devDependency (installed only in the task phase).

## 2. Milestone 1 exported signatures, read from source (Req 1.2)

| Module | Exports (as read) |
|---|---|
| `src/config/frequencyPlan.ts` | `FS=48000`, `NYQUIST_HZ`, `CARRIER_A_HZ=8000`, `CARRIER_B_HZ=16000`, `TONE_A_HZ=1000`, `TONE_B_HZ=1400`, `CARRIER_AMPLITUDE=0.25`, `MOD_INDEX=0.8`, `BASEBAND_LIMIT_HZ=2000`, `ANALYSIS_WINDOW_START=4800`, `ANALYSIS_WINDOW_END=28799`, `ANALYSIS_WINDOW_LENGTH`, `BPF_DEFAULT_BANDWIDTH_HZ=5000`, `interface Station`, `STATIONS`, `sidebandsHz(station)`, `bpfEdgesHz(centerHz, bandwidthHz?)`, `isBelowNyquist(hz, fs?)`, `assertBelowNyquist(label, hz, fs?)` |
| `src/state/receiverState.ts` | `interface ReceiverStateData { bpfCenterHz, bpfBandwidthHz, bpfSections, outputGain }`, `interface ReceiverState { get, set, subscribe }`, `RECEIVER_STATE_DEFAULTS`, `createReceiverState(init?)` |
| `src/audio/offline.ts` | `class StageError extends Error`, `class ConfigError extends Error`, `assertFinite(stage, buf)`, `interface RenderConfig { lengthSamples, numberOfChannels? }`, `type OfflineContextLike = OfflineAudioContext`, `interface RenderOptions { createContext? }`, `renderOffline(stage, config, build, options?)` |
| `src/audio/synthesis.ts` | `TONE_RENDER_SAMPLES=FS`, `type Modulator = {kind:"tone",hz} \| {kind:"buffer",buffer}`, `interface StationConfig { id, enabled, carrierHz, carrierPhaseRad, carrierAmplitude, modIndex, modulator }`, `defaultStations(overrides?)`, `validateStation(s)` (throws `ConfigError`), `buildStationGraph(ctx, s)`, `renderSynthesis(stations, lengthSamples)` (async) |
| `src/audio/receiver.ts` | `DETECTOR_LPF_HZ=2500`, `DETECTOR_LPF_ORDER=4`, `DETECTOR_HPF_HZ=20`, `DETECTOR_HPF_ORDER=2`, `RECTIFIER_CURVE=[1,0,1]`, `interface ReceiverTaps { bpf, rectifier, lpf, hpf, sampleRate:48000 }`, `bpfSosFor(state)`, `interface BandpassChain`, `buildSosChain(ctx, sos)`, `buildBandpassChain(ctx, sos)`, `renderBandpass(...)`, `renderReceiver(rf, state, options?)` (async; 4-channel tap buffer via `ChannelMergerNode(4)`), `TARGET_PEAK_DBFS=-3`, `TARGET_PEAK`, `SETTLE_SECONDS=0.1`, `SILENCE_FLOOR=1e-12`, `normalizeDetectorOutput(hpf, fs)` |
| `src/audio/speech.ts` | `SPEECH_CLIP_URL`, `SPEECH_LEAD_S=0.1`, `SPEECH_TAIL_S=0.1`, `SPEECH_HPF_HZ=80`/`ORDER=2`, `SPEECH_LPF_HZ=1700`/`ORDER=8`, `REFERENCE_PLAYBACK_GAIN`, `SPEECH_CLIP_MISSING_MESSAGE`, `class SpeechClipMissingError extends StageError`, `interface ClipResponseLike`, `type ClipFetch`, `loadSpeechClip(...)` (async), `peakAbs`, `peakNormalize`, `downmixToMono`, `speechLengthSamples`, `referencePlaybackSamples`, `interface DecodedClipLike`, `interface SpeechPrefilterOptions extends RenderOptions`, `interface SpeechPrefilterResult`, `renderSpeechPrefilter(...)` (async), `interface SpeechRunOptions extends RenderOptions`, `interface SpeechRunResult`, `runSpeechRun(modulator, "A"\|"B")` (async) |
| `src/dsp/sos.ts` | `type Sos = Array<[b0,b1,b2,a1,a2]>`, `butterworthQs(order)`, `designButterworthLowpass(fs, fcHz, order)`, `designButterworthHighpass(fs, fcHz, order)`, `maxPoleRadius(sos)`, `designButterworthBandpass(fs, f1Hz, f2Hz, sections)`, `sosResponse(sos, fs, freqsHz)` |
| `src/dsp/fft.ts` | `fftHann(x, n)` |
| `src/dsp/dft.ts` | `dftBins(x, start, len, bins)` |
| `src/verify/*` | `bpfCheck.ts: summarizeBpf`; `coreTests.ts: MetricResult, CoreTest2Result, CoreTestReport, ReportConfig, ..., runCoreTests(state, options?)` (async, full list in Milestone 1 handoff); `metrics.ts: measureSinad, measureThd, measureNre, classifySelectivity, classifyOverall, dirFromPowers, measureDir, toneAmplitude, acrFromAmplitudes, measureAcr` (async); `receiverCheck.ts: summarizeTaps, summarizeNormalized`; `synthesisCheck.ts: summarizeSynthesis` |
| `src/ui/*` | `spectrumView.ts: frequencyToX, dbfsToY, frequencyTicks, passbandRect, drawSpectrum`; `resultsTable.ts: reportToRows, formatNumber, renderRows`; `tuningInput.ts: parseCenterInput` |

No module named in the Introduction is missing; no signature differs from the Milestone 1 handoff (Req 1.6 — no action needed).

## 3. `src/game-preview` isolation from the DSP (Req 1.3)

`grep_search` for `dsp/|audio/|state/|AudioContext|\.\./(config|verify)` across `src/game-preview/*.ts` returned **no matches**. Confirmed separately: `radio-settings.ts` has no imports at all (it is a standalone fictional-value module). `src/game-preview/main.ts` wires `radio.ts`, `bobo.ts`, `workshop.ts`, `dial-gesture.ts`, etc., none of which reference `src/dsp`, `src/audio`, `src/state` or construct `AudioContext`/`OfflineAudioContext`. The game creates no audio context today; this is current and unchanged by this review.

## 4. Game_Dial and fictional bandwidths (Req 1.4)

From `src/game-preview/radio-settings.ts`:

```ts
export const dial = { min: 600, max: 1600, step: 10 } as const;
export const bandwidths = { wide: 10, medium: 6, narrow: 3 } as const;
export const defaultRadioSettings = { frequencyKhz: 820, bandwidth: "wide", volumePercent: 50 };
```

Dial range 600–1600 kHz, step 10 kHz, 101 positions. `bandwidths` values (10/6/3) are unitless fictional display numbers only; they are not Hz and not read by any DSP code.

## 5. Doc_Set conflicts with code or with this feature (Req 1.5)

| Document | Line(s) | Statement | Conflict |
|---|---|---|---|
| `docs/game-design/audio-cue-sheet.md` | 12 | "The game's dial (540-1600, step 10) ... are fictional values" | Says **540**, not 600. The code (`radio-settings.ts`) and `integration-contract.md`/`gameplay-flow.md` use 600. Needs correction in Req 19 documentation batch. |
| `docs/game-design/integration-contract.md` | 102 | "WIDE / MED / NARROW ... Not mapped. The DSP band-pass stays at 5000 Hz." | True today; this feature changes it (Req 5). Must be rewritten, not merely "conflicting." |
| `docs/project-brief.md` | 44, 50 | "fixed 5000 Hz bandwidth, and adjustable bandwidth is future work"; "WIDE / MED / NARROW buttons change the playback mix, not the DSP band-pass" | Same — accurate for Milestone 1, intentionally superseded by this feature; flagged for the Req 19 update. |
| `.kiro/steering/project-rules.md` | 52 | DSP correctness rule 6: "While WIDE / MED / NARROW only change playback mix levels, they must not be described as changing the DSP band-pass bandwidth." | Must be revised once WIDE/MED/NARROW drive the real band-pass (Req 19.4); until the revision lands, this feature's own code must not contradict the still-current rule. |
| `docs/game-design/audio-cue-sheet.md` | 47 | Whistle leak gain table as a playback mix (WIDE −6 dB / MED −16 dB / NARROW off) | Not a factual conflict, but after Requirement 5 the whistle level will also be determined by the real DIR of each RF_Filter setting (Req 5.6, 5.7); the cue sheet must note that the *mix* value and the *measured* DSP level are now two different, both-real numbers. |
| `docs/game-design/gameplay-flow.md` | 98–108 | `wait` beat = ~12 s companionship wait only | Must be updated per Requirement 13 to insert Task D then Task E before the companionship wait. |

No other numeric conflict was found; the 48 kHz scaled-plan wording (8000/16000 Hz carriers, 1700 Hz speech limit) is consistent everywhere it appears.

## 6. Dial-to-carrier mapping feasibility (Req 4)

Script: `scripts/feasibility/rf.mjs` section 1.

**Option A — single global linear map**, `centre(d) = 8000 + 800·(d − 1080)` Hz (fixed by the two anchor points 1080→8000, 1090→16000):

| Dial d | Centre (Hz) |
|---|---|
| 600 | −376000 (off-band) |
| 1070 | 0 |
| 1079 | 7200 |
| 1080 | 8000 |
| 1081 | 8800 |
| 1085 | 12000 |
| 1090 | 16000 |
| 1095 | 20000 |
| 1100 | 24000 (= Nyquist, off-band) |
| 1600 | 424000 (off-band) |

With this map, the on-band dial fraction (centre inside the valid [margin, Nyquist − margin] window for each RF_Filter setting, margin 500 Hz) is **1.4 % – 2.5 %** of the full 600–1600 range (13.75–25 dial-kHz wide out of 1000), confirming Req 4.4: a linear map over the whole dial range leaves nearly all positions off-band (noise only). This is physically expected: 1000 kHz of dial maps to 800 kHz of scaled spectrum at 800 Hz/dial-kHz, while Nyquist is only 24000 Hz.

**Option B — piecewise per-station window**, `s` Hz per dial-kHz inside a half-width-`w` kHz window around each station, off-band elsewhere:

- `s=200, w=5`: A window [1075,1085] → 7000–9000 Hz; B window [1085,1095] → 15000–17000 Hz. Windows touch at d=1085 with a 6000 Hz jump (9000→15000).
- `s=400, w=5`: A window [1075,1085] → 6000–10000 Hz; B window [1085,1095] → 14000–18000 Hz. Touch at d=1085, 4000 Hz jump (10000→14000).

**Recommendation: Option B**, piecewise local window, `s=400 Hz/dial-kHz`, `w=5` dial-kHz half-window per station, centred on the two stations (1080, 1090), with everything outside both windows reported as off-band noise. Rationale:
- It gives useful on-band dial travel (10 kHz-wide window per station, i.e. ±5 dial-kHz) instead of the 1.4–2.5 % under Option A, while keeping Req 4.3's "linear inside the on-band window" requirement (the per-station map is linear within each window).
- It matches the existing fictional Game_Dial step of 10 kHz: one dial step moves the mapped centre by 4000 Hz, a usable increment relative to the narrowest 3000 Hz RF_Filter bandwidth.
- The discontinuity at the window boundary (d=1085, exactly between the two stations) is not a player-reachable "tuned" position for either station and is reported as off-band noise right up to each window edge, so the player never perceives it as a jump within a station's reception; it only matters for a schematic full-band view.
- **Data_Tag**: the Local_Spectrum_View (real FFT of the actual render, the mapped centre, and the RF_Filter passband overlay) is tagged `measured`. A full-band Station_Search_View spanning 600–1600 kHz with station markers at 1080/1090 is schematic (it cannot show real spectra for the 98 %+ of the dial with no scaled-DSP equivalent) and must be tagged `illustrative` end-to-end if built; Requirement 4.7/4.8 already requires this decision to be recorded. This review recommends building the Station_Search_View as a static illustrative strip (markers only, no live data) rather than skipping it, so the player always has *some* global orientation, but every value in it is `illustrative`.

**Off-band behaviour (Req 4.6):** for any dial value whose mapped centre or whose RF_Filter edges at that centre fall outside (0, 24000) Hz with the stated margin, or any dial value outside both per-station windows, the Tuning_Mapper returns an explicit off-band result (not a thrown error); the receiver renders `Noise_Source` only through the chain (Req 4.10).

## 6a. Developer correction: 1 kHz dial step, window/guard definition, BPF boundary policy, 1.7 kHz retention, and the Task A/C split (Req 4, 5, 21)

Script: `scripts/feasibility/tuning.mjs`, full output in `.tmp-logs/tuning-1khz.log`. This section supersedes §6's step-10 figures where they conflict; §6's recommendation of the piecewise Option B mapping itself stands.

**Dial step correction (Req 4.1).** The Game_Dial step changes from 10 kHz to 1 kHz; the 600–1600 kHz range and the existing radio art are unchanged. This is recorded as a Codex action item in `integration-contract.md` §0a: the dial knob gesture must quantise ten times finer, and the frequency display needs one more digit.

**Windows and guard (Req 4.4).** Each Station_Window is 10 dial-kHz wide: A = [1075, 1084] (dial offsets −5..+4 relative to 1080, scaled centres 6000–9600 Hz), B = [1086, 1095] (offsets −4..+5 relative to 1090, scaled centres 14400–18000 Hz). The single Guard_Position 1085 sits exactly between them (5 kHz from each station) and is always off-band, so the windows never touch. On-band positions over the whole 600–1600 range: 20 of 1001 (2.0 %), confirming Req 4.6's expectation that most of the dial stays off-band even under the per-station option. T1 in the log tabulates every dial value 1072–1098 with its mapped centre or held value.

**BPF boundary policy (Req 5.3).** With the nominal bandwidths unchanged (WIDE 14000/3, MEDIUM 5000/4, NARROW 3000/4) and a 500 Hz edge margin, the nominal WIDE band would be illegal at eight on-band or held positions: 1075–1078 (centre 6000–7200 Hz; nominal lower edge −1000 to 200 Hz, i.e. negative or inside the margin) and 1092–1095 (centre 16800–18000 Hz; nominal upper edge 23800–25000 Hz, i.e. inside the margin or above Nyquist). T2/T3 confirm the fix: clamping the *effective* bandwidth of a setting at a centre to `min(nominal, 2·(centre − 500), 2·(23500 − centre))` keeps every edge inside [500, 23500] Hz at all 1001 dial positions for all three settings, with zero build errors and zero margin violations (T3: WIDE min lower edge 500 Hz, min margin to Nyquist 500 Hz, max pole radius 0.9690; MEDIUM min lower edge 3500 Hz; NARROW min lower edge 4500 Hz — all comfortably stable). WIDE clamps at 988 of 1001 positions (nearly everywhere, since 14000 Hz needs a centre in [7500, 16500] to stay unclamped) but inside the two Station_Windows it is unclamped at 1079–1084 and 1086–1091, clamped only at the four outer positions nearest the window edges (1075–1078, 1092–1095); MEDIUM and NARROW never clamp inside either window. Example: at dial 1075 (centre 6000 Hz), WIDE's effective bandwidth is 11000 Hz (edges 500–11500), still wider than MEDIUM's 5000 Hz. No setting at any dial position builds an illegal filter.

**Formal implementation data (Task 5.1).** `src/receiver/rfFilter.ts` (`RF_FILTER_TABLE`, `EDGE_MARGIN_HZ`, `effectiveBandwidthHz`, `bpfSosForSetting`, `rfFilterResponse`) reproduces the feasibility policy. The full table for all 1001 dial values and 3 settings (dial, on-band flag, held centre, nominal and effective bandwidth, lower and upper edge, margins to 0 Hz and to Nyquist, clamped flag, max pole radius) is in `docs/data/rf-filter-table.csv` (3003 rows), written by `node scripts/dump-rf-filter-table.mjs` from the real code; `tests/unit/rfFilter.test.ts` fails if the CSV is stale. Summary read from that CSV by the test: WIDE clamped at 988 of 1001 positions, effective bandwidth minimum 11000 Hz (centre 6000 Hz or 18000 Hz), min lower edge 500 Hz, min margin to Nyquist 500 Hz, max pole radius 0.9690. MEDIUM and NARROW clamped at 0 positions (MEDIUM min lower edge 3500 Hz, max pole radius 0.9231; NARROW min lower edge 4500 Hz, max pole radius 0.9418). Inside the windows WIDE is clamped at exactly dial 1075-1078 and 1092-1095. These match the feasibility figures above. Sideband gain at 8000 Hz +/- 1700 Hz from `sosResponse` of the shipped design: MEDIUM -0.077 / -0.284 dB, NARROW -6.245 / -5.468 dB (feasibility table: -0.08 / -0.28 and -6.25 / -5.47 dB; agreement within 0.01 dB). The -0.49 / -6.62 dB figures in the table above are demodulated 1700 Hz level relative to the 1000 Hz tone through the detector chain, a different quantity from the filter-only sideband gain, so they are not reproduced by this unit test. They are unchanged.

**1.7 kHz near-sideband retention, the Speech_Fidelity measure (Req 5 criterion 9; separate from the basic ± 1000 Hz retention of Req 5.4, which is judged at perfect tuning only).** At perfect tuning on Station A, analytic sideband gain at carrier ± 1700 Hz relative to the carrier, and demodulated 1700 Hz amplitude relative to the 1000 Hz tone (Milestone 1 detector, m = 0.5):

| Setting | BW | Sideband gain −1700/+1700 (dB) | Demod 1700 re 1000 (dB) |
|---|---|---|---|
| WIDE | 14000 | 0.00 / −0.02 | −0.19 |
| MEDIUM | 5000 | −0.08 / −0.28 | −0.49 |
| NARROW | 3000 | −6.25 / −5.47 | **−6.62** |

NARROW loses 6.6 dB of the 1700 Hz speech content at the Milestone 1 bandwidth (3000 Hz), because the ±1700 Hz sidebands sit only 1500 Hz inside the ±1500 Hz half-bandwidth of a 3000 Hz filter — i.e. right at its own edge. A supplementary sweep (same table, T4) shows the loss falls to −3.71 dB at 3400 Hz, −1.46 dB at 4000 Hz and −0.49 dB at 5000 Hz (= MEDIUM). **This is reported as a real, measured fidelity-versus-rejection trade-off, not hidden and not treated as disqualifying NARROW by construction**: NARROW still gives the best adjacent-channel rejection of the three (§7), it simply costs more voice fidelity at 1.7 kHz than MEDIUM or WIDE at its current 3000 Hz bandwidth. The design does not widen NARROW to fix this, because 3000 Hz is also the value that gives Task D and Task E their wide, already-measured Pass_Regions (§9–10); the trade-off is recorded for Task C's evaluator (next item) and for the Notebook text instead.

**Task B evaluator (Req 4.16; rule (i) is withdrawn, rule (ii) is the only pass condition).** T5 sweeps mis-tuning at Station A, in 400 Hz dial-kHz steps, with two candidate pass rules: (i) "5 % of current bandwidth" (|offset| ≤ 700 Hz WIDE, ≤ 250 Hz MEDIUM, ≤ 150 Hz NARROW — none of these line up with the 400 Hz dial-kHz grid except k = 0 for MEDIUM/NARROW and k ∈ {−1,0,1} for WIDE); and (ii) a quality-based rule requiring both the demodulated level loss ≤ 3 dB and the 1700 Hz retention not falling more than 3 dB below its value at perfect tuning. Rule (ii) is adopted as the Task_Evaluator condition because it is reachable at more than a single dial step for every setting (it rejects large offsets only for NARROW inside the Station A window; off-band positions never pass), and because it is a measured reception-quality statement rather than an arbitrary fraction of a bandwidth number that happens not to align with the 1 kHz grid. Measured Pass_Region under rule (ii), as printed by T5 in `.tmp-logs/tuning-1khz.log`: WIDE k = −5..+4 and MEDIUM k = −5..+4 (the whole Station A window; WIDE's worst level loss is 1.20 dB, MEDIUM's 2.52 dB at k = −4, MEDIUM's worst fidelity change −2.74 dB at k = +3); NARROW k = −2..+2 (−800 to +800 Hz; outside it the level loss exceeds 3 dB: 3.32 dB at k = −3, 3.90 dB at k = +3).

**Correction 2026-11-30.** An earlier revision of this paragraph gave MEDIUM k = −2..+1 and NARROW k = −1..+1. Those values do not match the T5 rule (ii) output: MEDIUM −2..+1 is the T5 "1 dB rule" column, and NARROW −1..+1 matches neither column (3 dB rule −2..+2, 1 dB rule 0..+1). The shipped evaluator reproduced the T5 rule (ii) output (task 15.3, development log 2026-11-30). The developer kept rule (ii) with its 3 dB thresholds (option (a)): Task B is the entry-level tuning task, its teaching goal is finding the target station and reading the spectrum and reception quality, not fine-tuning precision. T5 full numbers per k (level re perfect tuning, ret1700):

| k | WIDE level / ret | MEDIUM level / ret | NARROW level / ret |
|---|---|---|---|
| −5 | −0.65 / −0.27 | −2.25 / −1.63 | −6.12 / −0.44 |
| −4 | −1.11 / −0.17 | −2.52 / −1.80 | −5.22 / −0.95 |
| −3 | −0.90 / −0.31 | −0.38 / −1.92 | −3.32 / −1.60 |
| −2 | −0.45 / −0.25 | −0.58 / −1.44 | −1.98 / −2.10 |
| −1 | −0.16 / −0.22 | +0.22 / −0.77 | −1.07 / −3.09 |
| 0 | 0.00 / −0.19 | 0.00 / −0.49 | 0.00 / −6.62 |
| +1 | −0.01 / −0.19 | +0.03 / −0.26 | −0.39 / −4.61 |
| +2 | −0.21 / −0.19 | +0.08 / −2.34 | −2.22 / −2.37 |
| +3 | −0.59 / −0.22 | −0.92 / −3.23 | −3.90 / −1.39 |
| +4 | −1.20 / −0.26 | −1.79 / −2.66 | −5.36 / −0.56 |

In shipped terms `levelLossDb1000 = max(0, −level)`, `fidelity1700Db = ret`, `fidelityDeltaDb = ret − ret(k = 0)`. Spec correction before Task 8: the contradictory "offset ≤ 5 % of bandwidth" condition is removed from requirements, design, contract and gameplay flow. In the shipped terms rule (ii) reads: `levelLossDb1000` (demodulated 1000 Hz level loss versus perfect tuning) ≤ 3 dB AND `fidelityDeltaDb` (demodulated 1.7 kHz-versus-1 kHz level, change from its perfect-tuning value) ≥ −3 dB. The k ranges above are the T5 numbers; the per-setting regions are re-measured with the shipped evaluator in task 15.3. The two quantities are kept apart: the basic RF filter specification (Req 5.4, Property 4) is the filter gain at the target carrier ± 1000 Hz within 3 dB at perfect tuning only (developer-approved scope; the attenuation of a mistuned carrier is Task B's teaching purpose), while the 1.7 kHz speech fidelity is a demodulated measure used by the Task B and Task C evaluators and is not part of that basic specification.

**Task A / Task C split and storm scenario (Req 21).** T6 renders the two-station composite (Station A target at bearing 30°, Station B interferer "alignment whistle" at bearing 70°, matching `antennaModel.ts`'s constants) at Station A tuning, sweeping antenna angle with `rfBandwidthSetting` carried over unchanged from whatever `static` left it at (Task A's evaluator no longer requires MED or NARROW, so WIDE is a realistic carry-over). Measured DIR (minimum over 6 carrier-phase pairs) and the Speech_Fidelity gate (demodulated 1.7 kHz re 1 kHz ≥ −3 dB, from the table above):

| Antenna angle (deg) | WIDE DIR min (dB) | MEDIUM DIR min (dB) | NARROW DIR min (dB) | Pass (DIR≥30 & Speech_Fidelity≥−3 dB) |
|---|---|---|---|---|
| 0 | 25.8 | 71.1 | 106.3 | MEDIUM only |
| 30 | 13.9 | 65.3 | 89.0 | MEDIUM only |
| 69 (worst, facing interferer) | 5.8 | 53.7 | 81.8 | MEDIUM only |
| 90 | −0.9 | 46.7 | 77.5 | MEDIUM only |
| 120 | −41.7..−30.3 | 24.7..60.1 | 55.4..139.0 | none |
| 160 | 61.4..139.3 | 85.2..139.2 | 138.7..139.0 | WIDE and MEDIUM |
| 170 | 37.4..55.8 | 75.9..139.2 | 138.7..139.0 | WIDE and MEDIUM |

MEDIUM passes Task C's DIR condition at most, not all, antenna angles on the 5° grid (**correction 2026-11-30**: an earlier revision quoted T6 as "MED reaches DIR >= 30 at every angle on the 5 deg grid: true"; the T6 output in `.tmp-logs/tuning-1khz.log` prints `false`, and the 120° row above shows MEDIUM at 24.7..60.1 dB, below 30 dB at the worst phase; the table values were always the T6 values). **This directional-antenna scenario is historical: the loop antenna and Task A left the competition MVP on 2026-11-30, and Task C is now verified with fixed gains A = B = 1 (`tests/unit/taskCFixedAntenna.test.ts`).** WIDE only passes in a narrow wedge around 155°–175° where the antenna's own figure-eight null happens to fall near the interferer's bearing; NARROW never passes this scenario, because although its DIR is enormous (>80 dB everywhere), its own 1.7 kHz retention (−6.62 dB) already fails the Speech_Fidelity gate regardless of antenna angle. **Confirms Req 21.3/21.4**: with a WIDE carry-over from Task A (now plausible, since Task A no longer forces MED/NARROW) and a typical antenna angle, Task C is a genuine new problem (DIR 5.8–25.8 dB, well under 30), not automatically solved; the honest trade-off is that the "obvious" answer (NARROW, maximum rejection) is not the one the measured retention gate accepts in this scenario, while MEDIUM is the dependable answer and WIDE is viable only at specific antenna angles. This becomes the Task C clue text and the Notebook's honest explanation of the trade-off, replacing the earlier unconditional "NARROW: YOU: There. That's her." framing with a result that depends on the player's own antenna choice.

**Open issue O-5 resolution.** The earlier proposal (reset `rfBandwidthSetting` to `"wide"` on entering `storm`) is withdrawn. Because Task A no longer requires MED/NARROW, no reset is needed to make Task C meaningful; a silent reset would also have violated "never silently change a control parameter" (Req 21.6). The player's filter and antenna settings carry over unchanged from `static` into `storm`.

## 7. RF bandwidth candidate set (Req 5)

Script: `scripts/feasibility/rf.mjs` section 2, `offset.mjs`. All figures are analytic Butterworth response from `src/dsp/sos.ts`, cross-checked by a numerical DIR simulation (composite two-station synthesis → BPF → Milestone 1 detector, 6 carrier-phase pairs).

| Setting | BW (Hz) | Sections | Edges at A (8000 Hz) | Edges at B (16000 Hz) | Retention @ ±1000 Hz (dB) | ACR carrier (dB) | DIR min..max over 6 phase pairs (dB) |
|---|---|---|---|---|---|---|---|
| NARROW | 3000 | 4 | 6500–9500 | 14500–17500 | −0.10 / −0.22 | 61.44 | 85.0 .. 138.9 |
| MEDIUM | 5000 | 4 | 5500–10500 | 13500–18500 | −0.00 / −0.01 | 43.50 | 59.0 .. 139.1 |
| WIDE | 14000 | 3 | 1000–15000 | 9000–23000 | 0.00 / −0.01 | 5.53 | 9.7 .. 14.5 |

(Full sweep of 10 bandwidth/section combinations is in `.tmp-logs` output of `rf.mjs`; WIDE 12000×3/12000×4 were also evaluated but 14000×3 was chosen — see below.)

**Why WIDE = 14000 Hz / 3 sections, not 5000/4 unchanged or something narrower:** Requirement 5.6 requires WIDE to let the Station B lower sideband (14600 Hz, when tuned to A) through strongly enough that demodulated DIR ≤ 20 dB (provisional) — i.e. WIDE must be *deliberately leaky*. At BW 12000 the simulated DIR already reaches as low as 9.2–12.1 dB with 2 sections (leaky enough) but the ACR analytic value for the chosen 3-section 14000 Hz design is 5.53 dB with DIR 9.7–14.5 dB across all 6 phase pairs — consistently inside the ≤20 dB target with headroom, and its retention at the target carrier ±1000 Hz stays within 0.01 dB (comfortably inside Req 5.4's 3 dB bound). NARROW (3000 Hz/4 sections) and MEDIUM (5000 Hz/4 sections, identical to the Milestone 1 default) both give ACR ≥30 dB with large margin (61.4 dB, 43.5 dB) and DIR well above 30 dB in every phase case (minimum observed 59.0 dB for MEDIUM, 85.0 dB for NARROW), satisfying Req 5.5. **WIDE > MEDIUM > NARROW is satisfied (14000 > 5000 > 3000)** (Req 5.2).

**Demodulated whistle level, WIDE at Station A (Req 5.7):** `toneAmp` on the Milestone-1-style detector output (`m1Detector` in `lib.mjs`, same |x|→2500 Hz LPF→20 Hz HPF chain as `renderReceiver`) was not separately isolated from DIR in this phase; DIR 9.7–14.5 dB directly states the whistle (1400 Hz) is only 9.7–14.5 dB below the 1000 Hz voice tone in the demodulated output, i.e. clearly audible relative to −30 dB-or-quieter "inaudible" judgement. **(Audibility judgement by ear is a Chrome listening-log item, pending Chrome measurement; the numeric level is measured here.)**

**Edge/Nyquist margin table (Req 5.3, 4.14), extremes of the valid centre range (margin 500 Hz to 0 Hz and to Nyquist):**

| Setting | BW | Centre range (valid) | Edges at low extreme | Edges at high extreme | Edges at A (8000) | Edges at B (16000), margin to Nyquist |
|---|---|---|---|---|---|---|
| NARROW | 3000 | [2000, 22000] | 500–3500 | 20500–23500 | 6500–9500 | 14500–17500 (6500 Hz) |
| MEDIUM | 5000 | [3000, 21000] | 500–5500 | 18500–23500 | 5500–10500 | 13500–18500 (5500 Hz) |
| WIDE | 14000 | [7500, 16500] | 500–14500 | 9500–23500 | 1000–15000 | 9000–23000 (1000 Hz) |

All three settings keep every edge inside (0, 24000) Hz with at least a 500 Hz margin by construction (the valid centre range is defined so edges never go below 500 Hz or above 23500 Hz); WIDE at Station B leaves only 1000 Hz of headroom to Nyquist, the tightest case, and must be flagged if the dial mapping (section 6) ever allows a WIDE-tuned centre closer to B than the nominal 16000 Hz.

**Mis-tuning retention (Req 4.3/4.12 support, from `offset.mjs`):** for NARROW, a 400 Hz filter-centre offset from the Station A carrier already costs 1.86 dB on the near sideband and 800 Hz costs 7.9 dB; MEDIUM tolerates up to 800 Hz offset with ≤0.16 dB cost; WIDE is essentially insensitive (<0.01 dB) to any offset up to 1600 Hz. This quantifies why Task B (frequency tuning accuracy) is meaningful mainly under NARROW/MEDIUM and should use one of those two settings in its Task_Evaluator gating (Req 12.3), not WIDE.

**sos.ts self-consistency:** `maxPoleRadius` is enforced inside `designButterworthBandpass` (throws if ≥1); all three designs above were produced by that function without error, so they are internally stable by construction. **Independent cross-check against `IIRFilterNode.getFrequencyResponse` and a third-party reference (Req 5.11) is a browser-only measurement, pending Chrome measurement** (same gap as Milestone 1 Req 11).

**Chrome procedure for the `IIRFilterNode.getFrequencyResponse` cross-check (task 10.2; procedure only, no result recorded here).**
1. `npm.cmd run dev`, open http://localhost:5173/ in Chrome, scroll to "IIRFilterNode vs analytic response" and click "IIRFilterNode response check". No sound plays.
2. Cases: WIDE, MED and NARROW at 8000 and 16000 scaled Hz, plus clamped WIDE at 6000 Hz (dial 1075) and 18000 Hz (dial 1095). Each case builds one `IIRFilterNode` per SOS row from `bpfSosForSetting` (`buildSosChain` on a 1-sample `OfflineAudioContext`, 48 kHz).
3. Grid: 5, 10, ..., 23995 Hz (4799 points, DC and Nyquist excluded because a band-pass has exact zeros there). `getFrequencyResponse` is called per node (Chrome gives the response of a single node, not of the chain), and the cascade response is the product of the section magnitudes.
4. The cascade is converted to dB and compared with `sosResponse` of the same SOS (double precision). Points where the analytic response is below -100 dB are ignored (Float32 rounding in the deep stop band); a non-finite browser value above the floor fails the case.
5. Pass criterion per case: maximum |difference| <= 0.1 dB with at least one compared point. The page prints the maximum difference, its frequency, compared/ignored/non-finite counts and PASS/FAIL per case, plus a JSON copy with the user agent.
6. Record the printed numbers and the Chrome version in `docs/development-log.md` ("Browser acceptance") only after a real run. Pure comparison math and its unit tests: `src/verify/iirResponseCheck.ts`, `tests/unit/iirResponseCheck.test.ts` (Node, stand-in magnitudes, no browser result).

## 8. Antenna model and noise source (Req 8, 9)

Script: `scripts/feasibility/rf.mjs` section 3, `antenna.mjs`.

**Model:** `g(phi, theta) = max(|cos((theta-phi)·pi/180)|, g_floor)`, `g_floor = 0.05` (−26.0 dB null depth).

**Bearing choice:** evaluated separations of 40° (`theta_T=30°, theta_I=70°`) and 20° (`theta_T=30°, theta_I=50°`). At 40° separation, the SIR achievable range over `phi` is [−22.2, +22.2] dB in the simplest symmetric sampling and a finer scan over all `phi` in [0,180) found extremes of [−22.6, +22.6] dB (45.2 dB swing) for a generic `(theta_T, theta_I)` pair with this `g_floor`; Requirement 8.5's "SIR differs by at least 20 dB" and "SNR differs by at least 10 dB between best and worst angle" are both satisfied by a wide margin with either separation. **Recommendation: 40° separation** (`theta_T = 30°, theta_I = 70°`), because it gives a visibly distinct best-angle (φ≈30°, SIR +8 dB in the representative point check) vs a clearly bad angle (φ≈120°, SIR −22 dB) without needing the player to find a knife-edge null, matching the "learnable skill, not a lucky click" intent (gameplay-flow.md design goal).

**Noise:** seeded white Gaussian, seed `12345`, σ = 0.022 (RMS −33.2 dBFS before any filter), measured RMS 0.02205 (matches σ to 4 significant figures, confirms the Box-Muller generator is unbiased at this length). Target station RF power at gain 1 is 0.04125 (−13.85 dB). SNR after each RF_Filter at full antenna gain: NARROW 28.0 dB, MEDIUM 25.8 dB, WIDE 22.2 dB (wider bandwidth passes more noise, as expected). Requirement 9.6's "at least 25 dB at best angle, at most 10 dB at worst angle" is reachable with MEDIUM/NARROW and antenna gain in the 0.643–1.0 range at best angle (SNR 22.0–28.0 dB observed) and gain near `g_floor` at worst angle (SNR −0.2 to +2.0 dB observed, i.e. below 10 dB) — **confirmed achievable with the modelled antenna gains and this noise level; no change needed.**

**Linearity / superposition check:** rendering target-only and noise-only separately through the MEDIUM band-pass and summing equals rendering the combined signal through the same filter to `5.4e-16` max absolute difference (double precision floor) — confirms Req 9.4's 0.5 dB tolerance is met by a very wide margin, because the whole chain up to the detector is linear (Butterworth IIR is linear; summation commutes).

**Bandwidth-proportional noise power (Req 9.5):** measured ratio of NARROW (3000 Hz) to a 12000 Hz reference band is −5.87 dB versus the ideal `10·log10(3000/12000) = −6.02 dB` — within 0.15 dB, well inside the 1.5 dB tolerance.

**Composite RF peak (Req 9.7):** both stations at gain 1 plus noise peaks at 0.831, below the 1.0 rectifier clamp limit; `StageError("bpf")` should still be asserted defensively in code for any configuration (including both stations near maximum antenna gain plus a worst-case noise excursion), per the existing Milestone 1 pattern.

### 8.1 Measured with the implemented pipeline (task 12.3)

Source: `tests/unit/antennaSnrWiring.test.ts` (Node, analytic harness: antenna-scaled stations plus the seeded noise, float64 SOS band-pass, rectifier, M1 detector chain, `assembleRenderResult`). Dial 1080 (correct tuning), angle 30° (best, Station A gain 1) and 120° (worst, Station A at `g_floor`). Noise is seed 12345, σ = 0.022, unchanged. SNR is the value `RenderResult.snrDb` reports: target-only and noise-only branches through the render's own RF_Filter, 100–600 ms window. The browser path (Web Audio synthesis and `IIRFilterNode`) is browser acceptance, pending.

| RF_Filter | SNR at best angle (30°) | SNR at worst angle (120°) | DIR at best angle (A gain 1, B gain 0.766) | provisional 25 dB at best | provisional ≤ 10 dB at worst |
|---|---|---|---|---|---|
| WIDE (14000 Hz) | 21.73 dB | −4.30 dB | 20.4 dB | **missed by 3.3 dB** | met |
| MEDIUM (5000 Hz) | 26.00 dB | −0.02 dB | 49.1 dB | met | met |
| NARROW (3000 Hz) | 28.10 dB | 2.08 dB | 50.2 dB | met | met |

The SNR difference between two angles equals the antenna gain ratio to within 0.05 dB for all three settings (noise independent of the angle, Req 8.4); best minus worst is 26.0 dB for every setting (Req 8.5 asks at least 10 dB). The values agree with the §8 feasibility figures (MEDIUM 25.8, NARROW 28.0, WIDE 22.2) to within 0.5 dB.

**Req 9.6 status (provisional, recorded honestly).** The 25 dB best-angle target is met with MEDIUM and NARROW and missed with WIDE (21.73 dB). No noise level was changed to hide this. If the developer wants 25 dB at best angle for every setting, the proposal is to lower `NOISE_SIGMA` from 0.022 to 0.015 (−3.3 dB): WIDE would reach 25.0 dB, MEDIUM about 29.3 dB, NARROW about 31.4 dB, and the worst-angle values would rise by the same 3.3 dB (WIDE −1.0 dB, NARROW 5.4 dB, all still ≤ 10 dB). The trade-off is a quieter DSP static on off-band and on-band renders. Task A's own threshold (SNR ≥ 20 dB, Req 12.2) is independent of this.

**Two consequences for the task design, flagged for the developer (no change made):**

1. At the default `antennaAngleDeg = 0` the target already has gain cos 30° = 0.866 (−1.25 dB), so with correct tuning the SNR is 20.5 dB (WIDE), 24.7 dB (MEDIUM), 26.8 dB (NARROW). WIDE already clears the Task A threshold of 20 dB at the default angle, so Task A would pass without the player touching the antenna. Options: change the initial antenna angle to a worse one (a different `antennaAngleDeg` default), or raise the Task A threshold above 20.5 dB (any threshold that WIDE cannot reach at angle 0 makes Task A depend on the filter setting, which Req 21 forbids, so the angle default is the cleaner fix). Req 21 forbids a silent reset by the Story_Director, so a changed start angle must be the state default or an announced change.
2. DIR depends strongly on the antenna angle because the rectifier makes the demodulated whistle scale roughly as the fourth power of Station B's gain. Measured at dial 1080: angle 30° WIDE 20.4 dB, angle 0° WIDE 35.6 dB, MEDIUM 47.9 dB, NARROW 49.0 dB. A WIDE filter at angle 0 therefore already meets the Task C threshold DIR ≥ 30 dB; the storm scenario "angle 0 with WIDE carried over gives NOT_YET" assumed in task 15.3 does not hold. A player who reaches `storm` at the Task A optimum (angle near 30°) has DIR 20 dB with WIDE and a genuine Task C problem. Task 15.3's scenario should use the carried-over angle near 30°, or the default angle should change.

**Definitions of the new `receptionMetrics` members (task 12.3).** `dirDb` is the 3-bin coherent tone power ratio of the 1000 Hz and 1400 Hz components of the demodulated output (`measureDir`, desired tone = the tuned station's), so it includes the noise in the bins and is bounded at about 50 dB. `whistleLevelDb = 10·log10(P1400/P1000)`. `qualityDb = min(snrDb, dirDb)` is informational and not an evaluator input.

**Not measured here.** No Chrome render time with the extra synthesis and noise has been taken; Req 18.8/18.9 timing (§12) must be re-measured. The `IIRFilterNode` versus float64 difference for the SNR target and noise branches is not separately checked in Chrome; the browser result is the check that the combined Web Audio tap agrees with target plus noise within 0.5 dB (`linearityDeltaDb`, not yet surfaced in `RenderResult`).

## 9. Task D — RC envelope detector (Req 10)

Script: `scripts/feasibility/detector.mjs` (modes `sweep`, `joint`, `pick`, `final`, `phase2`; logs `.tmp-logs/detector-optb-*.log`). RC recurrence as specified in Req 10.1: `h[n] = x[n]` if `x[n] > h[n-1]·d`, else `h[n-1]·d`, with `d = exp(-1/(tau·fs))` (the capacitor decays during the sample before the diode comparison).

### 9.1 Developer decision (Option B) and what changed

The first version of this section recommended decoupling: RC_Detector only in Service_Mode, Milestone 1 detector for `farewell`. **The developer rejected that.** The design now uses one RC_Detector, at the player's `detectorTauUs`, for the Service_Test_Signal and for all reception from Task D onward, including the Final_Broadcast. The Milestone 1 rectifier detector stays the regression reference and the detector of every beat before Task D (`detectorMode = "ideal"`).

**History note (kept short).** The first sweep judged Ripple_Ratio and Tracking_Error on the *raw* RC output, without delay alignment, and found the 8000 Hz / 450 Hz / 0.5 candidate had no pass region, the widest raw pass region on 16000 Hz / 150 Hz / 0.4 ([842, 2928] µs), and a Final_Broadcast post-LPF Tracking_Error of 0.093–0.157 for tau 70–300 µs. Re-measurement shows that this unaligned Tracking_Error was dominated by the constant group delay of the detector and the 2500 Hz LPF (a pure delay of a few tens of µs gives a large residual against an undelayed reference), not by distortion: the broadcast post-chain TE at tau 152 µs, m 0.8, is 0.117 unaligned and 0.014 aligned. Those numbers are superseded and must not be used. The raw tables are still printed by the `sweep` mode for reference.

### 9.2 Metric definitions used for Option B

| Metric | Computed on | Use |
|---|---|---|
| Raw Ripple_Ratio | RC output, carrier-period residual peak-to-peak / mean | **shown only** |
| Raw Tracking_Error | RC output vs Reference_Envelope, delay-aligned | **shown only** |
| Detector_Efficiency `eta` | mean(RC output) / A_c (Reference_Envelope mean) | **judged** (small-tau failure) |
| Post_Chain Tracking_Error | RC output → 2500 Hz LPF (4th) → 20 Hz HPF (2nd), vs Reference_Envelope through the same filters; best lag in ±8 samples refined to 0.1 sample, then DC removal and LS gain | **judged** (large-tau failure) |
| Broadcast_Safety_Check | the same two judged metrics on the Broadcast_Check_Clip (speech proxy `public/test-audio/speech-test.wav`, 4.95 s, 22050→48000 Hz, 80 Hz HPF + 1700 Hz 8th-order LPF, peak-normalised, carrier 8000 Hz, m = 0.8) | **judged** |

Delay alignment needs fractional refinement: with integer lags only, the Post_Chain Tracking_Error of a 1200 Hz tone jitters by up to ±0.07 between neighbouring tau values (one 48 kHz sample is 9° of phase at 1200 Hz). With 0.1-sample refinement the curves are smooth.

### 9.3 Small tau: does post-chain filtering remove the ripple? Yes, completely

Service_Test_Signal fc 8000 / fm 1200 / m 0.6, carrier phase 0 (`detector-optb-final-1200-06.log`):

| tau (µs) | raw Ripple | raw TE | eta | voice level vs ideal (dB) | Post_Chain TE | residual 8000 Hz after 2500 Hz LPF, rel. tone (dB) |
|---|---|---|---|---|---|---|
| 20 | 3.70 | 2.10 | 0.366 | −8.7 | 0.016 | −36.8 |
| 60 | 1.94 | 1.00 | 0.550 | −5.2 | 0.009 | −43.4 |
| 100 | 1.32 | 0.65 | 0.641 | −3.9 | 0.007 | −47.4 |
| 152 | 0.98 | 0.45 | 0.703 | −3.1 | 0.006 | −50.9 |
| 200 | 0.82 | 0.37 | 0.738 | −2.6 | 0.009 | −53.2 |
| 250 | 0.71 | 0.33 | 0.771 | −2.3 | 0.031 | −54.7 |
| 300 | 0.64 | 0.32 | 0.802 | −1.9 | 0.060 | −55.6 |
| 331 | 0.60 | 0.32 | 0.819 | −1.7 | 0.077 | −56.1 |
| 365 | 0.57 | 0.32 | 0.838 | −1.5 | 0.093 | −56.5 |
| 400 | 0.54 | 0.32 | 0.857 | −1.3 | 0.109 | −56.8 |
| 500 | 0.48 | 0.34 | 0.902 | −0.9 | 0.148 | −57.6 |
| 800 | 0.39 | 0.41 | 1.002 | 0.0 | 0.220 | −58.6 |
| 1200 | 0.33 | 0.46 | 1.085 | +0.7 | 0.265 | −59.1 |

Findings:
- **Ripple never fails a post-chain metric.** Post_Chain TE is ≤ 0.016 at every tau from 20 µs up to 200 µs, and the residual carrier after the 2500 Hz LPF is −37 dB or lower relative to the tone (after a Task E Audio_LPF at 1725–2425 Hz it is below −130 dB). A residual-carrier-leak criterion in the audio band is therefore not physically honest: an 8000 Hz residue at −37 dB behind a 2500 Hz LPF is not a problem a listener hears, and the Task E filter removes it entirely.
- **Physically honest small-tau criterion: Detector_Efficiency.** A small tau lets the capacitor discharge between carrier peaks, so the detector delivers a smaller fraction of the envelope (eta 0.37 at 20 µs, 0.64 at 100 µs). Detector-stage hiss added after the detector does not scale with eta, so the voice-to-hiss ratio drops by `20·log10(eta)`. Threshold: **eta ≥ 0.708 (≤ 3 dB loss)**. This is a design threshold on a smoothly rising curve, not a sharp physical cliff, and is stated as such.
- **Consequence for the hiss path.** `normalizeDetectorOutput` rescales its input to a −3 dBFS peak and would cancel eta. The Hiss_Source is therefore injected after the Detector_Chain and **before** `normalizeDetectorOutput`, at a fixed absolute level relative to the Reference_Envelope audio amplitude, so that eta really changes the voice-to-hiss ratio (Req 11.5).
- **Honest size of the effect.** The 3 dB loss is clearly audible while the hiss is unfiltered (hiss at voice − 18 dB becomes voice − 15 dB at eta 0.708, voice − 9.3 dB at eta 0.366). After Task E removes ≥ 20 dB of hiss, the same efficiency loss matters much less. The Notebook must say that too small a tau mainly gives "a weak, hissy signal", not "a ripple you can hear".

### 9.4 Large tau: diagonal clipping fails the post-chain metric

Post_Chain TE on the service tone crosses 0.08 between 331 and 348 µs and reaches 0.15 at 500 µs, 0.27 at 1200 µs. The analytic clipping onset `sqrt(1−m²)/(m·2π·fm)` = 177 µs is where clipping *starts* at the steepest point of the tone; the measured 0.08 crossing (≈ 1.9 × that) is where it has grown to 8 % residual after the chain. Both regimes are visible on the Service_Analyzer raw trace: dense carrier sawtooth at small tau, straight falling chords at large tau.

### 9.5 Final broadcast through the same RC detector

Post_Chain TE of the Broadcast_Check_Clip (m 0.8 is the Milestone 1 index), carrier phase 0:

| tau (µs) | m 0.8, 2500 only | m 0.8, LPF 1725 | m 0.8, LPF 2000 | m 0.8, LPF 2425 | m 0.5, 2500 only |
|---|---|---|---|---|---|
| 20 | 0.051 | 0.003 | 0.003 | 0.003 | 0.080 |
| 100 | 0.017 | 0.008 | 0.008 | 0.008 | 0.026 |
| 152 | 0.014 | 0.009 | 0.010 | 0.010 | 0.018 |
| 200 | 0.020 | 0.017 | 0.017 | 0.018 | 0.015 |
| 250 | 0.038 | 0.034 | 0.035 | 0.037 | 0.013 |
| 300 | 0.064 | 0.059 | 0.061 | 0.063 | 0.012 |
| 331 | 0.081 | 0.075 | 0.078 | 0.080 | 0.013 |
| 348 | 0.091 | 0.085 | 0.088 | 0.090 | 0.015 |
| 365 | 0.100 | 0.094 | 0.097 | 0.099 | 0.016 |
| 400 | 0.120 | 0.112 | 0.116 | 0.119 | 0.024 |
| 500 | 0.172 | 0.164 | 0.168 | 0.171 | 0.059 |
| 800 | 0.308 | 0.300 | 0.305 | 0.307 | 0.176 |

The Final_Broadcast keeps m = 0.8 (no change to Milestone 1). Its broadcast-safe upper edge at the threshold 0.10 is 355–377 µs depending on carrier phase and Audio_LPF cutoff. Lowering m to 0.5 would move it to ≈ 600 µs, but is not needed. At small tau the broadcast is limited by eta, which is the same detector property as for the service tone (eta does not depend on the message).

### 9.6 Choice of Service_Test_Signal (8000 Hz carrier)

Requirement: its own pass interval (Post_Chain TE ≤ 0.08 and eta ≥ 0.708) must end **inside** the broadcast-safe interval, and close to its upper edge. Upper edges, carrier phase 0 (`detector-optb-joint-frac.log`, eta ≥ 0.70 on a 1.05 grid):

| fm (Hz) | m 0.4 | m 0.5 | m 0.6 |
|---|---|---|---|
| 200 | 1917 | 1917 | 1656 |
| 300 | 1739 | 1362 | 1121 |
| 450 | 1177 | 922 | 722 |
| 600 | 878 | 688 | 566 |
| 800 | 688 | 539 | 422 |
| 1000 | 566 | 444 | 365 |
| 1200 | 513 | 402 | **331** |

Broadcast-safe upper edge (m 0.8, TE ≤ 0.10, 2500 Hz chain only): 355–362 µs over the four carrier phases (§9.7). **The suggested low-frequency candidates (fm 100–300 Hz, m 0.3–0.5) all fail the "inside" condition by a factor of 3–5.** A slow tone tolerates a far larger tau than speech, because clipping depends on the steepest envelope slope, and speech has content up to 1700 Hz. Only a tone near the top of the voice band with a moderate-to-high index reproduces the slope of the broadcast.

**Chosen: fc = 8000 Hz, fm = 1200 Hz, m = 0.6.** Rejected: 1000 Hz / 0.6 (upper edge 377–392 µs, above the broadcast edge 355–362 µs at phases 0°–15°); 1200 Hz / 0.5 (402–450 µs, above); 300 Hz / 0.5 (696 µs at T 0.08).

### 9.7 Joint pass region and robustness to carrier phase

Edges with the final thresholds (service Post_Chain TE ≤ 0.08, broadcast Post_Chain TE ≤ 0.10, eta ≥ 0.708 for both), tau grid 100–700 µs ratio 1.02 (`detector-optb-phase2-final.log`). The 8000 Hz carrier has six samples per period on the 48 kHz grid, so the carrier phase changes where the samples sit relative to the peaks:

| Carrier phase | Service 1200/0.6 | Broadcast m 0.8, 2500 only | Broadcast, LPF 1725 | Broadcast, LPF 2425 | Joint (service ∩ all broadcast) |
|---|---|---|---|---|---|
| 0° | [158, 335] | [158, 362] | [158, 377] | [158, 362] | **[158, 335]** |
| 15° | [155, 335] | [155, 362] | [155, 377] | [155, 362] | **[155, 335]** |
| 30° | [129, 341] | [135, 362] | [135, 369] | [135, 362] | **[135, 341]** |
| 45° | [124, 348] | [124, 355] | [124, 369] | [124, 355] | **[124, 348]** |

- **Joint Pass_Region at the game's carrier phase (0°, Milestone 1 default `carrierPhaseRad = 0`): [158, 335] µs**, about 180 µs wide (ratio 2.1). The region common to all four phases is [158, 335] µs.
- In every phase case the service upper edge is 7–27 µs below the broadcast upper edge (the service tone is slightly stricter, as intended), so a Task D pass implies a broadcast within the 0.10 threshold. The Broadcast_Safety_Check is still evaluated explicitly (Req 12.5) because the margin is small.
- The lower edge comes from eta and is the same for both signals.
- Every Task E Audio_LPF cutoff in the Task E pass region (1725–2425 Hz) keeps or raises the broadcast upper edge (362 → 362–377 µs). A Task E choice inside its own pass region therefore never breaks a Task D pass in these measurements. The Task E evaluator still re-checks the broadcast (Req 11.13), so a cutoff outside these measurements cannot slip through.
- Suggested `detectorTauUs` range [20, 2000] µs, default 1000 µs (Post_Chain TE ≈ 0.25, clearly clipped, so Task D starts NOT_YET).

### 9.8 Open items for this section

- The Broadcast_Check_Clip is the 4.95 s Milestone 1 test clip. The real 35 s Final_Broadcast must be re-measured once its file exists; if its upper edge is lower than 335 µs, the service tone must be re-chosen (next candidate: 1200 Hz / 0.65).
- The eta threshold 0.708 (3 dB) is a design choice; the developer may prefer 2 dB (eta ≥ 0.794, lower edge ≈ 290 µs at phase 0), which would shrink the joint region to about [290, 335] µs. 3 dB keeps a region about twice as wide in tau.
- Noise, antenna gain and RF_Filter shape were not included in these sweeps (clean single station). RF_Filter retention at ±1000 Hz is ≤ 0.22 dB for every setting (§7); at the ±1200 Hz service sidebands it was not measured and is expected below 1 dB for NARROW. The pass region with the real RF_Filter, noise and antenna gain must be re-measured in the Node tests of the implementation.
- Independent SciPy cross-check of the recurrence is still open (no numpy/scipy on this machine).

**Finiteness and bound (Req 10.19):** the recurrence `h[n] = max(x[n], h[n-1]·d)` with `0 < d < 1` is bounded by `max(|x[0..n]|)` for any finite input, so the output is finite and bounded by the input peak. No sweep above produced a non-finite value.

### 9.9 Shipped rc-mode chain: measured pass-region edges (task 13.4; Node measurement, browser PENDING)

**Category: formal implementation (Node), not browser acceptance.** Source: `tests/unit/detectorPassRegion.measure.test.ts` (runs only with `RRL_MEASURE_13_4=1`), log `.tmp-logs/t134-measure3.log`. It calls the shipped `completeRenderChain` (`rcDetect` then `detectorChain`, same Broadcast_Safety_Check with the Detector_Chain only, no Audio_LPF, `broadcastIncludesAudioLpf = false`) on an analytic Service_Test_Signal. Setup: RF_Filter at the Station A centre, no noise, antenna gain 1. The Broadcast_Check_Clip is the Milestone 1 speech WAV prepared in Node (linear-interpolation resample, 80 Hz HPF, 1700 Hz LPF, peak 1; 4.95 s). The browser path (`decodeAudioData`, `renderSpeechPrefilter`) is not measured yet. Thresholds: service Post_Chain TE ≤ 0.08, eta ≥ 0.708, broadcast Post_Chain TE ≤ 0.10, eta ≥ 0.708. Grid 100–450 µs, 5 µs coarse, 1 µs at the edges.

Joint pass region, MEDIUM RF_Filter:

| Carrier phase | Measured joint [µs] | §9.7 feasibility joint [µs] |
|---|---|---|
| 0° | **[158, 351]** | [158, 335] |
| 15° | [162, 340] | [155, 335] |
| 30° | [153, 334] | [135, 341] |
| 45° | [127, 347] | [124, 348] |

At phase 0, MEDIUM, single-criterion edges: service TE passes up to 351 µs; service eta from 124 µs; broadcast TE up to 364 µs; broadcast eta from 158 µs. The lower edge (158 µs) comes from the broadcast eta, the upper edge from the service tone TE. Other RF_Filter settings at phase 0: WIDE [158, 342], NARROW [158, 364].

Differences from the provisional [158, 335] µs:
- The upper edge at phase 0 is 351 µs, 16 µs above the provisional 335 µs. The feasibility script compared against a reference envelope that had not passed through the RF_Filter. The shipped chain passes the reference through the RF_Filter envelope response (`rfFilteredToneEnvelope`), because the band-pass delays the envelope by 9–16 samples, which is outside the ±8-sample alignment window. The delay is not detector distortion, so the shipped value is the one to use.
- Phases 15° and 30° move by up to 18 µs against §9.7; the lower edge moves up at 15° and 30° (162 and 153 µs, against 155 and 135). The region common to all four phases is [162, 334] µs.
- Task 13.9 expects "edges within one grid step of 158 and 335 µs". The measured upper edge is 351 µs at phase 0, so that test must use the measured edge, or the developer must decide whether to retune the Service_Test_Signal. Not decided here.
- Default Tau 1000 µs lies outside every region (NOT_YET).

Not measured yet: the browser path of the clip, noise and antenna gain in the same sweep, and the 35 s Final_Broadcast.

## 10. Task E — audio low-pass against hiss (Req 11)

Script: `scripts/feasibility/hiss.mjs`.

**Hiss_Source:** seeded white Gaussian (seed 777) shaped by a 4th-order 3000 Hz high-pass cascaded with a 4th-order 10000 Hz low-pass (−3 dB band 3000–10000 Hz, 14000 Hz margin to Nyquist). Determinism confirmed: same seed/parameters reproduce an identical buffer (exact equality over 480000 samples). RMS set to voice RMS − 18 dB (voice RMS measured at 0.0975, −20.2 dBFS, from the same speech proxy used in section 9, normalised to a −3 dBFS peak as `normalizeDetectorOutput` does); hiss RMS = 0.0123 (−38.2 dBFS). Injected after the detector stage and before the Audio_LPF, per Req 11.5.

**Audio_LPF pass region (orders 4, 6, 8; thresholds ≥20 dB hiss reduction, ≤3 dB voice loss at both 1000 Hz and 1700 Hz):**

| Order | Pass region (Hz) | Loss @1700 at fc=1700 (dB) | Hiss reduction @ fc=1700 (dB) |
|---|---|---|---|
| 4 | [1725, 2175] | 3.01 | 27.2 |
| 6 | [1725, 2350] | 3.01 | 31.5 |
| 8 | [1725, 2425] | 3.01 | 33.3 |

All three orders give a non-empty, usable pass region around 1.7–2.2/2.4 kHz. **Recommendation: 8th-order Butterworth** (reuses the existing `designButterworthLowpass(fs, fc, 8)` function already used for the Milestone 1 speech pre-filter), cutoff range exposed to the player as `audioLpfCutoffHz ∈ [1200, 6000]` Hz so both the "too dull" (below ~1700 Hz, loss climbs past 9 dB) and the "insufficient reduction" (above ~2500 Hz, reduction falls under 20 dB) failure modes in Req 11.8 are reachable, with the measured Pass_Region **[1725, 2425] Hz**. Confirmed thresholds: **20 dB hiss-power reduction, 3 dB voice-band loss at 1000 Hz and 1700 Hz** — the provisional candidates in the requirements document hold without change (Req 11.9).

**Hiss injection point under Option B (Req 11.5):** `normalizeDetectorOutput` rescales its input to a −3 dBFS peak, which would cancel the Detector_Efficiency of §9.3. The Hiss_Source is therefore injected after the Detector_Chain and before `normalizeDetectorOutput`, with its RMS fixed at −18 dB relative to the voice RMS that the *ideal* envelope (eta = 1) would give at that point. The measurements above are unchanged at eta = 1; at lower eta the voice-to-hiss ratio falls by `20·log10(eta)`. The Task E Pass_Region [1725, 2425] Hz is defined by hiss reduction and voice loss ratios, which do not depend on eta.

**Independence from the RC_Detector (Req 11.2):** by construction the Audio_LPF is applied strictly after the detector stage in the signal chain and is a separate `sos.ts` design call with its own parameter; no shared state or intermediate value couples `audioLpfCutoffHz` to `detectorTauUs` in this design, so the independence requirement holds structurally once implemented as specified (not separately simulated here beyond the structural argument, consistent with how Property 11 below is written as a design/implementation constraint tested by unit test, not by a numeric sweep).

**Analytic vs `IIRFilterNode.getFrequencyResponse` cross-check (Req 11.11): browser-only, pending Chrome measurement.**

### 10.1 Shipped hiss and Audio_LPF in the render (task 14.3; Node measurement, browser PENDING)

**Category: formal implementation (Node), not browser acceptance.** Source: `tests/unit/audioStage.test.ts` (test "measures the Task E pass region", log `.tmp-logs/t143-meas.log`). Chain in `completeRenderChain` (rc mode): Detector_Chain, Hiss_Source (seed 777, RMS fixed at -18 dB relative to the Reference_Envelope voice after the RF_Filter envelope response and the Detector_Chain, analysis window 4800 to 28799), `normalizeDetectorOutput`, Audio_LPF (8th-order Butterworth). Hiss reduction is the power ratio of the injected hiss through the shipped `audioLpfSos` over the same window; voice loss is a unit sine at 1000 / 1700 Hz through the same filter (power ratio, same window). Cutoff swept in 5 Hz steps over 1200 to 4000 Hz, then both edges refined to 1 Hz.

| Cutoff (Hz) | Hiss reduction (dB) | Voice loss 1000 Hz (dB) | Voice loss 1700 Hz (dB) |
|---|---|---|---|
| 1725 | 32.94 | 0.001 | 2.53 |
| 2000 | 27.28 | 0.000 | 0.30 |
| 2425 | 20.33 | 0.000 | 0.01 |

Thresholds unchanged: hiss reduction at least 20 dB, voice loss at most 3 dB at 1000 and 1700 Hz. **Measured Pass_Region: [1701, 2449] Hz** (149 passing 5 Hz grid points, contiguous). The provisional [1725, 2425] Hz (§10 above, coarser grid and the speech-proxy hiss of the feasibility script) is slightly narrower on both sides; the shipped value is reported as measured and not forced. The lower edge is set by voice loss at 1700 Hz (3.01 dB at a 1700 Hz cutoff), the upper edge by the 20 dB hiss reduction. A 6000 Hz cutoff gives less than 20 dB reduction (NOT_YET, too much hiss); a 1500 Hz cutoff loses more than 3 dB at 1700 Hz (too dull).

Broadcast_Safety_Check with the player's cutoff (`broadcastIncludesAudioLpf = true`, option `broadcastIncludesAudioLpf` of `completeRenderChain` / `publishRenderResult`): on the synthetic stand-in clip at Tau 200 us and cutoff 2000 Hz the check passes (tracking error at most 0.10, efficiency at least 0.708; the efficiency is identical with and without the Audio_LPF). The measurement on the real stand-in speech clip across the whole Pass_Region is not repeated here. Not measured: browser path, hiss level against real detector output with noise and antenna gain.

## 11. Long-audio and render-timing feasibility (Req 6, 18)

Script: `scripts/feasibility/hiss.mjs` timing section. **`OfflineAudioContext` does not exist in Node**, so no Web Audio render time could be measured here; this confirms the requirement's own fallback instruction (specify the procedure, mark pending) rather than inventing a number.

**What was measured (pure TypeScript, not Web Audio, informative only for relative cost):** for a 35 s / 1,680,000-sample buffer at 48 kHz:

| Operation | Time (ms, Node, this machine) |
|---|---|
| Seeded white-noise generation | 62 |
| AM synthesis written directly as a TS loop (not via Web Audio nodes) | 50 |
| RC detector (sample-by-sample recurrence) | 6 |
| 8th-order Butterworth low-pass (SOS cascade) | 23 |
| Hiss generation (white noise + 2 filter stages) | 98 |
| One 4-section band-pass SOS cascade | 23 |
| Float32 buffer size for 35 s mono | 6.72 MB |

These numbers only bound the *pure-math* cost per stage; they exclude `OfflineAudioContext` graph construction/scheduling overhead and node-count scaling, which dominate Web Audio render time in practice (per the Milestone 1 handoff's own 1–5 s range for ~1 s renders with ~7 IIR nodes). **The actual `farewell` Final_Broadcast render time (35 s of audio through the full calibrated chain: antenna gain, noise, band-pass, detector, Audio_LPF) must be measured in Chrome before implementation locks in the "≤10 s → inline render" vs "pre-render with loading state" branch of Requirement 6.11/6.12. This review cannot and does not supply that number.**

**Procedure specified for the pending Chrome measurement** (to be run from the existing Milestone 1 test page or a small addition to it, by the developer, once Task D/E code exists):
1. Build the full receive chain (antenna gain → noise sum → RF_Filter → RC_Detector at the final calibrated `tau` → Audio_LPF at the final calibrated cutoff) as one `OfflineAudioContext` graph, length = Final_Broadcast duration + lead/tail (per Milestone 1's 0.1 s settle convention).
2. Time `await ctx.startRendering()` with `performance.now()` before/after, in Chrome, on the developer's reference machine, and record peak memory via DevTools if available.
3. Record the result in this document's §11 and in `docs/handoff.md`; if >10 s, implement the pre-render-with-loading-state path (Req 6.12/6.13); otherwise render on beat entry.

## 12. Update_Policy design feasibility (Req 18)

No Web Audio-specific number could be measured in Node (same limitation as §11). The design (see `design.md` §9) specifies: commit-only triggers (drag release / button press / task-parameter commit), a debounce interval (value to be fixed by the pending Chrome measurement of interactive-preview render time, starting candidate 150 ms, inside the "evaluate by measurement" instruction of Req 18.4), a monotonic `renderGeneration` counter with stale-result discard (Req 18.5/18.6), and at-most-one queued pending render (Req 18.7). These are implementable and testable as pure-logic properties independent of actual render latency (see design.md Properties 14–15), so the architecture does not block on the pending Chrome number; only the debounce constant and the 1 s/1.5 s render-time budget check (Req 18.8/18.9) need the Chrome measurement.

### 12.1 Preview render latency procedure and decision rule (task 10.3; result PENDING)

**Status: PENDING. Not run in Chrome; no latency number exists and none is claimed here.**

Procedure (page section "Preview render latency", `src/ui/latencyPanel.ts`; pure statistics in `src/verify/latencyStats.ts`, tests `tests/unit/latencyStats.test.ts`):
1. `npm.cmd run dev`, open http://localhost:5173/ in Chrome, close other heavy tabs, leave power-saving off.
2. Leave "Runs per state" at 10 and click "Measure preview render latency". Nothing runs on page load.
3. The page calls `publishRenderResult` (the same path as the Receiver_Core Render button; render length `RENDER_LENGTH_SAMPLES` = 48000 samples = 1 s) 11 times for each of three states: dial 1080 MED, dial 1090 WIDE, dial 1085 off-band (MED, noise only). The first run of each state is a warm-up and is excluded. Time is `performance.now()` around the awaited promise (wall clock, includes result assembly and the playback `AudioBuffer` creation, excludes drawing).
4. Read the median and worst per state, click "Copy JSON" (contains every sample, the run count and `navigator.userAgent`), and record Chrome version, machine and numbers in this section and in `docs/development-log.md` ("Browser acceptance"). Repeat once on a second run if the first looks disturbed.

Decision rule (Req 18.8, 18.9):
- Median of every state at or below 1500 ms: keep the render as is; `DEFAULT_RENDER_DEBOUNCE_MS` (150 ms in `src/receiver/renderScheduler.ts`) stays, record the numbers.
- Median of any state above 1500 ms: record the proposed reduction before implementation proceeds. Candidates in order of least fidelity loss: cached Noise_Source (seeded, identical per state, render once), fewer band-pass sections, a shorter render window (the analysis window is 100 to 600 ms of the 1 s render, so a shorter render must keep it covered or move the analysis window). Also record the debounce decision: whether 150 ms stays, or is raised toward the measured median so that queued requests collapse instead of piling up.
- The debounce constant is **not changed by this task**: there is no data yet. It changes only after a recorded Chrome measurement.

| State | Median (ms) | Worst (ms) | Chrome / machine |
|-------|-------------|------------|------------------|
| 1080 MED | PENDING | PENDING | PENDING |
| 1090 WIDE | PENDING | PENDING | PENDING |
| 1085 off-band | PENDING | PENDING | PENDING |

## 13. Provisional thresholds carried forward (Req 17.8)

| Requirement | Threshold | Status after this review |
|---|---|---|
| 5.5 | NARROW ACR ≥30 dB, DIR ≥30 dB | Confirmed with large margin (61.4 dB ACR, DIR ≥85 dB) at BW=3000 Hz/4 sections. |
| 5.6 | WIDE DIR ≤20 dB at tuned A | Confirmed (9.7–14.5 dB) at BW=14000 Hz/3 sections. |
| 8.5 | SIR swing ≥20 dB, SNR swing ≥10 dB | Confirmed (SIR swing up to 45 dB, SNR swing >25 dB) with bearings 30°/70°, g_floor=0.05. |
| 9.6 | Best-angle SNR ≥25 dB, worst-angle SNR ≤10 dB | Confirmed reachable (SNR range −3.8 to 28.0 dB across settings/gains). |
| 10.10–10.12 (Option B) | Service Post_Chain TE ≤ 0.08; eta ≥ 0.708; broadcast Post_Chain TE ≤ 0.10 and eta ≥ 0.708 | **Set from measurement** (§9.3–9.7). Service_Test_Signal fc 8000 / fm 1200 / m 0.6. Joint Pass_Region **[158, 335] µs** at carrier phase 0 (common to phases 0°–45°). Raw ripple/TE are display-only. The earlier raw 0.08/0.08 and 0.15 thresholds are withdrawn. |
| 11.13 | Task E re-checks the Broadcast_Safety_Check with the chosen cutoff | Measured: cutoffs 1725–2425 Hz keep or raise the broadcast upper edge (362 → 362–377 µs), so no Task D pass is broken inside the Task E pass region. |
| 11.7 | Hiss reduction ≥20 dB, voice loss ≤3 dB at 1000/1700 Hz | Confirmed with 8th-order Butterworth, Pass_Region [1725, 2425] Hz. |
| 5.11, 11.11 | Analytic vs `IIRFilterNode.getFrequencyResponse` within 0.1 dB | **Pending Chrome measurement.** |
| 18.8/18.9 | Interactive render ≤1 s, flag if median >1500 ms | **Pending Chrome measurement.** |
| 6.11/6.12 | Final_Broadcast render time vs 10 s pre-render threshold | **Pending Chrome measurement**, procedure specified in §11. |
| 4.1 | Game_Dial step | **Corrected to 1 kHz** (from step 10); range 600-1600 kHz unchanged (§6a). |
| 5.3 | Every filter edge inside (0, 24000) Hz with margin, at every dial position | **Confirmed by the boundary (clamping) policy** (§6a/T2-T3): zero build errors, zero margin violations across all 1001 dial positions for all three settings. |
| 5 (criterion 9, new) | 1.7 kHz near-sideband retention of MEDIUM/NARROW | **Measured**: WIDE −0.19 dB, MEDIUM −0.49 dB, NARROW −6.62 dB (demodulated, relative to 1000 Hz). NARROW's loss is a genuine, documented trade-off against its adjacent-channel rejection, not a defect (§6a). |
| 4.16 (Task B) | Tuning-offset Pass_Region | **Set from measurement** (§6a/T5): WIDE k = −5..+4 (−2000 to +1600 scaled Hz), MEDIUM k = −5..+4 (−2000 to +1600 scaled Hz), NARROW k = −2..+2 (−800 to +800 scaled Hz) dial-kHz, under the combined 3 dB demodulated level-loss and 3 dB Speech_Fidelity (1.7 kHz re 1 kHz) change rule; no offset-to-bandwidth condition. |
| 21 (Task A/C) | Task A no longer requires MED/NARROW; Task C storm scenario is genuinely new | **Confirmed by measurement** (§6a/T6): MEDIUM passes Task C's DIR condition at every sampled antenna angle; WIDE only in a narrow wedge near 160-170°; NARROW never, due to its own Speech_Fidelity gate (`fidelity1700Db` ≥ −3 dB; NARROW measures −6.62 dB). |

## 14. Non-shipped feasibility scripts (for reference)

`scripts/feasibility/lib.mjs`, `rf.mjs`, `antenna.mjs`, `detector.mjs`, `hiss.mjs`, `offset.mjs`, `tuning.mjs` (new in this revision: 1 kHz dial step, BPF boundary policy, 1.7 kHz retention, Task B/C scenarios). All are plain Node ESM, import `src/dsp/sos.ts` directly (Node's type-stripping import works for this file because it has no non-erasable TypeScript syntax beyond type annotations), use no new dependency, and are not referenced by any file under `src/`. They may be deleted or kept as a reference for the implementation phase; they are not test files and are not run by `npm.cmd test`.

## 14a. Development environment status (Req 17.3) and verification categories (Req 17.7)

**Python/NumPy/SciPy.** Three Python installations are present on this machine: `python`/`python3` resolve to an MSYS2 UCRT build (3.14.7, no numpy/scipy — `ModuleNotFoundError: No module named 'numpy'`, confirmed again in this revision); `py` resolves to the Python Launcher with `-V:3.14` (3.14.7) and `-V:3.13` (3.13) registered, and `py -c "import numpy,scipy"` also fails with `ModuleNotFoundError`. No NumPy or SciPy distribution is installed on any of them. **The independent SciPy/NumPy cross-check of the band-pass, RC recurrence, Audio_LPF and loop-gain formulas (Req 17.2) is not run in this phase and is marked pending**, exactly as it was after the first design pass; this status has not changed. Per Req 17.3, this is recorded as an environment limitation, not fabricated, and does not block P0 or P1. The reproducible procedure for when SciPy/NumPy becomes available: write `scripts/reference/bandpass_ref.py`, `scripts/reference/rc_detector_ref.py`, `scripts/reference/audio_lpf_ref.py` and `scripts/reference/antenna_ref.py` (one per formula family, each emitting a JSON fixture of input/expected-output pairs), then compare against the TypeScript implementation in a Vitest test that loads the JSON fixture. This is scheduled as its own task in the task phase, separate from the P0/P1 implementation tasks.

**Update (task 10.1, RF band-pass SciPy cross-check: DONE).** At task 10.1 time the environment had changed: `py -c "import numpy, scipy"` exits 0 on `py -V:3.14` (`C:\Users\yujin\AppData\Local\Python\pythoncore-3.14-64\python.exe`, Python 3.14.7, NumPy 2.5.3, SciPy 1.18.1). The packages were not installed by this task (no `pip install` was run). `python -c "import numpy, scipy"` (MSYS2 build) still fails with `ModuleNotFoundError: No module named 'numpy'`.
- Script: `scripts/reference/bandpass_reference.py` writes `tests/reference/bandpass.json`. It has no shebang on purpose: the `py` launcher honours `#!/usr/bin/env python3` and resolves it to the MSYS2 `python3` without NumPy (observed on the first run; the script then failed on `import numpy`).
- Definition matched: `sections` in `RF_FILTER_TABLE` is the analog Butterworth prototype order N; `designButterworthBandpass` gives band-pass order 2N as N biquads. `scipy.signal.butter(N, [f1, f2], btype="band", output="sos", fs=48000)` also gives order 2N in N sections, so no mapping is needed (WIDE N=3, MEDIUM N=4, NARROW N=4; the script asserts the section count). Both prewarp the edges (W = 2 fs tan(pi f / fs)), use the low-pass to band-pass transform with W0 = sqrt(W1 W2) and B = W2 - W1, then the bilinear transform; both have N zeros at z = +1 and N at z = -1. SciPy normalises the analog prototype to 0 dB at W0, which the bilinear transform maps to fc = (fs/pi) atan(W0/(2 fs)), the same point where TS normalises to 0 dB. Section order and per-section gain split differ and do not affect the cascade magnitude. Edges are centre -/+ effective bandwidth / 2 with the §6a clamp (EDGE_MARGIN_HZ 500).
- Cases: 3 settings x 9 centres (6000, 7000, 8000, 9600, 12000, 14400, 16000, 17000, 18000 Hz) = 27 cases on a 100 Hz grid from 100 to 23900 Hz; points below -100 dB in the reference are not compared. Clamped WIDE cases: 6000 Hz (dial 1075) and 18000 Hz (dial 1095) at 11000 Hz, 7000 and 17000 Hz at 13000 Hz.
- Result: `tests/unit/bandpassReference.test.ts` (28 tests) passes with tolerance 0.1 dB. Measured worst |TS - SciPy| over all compared points: 3.88e-12 dB (WIDE at 7000 Hz); MEDIUM/NARROW worst 1.18e-12 dB. Without the JSON the test reports one skipped test titled "pending: tests/reference/bandpass.json not found; ..." (verified by temporarily renaming the file).
- Reproduce: `py -m pip install numpy scipy` (only if missing), then `py scripts/reference/bandpass_reference.py`, then `npm.cmd test`.
- Still pending (not covered by 10.1): SciPy cross-checks of the RC detector recurrence, Audio_LPF and antenna loop-gain formulas, and the Chrome `IIRFilterNode.getFrequencyResponse` comparison (task 10.2).

**Chrome / browser.** `chrome.exe` and `msedge.exe` are both present on this machine at their default install paths, so the browser-acceptance procedures of §11 (35 s Final_Broadcast render time and peak memory), the interactive-preview short-block latency test, and the `IIRFilterNode.getFrequencyResponse` cross-check (§7, §10) remain runnable once `src/receiver/` exists; none has been run in this design phase (no code to measure yet), and none is fabricated here.

**Verification categories, applied to every item in this document:**

| Category | Meaning | Status in this document |
|---|---|---|
| Feasibility verification | Node scripts (double precision TS/JS, no Web Audio), run in this and the prior design phase | Done: §6–10, §6a (dial mapping, RF boundary policy, 1.7 kHz retention, antenna, noise, RC detector Option B, hiss, storm scenario) |
| Formal implementation | Vitest unit tests and `fast-check` property-based tests against the design's 22 correctness properties | Not started; scheduled for the task phase, after `fast-check` is installed as a devDependency (developer-approved, Req 20.3) |
| Browser acceptance | Manual Chrome procedures that need a real `OfflineAudioContext` / `IIRFilterNode` | Pending; procedures specified in §11 and in `design.md`'s Testing Strategy, none executed yet |

`docs/development-log.md` keeps these three categories visibly separate per task (Req 17.10), including the pass/fail result and any shrunk counterexample reported by `fast-check` once formal implementation starts.
