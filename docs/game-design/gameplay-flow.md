# Gameplay Flow: Ghosts in the Frequency

Status: approved direction (developer, 2026-11-19), updated for the feature `receiver-mvp-dsp` (five engineering tasks). Not implemented. Text is in `story-rewrite.md`, sound in `audio-cue-sheet.md`, event names and typed interfaces in `integration-contract.md`, measured thresholds in `../receiver-mvp-technical-review.md`.

Thresholds marked *provisional* are confirmed or replaced from measurement before implementation relies on them.

## 0. Scope change 2026-11-30: no antenna task (overrides the text below)

The competition MVP removes the separate AM loop antenna and Task A (Antenna Alignment). Four engineering tasks remain, with their original letters:

| Beat | Engineering tasks | Beat waits for |
|---|---|---|
| `static` | Task B (Frequency Tuning) | Task B confirmed PASS plus the existing `static` story conditions (2 s held tuned) |
| `storm` | Task C (RF Filtering) | Task C confirmed PASS |
| `wait` | Task D, then Task E, then the companionship wait | Task D, Task E, then about 12 s hidden tuned time |
| `farewell` | none | Tasks B to E confirmed PASS plus the companionship wait |

- The radio has a fixed antenna gain. The player never rotates an antenna; no antenna control, antenna clue or antenna Notebook step is part of the MVP flow. Any Task A text in this document (sections below) is not part of the MVP.
- Background noise, the measured SNR (shown as reception quality), the Station B whistle and the measured DIR stay real.
- `storm`: the filter setting carries over from `static` (WIDE by default). WIDE fails Task C on interference, MEDIUM passes, NARROW fails on speech fidelity (re-verified with the fixed antenna, `tests/unit/taskCFixedAntenna.test.ts`).
- Confirmed results come from `onTaskResults` (`integration-contract.md` §0b): two consecutive valid renders; a stale render, a duplicate event or a render that finishes after power off never counts.

## 1. Design goals

- Every beat asks the player to listen, look or wait, not to type in a known number.
- The seven story beats run on the existing controls and views plus one Service Analyzer panel. No beat gets its own system, and no beat or stage is added.
- Each engineering task is one recognisable reception problem with a visual clue, an audio clue and a physical result. A task passes when the radio actually receives well (quality-based), not when a knob sits on a hidden preset.
- A lucky single click never completes a task: a task passes only after two consecutive qualifying commit renders.
- Hints reuse the existing clue system (`lastClue = 2`, `attemptsPerClue = 3`, `idleClueDelayMs = 28000`): clue 0 is the objective line; clues 1 and 2 appear on demand or after idle time or failed attempts.
- No formula or calculation is ever required. Formulas appear only in optional Notebook sections.
- No new scenes or characters. New art is limited to the picture-book illustrations of `story-rewrite.md` section 9.

## 2. Existing systems and the only new logic

Existing systems reused by every beat:

| System | Existing id / module | Beats |
|---|---|---|
| Power switch | `receiver-power`, `power-status` | intro, wait (soft fail), ending |
| Tuning knob and step buttons | `dial`, `tune-down`, `tune-up`, `frequency`, `tune-scale`, `dial-gesture.ts` | static, listener, storm, wait, farewell |
| Filter WIDE / MED / NARROW | `bandwidth-control.ts` | static, storm |
| Signal Meter and Tuned light | `signal-meter`, `tuned-label`, `tuning-status`, `tuning-feedback.ts` | all tuned beats |
| Desk note reader (front / back) | `desk-note.ts`, `note-reader`, `recall-note` | listener (desk note), storm (cassette case) |
| Narration and dialogue | `story-narration`, `dialogue`, `objective-text` | all |
| Bobo | `bobo`, `bobo-response` | static to ending |
| Workshop / radio views | `workshop.ts`, `inspect-radio`, `return-workshop` | all |
| Chapter action button | `chapter-action` | listener ("Play the tape"), farewell ("Stay with Bobo"), final ("Play again") |
| Transcript reader | `read-farewell` | storm, farewell (accessibility) |
| Clues | `story-guidance.ts`, `story-clue`, `show-clue` | all |

New logic (the complete list):

1. **Bobo presence** follows the signal: visible while Tuned, faint when Near (from `listener` on), hidden otherwise.
2. **Hidden accumulated tuned timer** used by `static` (2 s held) and `wait` (about 12 s, starting after Tasks D and E). Never displayed.
3. **Service Analyzer panel** (local spectrum, RF filter, detector, audio filter; no antenna control in the MVP) over the radio view, reading the shared Receiver_State and the published render result (`integration-contract.md`). It is Granddad's bench scope, not a new scene.
4. **Task evaluation**: four pure evaluators (B to E) report PASS or NOT_YET with a reason key; the director turns reasons into clues.
5. **Ending branch**: power off or 20 s idle.
6. **Second content for the note reader**: the cassette case (front label, back note).
7. **Notebook** (content spec in section 7; P2).

## 3. Shared rules

- **Tuned**: the dial is on the Station A position (1080). **Near**: tuning strength at least 0.5 for 1080. **Whistle**: the dial is on the Station B position (1090). Today the strength comes from `previewTuningFeedback`; from P0 it comes from the measured reception quality.
- **Bobo presence**: fade 1.5 s using pose -8 during the fade; with `prefers-reduced-motion`, switch instantly. Until the `ending` power-off, Bobo is never visible with the radio off; that power-off is the one exception (`story-rewrite.md` section 3).
- **Accumulated tuned time** counts only while Tuned and powered. Leaving the station pauses it; it never resets within a beat. It has no on-screen representation.
- **Failure is always soft.** No game over, no reset. Failure feedback is a line, a Bobo reaction, the meter, or an analyzer highlight.
- **Voice cues continue while the station is lost**: the voice is ducked under static, captions grey out, and re-tuning resumes from the same point.
- **Commit-driven results.** Dial drag, knob release and button presses commit a state change; the analyzer updates after the render resolves (about a second). While a render is pending the display shows the previous reading, never a half-updated one. Stale results are discarded.
- **Hints**: after 3 unsuccessful commits or 28 s idle, show the next clue. Task clues use the reason key of the last NOT_YET result.
- **Labels**: the analyzer shows every value as measured. A full-band station strip, if shown, is labelled schematic.
- **Pace risk.** Five tasks add engineering time. The target is now about 10-15 minutes (revised from 5-10 minutes); if playtests run well over that, cut the optional text first and widen no thresholds (physical correctness beats pass-region width).

## 4. The five engineering tasks

Every task: one problem, clues, parameters, physical result, pass condition, hints. Pass regions are intervals found by measurement, never one magic value.

### Task A: Antenna Alignment (`static`) — REMOVED from the competition MVP (2026-11-30); kept for history only

| Item | Design |
|---|---|
| Recognisable problem | The voice is buried in hiss; turning the radio's loop antenna changes how loud the station and the hiss are. |
| Visual clue | Signal strength readout (dB) and SNR readout; noisy waveform; the loop's figure-eight pattern drawn at its current angle; spectrum noise floor. |
| Audio clue | Loud hiss under a weak voice; at the best angle the hiss drops away from the voice. |
| Adjustable parameters | Antenna angle (0..180 degrees, wraps). The RF filter buttons also matter (a wide filter lets more noise in). |
| Physical result | A loop antenna gain follows `|cos(bearing - angle)|` with a shallow floor; station and interferer arrive from different bearings (30 and 70 degrees), so one angle favours the target. Noise from the receiver does not depend on the angle. Measured SNR swing between best and worst angle is more than 25 dB. |
| Pass condition | Measured SNR at least 20 dB (provisional) with the right tuning, held across two commits. **No RF filter setting is required** (corrected from an earlier draft that required MED or NARROW; dropping this condition keeps Task C's whistle problem genuinely open in `storm` instead of pre-solved — see Task C below and `integration-contract.md` O-5). |
| Hints | Clue 0: "Make her clearer." Clue 1: "The antenna turns. Watch the SNR number while you turn it." Clue 2: "Turn slowly. The best angle is one side of the dial." |

### Task B: Frequency Tuning (`static`)

| Item | Design |
|---|---|
| Recognisable problem | The radio is not lined up with the station: the voice is faint or missing and the filter window sits beside the carrier. |
| Visual clue | Local spectrum (measured): the station's carrier and two sidebands against the filter window overlay; a tuning-offset readout in scaled Hz; the signal meter. Off-band positions show only the noise floor. |
| Audio clue | Static only when off-band; the voice appears and grows as the filter window covers the carrier. |
| Adjustable parameters | Dial position (and the step buttons). |
| Physical result | The dial maps to a scaled filter centre (1080 -> 8000 Hz, 400 Hz per dial-kHz); a filter centred off the carrier cuts a sideband (a narrow filter 400 Hz off costs about 1.9 dB on the near sideband). |
| Pass condition | Demodulated level loss (1000 Hz) at most 3 dB versus perfect tuning AND the voice fidelity (demodulated 1700 Hz level relative to 1000 Hz) no more than 3 dB below its value at perfect tuning, as measured, held across two commits. No tuning-offset-to-bandwidth condition. |
| Hints | Clue 0: "Find where the station sits." Clue 1: "Watch the carrier peak and the filter window in the spectrum. Bring them together." Clue 2: "The dial moves in 1 kHz steps now. Nudge it until the Tuned light comes on and stays bright." |

Dial step corrected to 1 kHz (resolves `integration-contract.md` O-1): each station now has 10 on-band dial positions (A: 1075-1084, B: 1086-1095), so the meter, spectrum and reception quality change visibly as the player tunes. **Task B is the entry-level tuning task** (developer decision 2026-11-30, option (a), 3 dB rule unchanged): its teaching goal is finding the target station and reading the spectrum and reception quality, not fine-tuning precision. Measured Pass_Region (Technical_Review §6a/T5, corrected 2026-11-30): at Station A, WIDE and MEDIUM pass at every window position (k = -5..+4), NARROW at k = -2..+2 (-800 to +800 Hz), where k is the dial-kHz offset from perfect tuning (400 Hz each); NARROW loses more than 3 dB of level further out. Off-band positions, the guard 1085 and Station B never pass. An earlier revision gave MEDIUM -2..+1 and NARROW -1..+1; those were transcription errors. Clue 2 above ("nudge it until the Tuned light stays bright") stays valid as guidance toward 1080, which is also the best position for Task C.

Order inside `static` (MVP): only Task B. `static` completes when Task B is confirmed PASS and the station has been tuned for 2 s with Bobo visible. Two valid renders are needed; the Game Host requests the confirmation render itself, so the player never has to touch a control again (`integration-contract.md` §0b item 6).

### Task C: RF Band-pass Filtering (`storm`)

| Item | Design |
|---|---|
| Recognisable problem | A whistle (the neighbour station at 1090) rides over the host's voice on the Nov. 3 tape. |
| Visual clue | Spectrum showing the neighbour's sideband inside the WIDE filter window; filter response overlay; DIR readout (dB); captions with "--" gaps while the whistle is loud. |
| Audio clue | A 1400 Hz whistle over the voice. WIDE: loud. MED: quieter. NARROW: gone. Its level is the measured demodulated whistle level. |
| Adjustable parameters | RF filter WIDE / MED / NARROW (real band-pass bandwidths 14000 / 5000 / 3000 Hz, once implemented; WIDE's effective bandwidth clamps narrower at the few dial positions nearest a window's outer edge, see `integration-contract.md` §4). Tuning and antenna remain adjustable, carried over unchanged from `static`. |
| Physical result | A narrower band-pass attenuates the neighbour's sideband (WIDE DIR 10-15 dB at best antenna angle, NARROW well above 80 dB measured at Station A) while a wider one keeps more of the target's own voice fidelity: NARROW's own 1.7 kHz fidelity loss (measured about -6.6 dB) is a real trade-off against its rejection, so it is not automatically the answer. |
| Pass condition | Measured DIR at least 30 dB (provisional) and the voice fidelity (demodulated 1700 Hz level relative to 1000 Hz) at least -3 dB, held across two commits. Any setting and antenna angle combination that meets this passes. Measured (Technical_Review §6a/T6): MEDIUM passes at nearly every antenna angle; WIDE only in a narrow range near 160-170 degrees; NARROW fails the voice-fidelity half of the condition everywhere in this scenario, so it is demonstrably not the only answer, and in this particular storm scenario it is not even a typical answer. |
| Hints | Clue 0: "Listen to Granddad's tape." Clue 1: "Something is whistling over her. The filter buttons change how much of the neighbour gets through." Clue 2: "Try a different filter and listen again. Watch the interference number — and the antenna still matters here too." |

Resolved (`integration-contract.md` O-5): the earlier proposal to require MED or NARROW for Task A, then reset `rfBandwidthSetting` to WIDE on entering `storm`, is withdrawn. The developer chose instead to drop Task A's filter condition entirely (Task A now judges SNR and tuning only) and to never reset any control parameter on a beat transition. Whatever RF filter and antenna angle the player leaves `static` with are the ones they enter `storm` with, and the measurement above confirms the whistle is still a genuine, unsolved problem under the most likely carry-over settings.

### Task D: Envelope Detector Calibration (`wait`, first part)

| Item | Design |
|---|---|
| Recognisable problem | The rig's service position sends a steady test tone. The player must set the detector's time constant so the recovered shape follows the original. |
| Visual clue | Raw detector trace (ripple always visible, labelled "detector (raw)"); judged trace after the fixed post-detector filter (labelled "after audio filter") against the reference envelope; a level (efficiency) bar. |
| Audio clue | Too large a time constant: the voice sounds smeared and distorted. Too small: the voice is quiet and the hiss is relatively loud. |
| Adjustable parameters | Detector time constant, in microseconds (20 to 2000, log-scaled knob). Default 1000 (too large, NOT_YET). |
| Physical result | Large time constant: the capacitor cannot follow the falling envelope and cuts it into straight chords (diagonal clipping). Small time constant: the capacitor drains between carrier peaks, so the detector delivers less signal and the hiss added later wins by the same amount. The carrier ripple itself is removed by the fixed post-detector filter (about -37 dB of residual carrier). |
| Pass condition | On the test tone, after the post-detector filter: tracking error at most 0.08 and efficiency at least 0.708 (a 3 dB voice-to-hiss loss), and the same checks on a short clip of the final broadcast (tracking error at most 0.10, efficiency at least 0.708). Measured pass region about 158 to 335 microseconds (provisional, at carrier phase 0). Raw ripple and raw error are display only and never judged. |
| Hints | Clue 0: "Set the detector by the test tone." Clue 1: "The jagged line is expected. Judge the line after the filter." Clue 2: "Edges cut into straight lines mean too slow; a weak level means too fast." |

**Honest wording (all text, captions, hints, Notebook):** the ripple on the raw trace is expected and is removed by the filter that follows. A time constant is wrong when it clips the falling edges (too large) or delivers a weak signal (too small). Never describe a small time constant as "audible ripple", and never say that ripple alone makes a setting wrong.

### Task E: Audio Low-pass Filtering (`wait`, second part)

| Item | Design |
|---|---|
| Recognisable problem | After the detector, a high-pitched hiss rides on the voice. |
| Visual clue | Audio spectrum before and after the filter with the hiss band above the voice band; the filter response; hiss-reduction and voice-loss readouts (dB). |
| Audio clue | Cutoff too high: hiss remains. Cutoff too low: the voice goes dull, as if under a blanket. |
| Adjustable parameters | Audio filter cutoff in Hz (1200 to 6000). Default 6000 (hiss not reduced, NOT_YET). The detector time constant stays editable. |
| Physical result | An 8th-order Butterworth low-pass passes the voice band and removes the hiss above it; set too low it cuts voice harmonics too. |
| Pass condition | Hiss reduced by at least 20 dB, voice loss at most 3 dB at 1000 Hz and at 1700 Hz, and the Task D safety check re-run with the chosen cutoff still passes. Measured pass region about 1725 to 2425 Hz (provisional). |
| Hints | Clue 0: "Trim the hiss without dulling her." Clue 1: "Lower the cutoff until the hiss number drops, then listen for the voice going dull." Clue 2: "Somewhere near the top of her voice. If the broadcast check fails, revisit the detector." |

## 5. Beat by beat

### 0. `intro` - The last repair (about 0:30)

| Item | Design |
|---|---|
| Player goal | Find out whether Granddad's last repair works. |
| Operation | Inspect the radio (tag text in narration, optional), switch the radio on. |
| Success condition | Power on. |
| Failure feedback | None needed. Idle 15 s: the power switch pulses (CSS only). |
| Story content | Workshop arrival; tag "DO NOT SELL" / "Works now. Just needs someone to listen."; the test rig hums awake. |
| Hints | Clue 0: "Switch the radio on." Clue 1: "The switch is on the front of the radio." |

### 1. `static` - Something in the static (about 1:30; Tasks A and B)

| Item | Design |
|---|---|
| Player goal | Find the voice hidden in the static and make it clear. |
| Operation | Sweep the dial and watch the Signal Meter. No frequency is given. Open the analyzer (Granddad's bench scope): find the station (B), turn the antenna and pick a filter (A). The desk note is not available in this beat. |
| Success condition | Tasks A and B passed, and the station tuned for 2 s continuously with Bobo faded in. |
| Display | Meter and Tuned light as usual; analyzer shows SNR, signal strength, local spectrum. |
| Failure feedback | Low meter: static only. Near: voice under static. Leaving after Bobo appeared: Bobo fades out with a line. 1090: whistle line (a discovery, not a failure). Task NOT_YET reasons become clue text. |
| Story content | Station ID fragment; first sight of Bobo; Granddad's bench scope. |
| Hints | Task A and B ladders (section 4); Clue 0 of the beat: "Turn the dial slowly and watch the needle." |

Why it is not a number lock: the player does not know the number. The meter, the spectrum and the voice getting louder guide them, and the reward (Bobo appearing) depends on holding a clean signal.

### 2. `listener` - A little listener (about 1:00)

| Item | Design |
|---|---|
| Player goal | Find out what the little ghost cat is. |
| Operation | Click Bobo at least once, open the desk note, flip to the photo. Keep the station tuned so Bobo stays. |
| Success condition | Bobo greeted once and the photo viewed; the naming lines play; "Play the tape" appears. |
| Failure feedback | Station lost: Bobo turns faint with a line. Clicking a faint or hidden Bobo: no response. |
| Story content | Note "The kitten in the yard never misses it."; photo "Nobody's cat."; naming. Illustrations 1 and 2 (`story-rewrite.md` section 9). |
| Hints | Clue 0: "Get to know your visitor." Clue 1: "Granddad's note is still on the desk." Clue 2: "Turn the note over." |

### 3. `storm` - The storm night (about 1:30; Task C)

| Item | Design |
|---|---|
| Player goal | Hear what the host said on the storm night. |
| Operation | Press "Play the tape". The neighbour's whistle leaks into the voice on WIDE. The player chooses WIDE, MED or NARROW (and may rewind the tape) and watches the interference number. |
| Success condition | Task C passed, the Nov. 3 tape reached the cut, and the cassette case back has been read. If the tape reaches the cut with Task C not passed, "Again. I missed the end." and the tape can be rewound as often as needed. There is no auto-advance after misses, because `farewell` stays locked until every task has passed. |
| Failure feedback | WIDE: loud whistle, captions with "--" gaps, "The whistle is drowning her out." MED: quieter whistle, fewer gaps, "Better. I can almost hear her." Station lost: voice ducked, captions grey. |
| Story content | Rig label; the Nov. 3 sign-off cut at "good n--"; cassette case "Too late... It won't play."; illustrations 3 (and its cut-off reuse) and 4. |
| Hints | Task C ladder (section 4). |

Why it is not a number lock: the goal is "hear her", which the player judges by ear, by the captions filling in, and by the interference number.

### 4. `wait` - Stay tuned (about 2:00; Tasks D and E, then the companionship wait)

Order inside the beat:

1. **Task D** at the analyzer, rig on the SERVICE position (test tone). `detectorMode` becomes `"rc"` here and stays so for the rest of the game.
2. **Task E** at the analyzer.
3. When both have passed, the analyzer closes and the player is back in the radio view with the station tuned. The original companionship wait begins.

| Item | Design |
|---|---|
| Player goal | Make the tape sound as good as it can. Then: the recording seems to be over, but Bobo does not think so. |
| Operation | Tasks D and E at the analyzer; afterwards stay tuned and watch Bobo. Nothing else is required. |
| Success condition | Tasks D and E passed, then about 12 s accumulated tuned listening on 1080 with power on. |
| Display | During the tasks the analyzer shows raw and judged traces. During the companionship wait: **No countdown, number, progress bar or timer of any kind.** Progress is shown only through the lines at about 5 s and 9 s and Bobo's waiting pose. |
| Failure feedback | Task NOT_YET reasons become clues. Companionship wait: dial moved away pauses the hidden timer; Bobo turns its ears to the dial. Workshop view: "Bobo won't leave the speaker." Idle while tuned still counts. Power off: Bobo vanishes and the switch pulses; power on continues from the same point. |
| Story content | Blank tape hiss, then the click of the deck recording again (illustration 5 may appear here). |
| Hints | Task D and E ladders. Companionship wait: Clue 0: "Stay with Bobo." Clue 1: "Bobo is still listening. Maybe you should too." Clue 2: "Keep the station tuned and wait." |

### 5. `farewell` - One more good night (about 1:00; no operations)

| Item | Design |
|---|---|
| Player goal | Hear the good night. |
| Operation | Listen. No engineering control is offered. The transcript button shows the full text at any time. |
| Success condition | The Nov. 4 sign-off finishes, or its transcript is read to the end; "Stay with Bobo" appears. |
| Display | A loading state while the broadcast is rendered through the player's calibrated chain, if the render is slow (decided by Chrome measurement). Playback starts only after the render resolves. |
| Failure feedback | Dial moved away or power lost: voice ducked, captions pause; re-tuning resumes from the same line. No re-render. |
| Story content | The Nov. 4 sign-off, rendered with the antenna, filter, detector and audio-filter settings the player chose; Bobo lowers its ears, closes its eyes, purrs. The sound is as good (or as imperfect) as the player's calibration made it, within the pass regions. |
| Hints | Clue 0: "Listen." |

### 6. `ending` - A place to stay (about 0:45)

| Item | Design |
|---|---|
| Player goal | Let Bobo go, if Bobo wants. |
| Operation | Switch the radio off, or wait 20 s. |
| Success condition | Power off, or 20 s idle. |
| Failure feedback | None. Tuning and filter do nothing; the tape has run out. |
| Story content | Bobo is still there without the signal and curls up on the stool; "Good night, Bobo."; illustration 6. |
| Hints | Clue 0: "Switch the radio off." |

The mechanic carries the meaning: since `static`, Bobo only existed while the signal played. Switching off and still seeing Bobo shows the choice to stay without a choice menu.

## 6. Flow summary

```
intro --power on--> static [Task A + Task B, tuned 2 s, Bobo appears] --> listener
  --greet + photo, "Play the tape"--> storm [Task C, cut heard, case note] --> wait
  [Task D --> Task E --> analyzer closes --> ~12 s hidden companionship wait]
  --> farewell (final broadcast through the calibrated chain) --sign-off ends--> ending
  --power off / 20 s--> final card
```

Estimated play time (revised target: about 10-15 minutes, up from the original about 7):

| Player | Time |
|---|---|
| Fast (skips optional text, no hints, passes each task quickly) | about 9-10 min |
| Typical (reads objects, one or two hints per task, a few retries on Task B/C/D) | about 12 min |
| Slow (explores, replays the storm tape, reads the Notebook, more retries) | about 15 min |

Hints, text cuts and Notebook-on-demand are the levers if a playtest runs over 15 minutes; thresholds are not widened to save time (physical correctness beats pass-region width). Fixed audio time is about 2 min (Nov. 3 sign-off about 20 s, Nov. 4 sign-off about 35 s, station ID loop, wait).

## 7. Notebook tutorial spec (P2)

Granddad's Notebook is the in-game reference. Content and unlock conditions only; no art. Each page is short: an everyday explanation, an operation hint, and an optional formula section. No task requires reading the formula or calculating anything. i18n keys: `notebook.<page>.<part>`, English first. No page claims real-time demodulation, continuous tuning or live filtering, and none describes the WIDE / MED / NARROW buttons as changing anything before they do.

| # | Page | Everyday explanation | Operation hint | Optional formula | Unlock condition |
|---|---|---|---|---|---|
| 1 | Receiver Architecture | A radio picks one voice out of many: an antenna catches signals, a filter keeps one station, a detector pulls out the sound, a last filter polishes it. | Follow the chain from the antenna on the left of the analyzer to the speaker on the right. | none | `intro` complete (radio on) |
| 2 | Using the Service Analyzer | The analyzer is Granddad's scope. It shows what the radio really receives, not a picture of it. | Spectrum: where the energy is. Waveform: how it changes in time. Dim values are schematic. | none | First time the analyzer opens (`static`) |
| 3 | Antenna Alignment | A loop antenna hears best from the side it faces. Turn it toward the station and away from the neighbour. | Turn slowly and watch the SNR number. | gain = abs(cos(bearing - angle)) | Task A started |
| 4 | Signal and Noise | Noise is the radio's own background hiss. A clear voice is one that stands well above it. SNR is how far above, in dB. | Raise the signal or narrow the filter to let in less noise. | SNR = 10 log10(signal power / noise power) | Task A passed |
| 5 | Frequency Tuning | Turning the dial slides the filter's window along the band. The voice is strongest when the window sits on the station. | Bring the carrier peak into the middle of the window. | scaled centre = carrier + 400 Hz x (dial - station dial) | Task B started |
| 6 | Carrier and Sidebands | A station is a steady tone (the carrier) with the voice riding on both sides of it (sidebands). The filter must keep all three. | Look for the tall centre peak and the two small side peaks. | f = f_carrier +- f_voice | Task B passed |
| 7 | RF Filtering | A band-pass filter lets one range of frequencies through and blocks the rest. A neighbour station sneaks in if the window is too wide. | Choose a narrower window and watch the interference number. | Butterworth band-pass, order set by sections | Task C started |
| 8 | Bandwidth and Sound Quality | A narrower window blocks more of the neighbour but can also trim the voice. The right choice keeps the voice and loses the whistle. | Compare the three buttons by ear and by the interference and retention numbers. | DIR (dB) = 20 log10(wanted / unwanted) after demodulation | Task C passed |
| 9 | Envelope Detection | The detector follows the outline (envelope) of the radio wave; that outline is the voice. A tiny ripple remains and is removed afterward. | Compare the jagged raw line with the smooth line after the filter. | envelope = A_c (1 + m x(t)) | Task D started |
| 10 | RC Time Constant | The detector's capacitor follows the outline with a delay set by the time constant. Too slow: it cuts the falling edges and distorts the voice. Too fast: it delivers a weak signal that hiss then overwhelms. The ripple on the raw line is expected and is removed by the filter that follows. | Look for straight cut edges (too slow) or a low level bar (too fast) on the filtered line. | decay per sample = exp(-1 / (tau x fs)) | Task D started |
| 11 | Audio Low-pass Filtering | Hiss lives high up, above the voice. A low-pass filter keeps the low sounds and removes the high ones. Too low and the voice goes dull. | Lower the cutoff until the hiss number drops; stop before the voice loses its brightness. | magnitude = 1 / sqrt(1 + (f / f_c)^(2n)) | Task E started |
| 12 | Engineer's Reference | One page that collects every formula, unit and limit used in the game, plus honest limits of the simulation (scaled 48 kHz plan, offline renders). | For the curious. Nothing here is needed to finish the game. | all of the above | `ending` reached |

## 8. Free experiment mode (optional, P3)

Only if time remains after submission preparation. After the story ends, the analyzer opens with every control available and no task gating. It never changes story progress or task results. No Signal Generator. It is the first thing cut.

## 9. Development cost (estimate, for Codex)

| Work | Size | Notes |
|---|---|---|
| Replace chapter data and text with the seven beats | Small | Reuse `story.ts` / `narrative.ts` / `story-guidance.ts` structure. |
| Bobo presence tied to Tuned / Near | Small | CSS opacity plus asset swap. |
| Hidden accumulated tuned timer | Small | One timer driven by `onChange`. |
| Service Analyzer panels reading the stub then the real result | Medium | Canvas spectrum exists (`src/ui/spectrumView.ts`). |
| Task flow, reason keys and task clue text | Medium | Evaluators come from `src/receiver/`. |
| Cassette case content in the note reader | Small | Second content for `desk-note.ts`. |
| Ending power-off branch and 20 s idle | Small | |
| Audio playback per `audio-cue-sheet.md` | Medium | |
| Cutscene layer and Notebook (P2) | Medium | Content in section 7 and `story-rewrite.md` section 9. |

DSP work (Kiro, `src/receiver/`) is separate and listed in the feature spec.
