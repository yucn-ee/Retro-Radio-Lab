---
inclusion: always
---

# Retro Radio Lab — Project Steering Rules

Reference document: `#[[file:docs/project-brief.md]]`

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
2. **State is shared.** Vintage Radio View and Modern SDR View read from the same receiver state object. Never duplicate state between views.
3. **Parameter ranges must satisfy the sampling theorem and be explicitly documented.** Every carrier, sideband, and filter edge must lie below the Nyquist limit of the chosen sample rate, with a stated margin. Any simulation running at a 48 kHz sample rate (now or later) uses a scaled frequency plan, and its spec must record the scale relationship and technical limitations. The real AM broadcast band (530-1700 kHz) is background reference only and must not be applied as a parameter requirement to these simulations.
4. **Python reference tests are authoritative.** When a DSP question cannot be settled by inspection, write a SciPy reference implementation first and match its output in the browser build.

---

## Scope Control

Before adding anything, verify it appears in the In Scope list in `docs/project-brief.md`. Items explicitly listed as Out of Scope (save system, multiple endings, SSB/FM/SSTV, multiplayer, full voice acting, heavy animation) require explicit approval before work begins.

Gameplay stages are fixed: Prologue → Stage 1 (Tune) → Stage 2 (Filter) → Ending. Do not add stages without approval.

---

## Spec and Implementation Workflow

- Every feature starts with a Spec (requirements → design → tasks) before implementation.
- Kiro owns Specs and primary implementation. Codex handles independent review, tests, and debugging.
- Branches and PRs are required; commits must reference the relevant spec task ID.
- Do not begin implementation of a task until its Spec is approved.

---

## Submission Deliverables

The following must exist before Kiroween submission:

- Playable browser demo
- `docs/project-brief.md` (this file)
- Technical write-up explaining the AM DSP pipeline
- Kiroween submission package

Do not let submission prep block core gameplay work until Stage 2 is complete.

