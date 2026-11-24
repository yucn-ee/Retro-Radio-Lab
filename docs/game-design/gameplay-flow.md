# Gameplay Flow: Ghosts in the Frequency

Status: approved direction (developer, 2026-11-19). Not implemented. Text is in `story-rewrite.md`, sound in `audio-cue-sheet.md`, event names in `integration-contract.md`.

## 1. Design goals

- Every beat asks the player to listen, look or wait, not to type in a known number.
- The seven story beats run on the existing controls and views. No beat gets its own system.
- Success is measured by what the player hears and keeps (signal held, tape heard, time spent tuned), so a lucky single click never skips the story.
- Hints reuse the existing clue system (`lastClue = 2`, `attemptsPerClue = 3`, `idleClueDelayMs = 28000`): clue 0 is the objective line; clues 1 and 2 appear on demand or after idle time or failed attempts.
- No new scenes, characters or art.

## 2. Existing systems and the only new logic

Existing systems reused by every beat:

| System | Existing id / module | Beats |
|---|---|---|
| Power switch | `receiver-power`, `power-status` | intro, wait (soft fail), ending |
| Tuning knob and step buttons | `dial`, `tune-down`, `tune-up`, `frequency`, `tune-scale`, `dial-gesture.ts` | static, listener, storm, wait, farewell |
| Filter WIDE / MED / NARROW | `bandwidth-control.ts` | storm, farewell |
| Signal Meter and Tuned light | `signal-meter`, `tuned-label`, `tuning-status`, `tuning-feedback.ts` | all tuned beats |
| Desk note reader (front / back) | `desk-note.ts`, `note-reader`, `recall-note` | listener (desk note), storm (cassette case, same reader with different content) |
| Narration and dialogue | `story-narration`, `dialogue`, `objective-text` | all (tag, rig label and other object text appear here) |
| Bobo | `bobo`, `bobo-response` | static to ending |
| Workshop / radio views | `workshop.ts`, `inspect-radio`, `return-workshop` | all |
| Chapter action button | `chapter-action` | listener ("Play the tape"), farewell ("Stay with Bobo"), final ("Play again") |
| Transcript reader | `read-farewell` | storm, farewell (accessibility) |
| Clues | `story-guidance.ts`, `story-clue`, `show-clue` | all |

New logic (the complete list):

1. **Bobo presence** follows the signal: visible while Tuned, faint when Near (from `listener` on), hidden otherwise.
2. **Hidden accumulated tuned timer** used by `static` (2 s held) and `wait` (about 12 s). Never displayed.
3. **Filter-dependent caption and whistle level** in `storm` and `farewell`.
4. **Ending branch**: power off or 20 s idle.
5. **Second content for the note reader**: the cassette case (front label, back note).

## 3. Shared rules

- **Tuned**: dial on 1080. **Near**: tuning strength at least 0.5 for 1080 (from `previewTuningFeedback`). **Whistle**: dial on 1090.
- **Bobo presence**: fade 1.5 s using pose -8 during the fade; with `prefers-reduced-motion`, switch instantly. Until the `ending` power-off, Bobo is never visible with the radio off; that power-off is the one exception (`story-rewrite.md` section 3).
- **Accumulated tuned time** counts only while Tuned and powered. Leaving the station pauses it; it never resets within a beat. It has no on-screen representation.
- **Failure is always soft.** No game over, no reset. Failure feedback is a line, a Bobo reaction, or the meter dropping.
- **Voice cues continue while the station is lost**: the voice is ducked under static, captions grey out, and re-tuning resumes from the same point.
- **Hints**: after 3 unsuccessful commits (`onCommit`) or 28 s idle, show the next clue.

## 4. Beat by beat

### 0. `intro` - The last repair (about 0:30)

| Item | Design |
|---|---|
| Player goal | Find out whether Granddad's last repair works. |
| Operation | Inspect the radio (tag text in narration, optional), switch the radio on. |
| Success condition | Power on. |
| Failure feedback | None needed. Idle 15 s: the power switch pulses (CSS only). |
| Story content | Workshop arrival; tag "DO NOT SELL" / "Works now. Just needs someone to listen."; the test rig hums awake. |
| Hints | Clue 0: "Switch the radio on." Clue 1: "The switch is on the front of the radio." |

### 1. `static` - Something in the static (about 1:00)

| Item | Design |
|---|---|
| Player goal | Find the voice hidden in the static. |
| Operation | Sweep the dial and watch the Signal Meter. No frequency is given yet; the desk note is not available in this beat. |
| Success condition | Tuned for 2 s continuously, Bobo faded in. |
| Failure feedback | Low meter: static only. Near: voice under static. Leaving after Bobo appeared: Bobo fades out with a line. 1090: whistle line (a discovery, not a failure). |
| Story content | Station ID fragment; first sight of Bobo. |
| Hints | Clue 0: "Turn the dial slowly and watch the needle." Clue 1: "The needle jumps near the top of the scale. Go slowly there." Clue 2: "Between 1000 and 1100. Stop when the Tuned light comes on." |

Why it is not a number lock: the player does not know the number. The meter and the voice getting louder guide them, and the reward (Bobo appearing) depends on holding the signal.

### 2. `listener` - A little listener (about 1:30)

| Item | Design |
|---|---|
| Player goal | Find out what the little ghost cat is. |
| Operation | Click Bobo at least once, open the desk note, flip to the photo. Keep the station tuned so Bobo stays. |
| Success condition | Bobo greeted once and the photo viewed; the naming lines play; "Play the tape" appears. |
| Failure feedback | Station lost: Bobo turns faint with a line. Clicking a faint or hidden Bobo: no response. |
| Story content | Note "The kitten in the yard never misses it."; photo "Nobody's cat."; naming. |
| Hints | Clue 0: "Get to know your visitor." Clue 1: "Granddad's note is still on the desk." Clue 2: "Turn the note over." |

### 3. `storm` - The storm night (about 1:30)

| Item | Design |
|---|---|
| Player goal | Hear what the host said on the storm night. |
| Operation | Press "Play the tape". The 1090 whistle leaks into 1080 on WIDE. The player chooses WIDE, MED or NARROW while the tape plays. |
| Success condition | The tape reaches the cut with NARROW selected when its last sentence starts, and the cassette case back has been read. Otherwise the tape rewinds and plays once more ("Again. I missed the end."); after the second miss the beat advances anyway, with full captions shown. |
| Failure feedback | WIDE: loud whistle, captions with "--" gaps, line "The whistle is drowning her out." MED: quieter whistle, fewer gaps, "Better. I can almost hear her." Station lost: voice ducked, captions grey. |
| Story content | Rig label; the Nov. 3 sign-off cut at "good n--"; cassette case "Too late... It won't play." |
| Hints | Clue 0: "Listen to Granddad's tape." Clue 1: "Something is whistling over her. The filter buttons narrow what the radio lets through." Clue 2: "Try NARROW, then let the tape finish." |

Why it is not a number lock: the goal is "hear her", which the player judges by ear and by the captions filling in; each filter level has its own reaction.

### 4. `wait` - Stay tuned (about 1:00)

| Item | Design |
|---|---|
| Player goal | The recording seems to be over. Bobo does not think so. |
| Operation | Stay tuned and watch Bobo. Nothing else is required. |
| Success condition | About 12 s accumulated tuned listening on 1080 with power on. |
| Display | **No countdown, number, progress bar or timer of any kind.** The meter and Tuned light behave as usual. Progress is shown only through the lines at about 5 s and 9 s and Bobo's waiting pose. |
| Failure feedback | Dial moved away: the hidden timer pauses; Bobo turns its ears to the dial. Workshop view: "Bobo won't leave the speaker." Idle while tuned still counts. Power off: Bobo vanishes and the switch pulses; power on continues from the same point. |
| Story content | Blank tape hiss, then the click of the deck recording again. |
| Hints | Clue 0: "Stay with Bobo." Clue 1: "Bobo is still listening. Maybe you should too." Clue 2: "Keep the station tuned and wait." |

### 5. `farewell` - One more good night (about 1:00)

| Item | Design |
|---|---|
| Player goal | Hear the good night. |
| Operation | Listen. The filter can still be changed; NARROW is clearest. The transcript button shows the full text at any time. |
| Success condition | The Nov. 4 sign-off finishes, or its transcript is read to the end; "Stay with Bobo" appears. |
| Failure feedback | Station lost: voice ducked, captions pause; re-tuning resumes from the same line. |
| Story content | The Nov. 4 sign-off; Bobo lowers its ears, closes its eyes, purrs. |
| Hints | Clue 0: "Listen." |

### 6. `ending` - A place to stay (about 0:45)

| Item | Design |
|---|---|
| Player goal | Let Bobo go, if Bobo wants. |
| Operation | Switch the radio off, or wait 20 s. |
| Success condition | Power off, or 20 s idle. |
| Failure feedback | None. Tuning and filter do nothing; the tape has run out. |
| Story content | Bobo is still there without the signal and curls up on the stool; "Good night, Bobo." |
| Hints | Clue 0: "Switch the radio off." |

The mechanic carries the meaning: since `static`, Bobo only existed while the signal played. Switching off and still seeing Bobo shows the choice to stay without a choice menu.

## 5. Flow summary

```
intro --power on--> static --tuned 2 s, Bobo appears--> listener
  --greet + photo, "Play the tape"--> storm --cut heard on NARROW + case note--> wait
  --~12 s tuned (hidden)--> farewell --sign-off ends--> ending --power off / 20 s--> final card
```

## 6. Estimated play time

| Player | Time |
|---|---|
| Fast (skips optional text, no hints) | about 5 min |
| Typical (reads objects, one or two hints) | about 7 min |
| Slow (explores the dial, replays the storm tape) | about 9 min |

Fixed audio time is about 2 min (Nov. 3 sign-off about 20 s, Nov. 4 sign-off about 35 s, station ID loop, wait). The rest is player pace. This stays inside the 5-10 minute target in `project-brief.md`.

## 7. Development cost (estimate, for Codex)

| Work | Size | Notes |
|---|---|---|
| Replace chapter data and text with the seven beats | Small | Reuse `story.ts` / `narrative.ts` / `story-guidance.ts` structure. |
| Bobo presence tied to Tuned / Near | Small | CSS opacity plus asset swap. |
| Hidden accumulated tuned timer | Small | One timer driven by `onChange`. |
| Filter-dependent captions and whistle level (`storm`) | Medium | Three caption variants; one gain value per filter. |
| Cassette case content in the note reader | Small | Second content for `desk-note.ts`. |
| Ending power-off branch and 20 s idle | Small | |
| Audio playback per the MVP list in `audio-cue-sheet.md` | Medium | |

No DSP changes are required for this flow.