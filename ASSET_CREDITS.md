# Asset credits and third-party notices

The root MIT license covers project-owned software and associated documentation. Media assets, fonts and third-party dependencies are excluded from that grant and retain their respective terms. This file records provenance and applicable notices; it does not grant additional rights in third-party assets.

## Music

| Work | Creator | Original source | License and status |
| --- | --- | --- | --- |
| Forget Me Not (F major, looped) | Kistol | [OpenGameArt](https://opengameart.org/content/forget-me-not) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). **Confirmed.** Runtime: `music-storybook.ogg`. |

Suggested credit: *Forget Me Not* by Kistol, via OpenGameArt (CC0 1.0).

Verification: the developer confirmed the official source page and the CC0 licence. The developer compared SHA-256 of the downloaded original `forget_me_not_in_f_major_looped.ogg` and the runtime `music-storybook.ogg`; the two files are identical (unmodified): `2B9B9FC512C34D52B999ED1FD7E01F960F830F3DEFC5D2241F6E02F8BE81EF77`.

## Sound effects

| Runtime file | Original file | Creator and source | License / status |
| --- | --- | --- | --- |
| `amb-rain-loop.ogg`, `sfx-thunder.ogg` | `rainandthunder.wav` | FlatHill, [Rain and Thunder 4](https://freesound.org/s/237729/) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/); two edited derivatives |
| `sfx-page-turn.ogg` | `bookflipping.wav` | InspectorJ, [Book, Flipping Through Pages, A.wav](https://freesound.org/s/416179/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); credit required |
| `sfx-bobo-meow.ogg` | `catmeowing.mp3` | lextrack, [Cat Meowing](https://freesound.org/people/lextrack/sounds/333916/) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/); **source confirmed** by the developer; edited derivative |
| `sfx-bobo-appear.ogg` | `whooshsoft.wav` | junggle (JaZzy JunGgle), [whoosh.soft.wav](https://freesound.org/s/73263/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/); credit required |
| `sfx-button.ogg` | `button.wav` | Joao_Janz, [Heater Fan Snap Button 1_8](https://freesound.org/s/477631/) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/); source-page screenshot supplied by the developer |

Meow verification: the developer confirmed that the download source is *Cat Meowing* by lextrack (Freesound 333916, CC0), whose original is an MP3 of 1.372 s. This replaces an earlier, incorrect source entry (a different Freesound OGG listing). The runtime `sfx-bobo-meow.ogg` is an edited derivative made from it: the SFX handoff record gives 0.095–1.34 s, 25/70 ms fades, +7.82 dB gain and Ogg conversion (48 kHz stereo, 1.245 s). Because it was edited and converted, its hash is not expected to match the original, and no such claim is made.

The developer supplied the five original source URLs. Effects were edited for the game (trimming, fades, gain and Ogg conversion as applicable; rain loop construction). Preserve individual edit records from the original SFX handoff manifest.

Required attribution for the CC BY effects (retain in repository and provide accessible credits for the game and video where used):

> Book, Flipping Through Pages, A.wav by InspectorJ (www.jshaw.co.uk), from [Freesound](https://freesound.org/s/416179/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Edited for Retro Radio Lab as a page-turn effect.

> whoosh.soft.wav by junggle (JaZzy JunGgle, https://jazzy.junggle.net), from [Freesound](https://freesound.org/s/73263/), licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Edited for Retro Radio Lab as Bobo's appearance effect.

## Radio voice recordings

English radio-announcer dialogue was generated with ElevenLabs Text to Speech. Four replacement recordings were supplied by the developer on December 3, 2026 (Taiwan time). The original free-plan recordings are not intended for the public release. The new files are intended to replace them.

| Broadcast | Replacement source | Runtime / source file |
| --- | --- | --- |
| Station ID | `04(1).mp3` | `vo-station-id.mp3` |
| Nightly signoff | `03(1).mp3` | `vo-nightly-signoff.mp3` |
| November 3 | `02(1).mp3` | `vo-nov3-signoff-master.mp3`, edited `vo-nov3-signoff.ogg` |
| November 4 | `01(1).mp3` | `vo-nov4-signoff-master.mp3` |

The November 3 tape is an edited excerpt. The final November 4 recording is used as an input to the receiver simulation. `media-captions.json` holds recording-derived captions.

ElevenLabs permits commercial use of eligible paid-plan output subject to its terms, prohibited use policy and any applicable feature or voice-specific terms. The audio is not offered under the project's MIT license. No voice models or account credentials are distributed.

- [ElevenLabs Terms of Service](https://elevenlabs.io/terms-of-use)
- [Publication and commercial-use guidance](https://elevenlabs.io/docs/help-center/legal/can-i-publish-the-content-i-generate-on-the-platform)
- [Rights after subscription ends](https://elevenlabs.io/docs/help-center/account/general/what-happens-to-my-content-after-my-subscription-ends)

**Installation (done):** the developer ran the local install script. All six package files matched their manifest SHA-256 (`hashOK=True`) and the installed copies match the package (`sameAsPkg=True`). The previous free-plan recordings were backed up outside the repository and are not part of any release.

**Plan and model evidence (supplied by the developer, kept private):** a screenshot of an active ElevenLabs Starter monthly paid plan (next billing date 2027-01-03), and a generation history dated 2026-12-03 using the Eleven v4 model. Per the developer, Eleven v4 has been generally available since 2026-09-28 and the official model documentation does not mark it Beta. Applicable terms: [Terms of Service](https://elevenlabs.io/terms-of-use), [Creative terms](https://elevenlabs.io/creative-terms), [Models overview](https://elevenlabs.io/docs/overview/models). The recordings are released only as RRL game assets, not under the MIT license.

**Release confirmation (developer, CONFIRMED):**

1. All four official recordings were regenerated after the paid Starter subscription was activated.
2. The announcer voice ("bobo") was created with ElevenLabs Voice Design as a fictional radio host. It does not clone any real person's voice.
3. The recordings use the Eleven v4 model.
4. The recordings and their captions may be distributed as RRL runtime game assets. They are separate from, and not covered by, the MIT-licensed source code.

Published runtime files: `vo-station-id.mp3`, `vo-nightly-signoff.mp3`, `vo-nov4-signoff-master.mp3` (the Nov. 4 receiver input; it is only ever played through the receiver simulation), `vo-nov3-signoff.ogg` (edited Nov. 3 tape) and `media-captions.json`. Not published: the Nov. 3 source master under `src/game-host/assets/source/masters/`, receipts, generation records, private manifests, the earlier free-plan recordings and their backups.

Captions are draft timing aligned to the recordings, and Station ID captions are not yet written; that broadcast plays without subtitles. Keep receipts and generation records private.

## Artwork

The developer confirms that all project artwork was generated by the developer using ChatGPT image generation, with developer-directed revisions. The developer directed the visual style, composition, color palette and character consistency. Any externally supplied reference material must also be cleared if applicable. OpenAI's terms govern generated outputs: https://openai.com/policies/terms-of-use/. No blanket claim of exclusive copyright or third-party rights clearance is made here.

Artwork groups covered by the developer’s provenance confirmation:

- Six story illustrations: `story-ill-1-yard-kitten.jpg`, `story-ill-2-stars-listening.jpg`, `story-ill-3-storm-waiting.jpg`, `story-ill-4-morning-ghost.jpg`, `story-ill-5-workbench.jpg`, `story-ill-6-home.jpg`.
- Radio, tuning components, workshop artwork and interface layers: `src/game-preview/assets/v2/`.
- Bobo poses and optimized derivatives: `src/game-preview/assets/bobo/`.
- Analyzer and service bench artwork: `src/game-preview/assets/service-bench/`.
- Earlier images and textures in `src/game-preview/` (including `bobo-1978.webp`, `bobo-spirit.webp`, `speaker-cloth.webp`, `surface-grain.webp`, `walnut.webp`, `workshop.webp`). Review tracked history for unrelated or uncleared content before making the repository public.

## Fonts

The repository includes `caveat-latin.woff2` and `nunito-latin.woff2`. Their upstream families are distributed under SIL Open Font License 1.1:

- [Caveat — upstream OFL](https://github.com/google/fonts/blob/main/ofl/caveat/OFL.txt)
- [Nunito — upstream OFL](https://github.com/google/fonts/blob/main/ofl/nunito/OFL.txt)

Upstream notices are supplied in `licenses/OFL-caveat.txt` ("Copyright 2014 The Caveat Project Authors") and `licenses/OFL-nunito.txt` ("Copyright 2014 The Nunito Project Authors"), both SIL OFL 1.1; the Pages workflow copies them into the deployed site. Still to confirm: that the bundled `.woff2` subsets come from these upstream families (the font files' embedded name/version tables were not inspected). Do not relicense the fonts under MIT.

## Test material and dependencies

`public/test-audio/speech-test.wav`: synthesized using Piper TTS and the en_US-ljspeech-medium model trained on LJ Speech. See the existing [test audio provenance record](public/test-audio/SOURCE.md) for production details and its licensing basis. No model weights or Piper executable are bundled.

**KaTeX** (MIT License, Copyright (c) 2013-2020 Khan Academy and other contributors) renders the notebook formulas. Only its JavaScript is bundled (MathML output, no KaTeX fonts or CSS); the Pages workflow ships its license as `licenses/KaTeX-LICENSE.txt`.

The project uses TypeScript, Vite, Vitest, fast-check and KaTeX. See `package.json` and `package-lock.json` for exact dependency versions; these and their transitive dependencies remain subject to their respective licenses. Retain applicable copyright notices and license texts for distributed code and fonts, including KaTeX assets in the deployed build. Verify notices against installed package files before release.

## Publication status (release preparation)

This table mirrors the `.gitignore` allow-list. "Public" means the file may be tracked in Git and deployed. All runtime media is now confirmed; only private records stay out.

| File(s) | Status | Reason |
| --- | --- | --- |
| `src/storybook/assets/art/story-ill-1…6-*.jpg` | Public | Developer-confirmed ChatGPT artwork (external reference inputs: review if applicable) |
| `src/game-preview/assets/` (v2, bobo, service-bench), other `src/game-preview` images | Public (already tracked) | Developer-confirmed ChatGPT artwork. Runtime workshop background is `v2/workshop_bg3.png`; `workshop_bg.png` and `workshop_bg2.png` are no longer used |
| `amb-rain-loop.ogg`, `sfx-thunder.ogg`, `sfx-button.ogg` | Public | CC0 1.0 |
| `sfx-page-turn.ogg`, `sfx-bobo-appear.ogg` | Public | CC BY 4.0, attribution above |
| `caveat-latin.woff2`, `nunito-latin.woff2` | Public (already tracked) | SIL OFL 1.1, notices in `licenses/` |
| `public/test-audio/speech-test.wav`, `public/test-audio/SOURCE.md` | Public (already tracked, commit `bdd72a5`) | Piper TTS, en_US-ljspeech-medium (LJ Speech, public domain); see SOURCE.md |
| `music-storybook.ogg` | Public | CC0 1.0; identical to the original download (SHA-256 verified) |
| `sfx-bobo-meow.ogg` | Public | CC0 1.0; source confirmed (lextrack, Freesound 333916); edited derivative |
| `src/game-host/assets/voice/vo-station-id.mp3`, `vo-nightly-signoff.mp3`, `vo-nov4-signoff-master.mp3`; `src/storybook/assets/audio/vo-nov3-signoff.ogg`; `src/game-host/assets/media-captions.json` | Public | ElevenLabs paid Starter plan, Eleven v4, Voice Design fictional voice, generated after subscribing (developer confirmed); RRL game assets, not MIT |
| `src/game-host/assets/source/` (including the Nov. 3 master), free-plan recordings, backups, receipts, packages | Never public | Private provenance records, local reports, original masters and purchase evidence |

The Pages workflow copies `LICENSE`, this file and `licenses/` into the deployed site so the attributions and font notices are available with the game.

## Release checklist

- [x] Record all five original SFX source URLs and license information; include both CC BY credits.
- [x] Confirm exact BGM download (SHA-256 identical) and the meow source (lextrack, Freesound 333916, CC0).
- [x] Record developer confirmation of ChatGPT-generated artwork and textures.
- [ ] Review rights to any external reference inputs, if applicable.
- [x] Integrate replacement voice files (developer-run install script: all hashes matched, free-plan backup kept private).
- [x] Record the ElevenLabs paid plan (Starter, monthly) and the Eleven v4 generation history (evidence kept private).
- [x] Confirm all four recordings were generated after subscribing, and that the voice is a Voice Design fictional voice; voice files and captions allowed in Git.
- [ ] Write Station ID captions.
- [ ] Verify bundled font provenance and include font and dependency notices with the deployed build.
- [ ] Approve the project code license and confirm ownership of all contributions.
- [ ] Ensure the public repository contains all cleared runtime files, and the deployed game/video carry required attribution.
- [x] Developer history search (all remote branches and tags fetched, not shallow): audio and media paths appear only in `bdd72a5` (speech-test.wav and its source record); the listed API-key and private-key patterns had no match. This is a targeted search, not a complete security audit.
