# Retro Radio Lab: Ghosts in the Frequency

**Project Type:** Short narrative puzzle game  
**Target Event:** Kiroween 2026 — Resurrection category  
**Play Time:** about 10–15 minutes (revised from the original 5–10 minute target to keep all five engineering tasks, seven beats and no story cuts)  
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

This is not magic or nostalgia fiction. The game simulates a real signal processing chain.

**Verified today (Milestone 1, `am-receiver-prototype`):**

- Synthesized RF signal (two DSB-LC AM stations, 8000 and 16000 Hz carriers on a 48 kHz scaled plan)
- Tuning (frequency selection through a tunable band-pass filter applied directly to the composite AM signal; no mixer or BFO)
- One fixed 5000 Hz band-pass (4 sections)
- Envelope detector (rectifier, 2500 Hz low-pass, 20 Hz DC block)
- Audio output via Web Audio API (offline renders, played back as buffers)

**Planned, not yet built (feature `receiver-mvp-dsp`, `.kiro/specs/receiver-mvp-dsp/`):**

- Selectable real RF bandwidths: WIDE 14000 Hz, MED 5000 Hz, NARROW 3000 Hz (real Butterworth band-passes)
- Seeded noise source and measured SNR with a fixed antenna gain (a figure-eight loop antenna model is implemented but not used by the MVP)
- RC envelope detector with an adjustable time constant, judged after the fixed post-detector filter
- Adjustable audio low-pass filter against a seeded high-frequency hiss source
- Dial-to-carrier mapping: piecewise per-station windows, 1 kHz dial step (corrected from an earlier 10 kHz step), 10 dial-kHz-wide window per station (dial 1080 to 8000 Hz, 1090 to 16000 Hz, 400 Hz per dial-kHz, dial 1085 an explicit off-band guard position between the two, off-band dial positions give noise only); real RF band-pass bandwidths clamp their effective width near the few dial positions closest to a window's outer edge, so no filter is ever built outside the legal frequency range

Inside the story, the radio receives Granddad's tape through his bench test rig (tape on channel 1 at 1080, an alignment whistle on channel 2 at 1090), which matches the two simulated stations. The game does not claim AM broadcasting is dead, nor that the player is literally receiving 1978 signals from the air. The signal exists within the simulation, grounded in real physics.

**Honest limits:** all receiver DSP is offline rendering triggered by commit events (drag release, button press). There is no real-time demodulation, continuous tuning or live filtering, and none is claimed. Until the planned items above are implemented and verified, the WIDE / MED / NARROW buttons in the game are fictional UI values and change no DSP. The final good-night broadcast will be rendered through the player's own calibrated receive chain, never played as a clean file (see `docs/game-design/audio-cue-sheet.md`).

---

## MVP Scope: four engineering tasks

The player solves four real reception problems on the same radio and a Service Analyzer view. Each task maps to an existing beat; no beat and no stage is added. Task A (Antenna Alignment) and the separate loop antenna were removed from the competition MVP on 2026-11-30 (developer decision); the remaining tasks keep their letters. The radio uses a fixed antenna gain; background noise, measured SNR and the adjacent whistle stay real.

| Task | Beat | Topic | What the player does |
|------|------|-------|----------------------|
| B | `static` | Frequency Tuning | Fine-tune the dial (1 kHz step) using the meter and the local spectrum |
| C | `storm` | RF Band-pass Filtering | Choose the RF bandwidth that removes the adjacent whistle without losing the voice; the filter setting carries over unchanged from `static` (WIDE by default), so this is a genuinely new problem |
| D | `wait` (first part) | Envelope Detector Calibration | Set the RC time constant on a service test signal |
| E | `wait` (second part) | Audio Low-pass Filtering | Cut high-frequency hiss without making the voice dull |

After Task D and Task E the analyzer closes and the original hidden ~12 s companionship wait with Bobo follows. `farewell` needs no engineering operation: the good night is rendered through the receive chain the player calibrated. Details: `docs/game-design/gameplay-flow.md`. Interface for the UI: `docs/game-design/integration-contract.md`. Numeric evidence: `docs/receiver-mvp-technical-review.md`.

---

## Gameplay Structure

Detailed flow: `docs/game-design/gameplay-flow.md`. The four fixed stages contain seven story beats, all running on the same radio, workshop, note and Bobo interactions.

| Chapter | Story beats | Description |
|---------|-------------|-------------|
| Prologue | `intro` | Read Granddad's repair tag; power on the radio |
| Stage 1 — Tune | `static`, `listener` | Find the voice in the static (Task B); Bobo appears while the station is tuned; read the note and photo; name Bobo |
| Stage 2 — Filter | `storm`, `wait` | Filter out the adjacent whistle so the host's voice rises above it (Task C); hear the storm cut-off; calibrate the detector and the audio filter (Tasks D, E); stay tuned with Bobo through the silent tape |
| Ending | `farewell`, `ending` | The complete good night plays through the player's calibrated receiver; the player switches the radio off and Bobo stays |

**Two views of one receiver:**

- **Vintage Radio View** — illustrated radio with power switch, tuning knob, WIDE / MED / NARROW, signal meter and Tuned light, inside the workshop scene; primary interaction surface
- **Service Analyzer (Modern SDR View)** — local frequency spectrum (measured), waveforms, filter response, signal parameters and the task controls; the spectrum renderer exists from Milestone 1, and game integration is planned. A full-band station strip, if shown, is schematic and labelled illustrative.

Both views share a single receiver state (owned by `src/receiver/`, planned). Every displayed datum is tagged `measured` or `illustrative`; no mock data is shown as a DSP result.

**Picture-book cutscenes (planned):** at most six original illustrations tell the backstory between beats: (1) the salvage-yard kitten beside the radio; (2) the kitten listening under the stars; (3) the storm night, the kitten waiting; (4) the morning after the rain, the kitten as a ghost; (5) Granddad's recording workbench (may be an old photo in the notebook); (6) Bobo sleeping in today's workshop. The host is never shown, voice only. The storm cut-off reuses illustration 3 with sound effect, lighting change and captions, with no extra art. Beat placement: `story-rewrite.md` section 9.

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
| Scene | One illustrated workshop scene and a radio close-up; no other interactive scenes. The Service Analyzer is a UI panel, not a scene. Backstory uses at most six picture-book illustrations (see Gameplay Structure). |
| Materials | Illustrated knobs, needle, Tuned light and fabric speaker grille; walnut and surface-grain textures |
| Bobo | Small white ghost kitten; eight illustrated poses: idle, curious, listening, greeting, surprised, asleep, waiting, translucent |
| Props | Granddad's desk note with a 1978 photo on the back; other objects (tag, rig label, cassette case) are text only |
| Typography | Monospace for SDR readouts; handwritten font (Caveat) for Granddad's notes; warm serif for story text |

Existing art is reused. New art is limited to the picture-book illustrations (at most six, later batch P2); the host appears in none.

---

## Scope Boundaries

**In scope:**
- Single linear narrative, one ending
- Two gameplay stages (tune + filter) containing four engineering tasks (B to E)
- Real AM DSP pipeline in browser (offline renders on commit events)
- Vintage + Service Analyzer dual view
- Up to six picture-book illustrations; notebook tutorial pages (content spec)
- Optional free experiment mode (cut first)
- English text; i18n structure for Chinese
- Game demo, tech write-up, Kiroween submission materials

**Out of scope:**
- Save system
- Multiple endings
- SSB, FM, SSTV, or other modulation modes
- Multiplayer
- Full voice acting
- Heavy animation
- A Signal Generator device (the service test signal comes from the existing receiver)
- More than seven beats, four tasks (B to E) or six illustrations
- An antenna alignment task or a separate loop antenna control (removed 2026-11-30)
- Real-time demodulation, continuous tuning, AudioWorklet

---

## Collaboration Model

- **Kiro** — Specs, AM receiver DSP (Milestone 1: `src/dsp`, `src/audio`, test page; next: `src/receiver/`), technical verification, story design and handoff documents (`docs/game-design/`, `docs/handoff.md`)
- **Codex** — Game UI, interaction and narrative implementation (`codex/game-prototype`, `codex/illustrated-ui`, following `docs/game-design/integration-contract.md`), and the related tests
- **Developer** — Final decisions, acceptance, commits, pushes and merges
- Workflow: GitHub branches + PRs; typecheck, tests and build pass before merge; real development history preserved

---

## Success Criteria

A player with no radio knowledge can complete the game in about 10-15 minutes, feel the warmth of Bobo's story, and understand — at a surface level — what AM reception actually does.