/**
 * Release hardening: shared audition gain, the common −1 dBFS pair ceiling, Before/Current fairness,
 * and the exact −18 dB detune duck. Only the Web Audio stages (decode, prefilter, synthesis, receiver
 * render, AudioBuffer creation) are replaced; the gain logic under test is the shipped code.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const L = 9600; // 200 ms; the 100 ms fade-in and 5 ms fade-out leave a flat middle
const MID = 4812; // i % 48 === 12: sin(2π·1000·i/48000) = 1, edge fade = 1
const amps = { wide: 0.05, medium: 0.2 };

vi.mock("../../src/audio/speech", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/audio/speech")>()),
  loadSpeechClip: vi.fn(async () => new ArrayBuffer(8)),
  renderSpeechPrefilter: vi.fn(async () => ({
    modulator: { getChannelData: () => new Float32Array(L) }, lengthSamples: L, clipDurationS: L / 48000,
  })),
}));
vi.mock("../../src/audio/synthesis", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/audio/synthesis")>()),
  renderSynthesis: vi.fn(async (_s: unknown, length: number) => {
    const data = new Float32Array(length);
    return { getChannelData: () => data };
  }),
}));
vi.mock("../../src/audio/receiver", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/audio/receiver")>()),
  // Demodulated level depends on the RF setting, so Before (baseline) and Current differ.
  renderReceiver: vi.fn(async (rf: { getChannelData(): Float32Array }, state: { bpfBandwidthHz: number }) => {
    const amp = state.bpfBandwidthHz > 10000 ? amps.wide : amps.medium;
    const hpf = Float32Array.from({ length: L }, (_, i) => amp * Math.sin((2 * Math.PI * 1000 * i) / 48000));
    return { bpf: rf.getChannelData(), rectifier: hpf, lpf: hpf, hpf, sampleRate: 48000 };
  }),
}));
const device = vi.hoisted(() => ({
  play: vi.fn(() => true), stop: vi.fn(), setVolume: vi.fn(), unlock: vi.fn(), position: vi.fn(() => 0),
}));
vi.mock("../../src/service-bench/playback", () => ({ createBenchPlayback: () => device }));
vi.mock("../../src/storybook/media", () => ({ audioUrl: (stem: string) => `/assets/${stem}.ogg` }));
vi.mock("../../src/receiver", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/receiver")>()),
  toAudioBuffer: (samples: Float32Array) => ({ samples }),
}));

import { AUDITION_PEAK_CEILING, AUDITION_PLAYBACK_GAIN, renderCalibrationAudition } from "../../src/game-host/media-reception";
import { createReceiverState } from "../../src/receiver";

beforeEach(() => {
  vi.stubGlobal("document", { dispatchEvent: vi.fn() });
  vi.stubGlobal("CustomEvent", class { constructor(public type: string, public init: unknown) {} });
});
afterEach(() => vi.unstubAllGlobals());

const station = (rfBandwidthSetting: "wide" | "medium") =>
  createReceiverState({ power: true, tuningKhz: 1080, rfBandwidthSetting }).get();
const peak = (x: Float32Array) => x.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
type Out = { samples: Float32Array };

async function audition(currentAmp: number, baselineAmp: number) {
  amps.medium = currentAmp;
  amps.wide = baselineAmp;
  const r = await renderCalibrationAudition("clip.mp3", station("medium"), station("wide"), "C", new AbortController().signal);
  return { gain: r.gain, before: (r.before as unknown as Out).samples, after: (r.after as unknown as Out).samples };
}

describe("C/D/E audition: one shared gain per Before/Current pair", () => {
  it("uses the full gain when the louder render stays under the ceiling", async () => {
    const { gain, before, after } = await audition(0.1, 0.05);
    expect(gain).toBe(AUDITION_PLAYBACK_GAIN);
    expect(before[MID]).toBeCloseTo(0.05 * AUDITION_PLAYBACK_GAIN, 5);
    expect(after[MID]).toBeCloseTo(0.1 * AUDITION_PLAYBACK_GAIN, 5);
  });

  it("lowers Before and Current together to the −1 dBFS ceiling, never per output", async () => {
    const { gain, before, after } = await audition(0.2, 0.05);
    expect(gain).toBeCloseTo(AUDITION_PEAK_CEILING / 0.2, 6);
    expect(gain).toBeLessThan(AUDITION_PLAYBACK_GAIN);
    expect(peak(after)).toBeCloseTo(AUDITION_PEAK_CEILING, 5);
    expect(peak(before)).toBeLessThan(AUDITION_PEAK_CEILING);
    // Fairness: the real 4:1 level difference survives; the quieter output is not normalised up.
    expect(before[MID] / after[MID]).toBeCloseTo(0.05 / 0.2, 6);
    expect(before[MID]).toBeCloseTo(0.05 * gain, 6);
  });

  it("never clips: both outputs stay at or under the ceiling", async () => {
    for (const [cur, base] of [[0.05, 0.3], [0.3, 0.3], [0.12, 0.01]]) {
      const { before, after } = await audition(cur, base);
      expect(Math.max(peak(before), peak(after))).toBeLessThanOrEqual(AUDITION_PEAK_CEILING + 1e-6);
    }
  });
});

describe("program detune duck stays exactly −18 dB", () => {
  it.each([0, 0.5, 1])("volume %s: start level, duck and restore share programLevel", async (volume) => {
    const { createGameAudio, programLevel } = await import("../../src/game-host/audio");
    device.play.mockClear(); device.setVolume.mockClear();
    const audio = createGameAudio(vi.fn());
    audio.receiver.setVolume(volume);
    await audio.playCue({ cueId: "vo.nov4.signoff", runId: `v${volume}`, prepare: async () => ({}) as AudioBuffer });
    const start = (device.play.mock.calls.at(-1) as unknown[])[1] as number;
    expect(start).toBeCloseTo(programLevel(volume, 1), 10);
    audio.setGain("vo.nov4.signoff", -18);
    const ducked = device.setVolume.mock.calls.at(-1)![0] as number;
    expect(ducked).toBeCloseTo(start * 10 ** (-18 / 20), 10);
    if (volume === 0) expect(ducked).toBe(0);
    audio.setGain("vo.nov4.signoff", 0);
    expect(device.setVolume.mock.calls.at(-1)![0]).toBeCloseTo(start, 10);
    audio.clear();
  });
});
