# Milestone 1 Listening Log

This template records the qualitative speech listening test for Task 13.2
(Requirements 9.10, 9.12 and 9.14). Copy the session section for each test.
Leave all observation fields blank until listening has actually been performed.

The scaled simulation uses a 0–2000 Hz baseband bandwidth. Speech is deliberately
band-limited (including the 1700 Hz speech-preparation low-pass filter), so muffled,
telephone-like speech is a known consequence of this frequency plan. This is a
qualitative intelligibility check, not a substitute for the quantitative SINAD,
NRE, THD, ACR or DIR measurements, and does not change their acceptance thresholds.

## Session

| Test details | Recorded value |
| --- | --- |
| Test date | |
| Browser and version | |
| Live `audioContext.sampleRate` (Hz, read from the actual context) | |
| Audio output device | |
| Test audio source (creator, recording/tool or source URL; licence/source record) | |

Listen to each playback separately, with Station B's 1400 Hz interfering tone
present in the demodulation tests. The reference is band-limited audio, not
receiver-demodulated output; it must never be mixed into demodulated playback.
For intelligibility, enter yes or no only after listening. Record muffling,
whistling, test-tone leakage and clicks/pops separately for each playback.

| Playback | Speech intelligible (yes/no) | Muffling | Whistling | Test-tone leakage | Clicks / pops | Other notes |
| --- | --- | --- | --- | --- | --- | --- |
| Reference (band-limited, not demodulated) | | | | | | |
| Demodulated, tuned to A (8000 Hz) | | | | | | |
| Demodulated, tuned to B (16000 Hz) | | | | | | |

## Session 2026-11-23 (Tasks 13.3 and 13.4)

Recorded from the developer's listening report. Fields the developer did not report are marked "Not provided"; nothing was inferred.

| Test details | Recorded value |
| --- | --- |
| Test date | 2026-11-23 |
| Browser and version | Chrome 157, Windows |
| Live `audioContext.sampleRate` (Hz, read from the actual context) | Not provided |
| Audio output device | Not provided |
| Test audio source (creator, recording/tool or source URL; licence/source record) | Synthetic speech, Piper TTS 1.2.0, voice `en_US-ljspeech-medium` (trained from scratch on LJ Speech, public domain); file `public/test-audio/speech-test.wav`, PCM 16-bit mono 22050 Hz, 4.8466 s, SHA-256 DD8D281052EFCB9ECFDF8C9DB0669C8DDEE4FF94C73E5EF97EF5180C98F7B635; source record `public/test-audio/SOURCE.md` |

Text: "This is a test of the AM receiver. One, two, three, four, five." Station B's 1400 Hz interfering tone was present in the demodulation tests.

| Playback | Speech intelligible (yes/no) | Muffling | Whistling | Test-tone leakage | Clicks / pops | Other notes |
| --- | --- | --- | --- | --- | --- | --- |
| Reference (band-limited, not demodulated) | Not provided (played normally) | Not provided | Not provided | Not applicable (no receiver) | Not provided | Played normally; no load or playback error |
| Demodulated, tuned to A (8000 Hz) | Yes (the full English sentence) | Slightly muffled, otherwise normal | None | None observed | None | Muffling matches the design: 1700 Hz speech low-pass within the 0-2000 Hz scaled baseband |
| Demodulated, tuned to B (16000 Hz) | Not applicable (Station B carries the 1400 Hz tone, not speech) | Not provided | Not provided | Not provided | Not provided | Played normally |

Overall subjective listening result: PASS (developer). All three buttons worked; no clip load or playback errors.

This is a qualitative, subjective listening check. It does not replace the quantitative SINAD, NRE, THD, ACR or DIR measurements in `docs/m1-report-2026-11-23.json` and does not change their thresholds.