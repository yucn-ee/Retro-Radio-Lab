# Vintage Service Analyzer workbench art handoff

Open `/service-bench.html` from Vite. The **Debug** menu previews **A · Side by side** and **B · Staggered**. The URLs can also use `?layout=a` and `?layout=b`. Switching composition keeps the same receiver, analyzer, notebook and task state.

The existing workshop painting, illustrated receiver, Bobo, notebook and UI styles supply the scene. The antenna and analyzer are the two equipment placeholders. The analyzer uses one cabinet with a separate service bay on its face. The CRT uses the existing mock frames and stays silent. The fixture progress mark is hidden in both Wait tasks, in line with the [Gameplay Flow](../game-design/gameplay-flow.md).

## Coordinate system and composition

[asset-layout.json](../../src/service-bench/asset-layout.json) is the machine-readable layout used by the scene. Each `[x, y, w, h]` rectangle is normalized to the top-left origin of its named parent. Multiply x and w by the parent width, and y and h by the parent height. Sketches and exports may use the 1× sizes below or uniform whole-frame multiples. Leave transparent registration margins in place.

The widescreen desk uses the **1672 × 941** workshop artwork as the shared projection for both layouts. These are the design-pixel rectangles within that artwork, rounded to the nearest pixel. They retain their anchors under a uniform scale.

| Object | A, side by side | B, staggered |
| --- | --- | --- |
| Loop antenna | [54, 486, 207, 262] | [87, 466, 207, 262] |
| Illustrated receiver | [236, 403, 620, 349] | [279, 411, 620, 349] |
| Analyzer | [872, 316, 704, 436] | [886, 281, 704, 436] |
| Bobo slot | [699, 754, 145, 129] | [925, 742, 151, 134] |
| Painted notebook hotspot | [251, 750, 428, 135] | [251, 750, 428, 135] |

A shares a 752 design-pixel baseline for the two cabinets. In B, the analyzer baseline is 43 design pixels behind the receiver baseline and the receiver face is in front. The cases share a small area at their outer edges. Their hit areas stay clear. The painted book's polygon and Bobo sit below the controls. The cream-paper objective, dialogue and Debug controls are independent of this projection.

At **1199 CSS px and below**, the equipment is laid out in **Radio, Analyzer and Notebook** tabs. The receiver and antenna stack in the Radio tab. The active cabinet scales uniformly to its own width. The rest of the artwork is a proportionally cropped room backdrop, with a **Notebook** button and a Notebook tab providing access to the original clue reader. At **680 CSS px and below**, use the compact analyzer face. The workshop background follows the existing game's handset image selection at 620 CSS px. Keep at least 44 CSS px for handset knob faces, switches and shortcut targets. The painted filter keys retain their precise registration, with full-size touch shortcuts directly below the radio.

## Single analyzer cabinet

| Profile | Recommended 1× face | CRT normalized [x, y, w, h] | CRT design pixels [x, y, w, h] |
| --- | --- | --- | --- |
| Standard | 1000 × 620, 50:31 | [.047, .123, .900, .535] | [47, 76.26, 900, 331.70] |
| Compact | 720 × 700, 36:35 | [.040, .103, .920, .465] | [28.8, 72.1, 662.4, 325.5] |

| Bank or control | Standard [x, y, w, h] | Compact [x, y, w, h] |
| --- | --- | --- |
| Instrument name | [.055, .035, .880, .075] | [.055, .028, .880, .065] |
| Power and state lamp | [.047, .695, .151, .108] | [.040, .590, .280, .124] |
| Compare | [.216, .695, .151, .108] | [.360, .590, .280, .124] |
| Hold | [.385, .695, .151, .108] | [.680, .590, .280, .124] |
| Mode Select label and selector | [.568, .665, .379, .134] | [.040, .724, .920, .110] |
| Lower service bay | [.047, .846, .900, .114] | [.040, .862, .920, .111] |

Detector RC has the bounds `[.025, 0, .450, 1]` in the lower bay and Audio LPF has `[.510, 0, .460, 1]`. Both knob pivots are `[.19, .52]` within their respective control bounds. Keep the service bay recess and engraved bank heading on the case art. Keep the cap marker, focus target, numeric value and state overlays separate. The power lamp occupies `[.10, .42, .075, .16]` within the power key. The key and lamp remain within the same control rectangle.

The CRT header is `[.044, .045, .912, .18]` in the opening. The Canvas fills `[0, .228, 1, .595]` and the legend occupies `[.044, .833, .912, .12]`. Inside Canvas, the plot rectangle is `[.124, .125, .818, .615]`. Clip trace strokes, comparison tint and tuning markers to this inner plot. Keep the axis labels inside Canvas and the CRT opening free of art that obscures legibility. Backing-store dimensions follow the screen's CSS size and device pixel ratio.

## Antenna, receiver and Bobo

- **Antenna** uses a 207 × 262 face. The loop group is `[0, 0, 1, .675]`, the direction control is `[.11, .694, .75, .222]` and readings use `[.08, .92, .80, .065]`. Use the loop's pivot at `(120, 81)` in its 240 × 182 source viewBox, or `[.5, .445055]` in that drawing. The orientation cap pivot is `[.21, .50]` in its control. The foot, stem and base have fixed positions.
- **New rotary caps** can use 192 × 192 transparent canvases. The cap and its marker share a center. The assembled knobs use −150° through +150°, with zero pointing up and clockwise motion positive. Keep the rotation center inside the associated input target independently of the label.
- **AM receiver** uses the original 1670 × 942 `radio_static.png` fitted uniformly to the game's 1672 × 941 viewBox. All original PNG overlays, crop boxes, hotspot positions and pivots are used directly by [illustrations.ts](../../src/game-preview/illustrations.ts). The dial travels from x=819 to x=1433 in the receiver artwork. The native tuning pivot is (1188.5, 626), volume is (1460.5, 657), and signal is (468.4, 739). The receiver uses the game's ±150° tuning, ±74° volume, and ±44° signal arcs with the original marker calibration. Its selected filter, pressed power and Tuned images use the measured native boxes in the same module.
- **Bobo** uses the game's registered sprite set and 176 × 156 pose slot. Scale the whole slot and retain the sprite anchors and transparent crop margins via [bobo.ts](../../src/game-preview/bobo.ts). Render the sprite in front of the furniture and outside equipment and notebook hit targets.

## Exports and stacking

At scene level, render the existing room first, then antenna, analyzer, receiver and the unobstructed notebook hotspot and Bobo. Keep dialogue and the objective in their own foreground layers. For each device, the following order is bottom to top. File names are proposals for later illustration work.

| Order | Files | Export and usage |
| --- | --- | --- |
| 0 | `bench-loop-mount.png`, `bench-analyzer-base.png`, `bench-analyzer-compact-base.png` | Transparent outside each silhouette. Include fixed seams, bevels, feet and the analyzer service bay. |
| 1 | `bench-crt-glass.png` | Optional backing tint. Transparent outside the CRT footprint. |
| 2 | Canvas and DOM | CRT header, readouts, axes, traces, markers and legend. |
| 3 | `bench-crt-bezel.png` | Optional bezel with fully transparent screen opening and outer edge. |
| 4 | `bench-loop-rotor.png`, `bench-knob-cap.png` | Transparent rotating loop and fixed knob cap. Register the loop to the full 240 × 182 viewBox or a uniform multiple. |
| 5 | `bench-knob-marker.png`, `bench-key-up.png`, `bench-key-pressed.png`, `bench-power-lamp.png` | Transparent overlays. Align active and default states to the same rectangle. A 144 × 96 button export and 64 × 64 lamp export are adequate at 1×. |
| 6 | HTML labels, values, focus and hit targets | Interactive layer. The artwork below it does not intercept pointer input. |

The standard Vite build includes this local preview. The Pages-mode build selects the existing game. Measurement frames and their explicitly labeled domains continue to use the existing [measurement interface](../../src/service-bench/measurements.ts). The 1080 AM clue in Granddad's notebook belongs to the original story. Analyzer fixtures use the bench adapter's demonstration carrier.
