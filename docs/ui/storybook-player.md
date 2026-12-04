# Storybook Player

Run `npm run dev` and open `/storybook-preview.html`. “Read the storybook” plays the six illustrations in order. The contents list opens each one individually. Click the illustration or Continue to turn the page. The focused Continue button also responds to Enter and Space. Skip scene or Escape returns to the contents. On the Service Bench, the Engineer’s Reference page in Engineering notes opens the same photograph viewer.

## Illustration handoff

Add the six files under `src/storybook/assets/art/`. Use a 16:9 canvas, preferably 1920 × 1080. WebP, PNG and JPG are accepted, in that order if more than one format is present. Keep captions out of the artwork. The player fits the entire composition at all screen sizes and reserves a separate caption area. Missing or unreadable images have a labelled placeholder.

| Director ID | Artwork basename | Story moment |
|---|---|---|
| `ill1` | `story-ill-1-yard-kitten` | The First Encounter, after the yard photograph is seen |
| `ill2` | `story-ill-2-stars-listening` | The Listener, after Bobo is named |
| `ill3` | `story-ill-3-storm-waiting` | The Storm, reused when the Nov. 3 broadcast cuts out |
| `ill4` | `story-ill-4-morning-ghost` | The Morning After, after the cassette case back is read |
| `ill5` | `story-ill-5-workbench` | Grandpa’s Recording, at the record click or opened as a silent notebook photograph |
| `ill6` | `story-ill-6-home` | Home, after Bobo remains visible at power off |

Keep the host off-screen. The Nov. 4 farewell remains at the radio. The notebook photo uses the same recording image and hides the event-specific caption.

## Audio handoff

Add optional Ogg files under `src/storybook/assets/audio/`. Use licensed or original audio. Rain should loop seamlessly. The two voice files are the two captioned lines of the approved Nov. 3 sign-off. Export at the caption boundary and end the second file on “good n—”. A supplied second file cuts to the dimmed frame when it ends. Readers can also turn the page manually. When no voice is available, the captions and the cut are still fully readable.

| File | Use |
|---|---|
| `music-storybook.ogg` | Optional score loop |
| `amb-rain-loop.ogg` | Rain during The Storm, continuing after the cut |
| `vo-nov3-signoff-1.ogg` | First host line on Nov. 3 |
| `vo-nov3-signoff-2.ogg` | Second host line on Nov. 3, ending mid-word |
| `sfx-tape-click.ogg` | One-shot tape click at the cut |

If the voice master already contains rain, use a rain-only tail for the reference mix or supply dry voice segments with the separate rain loop. Storybook audio starts from a user gesture and has independent music, voice and ambience switches. These files are playback assets. The clean Nov. 4 recording belongs to the Receiver Core input and must stay out of the player’s playback assets. Vite discovers valid media by filename on startup/build.

## Integration handoff

Import `mountStorybook` from `src/storybook/player.ts` and mount once. Route the director’s `showCutscene({ id, captionId, mode? })` request to the matching player method. The result is a promise that settles with `finished`, `skipped` or `interrupted`. A host can close the view with `dismiss()` and keep its own story position. These outcomes signal reading UI only.

Use `cap.ill1` through `cap.ill6` to open the first paragraph. Additional paragraph keys are stored in `scenes.ts`. For a real audio cue marker, send the same `ill3` with `captionId: "cap.ill3.cut"` and `mode: "storm-cut"`. When the scene is open, the player switches captions and dims the image in place. The director retains `playCue`, `stopCue` and task-evaluator ownership. The optional asset player is enabled only in the isolated preview. Notebook hosts can call `openRecordingPhoto()` directly.

No task outcomes enter or leave the player. The competition flow covers Tasks B, C, D and E. The current design sources still contain historical Task A notes. Those files were left for the owners of the formal integration contract.
