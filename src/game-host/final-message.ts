import { loadSpeechClip, renderSpeechPrefilter } from "../audio/speech";
import type { StoryDirectorOptions } from "../receiver";
import { voiceMasterUrl } from "./media-library";

// Input master only: never exposed to the host's HTMLAudio playback table. The installed master is the
// ElevenLabs replacement recording; its public redistribution rights await confirmation (ASSET_CREDITS.md).
const masters = import.meta.glob<string>("../receiver/assets/vo-nov4-signoff.{ogg,wav}", {
  eager: true, query: "?url", import: "default",
});
const master = voiceMasterUrl("vo-nov4-signoff-master") ?? masters["../receiver/assets/vo-nov4-signoff.ogg"] ?? masters["../receiver/assets/vo-nov4-signoff.wav"];

export const finalMessageOptions: StoryDirectorOptions = master ? {
  messageSource: "Nov. 4 sign-off · supplied recording",
  async loadMessage() {
    const encoded = await loadSpeechClip((url) => fetch(url), master);
    const filtered = await renderSpeechPrefilter(encoded);
    return filtered.modulator.getChannelData(0).slice();
  },
} : {};
