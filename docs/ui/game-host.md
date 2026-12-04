# Game Host integration

Current production binding and verification: [Playable MVP handoff](playable-mvp-handoff.md), based on UI `fd03326` and Kiro `524eb218`. `/game.html` now uses the public Story Director; the sections below also describe the reusable unbound host/preview interface.

Run `npm run dev` and open `/game.html`. Confirm the prologue, inspect the radio in the Workshop, or open Service Bench from the scene navigation. The regular Vite build includes `game.html`. The legacy Pages build keeps its current entry.

The host moves the same illustrated radio controls between the existing close-up and Service Bench layouts. The device, ReceiverState, measurement subscription and playback survive scene changes. The bench chooses a mobile tab without starting a new run. `game-preview.html`, `service-bench.html` and `storybook-preview.html` remain separate previews. The host omits the preview task picker and presents unavailable engineering results until a real adapter reports them.

## Director handoff

Use `mountGameHost(connectDirector)` from `src/game-host/host.ts`. The callback receives a fresh `GameSessionPort` on startup and on Play again. Return an adapter with `onEvent`, an optional B–E `getTaskResult` reader, and a disposer when the Director owns subscriptions or timers. The port's `AbortSignal` is aborted on restart. Power off resets the measurement feed and audio even inside the same session.

- `getReceiver()` and `getMeasurement()` read current settings and the accepted live publication. `onMeasurement` observes the same feed. It supplies `null` while the current reading is unavailable. Held CRT frames and Debug selections do not enter the Director.
- `goTo()` and `present()` let the Director control the view, line, Bobo, chapter action, cassette availability and transcript. With no Director the host stays in the prologue/Workshop setup while the P0 receiver remains usable.
- The typed input events include `prologue.completed`, `power.changed`, tuning changes and commits, `filter.changed`, `view.changed`, `object.opened` with photo/cassette side, `bobo.clicked`, `chapter.actionPressed`, and `idle.tick`. A transcript produces `transcript.opened` at entry and `transcript.completed` from Finish reading at the bottom. Closing the reader alone does not complete it.
- `showCutscene()` and `openRecordingPhoto()` use the same silent Storybook Player. The modes and asset filenames follow [the Storybook handoff](storybook-player.md). For `ill3`, supply a fresh `stormRunId` matching the active tape cue run. Storm is below the analyzer in normal document flow and its dialog is nonmodal. The footer shortcut focuses the reader, and the existing bandwidth controls remain operable. A cut can only update that already-open run. Skip, return, power off and restart invalidate the active presentation. A delayed cut or duplicate opening of the same tape run cannot reopen it.
- The host forwards UI events. The Director decides which events and measured results count toward chapter changes. The prior [integration audit](storybook-integration-audit.md) contains the seven-beat trigger table. All progress evaluation depends on real B–E results.

## Audio handoff

Use the port's `playCue`, `stopCue` and `setGain`. There is one receiver/broadcast program, one music loop, one rain loop and one effects slot. A program cue reserves the receiver's playback slot, so later P0 publications cannot play a second program over it. Releasing the cue restores the latest matching receiver buffer. Circuit volume scales the receiver or broadcast slot. Changing volume does not request another render.

The host plays the two supplied Nov. 3 voice segments as one named cue. It reports correlated `cue.marker` / `cue.ended` events at the cut, and reports missing or failed media as unavailable. For Nov. 4, call `playCue` with a `prepare(signal)` callback that invokes the future calibrated render. The host reserves the program while preparing and plays the returned buffer once. The source master is absent from the playable asset table. Any caption fallback timing remains the Director's responsibility.

A scene return keeps the receiver session and the current audio owner, while dismissing local readers and the active Storm presentation. Power off clears all audio slots, active/pending audio and the measurement generation. Play again also aborts the Director port and reinstates default receiver settings, clears HOLD and resets authored presentation back to the prologue. A previous period's delayed render cannot re-enter playback. No formal artwork or Ogg files were added.

## Historical integration dependencies (now connected in the playable branch)

- Published B–E evaluator results with measured metrics, reason keys, current commit generation and the formal consecutive-commit rule. The unified contract must remove the legacy Task A conditions at `static` and `farewell`.
- Public RC/Service Mode, hiss and adjustable LPF path, plus official measurement fields. The host leaves the RC and LPF controls disabled until supported.
- Calibrated final broadcast render with loading and cancellation behavior, and the measured whistle-leak cue if used with the Nov. 3 asset.
- Seven-beat Director and its formal cue, object and notebook unlock mapping. The host is ready to receive presentation requests and qualified results through the adapter.

The dependencies above are now supplied by Kiro’s 524eb218 and bound through `story-connection.ts`. The current remaining work is formal media supply and device/listening acceptance, detailed in the linked MVP handoff.
