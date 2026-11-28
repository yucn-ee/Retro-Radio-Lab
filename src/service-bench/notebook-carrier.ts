const carrierKhz = 8;
const toneKhz = 1;
const depth = .6;
const left = 38;
const right = 360;
const center = 84;

function waveformPath(sign: 1 | -1, envelope: boolean) {
  return Array.from({ length: 401 }, (_, index) => {
    const fraction = index / 400;
    const tMs = fraction * 2;
    const level = 1 + depth * Math.cos(2 * Math.PI * toneKhz * tMs);
    const signal = envelope ? sign * level : level * Math.cos(2 * Math.PI * carrierKhz * tMs);
    const x = left + fraction * (right - left);
    const y = center - 33 * signal;
    return `${index ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(" ");
}

export function mountCarrierLesson(waveform: HTMLElement, spectrum: HTMLElement) {
  waveform.innerHTML = `
    <figure class="notebook-chart">
      <figcaption>AM waveform <span>Illustrative · normalized amplitude</span></figcaption>
      <svg viewBox="0 0 392 177" role="img" aria-labelledby="notebook-wave-title notebook-wave-desc">
        <title id="notebook-wave-title">Single-tone AM waveform</title>
        <desc id="notebook-wave-desc">The 8 kilohertz carrier oscillates between dashed 1 kilohertz envelopes over a two millisecond window.</desc>
        <path class="chart-grid" d="M38 51H360 M38 117H360 M199 24V144"/>
        <path class="chart-axis" d="M38 24V144H360 M38 84H360 M199 144V149 M360 144V149"/>
        <path class="chart-envelope" d="${waveformPath(1, true)} ${waveformPath(-1, true)}"/>
        <path class="chart-wave" d="${waveformPath(1, false)}"/>
        <text x="28" y="55" text-anchor="end">1</text>
        <text x="28" y="88" text-anchor="end">0</text>
        <text x="28" y="121" text-anchor="end">−1</text>
        <text x="38" y="166" text-anchor="middle">0</text>
        <text x="199" y="166" text-anchor="middle">1</text>
        <text x="360" y="166" text-anchor="middle">2 ms</text>
      </svg>
      <div class="notebook-chart-legend"><span>AM signal</span><span>Envelope</span></div>
    </figure>`;

  const components = [
    { frequency: carrierKhz - toneKhz, name: "Lower sideband", x: 82, magnitude: depth / 2, kind: "sideband" },
    { frequency: carrierKhz, name: "Carrier", x: 198, magnitude: 1, kind: "carrier" },
    { frequency: carrierKhz + toneKhz, name: "Upper sideband", x: 314, magnitude: depth / 2, kind: "sideband" },
  ];
  spectrum.innerHTML = `
    <figure class="notebook-chart">
      <figcaption>AM spectrum <span>Illustrative · relative magnitude</span></figcaption>
      <svg viewBox="0 0 392 177" role="img" aria-labelledby="notebook-spectrum-title notebook-spectrum-desc">
        <title id="notebook-spectrum-title">Carrier and sidebands in the spectrum</title>
        <desc id="notebook-spectrum-desc">A carrier at 8 kilohertz with equal sidebands at 7 and 9 kilohertz, each 30 percent of the carrier amplitude.</desc>
        <path class="chart-grid" d="M38 38H360 M38 86H360 M82 38V134 M198 38V134 M314 38V134"/>
        <path class="chart-axis" d="M38 34V134H360"/>
        <text x="28" y="42" text-anchor="end">1</text>
        <text x="28" y="138" text-anchor="end">0</text>
        ${components.map(({ frequency, name, x, magnitude, kind }) => {
          const top = 134 - 96 * magnitude;
          return `<path class="chart-${kind}" d="M${x} 134V${top}"/>
            <circle class="chart-${kind} chart-dot" cx="${x}" cy="${top}" r="3.5"/>
            <text x="${x}" y="${top - 12}" text-anchor="middle">${name}</text>
            <text x="${x}" y="155" text-anchor="middle">${frequency}</text>`;
        }).join("")}
        <text x="386" y="155" text-anchor="end">kHz</text>
      </svg>
    </figure>`;
}
