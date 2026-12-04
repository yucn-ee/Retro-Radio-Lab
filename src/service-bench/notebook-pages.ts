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
    tip: "Story Mode: the analyzer picks the view for each task. Free Mode: use Mode Select to follow one signal from RF Spectrum to AM Waveform, Detector Output and Audio Output.",
    mathematics: [
      String.raw`\begin{aligned}y[n]&=\sum_{k=0}^{N_b}b_k x[n-k]\\&\quad-\sum_{k=1}^{N_a}a_k y[n-k]\end{aligned}`,
      String.raw`T_s=1/f_s,\qquad f_s=48000\,\mathrm{Hz}`,
    ],
    symbols: [
      { tex: String.raw`x[n],y[n]`, meaning: "Input and output samples. The integer n counts samples." },
      { tex: String.raw`a_k,b_k`, meaning: "Filter coefficients, with a₀ normalized to 1." },
      { tex: String.raw`T_s,f_s`, meaning: "Sample interval in seconds and sample rate in hertz." },
    ],
    inRadio: "Direct band-pass, no mixer or local oscillator. RC mode: RF filter → RC detector → fixed 2500 Hz low-pass and 20 Hz high-pass → added test hiss → Normalize → Audio LPF → DSP buffer. Story Tasks B and C use the ideal rectifier path, which has no hiss or Audio LPF. Volume is playback gain after the buffer.",
    references: ["signals", "response"],
  },
  {
    id: "using-the-service-analyzer",
    title: "Using the Service Analyzer",
    principle: "Think of the analyzer as a magnifying glass for electricity. Each view looks at a different point of the same signal. Compare lays a second trace beside it. Hold freezes what the screen shows.",
    note: "A still trace is useful. Just remember when you took it.",
    tip: "Story Mode: the view follows the task; Compare and Hold work in every view. Free Mode: choose a view in Mode Select, press Hold, change a control, then release Hold to see the new reading.",
    mathematics: [
      String.raw`X[k]=\sum_{n=0}^{N-1}x[n]e^{-j2\pi kn/N}`,
      String.raw`f_k=kf_s/N,\qquad \Delta f=f_s/N`,
    ],
    symbols: [
      { tex: String.raw`X[k]`, meaning: "A complex frequency bin. Its magnitude describes a frequency component." },
      { tex: String.raw`N,n,k`, meaning: "Transform length, sample index and frequency-bin index." },
      { tex: String.raw`f_s,\Delta f`, meaning: "Sample rate and frequency-bin spacing, in hertz." },
    ],
    inRadio: "Station search is Illustrative. Other traces are Measured from an offline render of your committed settings. While Hold is on, only the held reading is drawn; new renders continue unseen, and releasing Hold clears it. RF plots use scaled kHz, Audio Spectrum audio Hz. Spectra are dBFS; filter gain is dB.",
    references: ["signals", "response"],
  },
  {
    id: "signal-and-noise",
    title: "Signal and Noise",
    principle: "A voice can be loud and still be hard to hear. Hiss hides small details, and a nearby whistle can drown out whole syllables. Compare the wanted signal with what is getting in its way.",
    note: "Turning up the volume turns up the trouble too.",
    tip: "Tune near 1080 and turn Compare on in RF Spectrum to see RF in beside RF out. Listen at WIDE and MED. Lowering the volume does not improve any measurement.",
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
    inRadio: "Antenna gain is fixed for both stations. SNR comes from separate target and noise branches. DIR compares the wanted demodulated tone with the neighbour. In Story Mode, Task C needs both enough interference rejection and enough voice fidelity; a strong signal alone proves neither.",
    references: ["snr", "signals"],
  },
  {
    id: "frequency-tuning",
    title: "Frequency Tuning",
    principle: "Tuning moves the radio’s listening window. Bring it over the station and the carrier and its sidebands can pass together. The numbers on the old dial and the analyzer use two related scales.",
    note: "Find the voice, then look at what the window lets through.",
    tip: "Turn the tuning knob or use the arrow keys for 1 kHz steps (Shift + arrows: 10 kHz). Compare 1080, the guard at 1085 and the whistle at 1090, and wait for each new reading.",
    mathematics: [
      String.raw`f_c=[8000+400(d-1080)]\,\mathrm{Hz}`,
      String.raw`f_c=[16000+400(d-1090)]\,\mathrm{Hz}`,
    ],
    symbols: [
      { tex: String.raw`d`, meaning: "The numerical dial reading in kHz. The first formula applies only from 1075 through 1084." },
      { tex: String.raw`f_c`, meaning: "The scaled DSP filter center in hertz. The second formula applies from 1086 through 1095." },
    ],
    inRadio: "The dial spans 600–1600 kHz in 1 kHz steps, but only two windows reach a station: 1075–1084 maps to 6.0–9.6 scaled kHz and 1086–1095 to 14.4–18.0, both at 0.4 scaled kHz per dial kHz. 1085 and every other position is off-band noise. These are RRL simulation rules. Story Task B confirms over two valid renders.",
    references: ["modulationLecture", "response"],
  },
  {
    id: "carrier-and-sidebands",
    title: "Carrier and Sidebands",
    principle: "Picture a steady hum with its volume rising and falling. In AM, a fast carrier does the humming. The slower sound changes its height, leaving a pair of sidebands around the carrier.",
    note: "Watch the edges of the wave. That’s where the tune is hiding.",
    tip: "Tune to 1080 and find the carrier and the peaks either side in RF Spectrum. Then view AM Waveform (Free Mode: Mode Select) and use Compare to add the model envelope.",
    mathematics: [
      String.raw`\begin{aligned}s(t)&=A_c[1+m\cos(2\pi f_m t)]\\&\quad\cdot\cos(2\pi f_c t)\end{aligned}`,
      String.raw`\begin{aligned}s(t)&=A_c\cos(2\pi f_c t)\\&\quad+\tfrac{mA_c}{2}\cos(2\pi(f_c-f_m)t)\\&\quad+\tfrac{mA_c}{2}\cos(2\pi(f_c+f_m)t)\end{aligned}`,
    ],
    symbols: [
      { tex: String.raw`s(t),A_c`, meaning: "The AM signal and the unmodulated carrier amplitude." },
      { tex: String.raw`m`, meaning: "Modulation depth, m = (max − min) / (max + min) of the envelope. The sketch uses 0.6." },
      { tex: String.raw`f_c,f_m`, meaning: "Carrier and modulating tone frequencies, in hertz." },
      { tex: String.raw`t`, meaning: "Time in seconds." },
    ],
    inRadio: "Dial 1080 maps to an 8 scaled kHz carrier. The sketch uses a 1 kHz tone and m = 0.6, giving sidebands at 7 and 9 kHz of amplitude m/2 = 0.30. A voice spreads across a band on each side. Regular stations use m = 0.8 and 1000 / 1400 Hz tones; the service signal uses m = 0.6 and 1200 Hz.",
    references: ["modulation", "modulationLecture"],
  },
  {
    id: "rf-filtering",
    title: "RF Filtering",
    principle: "A band-pass filter is like a doorway that admits a range of RF frequencies. Move the doorway with Tuning, then change its width to keep the wanted station while turning away its neighbour.",
    note: "A good doorway keeps the whole voice, not only its middle.",
    tip: "Near 1080, compare WIDE, MED and NARROW in RF Spectrum (Story Mode: during Task C). Look at the shaded −3 dB band and how far the neighbour drops. If the voice loses detail, widen it or fine-tune.",
    mathematics: [
      String.raw`f_L=f_c-B/2,\qquad f_H=f_c+B/2`,
      String.raw`G_{\mathrm{dB}}(f)=20\log_{10}|H(f)|`,
    ],
    symbols: [
      { tex: String.raw`f_L,f_H,f_c`, meaning: "Lower edge, upper edge and filter center, all in scaled hertz." },
      { tex: String.raw`B`, meaning: "The effective passband width in scaled hertz." },
      { tex: String.raw`H(f),G_{\mathrm{dB}}`, meaning: "Filter transfer function and gain in dB, independent of the signal level." },
    ],
    inRadio: "Nominal widths are 14, 5 and 3 scaled kHz; the effective width shrinks near a window edge so the filter edges stay between 500 and 23500 Hz. At 1080, MED spans 5.5–10.5 scaled kHz. −3 dB marks the band edge, not a wall: signals outside are reduced, not removed.",
    references: ["butterworth", "response"],
  },
  {
    id: "bandwidth-and-sound-quality",
    title: "Bandwidth and Sound Quality",
    principle: "A narrow opening can shut out a whistle, but it can also shave the brightness from a voice. A wider opening lets more detail through, along with more nearby sound. Listen for the balance.",
    note: "Silence between words means little if the words are missing.",
    tip: "Keep the same tuning and try all three widths. In Story Mode, Task C reports interference rejection and voice fidelity together; if NARROW removes the whistle but fails fidelity, widen it and check again.",
    mathematics: [
      String.raw`B_{\mathrm{AM}}=2f_{m,\max}`,
      String.raw`F_{1700}=20\log_{10}(A_{1700}/A_{1000})`,
    ],
    symbols: [
      { tex: String.raw`B_{\mathrm{AM}},f_{m,\max}`, meaning: "Occupied bandwidth and the highest message frequency for ideal double-sideband AM." },
      { tex: String.raw`A_{1700},A_{1000}`, meaning: "Demodulated amplitudes of the 1700 Hz and 1000 Hz test components." },
      { tex: String.raw`F_{1700}`, meaning: "Measured voice fidelity, in dB, at the current receiver setting." },
    ],
    inRadio: "The neighbour carries a 1400 Hz test tone. Story Task C needs DIR ≥ 30 dB and 1700 Hz fidelity ≥ −3 dB at the same time. At perfect tuning, NARROW can reject the neighbour yet lose too much 1700 Hz detail. Free Mode shows the measurements but no task verdict.",
    references: ["modulation", "butterworth"],
  },
  {
    id: "envelope-detection",
    title: "Envelope Detection",
    principle: "Imagine tracing the outside edge of a fast vibrating ribbon. The slow outline carries the message. A diode and capacitor catch the peaks, then the following filters clean up what remains.",
    note: "The raw trace has teeth. Judge the shape that survives the next filter.",
    tip: "View Detector Output (Story Mode: Task D; Free Mode: Mode Select). The current trace is the raw RC output; the smoother one is post-chain. Turn Detector RC and watch both. AM Waveform with Compare shows RF beside the model envelope.",
    mathematics: [
      String.raw`d=e^{-1/(f_s\tau)}`,
      String.raw`h[n]=\max\{x[n],d\,h[n-1]\}`,
    ],
    symbols: [
      { tex: String.raw`x[n],h[n]`, meaning: "Incoming RF sample and the capacitor level after the peak comparison." },
      { tex: String.raw`d,\tau,f_s`, meaning: "Decay factor, time constant in seconds, and sample rate in hertz." },
    ],
    inRadio: "Each sample the stored level decays, then is compared with the incoming RF sample. Raw output keeps a DC level and carrier ripple. A fixed fourth-order 2500 Hz low-pass smooths the ripple and a second-order 20 Hz high-pass removes the DC. Story Task D judges the post-chain result, never ripple alone.",
    references: ["circuits", "modulationLecture"],
  },
  {
    id: "rc-time-constant",
    title: "RC Time Constant",
    principle: "A small bucket empties quickly; a large one holds water longer. The detector’s capacitor is similar. Too little hold lets the level sag between carrier peaks. Too much hold cannot follow a falling envelope.",
    note: "Let the peaks go gently. Don’t make the falling edge wait.",
    tip: "Turn Detector RC slowly; its scale is logarithmic (Story Mode: unlocked during Task D). Compare the raw and post-chain traces. In Story Mode, the failure reason tells weak output from clipping.",
    mathematics: [
      String.raw`\tau=RC,\qquad v(t)=V_0e^{-t/\tau}`,
      String.raw`\tau(u)=20\cdot100^u\,\mathrm{\mu s}`,
      String.raw`\tau\le\dfrac{\sqrt{1-m^2}}{2\pi f_m m}`,
    ],
    symbols: [
      { tex: String.raw`R,C,\tau`, meaning: "Resistance in ohms, capacitance in farads, and time constant in seconds." },
      { tex: String.raw`V_0,v(t)`, meaning: "Initial capacitor voltage and its free discharge after t seconds." },
      { tex: String.raw`u`, meaning: "Knob travel from 0 to 1. The UI formula returns microseconds." },
      { tex: String.raw`m,f_m`, meaning: "Depth and tone of a single-tone AM signal. Above this limit the raw output clips diagonally (left-page example: m 0.8, 500 Hz, about 239 µs)." },
    ],
    inRadio: "τ = RC: ohms × farads gives seconds; the knob shows µs from 20 to 2000, with 200 at the midpoint. The service signal is an 8000 Hz carrier, 1200 Hz tone, m = 0.6. Story Task D needs post-chain tracking error ≤ 0.08 and recovered level ≥ 0.708, plus the speech check. Low recovered level is the game’s “weak output”.",
    references: ["circuits", "signals"],
  },
  {
    id: "audio-low-pass-filtering",
    title: "Audio Low-pass Filtering",
    principle: "After the voice is recovered, high-pitched hiss can still sit above it. A low-pass filter softens those high frequencies. Cut too far and the voice becomes dull, so keep listening to its detail.",
    note: "Trim the hiss. Leave the voice a little room to breathe.",
    tip: "Adjust Audio LPF (Story Mode: unlocked during Task E). View Audio Output or Audio Spectrum; Compare adds the pre-filter trace or the filter response. Listen for hiss against voice detail.",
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
    inRadio: "Eighth-order digital low-pass, 1200–6000 Hz in 100 Hz steps, RC mode only. The hiss is a seeded 3–10 kHz test noise added before Normalize. Story Task E needs ≥ 20 dB hiss reduction, ≤ 3 dB loss at 1000 and 1700 Hz, and the speech check with the LPF included. Volume is only playback gain.",
    references: ["lowpass", "butterworth", "response"],
  },
  {
    id: "engineers-reference",
    title: "Engineer’s Reference",
    principle: "Before changing a part, write down what you measured and where you measured it. A number only helps when its units, source and settings are clear. These pages are here whenever you need a second look.",
    note: "Keep the reading with the setting. Future you will be grateful.",
    tip: "Revisit any topic and return to the bench with your settings intact. In Story Mode, Confirming turns into PASS only after a second valid render.",
    mathematics: [
      String.raw`r_A=g\,v\quad(0\leq g\leq1)`,
      String.raw`\Delta F=F_{\mathrm{current}}-F_{\mathrm{reference}}`,
    ],
    symbols: [
      { tex: String.raw`v,r_A,g`, meaning: "An audio sample, its playback value and the dimensionless volume gain." },
      { tex: String.raw`\Delta F`, meaning: "Fidelity change in dB, comparing the same RF width with its perfectly tuned reference." },
    ],
    inRadio: "Story Mode tasks are B, C, D and E. A result counts only after two consecutive valid renders at the same settings; stale, held or unavailable readings never count. This is a game rule, not physics. Free Mode shows measurements without task results. Illustrative sketches are not measurements.",
    references: ["signals", "snr", "response"],
  },
] as const satisfies readonly NotebookLesson[];
