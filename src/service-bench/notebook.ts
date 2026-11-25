const pages = [
  {
    title: "Receiver Architecture",
    principle: "A loop picks up the radio signal. The RF filter selects a channel, the envelope detector recovers the modulation, and the audio filter shapes the output.",
    tip: "Follow the signal in order: RF Spectrum, RF Filter, AM Waveform, Detector Output, then Audio Output.",
    advanced: "The established receiver uses a direct, tunable band-pass. The M1 design has no local oscillator or mixer.",
  },
  {
    title: "Using the Service Analyzer",
    principle: "The CRT shows one measurement at a time. Compare adds a second trace; Hold freezes the displayed frame while the receiver settings remain live.",
    tip: "Select an RF mode, enable Compare, then freeze it with Hold and turn the tuning knob. Release Hold to view the new setting.",
    advanced: "Changing mode, loading a task preview or switching analyzer power clears Hold. The radio has its own power switch.",
  },
  {
    title: "Antenna Alignment",
    principle: "A loop’s orientation affects how strongly it couples to a signal. Turning it can improve reception or bring a station closer to a null.",
    tip: "Drag the loop or turn its orientation knob. Watch both Signal and Mock SNR, and use the arrow keys for small changes.",
    advanced: "The demo has a fixed illustrative direction. Real directivity depends on the loop, its mounting and the surrounding signals.",
  },
  {
    title: "Signal and Noise",
    principle: "Signal strength is the displayed level. Signal-to-noise ratio describes the desired signal relative to the noise around it.",
    tip: "Compare the peak and the floor in RF Spectrum as you rotate the loop.",
    advanced: "The relative dB and SNR figures here are fixtures. Real measurements depend on the receiver and the signals around it.",
  },
  {
    title: "Frequency Tuning",
    principle: "Tuning moves a receiver’s selected frequency across the dial. A spectrum marker helps you see its position relative to nearby peaks.",
    tip: "Turn Tuning or use its arrow keys. In the narrow Analyzer layout use the + and − shortcuts to move one dial step.",
    advanced: "The workshop dial spans 600–1600 kHz. The M1 simulation uses scaled 8 and 16 kHz carriers at 48 kHz sample rate.",
  },
  {
    title: "Carrier and Sidebands",
    principle: "In AM, the information changes the carrier’s amplitude. Modulation creates frequencies on both sides of the carrier.",
    tip: "Compare the center peak and its neighbors in RF Filter, then view the outline of the signal in AM Waveform.",
    advanced: "For single-tone AM, the two sidebands sit one modulation frequency away from the carrier. The carrier cycles are drawn at an illustrative display scale here.",
  },
  {
    title: "RF Filtering",
    principle: "A passband is the range of frequencies the filter lets through. Signals outside it are attenuated.",
    tip: "Choose RF Filter and enable Compare. Change WIDE, MED and NARROW while watching the passband and both traces.",
    advanced: "This preview’s passband changes are mock display shapes. The approved M1 passband remains 5000 Hz wide, and the MVP story profiles are specified as playback mix changes.",
  },
  {
    title: "Bandwidth and Sound Quality",
    principle: "A wider passband can preserve more modulation detail while letting in more nearby interference. A narrower passband can trade detail for separation.",
    tip: "Try all three bandwidth positions near a peak and watch how the neighboring part of the trace changes.",
    advanced: "The best bandwidth depends on the signal. This silent prototype previews the controls and curves.",
  },
  {
    title: "Envelope Detection",
    principle: "An envelope detector follows the outline of an AM signal to recover changes originally carried as modulation.",
    tip: "Compare the Detector Output trace with the ideal envelope. Then switch back to AM Waveform to relate the envelope to the carrier.",
    advanced: "M1 uses full-wave rectification with fixed low-pass and high-pass stages. The bench’s Detector RC is a proposed service control.",
  },
  {
    title: "RC Time Constant",
    principle: "An RC time constant describes how quickly a voltage follows a change. Too short can leave ripple, while too long can lag the signal.",
    tip: "Turn Detector RC in either direction while the reference trace stays visible.",
    advanced: "The knob range and curve shapes are for interaction review. A future implementation needs an RC model and verified tolerances.",
  },
  {
    title: "Audio Low-pass Filtering",
    principle: "A low-pass filter keeps more of the content below its cutoff and reduces content at higher frequencies.",
    tip: "Choose Audio Output, turn the cutoff, and compare before and after in the same CRT view.",
    advanced: "The LPF knob changes the mock trace only. Volume changes the mock output level in Audio Output.",
  },
  {
    title: "Engineer’s Reference",
    principle: "The radio, antenna, service controls and CRT share one set of bench settings. Each developer task loads a named example for inspection.",
    tip: "Repeat a task on different displays. Switching Radio, Analyzer and Notebook tabs retains current settings.",
    advanced: "The bench uses a silent Mock Adapter. Its engineering snapshots and progress marker belong to the preview.",
  },
] as const;

export function mountNotebook() {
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

  function show(index: number) {
    const page = pages[index];
    if (!page) return;
    current = index;
    heading.textContent = page.title;
    principle.textContent = page.principle;
    tip.textContent = page.tip;
    advanced.textContent = page.advanced;
    details.open = false;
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
  }

  select.addEventListener("change", () => show(Number(select.value)));
  previous.addEventListener("click", () => show(current - 1));
  next.addEventListener("click", () => show(current + 1));
  show(0);

  return { reader, heading };
}
