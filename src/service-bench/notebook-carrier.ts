const carrierKhz = 8;
const toneKhz = 1;
const depth = .6;
const left = 38;
const right = 352;
const center = 84;
const unit = 33;
const yOf = (v: number) => center - unit * v;

function waveformPath(sign: 1 | -1, envelope: boolean) {
  return Array.from({ length: 401 }, (_, index) => {
    const fraction = index / 400;
    const tMs = fraction * 2;
    const level = 1 + depth * Math.cos(2 * Math.PI * toneKhz * tMs);
    const signal = envelope ? sign * level : level * Math.cos(2 * Math.PI * carrierKhz * tMs);
    const x = left + fraction * (right - left);
    return `${index ? "L" : "M"}${x.toFixed(2)},${yOf(signal).toFixed(2)}`;
  }).join(" ");
}

export function mountCarrierLesson(waveform: HTMLElement, spectrum: HTMLElement) {
  const hi = 1 + depth, lo = 1 - depth;
  // Envelope levels are labelled in the right margin, clear of the waveform.
  waveform.innerHTML = `
    <figure class="notebook-chart">
      <figcaption>AM waveform <span>Analytic · fc ${carrierKhz} kHz, fm ${toneKhz} kHz, m ${depth}</span></figcaption>
      <svg viewBox="0 0 392 168" role="img" aria-labelledby="notebook-wave-title notebook-wave-desc">
        <title id="notebook-wave-title">Single-tone AM waveform</title>
        <desc id="notebook-wave-desc">An 8 kilohertz carrier inside a 1 kilohertz envelope over two milliseconds. The envelope swings between ${hi.toFixed(1)} and ${lo.toFixed(1)}.</desc>
        <path class="chart-axis" d="M38 24V144H352 M38 84H352"/>
        <path class="chart-grid" d="M38 ${yOf(hi)}H356 M38 ${yOf(lo)}H356"/>
        <path class="chart-envelope" d="${waveformPath(1, true)} ${waveformPath(-1, true)}"/>
        <path class="chart-wave" d="${waveformPath(1, false)}"/>
        <text class="chart-small" x="360" y="${yOf(hi) + 4}" text-anchor="start">${hi.toFixed(1)}</text>
        <text class="chart-small" x="360" y="${yOf(lo) + 4}" text-anchor="start">${lo.toFixed(1)}</text>
        <text x="28" y="${yOf(1) + 4}" text-anchor="end">1</text>
        <text x="28" y="88" text-anchor="end">0</text>
        <text x="28" y="${yOf(-1) + 4}" text-anchor="end">−1</text>
        <text class="chart-small" x="38" y="160" text-anchor="middle">0</text>
        <text class="chart-small" x="195" y="160" text-anchor="middle">1</text>
        <text class="chart-small" x="352" y="160" text-anchor="end">2 ms</text>
      </svg>
      <div class="notebook-chart-legend"><span>AM signal</span><span>Envelope</span></div>
      <p class="notebook-chart-note">m = (${hi.toFixed(1)} − ${lo.toFixed(1)}) / (${hi.toFixed(1)} + ${lo.toFixed(1)}) = ${depth}</p>
    </figure>`;

  const components = [
    { frequency: carrierKhz - toneKhz, name: "Lower sideband", x: 82, magnitude: depth / 2 },
    { frequency: carrierKhz, name: "Carrier", x: 198, magnitude: 1 },
    { frequency: carrierKhz + toneKhz, name: "Upper sideband", x: 314, magnitude: depth / 2 },
  ];
  const top = (m: number) => 134 - 96 * m;
  spectrum.innerHTML = `
    <figure class="notebook-chart">
      <figcaption>AM spectrum <span>Analytic · amplitude relative to carrier</span></figcaption>
      <svg viewBox="0 0 392 168" role="img" aria-labelledby="notebook-spectrum-title notebook-spectrum-desc">
        <title id="notebook-spectrum-title">Carrier and sidebands in the spectrum</title>
        <desc id="notebook-spectrum-desc">A carrier at 8 scaled kilohertz with equal sidebands at 7 and 9, each m/2 = ${(depth / 2).toFixed(2)} of the carrier amplitude.</desc>
        <path class="chart-grid" d="M38 ${top(depth / 2)}H360"/>
        <path class="chart-axis" d="M38 34V134H360"/>
        <text x="28" y="${top(1) + 4}" text-anchor="end">1</text>
        <text class="chart-small" x="28" y="${top(depth / 2) + 4}" text-anchor="end">${(depth / 2).toFixed(2)}</text>
        <text x="28" y="138" text-anchor="end">0</text>
        ${components.map(({ frequency, name, x, magnitude }) => `<path class="chart-a" d="M${x} 134V${top(magnitude)}"/>
            <circle class="chart-a chart-dot" cx="${x}" cy="${top(magnitude)}" r="3.5"/>
            <text class="chart-small" x="${x}" y="${top(magnitude) - 10}" text-anchor="middle">${name}${magnitude < 1 ? ` · m/2 = ${magnitude.toFixed(2)}` : " · 1"}</text>
            <text class="chart-small" x="${x}" y="150" text-anchor="middle">${frequency}</text>`).join("")}
        <text class="chart-small" x="386" y="150" text-anchor="end">scaled kHz</text>
      </svg>
      <p class="notebook-chart-note">Each sideband sits fm from the carrier with amplitude m/2. The unmodulated carrier component contains no audio variation. The audio information appears in the sidebands and in the changing envelope.</p>
    </figure>`;
}
