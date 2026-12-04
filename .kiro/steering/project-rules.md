---
inclusion: always
---

# Retro Radio Lab — Project Steering Rules

Reference document: `#[[file:docs/project-brief.md]]`

Game design documents: `docs/game-design/story-rewrite.md`, `gameplay-flow.md`, `audio-cue-sheet.md`, `integration-contract.md`.

Receiver feature: `.kiro/specs/receiver-mvp-dsp/` (requirements and design) and the numeric evidence in `docs/receiver-mvp-technical-review.md`. The integration contract is the interface Codex builds against.

---

## Project Identity

- Game: *Retro Radio Lab: Ghosts in the Frequency*
- Event: Kiroween 2026, Resurrection category
- Target: browser-playable in about 10-15 minutes (revised from 5-10 minutes to hold the engineering tasks, seven beats and no story cuts; four tasks B to E since 2026-11-30), warm ending, Bobo stays

---

## Language

- Communication with the developer: Traditional Chinese (Taiwan)
- Code, comments, commit messages, spec documents: English

---

## Technology Constraints

- Bundler: Vite
- Language: TypeScript (strict mode)
- DSP runtime: Web Audio API. Milestone 1 uses OfflineAudioContext first. When continuous tuning is needed later, measure latency, audio continuity and processing cost first, then decide whether to adopt AudioWorklet. AudioWorklet is a candidate technology, not a requirement.
- Rendering: Canvas 2D for spectrum and meters
- Python/SciPy: reference data and offline tests only — never shipped to browser
- No game engine (Phaser, Unity, etc.); no heavy UI frameworks

---

## DSP Correctness Rules

These apply to any code that touches signal generation, filtering, or demodulation:

1. **AM pipeline must be real.** Carrier synthesis, tunable band-pass frequency selection, and envelope detection must each be implemented as genuine DSP operations — not approximations or visual fakes. Milestone 1 uses no mixer, BFO, or local-oscillator mixing; a different receiver architecture may be evaluated separately in the future if needed.
2. **State is shared.** Vintage Radio View and Modern SDR View (Service Analyzer) read from the same receiver state object. Never duplicate state between views. `src/receiver/` (Receiver_Core, pure TypeScript, no DOM, no import from `src/game-preview/*`) owns that state and the DSP data interface; the game UI writes controls and reads results.
3. **Parameter ranges must satisfy the sampling theorem and be explicitly documented.** Every carrier, sideband, and filter edge must lie below the Nyquist limit of the chosen sample rate, with a stated margin. Any simulation running at a 48 kHz sample rate (now or later) uses a scaled frequency plan, and its spec must record the scale relationship and technical limitations. The real AM broadcast band (530-1700 kHz) is background reference only and must not be applied as a parameter requirement to these simulations.
4. **Python reference tests are authoritative.** When a DSP question cannot be settled by inspection, write a SciPy reference implementation first and match its output in the browser build.
5. **Label every sound by its real source.** Code, docs, captions and submission text must keep these apart (see `docs/game-design/audio-cue-sheet.md`):
   - **AM pipeline render**: produced in the browser by the real AM pipeline (synthesis -> band-pass -> envelope detector).
   - **Pre-generated DSP output**: produced earlier by the same pipeline and shipped as a file.
   - **Pre-recorded audio**: TTS lines, sound effects and ambience made outside the DSP.
   - **Playback mix**: gain, crossfade and ducking applied at playback; not part of the receiver.
6. **Do not overstate the filter.** In the receiver core (`src/receiver/`) and the Milestone 1 test page, WIDE / MED / NARROW now select real Butterworth band-pass bandwidths (implemented and verified by `receiver-mvp-dsp` tasks 5.1, 5.2 and the SciPy cross-check of task 10.1): nominal 14000 / 5000 / 3000 Hz on the scaled plan, with the *effective* bandwidth clamped at a few dial positions nearest each station window's outer edge so that no filter edge ever falls outside (0, 24000) Hz (see the dial-to-carrier mapping below and `receiver-mvp-dsp`'s design and Technical_Review §6a). The game UI (`src/game-preview/*`) is not yet wired to the receiver core: until it is, the buttons in the game preview are fictional UI values and must not be described as changing the DSP band-pass. A Chrome comparison against `IIRFilterNode` (task 10.2) is still pending. Do not claim real-time demodulation, continuous tuning or live filtering. All receiver DSP runs as offline renders on commit events (debounce 150 ms). When describing the whistle leak, keep the playback-mix gain (a Mix fallback level) separate from the measured DIR of each filter setting, which comes from the render.
7. **Data tags.** Every displayed datum is `measured` (computed from a render of the current Receiver_State snapshot) or `illustrative` (schematic). Never tag a value `measured` unless it comes from such a render, and never present mock, constant or random data as a DSP result. The full-band station strip is `illustrative`; the local spectrum is `measured`.
8. **Final broadcast.** The Nov. 4 sign-off is always rendered through the player's calibrated receive chain. The clean source file is never played directly.
9. **Task D wording.** The raw RC detector trace shows carrier ripple and is display only. Task D is judged after the fixed post-detector filter (diagonal clipping at a large time constant, weak output at a small one). Do not say a ripple alone makes a time constant wrong.
10. **Dial-to-carrier mapping.** The Game_Dial step is 1 kHz (corrected from an earlier step-10 draft), range 600-1600 kHz, unchanged radio art. Two 10 dial-kHz-wide windows map linearly to the scaled DSP plan (Station A: dial 1075-1084 to 6000-9600 Hz; Station B: dial 1086-1095 to 14400-18000 Hz, both at 400 Hz per dial-kHz); the dial value 1085 is an explicit guard position, always off-band, between the two windows. Every other dial value is off-band and renders noise only. Never present a scaled DSP frequency as a real-world RF frequency: label any axis that shows scaled Hz distinctly from the Game_Dial kHz value shown with it (for example `"Simulated RF (scaled Hz)"` next to `"Dial kHz"`), per `docs/game-design/integration-contract.md` §4a.
11. **No antenna task in the MVP; Task C stays a new problem.** The competition MVP has no loop antenna and no Task A (developer decision 2026-11-30). Every story render uses the fixed antenna gain `MVP_ANTENNA_POLICY` (A = B = 1); `antennaAngleDeg` stays in Receiver_State for compatibility but changes no story render. The antenna model code and `evaluateTaskA` are kept for future use; never report a substitute PASS for Task A. The Noise_Source, measured SNR, the Station B whistle and DIR stay real. No control parameter (RF_Filter setting or any other) is ever reset by the Story_Director on a beat transition; Task C's interferer problem must remain genuinely new regardless of what the player carries over from `static` (WIDE carried over fails Task C on interference). If a reception-quality-affecting parameter changes, the player must see an observable response (caption, Bobo reaction, meter or interference-number change) — never a silent change.

---

## Scope Control

Before adding anything, verify it appears in the In Scope list in `docs/project-brief.md`. Items explicitly listed as Out of Scope (save system, multiple endings, SSB/FM/SSTV, multiplayer, full voice acting, heavy animation) require explicit approval before work begins.

Gameplay stages are fixed: Prologue → Stage 1 (Tune) → Stage 2 (Filter) → Ending. Do not add stages without approval.

- The seven story beats (`intro`, `static`, `listener`, `storm`, `wait`, `farewell`, `ending`) are narrative subdivisions inside these four stages. They are not seven separate levels.
- Beats reuse the existing radio, workshop, note reader and Bobo interactions. Do not build a new interaction system per beat.

### Stage and task mapping (frozen)

| Beat | Stage | Engineering tasks |
|---|---|---|
| `intro` | Prologue | none |
| `static` | Stage 1 Tune | Task B (Frequency Tuning, 1 kHz dial step). Task A (Antenna Alignment) was removed from the MVP on 2026-11-30 |
| `listener` | Stage 1 Tune | none |
| `storm` | Stage 2 Filter | Task C (RF Filtering) |
| `wait` | Stage 2 Filter, second half | Task D (Envelope Detector Calibration), then Task E (Audio Low-pass), then the hidden ~12 s companionship wait |
| `farewell` | Ending | none; unlocked by Tasks B to E PASS plus the companionship wait; final broadcast through the calibrated chain |
| `ending` | Ending | none |

### Scope freeze (receiver-mvp-dsp)

- Seven story beats, four engineering tasks (B to E; Task A removed 2026-11-30, letters not renumbered), at most six story illustrations, one warm ending.
- Free experiment mode is optional (P3, cut first).
- No Signal Generator device. The Service_Mode test signal comes from the existing receiver.
- No new stage, beat, task or ending without the developer's approval.
- Do not modify `src/game-preview/*`, `game-preview.html` or Codex art from the receiver work.
- Avoid adding large art, animation, characters or unnecessary packages. New packages need the developer's approval.

---

## Collaboration and Implementation Workflow

- **Kiro**: Specs, DSP, technical verification, story design and handoff documents.
- **Codex**: game UI, interaction, narrative implementation and the related tests.
- **Developer**: final decisions, acceptance, commits, pushes and merges.
- Every feature starts with an approved Spec or approved design document before implementation. Do not begin implementation of a task until it is approved.
- Branches and PRs are required; commits reference the relevant spec task ID or design document where one exists.
- Typecheck, tests and build must pass before a PR is proposed for merge.
- Agents do not switch branches, merge, commit or push unless the developer asks.

---

## Submission Priority

The following must exist before Kiroween submission:

- Playable browser demo, deployed, that runs from the Prologue to the Ending
- `docs/project-brief.md`
- Technical write-up explaining the AM DSP pipeline
- Demo video
- Kiroween submission package

Priority order:

1. A browser build that can be played from start to ending comes first.
2. Reserve enough time for integration acceptance, deployment, the demo video and the submission itself.
3. Submission preparation must not be postponed until every feature is finished. Optional items (`audio-cue-sheet.md` "Add if time allows") are cut before submission work is squeezed.