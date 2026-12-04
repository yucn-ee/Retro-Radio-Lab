// Runtime asset readiness check (no dependencies). `import.meta.glob` silently drops missing media,
// so the build cannot catch them; this script lists every file the code asks for at runtime.
//
//   node scripts/check-runtime-assets.mjs                 fallback profile (public repo / CI)
//   node scripts/check-runtime-assets.mjs --release       full release: every formal file required
//   node scripts/check-runtime-assets.mjs --dist [--release]   also check the built dist/assets
//
// Profiles:
//   fallback  Always-required files must exist. Formal media may be absent: the game uses its
//             missing-media fallback (transcripts, silence). Absent formal media is listed, not failed.
//   release   Every formal runtime file must exist (the intended full experience).
// Exit code 1 on any failure.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const args = new Set(process.argv.slice(2));
const release = args.has("--release");
const checkDist = args.has("--dist");
const read = (p) => readFileSync(join(root, p), "utf8");

// Stems are read from the code that requests them.
const artwork = [...read("src/storybook/scenes.ts").matchAll(/artwork: "([^"]+)"/g)].map((m) => m[1]);
const effectType = read("src/game-host/audio.ts").match(/export type Effect = ([^;]+);/);
if (!effectType) throw new Error("Effect type not found in src/game-host/audio.ts");
const effects = [...effectType[1].matchAll(/"([^"]+)"/g)].map((m) => `sfx-${m[1]}`);

const always = [
  ["public/test-audio/speech-test.wav", "Broadcast Check clip for Task D/E (SPEECH_CLIP_URL)"],
  ["public/test-audio/SOURCE.md", "provenance of speech-test.wav"],
  ["docs/data/rf-filter-table.csv", "test fixture (tests/unit/rfFilter.test.ts)"],
  ["src/game-preview/nunito-latin.woff2", "font"],
  ["src/game-preview/caveat-latin.woff2", "font"],
  ["licenses/OFL-nunito.txt", "font notice"],
  ["licenses/OFL-caveat.txt", "font notice"],
  ["LICENSE", "code licence"],
  ["ASSET_CREDITS.md", "credits shipped with the site"],
];
const formal = [
  ...artwork.map((a) => [`src/storybook/assets/art/${a}.jpg`, "story illustration"]),
  ["src/storybook/assets/audio/music-storybook.ogg", "BGM"],
  ["src/storybook/assets/audio/amb-rain-loop.ogg", "storm rain"],
  ["src/storybook/assets/audio/vo-nov3-signoff.ogg", "Nov. 3 tape"],
  ...effects.map((e) => [`src/storybook/assets/audio/${e}.ogg`, "effect"]),
  ["src/game-host/assets/voice/vo-station-id.mp3", "Station ID voice"],
  ["src/game-host/assets/voice/vo-nightly-signoff.mp3", "nightly sign-off voice"],
  ["src/game-host/assets/voice/vo-nov4-signoff-master.mp3", "Nov. 4 receiver input"],
  ["src/game-host/assets/media-captions.json", "recording captions"],
];
// Requested by the code, absent on purpose; the code treats them as unavailable.
const optional = [
  ["src/storybook/assets/audio/sfx-tape-click.ogg", "storybook-preview tape click (not shipped)"],
  ["src/service-bench/assets/notebook/notebook-open-spread.png", "notebook paper art (CSS fallback used)"],
];

let failed = 0;
const line = (status, path, why) => console.log(`${status.padEnd(9)} ${path}  (${why})`);
for (const [p, why] of always) {
  if (existsSync(join(root, p))) line("ok", p, why);
  else { line("MISSING", p, why); failed++; }
}
for (const [p, why] of formal) {
  if (existsSync(join(root, p))) line("ok", p, why);
  else if (release) { line("MISSING", p, why); failed++; }
  else line("fallback", p, why);
}
for (const [p, why] of optional) line(existsSync(join(root, p)) ? "ok" : "optional", p, why);

// Captions: the three long broadcasts need cues; Station ID captions are still pending.
const captionsPath = "src/game-host/assets/media-captions.json";
if (existsSync(join(root, captionsPath))) {
  const cues = JSON.parse(read(captionsPath)).cues ?? {};
  for (const id of ["vo.nightly.signoff", "vo.nov3.signoff", "vo.nov4.signoff"]) {
    if (!cues[id]?.subtitles?.length) { line("MISSING", `${captionsPath}#${id}`, "captions"); failed += release ? 1 : 0; }
  }
  if (!cues["rx.station.id"]) line("pending", `${captionsPath}#rx.station.id`, "Station ID captions not yet written");
}

if (checkDist) {
  const dist = join(root, "dist");
  if (!existsSync(dist)) { line("MISSING", "dist/", "run a build first"); failed++; }
  else {
    for (const page of ["index.html", "game-preview.html", "game.html", "service-bench.html"]) {
      if (!existsSync(join(dist, page))) { line("MISSING", `dist/${page}`, "entry page"); failed++; }
    }
    if (!existsSync(join(dist, "test-audio/speech-test.wav"))) { line("MISSING", "dist/test-audio/speech-test.wav", "public asset"); failed++; }
    const built = existsSync(join(dist, "assets")) ? readdirSync(join(dist, "assets")) : [];
    const stem = (p) => p.split("/").pop().replace(/\.[^.]+$/, "");
    for (const [p, why] of [...always.filter(([p]) => p.endsWith(".woff2")), ...formal.filter(([p]) => !p.endsWith(".json"))]) {
      if (!existsSync(join(root, p))) continue; // absent source: covered above
      const hit = built.some((f) => f.startsWith(`${stem(p)}-`) || f === p.split("/").pop());
      if (!hit) { line("NOT BUILT", `dist/assets/${stem(p)}-*`, why); failed++; }
    }
  }
}

console.log(`\nprofile: ${release ? "release" : "fallback"}${checkDist ? " + dist" : ""} · ${failed ? `${failed} failure(s)` : "ready"}`);
process.exit(failed ? 1 : 0);
