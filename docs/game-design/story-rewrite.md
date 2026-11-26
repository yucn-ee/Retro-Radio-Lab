# Story Rewrite: Ghosts in the Frequency

Status: approved direction (developer, 2026-11-19). Not implemented. Text is final-draft English, ready to paste into story data.
Sources read: `codex/game-prototype` (`src/game-preview/story.ts`, `narrative.ts`, `story-guidance.ts`, `main.ts`, `radio.ts`, plus `radio-settings.ts`, `tuning-feedback.ts`, `desk-note.ts`, `workshop.ts`) and `feat/am-receiver-m1` `docs/handoff.md`.
Related: `gameplay-flow.md`, `audio-cue-sheet.md`, `integration-contract.md`, `../project-brief.md`.

## 1. Diagnosis of the current prototype story

| Problem | Where it shows | Effect on the player |
|---|---|---|
| The whole backstory is told in one line before anything happens | `bobo` chapter: "Granddad wrote that the host said good night to you every night, until a storm cut her farewell short." | Nothing is left to discover; the broadcast only confirms what the player was already told. |
| Bobo is named and explained before the player has met them | Bobo is hidden in `intro` and `tune`, then appears already named | No first encounter, no curiosity, no bond. |
| Each chapter is "set a value and the story advances" | `canAdvance` = dial 1080, then filter Narrow | Operations feel like a combination lock, not listening. |
| The emotional payoff is read, not heard | The farewell is a transcript button | The climax happens in text while the game is about a radio. |
| The host speaks to Bobo personally ("your friend at the repair shop wrote to tell me about you") | `broadcast` chapter | Contradicts the story core: the host never knew Bobo existed. |
| The player has no reason of their own to keep going | Prologue is one line | No question is planted in the first minute. |
| The ending choice has no mechanic behind it | "Stay with Bobo" button | Bobo's decision to stay is stated, not shown. |

## 2. Story core

- Bobo was a small stray kitten nobody wanted. It slept beside an old portable radio in the electrical salvage yard.
- Bobo never met the night host of Moonlight Radio. She never knew Bobo existed, and nobody ever wrote to her about it.
- Every night she said good night to all her listeners. For Bobo it was the only good night anyone ever said to it.
- On the storm night the good night was cut off. Bobo died that night and became a small ghost cat bound to the old radio.
- The player is a young restorer who has taken over Granddad's repair workshop, slowly discovers Bobo's story, and plays Bobo the good night it never heard.
- Ending: Bobo is free to go and chooses to stay, finding a home in the workshop.

## 3. Canonical timeline

This is the single source of truth for dates. All text in this document, the other design documents and `project-brief.md` follow it.

| When | What happens | Who knows |
|---|---|---|
| Autumn 1978 | Moonlight Radio (1080) signs off at midnight every night: "Good night. Sleep warm. I'll be here tomorrow." The yard keeper leaves an old portable playing on a crate in the salvage yard. A stray kitten sleeps beside it every night. | The host does not know the kitten exists. |
| Oct. 1978 | Granddad (W.), a radio repairman, notices the kitten and takes a photo. He records the sign-off on his workshop tape deck now and then; he uses real voices to align the sets he repairs. | Granddad knows the kitten. He never contacts the station. |
| Nov. 3, 1978, about 11:58 p.m. | A storm. The host starts her sign-off. The station's power fails mid-word: "good n--". The station stays off the air for the rest of the night. Granddad's deck records up to the cut, then rain and static, then he stops it. | The kitten hears the cut-off in the yard. |
| Night of Nov. 3-4 | The kitten dies in the cold beside the portable. Its ghost stays bound to that radio. | Nobody. |
| Morning, Nov. 4 | Granddad finds the kitten by the radio. He brings the portable to the workshop. The storm has soaked it; it no longer plays. | Granddad. |
| Nov. 4, 1978, about 11:58 p.m. (about 24 hours after the cut) | The station is back. The host's sign-off mentions last night's cut-off and is meant for "anyone who waited up". Granddad records it on the same tape, after the Nov. 3 recording. | The portable is dead, so the ghost cannot hear it. Bobo never hears this broadcast, alive or as a ghost. |
| 1978 to recent years | Granddad keeps the portable ("DO NOT SELL") and the tape. He finally gets the portable working, but never plays the tape through it. | |
| 2026 | The player takes over the workshop, powers on the portable and Granddad's test rig, and finds Bobo in the signal. | |

Dates: both sign-offs start just before midnight. "Nov. 3" and "Nov. 4" are the evening dates of the two broadcasts, about 24 hours apart. Bobo dies between them, in the early hours of Nov. 4, before Granddad finds the kitten that morning.

Rule that keeps this consistent: **Bobo is bound to its own radio. Bobo can only hear, and can only appear, through that radio, and only while it is receiving a station.** The portable was silent from the morning of Nov. 4, 1978 until the player switches it on in 2026.

The binding changes once, in the ending. After Bobo has heard the full good night with the player beside it, the player switches the radio off and Bobo stays visible. This is the first time Bobo remains with the radio off; from then on Bobo belongs to the workshop, not only to the signal.

How the sound reaches the radio (honest framing): Granddad's selectivity rig feeds his tape into a bench test oscillator on channel 1 (1080 on the dial) and an alignment whistle on channel 2 (1090). The player is receiving Granddad's tape through the restored receiver, not 1978 radio waves. This matches the DSP: two AM stations, one carrying speech, one carrying a 1400 Hz tone.

Service mode framing: the same rig has a SERVICE position that feeds the receiver a steady test tone instead of the tape, so Granddad could set the detector by a known signal. It is a mode of the existing receiver, not a separate device. The player uses the rig's service position for Task D (see `gameplay-flow.md`). The Service Analyzer is Granddad's bench scope; what it shows is computed from the receiver.

## 4. Key changes from the prototype

1. The host does not know Bobo. Granddad's letter and the host's personal reply are removed.
2. Two recordings on one tape: the Nov. 3 sign-off is cut off by the storm; the full good night is the Nov. 4 sign-off, recorded after Bobo died and never heard by Bobo.
3. Bobo exists only while the station plays. Tuning becomes "keeping Bobo here".
4. Granddad's rig explains why the radio receives the tape.
5. The backstory arrives in small found pieces, using the existing desk note and photo plus one cassette case shown in the same note reader.
6. The ending is shown through the mechanic: the player switches the radio off and Bobo is still there.
7. Five engineering tasks (A to E) are played inside the existing beats (`static`, `storm`, `wait`) as Granddad's bench work. They add lines and one rig label, not story facts, beats or characters.

## 5. Story beats (seven beats on existing systems)

The seven beats are story states, not seven systems. Each beat reuses the radio, workshop view, desk note reader and Bobo; see `gameplay-flow.md` section 2.

| # | Beat id | Title | Brief stage | Purpose | Target time |
|---|---|---|---|---|---|
| 0 | `intro` | The last repair | Prologue | Hook: Granddad's last repair and its tag | 0:30 |
| 1 | `static` | Something in the static | Stage 1 - Tune | Search the band; first voice; Bobo appears | 1:00 |
| 2 | `listener` | A little listener | Stage 1 - Tune | Meet Bobo; note and photo; name Bobo | 1:30 |
| 3 | `storm` | The storm night | Stage 2 - Filter | Filter out the whistle; hear the cut-off good night | 1:30 |
| 4 | `wait` | Stay tuned | Stage 2 - Filter | Wait through the blank tape with Bobo | 1:00 |
| 5 | `farewell` | One more good night | Ending | The Nov. 4 sign-off | 1:00 |
| 6 | `ending` | A place to stay | Ending | Switch off; Bobo stays | 0:45 |

The target times above are story/dialogue pacing only; they do not include the time a player spends operating the five engineering tasks (Tasks A and B in `static`, Task C in `storm`, Tasks D and E at the start of `wait`, followed by the hidden companionship wait). With task time included, total play time is about 10-15 minutes (revised from an earlier about-7-minute estimate that predated the five tasks); see `gameplay-flow.md` section 6 for the breakdown. `farewell` has no engineering operation. Task lines are in the script below, marked "Task".

Speaker labels: NARRATION (italic, no name), YOU (player inner voice, label "You"), BOBO (reaction text, label "Bobo"), HOST (caption, label "Moonlight Radio"), OBJECT (item text, shown in the narration area or the note reader). Bobo never speaks words.

## 6. Script

### 0. `intro` - The last repair

On entry (workshop view):
- NARRATION: Granddad's workshop. It still smells of solder and dust.
- YOU: The lease is mine now. So is whatever is still on the bench.

Repair tag (shown in the narration area when the player inspects the radio):
- OBJECT (tag, front): "Portable, 6 transistor. From the salvage yard, Nov. 1978. DO NOT SELL."
- OBJECT (tag, back): "Works now. Just needs someone to listen. - W."

Prompt: Switch the radio on.

On power on (hum, then static):
- YOU: It works. He must have finished it.
- NARRATION: Beside it, Granddad's test rig hums awake. A tape deck turns slowly.

### 1. `static` - Something in the static

The rig loops the first seconds of the tape (the station ID) on channel 1. The player does not know that yet.

On entry:
- NARRATION: Static, wall to wall.

While sweeping with low signal (after 6 s of tuning, once):
- YOU: Just noise... no. The needle moved.

When the meter first passes half strength (once):
- YOU: There's a voice under there.

When tuned (1080); the station ID plays with the 1090 whistle leaking in (WIDE):
- HOST (fragment, captioned with gaps): "...Moonlight Radio, ten-eighty on your dial... keeping you company until midnight."

Bobo first appears (fades in over 1.5 s while tuned):
- NARRATION: Something small is sitting beside the speaker. It wasn't there a second ago.
- BOBO: A little white cat stares at the speaker, ears forward, waiting.

First time the station is lost (Bobo fades out, once):
- NARRATION: When the voice slips away, so does the cat.

When re-tuned (once):
- YOU: Okay. Stay right there. Both of you.

Tuning to 1090 (optional, once):
- YOU: Just a whistle. Some kind of test tone, right next door.

Task A (antenna), shown while tuned and the signal is weak or noisy (once):
- YOU: Hiss all over it. Granddad's loop antenna turns. Maybe it hears better from one side.

Task A passed (once):
- YOU: There. The voice stands up out of the hiss.

Task B (tuning), shown while the dial is off the station (once):
- YOU: The bench scope shows where the carrier sits. Line the filter up with it.

Completion: Tasks A and B passed, and station tuned at 1080 for 2 s with Bobo visible.

### 2. `listener` - A little listener

On entry (station stays tuned, Bobo visible):
- YOU: You're not a cat. Not exactly.

Bobo, first click:
- BOBO: The cat flinches, then sniffs your hand. Your fingers feel cold where its nose was.

Bobo, second click:
- BOBO: It blinks at you, slowly. In cat, that's a yes.

Bobo, further clicks (cycle):
- BOBO: It tips its head at the speaker, then back at you.
- BOBO: It taps the radio's handle with one paw.

Granddad's note (front, existing desk note):
- OBJECT: "Moonlight Radio, 1080. She signs off at midnight, every night. The kitten in the yard never misses it."

Photograph (note, back):
- OBJECT (handwriting under the photo): "The yard, Oct. '78. Sleeps by the old portable every night. Nobody's cat."
- BOBO (surprised): The cat goes very still when it sees the photograph. Then it looks at you, as if asking how you found it.
- YOU: Same white patch over one eye. Same radio.

If the station is lost during this beat:
- BOBO: The cat flickers. It only stays while the station plays.

Naming (after greeting Bobo once and viewing the photograph):
- YOU: You should have a name. Nobody gave you one, did they?
- YOU: ...Bobo. Is that all right?
- BOBO: Bobo's tail curls around the radio's handle.
- YOU: That voice is on Granddad's tape. Let's hear the rest.

Action button (existing `chapter-action`): "Play the tape".

### 3. `storm` - The storm night

On "Play the tape" (the deck plays from the start of the Nov. 3 recording):
- OBJECT (rig label, narration area): "SELECTIVITY RIG. CH1: TAPE -> 1080. CH2: TONE -> 1090. If a set can't tell them apart, it isn't fixed."
- NARRATION: Rain on the tape. And that whistle again.

Nov. 3 sign-off, revealed by filter. Captions show masked words as "--" until the filter is narrow enough. Full text (NARROW):
- HOST: "It's coming down hard out there tonight. If you can hear the rain on your roof, count yourself lucky to have a roof."
- HOST: "Stay in. Stay warm. And before I go, I say it every night, so here it is -- good n--"

Filter reactions (once each, while the broadcast plays):
- WIDE: YOU: The whistle is drowning her out.
- MED: YOU: Better. I can almost hear her.
- NARROW: YOU: There. That's her.

Bobo while the host speaks (any filter):
- BOBO: Bobo leans in until its nose touches the speaker cloth.

At the cut (tape click, then rain and static):
- NARRATION: The voice stops mid-word. Only rain.
- YOU: The storm took the station off the air. Right before the good night.
- BOBO (surprised): Bobo doesn't move.

If the tape reached the cut while Task C is not passed (each time):
- YOU: Again. I missed the end.
(The tape rewinds and can be played again, as often as needed.)

Task C passed (any filter setting that keeps the voice and removes the whistle):
- YOU: The whistle is gone and she's still there.

Cassette case (opens in the existing note reader after the cut):
- OBJECT (front, label): "NOV 3 / NOV 4, 1978."
- OBJECT (back, note): "Nov. 4. The storm took the station off the air last night. Found the kitten by the radio this morning. Too late. Brought the radio home. It won't play. - W."
- YOU: It never heard the end.

Completion: Task C passed, the Nov. 3 recording reached the cut, and the cassette case back has been read.

### 4. `wait` - Stay tuned

The tape keeps running: rain fades to blank tape hiss. There is no on-screen timer, counter or progress bar during the companionship wait.

On entry:
- YOU: That's where it ends.
- OBJECT (rig, service position label): "SERVICE. Steady test tone in place of the tape. Set the detector by it, then trim the hiss."

Task D (detector time constant), at the analyzer, service position:
- YOU: The raw trace is all ripple. Granddad's note says the filter after it cleans that up. What matters is whether the shape survives.
- (Too large) YOU: The falling edges are cut into straight lines. That would smear her voice.
- (Too small) YOU: Clean shape, but the level is weak. The hiss will win.
- (Passed) YOU: That's the one. The shape holds and the level is good.

Task E (audio filter), after Task D:
- YOU: Now the hiss up high. Cut it, but not so far that she goes dull.
- (Too dull) YOU: She sounds like she's under a blanket.
- (Too much hiss) YOU: Still hissing.
- (Passed) YOU: Clear enough. The tape should sound like this.

After Task E the analyzer closes and the player returns to the radio. The companionship wait follows.

Bobo stays at the speaker (pose: waiting). Lines appear only from Bobo and the tape:
- If the player moves the dial away (timer pauses): BOBO: Bobo's ears turn toward the dial, then back to you.
- If the player opens the workshop view: BOBO: Bobo won't leave the speaker.
- After about 5 s of tuned listening: YOU: ...You think there's more?
- After about 9 s: NARRATION: Under the hiss, a click. The deck is recording again.

Completion: Tasks D and E passed, then about 12 s of accumulated tuned listening on 1080, power on. The timer starts only after both tasks have passed. The player is never told the number.

### 5. `farewell` - One more good night

The Nov. 4 sign-off plays through the receiver, rendered with the settings the player calibrated in `static`, `storm` and `wait` (no engineering operation in this beat):
- HOST: "Good evening. Or good morning, depending on where you are. This is Moonlight Radio, ten-eighty."
- HOST: "Last night the storm took us off the air before I could finish."
- HOST: "I kept thinking about whoever was still listening when we went quiet."
- HOST: "So if you waited up last night... if you're out there alone, curled up somewhere cold --"
- HOST: "this one is for you. Both nights' worth."
- HOST: "Good night. Sleep warm. I'll be here tomorrow."

Bobo during the broadcast:
- (at "curled up somewhere cold") BOBO: Bobo's ears lower.
- (at "Good night") BOBO: Bobo closes its eyes. Somewhere in the static, a purr.

After the broadcast:
- YOU: He recorded it the next night. By then your radio had gone quiet.
- NARRATION: Forty-eight years late. Right on time.
- YOU: She was talking to everyone. Tonight it's just for you.

Action button: "Stay with Bobo".

### 6. `ending` - A place to stay

On entry (tape hiss runs out; the station is silent):
- NARRATION: The tape runs out.
- YOU: You heard it. You can go, if you want.

Prompt: Switch the radio off. (If the player waits 20 s instead, the same lines play without switching off.)

On power off (the first time Bobo stays with the radio off; see section 3):
- NARRATION: The dial goes dark. Bobo is still there.
- BOBO (asleep): Bobo walks to the lamp, turns around twice, and curls up on Granddad's stool.
- YOU: Okay. You can stay. I'll leave the lamp on.

Final card: "Good night, Bobo."

Action button: "Play again".

### Optional extras (cut first if time is short)

- Dial end stickers: 600 "Low end drifts. Be patient. - W." / 1600 "Nothing up here worth staying up for."

## 7. Bobo expression mapping (existing assets)

Eight Bobo images exist in `src/game-preview/assets/bobo/` on `codex/game-prototype` (Chinese file names; the number suffix identifies them). No new art is needed.

| Suffix | Description | Use |
|---|---|---|
| -1 | quiet white ghost kitten | default idle |
| -2 | head tilted, listening | curious; reacting to the player |
| -3 | ear turned, listening | listening to any broadcast |
| -4 | waving paw, smiling | greeting, naming |
| -5 | surprised | photograph; the cut |
| -6 | curled up asleep | ending |
| -7 | waiting for a familiar voice | `wait` |
| -8 | translucent | fading in and out with the signal |

## 8. Writing rules for any later edits

- No line longer than about 25 words; no more than three lines on screen at once.
- Never state the backstory outright before the player finds the object that implies it.
- The host never mentions Bobo, a cat, the workshop or Granddad.
- Bobo must not hear the Nov. 4 sign-off before 2026 (see the rule in section 3).
- Before the ending, Bobo never appears while the radio is off or not receiving a station.
- Do not say AM radio is gone, and do not say the radio is picking up 1978 signals from the air.
- Every audio line has a caption (see `audio-cue-sheet.md`).

## 9. Picture-book illustrations (cutscene spec)

At most six original illustrations, a later batch (P2). The existing workshop and Bobo art stays as is. This section is a spec only; no art is produced by the receiver feature. The host is voice only and appears in no illustration. Backstory, dates and the recording source of Granddad's tape are unchanged (sections 2 and 3).

| # | Illustration | Beat where it appears | Caption key | File name convention |
|---|---|---|---|---|
| 1 | Salvage-yard kitten asleep beside the old portable radio | `listener`, after the photograph is viewed (the "nobody's cat" moment) | `cap.ill1` | `story-ill-1-yard-kitten` |
| 2 | The kitten listening to the good-night broadcast under the stars | `listener`, after naming, before "Play the tape" | `cap.ill2` | `story-ill-2-stars-listening` |
| 3 | Storm night, the kitten waiting by the radio | `storm`, on "Play the tape"; reused at the cut | `cap.ill3`, `cap.ill3.cut` | `story-ill-3-storm-waiting` |
| 4 | Morning after the rain, the kitten as a ghost by the radio | `storm`, after the cassette case back is read | `cap.ill4` | `story-ill-4-morning-ghost` |
| 5 | Granddad's recording workbench (may be an old photo in the notebook) | `wait`, with the record click at about 9 s of companionship wait, or as a notebook photo | `cap.ill5` | `story-ill-5-workbench` |
| 6 | Bobo sleeping safely in today's workshop | `ending`, on power off | `cap.ill6` | `story-ill-6-home` |

Rules:

- **Storm cut-off:** no extra illustration. Illustration 3 stays on screen; at the cut the director plays `sfx.tape.click`, dims the lighting (CSS only) and switches the caption to `cap.ill3.cut` ("The voice stops mid-word. Only rain."). No new art, no animation beyond the lighting change.
- Illustrations never block a task; they appear between interactions and can be skipped with one key press. Every one has a caption; with `prefers-reduced-motion` they cut instead of fading.
- `farewell` shows no illustration: the player is listening to the good night at the radio.
- Illustration 6 pairs with the existing Bobo asleep pose (-6); it does not replace the interactive ending.
- If time is short, cut order: 5 first (notebook photo only), then 2, then 4.
