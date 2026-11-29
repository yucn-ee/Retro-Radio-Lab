type Point = readonly [number, number];

function chart(title: string, description: string, contents: string, unit: string) {
  return `<figure class="notebook-chart">
    <figcaption>${title}<span>Illustrative · ${unit}</span></figcaption>
    <svg viewBox="0 0 392 180" role="img" aria-label="${description}">${contents}</svg>
  </figure>`;
}
function path(points: readonly Point[], style = "chart-wave") {
  const d = points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  return `<path class="${style}" d="${d}"/>`;
}
function label(x: number, y: number, text: string, anchor = "middle") {
  return `<text x="${x}" y="${y}" text-anchor="${anchor}">${text}</text>`;
}
function curve(fn: (t: number) => number, style = "chart-wave") {
  return path(Array.from({ length: 321 }, (_, i) => [36 + i, 134 - fn(i / 320) * 94] as const), style);
}
const axes = '<path class="chart-axis" d="M36 28V140H356"/>';
const baseline = '<path class="chart-grid" d="M36 84H356"/>';
const timeAxis = axes + label(36, 161, "0") + label(356, 161, "time", "end");
const shapeAxis = axes + label(36, 161, "low", "start") + label(356, 161, "frequency →", "end");

function blocks(names: readonly string[]) {
  return names.map((name, i) => {
    const x = 22 + (i % 3) * 122;
    const y = i < 3 ? 32 : 111;
    const arrow = i === names.length - 1 ? "" : i === 2 ? `<path class="chart-axis" d="M${x + 52} ${y + 34}V98H74V111"/>`
      : `<path class="chart-axis" d="M${x + 104} ${y + 17}h18m-5 -4 5 4 -5 4"/>`;
    return `<rect class="notebook-diagram-block" x="${x}" y="${y}" width="104" height="34" rx="4"/>${label(x + 52, y + 22, name)}${arrow}`;
  }).join("");
}
function spectrum(peaks: readonly Point[], band?: readonly [number, number]) {
  const shading = band ? `<rect class="notebook-diagram-band" x="${36 + band[0] * 320}" y="30" width="${(band[1] - band[0]) * 320}" height="110"/>` : "";
  return shading + axes + peaks.map(([f, a], i) => path([[36 + 320 * f, 140], [36 + 320 * f, 140 - a * 95]], i > 2 ? "chart-sideband" : "chart-wave")).join("")
    + label(36, 163, "0") + label(196, 163, "8") + label(356, 163, "16 kHz");
}

export function paintNotebookDiagrams(id: string, left: HTMLElement, right: HTMLElement) {
  let main = "";
  let detail = "";
  switch (id) {
    case "receiver-architecture":
      main = chart("Follow the signal", "Signal order from RF input through the RF filter, RC detector, fixed filters, audio filter and speaker.", blocks(["RF input", "RF filter", "RC detector", "Fixed filters", "Audio LPF", "Speaker"]), "signal path");
      detail = chart("Volume comes last", "Receiver processing produces a buffer, followed by playback gain and the speaker.", blocks(["DSP buffer", "Gain × g", "Speaker"]), "playback path");
      break;
    case "using-the-service-analyzer":
      main = chart("One signal, several views", "Frequency and time views observe different parts of the same receiver.", `${blocks(["RF out", "Detector", "Audio LPF"])}<path class="chart-axis" d="M74 66V92 M196 66V92 M318 66V92"/>${label(74,112,"Spectrum")}${label(74,139,"AM wave")}${label(196,112,"Raw / post-chain")}${label(318,112,"Waveform")}${label(318,139,"Spectrum")}`, "measurement taps");
      detail = chart("A held reading", "A solid trace records a past waveform while a dashed trace represents a changed setting.", timeAxis + baseline + curve(t => .52 + .23 * Math.sin(4 * Math.PI * t)) + curve(t => .5 + .13 * Math.sin(4 * Math.PI * t + .4), "chart-envelope"), "snapshot comparison");
      break;
    case "signal-and-noise":
      main = chart("Three things in the receiver", "The desired station, a neighboring station and noise enter the RF filter.", `${["Wanted", "Neighbor", "Noise"].map((name, i) => {
        const y = 26 + i * 51;
        return `<rect class="notebook-diagram-block" x="16" y="${y}" width="100" height="32" rx="4"/>${label(66,y+21,name)}<path class="chart-axis" d="M116 ${y+16}H148V93H173"/>`;
      }).join("")}<circle class="notebook-diagram-block" cx="190" cy="93" r="17"/>${label(190,98,"+")}<path class="chart-axis" d="M207 93H245m-5 -4 5 4 -5 4"/><rect class="notebook-diagram-block" x="245" y="77" width="126" height="32" rx="4"/>${label(308,98,"RF filter")}`, "sources and processing");
      detail = chart("A level is only part of the story", "A carrier and neighboring peaks rise above an illustrative background. This sketch contains no receiver samples.", axes + curve(t => .08 + .025 * Math.sin(137*t) + .018 * Math.cos(203*t), "chart-envelope") + path([[164,140],[164,46]]) + path([[280,140],[280,67]],"chart-sideband") + label(164,31,"Wanted") + label(280,52,"Neighbor") + label(356,163,"frequency →","end"), "level sketch");
      break;
    case "frequency-tuning":
      main = chart("Move the listening window", "A band centered on the desired carrier passes the wanted cluster while rejecting the more distant neighbor.", spectrum([[7/16,.45],[8/16,.9],[9/16,.45],[14.6/16,.35],[1,.8]], [5.5/16,10.5/16]), "scaled frequency sketch");
      detail = chart("Two dial landmarks", "1080 dial kilohertz corresponds to 8 scaled kilohertz. 1090 corresponds to 16. The 1085 guard is off-band.", `<path class="chart-axis" d="M32 90H360"/>${label(78,62,"1080")}${label(196,62,"1085")}${label(314,62,"1090")}${label(78,121,"8 scaled kHz")}${label(196,144,"off-band")}${label(314,121,"16 scaled kHz")}${label(196,24,"Dial kHz")}`, "frequency mapping");
      break;
    case "rf-filtering":
      main = chart("The passband", "Shaded passband between two cutoff edges surrounds the tuned carrier.", spectrum([[7/16,.4],[8/16,.9],[9/16,.4],[14.6/16,.35],[1,.8]], [5.5/16,10.5/16]), "effective RF window");
      detail = chart("Nominal widths", "Three widths centered on the same carrier. Wide is 14, Med is 5 and Narrow is 3 scaled kilohertz.", `<path class="chart-grid" d="M196 20V155"/>${[[14, "WIDE", 49], [5, "MED", 94], [3, "NARROW", 139]].map(([w, name, y]) => {
        const width = Number(w) * 18;
        return `<path class="chart-wave" d="M${196-width/2} ${y}h${width}"/>${label(12,Number(y)+5,String(name),"start")}${label(378,Number(y)+5,w+" kHz","end")}`;
      }).join("")}`, "scaled bandwidth");
      break;
    case "bandwidth-and-sound-quality":
      main = chart("Give both sidebands room", "A narrow shaded window clips the outer parts of a broad message spectrum.", spectrum([[6.3/16,.2],[7/16,.4],[8/16,.9],[9/16,.4],[9.7/16,.2]], [6.5/16,9.5/16]), "voice-band sketch");
      detail = chart("A balanced repair", "Interference rejection and voice detail both feed the Task C check.", blocks(["Reject whistle", "Keep detail", "Check both"]), "two requirements");
      break;
    case "envelope-detection":
      main = chart("Catch the peaks", "The fast RF oscillation lies inside a slower dashed envelope.", timeAxis + baseline + curve(t => .48 + (.18+.13*Math.cos(4*Math.PI*t))*Math.cos(46*Math.PI*t)) + curve(t => .66+.13*Math.cos(4*Math.PI*t),"chart-envelope"), "relative amplitude");
      detail = chart("Diode and capacitor", "A teaching circuit shows the diode feeding parallel resistor and capacitor paths to ground. The software emulates the peak and decay behavior.", `<path class="chart-axis" d="M25 57H100 M126 57H320V66 M198 57V88 M198 104V139H320V102 M297 139V152 M287 152h20 M291 157h12 M320 92h22"/><path class="chart-wave" d="M100 44l24 13 -24 13Z M126 43V71 M183 88h30m-30 16h30 M320 66l-8 6 16 8 -16 8 16 8 -8 6"/>${label(39,35,"RF in")}${label(235,35,"Envelope")}${label(169,101,"C")}${label(353,88,"R")}`, "teaching circuit");
      break;
    case "rc-time-constant":
      main = chart("How fast does it let go?", "Three exponential capacitor discharges show fast, medium and slow decay from the same initial voltage.", timeAxis + curve(t => Math.exp(-7*t)) + curve(t => Math.exp(-3*t),"chart-envelope") + curve(t => Math.exp(-.9*t),"chart-sideband") + label(86,46,"fast") + label(197,71,"medium") + label(298,66,"slow"), "relative voltage");
      detail = chart("A logarithmic knob", "The time constant increases by factors of ten. Twenty microseconds is at zero travel, two hundred at half, two thousand at full travel.", `<path class="chart-axis" d="M36 92H356 M36 83v18 M196 83v18 M356 83v18"/>${label(36,69,"20")}${label(196,69,"200")}${label(356,69,"2000 µs","end")}${label(36,126,"0%")}${label(196,126,"50%")}${label(356,126,"100%")}`, "knob travel");
      break;
    case "audio-low-pass-filtering":
      main = chart("Keep the low end", "An illustrative low-pass curve gently rolls down around its cutoff.", shapeAxis + curve(t => 1/Math.sqrt(1+(t/.48)**16)) + '<path class="chart-envelope" d="M190 30V140"/>' + label(190,25,"cutoff"), "filter-shape guide");
      detail = chart("Listen after recovery", "Hiss is added before normalization, and the adjustable audio filter follows it.", blocks(["Detector", "+ Hiss", "Normalize", "Audio LPF", "Playback"]), "RC audio path");
      break;
    case "engineers-reference":
      main = chart("Write the units beside it", "Dial frequency, scaled RF frequency and recovered audio frequency belong to different scales.", `${label(28,42,"Dial","start")}${label(360,42,"600–1600 kHz","end")}<path class="chart-grid" d="M28 58H362"/>${label(28,83,"Simulation RF","start")}${label(360,83,"0–24 scaled kHz","end")}<path class="chart-grid" d="M28 99H362"/>${label(28,124,"Audio LPF","start")}${label(360,124,"1200–6000 Hz","end")}`, "reference scales");
      detail = chart("Confirm a useful setting", "Two valid renders are required for a confirmed result. Reading a held trace does not count as another render.", blocks(["Commit", "Measure", "Confirm"]), "task evidence");
      break;
  }
  left.innerHTML = main;
  right.innerHTML = detail;
}
