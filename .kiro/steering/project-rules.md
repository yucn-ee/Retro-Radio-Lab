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
- Target: browser-playable in 5–10 minutes, warm ending, Bobo stays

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
6. **Do not overstate the filter.** WIDE / MED / NARROW will select real Butterworth band-pass bandwidths (14000 / 5000 / 3000 Hz on the scaled plan) once the feature `receiver-mvp-dsp` implements them (batch P0). Until that code exists and is verified, nothing may describe them as changing the DSP band-pass; today they are fictional UI values. Do not claim real-time demodulation, continuous tuning or live filtering. All receiver DSP runs as offline renders on commit events.
7. **Data tags.** Every displayed datum is `measured` (computed from a render of the current Receiver_State snapshot) or `illustrative` (schematic). Never tag a value `measured` unless it comes from such a render, and never present mock, constant or random data as a DSP result. The full-band station strip is `illustrative`; the local spectrum is `measured`.
8. **Final broadcast.** The Nov. 4 sign-off is always rendered through the player's calibrated receive chain. The clean source file is never played directly.
9. **Task D wording.** The raw RC detector trace shows carrier ripple and is display only. Task D is judged after the fixed post-detector filter (diagonal clipping at a large time constant, weak output at a small one). Do not say a ripple alone makes a time constant wrong.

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
| `static` | Stage 1 Tune | Task A (Antenna Alignment), Task B (Frequency Tuning) |
| `listener` | Stage 1 Tune | none |
| `storm` | Stage 2 Filter | Task C (RF Filtering) |
| `wait` | Stage 2 Filter, second half | Task D (Envelope Detector Calibration), then Task E (Audio Low-pass), then the hidden ~12 s companionship wait |
| `farewell` | Ending | none; final broadcast through the calibrated chain |
| `ending` | Ending | none |

### Scope freeze (receiver-mvp-dsp)

- Seven story beats, five engineering tasks (A to E), at most six story illustrations, one warm ending.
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