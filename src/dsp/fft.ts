import { assertFinite } from "../audio/offline";
import { FS } from "../config/frequencyPlan";

/**
 * Hann-windowed, one-sided spectrum of the first n samples at the plan's FS.
 * n must be a power of two >= 4 (16384 for the M1 spectrum).
 * Uses the symmetric Hann w[i] = (1 - cos(2*pi*i/(n-1))) / 2.
 * Every returned bin follows the design's 20*log10(2*|X|/sum(w))
 * convention, including DC and Nyquist. Silence is -Infinity dBFS.
 * The input is never modified; no padding or mean removal is performed.
 */
export function fftHann(
  x: Float32Array,
  n: number,
): { freqHz: Float64Array; dbfs: Float64Array } {
  if (!Number.isSafeInteger(n) || n < 4 || !Number.isInteger(Math.log2(n)) || n > x.length) {
    throw new RangeError("FFT length must be a power of two >= 4 within the input buffer");
  }
  assertFinite("fft", x.subarray(0, n));
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  let windowSum = 0;
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    re[i] = x[i] * w;
    windowSum += w;
  }

  // Bit-reversed permutation followed by iterative radix-2 DIT butterflies.
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n / 2;
    while (j >= bit) {
      j -= bit;
      bit /= 2;
    }
    j += bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    for (let k = 0; k < half; k++) {
      const angle = (-2 * Math.PI * k) / size;
      const wr = Math.cos(angle);
      const wi = Math.sin(angle);
      for (let i = k; i < n; i += size) {
        const j = i + half;
        const tr = wr * re[j] - wi * im[j];
        const ti = wr * im[j] + wi * re[j];
        re[j] = re[i] - tr;
        im[j] = im[i] - ti;
        re[i] += tr;
        im[i] += ti;
      }
    }
  }
  const freqHz = new Float64Array(n / 2 + 1);
  const dbfs = new Float64Array(freqHz.length);
  for (let k = 0; k < freqHz.length; k++) {
    freqHz[k] = (k * FS) / n;
    dbfs[k] = 20 * Math.log10((2 * Math.hypot(re[k], im[k])) / windowSum);
  }
  return { freqHz, dbfs };
}
