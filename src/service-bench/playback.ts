import { CUE_FADE_S, findLoopPoints } from "../receiver";

export function createBenchPlayback(createContext = () => new AudioContext()) {
  let context: AudioContext | undefined;
  let active: { source: AudioBufferSourceNode; gain: GainNode; startedAt: number } | null = null;

  function ramp(gain: AudioParam, level: number, time: number) {
    if (typeof gain.cancelAndHoldAtTime === "function") gain.cancelAndHoldAtTime(time);
    else {
      const current = gain.value;
      gain.cancelScheduledValues(time);
      gain.setValueAtTime(current, time);
    }
    gain.linearRampToValueAtTime(level, time + CUE_FADE_S);
  }

  function stop() {
    if (!active || !context) return;
    const { currentTime } = context;
    const { source, gain } = active;
    active = null;
    ramp(gain.gain, 0, currentTime);
    source.stop(currentTime + CUE_FADE_S);
  }

  return {
    async unlock() {
      context ??= createContext();
      if (context.state === "suspended") await context.resume();
    },
    play(buffer: AudioBuffer, volume: number, { loop = true, ended }: { loop?: boolean; ended?: () => void } = {}) {
      if (context?.state !== "running") return false;
      if (active?.source.buffer === buffer) return true;
      stop();
      const source = context.createBufferSource();
      const gain = context.createGain();
      const rate = buffer.sampleRate;
      const skip = Math.min(Math.round(rate * .1), Math.floor(buffer.length / 2));
      let start = skip;
      let end = buffer.length;
      if (loop) {
        try {
          ({ start, end } = findLoopPoints(buffer.getChannelData(0), {
            startMin: skip, startMax: skip + 100,
            endMin: buffer.length - Math.round(rate * .02), endMax: buffer.length,
          }));
        } catch {
          // A short or quiet buffer can lack a matching seam. Use the available samples unchanged.
        }
      }
      source.buffer = buffer;
      source.loop = loop;
      source.loopStart = start / rate;
      source.loopEnd = end / rate;
      const now = context.currentTime;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(volume, now + CUE_FADE_S);
      source.connect(gain);
      gain.connect(context.destination);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
        if (active?.source === source) {
          active = null;
          ended?.();
        }
      };
      source.start(0, loop ? source.loopStart : 0);
      active = { source, gain, startedAt: now };
      return true;
    },
    setVolume(volume: number) {
      if (active && context) ramp(active.gain.gain, volume, context.currentTime);
    },
    stop,
    position: () => active && context ? context.currentTime - active.startedAt : 0,
  };
}
