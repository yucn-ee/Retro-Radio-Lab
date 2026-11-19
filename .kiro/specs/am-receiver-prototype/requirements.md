# Requirements Document

## Introduction

This document specifies the AM Receiver Prototype — Milestone 1 of *Retro Radio Lab: Ghosts in the Frequency*. The scope is a pure technical prototype: no game UI, no story elements, no Bobo character, and no art assets. The sole purpose is to validate that a mathematically correct AM receiver pipeline can run entirely in a desktop browser.

The prototype must generate at least two genuine DSB-LC (double-sideband large-carrier) AM signals, allow the user to tune to one station, and recover its audio through a real selectivity filter followed by an envelope detector. All DSP stages must be mathematically grounded — no crossfading, no volume-mixing, and no visual fakes. A Canvas 2D FFT spectrum display confirms signal correctness after each render.

**Scaled simulation note:** This prototype uses a scaled frequency plan (Station A carrier at 8 000 Hz, Station B carrier at 16 000 Hz) chosen to fit within a 48 000 Hz sample rate. These values are audio-band proxies; they do not represent real AM broadcast frequencies. The real AM broadcast band (530–1700 kHz) is background reference only; it is not a parameter requirement for this prototype or for any later 48 kHz scaled simulation. This and any later 48 kHz simulation SHALL use a documented scaled frequency plan. The DSP operations — modulation, bandpass filtering, and envelope detection — are mathematically identical to those in a real AM receiver; only the absolute frequency scale differs.

---

## Glossary

- **AM (Amplitude Modulation):** A modulation scheme in which a carrier sinusoid's amplitude is varied in proportion to a baseband audio signal.
- **DSB-LC (Double-Sideband Large-Carrier):** The standard broadcast AM format. The transmitted signal is `s(t) = A_c [1 + m·x(t)] cos(2π f_c t)`, where `A_c` is carrier amplitude, `m` is modulation index, `x(t)` is the normalized baseband signal, and `f_c` is carrier frequency.
- **Carrier:** The high-frequency sinusoid onto which audio is modulated. In this simulation, carriers are synthesized digitally at chosen audio-band frequencies within the 48 000 Hz sample-rate band. These frequencies are not IF values — no mixer stage exists in this prototype.
- **Baseband:** The original audio signal before modulation, occupying 0–2 000 Hz in this prototype.
- **Modulation Index (m):** The ratio of peak audio amplitude to carrier amplitude. Must satisfy `0 < m ≤ 1` for distortion-free envelope detection.
- **Tuning:** In this prototype, tuning means setting `bpfCenterHz` in Receiver_State to the carrier frequency of the target station. There is no local oscillator multiplication; the BPF centre frequency is adjusted directly.
- **Bandpass Filter (BPF):** A filter that passes frequencies within a defined band and attenuates those outside it. Applied directly to the composite RF buffer to select a station by carrier frequency.
- **Envelope Detector:** A demodulator that extracts the instantaneous amplitude (envelope) of a bandpass signal, recovering the baseband audio. Implemented as full-wave rectification followed by a low-pass filter.
- **LPF (Low-Pass Filter):** A filter that passes frequencies below a cutoff and attenuates those above it; used as the second stage of the envelope detector.
- **FFT (Fast Fourier Transform):** An efficient algorithm for computing the discrete Fourier transform; used to produce the frequency-domain spectrum display.
- **SINAD (Signal-to-Noise-and-Distortion Ratio):** The power of the recovered fundamental (1 000 Hz, measured in a narrow bin region around 1 000 Hz) divided by the power of all other components (noise, distortion, and residual carrier leakage) inside the measurement band 20 Hz – 2 500 Hz, expressed in dB.
- **NRE (Normalized Recovery Error):** After delay alignment and a least-squares gain fit with DC removed, `NRE = sqrt( sum((y − g·x_ref)²) / sum((g·x_ref)²) )`, expressed as a percentage, where `y` is the recovered buffer, `x_ref` is the original baseband tone used by the test harness, and `g` is the fitted gain.
- **THD (Total Harmonic Distortion):** The RMS power of harmonic components within baseband (2 000 Hz only, since the baseband ceiling is 2 000 Hz) divided by the RMS power of the fundamental (1 000 Hz), expressed as a percentage. SINAD already captures all other in-band distortion products.
- **Adjacent-Channel Rejection (ACR):** The BPF frequency selectivity, defined as `ACR_dB = 20 · log10( |H(f_desired carrier)| / |H(f_interfering carrier)| )`, where `H` is the steady-state Bandpass_Filter frequency response measured with sinusoid test tones at the two carrier frequencies (amplitude ratio, hence 20 log10). Positive dB means better suppression of the interfering carrier. `H` is the response of the filter configured for the tuning case (the corresponding `bpfCenterHz`).
- **Demodulated Interference Ratio (DIR):** The ratio of desired to interfering baseband tone power in the Envelope_Detector output, defined as `DIR_dB = 10 · log10( P_desired / P_interfering )`, where `P_desired` is the power of the desired station's baseband tone and `P_interfering` is the power of the interfering station's baseband tone, both measured in the same Envelope_Detector output buffer under the Requirement 6 measurement conditions (power ratio, hence 10 log10). Positive dB means better suppression; a negative value means the interferer is stronger than the desired signal. DIR depends on the Envelope_Detector and the measurement floor in addition to the BPF, and is distinct from ACR.
- **Three-level acceptance scheme:** For ACR and DIR, in both tuning cases (tuned to A with B interfering; tuned to B with A interfering): a value ≥ 40 dB meets the design goal; a value ≥ 30 dB is the minimum prototype acceptance (PASS; provisional, to be re-confirmed in Technical Design with measured data); a value ≥ 30 dB and < 40 dB is PASS reported as "design goal not met"; a value < 30 dB is FAIL. The measured value is always reported, signed as defined above, whether or not the goal is met.
- **AudioWorklet:** A Web Audio API mechanism that runs custom DSP code in a dedicated audio-processing thread with sample-accurate scheduling.
- **OfflineAudioContext:** A Web Audio API context that renders audio into a buffer without real-time playback; used here for pre-rendering and offline correctness verification. The sample rate is explicitly set to 48 000 Hz in the constructor.
- **Nyquist Criterion:** A signal sampled at rate `f_s` can represent frequencies up to `f_s / 2`. Every frequency in this prototype must be strictly below this limit.
- **OscillatorNode:** A Web Audio API built-in that synthesizes a periodic waveform at a specified frequency.
- **IIRFilterNode / BiquadFilterNode:** Web Audio API nodes that implement infinite-impulse-response filters, used for the BPF and LPF stages.
- **Python/SciPy Reference:** An offline Python script using NumPy and SciPy that implements the identical DSP pipeline. Its output serves as a secondary validation aid; it is not a blocking requirement for prototype completion.
- **Receiver_State:** The single shared JavaScript/TypeScript object that holds all tuning and filter parameters. Both the spectrum display and the audio output path read from this object; parameters are never duplicated.

---

## Frequency Plan

> **This is a scaled simulation.** Carrier frequencies (8 kHz, 16 kHz) are audio-band proxies chosen to fit within a 48 kHz sample rate. They do not represent real AM broadcast frequencies. The 530–1700 kHz AM band is background reference only and is not a parameter requirement for this prototype or for any later 48 kHz scaled simulation; any such simulation uses a documented scaled frequency plan. The DSP operations (modulation, filtering, envelope detection) are mathematically identical to those in a real receiver; only the absolute frequency scale differs. These values must not be called "IF" unless a mixer stage is actually present.

| Parameter | Value | Notes |
|-----------|-------|-------|
| Sample rate | 48 000 Hz | Explicitly set in OfflineAudioContext constructor |
| Nyquist limit | 24 000 Hz | Hard upper bound |
| Baseband audio bandwidth | 0–2 000 Hz | Narrower than real AM; reduces occupied BW; keeps all sidebands well below Nyquist |
| Station A carrier | 8 000 Hz | Target station |
| Station B carrier | 16 000 Hz | Adjacent station; 8 000 Hz spacing |
| Channel spacing | 8 000 Hz | Scaled AM channel grid for this simulation |
| Occupied bandwidth per channel | 4 000 Hz (±2 000 Hz sidebands) | |
| Station A upper sideband | 10 000 Hz | Well below Nyquist |
| Station B upper sideband | 18 000 Hz | 6 000 Hz margin below Nyquist |
| BPF passband (tuned to A) | 8 000 ± 2 500 Hz (5 kHz wide) | Covers ±2 000 Hz sidebands + 500 Hz guard |
| ACR (BPF selectivity), `20·log10(\|H(desired)\| / \|H(interferer)\|)` | Design goal ≥ 40 dB; minimum prototype acceptance ≥ 30 dB (provisional), in both tuning cases | Positive dB = better suppression; must be measured and reported, not assumed; re-confirm in Technical Design |
| DIR (demodulated audio), `10·log10(P_desired / P_interfering)` | Design goal ≥ 40 dB; minimum prototype acceptance ≥ 30 dB (provisional), in both tuning cases | Positive dB = better suppression; measured in demodulated audio; distinct from ACR |
| Modulation index | 0.80 | 20% headroom below over-modulation |
| Baseband test tone — Station A | 1 000 Hz | Sidebands at 7 000 and 9 000 Hz |
| Baseband test tone — Station B | 1 400 Hz | Sidebands at 14 600 and 17 400 Hz |

### Sample Rate Handling

**OfflineAudioContext:** The constructor call must include `sampleRate: 48000` explicitly. The 48 000 Hz value is set by the prototype, not assumed from browser defaults.

**Live AudioContext (playback):** Read `audioContext.sampleRate` after construction; the live context sample rate must not be assumed. The recovered signal stays an `AudioBuffer` with `sampleRate` 48 000 Hz, and that property is neither relabelled nor altered. An `AudioBufferSourceNode` plays the buffer, and the Web Audio API converts it to the live context sample rate natively. The prototype does not implement its own resampler by default. All quality metrics are computed on the 48 kHz offline-rendered buffers, never on playback output.

### OfflineAudioContext vs AudioWorklet

| Criterion | AudioWorklet | OfflineAudioContext |
|---|---|---|
| Execution model | Real-time thread, 128-sample block callbacks | `startRendering()` returns a Promise that resolves to an `AudioBuffer`; rendering runs faster than real time with no real-time deadline |
| Latency | Low (suitable for interactive knobs later) | No real-time latency constraint; results are available only after the Promise resolves |
| Correctness verification | Harder: must snapshot buffers mid-stream | Easy: after the Promise resolves, run FFT/SINAD/NRE checks directly on the resulting `AudioBuffer` |
| Error tolerance | Timing jitter can mask numerical bugs | No real-time scheduling jitter; repeated renders of the same graph with the same parameters are expected to be reproducible (to be verified) |
| Prototype fit | Candidate for later milestones only if measurement shows it is needed for continuous tuning | Ideal for Milestone 1 (correctness validation) |

**Decision: OfflineAudioContext for the first prototype.** The prototype's primary goal is mathematical correctness, not interactive real-time response. `OfflineAudioContext` renders a fixed-length buffer whose Promise resolves to an `AudioBuffer` that can then be inspected sample-by-sample, FFT-verified, and SINAD/NRE-measured before that buffer is played to the speakers. A later milestone SHALL first measure continuous-tuning latency, audio continuity across parameter changes, and processing cost, and only then decide whether `AudioWorklet` is needed; it is a candidate, not a pre-selected required technology.

---

## Requirements

### Requirement 1: Signal Synthesis

**User Story:** As a prototype developer, I want two independently modulated DSB-LC AM signals synthesised in the browser, so that I can verify the AM pipeline against signals with known, ground-truth parameters.

#### Acceptance Criteria

1. THE Signal_Synthesizer SHALL generate Station A as a DSB-LC AM signal with carrier frequency 8 000 Hz, modulation index 0.80, and a baseband audio tone at 1 000 Hz, at sample rate 48 000 Hz.
2. THE Signal_Synthesizer SHALL generate Station B as a DSB-LC AM signal with carrier frequency 16 000 Hz, modulation index 0.80, and a baseband audio tone at 1 400 Hz, at sample rate 48 000 Hz.
3. THE Signal_Synthesizer SHALL produce both signals as `Float32Array` buffers rendered via `OfflineAudioContext` constructed with `sampleRate: 48000`.
4. WHEN a signal buffer is rendered, THE Signal_Synthesizer SHALL produce at least 1 second (48 000 samples) of output.
5. THE Signal_Synthesizer SHALL combine Station A and Station B by summing their buffers into a single composite RF buffer before passing it to the receiver chain.
6. IF the modulation index parameter `m` is set to a value greater than 1.0, THEN THE Signal_Synthesizer SHALL reject the value and throw a configuration error.

---

### Requirement 2: Carrier and Sideband Verification (Core Test 1)

**User Story:** As a prototype developer, I want to verify that the synthesised signal contains carrier and sideband components at exactly the frequencies the frequency plan prescribes, so that I can confirm signal synthesis is mathematically correct before testing the receiver chain.

#### Acceptance Criteria

1. THE Spectrum_Verifier SHALL compute an FFT of the composite RF buffer using a window length of at least 8 192 samples, yielding a frequency resolution of at most 5.86 Hz at 48 000 Hz sample rate.
2. WHEN the FFT of the composite RF buffer is computed, THE Spectrum_Verifier SHALL detect a peak within ±10 Hz of 8 000 Hz (Station A carrier).
3. WHEN the FFT of the composite RF buffer is computed, THE Spectrum_Verifier SHALL detect peaks within ±10 Hz of 7 000 Hz and 9 000 Hz (Station A lower and upper sidebands for a 1 000 Hz tone).
4. WHEN the FFT of the composite RF buffer is computed, THE Spectrum_Verifier SHALL detect a peak within ±10 Hz of 16 000 Hz (Station B carrier).
5. WHEN the FFT of the composite RF buffer is computed, THE Spectrum_Verifier SHALL detect peaks within ±10 Hz of 14 600 Hz and 17 400 Hz (Station B lower and upper sidebands for a 1 400 Hz tone).
6. THE Spectrum_Verifier SHALL report a PASS result only when all five peak checks in criteria 2–5 succeed.

---

### Requirement 3: Bandpass Filter (Channel Selection and Tuning)

**User Story:** As a prototype developer, I want a tunable bandpass filter applied directly to the composite RF buffer, so that the selected station's carrier and sidebands pass through while the adjacent station is suppressed, without requiring a mixer or local oscillator stage.

#### Acceptance Criteria

1. THE Receiver SHALL maintain a Receiver_State object that holds at minimum: `bpfCenterHz` (Hz), `bpfBandwidthHz` (Hz), and `outputGain` (linear scale).
2. THE Receiver SHALL apply the Bandpass_Filter directly to the composite RF buffer; no local oscillator multiplication or mixing stage SHALL be present in this prototype.
3. WHEN `bpfCenterHz` is set to 8 000 Hz (tuned to Station A), THE Bandpass_Filter SHALL pass the Station A carrier and its sidebands (7 000–9 000 Hz) and suppress the Station B carrier at 16 000 Hz.
4. WHEN `bpfCenterHz` is set to 16 000 Hz (tuned to Station B), THE Bandpass_Filter SHALL pass the Station B carrier and its sidebands (14 600–17 400 Hz) and suppress the Station A carrier at 8 000 Hz.
5. THE Receiver_State object SHALL be the single authoritative source for `bpfCenterHz` and all filter parameters; no second copy of these values SHALL exist elsewhere in the prototype codebase.
6. IF `bpfCenterHz` is set to a value less than 0 Hz or greater than 24 000 Hz, THEN THE Receiver SHALL reject the value and throw a range error.

---

### Requirement 4: Bandpass Filter Implementation

**User Story:** As a prototype developer, I want the bandpass filter implemented using Web Audio API primitives, so that channel selectivity is achieved with the minimum viable implementation, with a clear fallback path if the initial approach cannot meet the rejection target.

#### Acceptance Criteria

1. THE Bandpass_Filter SHALL first be attempted using Web Audio API `BiquadFilterNode` or a cascade of `BiquadFilterNode` / `IIRFilterNode` sections computed from the Receiver_State `bpfCenterHz` and `bpfBandwidthHz` parameters.
2. THE Bandpass_Filter SHALL have a −3 dB passband close to the planned 8 000 ± 2 500 Hz (5 000 Hz wide, covering 5 500–10 500 Hz) when tuned to Station A; because cascading sections narrows the passband, the cascade design SHALL keep the measured −3 dB passband close to this plan.
3. THE Quality_Verifier SHALL measure and report the Bandpass_Filter −3 dB passband width and passband ripple.
4. THE Selectivity_Verifier SHALL measure ACR on the Bandpass_Filter output using steady-state sinusoid test tones, with transients excluded per Requirement 6 measurement condition MC-1, where `H` is the response of the filter configured for the respective tuning case, as: when tuned to Station A (`bpfCenterHz` = 8 000 Hz), ACR = 20 · log10( |H(8 000 Hz)| / |H(16 000 Hz)| ); when tuned to Station B (`bpfCenterHz` = 16 000 Hz), ACR = 20 · log10( |H(16 000 Hz)| / |H(8 000 Hz)| ).
5. THE Selectivity_Verifier SHALL report a PASS result for BPF selectivity only when the measured ACR is at least 30 dB (provisional minimum prototype acceptance) in both tuning cases, and SHALL report FAIL when the ACR in either tuning case is below 30 dB.
6. WHEN the measured ACR in a tuning case is at least 30 dB and below 40 dB, THE Selectivity_Verifier SHALL report "design goal not met" for that case without reporting a failure.
7. THE Selectivity_Verifier SHALL report the measured ACR values, signed as defined in the Glossary, in the test output regardless of whether the 40 dB design goal is met.
8. IF a BiquadFilterNode cascade cannot reach the 40 dB design goal, THEN the design phase SHALL evaluate alternative filter implementations, which may include FIR filters via AudioWorklet.
9. WHEN filter coefficients are recomputed after a Receiver_State parameter change, THE Bandpass_Filter SHALL apply the new coefficients on the next processed buffer without introducing discontinuities greater than the signal's peak amplitude.

---

### Requirement 5: Envelope Detector (AM Demodulation)

**User Story:** As a prototype developer, I want a mathematically correct envelope detector, so that the recovered audio is the original baseband signal derived from the signal's amplitude envelope rather than from any other source.

#### Acceptance Criteria

1. THE Envelope_Detector SHALL demodulate the filtered buffer by: (a) full-wave rectification (absolute value), (b) low-pass filtering with cutoff 2 500 Hz, (c) DC blocking with high-pass filter cutoff ≤ 20 Hz, and (d) output gain normalisation to −3 dBFS peak.
2. THE Envelope_Detector SHALL NOT mix, crossfade, or volume-blend the original baseband audio buffers to produce its output; all demodulated audio SHALL be derived exclusively from the Bandpass_Filter output buffer.
3. THE Envelope_Detector SHALL NOT modify or read any audio buffer other than the filtered buffer output by the Bandpass_Filter.
4. WHEN the Envelope_Detector processes a noiseless single-tone AM signal (Station A, m = 0.80, 1 000 Hz tone), THE Envelope_Detector SHALL produce an output buffer in which the dominant frequency component is 1 000 Hz, verifiable by FFT peak detection.

---

### Requirement 6: Audio Recovery Quality (Core Test 2)

**User Story:** As a prototype developer, I want the recovered audio quality to be measured under ideal (noiseless) conditions, so that I can confirm the demodulation chain introduces minimal distortion.

#### Acceptance Criteria

**Measurement Conditions (MC)** — apply to Requirements 4, 6, and 7:

- **MC-1 (transient exclusion):** THE Quality_Verifier SHALL discard the first 100 ms of every filtered or demodulated buffer (filter settling) and analyse a steady-state window of 0.5 s (24 000 samples, an integer number of cycles of both test tones). THE render length SHALL be at least 0.6 s; the render length of at least 1 s required by Requirement 1 is retained.
- **MC-2 (delay):** THE Quality_Verifier SHALL estimate the end-to-end delay by cross-correlation against `x_ref` over a lag range of ±5 ms, report the estimated delay in ms, and compensate for it before computing NRE.
- **MC-3 (amplitude correction):** BECAUSE Requirement 5 normalises output to −3 dBFS peak, THE Quality_Verifier SHALL compute all quality metrics as gain-invariant: NRE uses the fitted gain `g`, and SINAD and THD are ratios.
- **MC-4 (spectral analysis):** THE Quality_Verifier SHALL analyse the window either with a window function and a stated equivalent-noise-bandwidth correction, or with coherent (integer-cycle) rectangular analysis; the design phase SHALL select one and document it.

#### Acceptance Criteria

1. THE Quality_Verifier SHALL compute the SINAD of the Envelope_Detector output for a noiseless Station A signal (m = 0.80, 1 000 Hz tone) as the power of the recovered fundamental (narrow bin region around 1 000 Hz) divided by the power of all other components in the measurement band 20 Hz – 2 500 Hz, expressed in dB.
2. THE Quality_Verifier SHALL compute the NRE of the Envelope_Detector output for the same condition, where `x_ref` is the original 1 000 Hz baseband tone held by the test harness, after delay alignment and a least-squares gain fit with DC removed, expressed as a percentage.
3. THE Envelope_Detector SHALL NOT read `x_ref`; only the test harness SHALL read `x_ref`.
4. THE Quality_Verifier SHALL compute the THD of the Envelope_Detector output for the same condition, defined as the RMS power of the harmonic at 2 000 Hz (the only harmonic of 1 000 Hz within the 0–2 000 Hz baseband) divided by the RMS power of the fundamental (1 000 Hz), expressed as a percentage.
5. WHEN the prototype runs under noiseless conditions, THE Quality_Verifier SHALL report a SINAD of at least 30 dB (provisional threshold, to be re-confirmed with measured data in Technical Design).
6. WHEN the prototype runs under noiseless conditions, THE Quality_Verifier SHALL report an NRE of at most 5% (provisional threshold, to be re-confirmed with measured data in Technical Design).
7. WHEN the prototype runs under noiseless conditions, THE Quality_Verifier SHALL report a THD of at most 5% (provisional threshold, to be re-confirmed with measured data in Technical Design).
8. THE Quality_Verifier SHALL log SINAD, NRE, THD, and the estimated delay in ms to the browser console in a structured format for comparison against the Python/SciPy reference implementation.

---

### Requirement 7: Adjacent-Channel Rejection (Core Test 3)

**User Story:** As a prototype developer, I want to demonstrate that the receiver rejects the adjacent station, so that I can confirm the bandpass filter provides real selectivity rather than incidental separation.

#### Acceptance Criteria

1. THE Selectivity_Verifier SHALL measure the power of the Station B baseband tone (1 400 Hz) in the Envelope_Detector output buffer when the receiver is tuned to Station A (`bpfCenterHz` = 8 000 Hz), using the steady-state window defined in Requirement 6 MC-1 and MC-4.
2. THE Selectivity_Verifier SHALL measure the power of the Station A baseband tone (1 000 Hz) in the same Envelope_Detector output buffer.
3. THE Selectivity_Verifier SHALL compute the DIR for the tuned-to-A case as DIR = 10 · log10( P(1 000 Hz tone) / P(1 400 Hz tone) ), where both powers are measured in the same Envelope_Detector output buffer.
4. THE Selectivity_Verifier SHALL repeat the measurement with the receiver tuned to Station B (`bpfCenterHz` = 16 000 Hz) and compute DIR = 10 · log10( P(1 400 Hz tone) / P(1 000 Hz tone) ), where both powers are measured in the same Envelope_Detector output buffer.
5. THE Selectivity_Verifier SHALL report a PASS result only when the DIR is at least 30 dB (provisional minimum prototype acceptance, to be re-confirmed in Technical Design) in both tuning cases, and SHALL report FAIL when the DIR in either tuning case is below 30 dB.
6. WHEN the DIR in a tuning case is at least 30 dB and below 40 dB, THE Selectivity_Verifier SHALL report "design goal not met" for that case without reporting a failure.
7. THE Selectivity_Verifier SHALL report the measured DIR values, signed as defined in the Glossary (a negative value means the interferer is stronger than the desired signal), in the test output regardless of whether the 40 dB design goal is met.
8. THE Selectivity_Verifier SHALL report the DIR and the Requirement 4 ACR side by side, because the DIR (demodulated audio) is a different quantity from ACR (filter selectivity); the DIR also depends on the Envelope_Detector and the measurement floor.

---

### Requirement 8: FFT Spectrum Display

**User Story:** As a prototype developer, I want an FFT spectrum rendered on a Canvas 2D element after each render, so that I can visually confirm carrier and sideband positions without running automated tests.

#### Acceptance Criteria

1. THE Spectrum_Display SHALL render the magnitude spectrum of the pre-rendered composite RF buffer on an HTML `<canvas>` element using the Canvas 2D API.
2. THE Spectrum_Display SHALL compute the FFT using a window function (Hann or Blackman) applied to the buffer before transformation to reduce spectral leakage.
3. THE Spectrum_Display SHALL display frequency on the horizontal axis from 0 Hz to 24 000 Hz, with labeled tick marks at 0, 4 000, 8 000, 12 000, 16 000, and 20 000 Hz.
4. THE Spectrum_Display SHALL display magnitude on the vertical axis in dBFS, with a range of at least −80 dBFS to 0 dBFS.
5. WHEN the user triggers a new render and the render Promise has resolved, THE Spectrum_Display SHALL update to reflect the newly rendered composite RF buffer and the current BPF passband boundaries derived from Receiver_State.
6. THE Spectrum_Display SHALL overlay a visual indicator (line or shaded region) showing the current BPF passband boundaries derived from Receiver_State.
7. THE Spectrum_Display SHALL read its parameters exclusively from Receiver_State; it SHALL NOT maintain a separate copy of tuning or filter state.

---

### Requirement 9: Playback

**User Story:** As a prototype developer, I want the demodulated audio to play through the browser's default audio output, so that I can verify by ear that the recovered voice is intelligible and free of obvious artefacts.

#### Acceptance Criteria

1. THE Audio_Player SHALL keep the recovered signal as an `AudioBuffer` with `sampleRate` 48 000 Hz (the `OfflineAudioContext` output, constructed with `sampleRate: 48000`) and SHALL NOT relabel or alter `AudioBuffer.sampleRate`.
2. THE Audio_Player SHALL play the recovered `AudioBuffer` through an `AudioBufferSourceNode` in the live `AudioContext`, relying on the Web Audio API to convert the buffer to the context sample rate natively.
3. THE Audio_Player SHALL NOT implement its own resampler by default.
4. WHEN playback begins, THE Audio_Player SHALL read and log both `audioBuffer.sampleRate` and `audioContext.sampleRate` for diagnosis.
5. WHERE listening or measurement shows a concrete problem with native sample-rate conversion, THE design phase MAY allow custom resampling, and SHALL document the need and the method.
6. THE Pipeline SHALL compute all quality metrics of Requirements 2, 4, 6, and 7 on the 48 kHz offline-rendered buffers, never on playback output.
7. WHEN playback completes, THE Audio_Player SHALL log the playback duration in milliseconds to the browser console.
8. IF the `AudioContext` is in a suspended state due to browser autoplay policy, THEN THE Audio_Player SHALL resume the context in response to a user gesture (button click) before beginning playback.
9. THE Technical Design SHALL plan at least one short speech clip demodulation listening test, so that the prototype is not validated by single tones alone; the clip is prototype test material only and adds no game voice-acting feature or story audio.
10. THE Technical Design SHALL state how the speech clip is band-limited to the 0–2 000 Hz baseband and peak-normalised so that modulation index m = 0.80 holds before modulation, SHALL choose the clip length (a few seconds), and SHALL document that the 2 000 Hz limit reduces speech fidelity as a known consequence of the scaled frequency plan, not a defect.
11. THE Technical Design SHALL record the source of the speech clip, which SHALL be self-recorded, synthesised, or otherwise licence-clear.
12. WHEN the speech listening test is run, THE Pipeline SHALL process the clip through synthesis, Bandpass_Filter, Envelope_Detector, and playback with the interfering station present, and a listener result (intelligible or not intelligible, plus notes) SHALL be recorded.
13. THE Pipeline SHALL set the render length for the speech listening test to at least the clip duration plus the 100 ms transient exclusion of Requirement 6 MC-1.
14. THE speech listening test SHALL be a qualitative check only; the formal pass/fail criteria remain the single-tone measurements of Requirements 2, 4, 6, and 7.

---

### Requirement 10: Pipeline Stage Compatibility

**User Story:** As a prototype developer, I want all DSP stages connected in a mathematically compatible way, so that no stage receives input that violates its numerical preconditions.

#### Acceptance Criteria

1. THE Pipeline SHALL pass signals between stages as `Float32Array` buffers at 48 000 Hz; no processing stage SHALL accept or produce a buffer at a different sample rate. The playback stage is the exception: it relies on native `AudioBufferSourceNode` sample-rate conversion (Requirement 9).
2. THE Pipeline SHALL ensure that the Signal_Synthesizer output feeds the Bandpass_Filter directly, the Bandpass_Filter output feeds the Envelope_Detector, and the Envelope_Detector output feeds the Audio_Player; no stage SHALL be bypassed or reordered.
3. THE Pipeline SHALL make the full composite RF buffer (before any filtering) available to the Spectrum_Display.
4. IF any stage produces a buffer containing NaN or Infinity values, THEN THE Pipeline SHALL throw a runtime error identifying the offending stage before passing the buffer downstream.
5. THE Pipeline SHALL treat `OfflineAudioContext.startRendering()` as asynchronous: it returns a Promise that resolves to an `AudioBuffer`, and the result is available only after the Promise resolves.
6. THE Pipeline SHALL start downstream stages (verification, Spectrum_Display update, and playback) only after the Promise of the preceding render has resolved.
7. WHERE more than one render is needed (for example synthesis and receiver chain), THE Pipeline SHALL await each render in order.
8. IF a render Promise is rejected, THEN THE Pipeline SHALL surface an error naming the stage whose render failed.
9. WHEN the same graph is rendered repeatedly with the same parameters, THE Quality_Verifier SHALL compare the rendered buffers to verify the expectation that renders are reproducible, and SHALL report the result.

---

### Requirement 11: Python/SciPy Reference Implementation

**User Story:** As a prototype developer, I want an equivalent Python/SciPy reference pipeline available as a secondary validation tool, so that I have a ground truth for DSP correctness questions that cannot be resolved by browser-side inspection alone.

> **Note:** This requirement is non-blocking. The absence of the Python reference SHALL NOT prevent completion of Requirements 1–10.

#### Acceptance Criteria

1. THE Python_Reference SHOULD implement the identical signal chain as the browser prototype: DSB-LC synthesis for Station A and Station B, bandpass filtering, and envelope detection, all at 48 000 Hz.
2. THE Python_Reference SHOULD accept carrier frequency, modulation index, baseband tone frequency, and BPF centre frequency as command-line parameters.
3. WHEN given the same parameters as the browser prototype, THE Python_Reference SHOULD produce SINAD within 1 dB, and NRE and THD within 1 percentage point, of the values reported by the browser Quality_Verifier.
4. THE Python_Reference SHALL NOT be bundled, imported, or executed as part of the browser build; it SHALL exist exclusively as an offline test script.
5. THE Python_Reference SHOULD output its SINAD, NRE, and THD results as JSON to stdout for automated comparison scripts.
