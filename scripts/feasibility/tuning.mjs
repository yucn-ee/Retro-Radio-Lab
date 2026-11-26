// NON-SHIPPED. Feasibility: 1 kHz dial step, local windows, RF band-pass boundary policy,
// near-sideband retention (1.7 kHz), Task B tuning loss, Task C storm scenario.
// Run: node scripts/feasibility/tuning.mjs   (double precision, no Web Audio, no new dependency)
import {
  FS, applySos, toneStation, add, toneAmp, peakAbs, m1Detector,
  designButterworthBandpass, sosResponse, gainDbAt, db20, fmt,
} from "./lib.mjs";

const NYQ = 24000;
const MARGIN = 500; // minimum distance of every filter edge to 0 Hz and to Nyquist
const N = 48000;
const out = [];
const log = (s = "") => out.push(s);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// ---------- mapping (candidate rule of record) ----------
const HZ_PER_KHZ = 400;
const WINDOW_A = [1075, 1084]; // 10 positions, carrier 8000 at 1080
const WINDOW_B = [1086, 1095]; // 10 positions, carrier 16000 at 1090
const GUARD = 1085;
function mapDial(d) {
  if (d >= WINDOW_A[0] && d <= WINDOW_A[1]) return { onBand: true, station: "A", centre: 8000 + HZ_PER_KHZ * (d - 1080) };
  if (d >= WINDOW_B[0] && d <= WINDOW_B[1]) return { onBand: true, station: "B", centre: 16000 + HZ_PER_KHZ * (d - 1090) };
  // off-band: explicit result; the held centre keeps the filter graph valid and the overlay continuous
  const centre = d <= GUARD
    ? clamp(8000 + HZ_PER_KHZ * (d - 1080), 6000, 9600)
    : clamp(16000 + HZ_PER_KHZ * (d - 1090), 14400, 18000);
  return { onBand: false, station: null, centre };
}

const NOMINAL = { wide: [14000, 3], medium: [5000, 4], narrow: [3000, 4] };
function effectiveBw(setting, centre) {
  const [bw] = NOMINAL[setting];
  return Math.min(bw, 2 * (centre - MARGIN), 2 * (NYQ - MARGIN - centre));
}
function design(setting, centre) {
  const [, sec] = NOMINAL[setting];
  const bw = effectiveBw(setting, centre);
  return { bw, sec, sos: designButterworthBandpass(FS, centre - bw / 2, centre + bw / 2, sec), lo: centre - bw / 2, hi: centre + bw / 2 };
}
function poleRadius(sos) {
  let r = 0;
  for (const [, , , a1, a2] of sos) {
    const disc = a1 * a1 - 4 * a2;
    const rad = disc < 0 ? Math.sqrt(a2) : Math.max(Math.abs((-a1 + Math.sqrt(disc)) / 2), Math.abs((-a1 - Math.sqrt(disc)) / 2));
    r = Math.max(r, rad);
  }
  return r;
}

log("## T1. Dial mapping around the stations (step 1 kHz, 400 Hz per dial-kHz)");
for (let d = 1072; d <= 1098; d++) {
  const m = mapDial(d);
  log(`  d=${d}: ${m.onBand ? "ON-BAND " + m.station : "off-band"}  centre ${m.centre} Hz${m.onBand ? "" : " (held)"}  offset from carrier ${m.onBand ? m.centre - (m.station === "A" ? 8000 : 16000) : "-"}`);
}
{
  let on = 0;
  for (let d = 600; d <= 1600; d++) if (mapDial(d).onBand) on++;
  log(`  on-band positions: ${on} of 1001 (${(on / 10).toFixed(1)} %)`);
}

log("");
log("## T2. Band-pass edges at every on-band position (nominal vs effective bandwidth, margin 500 Hz)");
log("  d   centre | WIDE nominal edges -> effective bw, edges, margins lo/hi | MED edges | NARROW edges");
for (let d = 1075; d <= 1095; d++) {
  const m = mapDial(d);
  if (!m.onBand) { log(`  ${d}  (guard / off-band)`); continue; }
  const c = m.centre;
  const nomW = `${c - 7000}..${c + 7000}`;
  const w = design("wide", c), md = design("medium", c), n = design("narrow", c);
  log(`  ${d} ${String(c).padStart(5)} | W nom ${nomW} -> bw ${w.bw} ${w.lo}..${w.hi} m ${w.lo}/${NYQ - w.hi}${w.bw < 14000 ? " CLAMPED" : ""} r ${poleRadius(w.sos).toFixed(4)} | M ${md.lo}..${md.hi} r ${poleRadius(md.sos).toFixed(4)} | N ${n.lo}..${n.hi} r ${poleRadius(n.sos).toFixed(4)}`);
}

log("");
log("## T3. Legality scan over ALL 1001 dial positions x 3 settings");
for (const s of Object.keys(NOMINAL)) {
  let minLo = Infinity, minHi = Infinity, maxR = 0, clamped = 0, bwMin = Infinity, threw = 0, bad = 0;
  for (let d = 600; d <= 1600; d++) {
    const c = mapDial(d).centre;
    try {
      const f = design(s, c);
      minLo = Math.min(minLo, f.lo); minHi = Math.min(minHi, NYQ - f.hi);
      maxR = Math.max(maxR, poleRadius(f.sos)); bwMin = Math.min(bwMin, f.bw);
      if (f.bw < NOMINAL[s][0]) clamped++;
      if (!(f.lo > 0 && f.hi < NYQ && f.lo >= MARGIN && NYQ - f.hi >= MARGIN)) bad++;
    } catch (e) { threw++; }
  }
  log(`  ${s}: min lower edge ${minLo} Hz, min margin to Nyquist ${minHi} Hz, max pole radius ${maxR.toFixed(4)}, min effective bw ${bwMin}, clamped positions ${clamped}, build errors ${threw}, margin violations ${bad}`);
}
log("  Unclamped WIDE (14000) for contrast: lowest legal centre with margin 500 = 7500, highest = 16500 -> on-band positions with a nominal WIDE legal: ");
{
  const ok = [];
  for (let d = 1075; d <= 1095; d++) { const m = mapDial(d); if (m.onBand && m.centre >= 7500 && m.centre <= 16500) ok.push(d); }
  log(`    ${ok.join(" ")}`);
  const bad = [];
  for (let d = 1075; d <= 1095; d++) { const m = mapDial(d); if (m.onBand && !(m.centre >= 7500 && m.centre <= 16500)) bad.push(`${d}(${m.centre}: ${m.centre - 7000}..${m.centre + 7000})`); }
  log(`    illegal without the policy: ${bad.join("  ")}`);
}

// ---------- retention ----------
const SET_ORDER = ["wide", "medium", "narrow"];
function demodTone(centreFilter, setting, fc, tone, m = 0.5) {
  const f = design(setting, centreFilter);
  const rf = toneStation(N, fc, tone, 0.25, m, 0, 1);
  const y = m1Detector(applySos(rf, f.sos));
  return toneAmp(y, tone);
}
log("");
log("## T4. Retention of target speech components, perfect tuning (A, centre 8000, carrier 8000)");
log("  analytic: gain at carrier-1700 / carrier+1700 / carrier-1000 / carrier+1000 relative to the carrier (dB); demodulated: 1700 Hz and 1400 Hz tone amplitude relative to 1000 Hz (dB, m=0.5, Milestone 1 detector)");
for (const s of SET_ORDER) {
  const f = design(s, 8000);
  const g = (hz) => gainDbAt(f.sos, hz) - gainDbAt(f.sos, 8000);
  const a1000 = demodTone(8000, s, 8000, 1000), a1400 = demodTone(8000, s, 8000, 1400), a1700 = demodTone(8000, s, 8000, 1700);
  log(`  ${s.padEnd(6)} bw ${f.bw}: sidebands -1700 ${fmt(g(8000 - 1700))} / +1700 ${fmt(g(8000 + 1700))} ; -1000 ${fmt(g(7000))} / +1000 ${fmt(g(9000))} ; demod 1400 ${fmt(db20(a1400 / a1000))}  1700 ${fmt(db20(a1700 / a1000))} dB`);
}
log("  same at Station B (centre 16000, carrier 16000):");
for (const s of SET_ORDER) {
  const f = design(s, 16000);
  const g = (hz) => gainDbAt(f.sos, hz) - gainDbAt(f.sos, 16000);
  const a1000 = demodTone(16000, s, 16000, 1000), a1700 = demodTone(16000, s, 16000, 1700);
  log(`  ${s.padEnd(6)} bw ${f.bw}: sidebands -1700 ${fmt(g(16000 - 1700))} / +1700 ${fmt(g(16000 + 1700))} ; demod 1700 ${fmt(db20(a1700 / a1000))} dB`);
}
log("  threshold sweep for NARROW 4 sections, other bandwidths (demod 1700 Hz re 1000 Hz, dB):");
for (const bw of [3000, 3400, 3600, 4000, 4500, 5000]) {
  const sos = designButterworthBandpass(FS, 8000 - bw / 2, 8000 + bw / 2, 4);
  const y = (tone) => toneAmp(m1Detector(applySos(toneStation(N, 8000, tone, 0.25, 0.5), sos)), tone);
  log(`    bw ${bw}: ${fmt(db20(y(1700) / y(1000)))}`);
}

// ---------- tuning loss, Task B ----------
log("");
log("## T5. Mis-tuning (Station A, carrier 8000): demodulated level and 1700 Hz fidelity vs dial offset k = d - 1080");
log("  level = 1000 Hz demod amplitude re perfectly tuned (dB); ret1700 = 1700 Hz re 1000 Hz at the same tuning (dB); carrierGain = filter gain at the carrier re filter peak (dB)");
const taskB = {};
for (const s of SET_ORDER) {
  taskB[s] = [];
  const ref1000 = demodTone(8000, s, 8000, 1000);
  for (let k = -5; k <= 4; k++) {
    const c = 8000 + HZ_PER_KHZ * k;
    const f = design(s, c);
    const a1000 = demodTone(c, s, 8000, 1000), a1700 = demodTone(c, s, 8000, 1700);
    const level = db20(a1000 / ref1000);
    const ret = db20(a1700 / a1000);
    const carrierGain = gainDbAt(f.sos, 8000);
    taskB[s].push({ k, level, ret, carrierGain, bw: f.bw });
  }
  log(`  ${s}:`);
  for (const r of taskB[s]) log(`    k=${String(r.k).padStart(2)} (centre offset ${String(r.k * 400).padStart(5)} Hz, bw ${r.bw}): level ${fmt(r.level).padStart(7)}  ret1700 ${fmt(r.ret).padStart(7)}  carrierGain ${fmt(r.carrierGain).padStart(7)}`);
}
log("  Task B candidate rule: PASS when the demodulated level loss <= 3 dB AND the 1700 Hz fidelity change vs perfect tuning (ret1700(k) - ret1700(0)) >= -3 dB.");
for (const s of SET_ORDER) {
  const r0 = taskB[s].find((r) => r.k === 0);
  const pass = taskB[s].filter((r) => r.level >= -3 && r.ret - r0.ret >= -3).map((r) => r.k);
  const pass1 = taskB[s].filter((r) => r.level >= -1 && r.ret - r0.ret >= -1).map((r) => r.k);
  log(`    ${s}: PASS offsets (3 dB rule) k = ${pass.join(",")}  | (1 dB rule) k = ${pass1.join(",")}  | 5%-of-bandwidth rule: |400k| <= ${NOMINAL[s][0] * 0.05} -> k = ${taskB[s].filter((r) => Math.abs(400 * r.k) <= NOMINAL[s][0] * 0.05).map((r) => r.k).join(",")}`);
}

// ---------- Task C storm scenario ----------
log("");
log("## T6. Task C storm scenario: Station B (CH2 whistle, bearing 70) next to Station A (bearing 30), tuned to A (k=0)");
const gain = (phi, th) => Math.max(Math.abs(Math.cos(((th - phi) * Math.PI) / 180)), 0.05);
const phis = [[0, 0], [0, Math.PI / 2], [0.7, 2.1], [1.3, 0.4], [2.0, 5.0], [4.0, 1.0]];
function dir(setting, gT, gI) {
  let lo = Infinity, hi = -Infinity;
  const f = design(setting, 8000);
  for (const p of phis) {
    const rf = add(toneStation(N, 8000, 1000, 0.25, 0.8, p[0], gT), toneStation(N, 16000, 1400, 0.25, 0.8, p[1], gI));
    const y = m1Detector(applySos(rf, f.sos));
    const d = db20(toneAmp(y, 1000) / toneAmp(y, 1400));
    lo = Math.min(lo, d); hi = Math.max(hi, d);
  }
  return [lo, hi];
}
const ret1700 = {};
for (const s of SET_ORDER) ret1700[s] = db20(demodTone(8000, s, 8000, 1700) / demodTone(8000, s, 8000, 1000));
log(`  retention1700 at perfect tuning: wide ${fmt(ret1700.wide)}  medium ${fmt(ret1700.medium)}  narrow ${fmt(ret1700.narrow)} dB (threshold >= -3)`);
log("  antenna phi | gT gI SIR | DIR min..max WIDE | MED | NARROW  (pass = DIR >= 30 AND retention1700 >= -3)");
for (const phi of [0, 30, 60, 69, 90, 120, 150, 160, 170]) {
  const gT = gain(phi, 30), gI = gain(phi, 70);
  const row = SET_ORDER.map((s) => { const [lo, hi] = dir(s, gT, gI); const pass = lo >= 30 && ret1700[s] >= -3; return `${s[0].toUpperCase()} ${fmt(lo, 1)}..${fmt(hi, 1)}${pass ? " PASS" : " no"}`; });
  log(`  ${String(phi).padStart(3)} | ${fmt(gT, 3)} ${fmt(gI, 3)} ${fmt(db20(gT / gI), 1)} dB | ${row.join(" | ")}`);
}
{
  // antenna angle band where WIDE reaches DIR >= 30 (worst phase)
  const okAngles = [];
  for (let phi = 0; phi < 180; phi += 5) { const [lo] = dir("wide", gain(phi, 30), gain(phi, 70)); if (lo >= 30) okAngles.push(phi); }
  log(`  WIDE reaches DIR >= 30 (worst of 6 phases) at antenna angles (5 deg grid): ${okAngles.join(",") || "none"}`);
  const okMed = [];
  for (let phi = 0; phi < 180; phi += 5) { const [lo] = dir("medium", gain(phi, 30), gain(phi, 70)); if (lo >= 30) okMed.push(phi); }
  log(`  MED reaches DIR >= 30 at every angle on the 5 deg grid: ${okMed.length === 36}`);
}

console.log(out.join("\n"));
