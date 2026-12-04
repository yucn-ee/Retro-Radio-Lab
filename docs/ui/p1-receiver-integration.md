# P1 Receiver integration

The branch combines the UI at `9264e07` with Kiro's `40e6663`. The merge imports the Receiver Core and its official tests unchanged. There were no merge conflicts. The public task API in integration-contract §0b is consumed directly.

Run `npm run dev` and open `/game.html`. Confirm the prologue, open the radio and switch it on. Open Service Bench and the **Engineering** menu to select the B, C, D or E measurement context. This selector sets the service/render context without advancing the story. It preserves tuning, bandwidth, Tau and cutoff. D and E use RC and Service Mode. E includes the Audio LPF in every broadcast safety check. A future Director can call the session port's `setEngineeringTask`, `getTaskResults` and `onTaskResults`.

Detector RC uses the existing logarithmic 20–2000 µs scale. Audio LPF uses 1200–6000 Hz in 100 Hz UI steps. Pointer adjustments update ReceiverState immediately and request a render on release. Keyboard/input steps request a render directly. Circuit volume remains playback gain only.

## Measurements and tasks

The CRT uses the actual raw detector, post-chain output, audio before/after LPF and the Core's measured audio spectra. Audio Spectrum uses audio kHz and dBFS. The RF plot continues to use scaled RF kHz, signal dBFS and response dB. The detector header shows judged tracking error and efficiency. The task status line includes human-readable reasons, the selected task's relevant measurements, and complete official metrics/reason keys in its tooltip. HOLD freezes the published display and never evaluates a held frame.

The feed subscribes to `onTaskResults` and seeds its cache from `getTaskResults`. A task result is exposed only with the matching accepted measurement generation. The UI reads `confirmed`; it does not latch PASS or implement a gate. During a current task's confirming update the feed schedules one additional render 180 ms later with the same state snapshot and request options. A new request or control change cancels this schedule. The timeout rechecks power, snapshot identity, pending generation and task context. Superseded results never enter the host's current task output. Power off calls the public invalidation API, removes subscriptions and disposes the scheduler.

The default antenna policy is Kiro's fixed MVP policy. The UI exposes neither Task A nor an antenna control. This integration does not connect the final broadcast or implement the seven-beat Story Director.

## Browser acceptance

Chromium at 1366×768 and 390×844 rendered all four tasks through the public request/monitor path. Real measurements from the acceptance run were as follows.

| Task | Operation | Confirmed measurement |
| --- | --- | --- |
| B | Tune 1080 kHz | 1000 Hz level loss 0 dB and fidelity delta 0 dB |
| C | WIDE fails interference, MED passes | DIR 49.097 dB and fidelity1700 −0.487 dB |
| D | Default Tau fails tracking; 200 µs passes | Post tracking error 0.01649, efficiency 0.78470; broadcast error 0.01978, efficiency 0.73672 |
| E | 2000 Hz cutoff with 200 µs Tau | Hiss reduction 27.277 dB, 1700 Hz voice loss 0.303 dB; broadcast includes LPF |

An additional browser run dragged the real RC knob and used keyboard LPF adjustment. Changing to dial 1085 during B confirming prevented a PASS. Switching power off during D confirming cleared both host and official task results. These runs verify offline rendering and event routing. They do not establish subjective audio quality.

The final calibrated broadcast and Story Director wiring remain separate Kiro work. Missing or unavailable measurements continue to be displayed honestly.
