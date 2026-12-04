# Retro Radio Lab: Ghosts in the Frequency

*A little radio. A familiar voice. One last goodnight.*

Retro Radio Lab is a narrative browser game about restoring a vintage AM radio and helping a tiny ghost cat named Bobo hear a broadcast it never heard to the end. Set in an old repair workshop, it combines a cozy illustrated story with a hands-on introduction to communications engineering.

Created for **Kiroween 2026 — Resurrection**. The project brings an old technology, manual AM reception, back to life as a playable software receiver.

**Planned game URL:** https://yucn-ee.github.io/retro-radio-lab/ (not deployed yet).

## Two ways to play

- **Story Mode** — the full game. Explore Granddad's workshop, tune Moonlight Radio at 1080 kHz, meet Bobo, uncover the November 1978 recordings, calibrate the receiver and restore the final broadcast. The analyzer view follows the current task.
- **Free Mode** — the same receiver and Service Analyzer with no story, tasks or gating. Tune anywhere on the dial, switch RF bandwidth, turn the RC detector and Audio LPF, pick any analyzer view with Mode Select, and use COMPARE, HOLD and the listening output freely.

Both modes include Granddad's **eleven-page engineering notebook**: receiver architecture, the analyzer, signal and noise, tuning, carrier and sidebands, RF filtering, bandwidth and sound quality, envelope detection, the RC time constant, audio low-pass filtering and an engineer's reference. Charts are labelled Illustrative, Analytic or Teaching example; none of them is presented as the player's own measurement.

## Engineering behind the game

The receiver uses real digital signal processing, not scripted pass animations. Two simulated DSB-LC AM stations (8 and 16 kHz carriers) and seeded noise are synthesized at 48 kHz. This is a **scaled frequency plan**: only two dial windows reach a station (1075–1084 and 1086–1095 dial kHz, 0.4 scaled kHz per dial kHz); 1085 is an off-band guard and every other position is noise. The game does not receive live radio waves.

```text
Station A + adjacent station B + seeded noise
          |
   Tunable RF band-pass (WIDE / MED / NARROW)
          |
   RC envelope detector  (ideal rectifier in some story steps)
          |
   Fixed 2.5 kHz low-pass + 20 Hz high-pass
          |
   + seeded test hiss -> Normalize (-3 dBFS peak)   [RC mode]
          |
   Audio low-pass filter (1200-6000 Hz)             [RC mode]
          |
   DSP buffer -> playback gain -> speaker
```

All DSP runs as offline renders on commit (knob release, button press); there is no real-time demodulation.

Four engineering tasks in Story Mode validate real measurements:

| Task | Concept | What the player learns |
| --- | --- | --- |
| B | Frequency tuning | Align the filter with the wanted carrier. |
| C | RF selectivity | Reject the adjacent signal while preserving voice detail. |
| D | RC envelope detection | Balance envelope tracking and recovered signal level. |
| E | Audio filtering | Reduce high-frequency hiss while keeping the voice. |

What each number is:

- **Rendered measurements**: spectra, waveforms, detector traces, SNR and interference rejection come from an offline render of the player's current settings.
- **Fixed test-tone calculations**: Task B level loss and fidelity, and Task C 1700 Hz fidelity, pass fixed test tones through the same RF filter and detector chain as the render.
- **Filter-setting calculations**: Task E hiss reduction and voice loss pass the seeded test hiss and unit test tones through the player's Audio LPF setting.
- **Analytic responses**: filter response curves are computed from the filter design and labelled as such.

A task passes only after two consecutive valid renders at the same settings (a game rule).

The final November 4 recording is an input to the AM chain. It is rendered with the player's own tuning, RF bandwidth, RC time constant and Audio LPF cutoff. As a narrative choice, the simulated RF noise and the test hiss are set to 0.3 times their normal level for this broadcast, so the last good night is the clearest. The recording itself is never played directly.

## Run locally

Requirements: Git, npm and Node.js 24 LTS (or a compatible release). Use a recent desktop Chrome or Edge with audio enabled; headphones or speakers are recommended.

```sh
git clone https://github.com/yucn-ee/retro-radio-lab.git
cd retro-radio-lab
npm ci
npm run dev
```

Open the URL printed by Vite and add one of these paths (usually `http://localhost:5173`):

| Path | Page |
| --- | --- |
| `/game-preview.html` | Mode menu (Story Mode / Free Mode) |
| `/game.html` | Story Mode directly |
| `/service-bench.html?mode=free` | Free Mode directly |

The local root `/` is the earlier Milestone 1 engineering test page. On GitHub Pages the mode menu is served as the root page.

Build and preview:

```sh
npm run build
npm exec -- vite preview --host 127.0.0.1 --port 4173
```

**Media note:** the repository contains only media whose redistribution terms are confirmed (see [ASSET_CREDITS.md](ASSET_CREDITS.md)). If a media file is missing, the game falls back to transcripts and silence and stays completable; this is a development fallback, not the intended experience.

## Verification

```sh
npm run typecheck
npm test
npm run build
```

Vitest unit and integration tests cover the DSP stages, task evaluators, story director and audio ownership; fast-check property tests cover tuning, filters, task evaluation and story progression. Physical mobile behavior, listening comfort and narrative pacing require human review.

## Built with Kiro

- **Specs** (`.kiro/specs/`): `am-receiver-prototype`, `receiver-mvp-dsp` and `story-progression-p0` hold requirements, design and implementation tasks for the receiver, DSP stages and story progression.
- **Steering** (`.kiro/steering/project-rules.md`): project rules that keep DSP measurements real, label every sound by its true source, document the scaled frequency plan and freeze the story scope.
- **Hooks** (`.kiro/hooks/`): Audio Asset Guard, DSP Contract Guard and Release Readiness. Audio Asset Guard reviews were observed during the final polish; the other hooks are configured, and are not claimed as verified here.
- **Custom agents** (`.kiro/agents/`): an RF & DSP Reviewer for receiver and measurement correctness, and a Gameplay & Audio QA Reviewer.
- **Property-based testing**: fast-check properties (for example `tests/unit/storyDirector.property.test.ts`, `tuningMapper.property.test.ts`, `taskEvaluators.property.test.ts`, `rfFilter.property.test.ts`).

## Collaboration

- **Kiro**: specs, AM receiver DSP and receiver core, measurement contracts, technical verification, final polish, notebook accuracy, release preparation.
- **OpenAI Codex**: frontend implementation, illustrated UI, notebook interaction, story integration and browser QA.
- **ChatGPT**: story development, generated artwork and documentation support.
- **ElevenLabs**: the radio announcer voice (Text to Speech); see the asset credits for terms.
- **Developer**: direction, final decisions, acceptance and releases.

See the [Kiro development record](docs/kiro-development.md) and the [development log](docs/development-log.md).

## Known limitations

- Scaled frequency simulation, not live radio; only two dial windows carry stations.
- Offline renders on commit; no real-time demodulation or continuous tuning.
- For broadcasts and auditions, the player volume reaches its peak-safe cap at about half travel.
- Station ID captions are not yet written; that broadcast plays without subtitles.
- Broadcast captions are draft timing.
- Tested in desktop Chromium; physical phones were not tested.

## Project structure

| Path | Purpose |
| --- | --- |
| `.kiro/` | Specs, steering, hooks and custom agents |
| `src/audio/`, `src/dsp/`, `src/receiver/` | Synthesis, DSP stages, receiver state, task evaluation, story director |
| `src/game-host/` | Story Mode integration, playback and media ownership |
| `src/game-preview/` | Mode menu, workshop, radio and Bobo artwork |
| `src/service-bench/` | Service Analyzer, Free Mode and the engineering notebook |
| `src/storybook/` | Illustrated story scenes and reader |
| `tests/` | Automated verification |
| `docs/` | Design contracts and development records |

## Credits and license

Project-owned software and associated documentation are licensed under the [MIT License](LICENSE), Copyright (c) 2026 yucn-ee. Artwork, story, voices, music, sound effects, fonts and dependencies keep their own rights and terms; the MIT license is not a grant for those files. See [ASSET_CREDITS.md](ASSET_CREDITS.md).

**Pre-existing code disclosure:** developed during Kiroween 2026; the initial GitHub scaffold is dated 19 November 2026. Third-party dependencies are declared in `package.json` and `package-lock.json` and retain their own licenses.
