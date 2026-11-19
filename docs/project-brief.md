# Retro Radio Lab: Ghosts in the Frequency

**Project Type:** Short narrative puzzle game  
**Target Event:** Kiroween 2026 — Resurrection category  
**Play Time:** 5–10 minutes  
**Platform:** Desktop browser (no installation required)

---

## Premise

A young electronics restorer inherits their grandfather's workshop. Inside, they find a vintage AM radio and a small ghost named Bobo — the spirit of a stray cat who passed away in 1978, still waiting for a goodnight message that was never fully broadcast.

The player rebuilds the AM receiver step by step, restoring the signal that carries that message. Bobo gradually recovers their memory, discovers they were seen and loved, and finally finds peace — but chooses to stay.

---

## Story

In 1978, a stray cat with no name lived in a junkyard, sleeping beside a broken AM radio each night. The local late-night station, *Moonlight Radio*, broadcast a nightly goodnight from its host to all listeners. For this cat, it was the only goodnight anyone had ever said to them.

The player's grandfather noticed the cat and wrote to the host about it. On a stormy night, the host recorded a personal response — a goodnight meant for one specific small listener. The storm cut the broadcast short before it could air. The cat passed away that same night and became a ghost, bound to the radio.

The host later mailed the recording to the grandfather. He kept it, along with the salvaged radio, in his workshop.

In 2026, the player discovers these items while restoring the workshop. The ghost appears. The player names them Bobo.

As the player restores the radio's AM reception capability, Bobo's memories return one fragment at a time. At the end, Bobo hears the message — decades late, but no less real.

**The ending is warm. Bobo does not disappear.**

---

## Resurrection

The "resurrected" technology is **manual analog AM radio reception**: tuning, bandpass filtering, and envelope demodulation — all performed in the browser using real DSP.

This is not magic or nostalgia fiction. The game simulates a real signal processing chain:

- Synthesized RF signal (carrier + AM modulation)
- Tuning (frequency selection through a tunable band-pass filter applied directly to the composite AM signal; Milestone 1 uses no mixer or BFO)
- Bandpass filter (adjustable bandwidth, center frequency)
- Envelope detector (AM demodulation)
- Audio output via Web Audio API

The game does not claim AM broadcasting is dead, nor that the player is literally receiving 1978 signals from the air. The signal exists within the simulation, grounded in real physics.

---

## Gameplay Structure

| Chapter | Description |
|---------|-------------|
| Prologue | Player powers on the radio; Bobo appears |
| Stage 1 — Tune | Use the tuning dial to find the correct station amid noise and interference |
| Stage 2 — Filter | Adjust the bandpass filter to reduce adjacent-channel interference and recover voice clarity |
| Ending | The final goodnight message plays; Bobo's story concludes |

**Two simultaneous views:**

- **Vintage Radio View** — tactile knobs, analog VU meter, cloth speaker grille; primary interaction surface
- **Modern SDR View** — real-time frequency spectrum (canvas), signal parameters, filter shape overlay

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
| i18n | Lightweight key-value system; English first, Traditional Chinese second |

Real AM modulation, tuning, and demodulation must be part of the core game loop — not decorative.

---

## Art Direction

**Aesthetic:** Mid-century Radio Workshop × Vintage Scientific Instrument × Cozy Ghost Story

| Element | Description |
|---------|-------------|
| Color palette | Dark walnut, matte brass, cream-white panels, warm amber backlight |
| Materials | Real knob textures, fabric speaker grille, aged bakelite |
| Bobo | Simple, cute ghost; three expressions: neutral / scared / happy |
| Typography | Monospace for SDR readouts; warm serif or hand-drawn for story text |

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

- **Kiro** — Specs, primary feature implementation, integration
- **Codex** — Independent code review, tests, debugging
- Workflow: GitHub branches + PRs; real development history preserved

---

## Success Criteria

A player with no radio knowledge can complete the game in under 10 minutes, feel the warmth of Bobo's story, and understand — at a surface level — what AM reception actually does.
