# Speech test clip: source and licence

File: `speech-test.wav` (test material for the M1 speech listening test only; no story content).

## Content

- Text: "This is a test of the AM receiver. One, two, three, four, five."
- Voice: neutral US English female synthetic voice (no personal recording).

## Production

- Produced: 2026-11-23, on the developer's Windows machine, by Kiro at the developer's request.
- Tool: Piper TTS, Windows build `piper_windows_amd64.zip` from release 2023.11.14-2 of `rhasspy/piper` (`piper.exe --version` reports 1.2.0). Engine licence: MIT (the original rhasspy/piper repository). The engine licence covers the software, not its output.
- Command: the text was piped to `piper.exe --model en_US-ljspeech-medium.onnx --output_file speech-test.wav` with default settings (no length_scale change, no post-processing).
- Voice model: `en_US-ljspeech-medium` from Hugging Face `rhasspy/piper-voices`, path `en/en_US/ljspeech/medium/` (downloaded from `resolve/main` on 2026-11-23; repository commit for these files "Add cori, kristin, ljspeech, claude", bae641d).
  - `en_US-ljspeech-medium.onnx`: 63531379 bytes, SHA-256 6F52A751E2349ABE7A76735EB09DC1875298C77EA2342FFD2FEF79FF81B87F22
  - `en_US-ljspeech-medium.onnx.json`: 4972 bytes, SHA-256 141D612CC0A95ED7EFC1CA936B845C2364967F2E9217C5DBFCF69FC4D6C65860
  - `MODEL_CARD`: 517 bytes, SHA-256 FBEE1529C89D36B3FE76D7E9F3F832DCE17F44900A52D76A9BDA735654766B4D
- The model weights, the Piper engine and temporary files were kept outside the repository and are not committed.

## Licence basis

- MODEL_CARD (en_US-ljspeech-medium): dataset LJ Speech, `https://keithito.com/LJ-Speech-Dataset/`, licence "public domain"; training: "Trained from scratch for 1000 epochs" on LJ Speech. Because it is trained from scratch, no other voice (for example the research-only lessac corpus) is in its fine-tuning chain.
- LJ Speech dataset page: text, audio and annotations are in the public domain; no restrictions on use; attribution not required.
- `rhasspy/piper-voices` repository metadata: `license: mit`.
- Piper project licensing note (`OHF-Voice/piper1-gpl`, `docs/LICENSING.md`): the Piper project makes no licence grant of its own over voice models and adds no restriction; rights come from the training data and the trainer, and the MODEL_CARD names the dataset licence. Whether a model is a derivative work of its corpus is described there as an unsettled legal question.
- Conclusion: no additional restriction was found on generating this clip with this voice or on publishing the generated clip. This is a good-faith record, not legal advice.

## Audio format

- RIFF WAVE, PCM (format 1), 16-bit, mono, 22050 Hz.
- 106868 frames = 4.8466 s (within the 3-5 s target); 213780 bytes; SHA-256 DD8D281052EFCB9ECFDF8C9DB0669C8DDEE4FF94C73E5EF97EF5180C98F7B635.
- Piper scales the output to full scale: peak 32767, only 2 samples at full scale and no consecutive run near full scale (no clipping run). Leading silence 0.015 s; trailing silence 0.263 s; the last sample is 0 (the clip ends in silence, not truncated).
- The browser decodes it into a 48 kHz offline context (`decodeAudioData` resamples); Render P then band-limits it to about 1.7 kHz.

## Public distribution

- The developer approved committing this synthetic clip to the public GitHub repository.
- Recommended attribution (not required): "Speech synthesised with Piper TTS, voice en_US-ljspeech-medium trained on the LJ Speech dataset (public domain)."