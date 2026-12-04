# Release candidate — local formal media integration

**Local integration/QA only. All 17 supplied media assets still lack confirmed redistribution rights. No media, recording-derived captions, screenshots or production bundle may be pushed or deployed.**

Continue on `integration/rrl-release-candidate`, from the preflight at `4b0a2c7ca19be7fb882db5077c72b5352112dcd0` and verified gameplay base `c58b29cab3fce6757d6feeee21f94e3b7c2ab212`. The earlier missing-input preflight remains in Git/development history. The supplied `RRL_final_media_handoff.zip` now resolves those missing inputs; it does **not** resolve licensing or constitute human listening approval.

## Installation and rights boundary

All 17 input hashes match the supplied manifest. All six JPEGs are readable; all eleven audio masters/effects decode. Original files, README, manifests and SOURCE records are retained locally. No art pixels, colours or grain were changed; no replacement story media were generated.

`.gitignore` excludes the local JPEG/OGG slots and `src/game-host/assets/`. The code supports absent media and retains the existing placeholder/transcript/test-speech labels. A source-only commit/branch is **not** a distribution of the formal media. The built `dist/` contains restricted material and stays local/ignored. No Pages workflow targets this branch.

Local input: `/workspace/work/rrl-final-media-input/`.
Local evidence: `/workspace/work/rrl-final-media-qa/`.
Private provenance/captions: `src/game-host/assets/source/`, `src/game-host/assets/media-captions.json` (ignored).

| Material | Local runtime path | Publication status |
|---|---|---|
| Six story paintings | `src/storybook/assets/art/story-ill-{1..6}-*.jpg` (exact supplied stems) | User to confirm publication rights for all six |
| Station ID | `src/game-host/assets/voice/vo-station-id.mp3` | ElevenLabs plan, voice and redistribution permissions unconfirmed |
| Nightly signoff | `src/game-host/assets/voice/vo-nightly-signoff.mp3` | Same |
| Nov.3 master | Private `assets/source/masters/vo-nov3-signoff-master.mp3`; original also in input pack | Same; master unchanged |
| Nov.3 runtime cut | `src/storybook/assets/audio/vo-nov3-signoff.ogg` | Derived local file; same rights restriction |
| Nov.4 master | `src/game-host/assets/voice/vo-nov4-signoff-master.mp3` | Same; input-only, never HTMLAudio reception |
| Forget Me Not | `src/storybook/assets/audio/music-storybook.ogg` | Exact version, author, licence, attribution and competition/distribution rights unconfirmed; reported candidate source in SOURCE.csv is not a verified licence |
| Six edited SFX | `src/storybook/assets/audio/{amb-rain-loop,sfx-thunder,sfx-page-turn,sfx-bobo-appear,sfx-bobo-meow,sfx-button}.ogg` | Original authors/URLs/licences and derivative/distribution rights unconfirmed |

The tape-mechanical and tuning-tick sounds were not supplied and remain omitted. The supplied button sound is not relabelled as tape machinery.

## Art and presentation

Native images are 1536×864 except illustration 5, 1536×865. Preserve exact bytes and native dimensions. The existing 16:9 reader uses `object-fit: contain`; illustration 5 retains its complete composition with negligible letterboxing. It fetches the current illustration on demand, with async decode. All six are only about 326–414 kB each. No artificial 1920-pixel master was created. Existing slow drift, Reduced Motion, Continue, Skip, Storm return/reopen and reader outcomes remain.

Subtitles stay in the existing reading region **outside** the painting. Storm's real cut can update a still-active reader, but cannot reopen a skipped/finished one. Returning to controls is local reading visibility, not an artificial cut/completion event.

## Voice sources, duration and captions

| Cue | Master/file duration, seconds (FFprobe) | Chromium/DSP duration, seconds | Route |
|---|---:|---:|---|
| Station ID | 8.515875 | 8.715917 | Existing speech prefilter → Station A AM plus real Station B/noise → current RF/selected detector; one reception cue per current valid setting |
| Nightly signoff | 17.711000 | 17.911000 | Same genuine reception path; Listener illustration, cancellable on departure |
| Nov.3 original | 17.162438 | Preserved master, not played through the raw receiver slot | Source for documented local edit |
| Nov.3 interrupted tape | 16.140000 | HTMLAudio metadata 16.142667 | Recorded **tape asset / playback mix**, as the current source contract specifies; never claimed as RF measurement |
| Nov.4 original | 22.360813 | **22.560813** | Existing speech prefilter → official calibrated Final Broadcast (`renderFinalBroadcast`); no direct clean-source playback |

The 0.2 s difference for received speech is the existing 0.1 s lead plus 0.1 s tail, not stretching to the obsolete 35 s benchmark. Tiny OGG HTMLAudio duration differences are decoder/codec padding; they do not introduce story timers.

The package contains no authored transcript or cut markers. A temporary, local-only faster-whisper 1.2.1 / `base.en` CPU run produced word-aligned transcripts; no recordings were uploaded to an external speech service. Proper station-name capitalisation was normalised. These recording-derived captions replace mismatched test scripts when available, update from the actual audio playback position (subtracting the receiver prefilter's 0.1 s lead), and populate the existing Nov.3/Nov.4 transcript reader. Original non-broadcast story text/rules remain untouched.

Nov.3: word alignment places the final “night” at approximately 16.02–16.26 s. Local derivative ends at **16.14 s**, inside that word, before the following term; final 5 ms fade only. Original MP3 SHA-256 `a941ce63fc877ab0af893221ba054aaec4d719843c135c5e7294b14f75e7d0b6`; derivative SHA-256 `a186ee093d295f77500bcf62dfa5381f6d97a56244948fa338c20931c6841b46`. Exact command, edit and metadata are retained in private `nov3-derivative.json`. The real media end emits the run's cut marker; it is not the legacy 20 s missing-audio fallback.

**Human verification remains required:** exact words/punctuation/timing, the Nov.3 mid-word acoustic cut, and the emotional/subjective quality of the calibrated voice. ASR and automated playback are not a claim of human listening approval.

## Initial playback mix

Linear amplitude factors, not percentages of perceived loudness. SFX values follow the supplied README. The SFX manifest's `gain_db` entries describe edits already baked into the supplied OGG files and are **not applied again**.

| Track | Initial linear gain | Playback behaviour |
|---|---:|---|
| Receiver / received Station ID / nightly / Nov.4 | 1 × receiver Volume | Volume is playback gain only; DSP samples unchanged |
| Nov.3 tape | 0.85 × receiver Volume | Recorded tape owner; replaced/stopped per run |
| Forget Me Not | 0.18 | Storybook loop; 1 s entry/exit fade; 0.045 during a playing voice |
| Rain | 0.45 | Storm through early Wait; 1 s entry/exit fade, no new fade on loop boundaries; 0.2025 under a voice |
| Thunder | 0.30 | Once at the real Nov.3 cut per tape run; reopening a painting does not replay it |
| Page turn | 0.65 | Once at effective notebook turn start, using the existing 580 ms turn hook |
| Bobo appearance | 0.35 | First visible appearance, once per story session |
| Bobo meow | 0.25 | Player interaction only; 1.5 s cooldown |
| Instrument button | 0.50 | Successful receiver/analyzer Power, bandwidth commit, HOLD, COMPARE; no generic story-button click sound |

Non-verbal effects use an additional 0.55 factor while a voice is playing. Music/rain use 0.25/0.45 duck factors. Nov.4 detuning retains the Director's −18 dB programme duck, restored on retuning without rerendering. Default receiver Volume is 0.5. These are initial engineering mix settings, **not** a subjectively accepted mix. The thunder file already contains rain.

## Lifecycle and verification

One shared live AudioContext plays receiver/programme buffers. HTMLAudio music, rain and individual SFX have explicit cancellable owners; no duplicate music/rain owner or standalone preview sound manager is mounted in the formal game. Prepared receptions are aborted/invalidated on relevant setting/session changes. The current run alone may emit a cut/end; the final programme stays reserved until released by its Director. Volume changes affect gain only. Power-off/replay/pagehide clear all owners; an explicit power-off click may finish once. Old async replies cannot revive a new session.

Evidence is from real Chromium 156.0.8078.79, including native mouse/touch/key actions against `/game.html` and real OfflineAudioContext rendering. No mock PASS, debug progression, clock acceleration or story-state assignment is used. Full source/test/build results, paths and remaining review items are recorded below after final QA.

### Caption replacement format

Private `src/game-host/assets/media-captions.json` has a `cues` object keyed by `rx.station.id`,
`vo.nightly.signoff`, `vo.nov3.signoff`, `vo.nov4.signoff`. Each value is
`{ durationS, subtitles: [{ start, end, text }] }`, using seconds in the original recording.
This is replaceable data, not story rules. It may be replaced by a human-approved transcript
without changing the player or Director. Do not commit the current recording-derived text before
publication permissions are confirmed. Task D's existing Broadcast Safety Check still uses the
Core's standard test clip; this round changes the final programme input, not that engineering rule.

### Source checks and human review boundary

FFmpeg decoded all eleven audio files fully: finite PCM samples and sample peaks at/below 0 dBFS.
This does not establish true peaks, perceived loudness, intelligibility or a seamless audible loop.
ASR ran locally with a temporary tool outside the project; package.json/lockfile are unchanged.
Physical iOS/Safari and Android playback, device speakers/headphones, background/lock-screen audio,
subjective noise/whistle/voice balance, rain/music loop seams and final voice acting acceptance
remain developer checks. No human listening result or source licence was invented.

### Power-cycle corrections found by real media QA

The first Storm power-cycle acceptance exposed an existing UI lifecycle bug: `MeasurementFeed.clear()`
disposed the shared scheduler, resetting its generation to zero while the live Director correctly
retained its earlier evidence floor. Fresh real C results appeared on the CRT but could not enable
Continue. The UI now uses the already-public `notifyPowerChanged(false)`, clears publications and
subscriptions, and retains the monotonic scheduler. No Receiver Core, Story Director, thresholds or
formal engineering tests were changed. A frontend generation regression and the full Storm power-off/
on → real C/D/E → Home/replay walk verify the correction. The UI fixture now resets its fake scheduler
between tests instead of relying on production disposal.

Power-on also restores the rain owner only during an active Storm/Wait. The real browser test checks
all owners stop on power-off, a new rain owner starts after power-on, the old/new owners do not overlap,
and the new rain loops normally. Bobo's appearance remains once per story session.

### Acceptance and reproduction

Run `npm run dev`, open `/game.html` with the privately staged material, or build and run Vite preview.
The committed code alone intentionally retains fallbacks; it is not a public copy of the media pack.

- `npm run typecheck`: pass.
- `npm test`: **976 passed, 1 existing opt-in test skipped**, 80 passed files / 1 skipped file.
- `npm run build`: pass with local media; a separate source-only build with all private media/captions
  removed also passes and emits none of the restricted filenames. Private sources were restored exactly.
- Chromium 156 production walks: 1366×768, 1920×1080, 390×844; normal Prologue → Home → Play again;
  native mouse/touch/keyboard controls, true B–E gates, explicit Begin/Continue, all six paintings,
  eleven notebook unlocks and normal final speech completion. The capture waits for actual image decode
  and paint, not merely a header/naturalWidth, before accepting a screenshot. No horizontal overflow,
  captions outside the paintings, and story controls inside each viewport are checked.
- Additional walks: missing Nov.3/Nov.4/music/rain/SFX transport at 390×844 still finishes through the
  recorded-caption/transcript fallback; 1366×768 holds the real Nov.4 request pending, finishes reading,
  then releases the old request and checks that no later programme starts. Both include actual 14 s hidden
  tab exclusion and changed-settings Continue revalidation.
- Broadcast power-off/on at 1920×1080 starts a fresh real programme; 1085→1080 detuning applies the actual
  −18 dB gain and restores it without another programme render. Separate 1366×768 Storm power-cycle
  acceptance verifies the scheduler/rain corrections and then finishes the whole game.
- All six SFX produce actual native `playing` events. Two effective notebook turns produce two sounds;
  first Bobo appearance/meow cooldown and Storm cut each produce one cue. Rain wraps its actual 8 s
  loop multiple times. No MP3 master is played by HTMLAudio; received speech uses the shared buffer output.
- Native mouse and touch knob drags update continuously. Normal-motion notebook turns, physical
  HOLD/COMPARE/Power sounds and rapid power cycles pass. `pagehide` telemetry, collected **after** the
  host cleanup and read on a later same-origin page, reports `assetsActive: 0`, `unstoppedBuffers: 0`.
  Inspector context metadata alone was inconclusive and is not used as proof of audibility.
- A real image-404 fault releases the reader and permits reopening a good painting. Regular walks have
  no unexpected JS/console errors; missing-media/404 faults intentionally generate resource failures.

Evidence scripts: `scripts/qa/final-media.mjs`, `media-observer.mjs`, `media-controls.mjs`, plus existing
`final-tuning.mjs` and `storybook-error.mjs`. Use `RRL_CDP_URL`, `RRL_PREVIEW_URL`, `RRL_QA_OUTPUT` with
an actual Chromium remote-debugging session. `RRL_EDGE=missing|pending` chooses transport faults;
`RRL_AUDIO_POWER=1` / `RRL_STORM_POWER=1` choose actual UI power-cycle paths. No Debug PASS is injected.

One historical extra helper, `notebook-unlocks.mjs`, still assumes a desktop desk-note entry before
Listener and is blocked by the existing formal reveal gate. It was not treated as a production bug or
used to bypass that gate. The media-controls acceptance first earns real B PASS, then reads/flips the
unlocked notebook normally. Initial test-script timing/transport issues were corrected without changing
notebook layout, teaching content or the Director.

Private evidence: `production/walk-{1366,1920,390}.json` and per-scene PNGs; `walk-1920-power-cycle.json`;
`walk-390-missing.json`; `walk-1366-pending.json`; `storm-power/walk-1366.json`;
`interactions/media-controls.json`, `storybook-error.json`, pointer-drag PNGs/logs; source decode and
provenance files. All under `/workspace/work/rrl-final-media-qa/` except source records noted above.

### Measured render snapshots (actual supplied Nov.4)

| Viewport | Output seconds | Core render ms | JS heap snapshot, bytes |
|---|---:|---:|---:|
| 1366×768 | 22.560813 | 627.6 | 20,223,942 |
| 1920×1080 | 22.560813 | 937.0 | 19,055,543 |
| 390×844 | 22.560813 | 651.3 | 76,992,303 |

These are actual game render records on this Cloud Chromium, not the obsolete 35 s test input.
They are single wall-clock samples under QA instrumentation, not a performance guarantee. Heap
snapshots are not peak RSS or a complete accounting of native audio/typed-array backing storage.
Pending preparation remains interactive enough to open/complete the transcript (fault-tested).
Physical mobile performance and listening remain manual checks.

### Other supplied track lengths (FFprobe)

| Track | Seconds |
|---|---:|
| Forget Me Not | 124.100000 |
| Rain loop | 8.000000 |
| Thunder | 7.000000 |
| Page turn | 0.650000 |
| Bobo appearance | 0.367896 |
| Meow | 1.245000 |
| Button | 0.180000 |

### Changed files

- `src/game-host/media-library.ts`, `media-reception.ts`, `final-message.ts`: optional private
  masters/captions and reception adapter using published stages; calibrated final master selection.
- `src/game-host/audio.ts`, `host.ts`, `objects.ts`, `story-connection.ts`: shared mix/owners,
  triggers, actual playback-clock captions, transcript data, cancellation and render evidence.
- `src/service-bench/bench.ts`, `playback.ts`, `measurement-feed.ts`: physical/page-turn hooks,
  playback clock and monotonic scheduler lifetime across power cycles.
- `src/storybook/player.ts`: recording-caption presentation while retaining reader outcomes/layout.
- `tests/unit/gameHostAudio.test.ts`, `serviceBenchConfirmation.test.ts`, `serviceBench.test.ts`:
  mix/lifecycle regressions and frontend fixture isolation. No formal DSP/evaluator tests changed.
- `scripts/qa/final-media.mjs`, `media-observer.mjs`, `media-controls.mjs`: native browser evidence.
- `.gitignore`, this record, integration contract, cue sheet, handoff and development log: rights
  boundary, source distinctions, actual checks and remaining human review.

All binary input/derivative directories, generated recording text and evidence stay private and
untracked. UI layout/art, `src/receiver/`, `src/audio/`, `src/dsp/`, `.kiro/`, package.json and lockfile
are unchanged. This is not permission to publish the materials and is not final human acceptance.
