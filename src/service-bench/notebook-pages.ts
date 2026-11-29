export const notebookReferences = {
  modulation: { title: "MathWorks · Amplitude modulation", url: "https://www.mathworks.com/help/comm/ref/ammod.html" },
  snr: { title: "MathWorks · Signal-to-noise ratio", url: "https://www.mathworks.com/help/signal/ref/snr.html" },
  response: { title: "MathWorks · Digital filter frequency response", url: "https://www.mathworks.com/help/signal/ref/freqz.html" },
  butterworth: { title: "MathWorks · Butterworth filter design", url: "https://www.mathworks.com/help/signal/ref/butter.html" },
  lowpass: { title: "MathWorks · Low-pass filtering", url: "https://www.mathworks.com/help/signal/ref/lowpass.html" },
  modulationLecture: { title: "MIT OpenCourseWare · Continuous-Time Modulation", url: "https://ocw.mit.edu/courses/res-6-007-signals-and-systems-spring-2011/resources/lecture-13-continuous-time-modulation/" },
  signals: { title: "MIT OpenCourseWare · Signals and Systems", url: "https://ocw.mit.edu/courses/6-003-signals-and-systems-fall-2011/" },
  circuits: { title: "MIT OpenCourseWare · Circuits and Electronics", url: "https://ocw.mit.edu/courses/6-002-circuits-and-electronics-spring-2007/" },
} as const;

export interface NotebookLesson {
  readonly id: string;
  readonly title: string;
  readonly principle: string;
  readonly tip: string;
  readonly note: string;
  readonly mathematics: readonly string[];
  readonly symbols: readonly { tex: string; meaning: string }[];
  readonly inRadio: string;
  readonly references: readonly (keyof typeof notebookReferences)[];
}

export const notebookPages = [
  {
    id: "receiver-architecture",
    title: "Receiver Architecture",
    principle: "A crowded room makes more sense when you follow one voice at a time. The radio first chooses a band, recovers the changing outline of the signal, then softens the remaining hiss.",
    note: "Follow the wire from left to right. Each stage has a job.",
    tip: "Start with RF Spectrum. Follow the same signal through AM Waveform, Detector Output and Audio Output. In the Engineering menu, D and E select the service signal for calibration.",
    mathematics: [
      String.raw`\begin{aligned}y[n]&=\sum_{k=0}^{N_b}b_k x[n-k]\\&\quad-\sum_{k=1}^{N_a}a_k y[n-k]\end{aligned}`,
      String.raw`T_s=1/f_s,\qquad f_s=48000\,\mathrm{Hz}`,
    ],
    symbols: [
      { tex: String.raw`x[n],y[n]`, meaning: "Input and output samples. The integer n counts samples." },
      { tex: String.raw`a_k,b_k`, meaning: "Filter coefficients, with a₀ normalized to 1." },
      { tex: String.raw`T_s,f_s`, meaning: "Sample interval in seconds and sample rate in hertz." },
    ],
    inRadio: "The receiver uses a direct band-pass, with no mixer or local oscillator. In RC mode the order is RF filter → RC detector → fixed 2500 Hz low-pass and 20 Hz high-pass → hiss and normalization → adjustable Audio LPF. Volume is applied later, during playback.",
    references: ["signals", "response"],
  },
  {
    id: "using-the-service-analyzer",
    title: "Using the Service Analyzer",
    principle: "Think of the analyzer as a magnifying glass for electricity. Each view looks at a different part of the same signal. Compare lays a reference beside it. Hold keeps a reading still while the radio continues.",
    note: "A still trace is useful. Just remember when you took it.",
    tip: "In RF Spectrum, switch on Compare to reveal RF in. Press Hold, change tuning, then release Hold to see the new reading. Try Audio Spectrum in an RC measurement context.",
    mathematics: [
      String.raw`X[k]=\sum_{n=0}^{N-1}x[n]e^{-j2\pi kn/N}`,
      String.raw`f_k=kf_s/N,\qquad \Delta f=f_s/N`,
    ],
    symbols: [
      { tex: String.raw`X[k]`, meaning: "A complex frequency bin. Its magnitude describes a frequency component." },
      { tex: String.raw`N,n,k`, meaning: "Transform length, sample index and frequency-bin index." },
      { tex: String.raw`f_s,\Delta f`, meaning: "Sample rate and frequency-bin spacing, in hertz." },
    ],
    inRadio: "Station search is Illustrative. Receiver traces are Measured from an offline render of a committed state. RF plots use scaled simulation kHz. Audio Spectrum uses audio kHz. Signal spectra are dBFS, while filter gain is dB. HOLD freezes the displayed publication; task confirmation uses fresh renders.",
    references: ["signals", "response"],
  },
  {
    id: "signal-and-noise",
    title: "Signal and Noise",
    principle: "A voice can be loud and still be hard to hear. Hiss hides small details, and a nearby whistle can drown out whole syllables. Compare the wanted signal with what is getting in its way.",
    note: "Turning up the volume turns up the trouble too.",
    tip: "Tune near the station and compare RF in with RF out. Listen to WIDE and MED. The task results report interference separately from the noise. Lowering playback volume will not improve those measurements.",
    mathematics: [
      String.raw`\mathrm{SNR}_{\mathrm{dB}}=10\log_{10}(P_s/P_n)`,
      String.raw`\mathrm{DIR}_{\mathrm{dB}}=10\log_{10}(P_d/P_i)`,
      String.raw`L_{\mathrm{dBFS}}=20\log_{10}(A/A_{\mathrm{FS}})`,
    ],
    symbols: [
      { tex: String.raw`P_s,P_n`, meaning: "Signal power and noise power over the measurement window." },
      { tex: String.raw`P_d,P_i`, meaning: "Desired and interfering tone powers used for the interference ratio." },
      { tex: String.raw`A,A_{\mathrm{FS}}`, meaning: "Signal amplitude and full-scale amplitude in the spectrum convention." },
    ],
    inRadio: "The MVP keeps antenna gain fixed for both stations. SNR is measured from separate target and noise branches. DIR compares the desired demodulated tone with the neighbor. Task C needs adequate interference rejection and voice fidelity. Strong signal alone does not establish either.",
    references: ["snr", "signals"],
  },
  {
    id: "frequency-tuning",
    title: "Frequency Tuning",
    principle: "Tuning moves the radio’s listening window. Bring it over the station and the carrier and its sidebands can pass together. The numbers on the old dial and the analyzer use two related scales.",
    note: "Find the voice, then look at what the window lets through.",
    tip: "Choose Task B and sweep slowly. Use the arrow keys or + and − for 1 kHz dial steps. Compare dial 1080, the guard at 1085 and the whistle at 1090. Watch the new measurement arrive after each adjustment.",
    mathematics: [
      String.raw`f_c=[8000+400(d-1080)]\,\mathrm{Hz}`,
      String.raw`f_c=[16000+400(d-1090)]\,\mathrm{Hz}`,
    ],
    symbols: [
      { tex: String.raw`d`, meaning: "The numerical dial reading in kHz. The first formula applies only from 1075 through 1084." },
      { tex: String.raw`f_c`, meaning: "The scaled DSP filter center in hertz. The second formula applies from 1086 through 1095." },
    ],
    inRadio: "The dial spans 600–1600 kHz in 1 kHz steps. Station A maps 1080 to 8000 scaled Hz, and B maps 1090 to 16000 scaled Hz. The guard at 1085 and other off-band positions produce noise. Task B judges demodulated level loss and relative voice fidelity, then confirms across two valid renders.",
    references: ["modulationLecture", "response"],
  },
  {
    id: "carrier-and-sidebands",
    title: "Carrier and Sidebands",
    principle: "Picture a steady hum with its volume rising and falling. In AM, a fast carrier does the humming. The slower sound changes its height, leaving a pair of sidebands around the carrier.",
    note: "Watch the edges of the wave. That’s where the tune is hiding.",
    tip: "Tune to 1080 kHz and open RF Spectrum. Find the carrier and the peaks on either side. Then switch to AM Waveform and use Compare to reveal the model envelope.",
    mathematics: [
      String.raw`\begin{aligned}s(t)&=A_c[1+m\cos(2\pi f_m t)]\\&\quad\cdot\cos(2\pi f_c t)\end{aligned}`,
      String.raw`\begin{aligned}s(t)&=A_c\cos(2\pi f_c t)\\&\quad+\tfrac{mA_c}{2}\cos(2\pi(f_c-f_m)t)\\&\quad+\tfrac{mA_c}{2}\cos(2\pi(f_c+f_m)t)\end{aligned}`,
    ],
    symbols: [
      { tex: String.raw`s(t),A_c`, meaning: "The AM signal and the unmodulated carrier amplitude." },
      { tex: String.raw`m`, meaning: "Modulation depth. The sketch uses 0.6 (60%)." },
      { tex: String.raw`f_c,f_m`, meaning: "Carrier and modulating tone frequencies, in hertz." },
      { tex: String.raw`t`, meaning: "Time in seconds." },
    ],
    inRadio: "The 1080 kHz dial mark maps to a scaled 8 kHz carrier. A single 1 kHz tone gives sidebands at 7 and 9 kHz. A voice contains many frequencies and spreads across a band on each side. The sketch uses normalized amplitude and depth 0.6. Regular stations use depth 0.8; the service signal uses depth 0.6 and a 1.2 kHz tone.",
    references: ["modulation", "modulationLecture"],
  },
  {
    id: "rf-filtering",
    title: "RF Filtering",
    principle: "A band-pass filter is like a doorway that admits a range of pitches. Move the doorway with Tuning, then change its width to keep the wanted station while turning away its neighbor.",
    note: "A good doorway keeps the whole voice, not only its middle.",
    tip: "Choose Task C near Station A. Compare WIDE, MED and NARROW in RF Spectrum. Look for the shaded passband and the −3 dB edges. If interference drops but the voice loses detail, try a wider setting or adjust tuning.",
    mathematics: [
      String.raw`f_L=f_c-B/2,\qquad f_H=f_c+B/2`,
      String.raw`G_{\mathrm{dB}}(f)=20\log_{10}|H(f)|`,
    ],
    symbols: [
      { tex: String.raw`f_L,f_H,f_c`, meaning: "Lower edge, upper edge and filter center, all in scaled hertz." },
      { tex: String.raw`B`, meaning: "The effective passband width in scaled hertz." },
      { tex: String.raw`H(f),G_{\mathrm{dB}}`, meaning: "Filter transfer function and gain in dB, independent of the signal level." },
    ],
    inRadio: "WIDE, MED and NARROW have nominal widths of 14, 5 and 3 scaled kHz. Effective width may shrink to keep edges between 500 and 23500 Hz. At 1080, MED edges are 5.5 and 10.5 scaled kHz. Task C uses measured DIR and 1700 Hz voice fidelity. No single bandwidth is a universal answer.",
    references: ["butterworth", "response"],
  },
  {
    id: "bandwidth-and-sound-quality",
    title: "Bandwidth and Sound Quality",
    principle: "A narrow opening can shut out a whistle, but it can also shave the brightness from a voice. A wider opening lets more detail through, along with more nearby sound. Listen for the balance.",
    note: "Silence between words means little if the words are missing.",
    tip: "Keep the same tuning and compare all three RF widths in Task C. Read both the interference and voice-fidelity result. If NARROW removes the whistle but fails fidelity, widen the passband and check again.",
    mathematics: [
      String.raw`B_{\mathrm{AM}}=2f_{m,\max}`,
      String.raw`F_{1700}=20\log_{10}(A_{1700}/A_{1000})`,
    ],
    symbols: [
      { tex: String.raw`B_{\mathrm{AM}},f_{m,\max}`, meaning: "Occupied bandwidth and the highest message frequency for ideal double-sideband AM." },
      { tex: String.raw`A_{1700},A_{1000}`, meaning: "Demodulated amplitudes of the 1700 Hz and 1000 Hz test components." },
      { tex: String.raw`F_{1700}`, meaning: "Measured voice fidelity, in dB, at the current receiver setting." },
    ],
    inRadio: "The neighbor carries a 1400 Hz test tone. Task C requires DIR of at least 30 dB and fidelity1700 of at least −3 dB. At perfect tuning, NARROW can reject the neighbor yet lose too much 1700 Hz detail. Task B instead compares fidelity with the perfectly tuned reference of the same RF setting.",
    references: ["modulation", "butterworth"],
  },
  {
    id: "envelope-detection",
    title: "Envelope Detection",
    principle: "Imagine tracing the outside edge of a fast vibrating ribbon. The slow outline carries the message. A diode and capacitor catch the peaks, then the following filters clean up what remains.",
    note: "The raw trace has teeth. Judge the shape that survives the next filter.",
    tip: "Choose Task D to enter RC service mode. In Detector Output, Compare shows raw RC and post-chain traces. Adjust Tau and watch tracking error and efficiency. Use AM Waveform separately to compare RF with the model envelope.",
    mathematics: [
      String.raw`d=e^{-1/(f_s\tau)}`,
      String.raw`h[n]=\max\{x[n],d\,h[n-1]\}`,
    ],
    symbols: [
      { tex: String.raw`x[n],h[n]`, meaning: "Incoming RF sample and the capacitor level after the peak comparison." },
      { tex: String.raw`d,\tau,f_s`, meaning: "Decay factor, time constant in seconds, and sample rate in hertz." },
    ],
    inRadio: "The RC path lets the stored level decay before comparing it with the next positive RF sample. A fixed fourth-order 2500 Hz low-pass and second-order 20 Hz high-pass follow it. Raw ripple is expected. Task D judges post-chain tracking, detector efficiency and a separate speech safety check.",
    references: ["circuits", "modulationLecture"],
  },
  {
    id: "rc-time-constant",
    title: "RC Time Constant",
    principle: "A small bucket empties quickly. A large one holds water longer. The detector’s capacitor behaves in a similar way. Too little hold gives a weak output; too much hold misses a falling envelope.",
    note: "Let the peaks go gently. Don’t make the falling edge wait.",
    tip: "In Task D, turn Detector RC slowly on its logarithmic scale. Compare the raw and post-chain traces. Use the failure reason to distinguish weak output from clipping, then wait for the confirmation render at a promising setting.",
    mathematics: [
      String.raw`\tau=RC,\qquad v(t)=V_0e^{-t/\tau}`,
      String.raw`\tau(u)=20\cdot100^u\,\mathrm{\mu s}`,
    ],
    symbols: [
      { tex: String.raw`R,C,\tau`, meaning: "Resistance in ohms, capacitance in farads, and time constant in seconds." },
      { tex: String.raw`V_0,v(t)`, meaning: "Initial capacitor voltage and its free discharge after t seconds." },
      { tex: String.raw`u`, meaning: "Knob travel from 0 to 1. The UI formula returns microseconds." },
    ],
    inRadio: "Tau spans 20–2000 µs, with 200 µs at the midpoint. The service signal uses an 8000 Hz carrier, 1200 Hz tone and modulation depth 0.6. Task D needs post-chain tracking error ≤0.08 and efficiency ≥0.708, plus speech error ≤0.10 and speech efficiency ≥0.708. Raw ripple alone is not a failure.",
    references: ["circuits", "signals"],
  },
  {
    id: "audio-low-pass-filtering",
    title: "Audio Low-pass Filtering",
    principle: "After the voice is recovered, high-pitched hiss can still sit above it. A low-pass filter softens those high frequencies. Cut too far and the voice becomes dull, so keep listening to its detail.",
    note: "Trim the hiss. Leave the voice a little room to breathe.",
    tip: "Select Task E. Keep Tau available for correction and adjust Audio LPF. In Audio Spectrum, Compare reveals the pre-filter trace. Check hiss reduction and voice loss, then use Audio Output to inspect the waveforms.",
    mathematics: [
      String.raw`|H(f)|\approx[1+(f/f_c)^{2N}]^{-1/2}`,
      String.raw`R_{\mathrm{hiss}}=10\log_{10}(P_{\mathrm{in}}/P_{\mathrm{out}})`,
      String.raw`L_{\mathrm{voice}}=-20\log_{10}(A_{\mathrm{out}}/A_{\mathrm{in}})`,
    ],
    symbols: [
      { tex: String.raw`f_c,N`, meaning: "Cutoff in audio hertz and filter order. The first formula is an analog Butterworth guide." },
      { tex: String.raw`P_{\mathrm{in}},P_{\mathrm{out}}`, meaning: "Injected-hiss power before and after filtering." },
      { tex: String.raw`A_{\mathrm{in}},A_{\mathrm{out}}`, meaning: "A test tone’s amplitude before and after the Audio LPF." },
    ],
    inRadio: "The actual filter is digital, eighth order, with cutoff 1200–6000 audio Hz in 100 Hz UI steps. Hiss is injected before normalization and the Audio LPF. Task E requires ≥20 dB hiss reduction, ≤3 dB loss at 1000 and 1700 Hz, and the speech check rerun with LPF included. Volume only changes playback gain.",
    references: ["lowpass", "butterworth", "response"],
  },
  {
    id: "engineers-reference",
    title: "Engineer’s Reference",
    principle: "Before changing a part, write down what you measured and where you measured it. A number only helps when its units, source and settings are clear. These pages are here whenever you need a second look.",
    note: "Keep the reading with the setting. Future you will be grateful.",
    tip: "Revisit a topic, then return to the bench with your settings intact. Watch Confirming become PASS after the second valid render. Open Granddad’s recording photograph below whenever you want to look at the old workbench.",
    mathematics: [
      String.raw`r_A=g\,v\quad(0\leq g\leq1)`,
      String.raw`\Delta F=F_{\mathrm{current}}-F_{\mathrm{reference}}`,
    ],
    symbols: [
      { tex: String.raw`v,r_A,g`, meaning: "An audio sample, its playback value and the dimensionless volume gain." },
      { tex: String.raw`\Delta F`, meaning: "Fidelity change in dB, comparing the same RF width with its perfectly tuned reference." },
    ],
    inRadio: "The MVP engineering set is B, C, D and E. Read confirmed results from two consecutive valid renders. The host requests the second render after you stop at a promising setting. Stale, held or unavailable data cannot substitute for a task result. Textbook sketches are Illustrative; receiver traces are Measured. Reading a formula is optional.",
    references: ["signals", "snr", "response"],
  },
] as const satisfies readonly NotebookLesson[];
