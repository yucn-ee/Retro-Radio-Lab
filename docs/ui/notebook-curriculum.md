# Granddad’s Notebook — P1 curriculum

Base: `codex/p1-receiver-integration` at `8ecf430`. All eleven page IDs and their reading order are unchanged. Open `/game.html`, enter Service Bench, then use **Notebook → Engineering notes → Contents** on desktop. On narrow screens use **Notebook** and the topic picker. Every topic has an everyday explanation, two teaching diagrams, Granddad’s note, Try It Yourself, and an optional technical sticky note. Formulas and reference reading never count toward task completion.

The spread, single-page layout, paper artwork slots, page-turn animation and photo entry remain the same. Every lesson’s sticky note has **The Mathematics**, symbol definitions, **In This Radio**, and **Further Reading**. References carry **Modern references added in 2026**. They open a separate tab with `noopener noreferrer`, leaving notebook position and receiver settings intact.

## Lessons

| Page ID | Teaching diagrams | Practice and advanced topic | References below |
| --- | --- | --- | --- |
| `receiver-architecture` | RC signal chain; playback gain | Follow measurement taps; discrete filter equation and sample rate | 3, 7 |
| `using-the-service-analyzer` | Measurement views; frozen trace | COMPARE/HOLD, units and publication tags; DFT/bin spacing | 3, 7 |
| `signal-and-noise` | Mixed sources; conceptual spectrum | Separate level, SNR and interference; power ratios and dBFS | 2, 7 |
| `frequency-tuning` | Listening window; dial landmarks | 1 kHz controls, off-band guard; piecewise dial-to-scaled mapping | 3, 6 |
| `carrier-and-sidebands` | AM/envelopes; carrier and sidebands | Compare time/frequency views; AM expansion and modulation depth | 1, 6 |
| `rf-filtering` | Passband; nominal widths | WIDE/MED/NARROW, effective edges; bandwidth and transfer gain | 3, 4 |
| `bandwidth-and-sound-quality` | Clipped sidebands; joint requirements | Task C rejection/fidelity trade-off; AM bandwidth and 1700/1000 ratio | 1, 4 |
| `envelope-detection` | RF/envelope; diode–RC circuit | Task D raw/post-chain traces; exact peak/decay recurrence | 6, 8 |
| `rc-time-constant` | Discharge curves; logarithmic travel | Adjust Tau; RC decay, knob mapping and D metrics | 7, 8 |
| `audio-low-pass-filtering` | Low-pass shape; audio chain | Task E pre/post comparison; hiss reduction and voice loss | 3, 4, 5 |
| `engineers-reference` | Unit scales; confirmation sequence | Units, fresh evidence, playback gain; retained recording photograph | 2, 3, 7 |

## P1 facts used

Checked against `state.ts`, `tuningMapper.ts`, `rfFilter.ts`, `rcDetector.ts`, `taskEvaluators.ts`, `taskMonitor.ts`, the receiver render chain, and `integration-contract.md` at the base commit.

- Dial: 600–1600 kHz, 1 kHz steps. The direct band-pass design has no mixer. Simulation sample rate is 48000 Hz.
- Mapping is local to two windows: 1075–1084 uses `8000 + 400 × (dial − 1080)` Hz; 1086–1095 uses `16000 + 400 × (dial − 1090)` Hz. The 1085 guard is off-band. RF plots use scaled Hz/kHz; these are distinct from dial kHz and post-detector audio Hz.
- Nominal RF widths: WIDE 14000, MED 5000, NARROW 3000 scaled Hz. Effective width shrinks where necessary to keep edges within 500–23500 Hz. For 1080/MED, the edges are 5500 and 10500 scaled Hz. Filter gain in dB is distinct from signal magnitude in dBFS.
- Fixed antenna policy; there is no antenna adjustment exercise or Task A. The signal/noise lesson describes the fixed receiver’s sources.
- RC: 20–2000 µs, logarithmic UI travel, midpoint 200 µs. The peak detector decays by `exp(-1/(fs × tau))` before comparing the RF sample. Its following fixed filters are a fourth-order 2500 Hz low-pass and second-order 20 Hz high-pass.
- The separate calibration signal uses an 8000 Hz carrier, 1200 Hz modulation and depth 0.6. The original Carrier and Sidebands sketch keeps its 1 kHz example, normalized amplitude and depth 0.6; the lesson explicitly distinguishes it from the calibration signal and regular stations’ depth 0.8.
- Audio LPF: digital eighth order, 1200–6000 audio Hz; the UI uses 100 Hz steps. Hiss is injected before normalization and the Audio LPF. Volume is playback gain from 0 to 1.
- Task B uses level loss and fidelity change against perfect tuning at the same RF width. Task C uses DIR ≥30 dB and fidelity1700 ≥−3 dB. Task D uses post-chain error ≤0.08, efficiency ≥0.708 and speech safety error ≤0.10/efficiency ≥0.708. Task E uses hiss reduction ≥20 dB, voice loss ≤3 dB at 1000 and 1700 Hz, and speech safety with LPF included. These are explanations of the existing evaluators, not notebook gates.
- Two valid renders confirm an eligible result. A held picture is not a new measurement. Stale or unavailable results cannot substitute for valid evidence.

## Illustrative and measured

Every notebook SVG says **Illustrative**. Waveforms, spectra, exponential decays, circuits and blocks are teaching drawings, independent of Receiver Core. The single-tone carrier sample is analytic. Other sketches express relative shapes and omit numeric axes where no calibrated quantity is intended. The low-pass formula is explicitly an **analog Butterworth guide**; it does not claim to reproduce the actual digital response. The Service Analyzer is the place to inspect the receiver’s **Measured** traces and the Core’s own tagged reference envelope.

`notebook-pages.ts` stores typed lesson data and the reference catalogue. `notebook-diagrams.ts` draws the other ten lessons, while `notebook-carrier.ts` retains the example. `notebook-math.ts` lazily renders LaTeX using the existing KaTeX dependency and accessible MathML. No DSP samples, evaluations or state updates are generated by the notebook.

## Individually checked external references

Each URL returned HTTP 200 and its page title matched the cited topic on 2026-11-29. MathWorks function documentation provides definitions and usage examples; the linked MIT courses provide the broader signal/circuit foundations. Modern references are supplementary teaching material, not a claim that the 1978 notebook used MATLAB or the exact RRL implementation.

1. [MathWorks — Amplitude modulation (`ammod`)](https://www.mathworks.com/help/comm/ref/ammod.html)
2. [MathWorks — Signal-to-noise ratio (`snr`)](https://www.mathworks.com/help/signal/ref/snr.html)
3. [MathWorks — Digital filter frequency response (`freqz`)](https://www.mathworks.com/help/signal/ref/freqz.html)
4. [MathWorks — Butterworth filter design (`butter`)](https://www.mathworks.com/help/signal/ref/butter.html)
5. [MathWorks — Low-pass filtering (`lowpass`)](https://www.mathworks.com/help/signal/ref/lowpass.html)
6. [MIT OpenCourseWare — Lecture 13: Continuous-Time Modulation](https://ocw.mit.edu/courses/res-6-007-signals-and-systems-spring-2011/resources/lecture-13-continuous-time-modulation/)
7. [MIT OpenCourseWare — 6.003 Signals and Systems](https://ocw.mit.edu/courses/6-003-signals-and-systems-fall-2011/)
8. [MIT OpenCourseWare — 6.002 Circuits and Electronics](https://ocw.mit.edu/courses/6-002-circuits-and-electronics-spring-2007/)

## Verification

- `npm run typecheck`: passed.
- `npm test`: 67 files / 750 tests passed; one existing opt-in Task D measurement test skipped by its `RRL_MEASURE_13_4` guard.
- `npm run build`: passed, including `game.html`, `service-bench.html` and the lazy KaTeX chunk.
- Chromium: all eleven topics and their technical notes checked at 1920×1080, 1366×768, 768×1024, 390×844 and 320×700. Checked the diagram pairs, displayed formulas and symbols, reference security attributes, photograph return, absence of horizontal overflow and retained receiver settings. Phone screenshots include the full scrollable page.
- Actual mouse/touch-emulation clicks, native topic controls, keyboard arrows and Escape checked. All ten adjacent turns, rapid-click protection and Reduced Motion checked on desktop and phone layouts. One page event per committed topic was observed through a Game Host test subscriber; opening a sticky note or a reference emitted no additional notebook progress event. ReceiverState and task-result object identities were unchanged during this reading test.
- A reference was opened through an actual browser click into a separate tab; returning retained the notebook topic and sticky scroll position.
- These are Chromium checks with emulated mobile input. Physical iOS/Android devices and subjective listening were not tested in this curriculum change.
