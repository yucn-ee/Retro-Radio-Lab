# Final gameplay integration (Phase 3)

## Sources and ownership

- Kiro base: `kiro/final-audio-integration`, `28936670a862f6ef01b855dbbead61819d7f244d`.
- UI merge: `codex/player-experience-polish`, `7e080f574fafe8a44486c286fd277ff38d213b46`.
- Common ancestor / previous playable MVP: `78fdc9b4ca02918517144fa0373420b0e2228a65`.
- Target: `integration/rrl-final-gameplay`. Merge `205700197b5709bbdb430c0d10b833e437324e85`, first parent Kiro.

Only textual conflict: both branches appended to `docs/development-log.md`. Both complete
blocks were retained, in order; conflict markers alone were removed. No whole-file winner
was selected. `.kiro/` (specs, steering, hooks, custom agents), Kiro development records,
Receiver Core, Story Director, Task Monitor, thresholds and their formal tests match the
Kiro tip. Art, asset-layout, eleven lesson pages and page-turn assets match the UI tip.

The new host consumes §0d and §5c; it implements no replacement Director or evaluator.
Tasks 13.6 and 13.7 remain deferred and were not undertaken. No main merge or deployment.

## Phase 1 handoff checklist (11 items)

| Handoff item | Binding |
|---|---|
| 1 Actions | Shared contract includes Begin calibration / Continue; generic story button forwards the exact current beat/label. |
| 2 Reader lifecycle | note/cassette close events, desktop notebook dialog close and mobile tab departure emit object.closed; trackReaders:true. Readers close before blocking memories so readers cannot remain stacked underneath them. |
| 3 Epoch | Required GameSessionPort.beginTaskEpoch calls the official API through bench.beginTaskEpoch and invalidates the UI confirmation feed; production never relies on the Director floor fallback. |
| 4 Object availability | Desk notebook openers and photo entry are guarded by deskNoteAvailable; cassette case uses cassetteAvailable. Engineering notebook remains available for unlocked lessons. |
| 5 Snapshot UI | taskStep / activeTask, controls, continueAvailable / blockedReason drive UI. Disabled knobs retain values and explain their lock. Continue is disabled when unavailable (including hidden stale actions), with short English status. |
| 6 Illustration settlement | Finish/Skip/dismiss settle player promises; broken supplied images settle skipped. Absent artwork remains a labelled, manually readable placeholder. Power/restart/page exit clear the queue. Storm tuck/reopen remains view-only and does not settle its outcome. |
| 7 Cue failures | Existing real asset/prepare errors resolve unavailable. Official transcript remains available. No clean source is played. |
| 8 Timing | One existing 1 s idle.tick only. A real visibility-aware monotonic clock is shared by Host idleMs and Director options.now; hidden intervals never enter either clock, including task callbacks while hidden. No new timer or fake QA clock. |
| 9 Transcript | Finish reading forwards transcript.completed. If the Director accepts completion, the host stops the current Nov.4 audio slot and cancels ready/loading caches. |
| 10 Production epoch | Same as item 3; the port method exists before connecting the Director. |
| 11 Reading pause | Same as item 2; queued memories settle in order, closed-reader events remove the formal gate. |

The hidden-tab fix uses the Director's existing injected clock, not a change to its rules.
The transcript cancellation fix also wraps public prerender.ready: cancellation invalidates
its lifetime token and rejects a late ready, instead of returning null which the existing
Director would retry. The public stopCue aborts the pending playback race. This prevents a
late fetch/render from restarting after accepted transcript completion. Run IDs and the
Director's own completion gates are unchanged.

Pagehide aborts the session, disposes subscriptions/Director, clears readers/cutscenes,
turns off the receiver, stops audio and the sole ticker. A BFCache return reloads a clean
session. Play again uses the existing session restart path.

## Phase 2 handoff checklist (7 items)

1. Signal needle reads **carrierLossDb** only. Null produces no valid meter reading, not
   0 dB. For the WIDE flat-loss case, the search/readout prioritizes the published
   tuningErrorDialKhz (dial minus station, marked guide); the hint API uses the oppositely
   signed measured tuningOffsetDialKhz. No direction is inferred from carrier loss.
2. Detector Output shows the actual detectorOutput, labelled Rectifier or RC raw from
   detectorOutputSource, plus measured Post-chain and analytic Aligned reference. The
   reference x[k] is `(k + lagSamples) * 1000 / sampleRate` ms. Samples are not fitted or
   shifted again in the UI. Ripple is an observation tooltip, never a pass rule/direction.
The effective RF passband width also comes from the public `effectiveBandwidthHz` API
and `RF_FILTER_TABLE` at that published centre, so an off-band live dial cannot distort
the Service Mode overlay.

3. Audio Spectrum reuses preSpectrum/postSpectrum/response/cutoffHz. Audio Hz axis,
   measured dBFS on the left, analytic response dB on the right, labelled cutoff. Ideal
   detector/null audioFilter shows unavailable rather than fabricated traces.
4. RF centre in Service Bench and Receiver Core technical panel comes from
   rfFilterCentreHz.data. It is never recalculated from the current dial in service mode.
5. Calibration hints use the matching publication's task result, result and settings,
   after checking result generation and current-setting validity. Stale/invalidated
   publications supply no direction. English messageKey mapping is in calibration-copy.ts.
   Both MEDIUM Task C direction keys use the API's neutral message. No target number.
6. New required RenderResult fields are present in UI test fixtures; existing Core formal
   fixtures/tests are preserved. The old UI clamped-band fixture was corrected to carry
   the actual published centre instead of mixing new settings with a different render.
7. Legends support measured / analytic / illustrative with matching titles and distinguishable
   solid/dashed/dotted traces. Analytic RF/audio responses are not labelled measured.
   The CRT allocates two legend lines internally without moving/resizing its painted opening.

The full-band/local Station Search is still explicitly illustrative; no FFT bins, noise,
carrier peaks or between-render interpolation are generated by the UI. Existing coarse/
fine/wheel/keyboard/touch tuning, HOLD and COMPARE remain. Normal player screens omit raw
reason keys and JSON; those remain in opt-in `?dev=1` Engineering.

## Acceptance and reproduction

Use the actual production build at `/game.html`, not a Debug task preview. The native
Chromium script `scripts/qa/final-gameplay.mjs` performs real keyboard/pointer/touch input,
reads UI/publications only, and never writes Receiver State or a story PASS directly.
`RRL_EDGE=missing` blocks the actual final speech asset after the engineering checks;
`RRL_EDGE=pending` pauses the actual fetch until transcript completion and then releases it.
Those modes also change already-passed settings and restore them through real controls,
and hide the actual browser tab for 14 s to verify the shared visible-time clock.

```sh
npm run typecheck
npm test
npm run build
npm exec vite preview -- --host 0.0.0.0 --port 5200 --strictPort
# Chromium --headless --no-sandbox --remote-debugging-port=9236 ...
RRL_CDP_URL=http://127.0.0.1:9236 RRL_PREVIEW_URL=http://127.0.0.1:5200 \
  RRL_QA_OUTPUT=.tmp-logs/final-gameplay node scripts/qa/final-gameplay.mjs 1920 1080
# Repeat sequentially at 1366 768, 390 844, and with RRL_EDGE=missing / pending.
```

See the final verification entry in development-log.md for executed results. Headless
Chromium touch emulation is not physical mobile or human listening acceptance. Formal
story paintings/voices/music/effects are still pending; all placeholders and stand-in
source notices remain honest.

## Next-round media slots (unchanged, no assets generated)

- Six 16:9 1920×1080 (or larger) WebP/PNG/JPG in `src/storybook/assets/art/`:
  `story-ill-1-yard-kitten`, `story-ill-2-stars-listening`, `story-ill-3-storm-waiting`,
  `story-ill-4-morning-ghost`, `story-ill-5-workbench`, `story-ill-6-home`.
- Final input master: `src/receiver/assets/vo-nov4-signoff.ogg` or `.wav`, about 35 s,
  mono clean speech, no clipping. Existing loader resamples/prefilters then the official
  Core transmits and receives it through the calibrated chain. Never add it to clean playback.
- In `src/storybook/assets/audio/`: `vo-nov3-signoff-1.ogg`, `vo-nov3-signoff-2.ogg`
  (second ends mid-word), `music-storybook.ogg`, `amb-rain-loop.ogg`, `sfx-tape-click.ogg`.
- Existing Notebook PNG replacement slots remain available; eleven lessons and formulas
  are complete. No replacement paper, radio, Bobo or workshop image is required by this patch.

All these are filename stems where supported by the existing media glob. Do not substitute
an unlabeled stand-in voice as the formal host recording. Real-device audio balance and
listening must be accepted once the formal files are provided.

## Executed verification

- `npm run typecheck`: passed. Production build: passed, 152 modules, includes `/game.html`.
- Full `npm test`: **973 passed, 1 existing opt-in test skipped**, 80 passed test files,
  1 skipped. No additional property/mutant suites were introduced. Four narrow UI
  regressions cover the visible clock, late ready cancellation and reference placement;
  one old presentation fixture was made self-consistent with its published RF centre.
- Actual Chromium 156 production walks at 1366×768, 1920×1080 and 390×844 use real B–E
  results and the new Begin/Continue flow to Home/replay. The 1366 edge walk pauses an
  actual pending speech fetch; the 1920 edge walk blocks the actual speech asset after
  calibration. Both verify accepted transcript fallback after real engineering PASS.
- Edge walks change RC after D and E PASS: Continue becomes disabled, then returns only
  after restoring settings and receiving new valid results. D intro locks both controls;
  D active unlocks RC only; E Begin unlocks LPF. No forced adjustment of correct values.
- Both edge walks hide the actual tab for 14 s (not a mocked clock), restore it and confirm
  the companionship wait has not advanced to a memory/farewell. Storm returns to controls,
  reopens at the same caption and can be skipped without a late cut reopening it.
- Photos/ill1, ill2, cassette/ill4, recording/ill5 and Home settle without layered-reader
  deadlock. The normal phone walk plays the Core test-speech render to natural completion.
  Power-off Home and replay reset controls/unlocks/session. No unexpected console/JS errors
  in the final successful walks; expected blocked media requests are not JS failures.
- Detector and Audio Spectrum screenshots show real traces and separate analytic labels;
  audio-Hz/cutoff and dBFS/dB axes are retained. The initial phone hint-over-shortcuts
  overlap found in the screenshot was corrected by reserving local space above shortcuts.

Representative real confirmed metrics (all three sizes agree): B level loss/fidelity
0 / 0 dB; C DIR 49.096929 dB, fidelity1700 −0.487020 dB; D trackingErrorPost 0.01649494,
efficiency 0.78469869; E hiss reduction 27.276566 dB, voiceLoss1700 0.30348331 dB.
These are simulated receiver measurements, not real RF reception or a human audio verdict.

The phone bench uses tabs and necessary vertical reading/controls scrolling; the fixed
Storybook never extends the page. No horizontal overflow is required.

Remaining limits: no physical iOS/Android device or Safari/Firefox check; no formal voice,
BGM/rain mix or human listening acceptance yet. Native OfflineAudioContext work already
started can finish internally after cancellation; the host/Core discard its obsolete result
and prevent it from restarting the accepted transcript/playback run. The image-error path was exercised in the independent player preview with a real 404; the reader settled skipped and could open another scene. All six actual story paintings remain absent and use explicit placeholders. Their real decode/crop/quality must be accepted with the assets.
