// NON-SHIPPED. Task E feasibility: hiss source, audio low-pass pass region, pure-TS timing in Node.
import fs from "node:fs";
import {
  FS, applySos, whiteNoise, rcDetector, bufferStation,
  designButterworthLowpass, designButterworthHighpass, gainDbAt, db10, db20, fmt,
} from "./lib.mjs";

const out = [];
const log = (s = "") => out.push(s);

// speech proxy RMS (same preparation as detector.mjs)
const buf = fs.readFileSync("public/test-audio/speech-test.wav");
const nSrc = (buf.length - 44) / 2;
const ratio = 22050 / FS;
const nUp = Math.floor(nSrc / ratio);
let up = new Float64Array(nUp);
for (let i = 0; i < nUp; i++) {
  const p = i * ratio, k = Math.floor(p), f = p - k;
  const a = buf.readInt16LE(44 + 2 * k) / 32768;
  const b = k + 1 < nSrc ? buf.readInt16LE(44 + 2 * (k + 1)) / 32768 : 0;
  up[i] = a * (1 - f) + b * f;
}
up = applySos(applySos(up, designButterworthHighpass(FS, 80, 2)), designButterworthLowpass(FS, 1700, 8));
let pk = 0;
for (const v of up) pk = Math.max(pk, Math.abs(v));
const norm = 0.7079 / pk; // -3 dBFS peak, like normalizeDetectorOutput
let ps = 0;
for (const v of up) ps += (v * norm) ** 2;
const voiceRms = Math.sqrt(ps / up.length);
log(`voice proxy (post-detector, -3 dBFS peak): RMS ${fmt(voiceRms, 4)} (${fmt(db20(voiceRms), 1)} dBFS)`);

// hiss: white -> HPF 3000 (4th) -> LPF 10000 (4th); scaled to RMS = voiceRms * 10^(-18/20)
const NH = 480000;
function makeHiss(n, seed, rms) {
  const w = whiteNoise(n, seed, 1);
  const s = applySos(applySos(w, designButterworthHighpass(FS, 3000, 4)), designButterworthLowpass(FS, 10000, 4));
  let p = 0;
  for (let i = 4800; i < n; i++) p += s[i] ** 2;
  const g = rms / Math.sqrt(p / (n - 4800));
  for (let i = 0; i < n; i++) s[i] *= g;
  return s;
}
const hissRms = voiceRms * 10 ** (-18 / 20);
const hiss = makeHiss(NH, 777, hissRms);
log(`hiss RMS ${fmt(hissRms, 4)} (${fmt(db20(hissRms), 1)} dBFS) = voice RMS -18 dB; shape HPF3000/4 + LPF10000/4; seed 777; band edges -3 dB 3000..10000 Hz; Nyquist margin 14000 Hz`);
const h2 = makeHiss(NH, 777, hissRms);
let same = true;
for (let i = 0; i < NH; i++) if (h2[i] !== hiss[i]) { same = false; break; }
log(`determinism (same seed): identical = ${same}`);
const hp = (y) => { let s = 0; for (let i = 4800; i < y.length; i++) s += y[i] ** 2; return s / (y.length - 4800); };
const p0 = hp(hiss);

log("");
log("## Audio LPF: orders 4/6/8; hiss power reduction (simulation), loss at 1000 and 1700 Hz (analytic)");
const res = {};
for (const order of [4, 6, 8]) {
  log(`order ${order}`);
  const rows = [];
  for (const fc of [1200, 1500, 1700, 1800, 2000, 2200, 2500, 3000, 4000, 6000]) {
    const sos = designButterworthLowpass(FS, fc, order);
    const red = db10(p0 / hp(applySos(hiss, sos)));
    const l1 = -gainDbAt(sos, 1000), l17 = -gainDbAt(sos, 1700);
    log(`  fc ${fc}: hiss reduction ${fmt(red, 1)} dB; loss@1000 ${fmt(l1, 2)} dB; loss@1700 ${fmt(l17, 2)} dB`);
    rows.push({ fc, red, l1, l17 });
  }
  res[order] = rows;
  // fine scan for pass region (thresholds 20 dB reduction, 3 dB loss)
  let lo = null, hi = null;
  for (let fc = 1000; fc <= 6000; fc += 25) {
    const sos = designButterworthLowpass(FS, fc, order);
    const red = db10(p0 / hp(applySos(hiss.subarray(0, 96000), sos)) * (hp(hiss.subarray(0, 96000)) / p0));
    const ok = red >= 20 && -gainDbAt(sos, 1000) <= 3 && -gainDbAt(sos, 1700) <= 3;
    if (ok) { if (lo === null) lo = fc; hi = fc; }
  }
  log(`  pass region (>=20 dB reduction, <=3 dB loss at 1000 and 1700): [${lo}, ${hi}] Hz`);
}

log("");
log("## Pure-TS timing in Node (not Web Audio, not a browser measurement), 35 s at 48 kHz");
const N35 = 35 * FS;
const t0 = performance.now();
const noise = whiteNoise(N35, 1, 0.022);
const t1 = performance.now();
const x = bufferStation(new Float64Array(N35).fill(0.3), 8000, 0.25, 0.8);
const t2 = performance.now();
const y = rcDetector(x, 800);
const t3 = performance.now();
const z = applySos(y, designButterworthLowpass(FS, 2000, 8));
const t4 = performance.now();
const hs = makeHiss(N35, 5, 0.01);
const t5 = performance.now();
const bp = applySos(x, [...designButterworthLowpass(FS, 12000, 8)]);
const t6 = performance.now();
log(`noise gen ${fmt(t1 - t0, 0)} ms; AM synth(TS) ${fmt(t2 - t1, 0)} ms; RC detector ${fmt(t3 - t2, 0)} ms; 8th-order LPF ${fmt(t4 - t3, 0)} ms; hiss (white+2 filters) ${fmt(t5 - t4, 0)} ms; 4-section SOS ${fmt(t6 - t5, 0)} ms`);
log(`Float32 buffer size for 35 s: ${(N35 * 4 / 1e6).toFixed(2)} MB per channel`);
console.log(out.join("\n"));
