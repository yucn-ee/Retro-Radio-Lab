# P0 independent player experience polish

Base: `integration/rrl-playable-mvp` at `78fdc9b4ca02918517144fa0373420b0e2228a65`.
Branch: `codex/player-experience-polish`. No deployment or merge into main.

## Boundaries

This is a presentation/input patch against the pinned public API. It does not change
`src/receiver/`, the Story Director, Task Monitor, task thresholds, the receiver frequency
mapping, formal artwork/audio, or any of the eleven notebook lessons. No antenna/Task A.
`measurement-feed.ts`, its confirmation scheduling and the host's event/state logic remain
unchanged. The developer task selector is still opt-in; the normal game does not need it.

## Input behavior

The full dial is still 600–1600 kHz with 1 kHz steps. The 300-degree artwork travel stays
mapped to the selected frequency. Pointer motion accumulates relative angles: the marker
never jumps to the pointer's starting location. Normal dragging uses 0.30 times the old
sensitivity (a 60-degree gesture changes 60 kHz); Fine or held Shift uses 0.03 (6 kHz for
the same gesture). Neither mode detects or snaps to a station. Fine remains a local UI
preference, not a ReceiverState field.

- Click the existing painted scale for coarse positioning.
- Normal arrow keys and the small −1/+1 vernier aid change 1 kHz.
- Page Up/Down or Shift+arrows change 10 kHz.
- A wheel motion of 40 CSS pixels changes 1 kHz (wheel up increases frequency). Small
  trackpad deltas accumulate. Wheel commit follows 180 ms of quiet; no render is requested
  on each wheel sample. Ctrl+wheel remains browser zoom. Pointer drag still commits on
  release; no streaming FFT or synthesized between-render waveform is added.
- All values clamp at the existing endpoints. Pointer capture, touch, hub drag, keyboard
  focus and the existing fine controls are retained. RC/LPF/volume rotary sensitivities
  are unaffected by the new optional tuning-only sensitivity callback.
- Needle, marker, painted frequency text and vernier output use the same actual rounded
  selection, including while dragging. This avoids fractional visual values disagreeing
  with the selected 1 kHz state.

## Search and measurement presentation

`station-search.ts` draws an explicitly illustrative position diagram, not a spectrum.
The upper strip always shows the full 600–1600 dial, both authored station positions,
the selected position and the lens window. The lower area shows a 60 kHz window around
the selection, bounded by the full dial, with 10 kHz ticks and a moving cursor. The header
reports the actual selected dial frequency. No FFT bins, amplitudes, noise or peaks are
created by this diagram. Canvas accessibility text explicitly distinguishes it from FFT.

Measured RF Spectrum still draws the exact published bins/response without smoothing,
interpolation or changes to units. Off-station published results show **Noise only** and
**Parked filter · −3 dB**. Loading is labelled **Updating** / **Updating · Prior**; prior
curves remain marked as prior, HOLD remains the published snapshot. The search view stays
Illustrative even while a separate measurement is updating.

## Storybook presentation

The Storm docking point is now `display: contents`; its reader uses the same fixed,
full-viewport top-layer dialog as other memories, preserving the complete 16:9 image.
It cannot contribute a second page section below the bench.

**Return to controls** (or Escape) closes only Storm's visible reader. It does not resolve
its pending outcome or emit a completed/skipped event. The existing **Read illustration**
entry reopens the same caption. Continue and Skip retain their original outcome semantics.
An external cut can update a tucked-away caption without reopening it; after Skip there
is no active Storm reader to reopen. Other memories/photo semantics, source text,
Reduced Motion, missing-art placeholders and the audio owner are unchanged.

## Player/developer separation

The B–E diagnostic string has moved out of the dialogue footer. Normal play hides it.
With `/game.html?dev=1`, Engineering contains the same live diagnostic summary plus an
expandable **Task metrics & reason codes** JSON view (current official confirmed results
and already-latched results). No result is manufactured by this display. Player-facing
CRT metrics, speech source/missing-recording notices, help, notebook, radio controls,
Storybook subtitles and all progression buttons remain available.

## QA and evidence

Native Chromium scripts (no injected PASS, altered clocks or receiver values):

```sh
npm run dev -- --host 127.0.0.1 --port 5198
# A separate Chromium with --remote-debugging-port=9235 is required.
RRL_PREVIEW_URL=http://127.0.0.1:5198 RRL_QA_OUTPUT=.tmp-logs/player-polish \
  node scripts/qa/player-experience-polish.mjs 1366 768
# Repeat at 1920 1080 and 390 844.
# The existing scripts/qa/playable-mvp.mjs performs the real full B–E → Home walk.
```

Run browser scripts sequentially: the Director intentionally counts idle time only while
the page is visible. Opening another active QA tab during a wait invalidates a wall-time
assumption in the harness, rather than establishing a game failure.

Acceptance results and evidence index are recorded below after final verification.

## Later Kiro integration

No new receiver export or contract event is required by this patch. Reconcile these UI
consumers after Kiro's current API revision: off-station/publication tags and parked-filter
metadata; official reference-curve availability; task failure/display fields; sequential
RC/LPF unlocks and calibration direction hints; PASS/Continue ownership. This patch does
not implement any of those forthcoming behaviors. The local sensitivity and search lens
remain separate from the RF mapping and evaluator. Keep the Storm view-only tuck/reopen
behavior separate from the Director's formal cutscene outcomes during the next merge.

## Verified results (2026-11-30)

- `npm run typecheck`: passed. `npm run build`: passed, 148 modules, `game.html` included.
- Full `npm test`: 801 passed, 1 existing opt-in measurement test skipped; 73 passed files,
  1 skipped. No Kiro formal test was edited. Added eight UI-only search-lens cases.
- Real Chromium 156, 1920×1080, 1366×768, 390×844: the built game reached Home and replay
  through actual B–E confirmation results. All seven beats and six memory requests were
  observed, including skipped memories, the delayed Storm cut, notebook/cassette readers,
  real companionship wait, calibrated stand-in playback and the original ending.
- Native mouse/touch tests: 60° coarse gesture 820→880; Fine gesture 880→886. The test
  crosses the ±180° cursor-angle boundary, asserts monotonic intermediate state, no
  pointer-down jump and no post-release change. 1079→1080 uses the actual +1 button.
  Arrow 1 kHz, Page Up/Down 10 kHz, wheel 1 kHz, fine buttons, off/endpoint guards and
  Shift+arrow 10 kHz were checked. No receiver store or PASS was injected.
- Search cursor redraw and accessible selected frequency change at 1080→1081→1080.
  Real 1085 guard publication labels Noise only / Parked filter. The next committed
  setting visibly enters Updating. The diagrams do not add measured traces.
- Storm: modal 16:9 reading, Continue, tuck to controls, actual MED selection, reopen at
  preserved caption, Escape, Skip, no late reopening. Both desktop document heights
  equal their viewport (1080/768). On phone the underlying ordinary bench can scroll
  modestly for Bobo/dialogue (936 px in an 844 px viewport); opening the fixed Storm
  reader adds no document height. No horizontal overflow (all three sizes).
- Normal play hides the B–E diagnostic node. `?dev=1` shows the Engineering summary and
  expandable official metrics/reason JSON. Player CRT readings remain available.
- Full walks use Reduced Motion to keep acceptance timing stable. The additional mouse,
  touch and Storm recordings run with normal motion, so the actual reader transitions
  are also exercised. No unexpected browser console/JS errors in successful runs.

The committed native CDP acceptance scripts reproduce these checks and output JSON,
PNG captures and fixed-rate (4 fps) native screenshot frames for silent MP4 recordings.
The evidence bundle contains comparison images, the recordings, original result JSON
and command logs. `before/` was captured from the unchanged base build before rebuilding
this branch, rather than reconstructing its appearance from CSS.

Known limits: actual iOS/Android hardware, Safari/Firefox and human audio listening were
not tested. The six formal memory paintings and host recordings are still pending from
the prior MVP; captures deliberately retain labelled placeholders/test-speech notices.
No assets were generated or changed. The formal audio ownership, task thresholds,
Director state machine, delayed-cut timing and visible-page idle policy remain Kiro's
unchanged implementation. This is not acceptance of Kiro's in-progress interface revision.

## Changed-file map

| Files | Responsibility |
|---|---|
| `src/game-preview/radio.ts`, `rotary-control.ts`, `styles.css` | Tuning-only sensitivity, wheel/keyboard/vernier aid, actual-value artwork synchronization |
| `src/service-bench/station-search.ts` (new), `measurements.ts`, `scope.ts`, `bench.ts` | Illustrative full-band/local lens/cursor; publication status and parked-filter labels |
| `src/storybook/player.ts`, `src/game-host/styles.css` | Fixed Storm reader and local tuck/reopen; no new completion events |
| `src/game-host/host.ts`, `layout.ts` | Move diagnostic summary/values/codes into opt-in developer controls |
| `tests/unit/stationSearch.test.ts` | Lens range and no-fabricated-trace assertions |
| `scripts/qa/player-experience-polish.mjs`, `tuning-boundaries.mjs` | Actual Chromium mouse/touch/keyboard/Storm acceptance and recording frames |
| `docs/ui/player-experience-polish.md`, `docs/development-log.md` | Scope, results, evidence workflow and next API integration boundaries |
