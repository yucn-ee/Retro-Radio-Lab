# Integration Contract: Story, Gameplay and Audio

Status: contract draft for Codex. **Not implemented.** No code in `codex/game-prototype` or `feat/am-receiver-m1` was changed. Names are proposals; Codex may rename them as long as the mapping stays one-to-one.

Related: `story-rewrite.md` (text and canonical timeline), `gameplay-flow.md` (rules), `audio-cue-sheet.md` (cues and priority), `../project-brief.md`.

## 1. Ownership

- The game UI (Codex) owns DOM, input, views and the radio settings object.
- A small story director module reads game events, keeps the beat state, and emits requests (section 3).
- The DSP (`src/dsp/*`, `src/audio/*` on `feat/am-receiver-m1`) is called only to pre-render the two MVP DSP cues. The director never calls DSP functions per frame.
- There is one radio settings object (`frequencyKhz`, `bandwidth`, `power`). Views and the director read it; nobody keeps a copy (steering DSP rule 2).

## 2. Game events (UI -> director)

| Event | Payload | Fired when | Existing source |
|---|---|---|---|
| `power.changed` | `{ on: boolean }` | Power switch toggled | `receiver-power` |
| `tuning.changed` | `{ frequencyKhz: number, strength: number, locked: boolean }` | Every dial change | `onChange` + `previewTuningFeedback` |
| `tuning.committed` | `{ frequencyKhz: number, locked: boolean }` | Drag released or step pressed | `onCommit("tuning")` |
| `filter.changed` | `{ bandwidth: "wide" \| "medium" \| "narrow" }` | Filter button | `onCommit("filter")` |
| `bobo.clicked` | `{ presence: "hidden" \| "faint" \| "visible" }` | Bobo clicked | `bobo` |
| `object.opened` | `{ id: "desk-note" \| "cassette-case" \| "tag", side?: "front" \| "back" }` | Note reader page shown, or radio inspected | `desk-note`, `note-reader`, `inspect-radio` |
| `view.changed` | `{ view: "workshop" \| "radio" }` | View switch | `inspect-radio`, `return-workshop` |
| `transcript.opened` | `{ cueId }` | Transcript button | `read-farewell` |
| `clue.requested` | `{}` | Hint button | `show-clue` |
| `idle.tick` | `{ idleMs: number }` | Once per second without input | new timer |
| `cue.marker` | `{ cueId, marker: string }` | Audio reaches a named marker | audio layer |
| `cue.ended` | `{ cueId }` | Audio cue finished | audio layer |
| `chapter.actionPressed` | `{ beat }` | `chapter-action` button | `chapter-action` |

Derived signals computed by the director (not new UI state):

- `tuned` = `power && frequencyKhz === 1080`
- `near` = `power && strength >= 0.5` for 1080
- `whistle` = `power && frequencyKhz === 1090`
- `tunedMs` = hidden accumulated time while `tuned`, per beat. **Never rendered.**

## 3. Director requests (director -> UI / audio)

| Request | Payload | Handled by |
|---|---|---|
| `showLine` | `{ lineId, speaker: "narration" \| "you" \| "bobo" \| "host" \| "object", captionId? }` | `story-narration`, `dialogue`, `bobo-response` |
| `setObjective` | `{ text }` | `objective-text` |
| `setClue` | `{ index: 0..2, text }` | `story-clue` |
| `setBobo` | `{ presence: "hidden" \| "faint" \| "visible", pose: 1..8 }` | `bobo` (asset suffix -1 to -8) |
| `setNote` | `{ id: "desk-note" \| "cassette-case", available: boolean }` | `desk-note` |
| `playCue` | `{ cueId, loop?: boolean }` | audio layer |
| `stopCue` | `{ cueId, fadeMs?: number }` | audio layer |
| `setGain` | `{ cueId, db: number, rampMs: number }` | audio layer |
| `showAction` | `{ label: "Play the tape" \| "Stay with Bobo" \| "Play again" }` | `chapter-action` |

Line ids follow `line.<beat>.<n>`, caption ids `cap.<beat>.<n>`. The text of each id is the matching line in `story-rewrite.md`, stored in the i18n key-value table (English first).

## 4. Beat state machine

```
intro    --power.changed{on}-----------------------------------------> static
static   --tuned held 2000 ms (Bobo visible)--------------------------> listener
listener --bobo.clicked once && object.opened{desk-note, back}--------> naming lines, showAction "Play the tape"
listener --chapter.actionPressed--------------------------------------> storm
storm    --cue.ended{vo.nov3.signoff} && narrowAtLast && case back read--> wait
storm    --cue.ended{vo.nov3.signoff} && !narrowAtLast, first miss----> replay vo.nov3.signoff
storm    --second miss-----------------------------------------------> wait (full captions shown)
wait     --tunedMs >= 12000------------------------------------------> farewell
farewell --cue.ended{vo.nov4.signoff} || transcript read to end-------> showAction "Stay with Bobo"
farewell --chapter.actionPressed--------------------------------------> ending
ending   --power.changed{off} || idleMs >= 20000---------------------> final
final    --chapter.actionPressed{"Play again"}-----------------------> intro (full reset)
```

`ending --power.changed{off}` also sends `setBobo{ presence: "visible", pose: 6 }`. This is the only transition where Bobo stays visible without power; everywhere else `power.changed{off}` sends `setBobo{ presence: "hidden" }`.

`narrowAtLast` = `bandwidth === "narrow"` when `cue.marker{vo.nov3.signoff, "last-sentence"}` fires. The cassette case becomes available (`setNote`) at `cue.marker{vo.nov3.signoff, "cut"}`.

## 5. Cue triggers (MVP)

| Condition | Requests |
|---|---|
| `power.changed{on}` | `sfx.power.on`, then `amb.static.loop` |
| `power.changed{off}` | `sfx.power.off`, stop all loops and voices |
| `tuning.committed` (step) | `sfx.knob.tick` |
| `filter.changed` | `sfx.filter.switch`; whistle gain WIDE -6 dB / MED -16 dB / NARROW off |
| `whistle` | `rx.whistle.1090` at 0 dB, loop |
| `tuned` in `static` / `listener` | `rx.station.id`, loop; whistle leak per filter |
| "Play the tape" | `sfx.tape.click`, then `vo.nov3.signoff`; whistle leak per filter |
| marker `cut` | `sfx.tape.click`; static at low gain as hiss |
| `wait`, `tunedMs >= 9000` | `sfx.tape.click` (record click) |
| enter `farewell` | `vo.nov4.signoff`; whistle leak per filter |
| `tuned` becomes false during a voice | `setGain` voice -18 dB, static up. Do not stop or restart the voice. |

Optional cues from `audio-cue-sheet.md` section 4 attach to the same events (for example `sfx.purr` on marker `good-night`).

## 6. Mapping game values to the DSP

The game dial and filter are fictional (`docs/handoff.md`). For the DSP cues only:

| Game state | DSP render |
|---|---|
| `tuned` (1080) | `rx.station.id`: speech path on station A, receiver tuned to A (8000 Hz) |
| `whistle` (1090) | `rx.whistle.1090`: receiver tuned to B (16000 Hz) |
| WIDE / MED / NARROW | Not mapped. The DSP band-pass stays at 5000 Hz. Filter sound is the Mix gain in section 5. |

Renders run once after the first user gesture, 3-5 s each (inside the validated 1-5 s range), and are kept as `AudioBuffer`s. No per-frame DSP.

## 7. Fallback and accessibility

- Missing or failed audio: the director continues on text. `cue.marker` and `cue.ended` are synthesised from a caption timing table, so no beat can stall on audio.
- DSP pre-render failure: use the exported fallback file for `rx.station.id`; for `rx.whistle.1090` use static only; log once to the console.
- Captions are on by default; non-verbal cues have bracketed captions.
- The transcript button gives the full text of both sign-offs.
- No beat needs fast reflexes. `wait` shows no timer; idle while tuned still counts.
- Respect `prefers-reduced-motion` for Bobo fades.

## 8. First implementation batch for Codex (proposal)

Batch 1 makes the full story playable with text and MVP sound:

1. Story director module and the beat state machine (section 4), replacing the current five chapters.
2. Seven beats of text from `story-rewrite.md` in the i18n table; clue text per beat from `gameplay-flow.md`.
3. Bobo presence and pose mapping (`setBobo`).
4. Hidden accumulated tuned timer for `static` and `wait`.
5. Cassette case as a second note-reader content; tag and rig label as narration lines.
6. `storm` filter logic: caption variants, `narrowAtLast`, one replay.
7. Ending power-off branch and 20 s idle.
8. Audio layer with the MVP cues, gain control, ducking and text-only fallback. Asset files may be silent placeholders until the Piper lines are produced.

Batch 2: pre-render `rx.station.id` and `rx.whistle.1090` with the existing DSP; produce and add the Piper lines; Modern SDR View panel using the Milestone 1 spectrum renderer on the pre-rendered buffers.

Batch 3 (if time allows): items from `audio-cue-sheet.md` section 4.

## 9. Out of this contract

- No DSP pipeline changes, no AudioWorklet, no live band-pass or continuous tuning (`audio-cue-sheet.md` section 5).
- No save system, no extra endings, no new stages. The seven beats map onto the fixed stages: `intro` = Prologue; `static`, `listener` = Stage 1 Tune; `storm`, `wait` = Stage 2 Filter; `farewell`, `ending` = Ending.