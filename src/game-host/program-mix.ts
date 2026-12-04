/**
 * Per-program playback gain for the receiver-rendered voice programs.
 *
 * Every DSP render is peak-normalised to -3 dBFS by `normalizeDetectorOutput`, so these gains are
 * a playback mix applied to the demodulated samples after the whole receive chain. They never touch
 * the DSP or the task evaluators. Measured (Windows private review, ffmpeg ebur128, same settings
 * 1080 / medium / RC 200 us / LPF 2000 Hz) integrated loudness before -> after:
 *   station ID  -19.4 -> -17.4 LUFS     nightly  -20.6 -> -18.6 LUFS     Nov. 4  -19.2 -> -18.7 LUFS
 * Gain is clamped so the output peak never exceeds -1 dBFS.
 */
export const PROGRAM_PLAYBACK_GAIN_DB = { stationId: 2.0, nightly: 2.0, nov4: 0.5 } as const;
export type ProgramMixId = keyof typeof PROGRAM_PLAYBACK_GAIN_DB;

/** Output ceiling in linear amplitude (-1 dBFS). */
export const PROGRAM_PEAK_CEILING = 10 ** (-1 / 20);

export function applyProgramGain(samples: Float32Array, id: ProgramMixId): { samples: Float32Array; gainDb: number } {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) { const a = Math.abs(samples[i]); if (a > peak) peak = a; }
  const wanted = 10 ** (PROGRAM_PLAYBACK_GAIN_DB[id] / 20);
  const gain = peak > 0 ? Math.min(wanted, PROGRAM_PEAK_CEILING / peak) : wanted;
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) out[i] = samples[i] * gain;
  return { samples: out, gainDb: 20 * Math.log10(gain) };
}
