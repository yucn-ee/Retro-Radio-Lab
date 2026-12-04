# QA guide

Three builds exist. Pick the checks that match the build; never relax an assertion to fit another build.

| Build | Contents | Intended for |
| --- | --- | --- |
| Original prototype | `game-preview.html?preview=1`, simulated tuning feedback, no receiver DSP | Historical reference only |
| Full formal media | All runtime media present (`node scripts/check-runtime-assets.mjs --release` passes); this is the public repository and the Pages build | Release acceptance, listening checks |
| Missing-media fallback | Any checkout with media files removed | Checking that the story stays completable without media |

## Before any browser run

```sh
node scripts/check-runtime-assets.mjs            # fallback profile
node scripts/check-runtime-assets.mjs --release  # full formal media
npm run typecheck && npm test
```

## Browser checks (Chromium with CDP on port 9235)

Start Chrome with `--remote-debugging-port=9235 --autoplay-policy=no-user-gesture-required`.

| Script | Build | What it proves |
| --- | --- | --- |
| `scripts/qa/pages-smoke.mjs` | Pages build at `/retro-radio-lab/` (`RRL_RELEASE=1` for full media) | Menu, Story/Free entries, fonts, images, media served under `/retro-radio-lab/`, Broadcast Check, no 404 or JS error |
| `scripts/qa/final-experience.mjs` | Full formal media (variants: missing / pending media) | Complete Story Mode walk with real B–E gates, audio ownership, gains |
| `scripts/qa/final-media.mjs`, `final-gameplay.mjs` | Full formal media | Media lifecycle and gameplay walk |
| `scripts/qa/tuning-boundaries.mjs`, `player-experience-polish.mjs` | Any current build | Dial limits, knob precision, analyzer mode behaviour |
| `scripts/qa/playable-mvp*.mjs`, `broadcast-recovery.mjs` and other older scripts | Earlier milestones | Historical; may reference UI that no longer exists |

Pages smoke test:

```sh
npm run build -- --mode pages && cp dist/game-preview.html dist/index.html
node scripts/check-runtime-assets.mjs --dist
npx vite preview --mode pages --host 127.0.0.1 --port 4184 --strictPort
RRL_PREVIEW_URL=http://127.0.0.1:4184 node scripts/qa/pages-smoke.mjs
```

A local Pages build bundles whatever private media is present. Do not upload it.

Automated checks cover lifecycle, gains, data paths and interaction. Intelligibility, mix comfort, pacing and physical phones need a human.
