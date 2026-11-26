# Vintage Service Analyzer / final workbench art handoff

Open `/service-bench.html` from Vite. The frozen composition is **A · Side by side**. Use these measurements for final art. The **Debug** menu continues to preview engineering tasks.

The existing workshop painting, illustrated receiver, Bobo, notebook and UI styles supply the scene. The antenna and analyzer are the two equipment placeholders. The analyzer uses one cabinet with a separate service bay on its face. The CRT displays the integrated P0 receiver output. The fixture progress mark is hidden in both Wait tasks, in line with the [Gameplay Flow](../game-design/gameplay-flow.md).

## Coordinate system and composition

[asset-layout.json](../../src/service-bench/asset-layout.json) is the machine-readable layout used by the scene. Each `[x, y, w, h]` rectangle is normalized to the top-left origin of its named parent. Multiply x and w by the parent width, and y and h by the parent height. Sketches and exports may use the 1× sizes below or uniform whole-frame multiples. Leave transparent registration margins in place. The front views label both the native device canvases and their parts in native pixels. [Standard analyzer](diagrams/service-analyzer-front.svg) · [Compact analyzer](diagrams/service-analyzer-compact-front.svg) · [Loop antenna](diagrams/loop-antenna-front.svg)

### Painted tabletop cleanup handoff

The tools and their shadows are painted into both `workshop_bg2.png` and `workshop_bg.png`. The following regions use approximate pixel bounds `[left, top]–[right, bottom]` on the 1672 × 941 shared scene. Desktop source art is 1670 × 941. Its fit adds a one-pixel horizontal inset. Retouch the listed objects and their contact shadows locally while matching the neighboring tabletop grain and light.

| Painted item | Location | Approximate region |
| --- | --- | --- |
| Loose screw and two nuts | Immediately to the right of the pencil | `[775, 774]–[922, 858]` |
| White wire coil | In front of the small parts tray | `[1162, 765]–[1312, 840]` |
| Red-handled pliers | Right side of the desk | `[1315, 700]–[1591, 806]` |
| Purple-handled screwdriver | Front right edge of the desk | `[1278, 814]–[1518, 873]` |

Preserve the painted notebook, pencil, left tool cup and the small parts tray as the remaining working props. Preserve the desk edge, lamp and light cone, window, wall and painted palette. These rectangles mark the pending retouch. The preview references the two source paintings directly.

### Approved widescreen layout

The widescreen desk uses the **1672 × 941** workshop projection. The following rectangles are design pixels rounded to the nearest pixel. The JSON records their normalized values.

| Object | Scene box [x, y, w, h] | Width relative to original A |
| --- | --- | --- |
| Loop antenna | [55, 570, 182, 230] | 88% |
| Illustrated receiver | [262, 453, 558, 314] | 90% |
| Analyzer | [884, 346, 655, 406] | 93% |
| Bobo slot | [718, 683, 228, 202] | 157% |
| Painted notebook hotspot | [251, 750, 428, 135] | 100% |

The receiver's **painted feet** and the analyzer's lower edge meet the table around design y=752. Account for the receiver artwork's transparent bottom margin when aligning contacts. The antenna stands nearer the front of the table with its base at y=800. The cabinets have a 64 design-pixel gap, and the antenna and radio footprints have 25 design pixels between them. Bobo's slot stays in front of this gap, with its lower anchor at design y=885. Its pointer zone is `[.11, .16, .74, .84]` within the slot. The sprite's transparent margins can extend above the pointer zone without taking input from nearby controls. Keep the book polygon and all instrument hit targets open. The cream-paper objective, dialogue and Debug controls use independent UI layers.

At **1199 CSS px and below**, the equipment uses **Radio, Analyzer and Notebook** tabs. The receiver occupies 90% and the analyzer 93% of the tab's available width. The external loop rests at the upper left of the radio cabinet in the Radio tab. This keeps the stacked controls within reach. Bobo has a separate space below each device view, above the larger dialogue. The tabs provide the notebook entry on compact layouts. On phones, keep the 160 CSS px header reservation to anchor the bench when tasks change. The short objective appears in the HUD and its details show the full directions and suggested control. At **680 CSS px and below**, use the compact analyzer face. The workshop background uses the game's handset image selection at 620 CSS px. Keep at least 44 CSS px for handset knob faces, switches and shortcut targets. The painted filter keys use their original registration, with full-size touch shortcuts below the radio.

## Single analyzer cabinet

| Profile | Recommended 1× face | CRT normalized [x, y, w, h] | CRT design pixels [x, y, w, h] |
| --- | --- | --- | --- |
| Standard | 1000 × 620, 50:31 | [.041, .108, .918, .550] | [41, 66.96, 918, 341] |
| Compact | 720 × 700, 36:35 | [.032, .087, .936, .480] | [23.04, 60.9, 673.92, 336] |

| Bank or control | Standard [x, y, w, h] | Compact [x, y, w, h] |
| --- | --- | --- |
| Instrument name | [.055, .030, .880, .065] | [.055, .022, .880, .052] |
| Power and state lamp | [.047, .695, .151, .108] | [.040, .587, .280, .124] |
| Compare | [.216, .695, .151, .108] | [.360, .587, .280, .124] |
| Hold | [.385, .695, .151, .108] | [.680, .587, .280, .124] |
| Mode Select label and selector | [.568, .665, .379, .134] | [.040, .729, .920, .110] |
| Lower service bay | [.047, .846, .900, .114] | [.040, .874, .920, .108] |

Detector RC has the bounds `[.025, 0, .450, 1]` in the lower bay and Audio LPF has `[.510, 0, .460, 1]`. Both knob pivots are `[.19, .52]` within their respective control bounds. Keep the service bay recess and engraved bank heading on the case art. Keep the cap marker, focus target, numeric value and state overlays separate. The power lamp occupies `[.10, .42, .075, .16]` within the power key. The key and lamp remain within the same control rectangle.

The CRT header is `[.040, .039, .920, .145]` in the opening. Canvas fills `[0, .184, 1, .690]` and the legend occupies `[.040, .875, .920, .115]`. Inside Canvas, the nominal trace rectangle is `[.120, .140, .825, .640]`. Measured tick labels can widen the gutters on narrow displays. Clip trace strokes, comparison tint and tuning markers to the measured plot. Keep the CRT opening free of art that obscures the axes or traces. The axis font is 12 CSS px below 395 CSS px of canvas width and 14 CSS px otherwise. At 360 CSS px of viewport width or less, the legend uses shorter swatches and tighter gaps to keep the trace names visible. Backing-store dimensions follow the screen's CSS size and device pixel ratio.

### Mode select decision

The final front reserves one selector in the existing Mode Select rectangle. The native select exposes all five named modes for touch and keyboard. Annotated artwork should leave its face open.

- A five-button bank needs at least 236 CSS px for five 44 px touch targets and four 4 px gaps. The compact face has about 313 px of total mode width at 390 px viewport width. It could fit numbered or short labels across the full row. The desktop mode zone is about 203 px at 1366 px viewport width, so a shared single-row bank would need new space or another row.
- A five-detent rotary can share the same mode state and a 44–58 px cap. Its cap could fit in the current row, but five distinct labels, a readable pointer arc and space to grip or tap it would require more vertical room or moving the labels. The compact mode zone is about 36 CSS px of allocated height.
- The dropdown remains in the frozen layout. Its face is a dynamic layer and is drawn over the cabinet. Any physical alternative can be evaluated separately if the final cabinet geometry changes.

## Antenna, receiver and Bobo

- **Antenna** uses a 207 × 262 face. The loop group is `[0, 0, 1, .60]`, the base is `[.05, .52, .89, .48]`, the direction control is `[.11, .625, .80, .165]` and the two labeled reading cells share `[.065, .855, .87, .135]`. Angle, Signal strength and SNR values stay dynamic. Use the loop's pivot at `(120, 81)` in its 240 × 182 source viewBox, or `[.5, .445055]` in that drawing. The orientation cap pivot is `[.21, .50]` in its control. The foot, stem and base have fixed positions.
- **New rotary caps** can use 192 × 192 transparent canvases. The cap and its marker share a center. The assembled knobs use −150° through +150°, with zero pointing up and clockwise motion positive. Keep the rotation center inside the associated input target independently of the label.
- **AM receiver** uses the original 1670 × 942 `radio_static.png` fitted uniformly to the game's 1672 × 941 viewBox. All original PNG overlays, crop boxes, hotspot positions and pivots are used directly by [illustrations.ts](../../src/game-preview/illustrations.ts). The dial travels from x=819 to x=1433 in the receiver artwork. The native tuning pivot is (1188.5, 626), volume is (1460.5, 657), and signal is (468.4, 739). The receiver uses the game's ±150° tuning, ±74° volume, and ±44° signal arcs with the original marker calibration. Its selected filter, pressed power and Tuned images use the measured native boxes in the same module.
- **Bobo** uses the game's registered sprite set and 176 × 156 pose slot. Scale the whole slot and retain the sprite anchors and transparent crop margins via [bobo.ts](../../src/game-preview/bobo.ts). Render the sprite in front of the furniture and outside equipment and notebook hit targets.

## Exports and stacking

At scene level, render the existing room first, then antenna, analyzer, receiver and the unobstructed notebook hotspot and Bobo. Ground each device with a separate soft shadow at its contact point. The receiver shadow sits beneath the painted feet and the analyzer shadow beneath the enclosure. On the handset, layer the antenna above the receiver housing at their contact edge, and keep both clear of hit targets. Keep dialogue and the objective in their own foreground layers. For each device, the following order is bottom to top. File names are proposals for later illustration work.

| Order | Files | Export and usage |
| --- | --- | --- |
| 0 | `bench-loop-mount.png`, `bench-analyzer-base.png`, `bench-analyzer-compact-base.png` | Transparent outside each silhouette. Include fixed seams, bevels, feet and the analyzer service bay. |
| 1 | `bench-crt-glass.png` | Optional backing tint. Transparent outside the CRT footprint. |
| 2 | Canvas and DOM | CRT header, readouts, axes, traces, markers and legend. |
| 3 | `bench-crt-bezel.png` | Optional bezel with fully transparent screen opening and outer edge. |
| 4 | `bench-loop-rotor.png`, `bench-knob-cap.png` | Transparent rotating loop and fixed knob cap. Register the loop to the full 240 × 182 viewBox or a uniform multiple. |
| 5 | `bench-knob-marker.png`, `bench-key-up.png`, `bench-key-pressed.png`, `bench-power-lamp.png` | Transparent overlays. Align active and default states to the same rectangle. A 144 × 96 button export and 64 × 64 lamp export are adequate at 1×. |
| 6 | HTML labels, values, focus and hit targets | Interactive layer. The artwork below it does not intercept pointer input. |

## P0 receiver preview

Run `npm ci` and `npm run dev`, then open `/service-bench.html`. Switch on the radio to enable playback from the current receiver render. On narrow screens, the Analyzer tab places the CRT above the receiver shortcuts. The standard Vite build includes this local preview. The Pages-mode build selects the existing game.

The dial moves in 1 kHz steps. WIDE, MED and NARROW have nominal widths of 14, 5 and 3 kHz. Local RF spectrum uses the exact scaled-Hz arrays and effective response from the committed receiver state. The station search strip remains illustrative and uses dial kHz.

Compare shows RF input, the model envelope, the post-chain trace or the signal before playback normalization, depending on the selected mode. Hold freezes the published trace without stopping new renders or playback. A failed render keeps the previous scope frame marked Stale. Powering the radio off clears live and held frames and fades playback. Volume applies only to the playback gain.

The antenna angle remains available as a control position. Signal strength, SNR, RC calibration, the adjustable Audio LPF, the task gates and the farewell broadcast arrive in P1. Detector Output shows the M1 rectifier and post-chain traces. Audio Output shows the actual playback buffer and can compare it with the pre-normalization signal.
