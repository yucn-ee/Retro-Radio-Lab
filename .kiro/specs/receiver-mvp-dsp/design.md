# Design Document

## Scope change 2026-11-30: no loop antenna, no Task A

Developer decision for the competition MVP; overrides conflicting text below (kept for history and future use). See also `requirements.md` "Scope change 2026-11-30".

| Item | MVP design |
|---|---|
| Tasks | B, C, D, E (letters unchanged). `MVP_TASK_IDS`, `BEAT_TASK_GATES` in `src/receiver/taskMonitor.ts`: `static` waits for B, `storm` for C, `wait` for D then E, `farewell` for B to E plus the companionship wait. |
| Antenna | `src/receiver/antennaPolicy.ts`. `MVP_ANTENNA_POLICY = { kind: "fixed", gains: { A: 1, B: 1 } }`: equal-level stations as in Milestone 1, `antennaAngleDeg` not read. `runRenderChain` (hence `publishRenderResult`, `requestRender`) uses it by default. `planRender(state, antenna)` keeps the task 12 directional model as its pure default so the task 12 tests stay valid; `DIRECTIONAL_ANTENNA_POLICY` selects it explicitly. `antennaModel.ts` is kept, unused by the story. |
| Noise, SNR, whistle | Unchanged: Noise_Source seed 12345, sigma 0.022; SNR measured (informational; equals the old best-angle value because Station A has gain 1); Station B whistle and DIR measured. |
| Task B | Entry-level tuning task (developer decision 2026-11-30, option (a)): 3 dB rule unchanged; Pass_Region WIDE and MEDIUM k = -5..+4, NARROW k = -2..+2 (corrected from an earlier transcription error, Technical_Review §6a). |
| Confirmation render | Two consecutive valid renders are required. Because one commit gives one render, the Game Host requests one confirmation render of the unchanged state after a `<task>.confirming` result (`integration-contract.md` §0b); the player is never asked to move a control again. |
| Task C | Re-verified with the fixed gains (`tests/unit/taskCFixedAntenna.test.ts`): WIDE NOT_YET `taskC.interference`, MEDIUM PASS with at least 3 dB DIR margin, NARROW NOT_YET `taskC.fidelityLoss`. The old "antenna at angle 0 carried over from Task A" storm scenario is replaced by "WIDE carried over from `static`". |
| Task results | `createTaskMonitor` (pure state machine) and `onTaskResults` / `getTaskResults` on the shared scheduler. Each result is judged against the context recorded at `requestRender`; PASS needs two consecutive valid renders (`withConsecutivePass`); stale copies, duplicate or older generations and renders requested before power off never count. `requestRender(state, { broadcastIncludesAudioLpf })` carries the Task E flag. |
| Final_Broadcast | Task 16: same chain as an rc-mode station render, `MVP_ANTENNA_POLICY` by default. Reads the player's `tuningKhz` (RF_Filter centre from `mapDialToScaled`; off-band renders the Noise_Source only), `rfBandwidthSetting`, `detectorTauUs`, `audioLpfCutoffHz`; never `detectorMode`. Pre-render with `cancel()`, `restart()`, `isStale()` and run ids (a cancelled or superseded run never publishes). `messageSource` records the stand-in until the sign-off audio exists. |
| Property 22 | Only the "no silent parameter reset" part applies to the MVP; the Task A part is future-only. |

## Overview

This document is the technical design for `receiver-mvp-dsp`: turning the verified Milestone 1 AM receiver (`am-receiver-prototype`) into the receiver behind the game. It implements the approved `requirements.md` without changing it, and is informed by the numeric feasibility work and code audit recorded in `docs/receiver-mvp-technical-review.md` (Requirement 1 and the measurement tables for Requirements 4, 5, 6, 10, 11, 17, 18).

The feature adds one new pure-TypeScript module tree, `src/receiver/` (the Glossary's **Receiver_Core**), that:

1. Extends `src/state/receiverState.ts`'s `ReceiverStateData` with the game-facing control parameters (Req 2), while keeping the Milestone 1 fields (`bpfCenterHz`, `bpfBandwidthHz`, `bpfSections`, `outputGain`) as values *derived* from the new controls, so `renderReceiver`, `renderSynthesis`, `normalizeDetectorOutput` and `createPlayer` are reused unchanged in signature (Req 6.2).
2. Maps the fictional Game_Dial (600–1600 kHz, step 10) to the 48 kHz scaled plan with a piecewise per-station window (Req 4), and exposes an explicit off-band state that renders noise only.
3. Adds three real Butterworth RF_Filter designs for WIDE/MED/NARROW (Req 5), an antenna directivity model (Req 8), a noise source (Req 9), an RC envelope detector (Req 10) that replaces the Milestone 1 rectifier from Task D onward for every render including the Final_Broadcast, and an Audio_LPF against hiss for Task E (Req 11). The Milestone 1 rectifier detector stays as the regression reference and as the detector of every beat before Task D (`detectorMode = "ideal"`).
4. Exports a typed DSP_Data_Interface (Req 3) that Codex reads; Vintage Radio View and Service_Analyzer share the one Receiver_State.
5. Runs every render on commit events only, with a render-generation stale-result guard (Req 18).
6. Provides five pure Task_Evaluators (Req 12) and documents the story/stage mapping (Req 13) without adding any beat or stage.

Out of this design: Requirement 14 (picture-book asset spec), 15 (Notebook content spec) and 16 (free experiment mode) are P2/P3 batches and are referenced only in the batch plan (§12); they do not need DSP design.

### Key design decisions

| Decision | Choice | Reason | Requirements |
|---|---|---|---|
| Dial mapping | Piecewise per-station window, 400 Hz/dial-kHz, ±5 dial-kHz half-width per station, **dial step corrected from 10 kHz to 1 kHz** so the window has 10 distinct on-band positions per station instead of 2 | Linear global map leaves 97.5%+ of the dial off-band (Technical_Review §6); piecewise keeps Req 4.5 linearity inside each window; step 1 gives Task B a graded offset to judge instead of only "on/off station" (developer correction, see Technical_Review §6a) | Req 4.1–4.17 |
| RF_Filter boundary policy | Clamp the *effective* bandwidth of a setting at a given centre to the widest value whose edges both stay inside [500, 23500] Hz; never build an illegal filter | WIDE's nominal 14000 Hz would put the lower edge negative near the low end of the A window (centre 6000-7200 Hz) and the upper edge above Nyquist near the high end of the B window (centre 16800-18000 Hz); clamping degrades WIDE at those few dial positions to a narrower-but-still-legal band-pass instead of throwing or silently exceeding Nyquist (Technical_Review §6a/T2-T3) | Req 5.3 |
| RF_Filter set | NARROW 3000 Hz×4, MEDIUM 5000 Hz×4 (= Milestone 1 default, unchanged), WIDE 14000 Hz×3 | Measured ACR/DIR/retention satisfy Req 5.4–5.7 with margin (Technical_Review §7) | Req 5.1–5.9 |
| Detector scope (developer decision, Option B) | One RC_Detector for the Service_Test_Signal AND for all reception from Task D onward, including the Final_Broadcast, at the player's `detectorTauUs`. `detectorMode` `"ideal"` (Milestone 1 rectifier) before Task D, `"rc"` from Task D on | The player's own calibration must be the one the final broadcast uses; no separate fixed detector for `farewell` | Req 10.3, 6.2, 6.9 |
| What is shown vs judged | Raw RC output (ripple, clipping, raw metrics) is shown. Task D is judged after the Detector_Chain (M1 2500 Hz LPF + 20 Hz HPF): Post_Chain Tracking_Error and Detector_Efficiency | Real receivers remove carrier ripple by later audio filtering; the time constant is judged on what survives: diagonal clipping at large Tau, weak output level at small Tau | Req 10.8, 10.10–10.12 |
| Tracking_Error definition | Delay-aligned (best lag within ±8 samples, fractional refinement), then DC removal and LS gain fit | The unaligned error of the first review (Technical_Review §9 history) is dominated by the constant detector delay, not distortion; integer-only alignment leaves ±0.07 jitter at 1200 Hz | Req 10.15 |
| Service_Test_Signal | fc = 8000 Hz (Station A carrier), fm = 1200 Hz, m = 0.6 | Only candidate whose own pass interval ends just below the broadcast-safe upper edge at every carrier phase tested. Low-fm candidates (100-300 Hz, m 0.3-0.5) pass far beyond it (Technical_Review §9) | Req 10.7 |
| Small-Tau failure criterion | Detector_Efficiency eta >= 0.708 (voice-to-hiss loss <= 3 dB) | The Detector_Chain removes ripple, so Post_Chain TE never fails at small Tau (measured <= 0.016 on the service signal from 20 µs up) | Req 10.10 |
| Audio_LPF order | 8th-order Butterworth (reuses `designButterworthLowpass`, same as the Milestone 1 speech pre-filter) | Widest measured Pass_Region, [1725, 2425] Hz, for the 20 dB/3 dB thresholds (Technical_Review §10) | Req 11.1, 11.9 |
| Render scheduling | Offline renders only, on commit, with debounce + `renderGeneration` guard; no AudioWorklet, no continuous tuning | Reuses the validated Milestone 1 offline architecture; continuous tuning is explicitly out of scope (Req 18.2, 18.11) | Req 18 |
| State ownership | One extended `ReceiverState` object; Receiver_Core holds no second copy | Steering rule: Receiver_Core owns receiver state; both views read one object | Req 2.5, 19.4 |
| Task A / Task C independence | `evaluateTaskA` reads only `snrDb` and tuning, never `rfBandwidthSetting`; the Story_Director never resets any control parameter on a beat transition | The earlier `evaluateTaskA` (MED-or-NARROW required) would already remove the Station B whistle before `storm`, emptying Task C; a silent reset on beat entry would also contradict "never silently reset parameters" | Req 12.2, 21 |
| Play time | Target revised from "about 7 minutes" to "about 10-15 minutes" | Five real engineering tasks and the Service_Analyzer workflow take longer to learn than the original tune-and-filter prototype; the developer chose to keep the full scope (seven beats, five tasks, six illustrations, one ending) rather than cut content to hit the old target | project-brief.md, gameplay-flow.md §6 |

### Research summary (carried from `receiver-mvp-technical-review.md`)

- `grep_search` across `src/game-preview/*.ts` for `dsp/`, `audio/`, `state/`, `AudioContext` found no matches: the game currently imports no DSP and creates no audio context (Technical_Review §3).
- The dial-to-carrier mapping and RF bandwidth numbers are analytic Butterworth responses from the shipped `src/dsp/sos.ts` functions, cross-checked by a numerical multi-phase DIR simulation; both are reproducible by the non-shipped `scripts/feasibility/*.mjs` scripts (Technical_Review §6–7).
- The RC-detector/Final-broadcast conflict of the first review came from an unaligned Tracking_Error dominated by detector delay. With delay alignment and judgement after the Detector_Chain, one RC_Detector serves both signals: joint Pass_Region [158, 335] µs at carrier phase 0 for service tone 8000/1200/0.6 and the broadcast at m 0.8 (Technical_Review §9.7). The developer chose this shared-detector design (Option B) over decoupling.
- Render-time numbers for real `OfflineAudioContext` graphs cannot be produced in Node (no Web Audio there); every such number is marked "pending Chrome measurement" in the Technical_Review and in this design, never invented.

---

## Architecture

### Module layout (new)

```
src/receiver/
  state.ts            extendReceiverState: new ReceiverStateData fields, validation, derivation to M1 fields
  tuningMapper.ts      Game_Dial <-> scaled Hz, on-band/off-band decision, Station_Search_View data
  rfFilter.ts          WIDE/MED/NARROW bandwidth table, bpfSosForSetting
  antennaModel.ts      g(phi, theta), signalStrengthDb
  noiseSource.ts       seeded white Gaussian Noise_Source, AudioBuffer builder
  rcDetector.ts        pure RC recurrence and Detector_Chain (Node-testable, no Web Audio)
  detectorMetrics.ts   delay-aligned Tracking_Error, Detector_Efficiency, raw ripple, Broadcast_Safety_Check
  serviceSignal.ts     Service_Test_Signal station config (fc=8000, fm=1200, m=0.6)
  hissSource.ts        seeded shaped-noise Hiss_Source
  audioLpf.ts          Audio_LPF sos design wrapper (reuses src/dsp/sos.ts)
  renderPipeline.ts    builds and runs one commit-triggered render (reuses renderSynthesis/renderReceiver/normalizeDetectorOutput)
  dataInterface.ts     DSP_Data_Interface types + the published RenderResult shape, Data_Tag
  taskEvaluators.ts    five pure Task_Evaluator functions
  renderScheduler.ts   debounce, renderGeneration, pending-render queue (commit-event driven)
  index.ts             re-exports the public surface
```

Everything under `src/receiver/` imports only from `src/config`, `src/state`, `src/audio`, `src/dsp`, `src/verify` and the DOM-free parts of the standard library. Nothing under `src/receiver/` imports `src/game-preview/*`, the DOM or `window` (Req 3.2).

### Signal flow — normal reception (Station A or B, any RF_Filter setting)

```mermaid
flowchart LR
  subgraph Synthesis
    A[Station A OscillatorNode chain] --> SUM[composite RF sum]
    B[Station B OscillatorNode chain] --> SUM
    N[Noise_Source AudioBufferSourceNode] --> SUM
  end
  SUM -->|antenna gain applied per station before summing| ANT[antennaModel.ts: per-station GainNode]
  ANT --> SUM
  SUM --> BPF[RF_Filter: WIDE/MED/NARROW SOS via IIRFilterNode]
  BPF --> SEL{detectorMode}
  SEL -->|ideal, beats before Task D| DET[Milestone 1 renderReceiver: rectifier -> 2500 Hz LPF -> 20 Hz HPF]
  SEL -->|rc, Task D onward| RC[rcDetect at detectorTauUs] --> DCH[Detector_Chain: 2500 Hz LPF 4th -> 20 Hz HPF 2nd]
  DET --> HISS[+ Hiss_Source, fixed absolute level]
  DCH --> HISS
  HISS --> NORM[normalizeDetectorOutput]
  NORM --> ALPF[Audio_LPF, audioLpfCutoffHz]
  ALPF --> OUT[audioOutput AudioBuffer]
  SUM --> SPECIN[rfInputSpectrum FFT]
  BPF --> SPECOUT[rfFilteredSpectrum FFT]
```

### Signal flow — Service_Mode (Task D)

```mermaid
flowchart LR
  SVC[Service_Test_Signal: fc 8000, fm 1200, m 0.6] --> BPF2[RF_Filter at the Station A centre]
  BPF2 --> RC[RC_Detector, detectorTauUs]
  RC --> RAW[detectorOutput tap: RAW, shown only]
  RC --> DCH2[Detector_Chain: 2500 Hz LPF + 20 Hz HPF]
  DCH2 --> POST[postChainOutput tap: JUDGED]
  REF[Reference_Envelope] --> DCHR[same Detector_Chain] --> CMP[delay-aligned Post_Chain TE]
  POST --> CMP
  RC --> ETA[Detector_Efficiency eta = mean / A_c: JUDGED]
  CLIP[Broadcast_Check_Clip, Station A, m 0.8] --> RCB[same rcDetect, same tau] --> DCHB[Detector_Chain] --> BSC[Broadcast_Safety_Check: TE and eta]
```

No antenna, no noise and no Station A/B synthesis feed the Service_Mode graph (Req 10.6, 10.17). The Broadcast_Safety_Check is a second, short render (≤ 5 s clip, pure TypeScript recurrence plus `sos.ts` filters, no Web Audio needed) run on the same commit as the service render.

### Signal flow — Final_Broadcast (`farewell`)

```mermaid
flowchart LR
  FB[Final_Broadcast speech buffer, Station A carrier 8000 Hz, m 0.8] --> ANT2[antennaModel.ts at final antennaAngleDeg]
  N2[Noise_Source] --> SUM2[composite RF]
  ANT2 --> SUM2
  SUM2 --> BPF3[RF_Filter at final rfBandwidthSetting / tuningKhz]
  BPF3 --> RC3[rcDetect at the player's final detectorTauUs]
  RC3 --> DCH3[Detector_Chain: 2500 Hz LPF + 20 Hz HPF]
  DCH3 --> HISS3[+ Hiss_Source]
  HISS3 --> NORM2[normalizeDetectorOutput]
  NORM2 --> ALPF2[Audio_LPF at final audioLpfCutoffHz]
  ALPF2 --> OUT2[Final_Broadcast audioOutput]
```

The Final_Broadcast uses the player's own detector setting (developer decision, Option B). `detectorMode` is `"rc"` from Task D onward, so there is no separate fixed detector for `farewell` (Req 6.9, 10.3). Its quality is guaranteed by the Task D and Task E gates, which both require the Broadcast_Safety_Check, and `farewell` itself needs no engineering operation (Req 13.8).

### Detector mode timeline

| Beat / task | `detectorMode` | Detector used | Judged on |
|---|---|---|---|
| `intro`, `static` (A, B), `listener`, `storm` (C) | `"ideal"` | Milestone 1 rectifier via `renderReceiver` | Tasks A to C metrics (unchanged by Tau) |
| `wait`: Task D | `"rc"` (set by Story_Director on entry, latched) | RC_Detector, `detectorTauUs` | service Post_Chain TE, eta, Broadcast_Safety_Check (Detector_Chain only, no Audio_LPF) |
| `wait`: Task E | `"rc"` | RC_Detector | Req 11.7 metrics plus Broadcast_Safety_Check with the player's Audio_LPF |
| `wait`: companionship wait, `farewell`, `ending` | `"rc"` | RC_Detector | none (gates already passed) |

Latching means that once Task D is entered, nothing sets `detectorMode` back to `"ideal"` during the story. Free experiment mode (P3) may expose it.

### Async flow and render scheduling (Req 18)

```mermaid
sequenceDiagram
    participant UI as Codex UI
    participant Sched as renderScheduler
    participant Pipe as renderPipeline
    UI->>Sched: commit event (drag release / button / task param)
    Sched->>Sched: debounce timer (reset on new commit)
    Sched->>Sched: generation++ ; pending = latest request
    Sched->>Pipe: run(state snapshot, generation)
    Pipe-->>Sched: result (generation G)
    alt G == latest requested generation
        Sched->>UI: publish result, tag fields `measured`
    else G is stale
        Sched->>Sched: discard result
    end
```

At most one render is in flight conceptually from the UI's perspective; if a commit arrives while a render is in flight, the previous pending request (if any, not the in-flight one) is replaced and only the newest is kept (Req 18.7). A render that resolves with an old generation is discarded and never overwrites the published result (Req 18.5, 18.6).

---

## Components and Interfaces

### Receiver_State extension (Req 2)

```ts
// src/receiver/state.ts
export interface ReceiverStateData {
  // --- Milestone 1 fields, kept for renderReceiver/renderSynthesis reuse ---
  bpfCenterHz: number;      // derived from tuningKhz + rfBandwidthSetting via Tuning_Mapper
  bpfBandwidthHz: number;   // derived from rfBandwidthSetting
  bpfSections: number;      // derived from rfBandwidthSetting
  outputGain: number;       // = volume (playback gain only, Req 6.4)

  // --- New game-facing controls (Interface Catalogue) ---
  power: boolean;                                  // default false
  tuningKhz: number;                                // Game_Dial units, [600, 1600] step 10, default 820
  volume: number;                                   // [0, 1], default 0.5
  rfBandwidthSetting: "wide" | "medium" | "narrow";  // default "wide"
  antennaAngleDeg: number;                           // [0, 180), wrapping, default 0
  serviceMode: boolean;                              // default false
  detectorMode: "ideal" | "rc";                      // default "ideal"; Story_Director sets "rc" on Task D entry, latched
  detectorTauUs: number;                             // [20, 2000] us, default 1000 (clearly clipped, Task D starts NOT_YET); read only when detectorMode === "rc"
  audioLpfCutoffHz: number;                          // [1200, 6000] Hz, default 6000 (outside the Task E Pass_Region, Req 11.14)
}
```

**Semantics of `detectorTauUs` (contract).** It is a real receiver parameter, not a Task D minigame value. While `detectorMode` is `"rc"` it changes every render: Station A/B reception, the Service_Test_Signal and the Final_Broadcast. While `detectorMode` is `"ideal"` it is stored but has no effect on any render. Codex must not cache a "Task D result" separately; the Final_Broadcast reads the live state at `farewell`.

`createReceiverState`'s validation function is extended (not replaced): each new field gets a range check that throws `RangeError` and leaves state unchanged on an invalid patch (Req 2.3, matching the existing Milestone 1 pattern in `receiverState.ts`). `tuningKhz` is validated against `dial.min/max/step` imported from `src/game-preview/radio-settings.ts`'s *values* only (the constants are duplicated as `GAME_DIAL` in `src/receiver/tuningMapper.ts` to avoid `src/receiver` importing from `src/game-preview`; Req 3.2 forbids that import direction, and Codex may still import `radio-settings.ts` independently — the two stay numerically equal by a unit test, not by a shared import).

`detectorTauUs` and `audioLpfCutoffHz` ranges are wider than their measured Pass_Regions ([158, 335] µs and [1725, 2425] Hz respectively) so both failure regions and the pass region are reachable by the player (Req 10.16): `detectorTauUs ∈ [20, 2000]` µs covers the low-efficiency zone (eta 0.37 at 20 µs) and the clipping zone (Post_Chain TE 0.15 at 500 µs, 0.28 at 1500 µs); `audioLpfCutoffHz ∈ [1200, 6000]` Hz covers "too dull" (<1725 Hz) and "insufficient reduction" (>2425 Hz). The knob should be logarithmic in Tau, since the pass region spans a ratio of 2.1 inside a range ratio of 100.

**Derivation to Milestone 1 fields** (pure function, no Web Audio):

```ts
export function deriveM1State(s: ReceiverStateData): { bpfCenterHz: number; bpfBandwidthHz: number; bpfSections: number; outputGain: number } {
  const mapping = mapDialToScaled(s.tuningKhz); // tuningMapper.ts
  const rf = RF_FILTER_TABLE[s.rfBandwidthSetting]; // rfFilter.ts: { bandwidthHz, sections }
  return {
    bpfCenterHz: mapping.onBand ? mapping.centreHz : rf.offBandCentreHz, // off-band still needs a valid centre for BPF design; noise-only input makes the output immaterial
    bpfBandwidthHz: rf.bandwidthHz,
    bpfSections: rf.sections,
    outputGain: s.volume,
  };
}
```

**Round trip (Req 2.6):** `ReceiverStateData` is a flat object of numbers/booleans/strings; `JSON.parse(JSON.stringify(s))` reproduces an equal object for any valid state, because no field is a function, `Map`, `Set` or `NaN`-bearing numeric (ranges exclude non-finite values).

**Unknown-key and subscriber-throw behaviour (Req 2.7, 2.8):** unchanged from the Milestone 1 `merge`/`validate`/notify pattern — unknown patch keys are dropped by the `STATE_KEYS` allow-list (extended with the eight new keys), and `set()` iterates a *snapshot* of the subscriber set (`[...subscribers]`) so one throwing subscriber does not stop the remaining ones from being notified (already true in the existing code at `receiverState.ts`; carried over, not changed).

### DSP_Data_Interface (Req 3)

```ts
// src/receiver/dataInterface.ts
export type DataTag = "measured" | "illustrative";

/** Independent axis of a series. `label` is shown to the player, for example "Simulated RF (scaled Hz)". */
export interface SeriesAxis { label: string; unit: string; }

/** The one wrapper for every exported datum (Req 3.8). `unit` is the unit of the values in `data`
 *  (for example "dBFS", "dB", "scaled Hz", "amplitude", "dial kHz"). `axis` is the independent axis for
 *  array-valued data and `null` for a scalar. */
export interface TaggedSeries<T> { data: T; tag: DataTag; unit: string; axis: SeriesAxis | null; }

export interface Spectrum { freqHz: Float64Array; dbfs: Float64Array; }
export interface FilterResponse { freqHz: Float64Array; magDb: Float64Array; }

/** Inputs of the Task_Evaluators. The object is always present; every member is `number | null`
 *  (Missing_Value `null` until the task listed in the presence table first computes it). */
export interface ReceptionMetrics {
  /** Task B: demodulated 1000 Hz level at the current tuning below the same setting at perfect tuning, dB (loss, >= 0). */
  levelLossDb1000: number | null;
  /** Speech_Fidelity: demodulated 1700 Hz level relative to the demodulated 1000 Hz level, dB (about -0.2 / -0.5 / -6.6 at perfect tuning for WIDE / MEDIUM / NARROW). Task C gate: >= -3. */
  fidelity1700Db: number | null;
  /** Task B: `fidelity1700Db` minus the same value at perfect tuning, dB. Task B gate: >= -3. */
  fidelityDeltaDb: number | null;
  /** Task C: demodulated interference ratio, dB. */
  dirDb: number | null;
  /** Informational reception quality from measured SNR and DIR, dB (Req 4.13). */
  qualityDb: number | null;
  /** Informational: demodulated 1400 Hz whistle relative to the voice, dB. */
  whistleLevelDb: number | null;
  /** Task E. */
  hissReductionDb: number | null;
  voiceLossDb1000: number | null;
  voiceLossDb1700: number | null;
}

/** Every field except `renderGeneration` and `stale` is a TaggedSeries or null. A field that is not implemented
 *  yet or not computed is `null` (never undefined, absent, NaN or a sentinel 0); every key is always present. */
export interface RenderResult {
  renderGeneration: number;
  stale: boolean;                                    // true only on the previous-result-kept-after-failure path
  signalStrengthDb: TaggedSeries<number> | null;     // dB re maximum antenna gain, <= 0; null until P1 task 12.3
  snrDb: TaggedSeries<number> | null;                // dB, from Noise_Source superposition; null until P1 task 12.3
  tuningOffsetHz: TaggedSeries<number>;              // scaled Hz, Req 4.14: measured carrier peak minus bpfCenterHz
  tuningOffsetDialKhz: TaggedSeries<number>;         // Game_Dial kHz, tuningOffsetHz / 400
  rfInputSpectrum: TaggedSeries<Spectrum>;           // unit dBFS, axis "Simulated RF (scaled Hz)"
  rfFilteredSpectrum: TaggedSeries<Spectrum>;
  filterResponse: TaggedSeries<FilterResponse>;      // unit dB; analytic, on state change, not render
  amWaveform: TaggedSeries<{ samples: Float32Array; startSample: number; sampleRate: 48000 }>; // axis time, 48 kHz
  referenceEnvelope: TaggedSeries<Float32Array>;
  detectorOutput: TaggedSeries<Float32Array>;        // RAW detector output (M1 rectifier or RC): shown only
  postChainOutput: TaggedSeries<Float32Array>;       // after Detector_Chain: the judged trace
  detectorMetrics: TaggedSeries<DetectorMetrics> | null; // null while detectorMode === "ideal"
  receptionMetrics: TaggedSeries<ReceptionMetrics>;  // object always present
  audioOutput: TaggedSeries<AudioBuffer>;
}

export interface DetectorMetrics {
  // display only (Raw_Metrics, Req 10.8)
  rippleRaw: number;
  trackingErrorRaw: number;
  // judged (Req 10.10-10.12)
  efficiency: number;                 // eta on the current input (service tone in Service_Mode)
  trackingErrorPost: number;          // delay-aligned, after Detector_Chain
  broadcastTrackingErrorPost: number; // Broadcast_Check_Clip, same tau; includes Audio_LPF once Task E is active
  broadcastEfficiency: number;
  broadcastIncludesAudioLpf: boolean; // false during Task D, true during Task E
}

export interface StationSearchEntry { dialKhz: number; label: string; }
export const STATION_SEARCH_VIEW: ReadonlyArray<TaggedSeries<StationSearchEntry>>; // all tag: "illustrative", unit "dial kHz", axis null

export function publishRenderResult(state: Readonly<ReceiverStateData>, generation: number): Promise<RenderResult>;
export function onRenderResult(fn: (r: RenderResult) => void): () => void;
export function onRenderError(fn: (stage: string, keepingStale: RenderResult | null) => void): () => void;
```

Every `measured` field is produced from an actual render of the snapshot passed to `publishRenderResult` (Req 3.9); `STATION_SEARCH_VIEW` is a fixed, hand-authored list of `{dialKhz, label}` markers (1080 "Moonlight Radio", 1090 "Alignment whistle") tagged `illustrative` end-to-end and is never written by a render (Req 3.8, 4.7–4.8). `filterResponse` updates on state change (synchronous, analytic, via `sosResponse`), not only after a render, since Req 7.3 ties it to "the current Receiver_State" rather than to a render result — it is still included in `RenderResult` for convenience but may also be read standalone.

**Missing-value rule (Req 3.10).** One representation: `null`. A field that is not implemented yet or not computed for a render is `null`, every key is always present, and `undefined`, an absent key, `NaN` and a sentinel 0 are never used. Reasons: `null` survives `JSON.stringify` (`undefined` is dropped, `NaN` becomes `null` silently), it narrows under strict TypeScript with one `=== null` check, it keeps the result shape identical from P0 to P1 so Codex does not change code when a field goes live, and it keeps a measured `0` (for example 0 dB) distinguishable from "not measured" (the earlier contract text "0 before the antenna model" is withdrawn). Arrays inside a non-null series hold only finite values (Req 7.7).

**Presence at P0 and P1.** REQUIRED non-null from P0 (tasks 7.1 and 8.1): `renderGeneration`, `stale`, `tuningOffsetHz`, `tuningOffsetDialKhz`, `rfInputSpectrum`, `rfFilteredSpectrum`, `filterResponse`, `amWaveform`, `referenceEnvelope`, `detectorOutput`, `postChainOutput`, `audioOutput`, and the `receptionMetrics` object itself. `null` until P1: `signalStrengthDb` and `snrDb` (task 12.3), `detectorMetrics` (task 13.4, and only while `detectorMode` is `"rc"`), and the members of `receptionMetrics`: `dirDb`, `whistleLevelDb`, `qualityDb` (task 12.3), `levelLossDb1000`, `fidelity1700Db`, `fidelityDeltaDb` (task 15.1) and `hissReductionDb`, `voiceLossDb1000`, `voiceLossDb1700` (task 14.3). An evaluator that receives a `null` input returns `NOT_YET` with a reason key ending in `.unavailable` and no fabricated metric.

### Tuning_Mapper (Req 4)

**Correction from the first design pass:** the Game_Dial step is **1 kHz**, not 10 kHz (the radio art and the 600-1600 kHz range are unchanged). This is a Codex action item: the knob gesture must quantise to 1 kHz steps (ten times finer than before) and the frequency display must show the extra digit. Recorded in `integration-contract.md` §0a.

```ts
// src/receiver/tuningMapper.ts
export const GAME_DIAL = { min: 600, max: 1600, step: 1 } as const; // mirrors src/game-preview/radio-settings.ts values; equality asserted by test
export const STATION_WINDOWS = [
  { dialKhz: 1080, carrierHz: 8000, lowerKhz: 1075, upperKhz: 1084, hzPerDialKhz: 400 },
  { dialKhz: 1090, carrierHz: 16000, lowerKhz: 1086, upperKhz: 1095, hzPerDialKhz: 400 },
] as const;
export const GUARD_DIAL_KHZ = 1085; // equidistant between the two windows; always off-band

export interface TuningMapping {
  onBand: boolean;
  centreHz: number;        // held at the nearest window edge when off-band, so the BPF graph and the overlay stay continuous
  stationId: "A" | "B" | null;
}

export function mapDialToScaled(dialKhz: number): TuningMapping;
export function scaledOffsetHz(dialKhz: number): number; // for the linear-inside-window check (Req 4.5)
```

**Windows (Req 4.4).** Each window is 10 dial-kHz wide: A = [1075, 1084] (10 integer positions at 1 kHz step, offsets -5..+4 relative to 1080), B = [1086, 1095] (offsets -4..+5 relative to 1090). The single **Guard_Position** 1085 sits exactly between the two windows (5 kHz from 1080, 5 kHz from 1090) and is always off-band; it is not assigned to either station, so the two windows never touch and a player can never tune into a discontinuity between them. Inside a window, `mapDialToScaled` returns `onBand = true` with `centreHz = carrierHz + 400 * (dialKhz - stationDialKhz)`, linear by construction (Req 4.5). Everywhere else (the Guard_Position and every dial value in neither window, including 600-1074 and 1096-1600) `onBand = false`.

**Held centre for off-band and Nyquist-adjacent positions (Req 4.8).** An off-band `centreHz` is clamped to the nearest window's own edge value (A's off-band neighbours hold at the A-window edge centre, 6000 or 9600 Hz; B's hold at 14400 or 18000 Hz), not extrapolated beyond it, so the BPF graph built from it is always legal and the Service_Analyzer overlay never shows a centre outside a window's own range. This is informational continuity only; the receiver still renders the Noise_Source only when `onBand` is false (Req 4.12).

**Boundary policy for the RF_Filter at every centre (Req 5.3).** Given a centre and a nominal `[bandwidthHz, sections]` pair from `RF_FILTER_TABLE`, the *effective* bandwidth built is:

```ts
export const EDGE_MARGIN_HZ = 500;
export function effectiveBandwidthHz(centreHz: number, nominalBandwidthHz: number): number {
  return Math.min(
    nominalBandwidthHz,
    2 * (centreHz - EDGE_MARGIN_HZ),          // keeps the lower edge >= 500 Hz
    2 * (NYQUIST_HZ - EDGE_MARGIN_HZ - centreHz), // keeps the upper edge <= 23500 Hz
  );
}
```

This never produces a negative or zero bandwidth for any `centreHz` inside a Station_Window (the narrowest case, WIDE at the A window's low edge centre 6000 Hz, still clamps to 11000 Hz, comfortably above MEDIUM's 5000 Hz; see Technical_Review §6a/T2-T3) and removes two previously unhandled cases without exception: at centre 6000-7200 Hz (dial 1075-1078) the nominal WIDE lower edge (centre - 7000) would be negative; at centre 16800-18000 Hz (dial 1092-1095) the nominal WIDE upper edge (centre + 7000) would exceed the 24000 Hz Nyquist limit. `bpfSosForSetting` always designs from the *effective*, not the nominal, bandwidth, so `designButterworthBandpass` never receives an illegal edge pair and never throws during ordinary dial movement. MEDIUM and NARROW never clamp inside either Station_Window (their nominal bandwidths are already narrow enough); WIDE clamps at both windows' outer two or three positions (Technical_Review §6a/T3 tabulates every position). The player-visible consequence of a clamp is a WIDE that is narrower (hence less deliberately leaky) exactly at the few dial positions nearest either window's far edge; this is documented, not hidden, and is far from the stations' own centres (1080, 1090) where the task gameplay happens.

### RF_Filter table (Req 5)

```ts
// src/receiver/rfFilter.ts
export const RF_FILTER_TABLE: Record<"wide" | "medium" | "narrow", { bandwidthHz: number; sections: number }> = {
  wide:   { bandwidthHz: 14000, sections: 3 },
  medium: { bandwidthHz: 5000,  sections: 4 },
  narrow: { bandwidthHz: 3000,  sections: 4 },
};
export function bpfSosForSetting(centerHz: number, setting: keyof typeof RF_FILTER_TABLE): Sos; // thin wrapper over designButterworthBandpass
```

Ordering `wide.bandwidthHz(14000) > medium.bandwidthHz(5000) > narrow.bandwidthHz(3000)` holds by construction (Req 5.2). MEDIUM is numerically identical to the Milestone 1 default, so the existing `runCoreTests` regression (Req 17.4, ACR 43.5 dB within 1 dB) continues to pass unchanged when `rfBandwidthSetting = "medium"` and `tuningKhz` maps to 8000/16000 Hz exactly.

### Antenna model (Req 8)

```ts
// src/receiver/antennaModel.ts
export const BEARING_TARGET_DEG = 30;
export const BEARING_INTERFERER_DEG = 70;
export const G_FLOOR = 0.05;

export function antennaGain(angleDeg: number, bearingDeg: number): number {
  const rad = ((bearingDeg - angleDeg) * Math.PI) / 180;
  return Math.max(Math.abs(Math.cos(rad)), G_FLOOR);
}
export function signalStrengthDb(angleDeg: number, bearingDeg: number): number {
  return 20 * Math.log10(antennaGain(angleDeg, bearingDeg) / 1); // relative to max gain 1
}
```

Gain is applied as a `GainNode` per station before the two station signals are summed (see signal-flow diagram), leaving `Noise_Source` amplitude untouched by `antennaAngleDeg` (Req 8.4). `antennaGain` is the single function reused by Task A, Task C (DIR) and the Final_Broadcast chain — no task gets its own antenna control (Req 8.10).

### Noise_Source and Hiss_Source (Req 9, 11)

```ts
// src/receiver/noiseSource.ts
export const NOISE_SEED = 12345;
export const NOISE_SIGMA = 0.022; // RMS, pre-filter
export function generateNoise(lengthSamples: number, seed?: number, sigma?: number): Float32Array; // seeded Box-Muller, deterministic

// src/receiver/hissSource.ts
export const HISS_SEED = 777;
export const HISS_HPF_HZ = 3000; export const HISS_LPF_HZ = 10000; // -3 dB band edges, shape order 4/4
export function generateHiss(lengthSamples: number, targetRms: number, seed?: number): Float32Array; // deterministic, Nyquist margin 14000 Hz at 48 kHz
```

Both are pure functions over sample count (Req 9.1/9.2, 11.3/11.4: same seed and parameters ⇒ identical buffer, checked by exact equality in tests, confirmed in the Technical_Review simulation). `generateNoise`'s output feeds the composite RF buffer at synthesis time (before the RF_Filter, independent of `antennaAngleDeg`, Req 8.4/9.*); `generateHiss`'s output is injected after the Detector_Chain and before `normalizeDetectorOutput` and the Audio_LPF (Req 11.5). `targetRms` is fixed at −18 dB relative to the voice RMS that the ideal envelope (eta = 1) would produce at that point, computed from the Reference_Envelope through the Detector_Chain. It is not computed from the actual detector output, so a low Detector_Efficiency really lowers the voice-to-hiss ratio and `normalizeDetectorOutput` cannot cancel it.

### RC_Detector (Req 10)

```ts
// src/receiver/rcDetector.ts
/** Pure recurrence, Node-testable without Web Audio. h[n] = x[n] if x[n] > h[n-1]*d, else h[n-1]*d, where d = exp(-1/(tauUs*1e-6*fs)). */
export function rcDetect(x: Float32Array, tauUs: number, fs?: number): Float32Array;
export function rcDecayFactor(tauUs: number, fs: number): number;
/** Detector_Chain: designButterworthLowpass(FS, DETECTOR_LPF_HZ=2500, 4) then designButterworthHighpass(FS, DETECTOR_HPF_HZ=20, 2), applied as SOS in TS. */
export function detectorChain(y: Float32Array): Float32Array;

// src/receiver/detectorMetrics.ts (pure)
export const ALIGN_MAX_LAG = 8;          // samples, +-167 us
export const ALIGN_FRACTION_STEP = 0.1;  // samples, linear interpolation
export function alignedTrackingError(y: Float32Array, ref: Float32Array, start: number, end: number): { te: number; lag: number; gain: number };
export function detectorEfficiency(y: Float32Array, carrierAmplitude: number, start: number, end: number): number;
export function rawRippleRatio(y: Float32Array, carrierHz: number, start: number, end: number): number;
```

**Where `rcDetect` runs.** In `"rc"` mode `renderPipeline.ts` still calls the Milestone 1 `renderReceiver` unchanged and uses its `bpf` tap (the RF_Filter output, 48 kHz Float32Array). It runs `rcDetect` → `detectorChain` → hiss injection → `normalizeDetectorOutput` → Audio_LPF on that tap in TypeScript. The Milestone 1 rectifier/LPF/HPF taps of the same render are discarded in `"rc"` mode and used in `"ideal"` mode. So the RF part of the graph is identical in both modes, and only the detector differs. This is the same chain for Station A/B, Service_Mode and the Final_Broadcast.

**Detector_Chain constants.** They are the Milestone 1 `DETECTOR_LPF_HZ`/`ORDER` and `DETECTOR_HPF_HZ`/`ORDER` imported from `src/audio/receiver.ts`, so the judged chain and the Milestone 1 chain cannot drift apart.

**Metric definitions (Technical_Review §9.2).** `alignedTrackingError` searches integer lags in ±8 samples, refines by 0.1 sample with linear interpolation around the best lag, removes DC and fits the gain by least squares; the reference is passed through the same `detectorChain` (and through the Audio_LPF when it is part of the check). Unaligned errors are not used: they measure the detector delay, not distortion. `detectorEfficiency` is `mean(y) / A_c` on the raw RC output over the steady-state window.

### Service_Test_Signal (Req 10.6, 10.7)

```ts
// src/receiver/serviceSignal.ts
export const SERVICE_SIGNAL = { carrierHz: 8000, toneHz: 1200, modIndex: 0.6, carrierAmplitude: 0.25 } as const;
export function serviceStationConfig(): StationConfig; // builds a Milestone 1 StationConfig for renderSynthesis reuse
```

The carrier is the Station A carrier, so the calibration transfers physically to the Final_Broadcast. The 1200 Hz tone at m 0.6 is chosen because its envelope slope is close to the steepest slope of the 1700 Hz-limited speech at m 0.8. Its own pass interval ends 7–27 µs below the broadcast-safe upper edge at every carrier phase tested. The suggested low-frequency candidates (100–300 Hz, m 0.3–0.5) pass up to 700–1900 µs and would let the player choose a Tau that clips the broadcast (Technical_Review §9.6).

### Task D pass region (Req 10.12, 10.13)

| Condition | Signal | Threshold | Edge it sets (phase 0) |
|---|---|---|---|
| (a) Post_Chain TE | Service_Test_Signal | ≤ 0.08 | upper 335 µs |
| (b) eta | Service_Test_Signal | ≥ 0.708 (−3 dB) | lower 158 µs |
| (c1) Post_Chain TE | Broadcast_Check_Clip, m 0.8 | ≤ 0.10 | upper 362 µs (not binding) |
| (c2) eta | Broadcast_Check_Clip | ≥ 0.708 | lower 158 µs (same detector property) |

**Joint Pass_Region: [158, 335] µs** at the game's carrier phase 0; the region common to phases 0°, 15°, 30° and 45° is also [158, 335] µs. Raw ripple across that region is 0.98 → 0.60 and raw TE about 0.32, both visible on the analyzer and both irrelevant to the judgement (Req 10.8).

**Honest explanation (for the Notebook and Task D text).** The ripple on the raw trace is expected; the audio filters after the detector remove it (post-chain residual carrier ≤ −37 dB). Too large a Tau is wrong because the capacitor cannot follow the falling envelope and cuts it into straight chords (diagonal clipping), which distorts the voice. Too small a Tau is wrong because the capacitor drains between carrier peaks, so the detector delivers less signal, and the hiss added later wins by the same number of dB. The analyzer labels the raw trace "detector (raw)" and the judged trace "after audio filter".

### D/E interaction rule (Req 10.14, 11.13)

- During Task D the Audio_LPF is not yet set. The Task D judgement uses the Detector_Chain only (the fixed Milestone 1 2500 Hz LPF and 20 Hz HPF), never the Audio_LPF.
- During Task E the Broadcast_Safety_Check is re-run with the player's `audioLpfCutoffHz` appended after the Detector_Chain (on both the clip and its reference). The Task E evaluator requires it in addition to the hiss/voice metrics.
- Measured: every cutoff in the Task E Pass_Region [1725, 2425] Hz keeps or raises the broadcast-safe upper edge (362 → 362–377 µs), so a Task D pass is never broken by a valid Task E choice. The re-check exists so that the guarantee does not depend on this measurement.
- If the re-check fails anyway (for example after a future change of the clip), Task E reports NOT_YET with reason key `taskE.broadcastDistorted`. The Story_Director then offers to reopen the Tau control. Tau remains editable during Task E, and Task D is not reset.

### Audio_LPF (Req 11)

```ts
// src/receiver/audioLpf.ts
export const AUDIO_LPF_ORDER = 8;
export function audioLpfSos(cutoffHz: number): Sos { return designButterworthLowpass(FS, cutoffHz, AUDIO_LPF_ORDER); }
```

Applied strictly after the detector/normalisation stage, independent of `detectorTauUs` by construction (Req 11.2): it is its own `IIRFilterNode` chain reading only `audioLpfCutoffHz`.

### Task_Evaluators (Req 12)

```ts
// src/receiver/taskEvaluators.ts
export type TaskStatus = "PASS" | "NOT_YET";
export interface TaskResult { status: TaskStatus; reasonKey: string; metrics: Record<string, number>; }

/** PASS: snrDb >= 20, with correct tuning. No dependency on rfBandwidthSetting (Req 21.1): the earlier
 *  MED-or-NARROW condition is removed so that passing Task A never pre-empts Task C's interferer problem. */
export function evaluateTaskA(snrDb: number): TaskResult;
/** PASS: levelLossDb1000 <= 3 AND fidelityDeltaDb >= -3 (Req 4.16; Technical_Review §6a/T5), both measured under the
 *  current rfBandwidthSetting and relative to the same setting at perfect tuning (reference render of the same snapshot).
 *  levelLossDb1000 is the demodulated 1000 Hz level loss; fidelityDeltaDb is the change of the demodulated
 *  1700 Hz-versus-1000 Hz level (Speech_Fidelity) from its perfect-tuning value. There is no offset-to-bandwidth
 *  ratio: the earlier "offset <= 5% of bpfBandwidthHz" condition is removed (it did not align with the 400 Hz dial-kHz
 *  grid). The tuning offset is for clue text only. Measured Pass_Region at Station A (T5, k = dial-kHz from perfect
 *  tuning; corrected 2026-11-30, see Technical_Review §6a): WIDE k = -5..+4, MEDIUM k = -5..+4 (the whole window),
 *  NARROW k = -2..+2 (-800..+800 Hz). Task B is the entry-level tuning task (find the station, read the spectrum
 *  and the reception quality); off-band positions never pass. Reason keys:
 *  taskB.levelLoss, taskB.fidelityLoss, taskB.unavailable (a null input). */
export function evaluateTaskB(levelLossDb1000: number | null, fidelityDeltaDb: number | null): TaskResult;
/** PASS: dirDb >= 30 AND fidelity1700Db >= -3 (the Speech_Fidelity gate, absolute, at the current tuning; NOT the
 *  Basic_Retention of Req 5.4). Unchanged by Req 21, but now genuinely reachable or not depending on the carried-over
 *  antennaAngleDeg/rfBandwidthSetting. At perfect tuning NARROW's fidelity1700Db is about -6.6 dB, so NARROW fails this gate
 *  (T6). Reason keys: taskC.interference, taskC.fidelityLoss, taskC.unavailable. */
export function evaluateTaskC(dirDb: number | null, fidelity1700Db: number | null): TaskResult;
export const TASK_D = { serviceTeMax: 0.08, broadcastTeMax: 0.10, etaMin: 0.708 } as const;
/** PASS: m.trackingErrorPost <= 0.08 && m.efficiency >= 0.708
 *        && m.broadcastTrackingErrorPost <= 0.10 && m.broadcastEfficiency >= 0.708.
 *  Raw metrics are ignored. Reason keys: taskD.tooSmallWeak, taskD.tooLargeClipping, taskD.broadcastDistorted. */
export function evaluateTaskD(m: DetectorMetrics): TaskResult;
/** PASS: hissReductionDb >= 20 && voiceLossDb1000 <= 3 && voiceLossDb1700 <= 3
 *        && broadcast.broadcastIncludesAudioLpf && broadcast.broadcastTrackingErrorPost <= 0.10 && broadcast.broadcastEfficiency >= 0.708.
 *  Reason keys: taskE.tooDull, taskE.tooMuchHiss, taskE.broadcastDistorted. */
export function evaluateTaskE(hissReductionDb: number, voiceLossDb1000: number, voiceLossDb1700: number, broadcast: DetectorMetrics): TaskResult;

/** Req 12.11: requires PASS on two consecutive commit-render results before the Story_Director is told PASS. */
export function withConsecutivePass(evaluate: (m: RenderResult) => TaskResult): (history: RenderResult[]) => TaskResult;
```

Each evaluator reads only measured values already present in `RenderResult` or derived from it (never a raw `ReceiverStateData` knob value directly), satisfying Req 12.9. `withConsecutivePass` wraps any evaluator so the Story_Director only sees `PASS` after two consecutive qualifying renders (Req 12.11); it is a pure higher-order function over a list of past results, independent of wall-clock time.

### Render scheduler (Req 18)

```ts
// src/receiver/renderScheduler.ts
export interface Scheduler {
  requestRender(state: Readonly<ReceiverStateData>): void; // called on every commit event
  onResult(fn: (r: RenderResult) => void): () => void;
}
export function createRenderScheduler(opts: {
  run: (state: Readonly<ReceiverStateData>, generation: number) => Promise<RenderResult>;
  debounceMs?: number;        // default 150, to be confirmed by the pending Chrome measurement (Technical_Review §12)
}): Scheduler;
```

Internally: a monotonic `generation` counter incremented on every `requestRender` call; a debounce `setTimeout` reset on each call; at most one in-flight render plus at most one queued pending request (the newest, older pending requests are overwritten in place, Req 18.7); any resolved render whose generation is not the latest requested generation is discarded (Req 18.5, 18.6); immediate controls (`tuningKhz`, `antennaAngleDeg`, etc.) are read straight from `ReceiverState.get()` and never wait on this scheduler (Req 18.10).

---

## Data Models

```ts
export type RfBandwidthSetting = "wide" | "medium" | "narrow";

export interface ReceiverStateData {
  bpfCenterHz: number; bpfBandwidthHz: number; bpfSections: number; outputGain: number;
  power: boolean;
  tuningKhz: number;
  volume: number;
  rfBandwidthSetting: RfBandwidthSetting;
  antennaAngleDeg: number;
  serviceMode: boolean;
  detectorMode: "ideal" | "rc";
  detectorTauUs: number;
  audioLpfCutoffHz: number;
}

export interface DetectorMetrics {
  rippleRaw: number; trackingErrorRaw: number;            // shown only
  efficiency: number; trackingErrorPost: number;          // judged
  broadcastTrackingErrorPost: number; broadcastEfficiency: number; broadcastIncludesAudioLpf: boolean; // judged
}

export interface TuningMapping { onBand: boolean; centreHz: number; stationId: "A" | "B" | null; }

export interface RenderResult {
  renderGeneration: number;
  signalStrengthDb: number;
  snrDb: number;
  rfInputSpectrum: TaggedSeries<{ freqHz: Float64Array; dbfs: Float64Array }>;
  rfFilteredSpectrum: TaggedSeries<{ freqHz: Float64Array; dbfs: Float64Array }>;
  filterResponse: TaggedSeries<{ freqHz: Float64Array; magDb: Float64Array }>;
  amWaveform: TaggedSeries<{ samples: Float32Array; startSample: number; sampleRate: 48000 }>;
  referenceEnvelope: TaggedSeries<Float32Array>;
  detectorOutput: TaggedSeries<Float32Array>;
  postChainOutput: TaggedSeries<Float32Array>;
  detectorMetrics: DetectorMetrics | null;
  audioOutput: TaggedSeries<AudioBuffer>;
  tuningOffsetHz: number;
  stale: boolean;
}

export type TaskStatus = "PASS" | "NOT_YET";
export interface TaskResult { status: TaskStatus; reasonKey: string; metrics: Record<string, number>; }
```

Constants (new, alongside Milestone 1's `FS=48000`, `A_c=0.25`, `m=0.80`): `NOISE_SEED=12345`, `NOISE_SIGMA=0.022`, `HISS_SEED=777`, `HISS_HPF_HZ=3000`, `HISS_LPF_HZ=10000`, `SERVICE_SIGNAL = {carrierHz:8000, toneHz:1200, modIndex:0.6}`, `TASK_D = {serviceTeMax:0.08, broadcastTeMax:0.10, etaMin:0.708}`, `ALIGN_MAX_LAG=8`, `ALIGN_FRACTION_STEP=0.1`, `BROADCAST_CHECK_CLIP_MAX_S=5`, `AUDIO_LPF_ORDER=8`, `BEARING_TARGET_DEG=30`, `BEARING_INTERFERER_DEG=70`, `G_FLOOR=0.05`, `RF_FILTER_TABLE` (§ above).

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection notes: the three Receiver_State extension properties (range validation, round trip, notify-once/unknown-key/subscriber-isolation) were merged with the existing Milestone 1 `Receiver_State` property rather than duplicated, since they extend the same object. The per-evaluator threshold properties (Task A–E) were kept separate because each tests a distinct formula and distinct inputs, but the "two consecutive passes" requirement was written as one property parametrised over any evaluator, instead of five near-identical properties. The Data_Tag/staleness property and the "no mock value" traceability requirement were kept separate because one is a computable invariant and the other is a code-review/architecture constraint not reducible to a single input/output check (see Testing Strategy).

### Property 1: Tuning_Mapper linearity and station anchors

For any dial value in `[600, 1600]` on the 1 kHz grid inside a station's window (A: 1075-1084; B: 1086-1095), the mapped scaled centre shall equal `carrierHz + 400 · (dialKhz − dialKhz0)`; for `dialKhz = 1080` the result shall be exactly 8000 Hz and for `dialKhz = 1090` exactly 16000 Hz; for the Guard_Position (1085) and for any dial value in neither window, `onBand` shall be `false` and `mapDialToScaled` shall never throw; for any two distinct on-band dial values, their `centreHz` shall be distinct (the finer 1 kHz step gives Task B a graded, non-degenerate offset to judge).

**Validates: Requirements 4.2, 4.3, 4.5, 4.8**

### Property 2: RF_Filter legality and Nyquist margin for every dial position and setting

For all three RF_Filter settings, for any dial value on the full 600-1600 kHz 1 kHz grid (on-band, Guard_Position, or any other off-band position, using the held `centreHz` of Property 1), the *effective* bandwidth computed by `effectiveBandwidthHz` shall be strictly positive and at most the nominal bandwidth; the resulting designed band-pass shall have poles strictly inside the unit circle (reusing Milestone 1 Property 2's stability check); and both edges shall lie strictly inside (0, 24000) Hz with at least the 500 Hz `EDGE_MARGIN_HZ` margin to 0 Hz and to Nyquist, for every one of the 1001 dial positions, never throwing. Separately, at any one centre, `wide.effectiveBandwidthHz ≥ medium.effectiveBandwidthHz` and `medium.bandwidthHz > narrow.bandwidthHz` shall hold (the nominal ordering WIDE > MEDIUM > NARROW holds unconditionally; WIDE's effective bandwidth can clamp down near MEDIUM's only at the few centres closest to a window edge, per the Technical_Review boundary table, and never below it in the measured table).

**Validates: Requirements 5.1, 5.2, 5.3, 5.10**

### Property 3: FFT frequency-axis correctness

For any FFT size `N` used by `fftHann`, bin index `k` shall correspond to frequency `k · fs / N`; for any synthesized pure tone at a frequency below Nyquist and any amplitude, the measured spectral peak bin of its FFT shall lie within one bin of the tone's true frequency.

**Validates: Requirements 7.1, 7.2, 7.5**

### Property 4: RF_Filter target retention

For all three RF_Filter settings and both station tunings (A, B), with the band-pass centred on the target carrier (perfect tuning only; developer-approved scope), the filter gain at the target carrier ± 1000 Hz shall be within 3 dB of the gain at the target carrier (Basic_Retention). This property is the basic filter specification only. It says nothing about a mistuned carrier (Task B's teaching purpose) or about the 1700 Hz Speech_Fidelity, which the Task B and Task C evaluators judge from the demodulated `receptionMetrics`.

**Validates: Requirements 5.4**

### Property 5: Antenna gain bounds, symmetry and noise independence

For any antenna angle and any bearing, the gain shall lie in [G_FLOOR, 1]; for any angle, `antennaGain(angle + 180, bearing)` shall equal `antennaGain(angle, bearing)`; for any two distinct antenna angles, the Noise_Source buffer generated for the same seed and parameters shall be identical (antenna angle has no effect on noise amplitude, Req 8.4); and the SIR between the Station_Target bearing and the Station_Interferer bearing shall be monotonically related to the antenna angle on each side of the angle that maximises it (no spurious extra peak within one sweep of 0 to 180 degrees).

**Validates: Requirements 8.1, 8.4, 8.9**

### Property 6: Noise and hiss determinism

For any sample length, seed and level parameters, calling `generateNoise` (or `generateHiss`) twice with the same arguments shall produce bit-identical buffers.

**Validates: Requirements 9.2, 11.4**

### Property 7: SNR superposition linearity

For any Receiver_State and any pair of station/noise gains, the SNR computed from three separate renders (target-only, noise-only, combined) shall equal the SNR implied by rendering the combined signal directly, within 0.5 dB.

**Validates: Requirements 9.4**

### Property 8: Noise power scales with bandwidth

For the three RF_Filter settings, the measured RF noise power shall decrease from WIDE to MEDIUM to NARROW in proportion to the bandwidth ratio, within 1.5 dB.

**Validates: Requirements 9.5**

### Property 9: RC_Detector boundedness and finiteness

For any `tauUs` in the valid range and any finite input buffer (bipolar, as the RF_Filter output is), `rcDetect` shall produce a finite, non-negative output; every output sample shall be at most the running maximum of `max(x, 0)` seen so far and at least the previous output multiplied by `exp(-1/(tauUs·1e-6·fs))`.

**Validates: Requirements 10.1, 10.19**

### Property 10: RC_Detector matches the reference recurrence

For any `tauUs` and any input buffer, `rcDetect`'s output shall match an independently written reference implementation of the same recurrence within 1e-6 of the input peak.

**Validates: Requirements 10.20**

### Property 11: Receiver_State extension validation and round trip

For any new control parameter (including `detectorMode` outside `"ideal" | "rc"` and `detectorTauUs` outside [20, 2000] µs) set outside its documented range, `set` shall throw `RangeError` and leave the state unchanged; for any valid patch, `get()` after `set(patch)` shall return the patched values; for any valid state, serialising then loading (JSON round trip) shall produce an equal state; for any patch with unknown keys, the unknown keys shall be ignored; and if one subscriber throws, every other subscriber shall still be notified.

**Validates: Requirements 2.3, 2.4, 2.6, 2.7, 2.8**

### Property 12: Audio_LPF and RC_Detector independence

For any two values of `audioLpfCutoffHz`, `detectorOutput`, `postChainOutput` and the Task D metrics (`efficiency`, `trackingErrorPost`, and the broadcast metrics while `broadcastIncludesAudioLpf` is false) computed from the same input shall be unchanged; for any two values of `detectorTauUs`, the Audio_LPF's analytic response shall be unchanged.

**Validates: Requirements 11.2, 10.14**

### Property 13: Task_Evaluator threshold boundaries

For each of the five Task_Evaluators, for any metric values on either side of its documented threshold(s), the evaluator shall return `PASS` only when every threshold condition holds and `NOT_YET` otherwise, with a `reasonKey` naming a failing metric whenever the result is `NOT_YET`. For Task D the conditions are `trackingErrorPost ≤ 0.08`, `efficiency ≥ 0.708`, `broadcastTrackingErrorPost ≤ 0.10` and `broadcastEfficiency ≥ 0.708`, and for any metrics the result shall not change when `rippleRaw` or `trackingErrorRaw` is replaced by any other value. For Task E the Req 11.7 conditions apply together with `broadcastIncludesAudioLpf = true` and the same two broadcast thresholds.

**Validates: Requirements 10.8, 10.12, 11.13, 12.2, 12.3, 12.4, 12.5, 12.6, 12.10**

### Property 14: Two consecutive passes required

For any sequence of evaluator results and any evaluator wrapped by `withConsecutivePass`, the wrapped evaluator shall report `PASS` if and only if the two most recent results both independently satisfy the evaluator's `PASS` condition.

**Validates: Requirements 12.11**

### Property 15: Render_Generation stale-result guard

For any interleaving of render requests and resolutions, a result published to the UI shall always carry the generation that was the latest requested generation at the time that result's render started; any render that resolves after a newer request was made shall be discarded and shall never overwrite the last published result.

**Validates: Requirements 18.5, 18.6, 18.7**

### Property 16: Data_Tag faithfulness

For any field published in a `RenderResult`, if its tag is `measured`, the value shall be traceable to the output of a render of the exact `ReceiverStateData` snapshot passed to that render call; the `STATION_SEARCH_VIEW` export shall always carry the tag `illustrative` for every entry.

**Validates: Requirements 3.8, 3.9, 4.8**

### Property 17: One detector pipeline for every input in rc mode

For any RF_Filter output buffer (Station A/B reception, Service_Test_Signal, or Final_Broadcast), any `detectorTauUs` and any `audioLpfCutoffHz`, the `"rc"`-mode pipeline output shall equal `audioLpf(normalize(detectorChain(rcDetect(bpf, tau)) + hiss))` composed by hand from the pure functions, and `postChainOutput` shall equal `detectorChain(detectorOutput)` of the same render.

**Validates: Requirements 6.2, 6.9, 10.4, 10.5, 11.1**

### Property 18: Detector output grows with Tau

For any finite input buffer and any `tau1 < tau2` in the valid range, every sample of `rcDetect(x, tau1)` shall be less than or equal to the same sample of `rcDetect(x, tau2)`; consequently `detectorEfficiency` is non-decreasing in Tau, which makes the small-Tau failure region a single interval below the lower edge.

**Validates: Requirements 10.10**

### Property 19: Delay-aligned Tracking_Error ignores delay, gain and offset

For any band-limited reference buffer, any constant delay in [−8, 8] samples on the 0.1-sample grid, any gain in [0.1, 10] and any DC offset, `alignedTrackingError(gain · delay(ref) + offset, ref)` shall be below 0.02 (the delayed signal is generated as an exact sum of sinusoids below 2500 Hz evaluated at `t − d`; 0.02 bounds the linear-interpolation error `(π·f/fs)²/8 ≈ 0.013` at f = 2500 Hz), and for any `y` the error shall be non-negative.

**Validates: Requirements 10.15**

### Property 20: detectorMode latch

For any sequence of Story_Director events and control patches, `detectorMode` shall be `"ideal"` in every state before the Task D entry event and `"rc"` in every state after it.

**Validates: Requirements 10.3**

### Property 21: Hiss level is fixed, not taken from the detector output

For any two detector outputs computed from the same Reference_Envelope (for example two different Tau values), the hiss buffer added before `normalizeDetectorOutput` shall be identical, so the voice-to-hiss ratio before normalisation differs by exactly the ratio of the two voice levels.

**Validates: Requirements 11.5, 10.10**

### Property 22: Task A is independent of the RF_Filter setting; no silent parameter reset

For any `snrDb` value and any `rfBandwidthSetting`, `evaluateTaskA(snrDb)` shall depend only on `snrDb` (and correct tuning, fixed in this property), and its result shall be identical for all three `rfBandwidthSetting` values; and for any sequence of beat-transition events applied to a `ReceiverStateData`, no control parameter's value after the transition shall differ from its value immediately before the transition unless a `set` call explicit to that transition is in the sequence (the Story_Director never resets a control parameter as a side effect of a beat change).

**Validates: Requirements 21.1, 21.2**

---

## Error Handling

| Condition | Error / behaviour | Requirements |
|---|---|---|
| New control parameter outside its range | `RangeError`, state unchanged (same pattern as Milestone 1 fields) | 2.3 |
| `rcDetect` input is bipolar (RF_Filter output) | Normal case: the half-wave diode ignores negative samples, output stays ≥ 0 and bounded (Property 9) | 10.1, 10.19 |
| `rcDetect` or a metric receives NaN/Infinity, or `detectorTauUs` outside [20, 2000] | `StageError("detector")` / `RangeError` at the state boundary | 2.3, 10.19 |
| Detector output silent (power off mid-render, off-band with zero noise) | `alignedTrackingError` returns `te = Infinity` instead of dividing by zero; evaluators report NOT_YET with reason `taskD.noSignal` | 12.10 |
| Broadcast_Check_Clip missing | `SpeechClipMissingError` (Milestone 1 pattern); Task D and Task E stay NOT_YET with reason `taskD.broadcastUnavailable`; no fabricated metric is published | 3.7, 20.7 |
| Render fails (any stage) | Previous `RenderResult` is kept and marked `stale: true`; a `StageError`-naming error is published via `onRenderError` | 3.6 |
| Spectrum/response array contains NaN/Infinity | `StageError` naming the stage (reuses `assertFinite`) | 7.7 |
| Noise or composite RF peak reaches 1.0 | `StageError("bpf")` (reuses the Milestone 1 rectifier-clamp guard) | 9.7 |
| `power` is false | No render, no audio output | 6.3 |
| Final_Broadcast render exceeds the measured 10 s threshold | Pre-render once with a loading state before `farewell` | 6.12, 6.13 |
| Live `AudioContext` creation | Deferred until a user gesture (reuses `createPlayer`'s lazy pattern) | 6.14 |
| Stale render resolves | Discarded silently, generation mismatch (Property 15) | 18.6 |

---

## Testing Strategy

Property-based testing applies to the new pure-logic modules under `src/receiver/` (tuning mapper, RF filter table, antenna model, noise/hiss generators, RC detector, task evaluators, state validation, render-generation guard). It does not apply to Web Audio graph wiring, the Service_Analyzer canvas rendering, or any Chrome-only measurement (filter-response cross-check, render timing) — those use integration/manual tests and the pending-measurement procedure in the Technical_Review.

### Tooling

- **Vitest**, consistent with Milestone 1, for all Node-runnable unit and property tests.
- **fast-check**, approved by the developer as a devDependency, for the 22 properties above (minimum 100 iterations each), since `receiver-mvp-dsp` is new code, not a hardening pass on already-shipped code. Installation happens only in the task phase (`npm.cmd install --save-dev --save-exact fast-check@<version>`), never during requirements or design (Req 20.3); no package is installed by this document.
- Tag format for every property test: `Feature: receiver-mvp-dsp, Property {number}: {property_text}`.
- The non-shipped `scripts/feasibility/*.mjs` scripts used for this design's numeric work are not test files; they inform the constants and thresholds above but are not wired into `npm.cmd test`.
- The non-shipped `scripts/reference/*.py` scripts (new in this revision, to be added in the task phase) hold the SciPy/NumPy independent cross-check of the band-pass, RC recurrence, Audio_LPF and loop-gain formulas (Req 17.2). This machine has Python 3.14.7 (`py` launcher, `-V:3.14`) but no `numpy`/`scipy` installed (`ModuleNotFoundError`); see Technical_Review §1 and §14a. The cross-check stays **pending**, scheduled as its own task, and does not block P0/P1 (Req 17.3).
- Every property test's pass/fail result and any shrunk counterexample `fast-check` reports during development is recorded in `docs/development-log.md` under its own "Property test results" subsection per task, separate from design narrative (Req 17.10).

### Unit and example tests

- `deriveM1State` maps every `(tuningKhz, rfBandwidthSetting)` combination used by the two stations and by the off-band case to the expected Milestone 1 fields, and `runCoreTests` continues to pass with `rfBandwidthSetting = "medium"` at the Station A/B tunings (Req 17.4 regression).
- `GAME_DIAL` constant (`{ min: 600, max: 1600, step: 1 }`) equals `src/game-preview/radio-settings.ts`'s `dial` object (value-level equality test, since `src/receiver` does not import `src/game-preview`; Codex updates `radio-settings.ts`'s `step` to 1 separately, per the integration contract action item).
- Storm scenario regression (Req 21.3/21.4, Technical_Review §6a/T6): with the antenna at angle 0 (a plausible carry-over from passing Task A) and `rfBandwidthSetting = "wide"` carried over unchanged, Task C's measured DIR is below 30 dB (NOT_YET), confirming the interferer is a genuine new problem; with `rfBandwidthSetting = "medium"` at the same angle, Task C passes; with `rfBandwidthSetting = "narrow"` at any antenna angle, the Speech_Fidelity gate of Req 12.4 (`fidelity1700Db >= -3`, measured about -6.6 dB for NARROW; not the Basic_Retention of Req 5.4) fails regardless of DIR, confirming and documenting the NARROW fidelity trade-off rather than treating NARROW as the default right answer.
- Task B regression (Technical_Review §6a/T5, corrected 2026-11-30): at dial offset 0 every setting passes; measured Pass_Region at Station A is WIDE k = -5..+4, MEDIUM k = -5..+4 and NARROW k = -2..+2 (-800..+800 Hz), judged only on `levelLossDb1000 <= 3` and `fidelityDeltaDb >= -3`; there is no offset-to-bandwidth condition.
- Basic_Retention (Property 4) is tested at perfect tuning only; a test that applies it to a mistuned carrier is out of scope by design.
- Structural: with `detectorMode = "rc"`, Service_Mode, Station A reception and the Final_Broadcast all call `rcDetect` on the `bpf` tap with the same `detectorTauUs`; with `detectorMode = "ideal"` none of them calls `rcDetect`. Changing `detectorTauUs` changes the Final_Broadcast `audioOutput` in `"rc"` mode (Option B regression).
- Task D measured regression (clean service tone 8000/1200/0.6 and the Broadcast_Check_Clip, carrier phase 0): Tau 200 µs PASS; Tau 100 µs NOT_YET `taskD.tooSmallWeak` (eta 0.64); Tau 400 µs NOT_YET `taskD.tooLargeClipping` (Post_Chain TE 0.11); edges within one grid step of [158, 335] µs. Re-measured with the real RF_Filter (MED) and noise once Tasks A to C settings are in place.
- Task E with Tau 300 µs and cutoff 2000 Hz: broadcast check PASS; with Tau 400 µs (broadcast TE 0.11–0.12 at every cutoff) the result is NOT_YET `taskE.broadcastDistorted`.
- Defaults: `detectorTauUs = 1000` gives Task D NOT_YET; `audioLpfCutoffHz = 6000` gives Task E NOT_YET (Req 11.14).
- Task evaluator reason keys: one example per task showing the specific failing-metric key returned on a known `NOT_YET` input (Req 12.10).
- `RenderResult.stale` becomes `true` after a forced render failure and the previous result's other fields are unchanged.

### Manual / Chrome-only tests (pending, procedure specified, not invented)

Each item below is **browser acceptance**: not run in this design phase, scheduled as its own task, with a written procedure so it is reproducible once `src/receiver/` exists. None blocks P0 or P1 implementation (Req 17.7, 20.6).

- `IIRFilterNode.getFrequencyResponse` vs the analytic `sosResponse` for all three RF_Filter settings and for the Audio_LPF, within 0.1 dB (Req 5.11, 11.11).
- **35 s Final_Broadcast render-time and peak-memory test** in Chrome, deciding the Req 6.11/6.12 pre-render branch (procedure: Technical_Review §11, three numbered steps; result recorded in Technical_Review §11 and `docs/handoff.md` per Req 6.11).
- **Short-block interactive-render latency test**: median render time of a 1 s-or-less preview render in Chrome, deciding the Req 18.4 debounce constant and the Req 18.9 size/section reduction if the median exceeds 1500 ms.
- WIDE-setting whistle audibility judged by ear at Station A tuning (Req 5.7's audibility half; the dB level itself is already measured).

**Verification categories (Req 17.7).** Every verification item in this feature falls into exactly one of three categories, and the Technical_Review and `docs/development-log.md` keep them visibly separate:

| Category | Status | Examples |
|---|---|---|
| Feasibility verification | Done (Node scripts, double precision, this design phase) | `scripts/feasibility/*.mjs`: dial mapping, RF boundary policy, antenna, RC detector Option B, hiss, 1 kHz step, storm scenario |
| Formal implementation | Not started | Vitest unit tests and `fast-check` property tests under `tests/unit/` once `src/receiver/` is written |
| Browser acceptance | Pending | The four items above, run manually in Chrome once the code exists |

---

## Doc_Set update plan (Requirement 19)

Performed before any implementation task, in this order:

1. **`docs/game-design/integration-contract.md`** (first, highest priority): replace §6 "Mapping game values to the DSP" with the full Receiver_State field table (Interface Catalogue), the Data_Tag rule, the Update_Policy (commit events, `renderGeneration`, stale-result rule), the five task-to-Story_Director events, and the `wait` beat change (Task D → Task E → companionship wait). It also states the Option B detector contract: `detectorMode` timeline and latch, `detectorTauUs` as a live receiver parameter that the Final_Broadcast uses, raw (`detectorOutput`, `rippleRaw`, `trackingErrorRaw`) versus judged (`postChainOutput`, `efficiency`, `trackingErrorPost`, broadcast metrics) fields, and the D/E reason keys. Gives Codex typed, mock-free stubs to build against immediately (Req 19.2, 19.3). It records, as an explicit **Codex action item**, that the Game_Dial step changes from 10 to 1 kHz: the dial knob gesture must quantise ten times finer and the frequency display needs one more digit of precision; and it records the Req 21 rule that no control parameter is ever reset on a beat transition, replacing open issue O-5.
2. **`.kiro/steering/project-rules.md`**: add the stage mapping (Task A/B→`static`, C→`storm`, D/E→`wait`), the rule that `src/receiver/` owns receiver state, and revise DSP correctness rule 6 to state that WIDE/MED/NARROW now drive the real band-pass (replacing the current "only change playback mix levels" wording) (Req 19.4).
3. **`docs/project-brief.md`**: MVP scope, five engineering tasks, six-illustration picture-book plan, scope freeze wording; also fix the 540→600 kHz dial-range discrepancy found in `audio-cue-sheet.md` (Technical_Review §5) wherever it is repeated (Req 19.5).
4. **`docs/game-design/story-rewrite.md`**, **`gameplay-flow.md`**: insert Task D then Task E before the ~12 s companionship wait inside `wait`; no new beat, no new stage (Req 19.6, 13.1–13.3). Record the `detectorMode` timeline and the plain-language raw-versus-judged explanation of the Task D design section (Req 13.12, 13.13, 15.6).
5. **`docs/game-design/audio-cue-sheet.md`**: correct the dial range to 600–1600; add the real-band-pass wording (filter buttons now change the DSP, not only the mix); note that the whistle-leak Mix gain (section 5 of that document) and the measured DIR of each RF_Filter setting are now two distinct, both-real numbers (Req 19.7).
6. **`docs/handoff.md`**: record this review's result and the next task once Requirement 19's own documentation changes are confirmed by the developer (Req 19.8).

No step modifies `src/game-preview/*`, `game-preview.html` or Codex art (Req 19.10).

---

## Batch plan (Requirement 20.6)

| Batch | Contents |
|---|---|
| P0 | Req 19 documentation update (first within P0); Req 1 Technical_Review (this document, done); Req 2 Receiver_State extension; Req 3 DSP_Data_Interface; Req 4 Tuning_Mapper; Req 6 demodulation/playback reuse; Req 7 Service_Analyzer data; Req 18 render scheduling; Req 5 RF_Filter DSP (bandwidth table, excluding the Chrome-only 0.1 dB cross-check) |
| P1 | Req 8 Antenna_Model; Req 9 Noise_Source/SNR; Req 10 RC_Detector + Service_Mode (Task D); Req 11 Audio_LPF + Hiss_Source (Task E); Req 12 Task_Evaluators; Req 17 verification/labelling |
| P2 | Req 13 story/stage mapping integration; Req 14 picture-book spec; Req 15 Notebook content spec |
| P3 | Req 16 free experiment mode — cut first if time is short |

Implementation of any task starts only after the developer approves requirements, this design, the tasks document, and confirms the Requirement 19 documentation update (Req 20.5). No commit, push, merge to `main` or deployment is performed by an agent (Req 20.4).
