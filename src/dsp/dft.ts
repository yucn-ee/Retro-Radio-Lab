import { assertFinite } from "../audio/offline";

/**
 * Unnormalised rectangular DFT at integer bin indices, in caller order.
 * X[k] = sum(x[start+i] * exp(-j*2*pi*k*i/len)). Phase is relative to start.
 * No window, mean removal or amplitude scaling is applied. For a coherent
 * real tone away from DC/Nyquist, peak amplitude is 2*|X[k]|/len.
 * Callers select their steady-state window and remove its mean for MC-4.
 */
export function dftBins(
  x: Float32Array,
  start: number,
  len: number,
  bins: number[],
): { re: Float64Array; im: Float64Array } {
  if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(len) ||
      len < 1 || start + len > x.length) {
    throw new RangeError("DFT window must be a non-empty range within the input buffer");
  }
  for (const bin of bins) {
    if (!Number.isSafeInteger(bin) || bin < 0 || bin >= len) {
      throw new RangeError("DFT bins must be integers in [0, len)");
    }
  }
  assertFinite("dft", x.subarray(start, start + len));
  const re = new Float64Array(bins.length);
  const im = new Float64Array(bins.length);
  for (let b = 0; b < bins.length; b++) {
    const omega = (2 * Math.PI * bins[b]) / len;
    for (let i = 0; i < len; i++) {
      re[b] += x[start + i] * Math.cos(omega * i);
      im[b] -= x[start + i] * Math.sin(omega * i);
    }
  }
  return { re, im };
}
