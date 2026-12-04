# Granddad’s Notebook handoff

Open `/game.html` after running `npm run dev`. After the prologue, choose Service Bench. On desktop use Notebook → Engineering notes → Contents. On mobile use the Notebook tab and the topic picker. Select **Carrier and Sidebands** to see the illustrated spread and open its **Technical sticky note**.

All eleven topics now have English lesson copy, two illustrative SVGs, a handwritten note, practice instructions and a technical sticky note. The Carrier and Sidebands example uses two analytic SVGs. See [the curriculum and checked references](notebook-curriculum.md). The carrier is 8 kHz, the modulating tone is 1 kHz, and the illustration uses a modulation depth of 0.6. The spectrum shows relative amplitude, with both sidebands at 0.3 of the carrier. The Analyzer remains the source of live receiver measurements. KaTeX turns the LaTeX into browser-rendered MathML when the sticky note is opened. Reading the formulas and reference links has no effect on progression.

## Artwork slots

Add PNG files under `src/service-bench/assets/notebook/`. The loader discovers them by name at build time. The CSS prototype remains the fallback for an empty slot. Include paper texture and edge detail in the supplied image and keep text, charts and controls in the DOM.

| PNG | Recommended source size | Use |
| --- | --- | --- |
| `notebook-open-spread.png` | 2000 × 1200 | Full two-page surface. Center the gutter at 50%. Keep the text area quiet on both sides of the gutter. |
| `notebook-single-page.png` | 900 × 1400 | Surface for the single-column reading layout. Keep the interior near-uniform so it tolerates pages of different lengths. |
| `notebook-sticky-note.png` | 1000 × 1200 | Paper surface for the compact sticky note and the expanded reader. Keep a quiet text area from edge to edge. |

These are surface textures, scaled to their panels. The CSS supplies the cover, panel dimensions and shadows. Keep painted margins shallow and avoid fixed graphic elements that would look distorted on a tall phone page.

## Content and integration

Page IDs, lesson copy, LaTeX, symbol explanations and reference assignments live in [notebook-pages.ts](../../src/service-bench/notebook-pages.ts). Keep IDs stable when replacing copy or styling. Topic, pagination and notebook activation still report the same IDs to the Game Host. The Engineer’s Reference retains the shared recording photograph. The sticky note is local to the Notebook and does not emit a page or completion event. External references are marked “Modern references added in 2026” and open in their own tab, preserving the original reader.

## Adjacent page turns

Previous, Next and the focused reader's Left and Right arrow keys turn one page in 580 ms. The spread turns a two-sided sheet around the gutter. A narrow reader uses a single-page slide and tilt. Reduced Motion uses a 160 ms dissolve. The reader retains the current page ID until the turn completes and then sends one page-open event. Contents jumps directly to the selected topic and cancels any in-flight turn.

The Notebook mount options accept an optional `playPageTurnSound(direction)` callback for `"forward"` or `"backward"`. It is invoked once when an adjacent turn starts. The callback is currently unbound, so the notebook stays silent until the paper cue is supplied.
