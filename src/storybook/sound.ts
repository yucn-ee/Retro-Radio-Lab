import { audioUrl } from "./media";
import type { panelSound } from "./scenes";

export const channels = ["music", "voice", "ambience"] as const;
type Channel = typeof channels[number];
type Cue = ReturnType<typeof panelSound>;

export function createStorybookSound(onVoiceEnded: (url: string) => void, onStatus: () => void) {
  const music = new Audio();
  const voice = new Audio();
  const rain = new Audio();
  const click = new Audio();
  const tracks = {
    music: [music],
    voice: [voice],
    ambience: [rain, click],
  };
  const selected = new Set<Channel>(channels);
  let enabled = false;
  let cut = false;
  let failed = false;

  music.loop = rain.loop = true;
  music.volume = .26;
  rain.volume = .32;
  click.volume = .6;
  for (const element of Object.values(tracks).flat()) {
    element.preload = "none";
    element.addEventListener("error", () => {
      if (!element.hasAttribute("src")) return;
      failed = true;
      onStatus();
    });
  }

  voice.addEventListener("ended", () => {
    if (enabled && selected.has("voice") && voice.getAttribute("src")) onVoiceEnded(voice.src);
  });

  function setSource(element: HTMLAudioElement, source: string | undefined) {
    if (element.getAttribute("src") === (source ?? null)) return;
    element.pause();
    if (source) element.src = source;
    else {
      element.removeAttribute("src");
      element.load();
    }
  }

  function sync() {
    for (const name of channels) {
      for (const element of tracks[name]) {
        if (!enabled || !selected.has(name)) element.pause();
        else if (element.hasAttribute("src") && element.paused && !element.ended) {
          const source = element.getAttribute("src");
          void element.play().catch((error: unknown) => {
            if (!enabled || !selected.has(name) || source !== element.getAttribute("src")) return;
            if (error instanceof DOMException && error.name === "AbortError") return;
            failed = true;
            onStatus();
          });
        }
      }
    }
    onStatus();
  }

  return {
    get enabled() { return enabled; },
    get status() {
      if (!enabled) return "";
      if (failed) return "Some audio is unavailable. You can keep reading.";
      if (!Object.values(tracks).flat().some((element) => element.hasAttribute("src"))) return "Audio assets pending. Captions are available.";
      return "";
    },
    toggle() {
      enabled = !enabled;
      failed = false;
      sync();
    },
    setChannel(channel: Channel, on: boolean) {
      if (on) selected.add(channel);
      else selected.delete(channel);
      sync();
    },
    show(cue: Cue) {
      failed = false;
      setSource(music, audioUrl("music-storybook"));
      setSource(voice, cue.voice ? audioUrl(cue.voice) : undefined);
      setSource(rain, cue.rain ? audioUrl("amb-rain-loop") : undefined);
      if (cue.tapeClick !== cut) {
        cut = cue.tapeClick;
        setSource(click, cut && enabled && selected.has("ambience") ? audioUrl("sfx-tape-click") : undefined);
      }
      sync();
    },
    stop() {
      cut = false;
      for (const element of Object.values(tracks).flat()) setSource(element, undefined);
    },
  };
}
