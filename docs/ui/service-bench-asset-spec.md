# Vintage Service Analyzer / final workbench art handoff

Open `/service-bench.html` from Vite. The competition MVP uses **A · Side by side** with the illustrated receiver and the Vintage Service Analyzer. The **Debug** menu previews Tasks B–E within the original seven story beats. Tasks D and E share the Wait beat. Preview position reflects the selected beat.

The dedicated Service Bench backdrop and illustrated analyzer are loaded on the bench page. The original Workshop keeps its paintings. The compact analyzer keeps its previous face and controls. Original PNGs are stored under `src/game-preview/assets/service-bench/`.

## Coordinate system and composition

[asset-layout.json](../../src/service-bench/asset-layout.json) is the machine-readable layout used by the scene. Each `[x, y, w, h]` rectangle is normalized to the top-left origin of its named parent. Multiply x and w by the parent width, and y and h by the parent height. Sketches and exports may use the 1× sizes below or uniform whole-frame multiples. Leave transparent registration margins in place. The [original standard wireframe](diagrams/service-analyzer-front.svg) records the prototype. The [compact wireframe](diagrams/service-analyzer-compact-front.svg) still describes the compact face.

### Workbench registration

The desk uses the native **1670 × 942** background. Boxes below are in scene pixels and use a top-left origin.

| Object | Scene box [x, y, w, h] |
| --- | --- |
| Illustrated receiver | [215, 454, 569, 320] |
| Analyzer | [927, 363, 644, 399] |
| Bobo slot | [791, 690, 130, 115] |
| Painted notebook hotspot | [59, 747, 426, 141] |

The receiver’s painted feet and the analyzer’s visible lower edge meet the tabletop near y=757. Bobo’s pose slot is registered in the gap between the two cabinets. The notebook polygon follows the painted pages and cover, excluding the pencil. Positions share the background’s scene coordinates on the desktop. At **1199 CSS px and below** the Radio, Analyzer and Notebook tabs remain. At **680 CSS px and below** the analyzer uses the existing **720 × 700** compact face. The new background crops proportionally on the compact views.

### Standard analyzer registration

The original **1593 × 987** analyzer PNG supplies the cabinet, glass, control recesses and service bay. The main openings are measured as follows.

| Part | Native box [x, y, w, h] |
| --- | --- |
| Instrument name | [98, 103, 1370, 59] |
| CRT glass | [94, 184, 1407, 437] |
| Power | [94, 659, 236, 98] |
| Compare | [356, 659, 225, 98] |
| Hold | [606, 659, 225, 98] |
| Mode selector | [874, 665, 615, 83] |
| Service bay | [94, 786, 1410, 119] |

The calibrated RC and LPF axes on the cabinet are `(277.5, 844)` and `(925.5, 844)`. The CRT header, transparent Canvas and trace legend occupy independent regions within the glass. The existing axes, frequency mapping, waveform data, readouts, HOLD and COMPARE remain tied to P0. The mode selector is still a native select.

## Receiver and Bobo

- **Rotary caps** use the real 1254 × 1254 sources with one square registration crop `[151, 167, 931, 931]` and center `(616.5, 632.5)`. The marker rotates around that center; the cap itself stays fixed. The assembled knobs use −150° through +150°, with zero pointing up and clockwise motion positive. Keep the rotation center inside the associated input target independently of the label.
- **AM receiver** uses the original 1670 × 942 `radio_static.png` fitted uniformly to the game's 1672 × 941 viewBox. All original PNG overlays, crop boxes, hotspot positions and pivots are used directly by [illustrations.ts](../../src/game-preview/illustrations.ts). The dial travels from x=819 to x=1433 in the receiver artwork. The native tuning pivot is (1188.5, 626), volume is (1460.5, 657), and signal is (468.4, 739). The receiver uses the game's ±150° tuning, ±74° volume, and ±44° signal arcs with the original marker calibration. Its selected filter, pressed power and Tuned images use the measured native boxes in the same module.
- **Bobo** uses the game's registered sprite set and 176 × 156 pose slot. Scale the whole slot and retain the sprite anchors and transparent crop margins via [bobo.ts](../../src/game-preview/bobo.ts). Render the sprite in front of the furniture and outside equipment and notebook hit targets.

## Layer order

The bench renders the backdrop, devices, notebook hotspot, Bobo and foreground dialogue. The analyzer draws its original cabinet PNG beneath the transparent CRT and interactive elements. Power, Compare and Hold share a `[113, 161, 1548, 564]` crop on their 1774 × 887 originals. CSS swaps the two images in that fixed crop for pointer presses and `aria-pressed` states. The original PNG bytes and alpha channels are retained.

## P0 receiver preview

Run `npm ci` and `npm run dev`, then open `/service-bench.html`. Switch on the radio to enable playback from the current receiver render. On narrow screens, the Analyzer tab places the CRT above the receiver shortcuts. The standard Vite build includes this local preview. The Pages-mode build selects the existing game.

The dial moves in 1 kHz steps. WIDE, MED and NARROW have nominal widths of 14, 5 and 3 kHz. Station search shows illustrative stations in dial kHz. RF Spectrum shows the full 0–24 scaled kHz range, including the 8 kHz target and 16 kHz neighbor. It retains every FFT bin without smoothing. Signal levels use the left dBFS axis and filter gain uses the right dB axis. The shaded band marks the effective −3 dB cutoffs of the published setting, including any bandwidth reduction at the frequency limits. A zoomed view around the target could make nearby sidebands easier to read, but the full range is more useful for the current interference comparison.

The AM, detector and audio views show 4 ms, 8 ms and 16 ms windows respectively. Their amplitude ranges account for their own measured and reference traces. The drawn time origin is the start of the shared published sample window.

Compare shows RF input, the model envelope, the post-chain trace or the signal before playback normalization, depending on the selected mode. Hold freezes the published trace without stopping new renders or playback. A failed render keeps the previous scope frame marked Stale. Powering the radio off clears live and held frames and fades playback. Volume applies only to the playback gain.

The competition UI omits the external loop and Task A. The existing Receiver State antenna field remains available for compatibility. The official task dependencies remain part of Kiro’s integration. Signal strength, SNR, RC calibration, the adjustable Audio LPF, the task gates and the farewell broadcast remain pending in this P0 preview. Detector Output shows the M1 rectifier and post-chain traces. Audio Output shows the actual playback buffer and can compare it with the pre-normalization signal.
