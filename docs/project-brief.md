# Retro Radio Lab: Ghosts in the Frequency

**Project Type:** Short narrative puzzle game  
**Target Event:** Kiroween 2026 — Resurrection category  
**Play Time:** 5–10 minutes (target about 7)  
**Platform:** Desktop browser (no installation required)

---

## Premise

A young electronics restorer takes over their grandfather's repair workshop. On the bench is his last repair: an old portable AM radio from a 1978 salvage yard, tagged "DO NOT SELL". When the radio receives a station, a small ghost kitten appears beside the speaker.

The player tunes and filters the radio, pieces together the kitten's story from Granddad's notes, names the kitten Bobo, and finally plays Bobo the good night it never heard. Bobo is free to go, and chooses to stay.

---

## Story

Detailed script and the canonical timeline: `docs/game-design/story-rewrite.md`.

In autumn 1978, a stray kitten nobody wanted slept every night beside an old portable radio in an electrical salvage yard. At midnight the late-night host of *Moonlight Radio* (1080 on the dial) signed off with a good night to all her listeners. She never knew the kitten existed. For the kitten, it was the only good night anyone ever said to it.

The player's grandfather, a radio repairman, noticed the kitten and photographed it. He sometimes recorded the sign-off on his workshop tape deck. He never contacted the station.

On the night of November 3, 1978, a storm cut the station off the air in the middle of the sign-off, one word before "good night". The kitten died in the cold that night, and its ghost stayed bound to the old portable. The next morning Granddad found the kitten too late and brought the soaked, silent radio home.

About 24 hours later, just before midnight on November 4, the station was back, and the host's sign-off was for "anyone who waited up last night". Granddad recorded it on the same tape. The portable no longer played, so the kitten never heard it. Bobo is bound to its own radio: it can only hear, and only appear, through that radio while it receives a station. Only in the ending, after hearing the full good night with the player beside it, does Bobo stay for the first time with the radio switched off.

Granddad kept the radio and the tape for decades and finally got the radio working, but never played the tape through it. In 2026 the player switches it on, finds the kitten in the signal, names it Bobo, and plays both recordings.

**The ending is warm. Bobo does not disappear.**

---

## Resurrection

The "resurrected" technology is **manual analog AM radio reception**: tuning, bandpass filtering, and envelope demodulation — all performed in the browser using real DSP.

This is not magic or nostalgia fiction. The game simulates a real signal processing chain:

- Synthesized RF signal (carrier + AM modulation)
- Tuning (frequency selection through a tunable band-pass filter applied directly to the composite AM signal; Milestone 1 uses no mixer or BFO)
- Bandpass filter (tunable center frequency; Milestone 1 uses a fixed 5000 Hz bandwidth, and adjustable bandwidth is future work)
- Envelope detector (AM demodulation)
- Audio output via Web Audio API

Inside the story, the radio receives Granddad's tape through his bench test rig (tape on channel 1 at 1080, an alignment whistle on channel 2 at 1090), which matches the two simulated stations. The game does not claim AM broadcasting is dead, nor that the player is literally receiving 1978 signals from the air. The signal exists within the simulation, grounded in real physics.

MVP plan (not yet built into the game): the station ID and the test whistle are rendered in the browser by the real AM pipeline (offline context); longer broadcasts are pre-recorded audio; the WIDE / MED / NARROW buttons change the playback mix, not the DSP band-pass. Continuous tuning and live filtering are not implemented (see `docs/game-design/audio-cue-sheet.md`).

---

## Gameplay Structure

Detailed flow: `docs/game-design/gameplay-flow.md`. The four fixed stages contain seven story beats, all running on the same radio, workshop, note and Bobo interactions.

| Chapter | Story beats | Description |
|---------|-------------|-------------|
| Prologue | `intro` | Read Granddad's repair tag; power on the radio |
| Stage 1 — Tune | `static`, `listener` | Find the voice in the static by watching the signal meter; Bobo appears while the station is tuned; read the note and photo; name Bobo |
| Stage 2 — Filter | `storm`, `wait` | Narrow the filter so the host's voice rises above the adjacent whistle; hear the storm cut-off; stay tuned with Bobo through the silent tape |
| Ending | `farewell`, `ending` | The complete good night plays; the player switches the radio off and Bobo stays |

**Two views of one receiver:**

- **Vintage Radio View** — illustrated radio with power switch, tuning knob, WIDE / MED / NARROW, signal meter and Tuned light, inside the workshop scene; primary interaction surface
- **Modern SDR View** — frequency spectrum (canvas), signal parameters, filter shape overlay; the spectrum renderer exists from Milestone 1, and game integration is planned

Both views share a single receiver state.

---

## Technical Stack

| Concern | Technology |
|---------|-----------|
| Bundler / Dev server | Vite |
| Language | TypeScript |
| DSP / Signal synthesis | Web Audio API, OfflineAudioContext (Milestone 1); AudioWorklet optional / future consideration, decided by continuous-tuning latency, audio continuity and performance measurements |
| Rendering | Canvas 2D (spectrum, VU meter) |
| Reference test data | Python / SciPy (offline, not shipped) |
| Placeholder voice | Piper TTS (`en_US-ljspeech-medium`, licence checked); no final voice acting |
| i18n | Lightweight key-value system; English first, Traditional Chinese second |

Real AM modulation, tuning, and demodulation must be part of the core game loop — not decorative.

---

## Art Direction

**Aesthetic:** Mid-century Radio Workshop × Vintage Scientific Instrument × Cozy Ghost Story

| Element | Description |
|---------|-------------|
| Color palette | Dark walnut, matte brass, cream-white panels, warm amber backlight |
| Scene | One illustrated workshop scene and a radio close-up; no other scenes |
| Materials | Illustrated knobs, needle, Tuned light and fabric speaker grille; walnut and surface-grain textures |
| Bobo | Small white ghost kitten; eight illustrated poses: idle, curious, listening, greeting, surprised, asleep, waiting, translucent |
| Props | Granddad's desk note with a 1978 photo on the back; other objects (tag, rig label, cassette case) are text only |
| Typography | Monospace for SDR readouts; handwritten font (Caveat) for Granddad's notes; warm serif for story text |

No new art is planned for the MVP.

---

## Scope Boundaries

**In scope:**
- Single linear narrative, one ending
- Two gameplay stages (tune + filter)
- Real AM DSP pipeline in browser
- Vintage + SDR dual view
- English text; i18n structure for Chinese
- Game demo, tech write-up, Kiroween submission materials

**Out of scope:**
- Save system
- Multiple endings
- SSB, FM, SSTV, or other modulation modes
- Multiplayer
- Full voice acting
- Heavy animation

---

## Collaboration Model

- **Kiro** — Specs, AM receiver DSP (Milestone 1: `src/dsp`, `src/audio`, test page), technical verification, story design and handoff documents (`docs/game-design/`, `docs/handoff.md`)
- **Codex** — Game UI, interaction and narrative implementation (`codex/game-prototype`, `codex/illustrated-ui`, following `docs/game-design/integration-contract.md`), and the related tests
- **Developer** — Final decisions, acceptance, commits, pushes and merges
- Workflow: GitHub branches + PRs; typecheck, tests and build pass before merge; real development history preserved

---

## Success Criteria

A player with no radio knowledge can complete the game in under 10 minutes, feel the warmth of Bobo's story, and understand — at a surface level — what AM reception actually does.