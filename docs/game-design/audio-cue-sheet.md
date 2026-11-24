# Audio Cue Sheet: Ghosts in the Frequency

Status: approved direction (developer, 2026-11-19). Not implemented. Script text only; no final voice acting is produced. Host lines are placeholder TTS.

## 1. What the current DSP can and cannot do

Facts from `docs/handoff.md` (Milestone 1 final handoff):

- Two synthetic AM stations on a scaled frequency plan: A on an 8000 Hz carrier, B on a 16000 Hz carrier. Default modulation is a 1000 Hz tone (A) and a 1400 Hz tone (B). The speech path (`src/audio/speech.ts`) can put a speech clip on A after a 1700 Hz low-pass, so speech is muffled by design.
- One fixed 4-section Butterworth band-pass, 5000 Hz wide, tuned to A or B. Envelope detector: WaveShaper rectifier, 2500 Hz low-pass, 20 Hz high-pass, -3 dBFS normalisation.
- Rendering is offline only (`OfflineAudioContext`), validated for 1-5 s per render. There is no continuous tuning, no live filter change and no real-time effect.
- The game's dial (540-1600, step 10) and WIDE / MED / NARROW are fictional values and do not map to the DSP plan.

Source labels used in the tables:

These follow steering DSP rule 5:

- **DSP**: AM pipeline render. Produced in the browser by the existing AM pipeline (synthesis -> band-pass -> envelope detector) in an `OfflineAudioContext`, then played back as a buffer.
- **DSP file**: pre-generated DSP output. Produced earlier by the same pipeline and shipped as a file (used only as a fallback).
- **Asset**: pre-recorded audio made outside the DSP (Piper TTS, recorded or synthesised sound).
- **Mix**: playback mix (gain, crossfade, ducking) with Web Audio nodes. This is not the receiver.

## 2. Wording rules (honesty)

| Allowed | Not allowed |
|---|---|
| "The station ID and the test whistle are demodulated by the real AM receiver pipeline, rendered offline." | "The game demodulates the broadcast in real time." |
| "The filter buttons change the mix of the recording and the whistle." | "The filter buttons change the real band-pass filter." (Not true in this build.) |
| "Longer broadcasts are pre-produced audio." | "The whole soundtrack runs through the DSP." |

## 3. MVP - required

Priority content: static, the incomplete broadcast, the complete good night, basic operation sounds. The two DSP cues keep real AM reception in the core loop, as `project-brief.md` requires.

| Cue id | Beat / trigger | Content | Caption | Source | Notes |
|---|---|---|---|---|---|
| `amb.static.loop` | power on, whenever not Tuned; also low under voices | Broadband static | [static] | Asset | Loop 4-8 s. At low gain it also serves as tape hiss in `wait` and `ending`. |
| `rx.station.id` | `static`, `listener` / Tuned | "...Moonlight Radio, ten-eighty on your dial... keeping you company until midnight." | `cap.static.1` | DSP (+ Asset) | Piper line (about 4-5 s) passed through the existing speech path on station A and the receiver tuned to A. Muffled by design. Rendered once after the first user gesture and looped. Fallback: the same render exported as a file (DSP file). |
| `rx.whistle.1090` | dial on 1090; leak under voices on WIDE / MED | Demodulated station B, 1400 Hz | [whistle] | DSP | Receiver tuned to B, 3-5 s, looped. |
| `vo.nov3.signoff` | `storm` / "Play the tape" | Nov. 3 sign-off with rain, ending at "good n--" | `cap.storm.1` to `.2` (masked variants per filter) | Asset | Piper, about 20 s, rain baked in, ends at the cut. |
| `vo.nov4.signoff` | `farewell` / beat start | Nov. 4 sign-off (six lines) | `cap.farewell.1` to `.6` | Asset | Piper, about 35 s. |
| `sfx.power.on` / `sfx.power.off` | power switch | Click and hum | [click] | Asset | Under 1 s each. |
| `sfx.knob.tick` | dial step | Detent click | none | Asset | Throttled. |
| `sfx.filter.switch` | filter change | Rotary switch clunk | none | Asset | |
| `sfx.tape.click` | "Play the tape"; the cut; the record click in `wait` | Tape deck click | [click] | Asset | One file, used three times. |

Whistle leak in `storm` and `farewell` (Mix): `rx.whistle.1090` plays under the voice at a gain set by the filter button: WIDE -6 dB, MED -16 dB, NARROW off. Captions switch with it. This is a playback mix, not the band-pass filter.

MVP count: 2 DSP renders, 3 Piper lines, 5 sound files, 1 loop.

## 4. Add if time allows

| Cue id | Content | Source | Notes |
|---|---|---|---|
| `amb.rain.loop` | Separate rain loop for `storm` and the start of `wait` | Asset | Otherwise rain stays baked into `vo.nov3.signoff`. |
| `amb.tape.hiss` | Dedicated hiss loop | Asset | Replaces low-gain static. |
| `sfx.purr` | Soft purr at "Good night" | Asset | Synthesised or licensed. |
| `vo.nov3.signoff.wide` / `.med` | Pre-mixed variants with stronger band-limiting | Asset + Mix | Played in sync and crossfaded on filter change. Still pre-produced audio. |
| `rx.composite` | Raw two-station composite when Near | DSP | `renderSynthesis` output, 3-5 s, as texture under static. |
| radio colour | Gentle low-pass on Piper voices to match `rx.station.id` | Mix | A Web Audio `BiquadFilterNode` on playback. Describe as playback colouring, not reception. |
| `amb.workshop.room` | Room tone after power off | Asset | Silence is acceptable. |

## 5. Not in this round

These need new code or measurement (`project-brief.md`, steering DSP rules). Nobody should describe them as existing.

| Feature | Why not now | What it would take |
|---|---|---|
| Continuous tuning through the DSP | Offline rendering in fixed blocks; no streaming path | Measure latency, continuity and cost; decide on AudioWorklet (candidate only). |
| Filter buttons driving the real band-pass | The band-pass is fixed at 5000 Hz | Design and verify three bandwidths on the scaled plan, with SciPy references and tests. |
| Mapping game dial values to DSP frequencies | The dial is fictional; arbitrary tuning frequencies have unmeasured rectifier aliasing | A documented mapping table plus aliasing measurement. |
| Long speech (20-35 s) through the DSP speech path | Validated only for 1-5 s renders | Chunked or longer renders with memory and time measurement. |
| Signal strength from DSP output | The game uses `previewTuningFeedback` | Not needed. |
| Final voice acting | Out of scope in `project-brief.md` | |

## 6. Voice source and budget

- Host voice: Piper `en_US-ljspeech-medium`, licence already checked (`public/test-audio/SOURCE.md`). Placeholder, not final voice acting.
- Target download under 3 MB: mono, 22050 or 24000 Hz, Ogg/Opus or AAC. DSP cues are generated in the browser and need no download (except the optional fallback file).