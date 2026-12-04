import { bpfEdgesHz } from "../config/frequencyPlan";
import {
  GUARD_DIAL_KHZ, RF_FILTER_TABLE, STATION_WINDOWS, audioLpfResponse, effectiveBandwidthHz, mapDialToScaled, rfFilterResponse,
  TASK_C, type RfBandwidthSetting,
} from "../receiver";
import {
  RC_TEACH, RC_TEACH_TAU_LIMIT_US, TEACH_A, TEACH_B, medianDbfs, rcTeachingTrace, teachingFilteredSpectrum,
  teachingInputSpectrum, type Spectrum,
} from "./notebook-teaching-data";

type Point = readonly [number, number];
/**
 * Provenance tag on every chart. "Illustrative" = concept sketch; "Analytic" = computed from a formula
 * or the shipped filter design; "Teaching example" = the shipped DSP run on a fixed teaching input.
 * None of these is the player's measurement (that is the analyzer CRT).
 *
 * Colours (notebook.css): Station A = blue-green (`chart-a`), adjacent Station B = brick red
 * (`chart-b`), noise = grey (`chart-noise`), RF passband = translucent green (`notebook-diagram-band`).
 */
type Tag = "Illustrative" | "Analytic" | "Teaching example";

function chart(title: string, description: string, contents: string, unit: string, tag: Tag = "Illustrative", height = 180, note = "") {
  return `<figure class="notebook-chart">
    <figcaption>${title}<span>${tag} · ${unit}</span></figcaption>
    <svg viewBox="0 0 392 ${height}" role="img" aria-label="${description}">${contents}</svg>${note ? `<p class="notebook-chart-note">${note}</p>` : ""}
  </figure>`;
}
/** A figure holding a compact HTML table (readable at small sizes; no SVG text). */
function tableFigure(title: string, tag: Tag, unit: string, head: readonly string[], rows: readonly (readonly string[])[], note = "", before = "") {
  return `<figure class="notebook-chart">
    <figcaption>${title}<span>${tag} · ${unit}</span></figcaption>${before}
    <table class="notebook-table"><thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((c, i) => i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`).join("")}</tr>`).join("")}</tbody></table>${note ? `<p class="notebook-chart-note">${note}</p>` : ""}
  </figure>`;
}
function path(points: readonly Point[], style = "chart-wave") {
  const d = points.map(([x, y], index) => `${index ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  return `<path class="${style}" d="${d}"/>`;
}
function label(x: number, y: number, text: string, anchor = "middle", cls = "") {
  return `<text${cls ? ` class="${cls}"` : ""} x="${x}" y="${y}" text-anchor="${anchor}">${text}</text>`;
}
function small(x: number, y: number, text: string, anchor = "middle", cls = "chart-small") {
  return label(x, y, text, anchor, cls);
}
function arrow(x1: number, y1: number, x2: number, y2: number, cls = "chart-axis") {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const h = (d: number) => `${(x2 - 6 * Math.cos(a + d)).toFixed(1)} ${(y2 - 6 * Math.sin(a + d)).toFixed(1)}`;
  return `<path class="${cls}" d="M${x1} ${y1}L${x2} ${y2}M${h(.45)}L${x2} ${y2}L${h(-.45)}"/>`;
}
function curve(fn: (t: number) => number, style = "chart-wave", [x0, x1, yBase, yScale] = [36, 356, 134, 94]) {
  return path(Array.from({ length: 321 }, (_, i) => [x0 + (x1 - x0) * i / 320, yBase - fn(i / 320) * yScale] as const), style);
}
function legendRow(y: number, items: readonly [string, string][], x = 40) {
  return items.map(([style, text]) => {
    const swatch = style === "notebook-diagram-band" ? `<rect class="${style}" x="${x}" y="${y - 9}" width="18" height="11"/>` : `<path class="${style}" d="M${x} ${y - 4}h18"/>`;
    const out = swatch + small(x + 24, y, text, "start");
    x += 36 + text.length * 5.9;
    return out;
  }).join("");
}
/** One block (two lines allowed with "|") and its centre x. */
function block(x: number, y: number, w: number, text: string, cls = "notebook-diagram-block") {
  const [a, b] = text.split("|");
  return `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="34" rx="4"/>`
    + (b ? small(x + w / 2, y + 14, a) + small(x + w / 2, y + 27, b, "middle", "chart-small chart-muted") : small(x + w / 2, y + 21, a));
}
/** A measurement tap marker on a connector, with its label at (lx, ly). */
function tap(x: number, y: number, text: string, lx = x, ly = y - 7, anchor = "middle") {
  return `<circle class="chart-tap" cx="${x}" cy="${y}" r="3.2"/>` + (text ? small(lx, ly, text, anchor, "chart-small chart-tap-label") : "");
}

/** Peak-hold resampling of a spectrum to one point per pixel column. */
function spectrumPath(s: Spectrum, x0: number, x1: number, fMax: number, y0: number, y1: number, dbLo: number, dbHi: number, style: string) {
  const cols = Math.round(x1 - x0);
  const best = new Float64Array(cols + 1).fill(-Infinity);
  for (let k = 0; k < s.freqHz.length; k++) {
    const f = s.freqHz[k];
    if (f > fMax) break;
    const c = Math.round((f / fMax) * cols);
    if (s.dbfs[k] > best[c]) best[c] = s.dbfs[k];
  }
  const pts: Point[] = [];
  for (let c = 0; c <= cols; c++) {
    const db = Math.max(dbLo, Math.min(dbHi, Number.isFinite(best[c]) ? best[c] : dbLo));
    pts.push([x0 + c, y1 - ((db - dbLo) / (dbHi - dbLo)) * (y1 - y0)]);
  }
  return path(pts, style);
}

/** Spectral lines of a single-tone AM station: carrier 1, sidebands m/2 (relative amplitude). */
function stationLines(fc: number, fm: number, m: number, cls: string, fx: (hz: number) => number, base: number, scale: number, dash = "") {
  return [[fc - fm, m / 2], [fc, 1], [fc + fm, m / 2]].map(([f, a]) =>
    `<path class="${cls}${dash}" d="M${fx(f).toFixed(1)} ${base}V${(base - a * scale).toFixed(1)}"/>`).join("");
}
function edgesOf(setting: RfBandwidthSetting, centreHz: number) {
  return bpfEdgesHz(centreHz, effectiveBandwidthHz(centreHz, RF_FILTER_TABLE[setting].bandwidthHz));
}
/** Analytic |H(f)| (linear) of the shipped RF filter as a path. */
function rfResponsePath(setting: RfBandwidthSetting, centreHz: number, fMin: number, fMax: number, fx: (hz: number) => number, base: number, scale: number) {
  const f = Float64Array.from({ length: 241 }, (_, i) => fMin + (fMax - fMin) * i / 240);
  const { magDb } = rfFilterResponse(centreHz, setting, f);
  return path(Array.from(f, (hz, i) => [fx(hz), base - 10 ** (magDb[i] / 20) * scale] as const), "chart-response");
}
const gainDbAt = (setting: RfBandwidthSetting, centreHz: number, hz: number) => rfFilterResponse(centreHz, setting, Float64Array.of(hz)).magDb[0];

// ---------------------------------------------------------------------------------------------
// Page 1 · Receiver Architecture
// ---------------------------------------------------------------------------------------------

function architecture() {
  const w = 84, gap = 18, x = (i: number) => 8 + i * (w + gap);
  const rows = [
    ["RF input|A + B + noise", "RF filter|band-pass", "RC detector|diode + RC", "Fixed filters|2.5 kHz LPF, 20 Hz HPF"],
    ["+ Hiss|RC mode only", "Normalize|peak −3 dBFS", "Audio LPF|1200–6000 Hz", "DSP buffer|offline render"],
    ["Playback gain|volume", "Speaker|"],
  ];
  const ys = [28, 104, 180];
  let body = "";
  rows.forEach((row, r) => row.forEach((name, i) => {
    body += block(x(i), ys[r], w, name.replace(/\|$/, ""));
    if (i < row.length - 1) body += arrow(x(i) + w, ys[r] + 17, x(i + 1), ys[r] + 17);
  }));
  // Row turns: end of row -> start of next row.
  for (const r of [0, 1]) body += `<path class="chart-axis" d="M${x(3) + w / 2} ${ys[r] + 34}V${ys[r] + 52}H${x(0) + w / 2}"/>` + arrow(x(0) + w / 2, ys[r] + 52, x(0) + w / 2, ys[r + 1]);
  // Measurement taps (where the analyzer samples).
  // Labels sit above each row, centred on the gap, so they never cover block text.
  body += tap(x(0) + w + 9, ys[0] + 17, "RF in", x(0) + w + 9, ys[0] - 5) + tap(x(1) + w + 9, ys[0] + 17, "RF out", x(1) + w + 9, ys[0] - 5)
    + tap(x(2) + w + 9, ys[0] + 17, "Detector raw", x(2) + w + 9, ys[0] - 5)
    + tap(x(3) + w / 2, ys[0] + 46, "Post-chain", x(3) + w / 2 - 7, ys[0] + 50, "end")
    + tap(x(1) + w + 9, ys[1] + 17, "LPF in", x(1) + w + 9, ys[1] - 5) + tap(x(2) + w + 9, ys[1] + 17, "Audio out", x(2) + w + 9, ys[1] - 5);
  body += small(x(2), ys[2] + 14, "The DSP ends at the buffer;", "start") + small(x(2), ys[2] + 28, "volume only scales playback.", "start");
  return chart("One path, antenna to speaker", "Receiver path in RC mode: RF input with stations A, B and noise, RF filter, RC detector, fixed 2.5 kilohertz low-pass and 20 hertz high-pass filters, added test hiss, normalize, adjustable Audio LPF, DSP buffer, playback gain and speaker. Dots mark the analyzer's measurement points.",
    body, "RC mode · dots = analyzer taps", "Illustrative", 224,
    "The RC detector is a digital model of a diode charging a capacitor and an R discharging it. Hiss and the Audio LPF run in RC mode only. Turning the volume up does not change any DSP measurement.");
}

function renderPaths() {
  return tableFigure("Which path is running?", "Illustrative", "from the current code", ["Situation", "RF input", "Detector", "Hiss + Audio LPF"], [
    ["Story B, C", "Stations A + B + noise", "Ideal rectifier", "No"],
    ["Story D, E", "Service test tone only", "RC", "Yes"],
    ["Nov. 4 broadcast", "Speech on A, B, lighter noise", "RC (your settings)", "Yes"],
    ["Free Mode", "Stations A + B + noise", "RC", "Yes"],
  ], "The ideal rectifier path is RF filter → |x| → the same fixed filters → Normalize. Every path ends in a DSP buffer, then playback gain.");
}

// ---------------------------------------------------------------------------------------------
// Page 2 · Using the Service Analyzer
// ---------------------------------------------------------------------------------------------

function analyzerViews() {
  const names = ["RF|filter", "RC|detector", "Fixed|filters", "Hiss +|Normalize", "Audio|LPF"];
  const w = 58, gap = 18, x = (i: number) => 16 + i * (w + gap);
  let strip = "";
  names.forEach((n, i) => {
    strip += block(x(i), 30, w, n);
    strip += arrow(i ? x(i) - gap : 4, 47, x(i), 47);
  });
  strip += arrow(x(4) + w, 47, 388, 47);
  // Tap positions: before the first block, in each gap, after the last block.
  const taps = [8, ...[1, 2, 3, 4].map((i) => x(i) - gap / 2), 382];
  const tapNames = ["RF in", "RF out", "Det. raw", "Post-chain", "LPF in", "LPF out"];
  tapNames.forEach((t, i) => {
    const anchor = i === 0 ? "start" : i === 5 ? "end" : "middle";
    strip += tap(taps[i], 47, "") + small(i === 0 ? 2 : i === 5 ? 390 : taps[i], i % 2 ? 80 : 22, t, anchor);
  });
  const svg = `<svg viewBox="0 0 392 88" role="img" aria-label="Measurement points: RF in before the RF filter, RF out after it, detector raw after the detector, post-chain after the fixed filters, LPF in after hiss and normalize, LPF out after the Audio LPF.">${strip}</svg>`;
  return tableFigure("Where each view measures", "Illustrative", "from the current code", ["View", "Measures", "COMPARE adds"], [
    ["RF Spectrum", "RF out spectrum + filter response", "RF in spectrum"],
    ["AM Waveform", "RF out, in time", "Model envelope"],
    ["Detector Output", "Detector raw + post-chain", "Aligned reference (RC)"],
    ["Audio Output", "LPF out (RC mode)", "LPF in"],
    ["Audio Spectrum", "LPF in + LPF out spectra", "Analytic LPF response"],
  ], "Without the RC detector, Audio Output shows playback vs before-normalize and Audio Spectrum is unavailable.", svg);
}

function heldReading() {
  const geo = (x0: number, x1: number) => [x0, x1, 108, 34] as [number, number, number, number];
  const body = `<path class="chart-axis" d="M30 34V140H186 M212 34V140H368"/>`
    + curve(t => .55 + .55 * Math.sin(4 * Math.PI * t), "chart-wave", geo(30, 186))
    + curve(t => .5 + .3 * Math.sin(4 * Math.PI * t + .4), "chart-envelope", geo(212, 368))
    + small(108, 160, "HOLD on: only the frozen reading") + small(290, 160, "HOLD off: frozen reading cleared")
    + small(108, 174, "(new renders continue, not drawn)") + small(290, 174, "latest reading appears")
    + legendRow(18, [["chart-wave", "Held (frozen)"], ["chart-envelope", "Latest reading"]]);
  return chart("What HOLD does", "With HOLD on, the screen shows only the held reading while new renders continue unseen. Turning HOLD off clears it and shows the latest reading. The two are never drawn together.",
    body, "two moments, not one screen", "Illustrative", 182,
    "To compare: note the held shape, release HOLD, then look at the new one.");
}

// ---------------------------------------------------------------------------------------------
// Page 3 · Signal and Noise
// ---------------------------------------------------------------------------------------------

function threeSignals() {
  const src = [["Wanted station A", "chart-block-a"], ["Adjacent station B", "chart-block-b"], ["RF noise", "chart-block-noise"]] as const;
  let body = "";
  src.forEach(([name, cls], i) => {
    const y = 18 + i * 48;
    body += `<rect class="notebook-diagram-block ${cls}" x="10" y="${y}" width="128" height="32" rx="4"/>` + small(74, y + 20, name);
    body += arrow(138, y + 16, 196, 82);
  });
  body += `<circle class="notebook-diagram-block" cx="212" cy="84" r="16"/>${label(212, 89, "+")}` + arrow(228, 84, 262, 84)
    + block(262, 67, 120, "RF filter|keeps a window");
  return chart("Three signals entering the receiver", "Wanted station A, adjacent station B and RF noise are added together before the RF filter.", body, "what reaches the RF filter", "Illustrative", 162);
}

function signalAndNoise() {
  const s = teachingInputSpectrum();
  const [x0, x1, y0, y1] = [40, 356, 30, 130];
  const fx = (hz: number) => x0 + (hz / 24000) * (x1 - x0);
  const dy = (db: number) => y1 - ((db + 90) / 90) * (y1 - y0);
  const floor = medianDbfs(s);
  const marks = (fc: number, fm: number, cls: string) => [fc - fm, fc, fc + fm].map((f) => `<path class="${cls}" d="M${fx(f).toFixed(1)} ${y0 - 4}v6"/>`).join("");
  return chart("Spectrum of the RF input", `Teaching spectrum: station A carrier ${TEACH_A.hz / 1000} scaled kilohertz with sidebands, station B at ${TEACH_B.hz / 1000} with sidebands, and the noise floor near ${floor.toFixed(0)} dBFS.`,
    `<path class="chart-axis" d="M${x0} ${y0}V${y1}H${x1}"/>` + spectrumPath(s, x0, x1, 24000, y0, y1, -90, 0, "chart-input-strong")
    + `<path class="chart-noise" d="M${x0} ${dy(floor).toFixed(1)}H${x1}"/>`
    + marks(TEACH_A.hz, TEACH_A.tone, "chart-a") + marks(TEACH_B.hz, TEACH_B.tone, "chart-b")
    + small(fx(TEACH_A.hz), y0 - 9, "A", "middle", "chart-small chart-a-text") + small(fx(TEACH_B.hz), y0 - 9, "B", "middle", "chart-small chart-b-text")
    + small(x1, dy(floor) - 4, `noise floor ≈ ${floor.toFixed(0)} dBFS`, "end", "chart-small chart-noise-text")
    + [0, 8, 16, 24].map((k) => small(fx(k * 1000), 145, String(k))).join("") + small(x1, 158, "scaled kHz", "end")
    + [0, -45, -90].map((db) => small(x0 - 4, dy(db) + 4, String(db), "end")).join("") + small(x0 - 4, 16, "dBFS", "end"),
    "dBFS vs scaled kHz", "Teaching example", 162,
    `Fixed test tones (A ${TEACH_A.tone} Hz, B ${TEACH_B.tone} Hz), not speech. 0 dBFS = a full-scale sine (Hann FFT, amplitude-corrected). The RF filter cannot remove noise inside its own window.`);
}

// ---------------------------------------------------------------------------------------------
// Page 4 · Frequency Tuning
// ---------------------------------------------------------------------------------------------

function movingWindow() {
  const [x0, x1] = [30, 372];
  const fMin = 3000, fMax = 19000;
  const fx = (hz: number) => x0 + ((Math.max(fMin, hz) - fMin) / (fMax - fMin)) * (x1 - x0);
  let body = "";
  [[1076, "Before · dial 1076"], [1080, "After · dial 1080"]].forEach(([dial, title], i) => {
    const base = 74 + i * 70;
    const centre = mapDialToScaled(dial as number).centreHz;
    const [lo, hi] = edgesOf("medium", centre);
    body += `<rect class="notebook-diagram-band" x="${fx(lo).toFixed(1)}" y="${base - 46}" width="${(fx(hi) - fx(lo)).toFixed(1)}" height="46"/>`;
    body += `<path class="chart-axis" d="M${x0} ${base}H${x1}"/>`;
    body += stationLines(TEACH_A.hz, TEACH_A.tone, TEACH_A.m, "chart-a", fx, base, 40) + stationLines(TEACH_B.hz, TEACH_B.tone, TEACH_B.m, "chart-b", fx, base, 40);
    body += small(x0, base - 50, String(title), "start") + small(fx(centre), base + 12, `window ${(centre / 1000).toFixed(1)}`);
  });
  body += [4, 8, 12, 16].map((k) => small(fx(k * 1000), 172, String(k))).join("") + small(x1, 172, "scaled kHz", "end");
  return chart("Tuning moves the window, not the stations", "Two moments: at dial 1076 the MED window is centred on 6.4 scaled kilohertz and leaves out station A's upper sideband; at 1080 it is centred on 8 and passes all of A. Stations A and B stay where they are.",
    body + legendRow(12, [["chart-a", "Station A"], ["chart-b", "Station B"], ["notebook-diagram-band", "MED window"]], 150), "relative amplitude vs scaled kHz", "Analytic", 178);
}

function frequencyMapping() {
  const [lo, hi] = [1072, 1098];
  const dx = (khz: number) => 30 + ((khz - lo) / (hi - lo)) * 332;
  const sx = (hz: number) => 30 + ((hz - 4000) / 16000) * 332;
  let lines = "";
  for (const w of STATION_WINDOWS) {
    const edges = [w.lowerKhz, w.dialKhz, w.upperKhz];
    const scaled = edges.map((d) => mapDialToScaled(d).centreHz);
    lines += `<rect class="notebook-diagram-band" x="${dx(w.lowerKhz)}" y="38" width="${dx(w.upperKhz) - dx(w.lowerKhz)}" height="12"/>`;
    lines += `<rect class="notebook-diagram-band" x="${sx(scaled[0])}" y="112" width="${sx(scaled[2]) - sx(scaled[0])}" height="12"/>`;
    edges.forEach((d, i) => {
      lines += `<path class="${i === 1 ? "chart-wave" : "chart-grid"}" d="M${dx(d)} 50L${sx(scaled[i])} 112"/>`;
      // Window edges are labelled inside their own window, so 1084 and 1086 never collide at the guard.
      lines += small(dx(d) + (i === 0 ? 3 : i === 2 ? -3 : 0), i === 1 ? 32 : 62, String(d), i === 0 ? "start" : i === 2 ? "end" : "middle");
      lines += small(sx(scaled[i]), 138, (scaled[i] / 1000).toFixed(1));
    });
  }
  const slope = STATION_WINDOWS[0].hzPerDialKhz / 1000;
  return chart("Dial kHz to scaled kHz", `Two windows only: dial ${STATION_WINDOWS[0].lowerKhz}–${STATION_WINDOWS[0].upperKhz} maps to 6.0–9.6 scaled kilohertz, ${STATION_WINDOWS[1].lowerKhz}–${STATION_WINDOWS[1].upperKhz} to 14.4–18.0, both ${slope} scaled kilohertz per dial kilohertz. ${GUARD_DIAL_KHZ} and everything else is off-band.`,
    `<path class="chart-axis" d="M30 50H362 M30 112H362"/>` + lines
    + `<path class="chart-envelope" d="M${dx(GUARD_DIAL_KHZ)} 38V70"/>` + small(dx(GUARD_DIAL_KHZ), 32, String(GUARD_DIAL_KHZ)) + small(dx(GUARD_DIAL_KHZ), 84, "guard")
    + small(30, 18, "Dial kHz", "start") + small(30, 160, "Scaled kHz (simulation only)", "start"),
    `${slope} scaled kHz per dial kHz`, "Analytic", 166,
    `RRL rule: only these two windows are on-band. ${GUARD_DIAL_KHZ} is the game’s off-band guard; off-band positions play noise only.`);
}

// ---------------------------------------------------------------------------------------------
// Page 6 · RF Filtering
// ---------------------------------------------------------------------------------------------

function passband() {
  const [x0, x1, base, scale] = [30, 372, 128, 92];
  const fMax = 20000;
  const fx = (hz: number) => x0 + (hz / fMax) * (x1 - x0);
  const [lo, hi] = edgesOf("medium", TEACH_A.hz);
  const atB = gainDbAt("medium", TEACH_A.hz, TEACH_B.hz);
  const body = `<rect class="notebook-diagram-band" x="${fx(lo).toFixed(1)}" y="${base - scale}" width="${(fx(hi) - fx(lo)).toFixed(1)}" height="${scale}"/>`
    + `<path class="chart-axis" d="M${x0} ${base - scale - 4}V${base}H${x1}"/>`
    + rfResponsePath("medium", TEACH_A.hz, 50, fMax, fx, base, scale)
    + stationLines(TEACH_A.hz, TEACH_A.tone, TEACH_A.m, "chart-a", fx, base, scale * .9) + stationLines(TEACH_B.hz, TEACH_B.tone, TEACH_B.m, "chart-b", fx, base, scale * .9)
    + [0, 4, 8, 12, 16, 20].map((k) => small(fx(k * 1000), base + 13, String(k))).join("") + small(x1, base + 26, "scaled kHz", "end")
    + small(x0 - 4, base - scale + 4, "1", "end") + small(x0 - 4, base + 4, "0", "end")
    + small(fx(TEACH_B.hz), base - scale * .9 - 6, `|H| here ≈ ${atB.toFixed(0)} dB`, "middle", "chart-small chart-b-text")
    + legendRow(14, [["chart-a", "A"], ["chart-b", "B"], ["chart-response", "|H(f)| MED"], ["notebook-diagram-band", "−3 dB band"]], 120);
  return chart("The passband · MED at dial 1080", `Station A at 7, 8 and 9 and station B at 14.6, 16 and 17.4 scaled kilohertz. The shaded MED band spans ${(lo / 1000).toFixed(1)} to ${(hi / 1000).toFixed(1)}. The filter response falls gradually outside it.`,
    body, "relative amplitude and linear gain", "Analytic", 160,
    "The shaded band is where gain stays within 3 dB. Outside it the response falls off gradually, so B is weakened, not erased.");
}

function rfBandwidth() {
  const input = teachingInputSpectrum();
  const settings: [RfBandwidthSetting, string][] = [["wide", "WIDE"], ["medium", "MED"], ["narrow", "NARROW"]];
  const [x0, x1] = [62, 356];
  const fMax = 20000;
  const fx = (hz: number) => x0 + (hz / fMax) * (x1 - x0);
  let body = "";
  settings.forEach(([setting, name], i) => {
    const top = 26 + i * 50;
    const bottom = top + 40;
    const { spectrum, edgesHz } = teachingFilteredSpectrum(setting);
    body += `<rect class="notebook-diagram-band" x="${fx(edgesHz[0])}" y="${top}" width="${fx(edgesHz[1]) - fx(edgesHz[0])}" height="${bottom - top}"/>`;
    body += `<path class="chart-axis" d="M${x0} ${top}V${bottom}H${x1}"/>`;
    body += spectrumPath(input, x0, x1, fMax, top, bottom, -90, 0, "chart-input");
    body += spectrumPath(spectrum, x0, x1, fMax, top, bottom, -90, 0, "chart-wave");
    body += small(8, top + 16, name, "start") + small(8, top + 30, `${((edgesHz[1] - edgesHz[0]) / 1000).toFixed(1)} kHz`, "start");
  });
  body += [0, 8, 16, 20].map((k) => small(fx(k * 1000), 188, String(k))).join("") + small(x1, 200, "scaled kHz", "end");
  body += legendRow(14, [["chart-input", "Same input"], ["chart-wave", "After RF filter"], ["notebook-diagram-band", "−3 dB band"]], 62);
  return chart("One input, three bandwidths", "The same teaching input passed through the shipped RF filter tuned to 8 scaled kilohertz at WIDE, MED and NARROW, each panel 0 to minus 90 dBFS.",
    body, "0 to −90 dBFS per panel", "Teaching example", 204,
    "Computed by the real RF filter from one fixed input. Your own reading is on the analyzer’s RF Spectrum view.");
}

// ---------------------------------------------------------------------------------------------
// Page 7 · Bandwidth and Sound Quality
// ---------------------------------------------------------------------------------------------

function sidebandReach() {
  const [x0, x1, base, scale] = [30, 372, 128, 88];
  const fMin = 4000, fMax = 18500;
  const fx = (hz: number) => x0 + ((hz - fMin) / (fMax - fMin)) * (x1 - x0);
  const [lo, hi] = edgesOf("narrow", TEACH_A.hz);
  const loss = (hz: number) => -gainDbAt("narrow", TEACH_A.hz, hz);
  const body = `<rect class="notebook-diagram-band" x="${fx(lo).toFixed(1)}" y="${base - scale}" width="${(fx(hi) - fx(lo)).toFixed(1)}" height="${scale}"/>`
    + `<path class="chart-axis" d="M${x0} ${base}H${x1}"/>`
    + rfResponsePath("narrow", TEACH_A.hz, fMin, fMax, fx, base, scale)
    + stationLines(TEACH_A.hz, 1000, TEACH_A.m, "chart-a", fx, base, scale * .85)
    + stationLines(TEACH_A.hz, 1700, TEACH_A.m, "chart-a", fx, base, scale * .85, " chart-faint")
    + stationLines(TEACH_B.hz, TEACH_B.tone, TEACH_B.m, "chart-b", fx, base, scale * .85)
    + small(fx(9700) + 5, base - scale * .4 - 8, `9.7 (1.7 kHz): −${loss(9700).toFixed(1)} dB`, "start", "chart-small chart-a-text")
    + small(fx(9700) + 5, base - scale * .4 + 6, `9 (1 kHz): −${loss(9000).toFixed(1)} dB`, "start", "chart-small chart-a-text")
    + [6.3, 8, 9.7, 16].map((k) => small(fx(k * 1000), base + 13, String(k))).join("") + small(x1, base + 26, "scaled kHz", "end")
    + legendRow(14, [["chart-a", "A · 1 kHz"], ["chart-a chart-faint", "A · 1.7 kHz"], ["chart-b", "B"], ["chart-response", "NARROW |H|"]], 40);
  return chart("Higher audio reaches further out", "Station A at 8 scaled kilohertz with sidebands for a 1 kilohertz tone at 7 and 9, and for a 1.7 kilohertz tone at 6.3 and 9.7. The NARROW response cuts the outer pair harder. Station B is separate interference.",
    body, "line heights illustrative; dB from the real filter", "Analytic", 160,
    "Each audio frequency puts a sideband pair that far from the carrier. NARROW keeps 1 kHz but weakens 1.7 kHz.");
}

function balanceFlow() {
  const body = block(126, 8, 140, "Choose bandwidth")
    + arrow(170, 42, 90, 62) + arrow(222, 42, 302, 62)
    + block(14, 62, 152, `Interference rejection|DIR ≥ ${TASK_C.dirMinDb} dB`) + block(226, 62, 152, `Voice fidelity|1700 Hz ≥ ${TASK_C.fidelity1700MinDb} dB`)
    + small(196, 83, "and") + arrow(90, 96, 170, 116) + arrow(302, 96, 222, 116)
    + block(126, 116, 140, "Both acceptable?")
    + arrow(196, 150, 196, 168) + small(204, 162, "Yes", "start") + block(126, 168, 140, "Keep the setting")
    + `<path class="chart-axis" d="M126 133H6V25"/>` + arrow(6, 25, 126, 25)
    + small(10, 166, "No: adjust and", "start") + small(10, 180, "measure again", "start");
  return chart("Check both together", "Choose a bandwidth, then check interference rejection and voice fidelity side by side. If both are acceptable keep the setting; otherwise adjust and measure again.",
    body, `Task C thresholds (Story Mode)`, "Illustrative", 206);
}

// ---------------------------------------------------------------------------------------------
// Page 8 · Envelope Detection
// ---------------------------------------------------------------------------------------------

function detectionStages() {
  const rows: [string, (t: number) => number, string][] = [
    ["AM at the detector input", (t) => (1 + .6 * Math.cos(4 * Math.PI * t)) * Math.cos(48 * Math.PI * t), "chart-input-strong"],
    ["Detector raw: peaks held, ripple + DC", (t) => {
      const env = 1 + .6 * Math.cos(4 * Math.PI * t);
      return env - .16 * ((t * 24) % 1);
    }, "chart-wave"],
    ["Post-chain: ripple and DC removed", (t) => .6 * Math.cos(4 * Math.PI * t), "chart-wave"],
  ];
  let body = "";
  rows.forEach(([name, fn, cls], i) => {
    const mid = 40 + i * 52;
    body += `<path class="chart-grid" d="M36 ${mid}H356"/>` + curve(fn, cls, [36, 356, mid, 13]) + small(36, mid - 24, name, "start");
  });
  return chart("From AM wave to envelope", "Three stages: the AM wave entering the detector, the raw detector output that follows the peaks with carrier ripple and a DC offset, and the post-chain output with ripple and DC removed.",
    body, "relative amplitude", "Illustrative", 166,
    "Raw output sits above zero (DC) and shows carrier ripple. The fixed 2.5 kHz low-pass smooths the ripple; the 20 Hz high-pass removes the DC.");
}

function detectorCircuit() {
  return chart("Diode, capacitor, resistor", "A diode feeds a capacitor and resistor in parallel to ground. The diode passes the positive peaks, the capacitor charges to them, the resistor discharges it, and the capacitor voltage is the envelope output.",
    `<path class="chart-axis" d="M25 57H100 M126 57H320V66 M198 57V88 M198 104V139H320V102 M297 139V152 M287 152h20 M291 157h12 M320 92h22"/><path class="chart-wave" d="M100 44l24 13 -24 13Z M126 43V71 M183 88h30m-30 16h30 M320 66l-8 6 16 8 -16 8 16 8 -8 6"/>`
      + small(30, 47, "RF in", "start") + small(113, 34, "diode: passes peaks") + small(176, 100, "C charges", "end")
      + small(344, 80, "R discharges", "start") + small(250, 47, "envelope out (raw)") + small(198, 172, "τ = RC sets how fast C lets go"),
    "teaching circuit", "Illustrative", 178,
    "The game computes this in software; it is not a circuit simulation.");
}

// ---------------------------------------------------------------------------------------------
// Page 9 · RC Time Constant
// ---------------------------------------------------------------------------------------------

function rcComparison() {
  const cases: [number, string][] = [[20, "too small: ripple"], [200, "suitable"], [2000, "too large: diagonal clipping"]];
  const [x0, x1] = [40, 356];
  let body = "";
  cases.forEach(([tau, verdict], i) => {
    const top = 26 + i * 56;
    const zero = top + 34;
    const scale = 9.5;
    const { rf, envelope, detector } = rcTeachingTrace(tau);
    const step = (x1 - x0) / (rf.length - 1);
    const pts = (a: Float32Array) => Array.from(a, (v, k) => [x0 + k * step, zero - v * scale] as const);
    body += `<path class="chart-grid" d="M${x0} ${zero}H${x1}"/>`;
    body += path(pts(rf), "chart-input") + path(pts(envelope), "chart-envelope") + path(pts(detector), "chart-wave");
    body += small(x0, top - 2, `τ = ${tau} µs · ${verdict}`, "start");
  });
  body += small(x0, 198, "0") + small(x1, 198, `${RC_TEACH.windowMs} ms`, "end");
  body += legendRow(12, [["chart-input", "RF in"], ["chart-envelope", "Ideal envelope"], ["chart-wave", "RC raw output"]], 150);
  return chart("Too small, suitable, too large", `Raw RC detector output for one AM tone, carrier ${RC_TEACH.carrierHz / 1000} kilohertz, m ${RC_TEACH.m}, tone ${RC_TEACH.toneHz} hertz, at 20, 200 and 2000 microseconds.`,
    body, `fc ${RC_TEACH.carrierHz / 1000} kHz · m ${RC_TEACH.m} · fm ${RC_TEACH.toneHz} Hz`, "Teaching example", 202,
    `For this example only: no clipping while τ ≤ √(1−m²)/(2π·fm·m) ≈ ${Math.round(RC_TEACH_TAU_LIMIT_US)} µs. The game judges the smoothed post-chain trace with its own signal.`);
}

function logKnob() {
  return chart("Side note: a logarithmic knob", "The time constant increases by factors of ten. Twenty microseconds is at zero travel, two hundred at half, two thousand at full travel.",
    `<path class="chart-axis" d="M36 62H356 M36 53v18 M196 53v18 M356 53v18"/>${label(36, 40, "20")}${label(196, 40, "200")}${label(356, 40, "2000 µs", "end")}${small(36, 92, "0%")}${small(196, 92, "50%")}${small(356, 92, "100%", "end")}`,
    "knob travel → τ", "Analytic", 104);
}

// ---------------------------------------------------------------------------------------------
// Page 10 · Audio Low-pass Filtering
// ---------------------------------------------------------------------------------------------

function lpfResponses() {
  const [x0, x1, y0, y1] = [44, 372, 28, 128];
  const fMax = 10000, dbLo = -40;
  const fx = (hz: number) => x0 + (hz / fMax) * (x1 - x0);
  const dy = (db: number) => y0 + (Math.min(0, Math.max(dbLo, db)) / dbLo) * (y1 - y0);
  const f = Float64Array.from({ length: 201 }, (_, i) => 20 + (fMax - 20) * i / 200);
  const cut = [[1500, "chart-wave"], [3000, "chart-response"]] as const;
  let body = `<rect class="chart-noise-band" x="${fx(3000)}" y="${y0}" width="${fx(10000) - fx(3000)}" height="${y1 - y0}"/>`
    + `<path class="chart-axis" d="M${x0} ${y0}V${y1}H${x1}"/>`;
  for (const [hz, cls] of cut) {
    const { magDb } = audioLpfResponse(hz, f);
    body += path(Array.from(f, (v, i) => [fx(v), dy(magDb[i])] as const), cls);
  }
  body += `<path class="chart-grid" d="M${x0} ${dy(-3)}H${x1}"/>` + small(x1, dy(-3) - 3, "−3 dB = cutoff", "end");
  body += [1000, 1700].map((hz) => `<path class="chart-a" d="M${fx(hz)} ${y0}V${y1}"/>`).join("") + small(fx(1350), y1 + 25, "voice checks 1000 / 1700 Hz", "middle", "chart-small chart-a-text");
  body += small(fx(6500), y0 + 14, "test hiss 3–10 kHz", "middle", "chart-small chart-noise-text");
  body += [0, 2, 4, 6, 8, 10].map((k) => small(fx(k * 1000), y1 + 12, String(k))).join("") + small(x1, y1 + 25, "kHz", "end");
  body += [0, -20, -40].map((db) => small(x0 - 4, dy(db) + 4, String(db), "end")).join("") + small(x0 - 4, 16, "dB", "end");
  body += legendRow(14, [["chart-wave", "cutoff 1500 Hz"], ["chart-response", "cutoff 3000 Hz"]], 150);
  return chart("Where the cutoff sits", "Responses of the shipped eighth-order Audio LPF at 1500 and 3000 hertz cutoff, gain 0 to minus 40 dB. The voice checks at 1000 and 1700 hertz and the 3 to 10 kilohertz test hiss band are marked.",
    body, "gain dB vs audio kHz", "Analytic", 160,
    "Range 1200–6000 Hz. A low cutoff also dims 1700 Hz; a high cutoff lets more hiss through.");
}

function audioPath() {
  const w = 112, x = (i: number) => 8 + i * (w + 16);
  const rows = [["Post-chain|from the detector", "+ Hiss|RRL test noise", "Normalize|peak −3 dBFS"], ["Audio LPF|your cutoff", "DSP buffer|render result", "Playback gain|your volume"]];
  let body = "";
  rows.forEach((row, r) => row.forEach((n, i) => {
    body += block(x(i), 14 + r * 70, w, n);
    if (i < 2) body += arrow(x(i) + w, 31 + r * 70, x(i + 1), 31 + r * 70);
  }));
  body += `<path class="chart-axis" d="M${x(2) + w / 2} 48V66H${x(0) + w / 2}"/>` + arrow(x(0) + w / 2, 66, x(0) + w / 2, 84);
  return chart("After the detector", "Post-chain output, added test hiss, normalize, Audio LPF, DSP buffer and playback gain, in that order.",
    body, "RC mode", "Illustrative", 126,
    "The hiss is a seeded 3–10 kHz test noise the game adds, not something every RC circuit makes. Normalize scales each render to a −3 dBFS peak; your volume is separate playback gain.");
}

// ---------------------------------------------------------------------------------------------
// Page 11 · Engineer's Reference
// ---------------------------------------------------------------------------------------------

function referenceTable() {
  const nominal = (s: RfBandwidthSetting) => `${RF_FILTER_TABLE[s].bandwidthHz / 1000} scaled kHz`;
  return tableFigure("Units and game settings", "Analytic", "current values", ["Quantity", "Unit / range"], [
    ["Dial frequency", "600–1600 dial kHz, 1 kHz steps (stations only in two windows)"],
    ["Simulated RF", "scaled kHz (0–24)"],
    ["Spectrum level", "dBFS"],
    ["Filter gain / loss", "dB"],
    ["RC time constant", "20–2000 µs"],
    ["Audio LPF cutoff", "1200–6000 Hz"],
    ["WIDE / MED / NARROW", `${nominal("wide")} / ${nominal("medium")} / ${nominal("narrow")} nominal`],
  ], "Nominal widths can shrink near a window edge, and the actual −3 dB band depends on the filter design.");
}

function confirmFlow() {
  const body = block(10, 20, 82, "Commit|a setting") + arrow(92, 37, 106, 37)
    + block(106, 20, 82, "Measure|fresh render") + arrow(188, 37, 202, 37)
    + block(202, 20, 82, "Pass?") + arrow(284, 37, 298, 37) + small(291, 30, "yes")
    + block(298, 20, 86, "Pass again|2nd render")
    + arrow(341, 54, 341, 80) + block(270, 80, 114, "Confirmed")
    + `<path class="chart-axis" d="M243 54V100H51V54"/>` + arrow(51, 60, 51, 54) + small(147, 115, "no: adjust and commit again")
    + small(196, 138, "Two passes in a row is a Story Mode rule, not physics.");
  return chart("Confirming a setting", "Commit a setting, take a fresh measurement. If it passes, a second fresh render must pass too before it is confirmed. If not, adjust and commit again.",
    body, "Story Mode task evidence", "Illustrative", 146);
}

export function paintNotebookDiagrams(id: string, left: HTMLElement, right: HTMLElement) {
  const pages: Record<string, () => [string, string]> = {
    "receiver-architecture": () => [architecture(), renderPaths()],
    "using-the-service-analyzer": () => [analyzerViews(), heldReading()],
    "signal-and-noise": () => [threeSignals(), signalAndNoise()],
    "frequency-tuning": () => [movingWindow(), frequencyMapping()],
    "rf-filtering": () => [passband(), rfBandwidth()],
    "bandwidth-and-sound-quality": () => [sidebandReach(), balanceFlow()],
    "envelope-detection": () => [detectionStages(), detectorCircuit()],
    "rc-time-constant": () => [rcComparison(), logKnob()],
    "audio-low-pass-filtering": () => [lpfResponses(), audioPath()],
    "engineers-reference": () => [referenceTable(), confirmFlow()],
  };
  const [main, detail] = pages[id]?.() ?? ["", ""];
  left.innerHTML = main;
  right.innerHTML = detail;
}
