/**
 * Second-order-section (SOS / biquad cascade) filter design and analysis.
 *
 * Pure TypeScript, double precision. No Web Audio, no Node APIs, no dependencies.
 *
 * Each section is [b0, b1, b2, a1, a2] with a0 normalised to 1:
 *   H(z) = (b0 + b1 z^-1 + b2 z^-2) / (1 + a1 z^-1 + a2 z^-2)
 * which maps directly onto `IIRFilterNode` (feedforward [b0, b1, b2],
 * feedback [1, a1, a2]).
 *
 * Pitfall: `BiquadFilterNode` interprets Q in dB for lowpass/highpass and as
 * linear Q for bandpass. The low-pass/high-pass designs here always use LINEAR
 * Q (RBJ cookbook), and are meant to be loaded into `IIRFilterNode`, so the
 * dB convention never applies.
 */

export type Sos = Array<[b0: number, b1: number, b2: number, a1: number, a2: number]>;

interface Cx {
  re: number;
  im: number;
}

const cmul = (a: Cx, b: Cx): Cx => ({
  re: a.re * b.re - a.im * b.im,
  im: a.re * b.im + a.im * b.re,
});
const cdiv = (a: Cx, b: Cx): Cx => {
  const d = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / d, im: (a.im * b.re - a.re * b.im) / d };
};
/** Principal complex square root. */
const csqrt = (a: Cx): Cx => {
  const m = Math.hypot(a.re, a.im);
  const re = Math.sqrt(Math.max(0, (m + a.re) / 2));
  const imAbs = Math.sqrt(Math.max(0, (m - a.re) / 2));
  return { re, im: a.im < 0 ? -imAbs : imAbs };
};

function assertFs(fs: number): void {
  if (!Number.isFinite(fs) || fs <= 0) {
    throw new RangeError(`fs must be a finite positive number, got ${fs}`);
  }
}

function assertCutoff(fs: number, fcHz: number): void {
  assertFs(fs);
  if (!Number.isFinite(fcHz) || !(fcHz > 0 && fcHz < fs / 2)) {
    throw new RangeError(`cutoff ${fcHz} Hz must be within (0, ${fs / 2}) Hz`);
  }
}

function assertEvenOrder(order: number): void {
  if (!Number.isInteger(order) || order < 2 || order % 2 !== 0) {
    throw new RangeError(`order must be a positive even integer, got ${order}`);
  }
}

/**
 * Butterworth section Q values (linear) for an even `order`, ascending:
 * Q_k = 1 / (2 sin(pi (2k - 1) / (2 order))), k = 1..order/2.
 * Order 2: 0.7071068. Order 4: 0.5411961, 1.3065630.
 * Order 8: 0.5097956, 0.6013449, 0.8999762, 2.5629154.
 */
export function butterworthQs(order: number): number[] {
  assertEvenOrder(order);
  const qs: number[] = [];
  for (let k = 1; k <= order / 2; k++) {
    qs.push(1 / (2 * Math.sin((Math.PI * (2 * k - 1)) / (2 * order))));
  }
  return qs.sort((a, b) => a - b);
}

function cookbookSection(fs: number, fcHz: number, q: number, highpass: boolean): Sos[number] {
  const w0 = (2 * Math.PI * fcHz) / fs;
  const cosW = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  const b0 = (highpass ? 1 + cosW : 1 - cosW) / 2;
  const b1 = highpass ? -(1 + cosW) : 1 - cosW;
  return [b0 / a0, b1 / a0, b0 / a0, (-2 * cosW) / a0, (1 - alpha) / a0];
}

/** Butterworth low-pass of even `order`, -3 dB at `fcHz`, as order/2 cookbook sections. */
export function designButterworthLowpass(fs: number, fcHz: number, order: number): Sos {
  assertCutoff(fs, fcHz);
  return butterworthQs(order).map((q) => cookbookSection(fs, fcHz, q, false));
}

/** Butterworth high-pass of even `order`, -3 dB at `fcHz`, as order/2 cookbook sections. */
export function designButterworthHighpass(fs: number, fcHz: number, order: number): Sos {
  assertCutoff(fs, fcHz);
  return butterworthQs(order).map((q) => cookbookSection(fs, fcHz, q, true));
}

/**
 * Largest pole radius over all sections (poles of z^2 + a1 z + a2).
 * A stable filter has a value strictly below 1.
 */
export function maxPoleRadius(sos: Sos): number {
  let r = 0;
  for (const [, , , a1, a2] of sos) {
    const disc = a1 * a1 - 4 * a2;
    const radius =
      disc < 0
        ? Math.sqrt(Math.abs(a2))
        : Math.max(Math.abs((-a1 + Math.sqrt(disc)) / 2), Math.abs((-a1 - Math.sqrt(disc)) / 2));
    if (radius > r) r = radius;
  }
  return r;
}

/**
 * Stagger-tuned Butterworth band-pass: `sections` = analog prototype order N,
 * band-pass order 2N, N second-order sections.
 *
 * Method: prewarp the edges (W = 2 fs tan(pi f / fs)); W0 = sqrt(W1 W2),
 * B = W2 - W1; prototype poles p_k = exp(j pi (2k + N - 1) / (2N)); low-pass to
 * band-pass s = p B/2 +/- sqrt((p B/2)^2 - W0^2); bilinear z = (2fs + s)/(2fs - s).
 * One pole of each conjugate pair goes into each section. Numerator (1 - z^-2)
 * (zeros at z = +1 and -1). Overall gain is normalised to exactly 0 dB at the
 * warped geometric centre fc = (fs/pi) atan(W0/(2 fs)); the correction is
 * spread equally over sections (g^(1/N) each).
 */
export function designButterworthBandpass(
  fs: number,
  f1Hz: number,
  f2Hz: number,
  sections: number,
): Sos {
  assertFs(fs);
  if (!Number.isFinite(f1Hz) || !Number.isFinite(f2Hz) || !(0 < f1Hz && f1Hz < f2Hz && f2Hz < fs / 2)) {
    throw new RangeError(`edges must satisfy 0 < f1 < f2 < ${fs / 2}, got ${f1Hz}, ${f2Hz}`);
  }
  if (!Number.isInteger(sections) || sections < 1) {
    throw new RangeError(`sections must be an integer >= 1, got ${sections}`);
  }
  const n = sections;
  const w1 = 2 * fs * Math.tan((Math.PI * f1Hz) / fs);
  const w2 = 2 * fs * Math.tan((Math.PI * f2Hz) / fs);
  const w0 = Math.sqrt(w1 * w2);
  const bw = w2 - w1;

  const upper: Cx[] = [];
  const real: number[] = [];
  for (let k = 1; k <= n; k++) {
    const ang = (Math.PI * (2 * k + n - 1)) / (2 * n);
    const a: Cx = { re: (Math.cos(ang) * bw) / 2, im: (Math.sin(ang) * bw) / 2 };
    const a2 = cmul(a, a);
    const d = csqrt({ re: a2.re - w0 * w0, im: a2.im });
    for (const sign of [1, -1]) {
      const s: Cx = { re: a.re + sign * d.re, im: a.im + sign * d.im };
      const z = cdiv({ re: 2 * fs + s.re, im: s.im }, { re: 2 * fs - s.re, im: -s.im });
      if (z.im > 1e-12) upper.push(z);
      else if (z.im >= -1e-12) real.push(z.re);
    }
  }
  // Only the conjugate-pair half with Im > 0 is collected from each prototype
  // pole, but the prototype list contains both p and conj(p), so the other
  // half is already covered. Real poles are paired two per section.
  const sos: Sos = [];
  for (const z of upper) sos.push([1, 0, -1, -2 * z.re, z.re * z.re + z.im * z.im]);
  real.sort((x, y) => x - y);
  for (let i = 0; i + 1 < real.length; i += 2) {
    const z1 = real[i] as number;
    const z2 = real[i + 1] as number;
    sos.push([1, 0, -1, -(z1 + z2), z1 * z2]);
  }
  if (sos.length !== n) {
    throw new Error(`bandpass design produced ${sos.length} sections, expected ${n}`);
  }
  const radius = maxPoleRadius(sos);
  if (!(radius < 1)) {
    throw new Error(`bandpass design is unstable: max pole radius ${radius}`);
  }

  const fcHz = (fs / Math.PI) * Math.atan(w0 / (2 * fs));
  const gain = Math.pow(10, sosResponse(sos, fs, Float64Array.of(fcHz)).magDb[0]! / 20);
  const scale = Math.pow(1 / gain, 1 / n);
  return sos.map(([b0, b1, b2, a1, a2]) => [b0 * scale, b1 * scale, b2 * scale, a1, a2]);
}

/**
 * Analytic frequency response of an SOS cascade at `freqsHz`, evaluated at
 * z = exp(j 2 pi f / fs). magDb = 20 log10 |H| (|H| floored at 1e-300).
 * phaseRad = arg(H), wrapped to (-pi, pi].
 */
export function sosResponse(
  sos: Sos,
  fs: number,
  freqsHz: Float64Array,
): { magDb: Float64Array; phaseRad: Float64Array } {
  const magDb = new Float64Array(freqsHz.length);
  const phaseRad = new Float64Array(freqsHz.length);
  for (let i = 0; i < freqsHz.length; i++) {
    const w = (2 * Math.PI * (freqsHz[i] as number)) / fs;
    const c1 = Math.cos(w);
    const s1 = -Math.sin(w); // z^-1
    const c2 = Math.cos(2 * w);
    const s2 = -Math.sin(2 * w); // z^-2
    let h: Cx = { re: 1, im: 0 };
    for (const [b0, b1, b2, a1, a2] of sos) {
      const num: Cx = { re: b0 + b1 * c1 + b2 * c2, im: b1 * s1 + b2 * s2 };
      const den: Cx = { re: 1 + a1 * c1 + a2 * c2, im: a1 * s1 + a2 * s2 };
      h = cmul(h, cdiv(num, den));
    }
    magDb[i] = 20 * Math.log10(Math.max(Math.hypot(h.re, h.im), 1e-300));
    phaseRad[i] = Math.atan2(h.im, h.re);
  }
  return { magDb, phaseRad };
}
