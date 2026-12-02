import { loadSpeechClip, renderSpeechPrefilter } from "../audio/speech";
import { defaultStations, renderSynthesis } from "../audio/synthesis";
import { normalizeDetectorOutput, renderReceiver } from "../audio/receiver";
import {
  MVP_ANTENNA_POLICY, planRender, generateNoise, assertRfPeakBelowLimit,
  renderFinalBroadcast, toAudioBuffer, type ReceiverStateData,
} from "../receiver";

/** Playback-only adapter: compose published stages; never publish these as task/CRT measurements. */
export async function renderRecordedReception(url: string, state: Readonly<ReceiverStateData>, signal: AbortSignal) {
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
  const buffer = toAudioBuffer(samples);
  document.dispatchEvent(new CustomEvent("rrl:media-render", { detail: {
    source: "AM pipeline render", url, durationS: buffer.duration,
    inputDurationS: pre.clipDurationS, renderMs: performance.now() - started,
    settings: { ...state },
  } }));
  return buffer;
}

export type CalibrationTask = "C" | "D" | "E";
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
  const gain = 1.5;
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
  function playback(samples: Float32Array) {
    const out = Float32Array.from(samples, (v, i) => {
      // Shared brief edge fades avoid clicks. They do not normalize the speech.
      const edge = Math.min(1, i / 4800, (length - 1 - i) / 240);
      const sample = v * gain * Math.max(0, edge);
      if (!Number.isFinite(sample) || Math.abs(sample) >= 1) throw new Error("Audition exceeds safe output headroom");
      return sample;
    });
    return toAudioBuffer(out);
  }
  check();
  const result = { before: playback(before), after: playback(after.filtered), gain };
  document.dispatchEvent(new CustomEvent("rrl:audition-render", { detail: {
    source: "AM pipeline render", url, task, sharedGain: gain, durationS: result.after.duration,
    settings: { ...current }, baseline: { ...baseline }, normalizedPerOutput: false,
  } }));
  return result;
}
