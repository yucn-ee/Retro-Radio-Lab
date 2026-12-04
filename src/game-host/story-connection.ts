import {
  connectStoryDirector, createFinalBroadcastPrerender, FINAL_BROADCAST_LOW_NOISE_RECEPTION,
  type FinalBroadcastPrerender, type StoryDirectorAdapter, type StoryPort,
} from "../receiver";
import { finalMessageOptions } from "./final-message";
import { applyProgramGain } from "./program-mix";

/** Own cache lifetime at the host boundary, including an already-ready result on power off. */
export function connectGameStory(port: StoryPort & { now?: () => number }): StoryDirectorAdapter {
  const broadcasts = new Set<FinalBroadcastPrerender>();
  let cacheEpoch = 0;
  const cancel = () => { cacheEpoch++; for (const pre of broadcasts) pre.cancel(); };
  const director = connectStoryDirector(port, {
    ...finalMessageOptions,
    trackReaders: true,
    now: port.now,
    createPrerender(getState) {
      const pre = createFinalBroadcastPrerender(getState, { ...finalMessageOptions, reception: FINAL_BROADCAST_LOW_NOISE_RECEPTION });
      broadcasts.add(pre);
      return {
        ...pre,
        async ready() {
          const epoch = cacheEpoch;
          const result = await pre.ready();
          // A cancelled ready() must reject, not yield null: the Director retries null.
          if (epoch !== cacheEpoch) throw new Error("Broadcast preparation cancelled");
          if (!result) return result;
          const mixed = applyProgramGain(result.samples, "nov4");
          if (typeof document !== "undefined") document.dispatchEvent(new CustomEvent("rrl:media-render", { detail: {
            source: result.label, messageSource: result.messageSource, durationS: result.durationS,
            renderMs: result.renderMs, settings: result.params, playbackGainDb: mixed.gainDb,
            reception: FINAL_BROADCAST_LOW_NOISE_RECEPTION,
          } }));
          return { ...result, samples: mixed.samples };
        },
      };
    },
  });
  port.signal.addEventListener("abort", cancel, { once: true });
  return {
    ...director,
    onEvent(event) {
      if (event.type === "power.changed" && !event.on) cancel();
      const before = director.getSnapshot().beat;
      director.onEvent(event);
      // Transcript completion owns the end of this run, including a pending prepare promise.
      if (event.type === "transcript.completed" && event.cueId === "vo.nov4.signoff"
          && director.getSnapshot().farewellPhase === "complete") {
        port.stopCue("vo.nov4.signoff");
        cancel();
      }
      if (before === "farewell" && director.getSnapshot().beat !== "farewell") cancel();
    },
    dispose() {
      director.dispose();
      port.signal.removeEventListener("abort", cancel);
      cancel();
      broadcasts.clear();
    },
  };
}
