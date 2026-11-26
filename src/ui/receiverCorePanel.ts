/**
 * Receiver_Core section of the Milestone 1 test page (task 8.4).
 *
 * Controls: power, dial (1 kHz step), RF bandwidth, volume, Render, three cue auditions. A render is
 * triggered only by the Render button (a commit event) and calls `publishRenderResult`. Nothing runs on
 * page load except wiring. Volume is the cue playback gain only (playback mix, not receiver DSP).
 * Cue switching, stop and power-off use the cue controller fades and never stack on a channel.
 * The AudioContext is created by the cue controller on the first audition click (a user gesture).
 */
import { publishRenderResult, type RenderResult } from "../receiver/dataInterface";
import {
  buildStaticCue,
  buildStationIdCue,
  buildWhistleCue,
  createCueController,
  type CueChannel,
  type CueData,
  type CueId,
} from "../receiver/cues";
import { createReceiverState, type RfBandwidthSetting } from "../receiver/state";
import { NYQUIST_HZ } from "../config/frequencyPlan";
import {
  DIAL_LABEL,
  SPECTRUM_X_LABEL,
  cuePlaybackGain,
  describeError,
  parseDialText,
  renderStatusText,
  seriesCaption,
  seriesToPoints,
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
  for (const hz of [0, 4000, 8000, 12000, 16000, 20000, 24000]) {
    const x = plot.x + (hz / NYQUIST_HZ) * plot.width;
    ctx.beginPath();
    ctx.moveTo(x, plot.y);
    ctx.lineTo(x, plot.y + plot.height + 4);
    ctx.stroke();
    ctx.fillText(`${hz}`, x, plot.y + plot.height + 6);
  }
  ctx.fillText(SPECTRUM_X_LABEL, plot.x + plot.width / 2, plot.y + plot.height + 24);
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
    const pts = seriesToPoints(curve.freq, curve.db, plot, NYQUIST_HZ, FLOOR_DB);
    pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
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
    }
  }

  powerEl.addEventListener("change", () => {
    commit({ power: powerEl.checked });
    if (!state.get().power) stopCues();
  });
  dialEl.addEventListener("change", () => commit({ tuningKhz: parseDialText(dialEl.value) }));
  rfEl.addEventListener("change", () => commit({ rfBandwidthSetting: rfEl.value as RfBandwidthSetting }));
  volumeEl.addEventListener("input", () => {
    commit({ volume: Number(volumeEl.value) });
    volumeOutEl.textContent = state.get().volume.toFixed(2);
    applyGain();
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
      `${DIAL_LABEL}: ${s.tuningKhz}, filter centre ${s.bpfCenterHz} scaled Hz`,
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
    publishRenderResult(s, g)
      .then((r) => {
        generation = g;
        lastGeneration = r.renderGeneration;
        lastStale = r.stale;
        draw(r);
        setStatus();
      })
      .catch((e: unknown) => {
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
  volumeEl.value = String(s0.volume);
  volumeOutEl.textContent = s0.volume.toFixed(2);
  setStatus();
}
