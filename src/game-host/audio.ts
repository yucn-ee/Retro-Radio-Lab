import { createBenchPlayback } from "../service-bench/playback";
import { audioUrl } from "../storybook/media";
import type { CueId, CueRequest, CueStart, GameEvent } from "./contracts";
import type { RecordedProgram } from "./media-library";

/**
 * Final loudness pass (was: music .14, rain .18, thunder .30, page-turn .65, meow .25, appear .35,
 * button .50, receiverActive .16; programs at `volume`). Duck ratios, fades and cancellation unchanged.
 *
 * Program slot (Station ID, nightly, Nov.3 tape, Nov.4, C/D/E auditions): level =
 * min(programCap, programBoost × volume × cue gain). Every program buffer is already peak-limited to
 * −1 dBFS (program-mix.ts, audition ceiling), so the cap keeps the GainNode at or below unity and the
 * output peak at about −1.5 dBFS, leaving room for the ducked BGM under speech. Volume 0 stays silent.
 */
export const MEDIA_MIX = {
  music: .22, rain: .27, program: 1, tape: 1,
  thunder: .45, "page-turn": 1, "bobo-meow": .5, "bobo-appear": .7, button: 1,
  musicDuck: .18, ambienceDuck: .16, effectDuck: .35, rainFadeMs: 1000,
  receiverActive: .32, receiverIdle: 0, receiverIdleDelayMs: 1400,
  programBoost: 2, programCap: .94,
} as const;
/**
 * Program-slot output level. The cap applies to the boosted player volume first; the cue gain
 * (`setGain`, e.g. −18 dB while detuned) multiplies afterwards, so a ducked voice keeps its exact
 * ratio at any volume. volume 0 → 0; 0.5 → 0.94 (−18 dB duck → 0.118); 1.0 → 0.94 (→ 0.118).
 */
export function programLevel(volume: number, cueGain: number) {
  return Math.max(0, Math.min(MEDIA_MIX.programCap, MEDIA_MIX.programBoost * volume)) * Math.max(0, Math.min(1, cueGain));
}
export type Effect = "thunder" | "page-turn" | "bobo-meow" | "bobo-appear" | "button";
export type ProgramState = { id: RecordedProgram; runId: string; phase: "preparing" | "playing" | "ended" | "stopped" | "unavailable"; seconds: number };
type AudioId = CueId | RecordedProgram | `sfx.${Effect}`;
type Slot = "program" | "music" | "rain" | `effect:${string}`;
type Run = {
  id: AudioId; runId: string; abort: AbortController; gain: number;
  media?: HTMLAudioElement; starting?: Promise<CueStart>;
  playing?: boolean; finished?: boolean; mix?: number; fade?: number; tick?: number;
  elapsed?: number; loop?: boolean; fadingOut?: boolean;
};
type Prepare = (signal: AbortSignal) => Promise<AudioBuffer>;
const isProgram = (id: AudioId): id is RecordedProgram => id === "rx.station.id" || id.startsWith("vo.");
const isStoryProgram = (id: AudioId): id is "vo.nov3.signoff" | "vo.nov4.signoff" => id === "vo.nov3.signoff" || id === "vo.nov4.signoff";
function slotOf(id: AudioId): Slot {
  return id === "music.storybook" ? "music" : id === "amb.rain.loop" ? "rain" : isProgram(id) ? "program" : `effect:${id}`;
}

/** One receiver/program output; all narrative tracks have an explicit, cancellable owner. */
export function createGameAudio(emit: (...events: GameEvent[]) => void, onProgram?: (state: ProgramState) => void) {
  const output = createBenchPlayback();
  const slots = new Map<Slot, Run>();
  const cooldown = new Map<Effect, number>();
  let receiver: AudioBuffer | null = null;
  let volume = .5;
  let reading = false;
  let quietEnding = false;
  let receiverActivity = false;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;

  function quietReceiver() {
    clearTimeout(idleTimer);
    receiverActivity = false;
    if (!slots.has("program")) output.setVolume(0);
  }
  function receiverLevel() { return volume * (!reading && receiverActivity ? MEDIA_MIX.receiverActive : MEDIA_MIX.receiverIdle); }

  function resumeReceiver() { return !receiver || slots.has("program") || output.play(receiver, receiverLevel()); }
  function notify(run: Run, phase: ProgramState["phase"]) {
    if (isProgram(run.id)) onProgram?.({ id: run.id, runId: run.runId, phase, seconds: run.elapsed ?? 0 });
  }
  function clearMedia(run: Run) {
    if (run.fade !== undefined) cancelAnimationFrame(run.fade);
    if (run.tick !== undefined) cancelAnimationFrame(run.tick);
    run.media?.pause();
    run.media?.removeAttribute("src");
    run.media?.load();
    run.media = undefined;
  }
  function remove(slot: Slot) {
    const run = slots.get(slot);
    if (!run) return;
    slots.delete(slot);
    run.abort.abort();
    clearMedia(run);
    if (slot === "program") { output.stop(); if (!run.finished) notify(run, "stopped"); remix(); }
  }
  function applyGain(run: Run) {
    const program = slots.get("program");
    const duck = program?.playing && !program.finished;
    const slot = slotOf(run.id);
    const mix = slot === "music" ? quietEnding ? 0 : duck ? MEDIA_MIX.musicDuck : 1
      : slot === "rain" ? duck ? MEDIA_MIX.ambienceDuck : 1
      : slot.startsWith("effect:") ? duck ? MEDIA_MIX.effectDuck : 1 : volume;
    const level = slot === "program"
      ? programLevel(mix, run.gain) * (run.mix ?? 1)
      : Math.max(0, Math.min(1, run.gain * (run.mix ?? 1) * mix));
    if (run.media) run.media.volume = level;
    else if (slot === "program") output.setVolume(level);
  }
  function remix() { for (const run of slots.values()) applyGain(run); }
  function fade(run: Run, target: number, ms: number, done?: () => void) {
    if (run.fade !== undefined) cancelAnimationFrame(run.fade);
    const start = performance.now();
    const from = run.mix ?? 1;
    function step(now: number) {
      if (run.abort.signal.aborted) return;
      const amount = Math.min(1, (now - start) / ms);
      run.mix = from + (target - from) * amount;
      applyGain(run);
      if (amount < 1) run.fade = requestAnimationFrame(step);
      else { run.fade = undefined; done?.(); }
    }
    run.fade = requestAnimationFrame(step);
  }
  function watch(run: Run) {
    if (!onProgram || !isProgram(run.id)) return;
    function tick() {
      if (slots.get("program") !== run || run.finished || run.abort.signal.aborted) return;
      run.elapsed = run.media?.currentTime ?? output.position();
      notify(run, "playing");
      run.tick = requestAnimationFrame(tick);
    }
    tick();
  }
  function ended(run: Run) {
    const slot = slotOf(run.id);
    if (slots.get(slot) !== run || run.finished) return;
    run.finished = true;
    run.playing = false;
    clearMedia(run);
    notify(run, "ended");
    remix();
    // Story programs stay reserved until released by the Director. Private radio cues return to RX.
    if (!isStoryProgram(run.id)) {
      remove(slot);
      if (slot === "program") resumeReceiver();
    }
    if (run.id === "vo.nov3.signoff") emit({ type: "cue.marker", cueId: run.id, runId: run.runId, marker: "cut" }, { type: "cue.ended", cueId: run.id, runId: run.runId });
    else if (run.id === "vo.nov4.signoff" || run.id === "sfx.tape.click" || run.id === "music.storybook" || run.id === "amb.rain.loop") emit({ type: "cue.ended", cueId: run.id, runId: run.runId });
  }
  async function playAsset(run: Run, url: string, loop: boolean): Promise<CueStart> {
    const media = new Audio(url);
    run.media = media;
    media.loop = loop;
    if (run.id === "amb.rain.loop" || run.id === "music.storybook") run.mix = 0;
    applyGain(run);
    media.addEventListener("ended", () => { if (!run.abort.signal.aborted) ended(run); });
    media.addEventListener("error", () => {
      if (slots.get(slotOf(run.id)) !== run || !run.playing) return;
      notify(run, "unavailable");
      remove(slotOf(run.id)); resumeReceiver();
      if (isStoryProgram(run.id)) emit({ type: "cue.unavailable", cueId: run.id, runId: run.runId });
    }, { once: true });
    try {
      await media.play();
      if (run.abort.signal.aborted) return "interrupted";
      run.playing = true;
      remix(); watch(run);
      if (run.mix === 0) fade(run, 1, MEDIA_MIX.rainFadeMs);
      return "playing";
    } catch {
      if (run.abort.signal.aborted) return "interrupted";
      remove(slotOf(run.id)); resumeReceiver();
      return "unavailable";
    }
  }
  async function playPrepared(run: Run, prepare: Prepare): Promise<CueStart> {
    const { signal } = run.abort;
    let cancel!: () => void;
    try {
      const interrupted = new Promise<null>((resolve) => { cancel = () => resolve(null); });
      signal.addEventListener("abort", cancel, { once: true });
      const buffer = await Promise.race([interrupted, prepare(signal)]);
      if (!buffer || signal.aborted) return "interrupted";
      if (output.play(buffer, programLevel(volume, run.gain), { loop: run.loop ?? false, ended: () => ended(run) })) {
        run.playing = true;
        remix(); watch(run);
        return "playing";
      }
    } catch {
      if (signal.aborted) return "interrupted";
    } finally { signal.removeEventListener("abort", cancel); }
    if (slots.get("program") === run) { notify(run, "unavailable"); remove("program"); resumeReceiver(); }
    return "unavailable";
  }
  function start(id: AudioId, runId: string, gain: number, prepare?: Prepare, loop = false) {
    const slot = slotOf(id);
    const current = slots.get(slot);
    if (current?.id === id && current.runId === runId) return current.starting!;
    const stem = id === "music.storybook" ? "music-storybook" : id === "amb.rain.loop" ? "amb-rain-loop"
      : id === "vo.nov3.signoff" ? "vo-nov3-signoff" : id.replaceAll(".", "-");
    const url = prepare ? undefined : audioUrl(stem);
    if (!prepare && !url) return Promise.resolve<CueStart>("unavailable");
    remove(slot);
    if (slot === "program") output.stop();
    const run: Run = { id, runId, abort: new AbortController(), gain, loop };
    slots.set(slot, run);
    if (slot === "program") { quietReceiver(); notify(run, "preparing"); }
    return run.starting = prepare ? playPrepared(run, prepare) : playAsset(run, url!, loop);
  }

  return {
    receiver: {
      unlock: output.unlock,
      play(buffer: AudioBuffer, level: number) {
        receiver = buffer; volume = level;
        receiverActivity = true; clearTimeout(idleTimer);
        idleTimer = setTimeout(quietReceiver, MEDIA_MIX.receiverIdleDelayMs);
        return resumeReceiver();
      },
      stop() { receiver = null; if (!slots.has("program")) output.stop(); },
      setVolume(level: number) {
        volume = level;
        const program = slots.get("program");
        if (program) applyGain(program); else output.setVolume(receiverLevel());
      },
    },
    startSession(runId: string) {
      return start("music.storybook", runId, MEDIA_MIX.music, undefined, true);
    },
    setReading(active: boolean) { reading = active; if (active) quietReceiver(); },
    quietReceiver,
    setQuietEnding(active: boolean) { if (active !== quietEnding) { quietEnding = active; remix(); } },
    setWeather(active: boolean, runId: string) {
      if (active) return start("amb.rain.loop", runId, MEDIA_MIX.rain, undefined, true);
      const run = slots.get("rain");
      if (run?.media && !run.fadingOut) { run.fadingOut = true; fade(run, 0, MEDIA_MIX.rainFadeMs, () => { if (slots.get("rain") === run) remove("rain"); }); }
      return Promise.resolve<CueStart>("interrupted");
    },
    playAudition(runId: string, prepare: Prepare) { return start("rx.station.id", runId, MEDIA_MIX.program, prepare); },
    playCue(request: CueRequest): Promise<CueStart> {
      return start(request.cueId, request.runId, request.cueId === "music.storybook" ? MEDIA_MIX.music
        : request.cueId === "amb.rain.loop" ? MEDIA_MIX.rain : request.cueId === "vo.nov3.signoff" ? MEDIA_MIX.tape : MEDIA_MIX.program,
      request.cueId === "vo.nov4.signoff" ? request.prepare : undefined,
      request.cueId === "music.storybook" || request.cueId === "amb.rain.loop");
    },
    playProgram(id: "rx.station.id" | "vo.nightly.signoff", runId: string, prepare: Prepare) { return start(id, runId, MEDIA_MIX.program, prepare); },
    stopProgram(id?: "rx.station.id" | "vo.nightly.signoff") {
      const current = slots.get("program");
      if (current && !isStoryProgram(current.id) && (!id || current.id === id)) { remove("program"); resumeReceiver(); }
    },
    effect(id: Effect, owner: string) {
      const now = performance.now();
      if (id === "bobo-meow" && now - (cooldown.get(id) ?? -Infinity) < 1500) return Promise.resolve<CueStart>("interrupted");
      cooldown.set(id, now);
      return start(`sfx.${id}`, owner, MEDIA_MIX[id]);
    },
    stopCue(id: CueId) {
      const slot = slotOf(id);
      const run = slots.get(slot);
      if (!run || run.id !== id) return;
      if ((slot === "rain" || slot === "music") && run.media) fade(run, 0, MEDIA_MIX.rainFadeMs, () => { if (slots.get(slot) === run) remove(slot); });
      else { remove(slot); if (slot === "program") resumeReceiver(); }
    },
    setGain(id: CueId, gainDb: number) {
      const run = slots.get(slotOf(id));
      if (!run || run.id !== id || !Number.isFinite(gainDb)) return;
      run.gain = Math.min(1, 10 ** (gainDb / 20));
      applyGain(run);
    },
    stopReceiver() {
      receiver = null; quietReceiver(); remove("program"); remove("rain"); output.stop();
      // Music belongs to the game session, not the radio power switch.
    },
    clear() {
      receiver = null; quietEnding = false; quietReceiver();
      for (const slot of slots.keys()) remove(slot);
      cooldown.clear(); output.stop();
    },
  };
}
