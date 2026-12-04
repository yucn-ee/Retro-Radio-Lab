// NON-SHIPPED. Feasibility: dial mapping, RF bandwidth set, antenna and noise.
import {
  FS, applySos, whiteNoise, toneStation, add, toneAmp, meanPower, peakAbs, m1Detector,
  designButterworthBandpass, sosResponse, gainDbAt, db10, db20, fmt,
} from "./lib.mjs";

const M = 500; // edge margin in Hz (to 0 and to Nyquist)
const NYQ = 24000;
const out = [];
const log = (s = "") => out.push(s);

// ---------- 1. mapping ----------
log("## 1. Dial mapping");
const mapA = (d) => 8000 + 800 * (d - 1080);
log("Option A centre(d) = 8000 + 800 (d - 1080) Hz");
for (const d of [600, 820, 1000, 1070, 1075, 1079, 1080, 1081, 1085, 1090, 1095, 1100, 1600]) {
  log(`  d=${d} -> centre ${mapA(d)} Hz`);
}
const SETS = { narrow: [3000, 4], medium: [5000, 4], wide: [12000, 4] };
for (const [name, [bw]] of Object.entries(SETS)) {
  const cLo = M + bw / 2;
  const cHi = NYQ - M - bw / 2;
  const dLo = 1080 + (cLo - 8000) / 800;
  const dHi = 1080 + (cHi - 8000) / 800;
  log(`  ${name} BW ${bw}: centre in [${cLo}, ${cHi}] -> dial [${dLo.toFixed(3)}, ${dHi.toFixed(3)}] width ${(dHi - dLo).toFixed(3)} kHz = ${(((dHi - dLo) / 1000) * 100).toFixed(2)} % of 600-1600`);
}
// Option B: piecewise per-station windows, s Hz per dial kHz, half-width w kHz
for (const [s, w] of [[200, 5], [400, 5]]) {
  log(`Option B (piecewise, ${s} Hz/kHz, half-window ${w} kHz): A window [${1080 - w}, ${1080 + w}] -> ${8000 - s * w}..${8000 + s * w} Hz; B window [${1090 - w}, ${1090 + w}] -> ${16000 - s * w}..${16000 + s * w} Hz`);
  log(`  windows touch/overlap on dial at ${1080 + w}..${1090 - w}; centre jump at boundary d=1085: ${8000 + s * 5} -> ${16000 - s * 5} Hz = ${16000 - s * 5 - (8000 + s * 5)} Hz`);
}

// ---------- 2. RF bandwidth set ----------
log("");
log("## 2. RF bandwidth candidates (analytic, double precision)");
const N = 48000;
function evalSet(center, bw, sec, other) {
  const sos = designButterworthBandpass(FS, center - bw / 2, center + bw / 2, sec);
  const g = (f) => gainDbAt(sos, f);
  const g0 = g(center);
  return {
    sos,
    edges: [center - bw / 2, center + bw / 2],
    retMinus: g(center - 1000) - g0,
    retPlus: g(center + 1000) - g0,
    acrCarrier: g0 - g(other),
    otherLsb: g(other === 16000 ? 14600 : 7000) - g0,
    otherCarrier: g(other) - g0,
    otherUsb: g(other === 16000 ? 17400 : 9000) - g0,
  };
}
function dirSim(center, bw, sec, phis, gainT = 1, gainI = 1) {
  // tuned to A (center near 8000): desired A tone 1000, interferer B tone 1400
  const tunedA = center < 12000;
  const aT = toneStation(N, tunedA ? 8000 : 16000, tunedA ? 1000 : 1400, 0.25, 0.8, phis[0], gainT);
  const aI = toneStation(N, tunedA ? 16000 : 8000, tunedA ? 1400 : 1000, 0.25, 0.8, phis[1], gainI);
  const rf = add(aT, aI);
  const sos = designButterworthBandpass(FS, center - bw / 2, center + bw / 2, sec);
  const bp = applySos(rf, sos);
  const det = m1Detector(bp);
  const fT = tunedA ? 1000 : 1400;
  const fI = tunedA ? 1400 : 1000;
  const ad = toneAmp(det, fT);
  const ai = toneAmp(det, fI);
  return { dir: db20(ad / ai), peakBp: peakAbs(bp) };
}
const phiSet = [[0, 0], [0, Math.PI / 2], [0.7, 2.1], [1.3, 0.4], [2.0, 5.0], [4.0, 1.0]];
log("tuned A (8000): BW, sections, edges, ret(-1k/+1k dB), B-carrier gain dB, B-LSB gain dB, ACR(carrier) dB, DIR over 6 phase pairs (min..max)");
for (const [bw, sec] of [[3000, 4], [5000, 4], [8000, 4], [10000, 4], [12000, 4], [12000, 3], [13000, 3], [14000, 3], [14000, 2], [15000, 3]]) {
  const e = evalSet(8000, bw, sec, 16000);
  const ds = phiSet.map((p) => dirSim(8000, bw, sec, p).dir);
  log(`  BW ${bw} x${sec}: edges ${e.edges[0]}..${e.edges[1]}; ret ${fmt(e.retMinus)}/${fmt(e.retPlus)}; Bcar ${fmt(e.otherCarrier)}; BLSB ${fmt(e.otherLsb)}; ACR ${fmt(e.acrCarrier)}; DIR ${fmt(Math.min(...ds), 1)}..${fmt(Math.max(...ds), 1)}`);
}
log("tuned B (16000):");
for (const [bw, sec] of [[3000, 4], [5000, 4], [12000, 4], [12000, 3], [14000, 3]]) {
  const e = evalSet(16000, bw, sec, 8000);
  const ds = phiSet.map((p) => dirSim(16000, bw, sec, p).dir);
  log(`  BW ${bw} x${sec}: edges ${e.edges[0]}..${e.edges[1]}; ret ${fmt(e.retMinus)}/${fmt(e.retPlus)}; Acar ${fmt(e.otherCarrier)}; ACR ${fmt(e.acrCarrier)}; DIR ${fmt(Math.min(...ds), 1)}..${fmt(Math.max(...ds), 1)}`);
}

// ---------- 3. antenna and noise ----------
log("");
log("## 3. Antenna and noise (double precision, seeded noise)");
const thT = 30, thI = 70, gFloor = 0.05;
const gain = (phi, th) => Math.max(Math.abs(Math.cos(((th - phi) * Math.PI) / 180)), gFloor);
for (const phi of [0, 30, 60, 90, 120, 160]) {
  const gt = gain(phi, thT), gi = gain(phi, thI);
  log(`  phi=${phi}: gT=${fmt(gt, 3)} (${fmt(db20(gt), 1)} dB) gI=${fmt(gi, 3)} (${fmt(db20(gi), 1)} dB) SIR=${fmt(db20(gt / gi), 1)} dB`);
}
let best = -1e9, worst = 1e9;
for (let phi = 0; phi < 180; phi += 0.5) {
  const s = db20(gain(phi, thT) / gain(phi, thI));
  best = Math.max(best, s); worst = Math.min(worst, s);
}
log(`  SIR extremes over phi in [0,180): max ${fmt(best, 1)} dB, min ${fmt(worst, 1)} dB, swing ${fmt(best - worst, 1)} dB`);
const sigma = 0.022;
const noise = whiteNoise(N, 12345, sigma);
log(`  Noise sigma=${sigma} (${fmt(db20(sigma), 1)} dBFS RMS), seed 12345; measured RMS ${fmt(Math.sqrt(meanPower(noise, 0, N)), 5)}`);
const tgt = toneStation(N, 8000, 1000, 0.25, 0.8, 0, 1);
const pT = meanPower(tgt);
log(`  Target power (gain 1) ${fmt(pT, 5)} (${fmt(db10(pT), 2)} dB)`);
for (const [name, [bw, sec]] of Object.entries(SETS)) {
  const sos = designButterworthBandpass(FS, 8000 - bw / 2, 8000 + bw / 2, sec);
  const pTf = meanPower(applySos(tgt, sos));
  const pNf = meanPower(applySos(noise, sos));
  const snr = db10(pTf / pNf);
  log(`  ${name} BW ${bw}: P_target_out ${fmt(pTf, 5)}, P_noise_out ${pNf.toExponential(3)}, SNR(gT=1) ${fmt(snr, 2)} dB; at gT=0.707 ${fmt(snr - 3.01, 2)}; gT=0.643 ${fmt(snr + db20(0.643), 2)}; gT=floor ${fmt(snr + db20(gFloor), 2)}`);
}
// superposition check (linear before detector): noise-only + target-only vs combined
{
  const sos = designButterworthBandpass(FS, 5500, 10500, 4);
  const comb = applySos(add(tgt, noise), sos);
  const a = applySos(tgt, sos), b = applySos(noise, sos);
  let maxd = 0;
  for (let i = 0; i < N; i++) maxd = Math.max(maxd, Math.abs(comb[i] - a[i] - b[i]));
  log(`  superposition max |comb - (tgt+noise)| in BPF output = ${maxd.toExponential(2)} (linear chain)`);
  log(`  noise bandwidth ratio narrow/wide power: ${fmt(db10(meanPower(applySos(noise, designButterworthBandpass(FS, 6500, 9500, 4))) / meanPower(applySos(noise, designButterworthBandpass(FS, 2000, 14000, 4)))), 2)} dB vs 10log(3000/12000) = ${fmt(db10(0.25), 2)}`);
}
// composite peak
{
  const both = add(toneStation(N, 8000, 1000, 0.25, 0.8), toneStation(N, 16000, 1400, 0.25, 0.8), noise);
  log(`  composite peak with both stations (gain 1) + noise: ${fmt(peakAbs(both), 4)}`);
}

// ---------- 4. edges table ----------
log("");
log("## 4. Edge table (margin to 0 and 24000 Hz) at the extremes of the valid centre range");
for (const [name, [bw]] of Object.entries(SETS)) {
  const cLo = M + bw / 2, cHi = NYQ - M - bw / 2;
  log(`  ${name} BW ${bw}: at centre ${cLo}: edges ${cLo - bw / 2}..${cLo + bw / 2} (margin to 0 = ${cLo - bw / 2}); at centre ${cHi}: edges ${cHi - bw / 2}..${cHi + bw / 2} (margin to Nyquist ${NYQ - cHi - bw / 2}); at A 8000: ${8000 - bw / 2}..${8000 + bw / 2}; at B 16000: ${16000 - bw / 2}..${16000 + bw / 2} (margin ${NYQ - 16000 - bw / 2})`);
}
console.log(out.join("\n"));
