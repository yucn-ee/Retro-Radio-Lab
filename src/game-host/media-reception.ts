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
