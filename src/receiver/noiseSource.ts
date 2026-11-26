/**
 * Noise_Source (Req 9.1, 9.2): seeded white Gaussian noise. Pure TypeScript, no DOM, no Web Audio.
 *
 * Minimal version for task 7.1. Task 12.2 extends this file (peak guard, SNR helpers) and keeps
 * this generator unchanged. The antenna angle never enters this module (Req 8.4).
 */

/** Documented seed (Req 9.1). */
export const NOISE_SEED = 12345;
/** Documented RMS level before any filter (linear amplitude, full scale = 1). */
export const NOISE_SIGMA = 0.022;

/** mulberry32: 32-bit seeded PRNG returning uniform values in [0, 1). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * White Gaussian noise of `lengthSamples` samples with standard deviation `sigma`, from a seeded
 * Box-Muller transform. The same arguments always give a bit-identical buffer.
 * Throws RangeError for a negative or non-integer length, a non-finite seed or a negative or
 * non-finite sigma.
 */
export function generateNoise(
  lengthSamples: number,
  seed: number = NOISE_SEED,
  sigma: number = NOISE_SIGMA,
): Float32Array {
  if (!Number.isInteger(lengthSamples) || lengthSamples < 0) {
    throw new RangeError(`generateNoise: lengthSamples must be an integer >= 0, got ${lengthSamples}`);
  }
  if (!Number.isFinite(seed)) throw new RangeError(`generateNoise: seed must be finite, got ${seed}`);
  if (!Number.isFinite(sigma) || sigma < 0) {
    throw new RangeError(`generateNoise: sigma must be finite and >= 0, got ${sigma}`);
  }
  const rand = mulberry32(Math.trunc(seed));
  const out = new Float32Array(lengthSamples);
  for (let i = 0; i < lengthSamples; i += 2) {
    // 1 - u keeps the logarithm argument in (0, 1].
    const u1 = 1 - rand();
    const u2 = rand();
    const r = Math.sqrt(-2 * Math.log(u1));
    out[i] = sigma * r * Math.cos(2 * Math.PI * u2);
    if (i + 1 < lengthSamples) out[i + 1] = sigma * r * Math.sin(2 * Math.PI * u2);
  }
  return out;
}
