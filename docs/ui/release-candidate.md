# Release candidate: formal media integration

**Status: BLOCKED — formal media package not available. This is not a media-integrated or accepted release.**

Base: `integration/rrl-final-gameplay` at `c58b29cab3fce6757d6feeee21f94e3b7c2ab212`.
Working branch: `integration/rrl-release-candidate`. Gameplay, DSP, thresholds, story rules,
art and audio are unchanged. No main merge or deployment.

## Evidence of missing inputs

The current user request refers to supplied media packages, but contains no new attachment
or file pointer. Checked the local attachments/shared/library folders and the existing
checkouts; fetched all remote branch heads and enumerated every image, audio and ZIP path
in their trees. None contains the six formal story paintings, four formal voice masters,
Forget Me Not, or six edited OGG effects. The only uploaded ZIP currently accessible is
`RRL-service-bench-art.zip`, the earlier instrument/workshop artwork package. The only
tracked audio is the old `public/test-audio/speech-test.wav` and its historical SOURCE.md.
It is a test asset, not any of the four new recordings.

The requested new README, manifest and SOURCE records are also unavailable. The existing
`audio-cue-sheet.md` is a historical design/placeholder script, not the new pack manifest,
transcript, licence or timing source. No outside search, replacement art, generated audio,
invented transcript, cue time or attribution was used.

## Required material inventory

All rows below are **missing / not integrated**. Logical names are from the request or
existing slots; they do not prescribe renaming an unavailable incoming package.

| Material | Existing destination or binding | What must be checked on receipt |
|---|---|---|
| The First Encounter | `src/storybook/assets/art/story-ill-1-yard-kitten.{webp,png,jpg}` | dimensions, ratio, full composition, source |
| The Listener | `src/storybook/assets/art/story-ill-2-stars-listening.{webp,png,jpg}` | same |
| The Storm | `src/storybook/assets/art/story-ill-3-storm-waiting.{webp,png,jpg}` | same; preserve return/reopen lifecycle |
| The Morning After | `src/storybook/assets/art/story-ill-4-morning-ghost.{webp,png,jpg}` | same |
| Grandpa's Recording | `src/storybook/assets/art/story-ill-5-workbench.{webp,png,jpg}` | same |
| Home | `src/storybook/assets/art/story-ill-6-home.{webp,png,jpg}` | same |
| Station ID master | official receiver-rendered radio cue; new input binding pending | exact transcript, duration, source/licence; never clean playback as reception |
| Nightly signoff master | listener/ill2 radio cue; binding pending | exact transcript, duration, source/licence and DSP source classification |
| Nov.3 original master | retain original; existing runtime slots are `src/storybook/assets/audio/vo-nov3-signoff-{1,2}.ogg` | actual words, author cut point, original hash, derivative manifest; never use the placeholder 20 s as a blind edit |
| Nov.4 original master | `src/receiver/assets/vo-nov4-signoff.{ogg,wav}` input-only slot | exact duration/transcript; decoded/pre-filtered input to calibrated DSP, never clean playback |
| Forget Me Not | existing runtime slot `src/storybook/assets/audio/music-storybook.ogg` | exact recording/version, rights, attribution, loop and README gain |
| Rain loop | existing `src/storybook/assets/audio/amb-rain-loop.ogg` | loop seam, README gain/source |
| Thunder | new effect binding pending | README trigger/gain/source |
| Page turn | existing `playPageTurnSound` interface; audio binding pending | README gain/source; one cue per actual page turn |
| Bobo appearance | first formal appearance cue binding pending | README gain/source; once per session |
| Meow | player Bobo interaction cue binding pending | README gain/source and cooldown |
| Instrument button | physical instrument action cue binding pending | README gain/source; not narrative buttons |

Also required: the pack README(s), manifest(s), SOURCE/licence/attribution records and any
supplied transcripts/cue markers. Knob and tape mechanical sounds are optional per the
request; omit them if not supplied rather than finding a substitute.

## Duration and signal-path audit

- `renderFinalBroadcast` uses the actual `message.length` and reports its actual sample
  count. The 35 s figure is an earlier benchmark, not a forced runtime length. The
  developer's approximate 22 s Nov.4 recording need not be stretched or padded to 35 s.
  Its actual duration cannot be measured until the file arrives.
- The existing Nov.4 input slot already calls `loadSpeechClip` / `renderSpeechPrefilter`
  and then the official calibrated prerender through shared audio ownership. Its master
  is not in the clean HTMLAudio asset table.
- Station ID and nightly voice integration still needs actual masters and current-state
  receiver-rendered cue binding. The old public station-ID builder uses M1 test speech;
  it must not be relabelled as a newly supplied formal voice or bypassed with clean audio.
- Nov.3 is a recorded tape asset in the existing cue/source contract. Preserve that source
  distinction. Choose the actual interruption from its content/manifest, keep the master,
  and emit the existing cut marker for the correct run. The 20 s missing-cue fallback is
  not evidence of a correct cut location in a real recording.
- Subtitles in `src/storybook/scenes.ts` and `src/game-host/objects.ts` are still placeholder
  scripts. They must be reconciled with the provided recordings, not silently assumed exact.

## Gain status

No formal per-track gain has been assigned. The pack's initial-gain instructions are absent.
These are **existing baseline mixer defaults only**, not new pack recommendations:

| Existing generic slot | Linear gain | Relative gain in dB | Scope |
|---|---:|---:|---|
| storybook music | 0.26 | -11.70 | baseline playback mix |
| rain | 0.32 | -9.90 | baseline playback mix |
| old generic effect/tape slot | 0.60 | -4.44 | baseline only; not assigned to the six new effects |
| program voice base | 1.00 | 0 | multiplied by receiver playback volume |
| Nov.4 detuning | existing -18 dB | -18 | retain the formal detuning contract |

These are playback multipliers, not measured dBFS/LUFS or source loudness. Formal music,
station ID, nightly, Nov.3, Nov.4, thunder, page turn, appearance, meow, button and rain gains
all remain pending manifest/readme review and developer listening. Broadcast ducking of
music/effects and the new one-shot/cooldown bindings are not implemented in this preflight.

## Licensing and manual acceptance

For every supplied image, voice, BGM and effect, retain original filenames/hashes and the
actual author/source/licence records. Confirm redistribution/edit/derivative permissions
and required credit text. No licence or creator can be inferred from “Forget Me Not” or a
filename. No rights or human-listening approval is claimed here.

Once files are available, developer listening must assess voice intelligibility after DSP,
Nov.3's content-accurate cut, full Nov.4 ending and fade, BGM/rain/effect balance and ducking,
loop seams, effect cooldown and power/replay silence, including a physical mobile browser.

## Verification boundary

Baseline verification was actually run on this unchanged gameplay tree: typecheck passed;
full tests 973 passed and 1 existing opt-in test skipped; production build passed (152 modules).
These results do not validate missing formal media. The requested formal-media browser walks at 1366x768, 1920x1080 and
390x844, image decode/framing checks, new source attribution, per-track gains, timing,
subtitles and real-audio listening remain **not performed / blocked**. Previous MVP browser
acceptance in `final-gameplay-integration.md` is historical baseline evidence only.
