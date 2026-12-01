/**
 * Receiver_Core section of the Milestone 1 test page (task 8.4).
 *
 * Controls: power, dial (1 kHz step), RF bandwidth, volume, Render, three cue auditions. A render is
 * triggered only by the Render button (a commit event) and calls `publishRenderResult`. Nothing runs on
 * page load except wiring. Volume is the cue playback gain only (playback mix, not receiver DSP).
 * Cue switching, stop and power-off use the cue controller fades and never stack on a channel.
 * The AudioContext is created by the cue controller on the first audition click (a user gesture).
 */
import { notifyPowerChanged, publishRenderResult, type RenderResult } from "../receiver/dataInterface";
import {
  buildStaticCue,
  buildStationIdCue,
  buildWhistleCue,
  createCueController,
  type CueChannel,
  type CueData,
  type CueId,
} from "../receiver/cues";
import { createReceiverState, type DetectorMode, type RfBandwidthSetting } from "../receiver/state";
import { NYQUIST_HZ } from "../config/frequencyPlan";
import {
  DIAL_LABEL,
  SPECTRUM_X_LABEL,
  cuePlaybackGain,
  describeDetectorMetrics,
  describeError,
  parseDialText,
  renderStatusText,
  seriesCaption,
  seriesRange,
  seriesToPoints,
  sliderFromTau,
  tauFromSlider,
  timeSeriesToPoints,
  type Plot2D,
} from "./receiverCorePanelFormat";

const FLOOR_DB = -100;
const CUE_BUILDERS: Record<CueId, () => Promise<CueData>> = {
  "rx.whistle.1090": () => buildWhistleCue(),
  "rx.station.id": () => buildStationIdCue(),
  "amb.static.loop": () => buildStaticCue(),
};

function el<T extends HTMLElement>(root: ParentNode, id: string): T {
  const e = root.querySelector<HTMLElement>(`#${id}`);
  if (!e) throw new Error(`receiver core panel: missing element #${id}`);
  return e as T;
}

function plotRect(c: HTMLCanvasElement): Plot2D {
  return { x: 64, y: 16, width: c.width - 88, height: c.height - 64 };
}

/** Draws axes and the given curves. `curves` are [points, colour]. */
function drawPlot(
  c: HTMLCanvasElement,
  curves: Array<{ freq: ArrayLike<number>; db: ArrayLike<number>; colour: string }>,
  info: string,
  yLabel: string,
  axis: { label: string; maxHz: number; ticks: number[] } = { label: SPECTRUM_X_LABEL, maxHz: NYQUIST_HZ, ticks: [0, 4000, 8000, 12000, 16000, 20000, 24000] },
): void {
  const ctx = c.getContext("2d");
  if (!ctx) return;
  const plot = plotRect(c);
  ctx.save();
  ctx.fillStyle = "#101820";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.font = "12px monospace";
  ctx.strokeStyle = "#344553";
  ctx.fillStyle = "#d9e2e8";
  ctx.textBaseline = "top";
  ctx.textAlign = "center";
  for (const hz of axis.ticks) {
    const x = plot.x + (hz / axis.maxHz) * plot.width;
    ctx.beginPath();
    ctx.moveTo(x, plot.y);
    ctx.lineTo(x, plot.y + plot.height + 4);
    ctx.stroke();
    ctx.fillText(`${hz}`, x, plot.y + plot.height + 6);
  }
  ctx.fillText(axis.label, plot.x + plot.width / 2, plot.y + plot.height + 24);
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (const db of [-100, -80, -60, -40, -20, 0]) {
    const y = plot.y - (db / -FLOOR_DB) * plot.height;
    ctx.beginPath();
    ctx.moveTo(plot.x, y);
    ctx.lineTo(plot.x + plot.width, y);
    ctx.stroke();
    ctx.fillText(`${db}`, plot.x - 8, y);
  }
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillText(yLabel, plot.x, plot.y - 2);
  ctx.textAlign = "right";
  ctx.fillText(info, plot.x + plot.width, plot.y - 2);
  ctx.strokeStyle = "#d9e2e8";
  ctx.strokeRect(plot.x, plot.y, plot.width, plot.height);
  for (const curve of curves) {
    ctx.strokeStyle = curve.colour;
    ctx.beginPath();
    const pts = seriesToPoints(curve.freq, curve.db, plot, axis.maxHz, FLOOR_DB);
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  }
  ctx.restore();
}

/** Draws time traces over one shared y range (amplitude, linear). `curves` are [samples, colour]. */
function drawTrace(
  c: HTMLCanvasElement,
  curves: Array<{ samples: ArrayLike<number>; colour: string }>,
  label: string,
): void {
  const ctx = c.getContext("2d");
  if (!ctx) return;
  const plot: Plot2D = { x: 64, y: 16, width: c.width - 88, height: c.height - 48 };
  const lo = Math.min(...curves.map((k) => seriesRange(k.samples).min));
  const hi = Math.max(...curves.map((k) => seriesRange(k.samples).max));
  const range = seriesRange([lo, hi]);
  ctx.save();
  ctx.fillStyle = "#101820";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.font = "12px monospace";
  ctx.fillStyle = "#d9e2e8";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(range.max.toPrecision(3), plot.x - 8, plot.y);
  ctx.fillText(range.min.toPrecision(3), plot.x - 8, plot.y + plot.height);
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillText(label, plot.x, plot.y - 2);
  ctx.textBaseline = "top";
  ctx.fillText("Time: 100 ms to 200 ms of the render (4800 samples at 48 kHz)", plot.x, plot.y + plot.height + 6);
  ctx.strokeStyle = "#d9e2e8";
  ctx.strokeRect(plot.x, plot.y, plot.width, plot.height);
  for (const curve of curves) {
    ctx.strokeStyle = curve.colour;
    ctx.beginPath();
    timeSeriesToPoints(curve.samples, plot, range).forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  }
  ctx.restore();
}

export function initReceiverCorePanel(root: ParentNode = document): void {
  const state = createReceiverState();
  const controller = createCueController();
  const cueCache = new Map<CueId, CueData>();
  const playing = new Map<CueChannel, CueData>();

  const powerEl = el<HTMLInputElement>(root, "rc-power");
  const dialEl = el<HTMLInputElement>(root, "rc-dial");
  const rfEl = el<HTMLSelectElement>(root, "rc-rf");
  const antennaEl = el<HTMLInputElement>(root, "rc-antenna");
  const receptionEl = el<HTMLElement>(root, "rc-reception");
  const detectorModeEl = el<HTMLSelectElement>(root, "rc-detector-mode");
  const serviceEl = el<HTMLInputElement>(root, "rc-service");
  const tauEl = el<HTMLInputElement>(root, "rc-tau");
  const tauOutEl = el<HTMLElement>(root, "rc-tau-out");
  const cutoffEl = el<HTMLInputElement>(root, "rc-cutoff");
  const cutoffOutEl = el<HTMLElement>(root, "rc-cutoff-out");
  const taskEEl = el<HTMLInputElement>(root, "rc-task-e");
  const audioSpecCanvas = el<HTMLCanvasElement>(root, "rc-audio-spectrum");
  const audioSpecCaptionEl = el<HTMLElement>(root, "rc-audio-spectrum-caption");
  const audioMetricsEl = el<HTMLElement>(root, "rc-audio-metrics");
  const traceRawCanvas = el<HTMLCanvasElement>(root, "rc-trace-raw");
  const traceJudgedCanvas = el<HTMLCanvasElement>(root, "rc-trace-judged");
  const traceRawCaptionEl = el<HTMLElement>(root, "rc-trace-raw-caption");
  const traceJudgedCaptionEl = el<HTMLElement>(root, "rc-trace-judged-caption");
  const detectorRawEl = el<HTMLElement>(root, "rc-detector-raw");
  const detectorJudgedEl = el<HTMLElement>(root, "rc-detector-judged");
  const detectorBroadcastEl = el<HTMLElement>(root, "rc-detector-broadcast");
  const volumeEl = el<HTMLInputElement>(root, "rc-volume");
  const volumeOutEl = el<HTMLElement>(root, "rc-volume-out");
  const renderEl = el<HTMLButtonElement>(root, "rc-render");
  const stopEl = el<HTMLButtonElement>(root, "rc-stop-cues");
  const statusEl = el<HTMLElement>(root, "rc-status");
  const errorEl = el<HTMLElement>(root, "rc-error");
  const cueStatusEl = el<HTMLElement>(root, "rc-cue-status");
  const specCanvas = el<HTMLCanvasElement>(root, "rc-spectrum");
  const respCanvas = el<HTMLCanvasElement>(root, "rc-response");
  const specCaptionEl = el<HTMLElement>(root, "rc-spectrum-caption");
  const respCaptionEl = el<HTMLElement>(root, "rc-response-caption");
  const offsetEl = el<HTMLElement>(root, "rc-offset");
  const cueButtons: Array<[CueId, HTMLButtonElement]> = [
    ["rx.whistle.1090", el<HTMLButtonElement>(root, "rc-cue-whistle")],
    ["rx.station.id", el<HTMLButtonElement>(root, "rc-cue-station")],
    ["amb.static.loop", el<HTMLButtonElement>(root, "rc-cue-static")],
  ];

  let generation = 0;
  let rendering = false;
  let powerEpoch = 0;
  let lastGeneration: number | null = null;
  let lastStale: boolean | null = null;
  const setStatus = (): void => {
    statusEl.textContent = renderStatusText(lastGeneration, lastStale);
  };
  const showError = (text: string): void => {
    errorEl.textContent = text;
  };

  const gain = (): number => cuePlaybackGain(state.get().volume, state.get().power);

  /** Pushes the current gain to every playing cue (same cue id: gain update only). */
  const applyGain = (): void => {
    for (const cue of playing.values()) {
      controller.start(cue, gain()).catch((e: unknown) => showError(describeError(e)));
    }
  };

  const stopCues = (): void => {
    controller.stopAll();
    playing.clear();
    cueStatusEl.textContent = "Cues stopped (fade out)";
  };

  function commit(patch: Parameters<typeof state.set>[0]): void {
    try {
      state.set(patch);
      showError("");
    } catch (e) {
      showError(describeError(e));
      const s = state.get();
      powerEl.checked = s.power;
      dialEl.value = String(s.tuningKhz);
      rfEl.value = s.rfBandwidthSetting;
      antennaEl.value = String(s.antennaAngleDeg);
      detectorModeEl.value = s.detectorMode;
      serviceEl.checked = s.serviceMode;
      tauEl.value = String(sliderFromTau(s.detectorTauUs));
      tauOutEl.textContent = `${s.detectorTauUs} us`;
      cutoffEl.value = String(s.audioLpfCutoffHz);
      cutoffOutEl.textContent = `${s.audioLpfCutoffHz} Hz`;
    }
  }

  powerEl.addEventListener("change", () => {
    commit({ power: powerEl.checked });
    if (!state.get().power) {
      powerEpoch += 1; // an in-flight panel render started before power-off must not draw
      lastGeneration = null;
      lastStale = null;
      setStatus();
      notifyPowerChanged(false);
      stopCues();
    }
  });
  dialEl.addEventListener("change", () => commit({ tuningKhz: parseDialText(dialEl.value) }));
  rfEl.addEventListener("change", () => commit({ rfBandwidthSetting: rfEl.value as RfBandwidthSetting }));
  antennaEl.addEventListener("change", () => commit({ antennaAngleDeg: parseDialText(antennaEl.value) }));
  volumeEl.addEventListener("input", () => {
    commit({ volume: Number(volumeEl.value) });
    volumeOutEl.textContent = state.get().volume.toFixed(2);
    applyGain();
  });
  detectorModeEl.addEventListener("change", () => commit({ detectorMode: detectorModeEl.value as DetectorMode }));
  serviceEl.addEventListener("change", () => commit({ serviceMode: serviceEl.checked }));
  tauEl.addEventListener("input", () => {
    commit({ detectorTauUs: tauFromSlider(Number(tauEl.value)) });
    tauOutEl.textContent = `${state.get().detectorTauUs} us`;
  });
  cutoffEl.addEventListener("input", () => {
    commit({ audioLpfCutoffHz: Number(cutoffEl.value) });
    cutoffOutEl.textContent = `${state.get().audioLpfCutoffHz} Hz`;
  });
  stopEl.addEventListener("click", stopCues);

  function draw(r: RenderResult): void {
    const s = state.get();
    drawPlot(
      specCanvas,
      [
        { freq: r.rfInputSpectrum.data.freqHz, db: r.rfInputSpectrum.data.dbfs, colour: "#7a8c99" },
        { freq: r.rfFilteredSpectrum.data.freqHz, db: r.rfFilteredSpectrum.data.dbfs, colour: "#7bdfc5" },
      ],
      `${DIAL_LABEL}: ${s.tuningKhz}, filter centre ${r.rfFilterCentreHz.data} scaled Hz`,
      "dBFS",
    );
    drawPlot(
      respCanvas,
      [{ freq: r.filterResponse.data.freqHz, db: r.filterResponse.data.magDb, colour: "#f0b446" }],
      `${DIAL_LABEL}: ${s.tuningKhz}, ${s.rfBandwidthSetting}, ${s.bpfBandwidthHz} Hz effective`,
      "dB",
    );
    specCaptionEl.textContent =
      `${seriesCaption("RF input spectrum (grey)", r.rfInputSpectrum)}; ` +
      `${seriesCaption("RF filtered spectrum (green)", r.rfFilteredSpectrum)}`;
    respCaptionEl.textContent = seriesCaption("Filter response", r.filterResponse);
    offsetEl.textContent =
      `${seriesCaption("Tuning offset", r.tuningOffsetHz)} = ${r.tuningOffsetHz.data.toFixed(1)}; ` +
      `${seriesCaption("Tuning offset", r.tuningOffsetDialKhz)} = ${r.tuningOffsetDialKhz.data.toFixed(2)}`;
    const fmt = (v: number | null): string => (v === null ? "n/a (not measured)" : `${v.toFixed(1)} dB`);
    const rm = r.receptionMetrics.data;
    receptionEl.textContent =
      `${r.signalStrengthDb ? seriesCaption("Signal strength", r.signalStrengthDb) : "Signal strength [n/a]"} = ${fmt(r.signalStrengthDb?.data ?? null)}; ` +
      `${r.snrDb ? seriesCaption("SNR", r.snrDb) : "SNR [n/a]"} = ${fmt(r.snrDb?.data ?? null)}; ` +
      `${seriesCaption("DIR", r.receptionMetrics)} = ${fmt(rm.dirDb)}; ` +
      `whistle level = ${fmt(rm.whistleLevelDb)}; quality = ${fmt(rm.qualityDb)}. ` +
      `Antenna angle ${s.antennaAngleDeg} deg (Station A bearing 30, B bearing 70).` +
      (s.serviceMode ? " Service_Mode: only the service test signal is rendered (no antenna, no noise)." : "");
    // Raw versus judged detector traces (the 4800-sample window of the result), same y range per canvas.
    traceRawCaptionEl.textContent =
      `${seriesCaption("Detector (raw)", r.detectorOutput)} green; ${seriesCaption("Reference envelope", r.referenceEnvelope)} amber`;
    traceJudgedCaptionEl.textContent = `${seriesCaption("After audio filter (judged)", r.postChainOutput)}`;
    drawTrace(
      traceRawCanvas,
      [
        { samples: r.referenceEnvelope.data, colour: "#f0b446" },
        { samples: r.detectorOutput.data, colour: "#7bdfc5" },
      ],
      `Detector output, ${s.detectorMode === "rc" ? `RC detector, tau ${s.detectorTauUs} us` : "ideal rectifier (M1)"} (raw)`,
    );
    drawTrace(
      traceJudgedCanvas,
      [{ samples: r.postChainOutput.data, colour: "#7bdfc5" }],
      "After 2500 Hz LPF + 20 Hz HPF (judged)",
    );
    const d = describeDetectorMetrics(r.detectorMetrics, s.detectorMode);
    detectorRawEl.textContent = d.raw;
    detectorJudgedEl.textContent = d.judged;
    detectorBroadcastEl.textContent = d.broadcast;
    drawAudioFilter(r);
  }

  /** Task 14.3: pre-filter and post-filter audio spectra and the Task E numbers (rc mode only). */
  function drawAudioFilter(r: RenderResult): void {
    const a = r.audioFilter;
    if (a === null) {
      audioSpecCaptionEl.textContent = "Audio low-pass: n/a (ideal detector mode has no hiss and no audio low-pass)";
      audioMetricsEl.textContent = "";
      audioSpecCanvas.getContext("2d")?.clearRect(0, 0, audioSpecCanvas.width, audioSpecCanvas.height);
      return;
    }
    drawPlot(
      audioSpecCanvas,
      [
        { freq: a.preSpectrum.data.freqHz, db: a.preSpectrum.data.dbfs, colour: "#7a8c99" },
        { freq: a.postSpectrum.data.freqHz, db: a.postSpectrum.data.dbfs, colour: "#7bdfc5" },
      ],
      `cutoff ${a.cutoffHz} Hz`,
      "dBFS",
      { label: a.preSpectrum.axis?.label ?? "Audio frequency (Hz)", maxHz: 12000, ticks: [0, 2000, 4000, 6000, 8000, 10000, 12000] },
    );
    audioSpecCaptionEl.textContent =
      `${seriesCaption("Audio before low-pass (grey)", a.preSpectrum)}; ${seriesCaption("Audio after low-pass (green)", a.postSpectrum)}` +
      (a.hissInjected ? "" : "; no hiss injected (no reference envelope)");
    const m = r.receptionMetrics.data;
    const f = (v: number | null): string => (v === null ? "n/a" : `${v.toFixed(2)} dB`);
    audioMetricsEl.textContent =
      `${seriesCaption("Task E", r.receptionMetrics)}: hiss reduction ${f(m.hissReductionDb)} (>= 20), ` +
      `voice loss at 1000 Hz ${f(m.voiceLossDb1000)}, at 1700 Hz ${f(m.voiceLossDb1700)} (both <= 3). ` +
      `Provisional pass region 1725 to 2425 Hz. ` +
      (r.detectorMetrics
        ? `Broadcast check includes the audio low-pass: ${r.detectorMetrics.data.broadcastIncludesAudioLpf ? "yes" : "no"}, ` +
          `TE ${r.detectorMetrics.data.broadcastTrackingErrorPost.toFixed(3)}, eta ${r.detectorMetrics.data.broadcastEfficiency.toFixed(3)}.`
        : "Broadcast check unavailable (no metrics for this render).");
  }

  renderEl.addEventListener("click", () => {
    if (rendering) return;
    const s = state.get();
    if (!s.power) {
      showError("Power is off: nothing to render. Switch power on first.");
      return;
    }
    rendering = true;
    renderEl.disabled = true;
    showError("");
    statusEl.textContent = "Rendering…";
    const g = generation + 1;
    const epoch = powerEpoch;
    publishRenderResult(s, g, undefined, { broadcastIncludesAudioLpf: taskEEl.checked })
      .then((r) => {
        if (epoch !== powerEpoch) return; // powered off since this render started: drop it
        generation = g;
        lastGeneration = r.renderGeneration;
        lastStale = r.stale;
        draw(r);
        setStatus();
      })
      .catch((e: unknown) => {
        if (epoch !== powerEpoch) return;
        // The previous result stays on screen; it is not re-published here, so mark it stale.
        if (lastGeneration !== null) lastStale = true;
        setStatus();
        showError(describeError(e));
        console.error("[receiver-core] render ERROR", e);
      })
      .finally(() => {
        rendering = false;
        renderEl.disabled = false;
      });
  });

  for (const [id, button] of cueButtons) {
    button.addEventListener("click", () => {
      if (!state.get().power) {
        showError("Power is off: switch power on to audition a cue.");
        return;
      }
      showError("");
      button.disabled = true;
      cueStatusEl.textContent = `Preparing ${id}…`;
      void (async () => {
        try {
          let cue = cueCache.get(id);
          if (!cue) {
            cue = await CUE_BUILDERS[id]();
            cueCache.set(id, cue);
          }
          // Power may have been switched off while the cue was rendering.
          if (!state.get().power) {
            cueStatusEl.textContent = "Power is off: cue not started";
            return;
          }
          await controller.start(cue, gain());
          playing.set(cue.channel, cue);
          cueStatusEl.textContent = `Playing ${id} on channel ${cue.channel} (${cue.label}; fades and volume: ${cue.playbackLabel})`;
        } catch (e) {
          showError(describeError(e));
          cueStatusEl.textContent = `${id}: ERROR`;
          console.error("[receiver-core] cue ERROR", e);
        } finally {
          button.disabled = false;
        }
      })();
    });
  }

  // Initial control values (from the state defaults); no render and no audio on load.
  const s0 = state.get();
  powerEl.checked = s0.power;
  dialEl.value = String(s0.tuningKhz);
  rfEl.value = s0.rfBandwidthSetting;
  antennaEl.value = String(s0.antennaAngleDeg);
  detectorModeEl.value = s0.detectorMode;
  serviceEl.checked = s0.serviceMode;
  tauEl.value = String(sliderFromTau(s0.detectorTauUs));
  tauOutEl.textContent = `${s0.detectorTauUs} us`;
  cutoffEl.value = String(s0.audioLpfCutoffHz);
  cutoffOutEl.textContent = `${s0.audioLpfCutoffHz} Hz`;
  volumeEl.value = String(s0.volume);
  volumeOutEl.textContent = s0.volume.toFixed(2);
  setStatus();
}
