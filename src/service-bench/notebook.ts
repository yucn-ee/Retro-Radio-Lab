const pages = [
  {
    title: "Receiver Architecture",
    principle: "The radio receives a mixture of signals. The RF filter selects a channel, the envelope detector recovers the modulation, and the audio filter shapes the output.",
    tip: "Use Station search to find your place on the dial. Then follow the signal through RF Spectrum, AM Waveform, Detector Output and Audio Output.",
    advanced: "The established receiver uses a direct, tunable band-pass. The M1 design has no local oscillator or mixer.",
  },
  {
    title: "Using the Service Analyzer",
    principle: "Compare adds a reference to the current measurement. Hold freezes the plotted data while the receiver settings remain live.",
    tip: "Select RF Spectrum and switch on Compare to see the signal before filtering. Use Hold, turn Tuning, then release Hold to see the new spectrum and passband.",
    advanced: "Changing mode, loading a task preview or switching analyzer power clears Hold. The radio has its own power switch.",
  },
  {
    title: "Signal and Noise",
    principle: "A station appears as a peak above the noise floor. Signal-to-noise ratio describes the desired signal relative to the noise around it.",
    tip: "In RF Spectrum, compare the station and neighboring peaks using the dBFS scale on the left.",
    advanced: "P0 renders off-band static. Background noise within the station band and an SNR readout are unavailable.",
  },
  {
    title: "Frequency Tuning",
    principle: "Station search locates channels in dial kHz. RF Spectrum shows the receiver’s simulation frequencies in scaled kHz.",
    tip: "Turn Tuning or use its arrow keys. In the narrow Analyzer layout use the + and − shortcuts to move 1 kHz per press.",
    advanced: "The workshop dial spans 600–1600 kHz. The M1 simulation uses scaled 8 and 16 kHz carriers at 48 kHz sample rate.",
  },
  {
    title: "Carrier and Sidebands",
    principle: "In AM, the information changes the carrier’s amplitude. Modulation creates frequencies on both sides of the carrier.",
    tip: "Compare the center peak and its neighbors in RF Spectrum, then view the outline of the signal in AM Waveform.",
    advanced: "For single-tone AM, the two sidebands sit one modulation frequency away from the carrier. The AM waveform comes from the filtered RF tap. The comparison envelope is model-derived.",
  },
  {
    title: "RF Filtering",
    principle: "A passband is the range of frequencies the filter lets through. Signals outside it are attenuated.",
    tip: "Choose RF Spectrum and enable Compare. Change WIDE, MED and NARROW and watch the shaded passband between the −3 dB cutoffs.",
    advanced: "WIDE, MED and NARROW have nominal widths of 14, 5 and 3 kHz. The left axis shows signal level in dBFS. The right axis shows filter gain in dB for the committed setting.",
  },
  {
    title: "Bandwidth and Sound Quality",
    principle: "A wider passband can preserve more modulation detail while letting in more nearby interference. A narrower passband can trade detail for separation.",
    tip: "Try all three bandwidth positions near a peak and watch how the neighboring part of the trace changes.",
    advanced: "The best bandwidth depends on the signal. Changes to bandwidth update the receiver plot and playback after each commit.",
  },
  {
    title: "Envelope Detection",
    principle: "An envelope detector follows the outline of an AM signal to recover changes originally carried as modulation.",
    tip: "In Detector Output, use Compare to see the rectifier and post-chain traces together. AM Waveform offers a separate model envelope for comparison.",
    advanced: "M1 uses full-wave rectification with fixed low-pass and high-pass stages. Detector RC calibration arrives in P1.",
  },
  {
    title: "RC Time Constant",
    principle: "An RC time constant describes how quickly a voltage follows a change. A short time constant can leave a weak output, while a long one can lag the envelope. Ripple is expected in the raw detector trace.",
    tip: "In P0, compare the rectifier output with the output after the M1 detector chain.",
    advanced: "The knob spans 20–2000 µs. Its logarithmic scale puts 200 µs at the midpoint. The RC knob is unavailable in P0.",
  },
  {
    title: "Audio Low-pass Filtering",
    principle: "A low-pass filter keeps more of the content below its cutoff and reduces content at higher frequencies.",
    tip: "Choose Audio Output to compare the playback buffer with the signal before normalization.",
    advanced: "Audio LPF calibration arrives in P1. Volume is a linear playback gain and is independent of the plotted output.",
  },
  {
    title: "Engineer’s Reference",
    principle: "The radio, service controls and CRT share one receiver state. Debug previews show different parts of the story with the current settings.",
    tip: "Repeat a task on different displays. Switching Radio, Analyzer and Notebook tabs retains current settings.",
    advanced: "The bench plays P0 receiver renders. Debug previews change the scene without advancing a task.",
  },
] as const;

export function mountNotebook({ openRecordingPhoto, openedNotebookPage }: {
  openRecordingPhoto?: () => void;
  openedNotebookPage?: (page: string) => void;
} = {}) {
  const reader = document.querySelector<HTMLElement>("#notebook-reader")!;
  const select = document.querySelector<HTMLSelectElement>("#notebook-topic")!;
  const topics = document.querySelector<HTMLElement>("#notebook-topics")!;
  const heading = document.querySelector<HTMLElement>("#notebook-title")!;
  const principle = document.querySelector<HTMLElement>("#notebook-principle")!;
  const tip = document.querySelector<HTMLElement>("#notebook-tip")!;
  const advanced = document.querySelector<HTMLElement>("#notebook-advanced")!;
  const details = document.querySelector<HTMLDetailsElement>("#notebook-details")!;
  const pageNumber = document.querySelector<HTMLElement>("#notebook-page-number")!;
  const previous = document.querySelector<HTMLButtonElement>("#notebook-previous")!;
  const next = document.querySelector<HTMLButtonElement>("#notebook-next")!;
  const recording = document.createElement("button");
  recording.type = "button";
  recording.className = "ui-button";
  recording.setAttribute("aria-haspopup", "dialog");
  recording.textContent = "View Granddad’s recording photograph";
  details.after(recording);
  let player: Promise<ReturnType<typeof import("../storybook/player").mountStorybook>> | undefined;
  recording.addEventListener("click", async () => {
    if (openRecordingPhoto) return openRecordingPhoto();
    player ??= import("../storybook/player").then(({ mountStorybook }) => mountStorybook());
    await (await player).openRecordingPhoto();
  });
  let current = 0;

  const topicButtons = pages.map((page, index) => {
    select.add(new Option(page.title, String(index)));
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = page.title;
    button.addEventListener("click", () => show(index));
    topics.append(button);
    return button;
  });

  function show(index: number, notify = true) {
    const page = pages[index];
    if (!page) return;
    current = index;
    heading.textContent = page.title;
    principle.textContent = page.principle;
    tip.textContent = page.tip;
    advanced.textContent = page.advanced;
    details.open = false;
    recording.hidden = page.title !== "Engineer’s Reference";
    pageNumber.textContent = `${index + 1} / ${pages.length}`;
    select.value = String(index);
    for (let i = 0; i < topicButtons.length; i += 1) {
      if (i === index) topicButtons[i].setAttribute("aria-current", "page");
      else topicButtons[i].removeAttribute("aria-current");
    }
    const focusWasPrevious = document.activeElement === previous;
    const focusWasNext = document.activeElement === next;
    previous.disabled = index === 0;
    next.disabled = index === pages.length - 1;
    if (focusWasPrevious && previous.disabled) next.focus();
    if (focusWasNext && next.disabled) previous.focus();
    if (notify) visit();
  }

  function visit() {
    const page = pages[current].title.toLowerCase().replaceAll("’", "").replaceAll(" ", "-");
    openedNotebookPage?.(page);
  }

  select.addEventListener("change", () => show(Number(select.value)));
  previous.addEventListener("click", () => show(current - 1));
  next.addEventListener("click", () => show(current + 1));
  show(0, false);

  return { reader, heading, visit, reset: () => show(0, false) };
}
