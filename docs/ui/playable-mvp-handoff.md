# Playable MVP integration — 2026-11-30

## Sources and merge

- UI/eleven lessons: `fd03326f956b7b731582ca4caaec616041102906` (`codex/notebook-curriculum`).
- Receiver, Final Broadcast and Story Director: `524eb218cf7f18076faefd34be9c860332f5422b` (`feat/receiver-mvp-dsp`).
- Host implementation: `2d6cf81187170d74c19ce5a74f831399d58cd69a`.
- Independent branch: `integration/rrl-playable-mvp`. Merge commit `d8ea6f4`; no textual conflicts. The UI branch is the first parent. No directory or branch was used to overwrite the other.
- `src/receiver/`, DSP/audio/state/config modules and Kiro's formal tests match the Kiro commit exactly. Notebook curriculum, diagrams, paper/turn assets, formal artwork and `asset-layout.json` retain the UI baseline.

Run `npm run dev -- --host 127.0.0.1 --port 5196`, then open `/game.html`. The normal Vite build includes this entry and the separate previews. The formal game has no required Engineering picker, Debug shortcut, substitute PASS or Task A. The older preview entries remain independent. This change neither deploys nor changes the existing Pages workflow, which only deploys `codex/illustrated-ui`.

## Connection and semantic merge decisions

`main.ts` calls `mountGameHost(port => connectGameStory(port))`. The small UI lifecycle adapter delegates to the public `connectStoryDirector(port, options)` and `createFinalBroadcastPrerender(getState, deps)`. It does not implement a story machine or an evaluator. It explicitly cancels **ready as well as loading** broadcast caches on power off, session abort, disposal and departure from Farewell. This makes the §0b cache-lifetime requirement explicit without changing Kiro's modules.

The host consumes both the Director's initial snapshot and `subscribe` events. It also reads the snapshot after a UI event because some state changes, including power-off to farewell idle, publish a presentation without emitting a separate Director status event. Notebook unlock updates are idempotent and preserve the current leaf/sticky. Locked pages remain in the eleven-ID catalogue; navigation only visits unlocked pages. Preview notebooks still expose all pages.

Semantic issues resolved at the host boundary:

| Issue | Resolution |
| --- | --- |
| Director absent from the production entry | Bind the public Director through the shared host. Keep its real B–E gates and timers. |
| Two memories requested in one synchronous photo/naming event | Queue `ill1` then `ill2`. Continue or Skip settles the current scene before showing the next. |
| Cassette-back event requests `ill4`, then immediately selects the analyzer | Defer queued presentation until the event stack finishes; preserve memories during Director-driven view changes. |
| Already in analyzer scene but a local reader/mobile Notebook tab is open | A Director `goTo` still closes local readers and selects the analyzer panel. It does not reset devices. |
| Task context selector still pointing to B | Synchronize it with the public `setEngineeringTask` call. Hide the development selector in normal play. |
| Unlock events could repaint/close an unchanged notebook | Update access/navigation without repainting the current page. |
| Cached final result could survive a power cycle | Cancel the public cache at the host lifecycle boundary, including ready data. |
| Extra provenance text could overflow the existing phone dialogue frame | Reserve its height inside the existing narrative safe area; device/art coordinates stay unchanged. |

The same ReceiverState, measurement feed and audio owner span Workshop, Radio and Service Bench. The existing 180 ms confirmation request remains in `measurement-feed.ts`, outside the 150 ms debounce, guarded by receiver-processing parameters, power, current task and generation. A playback-only volume change is permitted to replace the store object without stranding a confirming result; it does not independently request measurement. D/E select service/RC automatically; returning to C clears service mode while retaining RC and every player calibration. Volume is playback gain only. HOLD freezes a published picture, not task evidence.

## Seven beats / six illustrations

| Beat | Actual engineering/story dependency | Illustration and notebook unlocks |
| --- | --- | --- |
| Intro | Prologue confirmation, then receiver power on | Receiver Architecture after prologue; Using the Service Analyzer on first analyzer view. |
| Static | Real B confirmed; Station A held for the Director's two seconds | Signal and Noise, Frequency Tuning; Carrier and Sidebands after B. |
| Listener | Greet visible Bobo, read the photograph back, then Play the tape | `ill1` The First Encounter; `ill2` The Listener, in order. |
| Storm | Real C confirmed; the current tape run reaches its cut while C is latched; read cassette back | `ill3` The Storm; `ill4` The Morning After. RF Filtering on entry; Bandwidth and Sound Quality after C. |
| Wait | Real D, then real E; tuned companionship time | Envelope Detection / RC Time Constant for D; Audio Low-pass Filtering for E; `ill5` Grandpa's Recording. No countdown, numerical wait indicator or timer is presented. |
| Farewell | B–E latched and companionship complete | Public calibrated pre-render, then playback end or Finish reading in Transcript. Stay with Bobo enters Ending. |
| Ending | Receiver off or the Director's real idle path | Engineer's Reference; `ill6` Home; Play again creates a fresh session. |

The current Director's §0b flow is authoritative over the historical antenna/Task A notes elsewhere in the design documents. Notebook reading, formulas and references are optional. Contextual clues use the existing HUD's expandable help. No new engineering gate or threshold was added.

## Browser evidence and measured engineering values

Actual Chromium 156 runs from `/game.html`, using native mouse/touch-emulation clicks and keyboard controls, completed Intro → Home → Play again at **1920×1080, 1366×768 and 390×844**. The runs used no Debug selection, injected clock, task stub or forced result. They read published UI for their assertions. The full walk was repeated against the built output at all three sizes. Its screenshots use Reduced Motion for reproducibility; separate desktop and phone notebook checks also passed with normal page-turn motion enabled.

At dial 1080, initial WIDE, then MED, Tau 200 µs and Audio LPF 2000 Hz:

| Task | Published confirmed metrics |
| --- | --- |
| B | levelLossDb1000 **0 dB**; fidelityDeltaDb **0 dB** |
| C | DIR **49.096929 dB**; fidelity1700 **−0.487020 dB** |
| D | post tracking error **0.01649494**; efficiency **0.78469869**; speech error **0.01978493**; speech efficiency **0.73671630** |
| E | hiss reduction **27.276566 dB**; voice loss1000 **0.00006183 dB**; voice loss1700 **0.30348331 dB**; speech error with LPF **0.01735874**; speech efficiency **0.73671630** |

All four were latched from the official Monitor's **confirmed PASS**, following real first-render confirming results. Values agreed across the three viewport runs. No control was reset at the intervening beats. The subsequent RC station probe can show a different DIR from C's earlier ideal-detector result; the host preserves the actual latched evidence separately from the current reading.

Additional actual-browser checks: 1090 and 1085 do not pass B; power off during B confirming clears current evidence; a playback-only volume adjustment during confirming still receives the automatic second render; WIDE interference and NARROW fidelity fail C; Tau 1000 fails clipping and Tau 20 fails level; LPF 6000 leaves hiss and 1200 loses voice. HOLD preserved the exact published canvas while a new failed RC measurement arrived; release and COMPARE remained operational. Skipping Storm did not reopen it at the delayed cut. Missing final audio reached Ending via the transcript. Power cycle during companionship retained earned tasks and invalidated the broadcast cache. Mouse and touch drags produced continuous, monotonic tuning/RC values, stopped on release, and preserved volume operation.

A separate recovery walk also powered off during actual farewell playback, resumed a fresh run, verified that the old source did not end the new run early, then used the real twenty-second idle Home path.

Separate notebook checks at desktop and phone sizes verified the initial unlock snapshot, subsequent unlocks, locked Previous/Next navigation, retained reading position, KaTeX, Escape and focus return. Normal browser playback ended through the actual AudioBuffer source event. These checks do not establish subjective sound quality or physical-phone audio behavior.

## Chrome 35-second render measurement

Measured with the unchanged public `renderFinalBroadcast` in Chromium 156 at 48 kHz, MED / dial 1080 / Tau 200 µs / LPF 2000 Hz. A **35-second benchmark-only repetition of the existing M1 speech test clip** was used because the real Nov. 4 recording is absent. No benchmark material was saved as a game asset or fed into story progress.

- 1,680,000 output samples: Core `renderMs` **804.2 ms**, end-to-end call **809 ms** on this cloud machine.
- CDP `Runtime.getHeapUsage` before/after: JS used **2,737,564 → 2,840,084 bytes**; backing storage **14,471,511 → 176,559,315 bytes**. These are snapshots including typed-array backing stores, **not process peak RSS**. Garbage collection and browser configuration affect them.
- A real Objective toggle click during rendering succeeded, taking **559 ms**. Observed interval gaps reached **387.6 ms**; two delivered long-task entries were 175 and 119 ms. The UI can respond between Core stages, but this is not hitch-free rendering. The DSP was not moved, rewritten or optimized in this integration.
- Public prerender cancellation, retry, stale-parameter detection and cache clearing were checked in Chrome. The official Node suite covers calibrated/miscalibrated signal quality and superseded render publication.

The shipped default test clip renders about 5.05 s including its prefilter padding. The 35-second numbers are a benchmark, not a claim that a final 35-second host performance exists or was listened to. No human listening acceptance was performed. CRT frames remain offline commit measurements, not a live FFT of final playback.

## Missing formal materials / replacement slots

No formal story/audio assets were generated in this change. Existing Workshop/Radio/Bench/Bobo art stays intact.

| Directory | Files / format | Current behavior |
| --- | --- | --- |
| `src/storybook/assets/art/` | `story-ill-1-yard-kitten`, `story-ill-2-stars-listening`, `story-ill-3-storm-waiting`, `story-ill-4-morning-ghost`, `story-ill-5-workbench`, `story-ill-6-home`; **WebP, PNG or JPG**, 16:9, preferably 1920×1080, captions excluded | Six clearly labelled illustration placeholders; full composition fit on mobile. |
| `src/receiver/assets/` | **`vo-nov4-signoff.ogg`** or **`.wav`**, supplied Nov. 4 master, about 35 s, mono preferred, no clipping; normal browser-decodable rate | The host automatically discovers it on dev/build and uses the existing speech prefilter to downmix/resample to 48 kHz and band-limit it before public calibrated rendering. The clean master never enters the HTMLAudio cue table. If a supplied master fails, the transcript fallback is used. |
| `src/storybook/assets/audio/` | **`vo-nov3-signoff-1.ogg`**, **`vo-nov3-signoff-2.ogg`**; mono 22050/24000 Hz preferred, second segment ends at “good n—” | Captions and the Director's 20 s missing-tape fallback. Both voice segments are needed. |
| `src/storybook/assets/audio/` | **`music-storybook.ogg`**, **`amb-rain-loop.ogg`**, **`sfx-tape-click.ogg`**; normal Ogg browser audio, seamless loops where applicable | Optional tracks absent. Shared music/rain/effect slots are wired; real multi-track listening awaits these files. |
| Existing Receiver Core input slot | Formal station-ID voice (“Moonlight Radio…”) still pending | The current station probe is the Core's real tone/noise simulation. It is not an actor's station-ID recording. The final default message uses `public/test-audio/speech-test.wav`, visibly labelled test speech, never a final host performance. |
| `src/service-bench/assets/notebook/` | Existing optional `notebook-open-spread.png`, `notebook-single-page.png`, `notebook-sticky-note.png` slots | Retained CSS paper/sticky prototypes; eleven lessons, diagrams and formulas are complete. |

Pending material does not synthesize a task result. Missing speech **during D/E's safety check** stays unavailable; it cannot pass by reading a transcript. The normal MVP currently has the required M1 speech test clip, so B–E can be verified. The final broadcast's separate missing-source fallback is a story reading path only.

## Reproduce and limitations

The scripts under `scripts/qa/` use Node's built-in CDP WebSocket client; no browser package was added. Start Vite on 5196 and Chromium with a fresh user data directory and `--remote-debugging-port=9235`, then:

```sh
node scripts/qa/playable-mvp.mjs 1920 1080
node scripts/qa/playable-mvp.mjs 1366 768
node scripts/qa/playable-mvp.mjs 390 844
node scripts/qa/playable-mvp-edge.mjs 1920 1080
node scripts/qa/broadcast-recovery.mjs 1366 768
node scripts/qa/notebook-unlocks.mjs 390
node scripts/qa/receiver-gestures.mjs 390
node scripts/qa/volume-confirmation.mjs
node scripts/qa/receiver-chrome-benchmark.mjs
```

Run browser walks sequentially so their real idle/companionship clocks have a visible tab. Defaults: `RRL_PREVIEW_URL=http://127.0.0.1:5196`, `RRL_CDP_URL=http://127.0.0.1:9235`, `RRL_QA_OUTPUT=.tmp-logs/playable-mvp`. Outputs are screenshots and measured JSON, ignored by Git. The benchmark creates its own test ReceiverState and never alters formal game progress. The edge walk deliberately blocks the final test-audio request; expected network failure is distinct from an unexpected JS exception.

Evidence bundle: chapter screenshots for all three sizes, raw walk/edge JSON, Chrome render/memory JSON and command logs. The repository does not embed large screenshots as production assets. Physical iOS/Android, Safari/Firefox, final illustration quality, final 35 s recording playback and actual BGM/rain/voice listening remain unverified until assets and devices are supplied. The current main-thread Core has the measured short input delay noted above; no real-time audio/DSP claim is made.

## Command verification

- `npm run typecheck`: passed.
- `npm test`: **793 passed, 1 existing opt-in measurement skipped** (72 passing files, 1 skipped). Kiro’s formal tests were not edited.
- `npm run build`: passed with `game.html` and the independent preview entries.
- Unit additions cover queued/cancelled memory delivery, eleven-ID unlock compatibility and public prerender lifetime ownership. Browser checks provide the actual interaction/story evidence described above; unit success alone is not treated as that evidence.
