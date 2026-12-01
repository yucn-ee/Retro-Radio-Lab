/** Optional local media: the sources and recording-derived captions are not licence-cleared. */
const voices = import.meta.glob<string>("./assets/voice/*.mp3", { eager: true, query: "?url", import: "default" });
const captions = import.meta.glob<MediaCaptions>("./assets/media-captions.json", { eager: true, import: "default" });

export type RecordedProgram = "rx.station.id" | "vo.nightly.signoff" | "vo.nov3.signoff" | "vo.nov4.signoff";
export type Subtitle = Readonly<{ start: number; end: number; text: string }>;
type MediaCaptions = { cues: Partial<Record<RecordedProgram, { durationS: number; subtitles: readonly Subtitle[] }>> };

export function voiceMasterUrl(stem: string) { return voices[`./assets/voice/${stem}.mp3`]; }
export function programCaptions(id: RecordedProgram) { return captions["./assets/media-captions.json"]?.cues[id]; }

/** Times are master seconds. The receiver prefilter's 100 ms lead is handled by the owner. */
export function subtitleAt(id: RecordedProgram, seconds: number) {
  return programCaptions(id)?.subtitles.find(({ start, end }) => seconds >= start && seconds < end)?.text;
}

export function recordedTranscript(id: RecordedProgram): readonly string[] | undefined {
  return programCaptions(id)?.subtitles.map(({ text }) => text);
}
