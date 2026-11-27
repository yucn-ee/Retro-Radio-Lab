import { createBenchPlayback } from "../service-bench/playback";
import { audioUrl } from "../storybook/media";
import type { CueId, CueRequest, CueStart, GameEvent } from "./contracts";

const assetCues = {
  "music.storybook": ["music-storybook"],
  "amb.rain.loop": ["amb-rain-loop"],
  "sfx.tape.click": ["sfx-tape-click"],
  "vo.nov3.signoff": ["vo-nov3-signoff-1", "vo-nov3-signoff-2"],
} as const;

type Channel = "program" | "music" | "rain" | "effect";
type Run = {
  id: CueId;
  runId: string;
  abort: AbortController;
  gain: number;
  media?: HTMLAudioElement;
  starting?: Promise<CueStart>;
};

function channel(id: CueId): Channel {
  switch (id) {
    case "music.storybook": return "music";
    case "amb.rain.loop": return "rain";
    case "sfx.tape.click": return "effect";
    default: return "program";
  }
}

export function createGameAudio(emit: (...events: GameEvent[]) => void) {
  const output = createBenchPlayback();
  const slots = new Map<Channel, Run>();
  let receiver: AudioBuffer | null = null;
  let volume = .5;

  function resumeReceiver() {
    return !receiver || slots.has("program") || output.play(receiver, volume);
  }

  function clearMedia(run: Run) {
    if (!run.media) return;
    run.media.pause();
    run.media.removeAttribute("src");
    run.media.load();
    run.media = undefined;
  }

  function remove(slot: Channel) {
    const run = slots.get(slot);
    if (!run) return;
    slots.delete(slot);
    run.abort.abort();
    clearMedia(run);
    if (slot === "program") output.stop();
  }

  function ended(run: Run) {
    const slot = channel(run.id);
    if (slots.get(slot) !== run) return;
    clearMedia(run);
    // Keep the program reserved until its owner explicitly returns to the receiver.
    if (slot !== "program") remove(slot);
    const end: GameEvent = { type: "cue.ended", cueId: run.id, runId: run.runId };
    if (run.id === "vo.nov3.signoff") emit({ type: "cue.marker", cueId: run.id, runId: run.runId, marker: "cut" }, end);
    else emit(end);
  }

  function applyGain(run: Run) {
    const level = run.gain * (channel(run.id) === "program" ? volume : 1);
    if (run.media) run.media.volume = level;
    else if (run.id === "vo.nov4.signoff") output.setVolume(level);
  }

  async function playAsset(run: Run, urls: readonly string[], index: number, loop: boolean): Promise<CueStart> {
    const media = new Audio(urls[index]);
    run.media = media;
    media.loop = loop;
    applyGain(run);
    let started = false;
    const unavailable: GameEvent = { type: "cue.unavailable", cueId: run.id, runId: run.runId };
    media.addEventListener("ended", () => {
      if (run.abort.signal.aborted || run.media !== media) return;
      if (index + 1 === urls.length) ended(run);
      else {
        clearMedia(run);
        void playAsset(run, urls, index + 1, loop).then((result) => {
          if (result === "unavailable") emit(unavailable);
        });
      }
    });
    media.addEventListener("error", () => {
      if (run.media === media && started) {
        remove(channel(run.id));
        resumeReceiver();
        emit(unavailable);
      }
    }, { once: true });
    try {
      await media.play();
      started = true;
      return run.abort.signal.aborted ? "interrupted" : "playing";
    } catch {
      if (run.abort.signal.aborted) return "interrupted";
      remove(channel(run.id));
      resumeReceiver();
      return "unavailable";
    }
  }

  async function playBroadcast(run: Run, prepare: Extract<CueRequest, { cueId: "vo.nov4.signoff" }>["prepare"]): Promise<CueStart> {
    const { signal } = run.abort;
    let cancel!: () => void;
    try {
      const interrupted = new Promise<null>((resolve) => { cancel = () => resolve(null); });
      signal.addEventListener("abort", cancel, { once: true });
      const buffer = await Promise.race([interrupted, prepare(signal)]);
      if (!buffer || signal.aborted) return "interrupted";
      if (output.play(buffer, volume * run.gain, { loop: false, ended: () => ended(run) })) return "playing";
    } catch {
      if (signal.aborted) return "interrupted";
    } finally {
      signal.removeEventListener("abort", cancel);
    }
    remove("program");
    resumeReceiver();
    return "unavailable";
  }

  return {
    receiver: {
      unlock: output.unlock,
      play(buffer: AudioBuffer, level: number) {
        receiver = buffer;
        volume = level;
        return resumeReceiver();
      },
      stop() {
        receiver = null;
        if (!slots.has("program")) output.stop();
      },
      setVolume(level: number) {
        volume = level;
        const program = slots.get("program");
        if (program) applyGain(program);
        else output.setVolume(level);
      },
    },
    playCue(request: CueRequest): Promise<CueStart> {
      const slot = channel(request.cueId);
      const current = slots.get(slot);
      if (current?.id === request.cueId && current.runId === request.runId) return current.starting!;
      const urls = request.cueId === "vo.nov4.signoff" ? [] : assetCues[request.cueId].map(audioUrl);
      if (urls.some((url) => !url)) return Promise.resolve("unavailable");
      remove(slot);
      if (slot === "program") output.stop();
      const run: Run = {
        id: request.cueId, runId: request.runId, abort: new AbortController(),
        gain: slot === "music" ? .26 : slot === "rain" ? .32 : slot === "effect" ? .6 : 1,
      };
      slots.set(slot, run);
      const start = request.cueId === "vo.nov4.signoff"
        ? playBroadcast(run, request.prepare)
        : playAsset(run, urls as readonly string[], 0, slot === "music" || slot === "rain");
      run.starting = start;
      return start;
    },
    stopCue(id: CueId) {
      const slot = channel(id);
      if (slots.get(slot)?.id !== id) return;
      remove(slot);
      if (slot === "program") resumeReceiver();
    },
    setGain(id: CueId, gainDb: number) {
      const run = slots.get(channel(id));
      if (!run || run.id !== id || !Number.isFinite(gainDb)) return;
      run.gain = Math.min(1, 10 ** (gainDb / 20));
      applyGain(run);
    },
    clear() {
      receiver = null;
      for (const slot of slots.keys()) remove(slot);
      output.stop();
    },
  };
}
