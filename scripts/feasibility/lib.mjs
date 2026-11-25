// NON-SHIPPED feasibility helpers for the receiver-mvp-dsp design phase.
// Plain Node (type-stripped import of src/dsp/sos.ts). Double precision, no Web Audio.
// Not part of the Vite build, not imported by src/.
import {
  designButterworthBandpass,
  designButterworthLowpass,
  designButterworthHighpass,
  sosResponse,
} from "../../src/dsp/sos.ts";

export { designButterworthBandpass, designButterworthLowpass, designButterworthHighpass, sosResponse };
export const FS = 48000;
export const TWO_PI = 2 * Math.PI;

/** Direct-form II transposed cascade, double precision. */
export function applySos(x, sos) {
  const y = Float64Array.from(x);
  for (const [b0, b1, b2, a1, a2] of sos) {
    let z1 = 0;
    let z2 = 0;
    for (let n = 0; n < y.length; n++) {
      const xn = y[n];
      const o = b0 * xn + z1;
      z1 = b1 * xn - a1 * o + z2;
      z2 = b2 * xn - a2 * o;
      y[n] = o;
    }
  }
  return y;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seeded white Gaussian noise (Box-Muller), RMS = sigma. */
export function whiteNoise(n, seed, sigma) {
  const rng = mulberry32(seed);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i += 2) {
    const u1 = Math.max(rng(), 1e-12);
    const u2 = rng();
    const r = Math.sqrt(-2 * Math.log(u1));
    out[i] = sigma * r * Math.cos(TWO_PI * u2);
    if (i + 1 < n) out[i + 1] = sigma * r * Math.sin(TWO_PI * u2);
  }
  return out;
}

/** DSB-LC station with a tone modulator: ac (1 + m sin(2 pi ft t)) sin(2 pi fc t + phi). */
export function toneStation(n, fc, ft, ac, m, phi = 0, gain = 1) {
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / FS;
    x[i] = gain * ac * (1 + m * Math.sin(TWO_PI * ft * t)) * Math.sin(TWO_PI * fc * t + phi);
  }
  return x;
}

/** DSB-LC station with an arbitrary modulator array in [-1, 1]. */
export function bufferStation(mod, fc, ac, m, phi = 0, gain = 1) {
  const x = new Float64Array(mod.length);
  for (let i = 0; i < mod.length; i++) {
    x[i] = gain * ac * (1 + m * mod[i]) * Math.sin(TWO_PI * fc * (i / FS) + phi);
  }
  return x;
}

export function add(...arrs) {
  const out = new Float64Array(arrs[0].length);
  for (const a of arrs) for (let i = 0; i < out.length; i++) out[i] += a[i];
  return out;
}

/** Amplitude of one tone over the coherent window (DC removed). */
export function toneAmp(y, hz, start = 4800, len = 24000) {
  let mean = 0;
  for (let i = start; i < start + len; i++) mean += y[i];
  mean /= len;
  let re = 0;
  let im = 0;
  for (let i = start; i < start + len; i++) {
    const v = y[i] - mean;
    const w = (TWO_PI * hz * i) / FS;
    re += v * Math.cos(w);
    im += v * Math.sin(w);
  }
  return (2 * Math.hypot(re, im)) / len;
}

export function meanPower(y, start = 4800, len = 24000) {
  let s = 0;
  for (let i = start; i < start + len; i++) s += y[i] * y[i];
  return s / len;
}

export function peakAbs(y, start = 0) {
  let p = 0;
  for (let i = start; i < y.length; i++) p = Math.max(p, Math.abs(y[i]));
  return p;
}

export const db10 = (x) => 10 * Math.log10(x);
export const db20 = (x) => 20 * Math.log10(x);

/** Milestone 1 detector: |x| -> 4th-order LPF 2500 -> 2nd-order HPF 20. */
export function m1Detector(x) {
  const r = Float64Array.from(x, Math.abs);
  return applySos(applySos(r, designButterworthLowpass(FS, 2500, 4)), designButterworthHighpass(FS, 20, 2));
}

/** Half-wave diode-RC peak detector, tau in microseconds (Req 10.1). */
export function rcDetector(x, tauUs) {
  const d = Math.exp(-1 / (tauUs * 1e-6 * FS));
  const y = new Float64Array(x.length);
  let h = 0;
  for (let n = 0; n < x.length; n++) {
    const dec = h * d; // capacitor decays during the sample, the diode conducts if the input exceeds it
    h = x[n] > dec ? x[n] : dec;
    y[n] = h;
  }
  return y;
}

export function gainDbAt(sos, hz) {
  return sosResponse(sos, FS, Float64Array.of(hz)).magDb[0];
}

export function fmt(v, d = 2) {
  if (!Number.isFinite(v)) return String(v);
  return v.toFixed(d);
}
