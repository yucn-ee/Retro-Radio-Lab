import {
  connectStoryDirector, createFinalBroadcastPrerender,
  type FinalBroadcastPrerender, type StoryDirectorAdapter, type StoryPort,
} from "../receiver";
import { finalMessageOptions } from "./final-message";

/** Own cache lifetime at the host boundary, including an already-ready result on power off. */
export function connectGameStory(port: StoryPort): StoryDirectorAdapter {
  const broadcasts = new Set<FinalBroadcastPrerender>();
  const cancel = () => { for (const pre of broadcasts) pre.cancel(); };
  const director = connectStoryDirector(port, {
    ...finalMessageOptions,
    createPrerender(getState) {
      const pre = createFinalBroadcastPrerender(getState, finalMessageOptions);
      broadcasts.add(pre);
      return pre;
    },
  });
  port.signal.addEventListener("abort", cancel, { once: true });
  return {
    ...director,
    onEvent(event) {
      if (event.type === "power.changed" && !event.on) cancel();
      const before = director.getSnapshot().beat;
      director.onEvent(event);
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
