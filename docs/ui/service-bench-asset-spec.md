# Vintage Service Analyzer / Service Bench wireframe

Start Vite with `npm run dev` and open `/service-bench.html`. The Workshop link opens the existing `game-preview.html`. The standard local build emits both pages. A Pages-mode build continues to emit the game entry. This branch is for local prototype review.

The integration baseline is `integration/rrl-mvp` at `bf94174`. The wireframe uses CSS equipment faces, simple SVG geometry for the loop and meter, and Canvas 2D for the instrument plots.

## Scope differences

| Existing design | Treatment in this independent preview |
| --- | --- |
| [Gameplay Flow](../game-design/gameplay-flow.md) and the [Integration Contract](../game-design/integration-contract.md) define four stages, seven beats and no visible timer or progress bar during Wait. | Nine selectable developer snapshots subdivide Static and Wait for equipment review. The repair progress marker identifies the selected snapshot. The existing game retains its own progression and timing. Bobo’s text describes reactions, consistent with the story direction that Bobo does not speak. |
| [Audio Cue Sheet](../game-design/audio-cue-sheet.md) specifies offline renders on the 48 kHz scaled plan, a 5000 Hz DSP band-pass for the MVP path, with the game’s filter buttons affecting its playback mix. | The bench is silent and uses fictional display shapes. WIDE / MED / NARROW can be evaluated as interface choices here. The game, playback mix, scaled simulation and official passband stay as implemented. |
| The [M1 receiver handoff](../handoff.md) exposes band-pass parameters and fixed detector stages. The game preview has a separate on-screen dial and strength feedback. | Angle, SNR, Detector RC and Audio LPF values are bench-only. Example tuning has no story threshold. No real RF measurement, antenna model, calibration or audio filtering is reported by the bench. |

## Source of truth

Use [asset-layout.json](../../src/service-bench/asset-layout.json) for machine-readable frame sizes, normalized bounds, rotary pivots, indicator travel and layer metadata. The browser uses these rectangles to place the same DOM controls and Canvas shown in the prototype.

- A rectangle `[x, y, w, h]` uses a top-left origin and fractions of the named parent. Convert to design pixels by multiplying x and w by the parent width, and y and h by the parent height.
- Knob pivots are local to the control rectangle. For a knob at `[x, y, w, h]` with pivot `[px, py]`, its face-normalized center is `[x + w * px, y + h * py]`. Scale the cap, its marker and its hit target together around that center.
- The antenna and receiver use one face each. The analyzer and service controls use their compact faces at 680 CSS px wide or less. Above 999 CSS px, Radio and Analyzer sit side by side. At 999 CSS px and below, use the Radio, Analyzer and Notebook tabs. The 768 px tablet uses the standard equipment faces inside those tabs.
- Faces preserve the source aspect ratio. Scale each entire face uniformly, including its overlay rectangles. Do not crop or stretch a face to fill a column. The notebook and auxiliary buttons are responsive HTML. Keep live labels, text, state and focus independent of art.
- Keep at least 44 CSS px for clickable/touchable knob faces and switch targets at the validated handset width. Individual artwork pieces may have a smaller painted outline inside that footprint.

## Device faces

| Face | Recommended 1× canvas | Aspect ratio | Fixed within the plate |
| --- | --- | --- | --- |
| External AM loop | 920 × 239 | 3.849:1 | Base, stem, compass marks, and fixed screws or seams |
| Receiver | 920 × 454 | 2.026:1 | Cabinet, speaker grille, dial scale and signal meter scale |
| Analyzer / standard | 1100 × 436 | 2.523:1 | Case, recesses, fasteners and static bezel surround |
| Analyzer / compact | 720 × 640 | 1.125:1 | Same function with the CRT above a horizontal button row |
| Receiver service controls / standard | 1000 × 104 | 9.615:1 | Service plate and center division |
| Receiver service controls / compact | 720 × 143 | 5.035:1 | Taller service plate to accommodate touch targets and value labels |

A transparent 2× export may use exactly double these dimensions. Preserve the whole canvas and its margins. Static printed marks can be painted into a face once approved. Keep frequency, power state, mode, notebook controls, task label, repair progress, tuned state and all live labels available as HTML.

## Control locations

These are the current face-normalized bounds. The JSON controls the on-screen positions.

| Antenna part | x | y | w | h |
| --- | ---: | ---: | ---: | ---: |
| Loop graphic and drag surface | .035 | .055 | .490 | .890 |
| Orientation knob and readout | .535 | .035 | .225 | .930 |
| Signal and SNR | .775 | .150 | .195 | .700 |

| Receiver part | x | y | w | h |
| --- | ---: | ---: | ---: | ---: |
| Speaker grille | .033 | .065 | .247 | .323 |
| Frequency window | .308 | .065 | .660 | .323 |
| Power button | .029 | .553 | .130 | .305 |
| Signal meter | .177 | .485 | .145 | .355 |
| Tuned indicator group | .177 | .855 | .145 | .100 |
| Bandwidth bank | .330 | .557 | .377 | .310 |
| Tuning knob and readout | .714 | .445 | .142 | .520 |
| Volume knob and readout | .865 | .445 | .110 | .520 |

The three filter keys occupy successive thirds of the key track inside the bandwidth bank. Top-line HTML labels occupy the rest of that bank. Inside the tuned indicator group, the lamp is at `[.09, .18, .13, .64]`. The frequency track is at `[.037, .463, .926, .19]` within the frequency window. Its needle traverses the entire track horizontally with the selected frequency.

| Analyzer part | Standard [x, y, w, h] | Compact [x, y, w, h] |
| --- | --- | --- |
| CRT opening | [.027, .058, .732, .884] | [.030, .029, .940, .667] |
| Power | [.787, .069, .183, .155] | [.030, .716, .300, .144] |
| Compare | [.787, .273, .183, .155] | [.350, .716, .300, .144] |
| Hold | [.787, .477, .183, .155] | [.670, .716, .300, .144] |
| Mode select with label | [.787, .681, .183, .248] | [.030, .863, .940, .130] |

| Service part | Standard [x, y, w, h] | Compact [x, y, w, h] |
| --- | --- | --- |
| Detector RC knob and readout | [.025, .057, .442, .886] | [.027, .055, .442, .890] |
| Audio LPF cutoff knob and readout | [.529, .057, .442, .886] | [.529, .055, .442, .890] |

The compact Analyzer tuning step buttons and bandwidth picker are HTML shortcuts below the face. They write the same receiver settings as the radio controls. The footer reserves Bobo’s position away from equipment hit targets.

## CRT screen and moving parts

At native size, the standard CRT opening begins at **(29.7, 25.288)** and measures **805.2 × 385.424** design px. The compact opening begins at **(21.6, 18.56)** and measures **676.8 × 426.88** design px. Within each CRT opening, the readout header is `[.036, .031, .928, .151]`, Canvas is `[0, .186, 1, .651]` and the trace legend is `[.036, .842, .928, .127]`. Inside Canvas, axes and traces use the plot `[.136, .112, .820, .667]`. The Canvas backing store follows the slot in CSS pixels multiplied by device pixel ratio. Clip traces, markers and passband shading to the plot and leave labels outside that clip. The bezel opening must stay clear of the entire screen, including labels and legend.

| Moving part | Pivot within its own bounds | Travel | Export guidance |
| --- | --- | --- | --- |
| Orientation, Tuning and Volume | [.50, .515] within their control boxes | −150° to +150° | A 192 × 192 transparent cap and same-size marker; diameter follows the stacked rotary family in JSON. |
| Detector RC and Audio LPF cutoff | [.18, .50] within their control boxes | −150° to +150° | Reuse the 192 × 192 cap and marker; diameter follows the inline rotary family. |
| Loop rotor | (116, 52) in the 240 × 116 drawing, normalized [.483333, .448276] | −150° to +150° | Preserve the ring’s anchor on the mount. Export a transparent 480 × 232 layer or a matching vector drawing. |
| Signal needle | (60, 63.64) in the 120 × 74 drawing, normalized [.50, .86] | −54° to +54° | Preserve the meter pivot and transparency to the edge of the full gauge viewport. |
| Frequency needle | Centered on its x origin | x from 0 to 1 of the track | Keep a narrow, transparent gauge cursor; center the line on the anchor. |

Zero angle points up. Positive rotation is clockwise. Use the same image registration for selected and default button caps. A 144 × 96 transparent export is sufficient for a reused cap if the plate supplies its recess and the cap art can scale to its slot. The tuned lamp states can use matching 64 × 64 transparent art, with their visible footprint registered in the same rectangle.

## Layer order and filenames

The table is bottom to top. Transparent PNGs use untrimmed registration edges or provide their exact pivot as metadata. A transparent interior in the CRT bezel must not cover text or plot marks.

| Order | Suggested files | Treatment |
| ---: | --- | --- |
| 0 | `bench-loop-base.png`, `bench-receiver-base.png`, `bench-analyzer-base.png`, `bench-analyzer-compact-base.png`, `bench-service-base.png`, `bench-service-compact-base.png` | Fixed plate and printed details. Transparent outside each silhouette. |
| 1 | `bench-crt-glass.png` | Optional glass backing tint inside the screen. Transparent outside its footprint. |
| 2 | Canvas and DOM | Display, axes, live labels, standby and legend. Dynamic. |
| 3 | `bench-crt-bezel.png` | Optional clear-center rim, with the opening matched to its profile. Transparent center and outer edge. |
| 4 | `bench-loop-rotor.png`, `bench-dial-needle.png`, `bench-signal-needle.png`, `bench-tuned-lamp-off.png`, `bench-tuned-lamp-on.png`, `bench-knob-cap.png` | Independent transparent overlays. Position using the current state and the corresponding anchors. |
| 5 | `bench-knob-marker.png`, `bench-key-up.png`, `bench-key-pressed.png` | Transparent directional and switch-state overlays. Use the same geometry across states. |
| 6 | HTML labels, values, focus and hit targets | Topmost and interactive. Art beneath these layers should not intercept pointer input. |

## Data adapter boundary

[measurements.ts](../../src/service-bench/measurements.ts) describes a data source that provides reception readings and display-ready frames. Frames have explicitly labeled x/y domains, linear series, optional per-trace x ranges, a passband and markers. Return a stable snapshot per frame so Hold can retain it while input changes. Compare controls the visibility of the reference series. Mode changes, task changes and analyzer power changes clear Hold. Radio settings and the live readouts continue to update while a frame is held.

The existing `ReceiverStateData` carries `bpfCenterHz`, `bpfBandwidthHz`, `bpfSections` and `outputGain`. The offline receiver exposes BPF, rectifier, detector LPF and HPF taps, and the existing spectrum view reads generated RF data on the scaled plan. Those outputs are candidates for a future adapter once game-to-simulation mapping and sampled reference semantics are agreed. Live RF metrics, angle response, adjustable detector RC, independent audio LPF, comparison samples and audio playback are outside the current bench integration. The bench imports only the existing UI dial values and rotary gesture behavior from the game preview. Its mock module is outside the DSP tree.


## Layout and interaction findings

- The 1366 × 768 view fits both instrument columns and the footer after reducing vertical spacing. The measured CRT opening is about 582 × 279 CSS px there and 685 × 328 CSS px at 1920 × 1080.
- A 768 × 1024 tablet uses tabs with the standard instrument faces. The handset face was too tall for this tablet when used across its full width.
- At 390 × 844, the CRT opening is about 342 × 216 CSS px. The radio and analyzer use vertical scrolling. The two service knobs are below the initial Analyzer viewport, within scrolling distance of the CRT. Compact tuning shortcuts step the same dial by 10 kHz and the bandwidth picker updates the same bank on the Radio tab.
- Task selection loads its sample configuration and clears Hold. View and Notebook navigation retain settings. Showing a held trace alongside live receiver readouts keeps the effects of an adjustment visible without changing the reference display.
- Time/division and frequency span use the frame's predefined axes for this prototype.
