# Audio Cue Sheet: Ghosts in the Frequency

Local final-media implementation supersedes historical placeholder/duration statements below:
see [the RC mix/source record](../ui/release-candidate.md) and integration contract §0f.
Station ID/nightly are receiver-rendered inputs; Nov.3 is a recorded tape asset cut from actual
word timing; Nov.4 uses the full 22.361 s supplied input through the calibrated public chain.
The old 35 s figure is a benchmark, not a required runtime. All new media rights and human
listening/transcript/cut approvals remain pending; no new asset is cleared for publication.

Status: approved direction (developer, 2026-11-19), updated for the feature `receiver-mvp-dsp`. Script text only; no final voice acting is produced. Host lines are placeholder TTS.

## 1. What the DSP can and cannot do

### Exists today (Milestone 1, verified)

Facts from `docs/handoff.md`:

- Two synthetic AM stations on a scaled frequency plan: A on an 8000 Hz carrier, B on a 16000 Hz carrier. Default modulation is a 1000 Hz tone (A) and a 1400 Hz tone (B). The speech path (`src/audio/speech.ts`) can put a speech clip on A after a 1700 Hz low-pass, so speech is muffled by design.
- One fixed 4-section Butterworth band-pass, 5000 Hz wide, tuned to A or B. Envelope detector: WaveShaper rectifier, 2500 Hz low-pass, 20 Hz high-pass, -3 dBFS normalisation.
- Rendering is offline only (`OfflineAudioContext`), validated for 1-5 s per render. There is no continuous tuning, no live filter change and no real-time effect.
- The game's dial (600-1600, step 1 kHz) and WIDE / MED / NARROW are fictional values in the game preview, which imports no DSP and plays no sound until Codex wires it to `src/receiver/`.

### Shipped in the receiver core (feature `receiver-mvp-dsp`, P0)

In `src/receiver/` and the Milestone 1 test page (not yet in the game UI):

- WIDE / MED / NARROW drive the real Butterworth band-pass (nominal 14000 / 5000 / 3000 Hz, effective bandwidth clamped near each window's outer edge). Verified by the exhaustive and randomised property tests (tasks 5.1, 5.2) and the SciPy cross-check (task 10.1, max difference 3.88e-12 dB). The Chrome `IIRFilterNode` comparison (task 10.2) is pending.
- Shipped cue ids, all **DSP** (AM pipeline render): `rx.whistle.1090`, `rx.station.id`, `amb.static.loop`. `rx.station.id` currently uses the Milestone 1 speech test clip as a placeholder, not the final host line. Any gain applied when playing them is **Mix**.
- Renders are offline and commit-triggered (debounce 150 ms). Nothing is real-time.

### Planned (feature `receiver-mvp-dsp`, later batches)

Plan of record for the receiver behind the game. None of it exists until implemented and verified:

- Dial mapped to the scaled plan by per-station windows on a 1 kHz dial step (corrected from an earlier 10 kHz step): 1080 -> 8000 Hz (window 1075-1084), 1090 -> 16000 Hz (window 1086-1095), 400 Hz per dial-kHz; dial 1085 is an explicit off-band guard position between the two. Everywhere else is off-band: noise only.
- WIDE's effective bandwidth clamps narrower at the few dial positions nearest a window's outer edge so no filter edge is ever built outside the legal 500-23500 Hz range (implemented in the core, see above).
- Antenna model, seeded noise source, RC envelope detector, adjustable audio low-pass, seeded hiss source.
- Still offline renders on commit events (about 1 s or less for a preview, a long render for the final broadcast). No continuous tuning, no live filtering, no AudioWorklet, no real-time demodulation claim.

### Source labels

These follow steering DSP rule 5:

- **DSP**: AM pipeline render. Produced in the browser by the AM pipeline (synthesis -> antenna -> noise -> band-pass -> detector -> audio low-pass) in an `OfflineAudioContext` or pure TypeScript recurrence, then played back as a buffer.
- **DSP file**: pre-generated DSP output. Produced earlier by the same pipeline and shipped as a file (fallback only; never the clean source).
- **Asset**: pre-recorded audio made outside the DSP (Piper TTS, recorded or synthesised sound).
- **Mix**: playback mix (gain, crossfade, ducking) with Web Audio nodes. This is not the receiver.

## 2. Wording rules (honesty)

| Allowed | Not allowed |
|---|---|
| "The static, the station ID, the whistle and the final good night are produced by the receiver chain, rendered offline." (once implemented) | "The game demodulates the broadcast in real time." |
| "In the receiver core, WIDE / MED / NARROW select real band-pass bandwidths." "In the game, once wired." | "The filter buttons in the game change the real band-pass." before the game UI is wired; or "the buttons change only the mix" as a description of the design. |
| "Until the game UI is wired to the receiver, the filter buttons and the whistle level in the game preview are placeholders." | Presenting placeholder behaviour as DSP. |
| "The whistle-leak playback gain is a Mix fallback; the DIR of each filter setting is measured by the render." | Presenting the fixed Mix gains as the measured DIR. |
| "Renders are offline, run on commit events (debounce 150 ms)." | "Real-time", "continuous tuning" or "live filtering". |
| "The Nov. 3 sign-off is pre-recorded audio." | "The whole soundtrack runs through the DSP." |
| "The final broadcast is rendered through the chain the player calibrated." | Playing the clean broadcast file. |

## 3. MVP: required

Priority content: static, the incomplete broadcast, the complete good night, basic operation sounds. DSP cues keep real AM reception in the core loop, as `project-brief.md` requires. Cues marked **[planned]** depend on `receiver-mvp-dsp`; the "Fallback" column says what stands in until then (not DSP, and must not be labelled as such).

| Cue id | Beat / trigger | Content | Caption | Source | Notes |
|---|---|---|---|---|---|
| `amb.static.loop` | power on, whenever not Tuned or off-band; also low under voices | Broadband static | [static] | **[planned] DSP**: the seeded noise source through the receive chain (off-band is noise only). Fallback: Asset loop. | Loop 4-8 s, loop-boundary jump at most 0.01 of peak. The same noise, at low gain, is the tape hiss in `wait` and `ending`. |
| `rx.station.id` | `static`, `listener` / Tuned | "...Moonlight Radio, ten-eighty on your dial... keeping you company until midnight." | `cap.static.1` | DSP (+ Asset) | Piper line (about 4-5 s) passed through the speech path on station A and the receiver tuned to A, with the player's antenna, filter and noise. Muffled by design. Rendered after the first user gesture and looped. Fallback: the same render exported earlier as a file (DSP file). |
| `rx.whistle.1090` | dial on 1090 | Demodulated station B, 1400 Hz | [whistle] | DSP | Receiver tuned to B, 3-5 s, looped. |
| `rx.whistle.leak` | `storm` while the tape plays | The neighbour station's 1400 Hz whistle under the voice | [whistle] | **[planned] DSP**: the demodulated whistle component, from the player's current RF filter setting and antenna angle, **carried over unchanged from `static`** (never reset). Level is the **measured** DIR, which depends on both: at a typical carried-over setting, WIDE is about 10-15 dB below the voice (loud) only within a narrow range of antenna angles; MEDIUM is quieter at nearly every angle; NARROW removes the whistle but at a measured cost to the voice's own 1.7 kHz fidelity (about -6.6 dB), a real trade-off, not an automatic win. | Replaces the earlier fixed Mix gains (-6 / -16 dB / off). The leak is not a mix choice any more; it is what the filter and antenna together let through. Open issue `integration-contract.md` O-3 covers the pre-recorded voice carrier. Fallback until implemented: Mix gains WIDE -6 dB, MED -16 dB, NARROW off, **labelled Mix, not receiver**. These playback gains are not the measured DIR of each setting and must never be reported as it. |
| `vo.nov3.signoff` | `storm` / "Play the tape" | Nov. 3 sign-off with rain, ending at "good n--" | `cap.storm.1` to `.2` (masked variants per whistle level) | Asset | Piper, about 20 s, rain baked in, ends at the cut. Pre-recorded, not demodulated. |
| `vo.nov4.signoff` | `farewell` / beat start | Nov. 4 sign-off (six lines) | `cap.farewell.1` to `.6` | **[planned] DSP**: the Piper line (about 35 s, Station A, speech pre-filter) rendered through the **player's calibrated chain** (antenna, RF filter, RC detector at the player's Tau, hiss, audio low-pass). | **Never played as the clean file.** Rendered once with a loading state if the render is slow (Chrome measurement decides, threshold 10 s). Fallback: a DSP file generated earlier by the same chain, or the transcript; never the clean source. |
| `hiss.detector` | `wait` Task D onward, under reception | High-frequency electronic hiss | [hiss] | **[planned] DSP**: the seeded hiss source, injected after the post-detector filter, before normalisation and the audio low-pass. | Its level is fixed in absolute terms, so a weak detector setting makes it louder relative to the voice; the audio low-pass (Task E) removes it. |
| `sfx.power.on` / `sfx.power.off` | power switch | Click and hum | [click] | Asset | Under 1 s each. |
| `sfx.knob.tick` | dial step | Detent click | none | Asset | Throttled. |
| `sfx.filter.switch` | filter change | Rotary switch clunk | none | Asset | |
| `sfx.tape.click` | "Play the tape"; the cut; the record click in `wait` | Tape deck click | [click] | Asset | One file, used three times. |

Service Test Signal (Task D, `serviceMode`): a steady 1200 Hz tone (modulation index 0.6) on the 8000 Hz carrier, produced by the existing receiver chain as **DSP**, caption [test tone]. No Signal Generator device exists.

MVP count: DSP renders for static, station ID, whistle, whistle leak, hiss, final broadcast; 3 Piper lines; 5 sound files; 1 loop.

## 4. Add if time allows

| Cue id | Content | Source | Notes |
|---|---|---|---|
| `amb.rain.loop` | Separate rain loop for `storm` and the start of `wait` | Asset | Otherwise rain stays baked into `vo.nov3.signoff`. |
| `amb.tape.hiss` | Dedicated tape-hiss loop | Asset | Replaces low-gain static in `wait`. |
| `sfx.purr` | Soft purr at "Good night" | Asset | Synthesised or licensed. |
| `vo.nov3.signoff.wide` / `.med` | Pre-mixed variants with stronger band-limiting | Asset + Mix | Played in sync and crossfaded on filter change. Still pre-produced audio. Only if the measured whistle leak cannot be applied to the pre-recorded voice. |
| `rx.composite` | Raw two-station composite when Near | DSP | `renderSynthesis` output, 3-5 s, as texture under static. |
| radio colour | Gentle low-pass on Piper voices to match `rx.station.id` | Mix | A Web Audio `BiquadFilterNode` on playback. Describe as playback colouring, not reception. |
| `amb.workshop.room` | Room tone after power off | Asset | Silence is acceptable. |

## 5. Not in this round

These need new code or measurement (`project-brief.md`, steering DSP rules). Nobody should describe them as existing.

| Feature | Why not now | What it would take |
|---|---|---|
| Continuous tuning through the DSP | Offline rendering in fixed blocks; no streaming path | Measure latency, continuity and cost; decide on AudioWorklet (candidate only). |
| Live (per-frame) filter or detector change | Renders run on commit events only | Same as above. |
| Arbitrary dial values through the DSP | Only the two station windows map to the scaled plan; other dial values are off-band noise | None needed: the dial step is now 1 kHz (`integration-contract.md` O-1 resolved), giving each window 10 on-band positions; values outside both windows stay off-band by design, not as a gap to close. |
| Signal Generator device | Out of scope | The service test signal is a mode of the existing receiver. |
| Final voice acting | Out of scope in `project-brief.md` | |

Status: the band-pass bandwidths and the dial mapping are implemented and verified in `src/receiver/`; the RC detector, hiss and audio low-pass are later batches. The game preview is not yet wired, so the honest statement today is: the receiver core and the Milestone 1 test page run the real band-pass offline; the game preview plays no DSP sound and its filter buttons change no DSP until Codex wires it. The Final_Broadcast (`vo.nov4.signoff`) is always rendered through the player's calibrated chain, never played as the clean file.

## 6. Voice source and budget

- Host voice: Piper `en_US-ljspeech-medium`, licence already checked (`public/test-audio/SOURCE.md`). Placeholder, not final voice acting.
- Target download under 3 MB: mono, 22050 or 24000 Hz, Ogg/Opus or AAC. DSP cues are generated in the browser and need no download (except an optional fallback file). The Nov. 4 voice source is the one clean Piper file; it is an input to the receiver chain, not a playback asset.
