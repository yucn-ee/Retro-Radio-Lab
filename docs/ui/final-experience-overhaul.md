# Final player experience overhaul

Baseline: `integration/rrl-release-candidate` / `0e3c6e747734e4685183cbae57fba8350b07af37`.
Implementation branch: `codex/final-experience-overhaul`. Date: 2026-12-02.

This is the developer-authorized narrative/audio revision in integration contract §0g. It does
not change the Receiver Core algorithms, Task Monitor, numerical pass thresholds, dial mapping,
eleven engineering lessons, artwork, or the two-device asset layout. No new task, dependency,
generated illustration or voice recording was added.

## Playable sequence

1. The first prologue interaction starts session BGM. The desk notebook immediately exposes the
   repair record and 1080 kHz clue. The personal photograph remains locked until Listener.
2. B still requires fresh, confirmed real measurements. Meet Bobo, read the photograph, see ill1,
   then hear the full actual nightly signoff in ill2. Continue waits for the playing buffer to end;
   explicit Skip and unavailable-recording text fallback remain available.
3. Granddad's Nov.3 tape is introduced in plain language. Its historical interruption unlocks the
   cassette back and The Morning After independently of C. The Storm reader can be hidden and
   reopened without completing it; skipping it cannot cause a late cut to reopen it.
4. Continue after The Morning After starts a new C measurement epoch. C is still a real gate:
   select bandwidth, listen to the received voice, read interference/voice-preservation feedback,
   then Continue. The historical tape need not be replayed to prove C.
5. D and E retain Begin calibration, sequential control unlocks, fresh confirmation renders,
   Broadcast Safety Check, invalidation/recheck and explicit Continue. The E chart opens on
   measured audio spectra; COMPARE adds the labelled analytic response.
6. Companionship has no countdown. Grandpa's Recording explains the second radio and why he kept
   Nov.4. Each of its six passages is manually advanced. Nov.4 still uses the existing calibrated
   broadcast pre-render with the unchanged private master.
7. At broadcast end (or accepted transcript fallback), session music becomes quiet and the visible
   clock leaves 1.8 seconds of silence. Continue reads the player's goodnight; the next Continue
   asks for radio power-off. Only that player action opens Home. Its four passages are manually
   advanced; the same BGM source resumes. Idle time no longer dismisses these lines.

## Audio ownership and mix

One receiver/program Web Audio output remains shared. Music and weather have independent,
cancellable owners; SFX retain their per-effect slots. Session IDs and abort signals discard
obsolete results. Radio off stops reception, spoken program and rain; it intentionally retains
session music. Restart and pagehide stop all owners. Illustration completion does not restart BGM.

| Track/output | Base linear gain | During actual spoken playback |
| --- | ---: | ---: |
| Forget Me Not BGM | 0.14 | ×0.18 = 0.0252 |
| Storm rain | 0.18 | ×0.16 = 0.0288 |
| Nov.3 / Station ID / nightly / Nov.4 | 1 × player volume | Single program slot |
| Thunder | 0.30 | ×0.35 = 0.105 |
| Page turn | 0.65 | ×0.35 = 0.2275 |
| Bobo arrival | 0.35 | ×0.35 = 0.1225 |
| Player-triggered meow | 0.25 | ×0.35 = 0.0875; 1.5 s cooldown |
| Instrument button | 0.50 | ×0.35 = 0.175 |
| Live measurement-loop playback | 0.16 × player volume | Quiet while program owns output |
| Idle/reading measurement loop | 0 | Quiet after 1.4 s idle, immediately on reading |

Music/weather use the existing one-second gain fade. Rain belongs only to the historical Storm
tape stage, then fades out; repeated snapshot updates cannot restart its fade. The final quiet
reading interval mutes, rather than destroys, the session music source. Existing receiver playback
gain ramps are used for quieting. No measured sample array or noise model is changed to quiet it.

The same private, previously verified media and captions are reused: no FFmpeg regeneration,
recording edit, subtitle transcription, source/licence change or upload in this revision. The
Nov.4 rendered buffer is about 22.56 seconds including its existing pipeline padding. This is not
a new 35-second stand-in or a direct clean-master playback.

## Calibration listening and evidence

`src/game-host/media-reception.ts` composes existing synthesis, RF, detector and LPF exports for a
playback-only six-second excerpt of the supplied Station ID. A single AM input, adjacent station,
deterministic noise/hiss seeds and fixed multiplier **1.5** are shared. Both outputs receive the
same short edge fades and player volume. There is no per-output normalization. Invalid/clipped
output is reported unavailable; it is not silently normalized or treated as a successful task.

- C/D Before uses settings captured when that task starts; Current uses the live settings.
- E Before is the same post-detector/hiss input immediately before LPF; Current is its actual LPF
  output. This isolates that control without making a synthetic difference.
- Bandwidth commits in C request a new current audition. D/E offer explicit Listen controls.
  A first genuine PASS also requests a current audition. Playback completion releases the UI's
  Continue hold. Missing playback also releases that presentation hold, never a task gate.
- Changing settings, power, replay or a new audio owner cancels obsolete audition results.
- These voice buffers are never submitted to Task Monitor or used as CRT measurement evidence.
  Service measurements remain the official calibrated test signal and Broadcast Safety Check.

Visible criteria come from the current publication and public thresholds: Adjacent interference /
Voice preservation (C), Envelope tracking / Recovered signal level / Broadcast Safety Check (D),
Hiss reduction / Voice preservation / Broadcast Safety Check (E). Stale readings cannot generate
fresh advice. Full diagnostics remain in developer mode. The analytic filter response is explicitly
described as attenuation, not a curve that the measured signal should match.

## Notebook and reading layout

The outer book has a stable viewport-bounded height. Desktop leaves scroll internally; compact
single-page reading has one content scroller. Page turns preserve outgoing scroll and use existing
3D/fade timing. Backdrop, Escape, Back and compact tab departure release the reader lifecycle once.
Responsive relocation of an open book is not a close event. Personal photo availability is separate
from the basic repair record. The eleven page IDs, content, KaTeX and reference links are unchanged.

Task feedback and listening controls use the existing reading area, with Continue alongside on
desktop. The extra Analyzer name is hidden; instrument paint, hit areas and device coordinates
are unchanged. The compact layout retains its existing tabs and vertical reading flow.

## Verification

Normal production walks completed Prologue → Home → replay at 1366×768, 1920×1080 and 390×844
using real B–E. There were no recorded runtime/console errors. The 1366 run also played all three
Before auditions to natural end, changed C through WIDE/NARROW/MED, power-cycled Storm and the
final broadcast, and detuned/retuned final playback without restarting it. The mobile walk used
Chromium touch input and keyboard controls, not a physical handset. Its retained compact layout
scrolls vertically to reach the reading/listening controls; it has no horizontal overflow.

Each normal run observed one session BGM instance, one shared live AudioContext, both real notebook
page-turn effects and the full nightly DSP buffer ending naturally. BGM gain observations include
0.14 → 0.025 during speech → 0 for final quiet reading → 0.14 in Home, without another music instance.
Station ID output was 8.715917 s; nightly output 17.911 s; Nov.4 output 22.560813 s. Nov.4 render
time across those runs/power recovery was 0.98–2.03 s on this Chromium 156 machine; this is not a
claim about Windows performance or subjective sound quality.

| Gate | Observed actual PASS metrics at 1080/MED, RC 200 µs, LPF 2000 Hz |
| --- | --- |
| B | 1 kHz level loss 0 dB; fidelity delta 0 dB |
| C | Interference rejection 49.0969 dB; 1700 Hz fidelity −0.4870 dB |
| D | Tracking error 0.01649; recovered level ratio 0.78470; broadcast error 0.01978 / ratio 0.73672 |
| E | Hiss reduction 27.2766 dB; voice loss 0.000062 / 0.30348 dB; broadcast error 0.01736 / ratio 0.73672 |

The first browser attempt exposed a test timing assumption: a 700 ms sleep did not always mean a
page turn had committed under concurrent CPU load. The check now waits for the visible page ID
and still requires both actual sound events and equal outer book heights. Power checks allow the
short physical click/page effect to finish while requiring weather/program cleanup and preserving
only session music. Missing nightly audio exposed a real fallback overflow: the supplied subtitle
segments now become separate manually advanced pages instead of one overlong paragraph.

After that fix, 1920×1080 and 390×844 missing-media runs also reached Home/replay: nightly voice, Nov.3,
Nov.4, BGM, rain and SFX requests were blocked in Chromium. The existing captions were read,
the historical cut used its existing fallback, and Nov.4 finished via the transcript. A real
14-second hidden tab did not advance companionship. Changing RC to an invalid value disabled
Continue; restoring it required fresh real results. No missing-asset path manufactured PASS.

Final commands: `npm run typecheck` passed; `npm test` passed 981 tests with 1 existing optional
test skipped (80 passed files, 1 skipped); `npm run build` passed. No extra mutant/property suite
was added. The existing story model was adapted to the authorized narrative order.

See the accompanying development-log entry for final command totals and browser runs. The
browser procedure is `scripts/qa/final-experience.mjs`, against a production preview with private
media installed and Chromium CDP on port 9235. It uses mouse/touch/key input, actual OfflineAudioContext
renders, actual AudioBufferSourceNode and HTMLAudio playback events. It never injects PASS, writes
story state or fast-forwards the story clock.

Private reports/screenshots are kept outside tracked files (`/workspace/work/rrl-overhaul-qa`). They
contain rendered licensed media and are not part of the pushed code. Automated checks establish
playback lifecycle, gains, data paths and interaction; they cannot establish subjective intelligibility,
mix comfort or emotional pacing. Those require the developer's speakers/headphones and real phone.

## Safe Windows private review

Stop the existing development server, then run this in the existing private review repository.
It creates a separate worktree and copies the existing private runtime directories; the previous
working folder, captions, cropped Nov.3 file and build are left intact. It does not clean, reset,
push, download new media, alter execution policy or regenerate captions/audio.

```powershell
$ErrorActionPreference = 'Stop'
$source = (git rev-parse --show-toplevel).Trim()
if ($LASTEXITCODE -ne 0) { throw 'Run this inside your existing RRL review repository.' }
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$target = Join-Path (Split-Path $source -Parent) "RRL-Experience-Review-$stamp"
$runtime = @('src\game-host\assets', 'src\storybook\assets\art', 'src\storybook\assets\audio')
foreach ($relative in $runtime) {
    if (!(Test-Path (Join-Path $source $relative))) { throw "Missing existing private media: $relative" }
}
git fetch origin codex/final-experience-overhaul
if ($LASTEXITCODE -ne 0) { throw 'Fetch failed.' }
git worktree add -b "private-review-$stamp" $target origin/codex/final-experience-overhaul
if ($LASTEXITCODE -ne 0) { throw 'Worktree creation failed.' }
foreach ($relative in $runtime) {
    $from = Join-Path $source $relative
    $to = Join-Path $target $relative
    New-Item -ItemType Directory -Force $to | Out-Null
    Copy-Item -Path (Join-Path $from '*') -Destination $to -Recurse -Force
    foreach ($file in Get-ChildItem $from -File -Recurse) {
        $copied = Join-Path $to $file.FullName.Substring($from.Length + 1)
        if ((Get-FileHash $file.FullName -Algorithm SHA256).Hash -ne
            (Get-FileHash $copied -Algorithm SHA256).Hash) { throw "Copy verification failed: $copied" }
    }
}
Set-Location $target
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
Write-Host 'Open http://localhost:4173/game.html after Vite starts. Ctrl+C stops it.'
npm.cmd exec -- vite preview --host 127.0.0.1 --port 4173 --strictPort
```

Return to the original folder to run the old version. No original media or old build was modified.
For the new version, review: full nightly signoff; quieter Nov.3 against rain; WIDE/MED/NARROW on
the same speech; D/E Before versus Current at unchanged volume; idle quieting; final pause and
each manual goodnight/Home line. Confirm these by human listening; all media distribution rights
remain unconfirmed until the developer resolves the original source records.
