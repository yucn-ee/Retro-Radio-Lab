import { applyProgramGain } from "./program-mix";
import { loadSpeechClip, renderSpeechPrefilter } from "../audio/speech";
import { defaultStations, renderSynthesis } from "../audio/synthesis";
import { normalizeDetectorOutput, renderReceiver } from "../audio/receiver";
import {
  MVP_ANTENNA_POLICY, planRender, generateNoise, assertRfPeakBelowLimit,
  renderFinalBroadcast, toAudioBuffer, type ReceiverStateData,
} from "../receiver";

/** Playback-only adapter: compose published stages; never publish these as task/CRT measurements. */
export async function renderRecordedReception(url: string, state: Readonly<ReceiverStateData>, signal: AbortSignal, program: "stationId" | "nightly" = "stationId") {
  const check = () => { if (signal.aborted) throw new DOMException("Reception cancelled", "AbortError"); };
  check();
  if (!state.power || state.serviceMode) throw new Error("Reception unavailable in standby or service mode");
  const started = performance.now();
  const encoded = await loadSpeechClip((u) => fetch(u, { signal }), url);
  const pre = await renderSpeechPrefilter(encoded);
  check();
  let samples: Float32Array;
  if (state.detectorMode === "rc") {
    const result = await renderFinalBroadcast(state, pre.modulator.getChannelData(0), { signal, messageSource: url });
    if (!result) throw new Error("Reception powered off");
    samples = result.samples;
  } else {
    const plan = planRender(state, MVP_ANTENNA_POLICY);
    if (plan.kind !== "stations" || plan.stationId !== "A") throw new Error("Moonlight Radio is not tuned");
    const stations = defaultStations({ A: { modulator: { kind: "buffer", buffer: pre.modulator } } });
    const rf = await renderSynthesis(stations, pre.lengthSamples);
    check();
    const data = rf.getChannelData(0);
    const noise = generateNoise(data.length, plan.noise.seed, plan.noise.sigma);
    for (let i = 0; i < data.length; i++) data[i] += noise[i];
    assertRfPeakBelowLimit(data);
    const taps = await renderReceiver(rf, plan.receiverState);
    check();
    samples = normalizeDetectorOutput(taps.hpf, taps.sampleRate);
  }
  check();
  const mixed = applyProgramGain(samples, program);
  const buffer = toAudioBuffer(mixed.samples);
  document.dispatchEvent(new CustomEvent("rrl:media-render", { detail: {
    source: "AM pipeline render", url, durationS: buffer.duration, playbackGainDb: mixed.gainDb,
    inputDurationS: pre.clipDurationS, renderMs: performance.now() - started,
    settings: { ...state },
  } }));
  return buffer;
}

export type CalibrationTask = "C" | "D" | "E";

/**
 * Shared playback multiplier of every C/D/E audition (1.5 → 3.5 → 7). The −1 dBFS ceiling below
 * lowers it for the whole Before/Current pair when the pair's louder render needs it, so the two
 * outputs always share one gain. Node measurement of the same chain on the Station ID excerpt
 * (raw peaks at gain 1): C ideal 0.104–0.112, D/E RC 0.060–0.158 (MED), E before-LPF up to 0.202
 * (WIDE). So C plays at the full 7; D/E pairs are typically held near 5.7–6.5 by the ceiling.
 */
export const AUDITION_PLAYBACK_GAIN = 7;
/** -1 dBFS. If a Before/Current pair would exceed it, both share one lower gain (never per output). */
export const AUDITION_PEAK_CEILING = 10 ** (-1 / 20);
export interface CalibrationAudition {
  before: AudioBuffer;
  after: AudioBuffer;
  /** All comparisons share this playback multiplier; no per-output peak normalization. */
  gain: number;
}

/**
 * A listening demonstration using one identical recorded AM input and the shipped DSP stages.
 * It never publishes task evidence. Service calibration uses the same parked RF centre as its
 * measurement plan, but replaces the service tone with speech for listening only.
 */
export async function renderCalibrationAudition(
  url: string,
  current: Readonly<ReceiverStateData>,
  baseline: Readonly<ReceiverStateData>,
  task: CalibrationTask,
  signal: AbortSignal,
): Promise<CalibrationAudition> {
  const { runRcStage, applySosFloat64, audioLpfSos, generateHissForReference, HISS_SEED } = await import("../receiver");
  const check = () => { if (signal.aborted) throw new DOMException("Audition cancelled", "AbortError"); };
  check();
  if (!current.power) throw new Error("Switch the radio on to listen");
  const encoded = await loadSpeechClip((u) => fetch(u, { signal }), url);
  const pre = await renderSpeechPrefilter(encoded);
  check();
  const length = Math.min(pre.lengthSamples, 6 * 48000);
  // One source, one seed, one level for before/after and all bandwidth positions.
  const stations = defaultStations({ A: { modulator: { kind: "buffer", buffer: pre.modulator } } });
  const rf = await renderSynthesis(stations, length);
  const noisePlan = planRender({ ...current, serviceMode: false }, MVP_ANTENNA_POLICY);
  if (noisePlan.kind !== "stations" || noisePlan.stationId !== "A") throw new Error("Tune to Moonlight Radio before listening");
  const data = rf.getChannelData(0);
  const noise = generateNoise(length, noisePlan.noise.seed, noisePlan.noise.sigma);
  for (let i = 0; i < length; i++) data[i] += noise[i];
  assertRfPeakBelowLimit(data);
  const ref = Float32Array.from(pre.modulator.getChannelData(0).subarray(0, length), (v) => stations[0].carrierAmplitude * (1 + stations[0].modIndex * v));
  const hiss = generateHissForReference(ref, HISS_SEED, 4800, length);
  async function render(state: Readonly<ReceiverStateData>) {
    check();
    const plan = planRender({ ...state, power: true }, MVP_ANTENNA_POLICY);
    if (plan.kind === "silent") throw new Error("No receiver plan");
    const taps = await renderReceiver(rf, plan.receiverState);
    check();
    const post = state.detectorMode === "rc" ? runRcStage(taps.bpf, state.detectorTauUs).post : taps.hpf;
    const mixed = Float32Array.from(post, (v, i) => v + (state.detectorMode === "rc" ? hiss[i] : 0));
    const filtered = state.detectorMode === "rc" ? applySosFloat64(audioLpfSos(state.audioLpfCutoffHz), mixed) : mixed;
    return { mixed, filtered };
  }
  const after = await render(current);
  const before = task === "E" ? after.mixed : (await render(baseline)).filtered;
  // Shared brief edge fades avoid clicks. They do not normalize the speech.
  const edge = (i: number) => Math.max(0, Math.min(1, i / 4800, (length - 1 - i) / 240));
  function peakOf(samples: Float32Array) {
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const v = samples[i] * edge(i);
      if (!Number.isFinite(v)) throw new Error("Audition render is not finite");
      peak = Math.max(peak, Math.abs(v));
    }
    return peak;
  }
  // One gain for the pair. The ceiling guard can only lower Before and Current together.
  const pairPeak = Math.max(peakOf(before), peakOf(after.filtered));
  const gain = pairPeak > 0 ? Math.min(AUDITION_PLAYBACK_GAIN, AUDITION_PEAK_CEILING / pairPeak) : AUDITION_PLAYBACK_GAIN;
  function playback(samples: Float32Array) {
    return toAudioBuffer(Float32Array.from(samples, (v, i) => v * gain * edge(i)));
  }
  check();
  const result = { before: playback(before), after: playback(after.filtered), gain };
  document.dispatchEvent(new CustomEvent("rrl:audition-render", { detail: {
    source: "AM pipeline render", url, task, sharedGain: gain, durationS: result.after.duration,
    settings: { ...current }, baseline: { ...baseline }, normalizedPerOutput: false,
  } }));
  return result;
}
