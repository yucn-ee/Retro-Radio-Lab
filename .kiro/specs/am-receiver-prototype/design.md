# Design Document

## Overview

This document is the technical design for the AM Receiver Prototype (Milestone 1) of *Retro Radio Lab: Ghosts in the Frequency*. It implements the approved `requirements.md` without changing it. The prototype is a single plain HTML/TypeScript page (Vite, TypeScript strict) with no game UI, no story content and no art assets.

The prototype does the following:

1. Synthesises two genuine DSB-LC AM stations with Web Audio nodes inside an `OfflineAudioContext` at 48 000 Hz (Req 1).
2. Selects one station with a tunable bandpass filter applied directly to the composite RF buffer, with no mixer (Req 3, 4).
3. Recovers audio with an envelope detector: rectifier, 2 500 Hz low-pass, 20 Hz DC block, then -3 dBFS normalisation (Req 5).
4. Measures correctness on the 48 kHz offline buffers: carrier and sideband peaks, SINAD/NRE/THD, ACR, DIR (Req 2, 4, 6, 7).
5. Draws an FFT spectrum on a Canvas 2D element with the BPF passband overlay (Req 8).
6. Plays the recovered `AudioBuffer` through a live `AudioContext` (Req 9).

**Scaled simulation.** Carriers at 8 000 Hz and 16 000 Hz are audio-band proxies for a 48 kHz sample rate (scale plan in the Requirements "Frequency Plan"). The real 530-1700 kHz AM band is background reference only. These frequencies are not called "IF" because no mixer exists.

### Key design decisions

| Decision | Choice | Reason | Requirements |
|---|---|---|---|
| DSP runtime for Milestone 1 | `OfflineAudioContext` only | Buffers are inspectable after the render Promise resolves | Req 10.5-10.7 |
| BPF realisation | 4 stagger-tuned Butterworth sections as `IIRFilterNode` | Identical `BiquadFilterNode` cascades cannot reach 30 dB ACR (see Feasibility Calculation); the Butterworth design reaches 43.5 dB | Req 4.1, 4.5, 4.8 |
| Spectral analysis for metrics | Coherent rectangular DFT over a 24 000-sample window | All tones and carriers fall on exact 2 Hz bins; no ENBW correction needed | Req 6 MC-4 |
| Delay alignment for NRE | Integer search ±240 samples plus parabolic refinement | Integer-only alignment fails the 5 % NRE threshold by itself | Req 6 MC-2 |
| Gating thresholds | Unchanged from requirements | Requirements are approved | Req 4.5, 6.5-6.7, 7.5 |

### Research summary

- Web Audio `BiquadFilterNode`: `lowpass`/`highpass` `Q` is in dB, while `bandpass` `Q` is linear. This is a known error source. This design uses `IIRFilterNode` with coefficients from one TypeScript module instead ([Web Audio API spec, BiquadFilterNode](https://webaudio.github.io/web-audio-api/#BiquadFilterNode)).
- `WaveShaperNode` maps input in [-1, 1] through linear interpolation of the curve array and clamps outside that range. A curve `[1, 0, 1]` therefore gives exactly `|x|` for `|x| ≤ 1` ([Web Audio API spec, WaveShaperNode](https://webaudio.github.io/web-audio-api/#WaveShaperNode)).
- `AudioParam` inputs from other nodes are summed with the intrinsic value, which allows `A_c(1 + m·x(t))` to be built from a `GainNode` whose `gain` param receives the scaled modulator ([Web Audio API spec, AudioParam](https://webaudio.github.io/web-audio-api/#AudioParam)).
- `IIRFilterNode.getFrequencyResponse` returns magnitude and phase for given frequencies and is used to measure passband width and ripple.

*Content was rephrased for compliance with licensing restrictions.*

---

## Architecture

### Pipeline

```mermaid
flowchart LR
    subgraph Render_S[Render S: synthesis]
        OA[Carrier A OscillatorNode] --> GA[amGain A]
        MA[Modulator A] --> DA[depth A] --> GA
        OB[Carrier B OscillatorNode] --> GB[amGain B]
        MB[Modulator B] --> DB[depth B] --> GB
        GA --> SUM[Native input sum]
        GB --> SUM
    end
    SUM -->|composite RF Float32Array| BPF
    subgraph Render_R[Render R: receiver]
        BPF[BPF: N IIR sections] --> RECT[WaveShaper rectifier]
        RECT --> LPF[LPF 2500 Hz, 2 sections]
        LPF --> HPF[DC block 20 Hz, 1 section]
    end
    HPF --> NORM[Normalise to -3 dBFS in TS]
    NORM --> PLAY[Audio_Player]
    SUM --> SPEC[Spectrum_Display]
    NORM --> MET[Quality and Selectivity verifiers]
```

Each box in Render R is an audio node. The only input to the detector graph is the BPF output (Req 5.2, 5.3). The original baseband `x_ref` exists only in the verification module (Req 6.3).

### Async flow (Req 10)

```mermaid
sequenceDiagram
    participant UI
    participant Run as runCoreTests
    participant S as Render S
    participant R as Render R
    participant V as Verifiers
    participant D as Spectrum
    UI->>Run: click Run (button disabled)
    Run->>S: await startRendering()
    S-->>Run: composite AudioBuffer
    Run->>Run: assertFinite("synthesis")
    Run->>R: await startRendering()
    R-->>Run: 4-channel tap buffer
    Run->>Run: assertFinite per tap, rectifier range check
    Run->>Run: normalise detector output
    Run->>V: metrics on 48 kHz buffers
    V-->>Run: CoreTestReport
    Run->>D: update spectrum and overlay
    Run-->>UI: report, enable playback, enable Run
```

A rejected `startRendering()` Promise is wrapped as `StageError(stage, cause)` (Req 10.8). Downstream stages start only after the preceding Promise resolved (Req 10.6). Multiple renders are awaited in order (Req 10.7). The UI disables Run while a run is in progress, so there are no concurrent runs.

### Module layout

```
index.html
src/main.ts
src/config/frequencyPlan.ts     constants: fs, carriers, tones, m, A_c, window bounds
src/state/receiverState.ts      Receiver_State (single source of truth)
src/dsp/sos.ts                  Butterworth design, SOS response
src/dsp/fft.ts                  radix-2 FFT + Hann
src/dsp/dft.ts                  direct DFT for selected bins
src/audio/offline.ts            render helper, StageError, assertFinite
src/audio/synthesis.ts          Render S
src/audio/receiver.ts           Render R, normalisation
src/audio/speech.ts             Render P
src/audio/player.ts             live AudioContext playback
src/verify/metrics.ts           SINAD, THD, NRE, ACR, DIR, status
src/verify/coreTests.ts         Core Tests 1-3 + extra checks
src/ui/spectrumView.ts          Canvas 2D (reads Receiver_State only)
tests/unit/  tests/browser/  tests/support/referenceModel.ts
```

The spectrum view imports `Receiver_State` and never keeps its own copy of tuning data (Req 8.7, 3.5).

### Frequency plan constants

| Parameter | Value | Nyquist margin |
|---|---|---|
| Sample rate | 48 000 Hz | Nyquist 24 000 Hz |
| Station A carrier / sidebands | 8 000 Hz / 7 000, 9 000 Hz | 15 000 Hz |
| Station B carrier / sidebands | 16 000 Hz / 14 600, 17 400 Hz | 6 600 Hz (upper sideband); 6 000 Hz at 18 000 Hz (full ±2 kHz band) |
| BPF band A / B (-3 dB) | 5 500-10 500 / 13 500-18 500 Hz | upper edge B has 5 500 Hz margin |

---

## Components and Interfaces

### Feasibility Calculation

A pure-Python (standard library only, double precision) model of the exact pipeline below was run before this design was written. It is a one-off design calculation. It is not shipped in the browser build and it is not the Req 11 reference. **All values must be re-measured in the browser, where samples are float32 between nodes.**

**A. Identical-section `bandpass` biquad cascade** (Web Audio cookbook `bandpass`, N identical sections, Q chosen so the cascade -3 dB width is 5 000 Hz):

| Sections | Q | -3 dB band (A) | ACR |
|---|---|---|---|
| 1 | 1.2742 | 5730-10735 Hz | 10.99 dB |
| 2 | 0.8201 | 5735-10735 Hz | 15.24 dB |
| 4 | 0.5543 | 5735-10735 Hz | 20.12 dB |
| 8 | 0.3833 | 5735-10735 Hz | 24.86 dB |

Results for B at 16 kHz are identical. Identical-section cascades cannot reach even 30 dB. This is the documented "first attempt" outcome for Req 4.1 and Req 4.8.

**B. Stagger-tuned Butterworth bandpass** (bilinear transform with prewarping, edges = centre ± bandwidth/2, second-order sections):

| Prototype order / sections | BP order | Max pole radius | -3 dB band A | -3 dB band B | Ripple over fc±2 kHz | ACR (A and B) |
|---|---|---|---|---|---|---|
| 3 | 6 | 0.8789 | 5500-10500 | 13500-18500 | 1.16 dB | 32.62 dB |
| 4 | 8 | 0.9080 | 5500-10500 | 13500-18500 | 0.815 dB | 43.50 dB |
| 5 | 10 | 0.9258 | same | same | 0.566 dB | 54.37 dB |
| 6 | 12 | 0.9378 | same | same | 0.389 dB | 65.24 dB |

Tone-measured ACR equals analytic ACR to 0.01 dB. For 4 sections the LSB/USB gains are -0.000/-0.009 dB at 7/9 kHz (A) and -0.079/-0.010 dB at 14.6/17.4 kHz (B). The BPF output peak with both stations is 0.455 (A) and 0.448 (B), below the WaveShaper input limit of 1.0.

**C. Full chain, 4 sections.** Detector = `|x|` → 4th-order Butterworth LPF 2 500 Hz → 2nd-order Butterworth HPF 20 Hz. Window = samples 4800..28799 (MC-1), coherent rectangular DFT.

| Measurement | Result |
|---|---|
| Ideal single station SINAD | 92.35 dB (A), 92.18 dB (B) |
| THD | < 0.0001 % |
| NRE, fractional delay alignment | 0.009 % (A), 0.010 % (B) |
| NRE, integer-only alignment | 3.66 % (A, 4 sections), up to 5.79 % (5 sections) |
| NRE, parabolic sub-sample refinement | 0.0097 % (A), 0.0106 % (B) |
| Tone phase delay (mod tone period) | 0.3275 ms (A), 0.3406 ms (B) |
| DIR, both stations, phases 0 | 134.3 dB (tuned A), 131.2 dB (tuned B) |

The integer-only NRE result drives the MC-2 design: integer search over ±240 samples plus parabolic interpolation (see Metrics).

**DIR carrier-phase sensitivity.** Four phase combinations (φA, φB):

| (φA, φB) | Tuned-A DIR | Tuned-B DIR |
|---|---|---|
| (0, 0) | 134.3 dB | ≈ 131.2-131.4 dB |
| (0, π/2) | 134.3 dB | ≈ 131.2-131.4 dB |
| (0.7, 2.1) | 134.4 dB | ≈ 131.2-131.4 dB |
| (1.3, 0.4) | 59.0 dB | ≈ 131.2-131.4 dB |

Explanation: an envelope detector with a strong desired carrier converts a weak off-channel carrier mainly into a beat near the carrier spacing (8 kHz), which the LPF removes. The interferer's own baseband appears only at second order. At 8 kHz = fs/6 and 16 kHz = fs/3, sample-grid coincidences can cancel it further. So DIR is much larger than ACR here, DIR is phase-sensitive, and **ACR is the binding selectivity constraint**.

**Filter responses used in the detector and speech path:**

| Filter | Response |
|---|---|
| Detector LPF (4th-order Butterworth, 2 500 Hz) | 1 kHz -0.00, 1.4 kHz -0.04, 2 kHz -0.66, 2.5 kHz -3.01, 6.6 kHz -35.7, 8 kHz -43.5, 14.6 kHz -74.6, 16 kHz -81.7 dB |
| DC-block HPF (2nd-order Butterworth, 20 Hz) | -3.01 dB at 20 Hz, -0.007 dB at 100 Hz; unit-step residual after 100 ms = 1.9e-4 |
| Speech pre-filter (8th-order Butterworth LPF, 1 700 Hz) | 1.5 kHz -0.54, 1.7 kHz -3.01, 2 kHz -11.7, 2.5 kHz -27.1, 5.5 kHz -84.4 dB |

### Signal generation (Req 1)

Render S: `new OfflineAudioContext({ numberOfChannels: 1, length, sampleRate: 48000 })` (Req 1.3, Frequency Plan "Sample Rate Handling").

Each station is genuine DSB-LC built from Web Audio nodes:

- A carrier `OscillatorNode` feeds `GainNode amGain` with `gain.value = A_c`.
- The modulator (a tone `OscillatorNode` or a speech `AudioBufferSourceNode`) feeds `GainNode depth` with `gain = A_c·m`, connected to the `amGain.gain` AudioParam.
- Because AudioParam inputs sum with the intrinsic value, the output is `A_c(1 + m·x(t))·carrier(t)`. No AM samples are precomputed and nothing is crossfaded.
- Carrier phase uses a `PeriodicWave` with `real = [0, sin φ]`, `imag = [0, cos φ]`, `disableNormalization: true`, giving `sin(ωt + φ)`. Default φ = 0. There is one code path for all phases.
- `A_c = 0.25` per station and `m = 0.80`. Per-station peak is 0.45 and composite peak ≤ 0.90. This keeps headroom below 1.0 and keeps the BPF output below 1.0 for the rectifier.
- Both station outputs connect to the destination. Native input summing produces the composite RF buffer (Req 1.5). Tone renders are 1 s (48 000 samples) (Req 1.4). Station enable flags allow a Station-A-only render for Core Test 2 and a Station-B-only render for the 16 kHz diagnostic.
- Validation: `m` must be finite and `0 ≤ m ≤ 1`, else `ConfigError` (Req 1.6). Carrier and sideband frequencies must be below 24 000 Hz (Nyquist Criterion).
- Fallback if `OscillatorNode` accuracy limits SINAD: compute carrier and modulator in TypeScript as `AudioBufferSourceNode` buffers. They are still rendered by `OfflineAudioContext`.

### Tunable bandpass filter (Req 3, 4)

**Chosen design:** 4-section (8th-order) stagger-tuned Butterworth bandpass.

- Edges: `f1 = bpfCenterHz − bpfBandwidthHz/2`, `f2 = bpfCenterHz + bpfBandwidthHz/2`.
- Design in TypeScript: analog prototype poles → low-pass-to-bandpass transform → bilinear transform with prewarping. Zeros: N at z = +1 and N at z = −1. Each section numerator is `(1 − z⁻²)`. Overall gain is normalised to 1 at the warped geometric centre.
- Each section is one `IIRFilterNode` (feedforward `[b0, b1, b2]`, feedback `[1, a1, a2]`).
- Expected: ACR 43.5 dB for both tunings and -3 dB band 5 500-10 500 Hz / 13 500-18 500 Hz (Req 4.2).

**Why `IIRFilterNode`.** Coefficients come from one unit-testable TypeScript module. It avoids the `BiquadFilterNode` Q-in-dB convention for lowpass/highpass, which is a common error source. The same SOS/`IIRFilterNode` path serves the detector LPF/HPF and the speech pre-filter, using cookbook LP/HP formulas with linear Q:

| Filter | Section Q values |
|---|---|
| 2nd-order | 0.7071068 |
| 4th-order | 0.5411961, 1.3065630 |
| 8th-order | 0.5097956, 0.6013449, 0.8999762, 2.5629154 |

**Req 4.1 and 4.8 trace.** The identical-section `BiquadFilterNode` cascade was evaluated first (table A) and cannot reach 30 dB. The design therefore uses the alternative implementation in Req 4.8 (a better cascade design). `bpfSections` is a Receiver_State field (default 4), so further steps are parameter changes (see Fallback Plan).

**Req 4.9.** Every render builds a new graph from the current Receiver_State. Coefficients never change mid-render. Filter state starts at zero and the first 100 ms are excluded from all metrics, so no discontinuity occurs inside a processed buffer.

**Passband report (Req 4.2, 4.3).** Use `IIRFilterNode.getFrequencyResponse` on a 5 Hz grid from 0 to 24 000 Hz and multiply section responses. Report the -3 dB edges and width, and ripple = max − min gain (dB) over `fc ± 2000 Hz`. Cross-check against the TypeScript analytic response.

**Receiver_State range rules (Req 3.1, 3.5, 3.6).**

- `bpfCenterHz` outside [0, 24 000] throws `RangeError`.
- Edges must satisfy `0 < f1 < f2 < 24 000`, because a bandpass with an edge at or beyond DC or Nyquist is undefined. Violation throws `RangeError`.
- `bpfBandwidthHz > 0`; `bpfSections` is an integer in [1, 8]; `outputGain` is finite in [0, 1].
- An invalid update leaves the state unchanged.

### Envelope detector (Req 5)

- **Rectifier:** `WaveShaperNode`, curve `Float32Array [1, 0, 1]`, `oversample = 'none'`. This yields exactly `|x|` for `|x| ≤ 1`. Inputs beyond ±1 are clamped, so the BPF-output peak must be below 1 (else `StageError`).
- **LPF:** 4th-order Butterworth, 2 500 Hz (2 `IIRFilterNode` sections). **HPF DC block:** 2nd-order Butterworth, 20 Hz (1 section) (Req 5.1 a-c).
- **Taps:** Render R uses a `ChannelMergerNode(4)` into a 4-channel destination: ch0 BPF output, ch1 rectifier output, ch2 LPF output, ch3 HPF output. These taps serve the per-stage NaN/Infinity checks (Req 10.4), the rectifier-range check, and diagnostics.
- **Normalisation (Req 5.1d):** in TypeScript after the render, `gain = 10^(−3/20) / peak`, where `peak` is measured over the steady part (100 ms to end). The first 100 ms (settling region, excluded from all metrics) is multiplied by a raised-cosine fade-in. Without it the startup DC transient would exceed 0 dBFS after the gain and click on playback. Output is a new mono `AudioBuffer` at 48 000 Hz.
- **Why `|x|` sampling is exact here.** Rectified carriers at fs/6 and fs/3 are 3-sample periodic, so the rectification products land only at DC and 16 kHz, which the LPF and HPF remove. **Milestone 2 risk:** arbitrary carrier frequencies will alias rectification harmonics into other frequencies.
- **Isolation (Req 5.2, 5.3, 6.3):** the detector graph has only the BPF output as input. `x_ref` exists only in the verification module.

### Verifying the 16 kHz (fs/3) case

- Nyquist margins: 18.0 kHz upper sideband (6 kHz margin), BPF upper edge 18.5 kHz. Bilinear warping is handled by prewarp.
- Checks for tuned-B:
  - Core Test 1 peaks at 14 600 / 16 000 / 17 400 Hz.
  - ACR(B) and DIR(B).
  - An ideal Station-B-only run with SINAD/THD/NRE on the 1 400 Hz tone, using the same thresholds as Core Test 2. Req 6 gates Core Test 2 on Station A only; the B result is reported as a required diagnostic.
  - LSB/USB gain asymmetry at 14.6/17.4 kHz, reported.
  - LPF attenuation at 14.6/16 kHz, and the WaveShaper sample-exactness and 3-sample periodicity note.
- The Web Audio output for tuned-B must match the TypeScript reference model (see Testing Strategy).

### Metrics (Req 2, 4, 6, 7, 8)

**Spectrum display and Core Test 1 (Req 2.1-2.6, 8.2).** Radix-2 FFT, N = 16 384 (2.93 Hz resolution, finer than the 5.86 Hz limit in Req 2.1), Hann window, amplitude `dBFS = 20·log10(2|X[k]| / Σw)`. Peak check: a local maximum within ±10 Hz of each expected frequency above -60 dBFS, with the measured frequency (parabolic interpolation) and level reported. Expected levels: carrier -12.04 dBFS, sidebands -20.0 dBFS (report-only). PASS requires all five peak checks (Req 2.6).

**MC-4 choice: coherent rectangular analysis.** Window = samples 4800..28799 (24 000 samples, 2 Hz bins). Tones 1 000/1 400 Hz and carriers 8/16 kHz fall exactly on bins. The window mean is removed. Only the needed bins are computed with a direct DFT/Goertzel (bins 10..1250 for the 20-2 500 Hz band), which avoids a mixed-radix FFT. This satisfies MC-1 (100 ms discard, 0.5 s window, render ≥ 0.6 s).

**SINAD (Req 6.1).** `SINAD = 10·log10(P_fund / (P_band − P_fund))`, with `P_fund` = bins k0−1..k0+1 and band 20-2 500 Hz.

**THD (Req 6.4).** `THD % = 100·sqrt(P(2 kHz bins) / P_fund)`. This is an amplitude ratio, stated explicitly.

**NRE and delay (Req 6.2, MC-2, MC-3).** Integer cross-correlation search over ±240 samples (±5 ms), parabolic refinement of the peak, `x_ref` regenerated analytically at the fractional delay, least-squares gain `g` with DC removed. The delay is reported modulo the tone period in ms, because the pure-tone cross-correlation is periodic and the integer peak inside ±5 ms is ambiguous by whole periods. All three metrics are gain-invariant (MC-3).

**ACR (Req 4.4).** `ACR = 20·log10(|H(f_desired)| / |H(f_interferer)|)` from steady-state tone renders (Render T: one small render per tone through the BPF; amplitude from the single DFT bin over the MC-1 window). Cross-checked with `getFrequencyResponse` and the TypeScript analytic `H`.

**DIR (Req 7.1-7.4).** `DIR = 10·log10(P_desired tone / P_interferer tone)` in the same detector output buffer. DIR is run for the four carrier-phase combinations in the Feasibility Calculation. PASS/FAIL is judged on the worst (minimum) DIR across the set, which is stricter than Req 7 and therefore satisfies it. All values are reported.

**Three-level scheme.** For ACR and DIR, per tuning case:

| Value | Status |
|---|---|
| ≥ 40 dB | PASS |
| ≥ 30 dB and < 40 dB | PASS (design goal not met) |
| < 30 dB | FAIL |

Overall ACR or DIR result is FAIL if either tuning case fails (Req 4.5-4.7, 7.5-7.7). Values are signed as in the Glossary and always reported (Req 4.7, 7.7). ACR and DIR are reported side by side (Req 7.8).

**Thresholds.** The requirement thresholds remain the formal gates: ACR/DIR ≥ 30 dB, goal ≥ 40 dB, SINAD ≥ 30 dB, NRE ≤ 5 %, THD ≤ 5 % (Req 6.5-6.7).

| Quantity | Expected (feasibility, not a gate) | Investigate if |
|---|---|---|
| SINAD (A, ideal) | ~92 dB | < 60 dB |
| NRE | ~0.01 % | > 1 % |
| THD | < 0.001 % | > 1 % |
| ACR (4 sections) | 43.5 dB | differs from analytic by > 1 dB |
| DIR (phase 0) | 131-134 dB | < 40 dB at any phase |

**Structured report (Req 6.8).** One JSON object logged with `console.info` (type `"m1-report"`) containing per-test values, thresholds, status (`"PASS"`, `"PASS (design goal not met)"`, `"FAIL"`), sample rates, delays, and the browser user agent.

### Speech test and listening procedure (Req 9.9-9.14)

- **Clip:** 3-5 s neutral English test phrase with no story content, for example "This is a test of the AM receiver prototype. One, two, three, four, five." Primary source: self-recorded by the developer, mono WAV, stored at `public/test-audio/speech-test.wav`, with `public/test-audio/SOURCE.md` recording who, when, device and licence. Fallback: a synthesised clip from a TTS tool whose output licence permits redistribution, with tool and licence recorded in `SOURCE.md` (Req 9.11). The clip is test material only and adds no voice-acting or story audio. The audio file and `SOURCE.md` are added to the repository only after the developer has confirmed the source and licence, including whether a self-recording may be published in a public repository. Until then, the speech section of the prototype page shows a clear "speech clip not provided" message and the tone-based core tests run normally.
- **Render P (Req 9.10):** `decodeAudioData` (resamples to the 48 kHz offline context) → downmix to mono → HPF 80 Hz (2nd-order Butterworth, removes DC/rumble that would shift the carrier level) → 8th-order Butterworth LPF 1 700 Hz → render → peak-normalise to max |x| = 1, so `A_c(1 + m·x) ≥ 0.2·A_c > 0` with m = 0.8. Pre-filter attenuation is listed in the Feasibility Calculation. The 1.7-2 kHz limit makes speech muffled (telephone-like or worse). This is a known consequence of the scaled frequency plan, not a defect.
- **Speech run (Req 9.12, 9.13):** Station A carries the speech, starting at t = 0.1 s so the 100 ms settling/fade region precedes the speech. Station B carries its 1 400 Hz tone as interferer. Render length = 0.1 s + clip + 0.1 s tail, which is at least clip + 100 ms.
- **Listening:** three buttons: "Play reference (band-limited, not demodulated)", "Play demodulated, tuned to A", "Play demodulated, tuned to B". Reference playback is separate and clearly labelled, and is never mixed into the demodulated output (Req 5.2). Results go in `docs/m1-listening-log.md` with a template: date, browser and version, `audioContext.sampleRate`, output device, clip source, intelligible yes/no, notes on muffling, whistle/tone leakage, clicks. The test is qualitative only (Req 9.14).

### Playback (Req 9)

- A separate live `AudioContext` is created with no `sampleRate` option. The recovered signal stays an `AudioBuffer` at 48 000 Hz (Req 9.1).
- On button click, `resume()` is called if the context is suspended (Req 9.8).
- Graph: `AudioBufferSourceNode → GainNode(outputGain) → destination`. The Web Audio API converts the sample rate natively (Req 9.2). No custom resampler is implemented (Req 9.3). Custom resampling is considered only if listening shows a concrete problem, and would be documented (Req 9.5).
- Both `audioBuffer.sampleRate` and `audioContext.sampleRate` are logged at playback start (Req 9.4). Playback duration in ms is logged on `ended` (Req 9.7).
- All metrics run on the 48 kHz offline buffers, never on playback output (Req 9.6).

### Fallback plan if the filter misses the minimum (Req 4.8)

Ordered, smallest change first:

1. If ACR < 30 dB or differs from the analytic value by > 1 dB: compare `getFrequencyResponse` with the TypeScript analytic response to find coefficient or section-ordering bugs first.
2. Increase `bpfSections` to 5 (expected 54.4 dB) or 6 (expected 65.2 dB). Check pole radius and passband.
3. Chebyshev type I bandpass (steeper for the same order; passband ripple must be reported) using the same SOS path.
4. Linear-phase FIR via native `ConvolverNode` (`normalize = false`, Kaiser-windowed bandpass, length set by the attenuation target). No AudioWorklet needed. Document the delay of (N−1)/2 samples.
5. FIR in AudioWorklet only as a last resort.

Other failure routes:

- ACR passes but DIR < 30 dB: check rectifier clamping (BPF peak), detector LPF, and phase-variant results.
- SINAD/NRE/THD fail: check WaveShaper curve and `oversample`, delay refinement, window alignment, and `OscillatorNode` accuracy (fall back to TypeScript-computed source buffers).

Any filter change must be re-measured and the report updated. DIR/ACR status rules stay unchanged.

### User interface

Plain HTML/TypeScript, no framework, no game art, prototype page only:

- Run tests button; tuning presets A (8 kHz) and B (16 kHz); numeric `bpfCenterHz` input.
- Results table (values, thresholds, status).
- Canvas 2D spectrum (Req 8): 0-24 kHz horizontal axis with ticks at 0/4/8/12/16/20 kHz, vertical axis -100 to 0 dBFS (covers the required -80 to 0), Hann window, passband overlay derived from Receiver_State. The spectrum is redrawn after the render Promise resolves (Req 8.5), and the overlay is redrawn on state change.
- Playback buttons.

### TypeScript interfaces

```ts
// src/dsp/sos.ts
export type Sos = Array<[b0: number, b1: number, b2: number, a1: number, a2: number]>;
export function designButterworthBandpass(
  fs: number, f1Hz: number, f2Hz: number, sections: number): Sos;
export function designButterworthLowpass(fs: number, fcHz: number, order: number): Sos;
export function designButterworthHighpass(fs: number, fcHz: number, order: number): Sos;
export function sosResponse(sos: Sos, fs: number, freqsHz: Float64Array):
  { magDb: Float64Array; phaseRad: Float64Array };

// src/state/receiverState.ts
export function createReceiverState(init?: Partial<ReceiverStateData>): ReceiverState;
export interface ReceiverState {
  get(): Readonly<ReceiverStateData>;
  set(patch: Partial<ReceiverStateData>): void; // throws RangeError, state unchanged
  subscribe(fn: (s: Readonly<ReceiverStateData>) => void): () => void;
}

// src/audio/synthesis.ts
export function renderSynthesis(stations: StationConfig[], lengthSamples: number):
  Promise<AudioBuffer>; // throws ConfigError; rejects as StageError("synthesis")

// src/audio/receiver.ts
export function renderReceiver(rf: AudioBuffer, state: Readonly<ReceiverStateData>):
  Promise<ReceiverTaps>;
export function normalizeDetectorOutput(hpf: Float32Array, fs: number): Float32Array;

// src/audio/offline.ts
export class StageError extends Error { constructor(public stage: string, public cause?: unknown); }
export class ConfigError extends Error {}
export function assertFinite(stage: string, buf: Float32Array): void;

// src/dsp/fft.ts, src/dsp/dft.ts
export function fftHann(x: Float32Array, n: number): { freqHz: Float64Array; dbfs: Float64Array };
export function dftBins(x: Float32Array, start: number, len: number,
  bins: number[]): { re: Float64Array; im: Float64Array };

// src/verify/metrics.ts
export function measureSinad(y: Float32Array, toneHz: number): number;
export function measureThd(y: Float32Array, toneHz: number): number;           // percent
export function measureNre(y: Float32Array, toneHz: number): { nrePct: number; delayMs: number };
export function measureAcr(desiredHz: number, interfererHz: number,
  state: ReceiverStateData): Promise<number>;
export function measureDir(y: Float32Array, desiredToneHz: number, interfererToneHz: number): number;
export function classifySelectivity(valueDb: number): MetricStatus;

// src/verify/coreTests.ts
export function runCoreTests(state: ReceiverState): Promise<CoreTestReport>;
```

---

## Data Models

```ts
export interface ReceiverStateData {
  bpfCenterHz: number;      // [0, 24000] and 0 < f1 < f2 < 24000
  bpfBandwidthHz: number;   // > 0, default 5000
  bpfSections: number;      // integer [1, 8], default 4
  outputGain: number;       // linear, [0, 1]
}

export interface StationConfig {
  id: 'A' | 'B';
  enabled: boolean;
  carrierHz: number;
  carrierPhaseRad: number;       // default 0
  carrierAmplitude: number;      // A_c = 0.25
  modIndex: number;              // 0..1, default 0.80
  modulator: { kind: 'tone'; hz: number } | { kind: 'buffer'; buffer: AudioBuffer };
}

export interface ReceiverTaps {
  bpf: Float32Array;        // ch0
  rectifier: Float32Array;  // ch1
  lpf: Float32Array;        // ch2
  hpf: Float32Array;        // ch3
  sampleRate: 48000;
}

export type MetricStatus = 'PASS' | 'PASS (design goal not met)' | 'FAIL';

export interface MetricResult {
  name: string;
  value: number;
  unit: 'dB' | '%' | 'ms' | 'Hz';
  threshold: number | null;
  goal: number | null;
  status: MetricStatus | 'REPORT';
}

export interface CoreTestReport {
  type: 'm1-report';
  sampleRateOffline: 48000;
  sampleRatePlayback: number | null;
  userAgent: string;
  coreTest1: { peaks: MetricResult[]; status: 'PASS' | 'FAIL' };
  coreTest2: { sinad: MetricResult; nre: MetricResult; thd: MetricResult; delayMs: number; stationB: MetricResult[] };
  coreTest3: { acrA: MetricResult; acrB: MetricResult; dirA: MetricResult[]; dirB: MetricResult[]; };
  passband: { widthHz: number; lowHz: number; highHz: number; rippleDb: number };
  reproducibility: { identical: boolean; maxAbsDiff: number };
}
```

Constants: `FS = 48000`, `A_c = 0.25`, `m = 0.80`, window `[4800, 28799]`, render length 1 s for tone tests.

---

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Properties define intended behaviour. In Milestone 1 only the properties mapped to Milestone 1 in the table below are tested, and they are tested as example tests. The remaining properties are converted to fast-check property-based tests in a later hardening phase.

| Property | Tier |
|---|---|
| 1 FFT correctness | Later hardening |
| 2 Butterworth bandpass design | Milestone 1 (example test) |
| 3 AM synthesis spectrum | Milestone 1 (example test, covered by Core Test 1) |
| 4 Metric gain invariance | Later hardening |
| 5 NRE delay compensation | Milestone 1 (example test, fractional-delay NRE known answer) |
| 6 THD of a known harmonic | Milestone 1 (example test, known synthetic signal) |
| 7 ACR and DIR antisymmetry | Later hardening |
| 8 Three-level classification | Milestone 1 (example test) |
| 9 Rectifier formula | Later hardening |
| 10 Normalisation level | Later hardening |
| 11 Receiver_State validation and round trip | Milestone 1 (example test, invalid-input checks) |
| 12 Modulation index validation | Milestone 1 (example test, m > 1 rejection) |
| 13 Non-finite detection | Milestone 1 (example test) |
| 14 Render reproducibility (browser) | Later hardening |
| 15 Web Audio matches reference model (browser) | Later hardening |

Reflection notes: the FFT-versus-DFT and Parseval checks were merged into one property. Separate SINAD, THD and NRE gain-invariance checks were merged into one. ACR and DIR sign antisymmetry were merged. The per-edge and per-centre Butterworth checks were merged into one design property. The last two properties run in the browser only.

### Property 1: FFT correctness

For any real input of power-of-two length, the radix-2 FFT shall equal the naive DFT within numerical tolerance, and shall satisfy Parseval's relation (sum of squares equals sum of squared magnitudes divided by N).

**Validates: Requirements 2.1, 8.2**

### Property 2: Butterworth bandpass design

For any valid centre, bandwidth and section count with `0 < f1 < f2 < 24 000`, the designed bandpass shall have all poles strictly inside the unit circle, gain -3.01 dB (±0.05 dB) at both `f1` and `f2`, and gain 0 dB at the warped geometric centre.

**Validates: Requirements 3.3, 3.4, 4.2**

### Property 3: AM synthesis spectrum

For any carrier frequency, tone frequency and modulation index `0 < m ≤ 1` whose sidebands are below Nyquist, the reference-model AM signal shall have a spectral line of amplitude `A_c` at the carrier and lines of amplitude `A_c·m/2` at `fc ± fm`.

**Validates: Requirements 1.1, 1.2, 2.2, 2.3, 2.4, 2.5**

### Property 4: Metric gain invariance

For any recovered buffer `y` and any gain `g > 0`, SINAD, THD and NRE of `g·y` shall equal those of `y` within tolerance.

**Validates: Requirements 6.1, 6.2, 6.4**

### Property 5: NRE delay compensation

For any tone frequency in the baseband and any delay within ±5 ms (including fractional samples), NRE of the delayed tone against `x_ref` shall be below 0.1 %.

**Validates: Requirements 6.2**

### Property 6: THD of a known harmonic

For any tone plus a second harmonic of relative amplitude `h`, `measureThd` shall return `100·h` within tolerance.

**Validates: Requirements 6.4**

### Property 7: ACR and DIR antisymmetry

For any pair of positive linear amplitudes, swapping the desired and interfering quantities shall negate the dB value of ACR and DIR.

**Validates: Requirements 4.4, 7.3, 7.4**

### Property 8: Three-level classification

For any real dB value `v`, `classifySelectivity(v)` shall return `FAIL` if `v < 30`, `PASS (design goal not met)` if `30 ≤ v < 40`, and `PASS` if `v ≥ 40`; the overall result shall be FAIL if either tuning case is FAIL.

**Validates: Requirements 4.5, 4.6, 7.5, 7.6**

### Property 9: Rectifier formula

For any `x` in [-1, 1], linear interpolation over the curve `[1, 0, 1]` shall equal `|x|`.

**Validates: Requirements 5.1**

### Property 10: Normalisation level

For any non-silent steady-state buffer, `normalizeDetectorOutput` shall give a steady-state peak of `10^(−3/20)` (-3 dBFS) within 1e-6 and shall not alter the relative shape of the steady part.

**Validates: Requirements 5.1**

### Property 11: Receiver_State validation and round trip

For any `bpfCenterHz` outside [0, 24 000], any edge pair violating `0 < f1 < f2 < 24 000`, any non-positive bandwidth, or any `outputGain` outside [0, 1], `set` shall throw `RangeError` and leave the state unchanged. For any valid patch, `get()` after `set(patch)` shall return the patched values.

**Validates: Requirements 3.1, 3.5, 3.6**

### Property 12: Modulation index validation

For any `m > 1.0` or non-finite `m`, station configuration shall throw `ConfigError`; for any `0 ≤ m ≤ 1` it shall be accepted.

**Validates: Requirements 1.6**

### Property 13: Non-finite detection

For any buffer containing at least one NaN or ±Infinity at any position, `assertFinite(stage, buf)` shall throw an error naming `stage`; for any all-finite buffer it shall not throw.

**Validates: Requirements 10.4**

### Property 14: Render reproducibility (browser)

For any run configuration used by the core tests, rendering the same graph twice with the same parameters shall give buffers whose maximum absolute difference is at most 1e-7.

**Validates: Requirements 10.9**

### Property 15: Web Audio matches reference model (browser)

For any tuning case (A and B) and any carrier-phase combination in the tested set, the Web Audio detector output shall match the TypeScript reference model with maximum absolute difference below 1e-4 of the peak (tolerance to be confirmed with measured data).

**Validates: Requirements 3.3, 3.4, 5.1, 5.4, 10.2**

---

## Error Handling

| Condition | Error | Behaviour | Requirements |
|---|---|---|---|
| `m > 1` or non-finite | `ConfigError` | Thrown by synthesis config; no render starts | 1.6 |
| `bpfCenterHz` outside [0, 24 000], edges outside (0, 24 000), bad bandwidth/gain/sections | `RangeError` | Thrown by `ReceiverState.set`; state unchanged | 3.6 |
| `startRendering()` rejected | `StageError(stage, cause)` | Run aborted, UI shows stage name, Run re-enabled | 10.8 |
| NaN or Infinity in any stage buffer | `StageError(stage)` | Thrown before the buffer is passed downstream | 10.4 |
| Rectifier input peak ≥ 1.0 | `StageError("bpf")` | Aborts run (WaveShaper would clamp) | 5.1 |
| Speech file missing or `decodeAudioData` failure | `StageError("speech")` shown in the speech section | Tone tests are unaffected | 9.9-9.12 |
| `AudioContext` suspended | none | `resume()` on button click before playback | 9.8 |
| Run clicked during a run | none | Button disabled; no concurrent runs | 10.7 |

---

## Testing Strategy

Property-based testing applies to the pure TypeScript logic (filter design, FFT/DFT, metrics, state validation, normalisation). It does not apply to the Web Audio graph wiring or the canvas drawing, which use example-based and integration tests.

### Test tiers

- **Milestone 1 required (first round):** the three core tests, implemented as example-based checks in `runCoreTests()`: Core Test 1 carrier and sideband peaks (Req 2), Core Test 2 recovery quality SINAD/NRE/THD for Station A plus the Station B diagnostic (Req 6), and Core Test 3 ACR and DIR in both tuning cases with the four carrier-phase combinations (Req 4, 7). Also only the minimum supporting unit tests that the core tests depend on: Butterworth design check for the chosen 4-section filters (poles inside the unit circle, -3 dB edges), metric sanity on a known synthetic signal (SINAD/THD/NRE known answer, including fractional-delay NRE), the three-level classification, Receiver_State invalid-input checks (Req 3.6), `m > 1` rejection (Req 1.6), and `assertFinite` (Req 10.4). These may be plain example tests.
- **Later hardening (not required in the first round):** converting the Correctness Properties into fast-check property-based tests, the test-only reference model, automated browser tests (Vitest Browser Mode with Playwright), and the browser-only Properties 14 and 15 (reproducibility, Web Audio versus reference model) as automated tests.

### Tooling

- **Vitest** for unit tests in Node (sos design, FFT, DFT, metrics, state, normalisation, WaveShaper formula). Milestone 1 uses it for the example tests listed above.
- **fast-check** for property tests (Later hardening). When a property is converted to a property-based test in the hardening phase, use fast-check with at least 100 iterations; this is not required in the first round. Properties are not implemented from scratch.
- **Reference model** `tests/support/referenceModel.ts` (Later hardening): test-only TypeScript implementation of AM synthesis, SOS processing, `|x|` and the detector, used as an oracle. It is needed only for Property 15. The core tests do not depend on it.
- **Browser execution in Milestone 1:** run `runCoreTests()` from the manual prototype page in a locally installed browser and read the `m1-report` JSON from the console.
- **Automated browser integration** (Later hardening) with Vitest Browser Mode and Playwright (Chromium headless): runs the three core tests and compares Web Audio output to the reference model. It needs the developer's explicit approval before any browser download (see Implementation prerequisites).
- Tag format for every property test, once written: `Feature: am-receiver-prototype, Property {number}: {property_text}`.

### Unit and example tests

- Receiver_State defaults and invalid updates (Req 3.1, 3.6). **Milestone 1.**
- Graph structure: no oscillator multiplication stage exists (Req 3.2); detector graph has a single input (Req 5.2, 5.3). **Later hardening** (Milestone 1 relies on the graph construction in `receiver.ts` and code review).
- Core Test 1 example peaks for A and B (Req 2). **Milestone 1.**
- Core Test 2 SINAD/NRE/THD thresholds for Station A, plus the Station B diagnostic (Req 6). **Milestone 1.**
- Core Test 3 ACR and DIR in both tuning cases, four phase combinations (Req 4, 7). **Milestone 1.**
- Detector output dominant frequency 1 000 Hz for noiseless Station A (Req 5.4). **Milestone 1** (checked inside Core Test 2).
- Mocked render rejection yields `StageError` with stage name (Req 10.8). Ordering of awaits (Req 10.5-10.7). **Later hardening.**
- Playback logging of both sample rates and duration (Req 9.4, 9.7), using a stubbed `AudioContext`. **Later hardening** (Milestone 1 checks the log lines manually).
- Spectrum axis ticks and overlay positions derived from Receiver_State (Req 8.3-8.7). **Later hardening** (Milestone 1 checks the page visually).
- Report JSON shape (Req 6.8). **Milestone 1** (read from the console).
- Supporting checks: Butterworth design, known-answer metrics, three-level classification, `m > 1` rejection, `assertFinite`. **Milestone 1.**

### Manual tests

- Speech listening test and log (Req 9.9-9.14). Optional manual check in one browser other than Chromium.

### Environment notes

#### Implementation prerequisites

- Node.js (LTS) must be installed before implementation starts. npm comes with it. The developer installs it or explicitly approves its installation. The implementation agent SHALL NOT install software, change system settings, or download large browser test tools (for example Playwright browsers) without the developer's explicit permission.
- Project-local dev dependencies via npm (Vite, TypeScript, Vitest) are installed only after Node.js is available and the developer approves the first install.
- Playwright Chromium is not required for Milestone 1. It belongs to Later hardening and needs separate approval.

#### Other notes

- The Python/SciPy reference (Req 11) is deferred and non-blocking. The local Python is an MSYS2 build where numpy and scipy could not be installed, so Req 11 would need a different Python distribution.

### Risks and open items

| Risk | Mitigation |
|---|---|
| float32 between nodes versus the double-precision feasibility model | Re-measure in browser; "investigate" thresholds in the Metrics table |
| `OscillatorNode` wavetable accuracy limits SINAD | Fallback to TypeScript-computed source buffers |
| DIR phase sensitivity (59.0 dB case) | Report worst of four phase combinations; ACR is the binding constraint |
| Rectifier aliasing for arbitrary carriers (Milestone 2) | Document; revisit detector design when carriers change |
| Automated browser coverage is Chromium only | Optional manual check in one other browser |
| Speech clip licence, and whether a self-recording may be committed publicly | Confirm source and licence with the developer before adding the file to the repository; record in `SOURCE.md` |
| Continuous knob rotation, rectification aliasing off the 8/16 kHz grid and DIR behaviour under continuous tuning are not verified | See "Future game integration risks (not in Milestone 1 scope)" below |

### Future game integration risks (not in Milestone 1 scope)

- Milestone 1 uses `OfflineAudioContext` with short pre-rendered buffers. It does not verify continuous knob rotation: latency from knob change to audible change, seamless audio continuity across parameter changes (filter state carry-over, clicks), or the CPU cost of continuous processing.
- Rectification aliasing at arbitrary tuning frequencies is unverified. The exact 3-sample periodicity holds only for 8 kHz (fs/6) and 16 kHz (fs/3). Off-grid carriers will alias rectifier harmonics.
- The DIR phase sensitivity seen in the feasibility calculation may behave differently with continuous tuning.
- Approach: measure first in a later milestone, for example with a small prototype that changes `bpfCenterHz` continuously and measures latency, clicks and aliasing products, then decide. AudioWorklet is one candidate and is not a required technology. Native nodes with parameter automation and short overlapping offline renders remain open alternatives.
