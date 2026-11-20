import { bpfEdgesHz, NYQUIST_HZ } from "../config/frequencyPlan";
import { fftHann } from "../dsp/fft";
import type { ReceiverState, ReceiverStateData } from "../state/receiverState";

/** Plot coordinates use canvas backing-store pixels. */
export interface PlotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Linear frequency axis from 0 Hz to the scaled plan's 24000 Hz Nyquist. */
export function frequencyToX(hz: number, plot: PlotRect): number {
  return plot.x + (hz / NYQUIST_HZ) * plot.width;
}

/** Display range is -100..0 dBFS; silence (-Infinity) lies at the floor. */
export function dbfsToY(dbfs: number, plot: PlotRect): number {
  const level = Math.max(-100, Math.min(0, dbfs));
  return plot.y - (level / 100) * plot.height;
}

export function frequencyTicks(plot: PlotRect): Array<{ hz: number; x: number; label: string }> {
  return [0, 4000, 8000, 12000, 16000, 20000].map((hz) => ({
    hz,
    x: frequencyToX(hz, plot),
    label: `${hz} Hz`,
  }));
}

/** Pure projection of a current Receiver_State snapshot; nothing is retained. */
export function passbandRect(state: Readonly<ReceiverStateData>, plot: PlotRect): PlotRect {
  const [lower, upper] = bpfEdgesHz(state.bpfCenterHz, state.bpfBandwidthHz);
  const x = frequencyToX(lower, plot);
  return { x, y: plot.y, width: frequencyToX(upper, plot) - x, height: plot.height };
}

/**
 * Draw the first 16384 composite RF samples (48 kHz) using the real Hann FFT.
 * Call after rendering resolves, and again on state changes (Task 12.2 wiring).
 * Reads current state on every call; installs no handlers or subscriptions.
 * The caller owns canvas sizing, including any device-pixel-ratio handling.
 */
export function drawSpectrum(
  ctx: CanvasRenderingContext2D,
  compositeRf: Float32Array,
  state: ReceiverState,
): void {
  const { width, height } = ctx.canvas;
  const plot: PlotRect = { x: 64, y: 16, width: width - 88, height: height - 64 };
  if (plot.width <= 0 || plot.height <= 0) {
    throw new RangeError("Spectrum canvas must be wider than 88 and taller than 64 pixels");
  }
  const spectrum = fftHann(compositeRf, 16384);
  const band = passbandRect(state.get(), plot);

  ctx.save();
  try {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#101820";
    ctx.fillRect(0, 0, width, height);
    ctx.font = "12px monospace";
    ctx.lineWidth = 1;

    ctx.fillStyle = "rgba(240, 180, 70, 0.18)";
    ctx.fillRect(band.x, band.y, band.width, band.height);
    ctx.strokeStyle = "#f0b446";
    ctx.strokeRect(band.x, band.y, band.width, band.height);

    ctx.strokeStyle = "#344553";
    ctx.fillStyle = "#d9e2e8";
    ctx.textBaseline = "top";
    for (const tick of frequencyTicks(plot)) {
      ctx.beginPath();
      ctx.moveTo(tick.x, plot.y);
      ctx.lineTo(tick.x, plot.y + plot.height + 4);
      ctx.stroke();
      ctx.textAlign = tick.hz === 0 ? "left" : "center";
      ctx.fillText(tick.label, tick.x, plot.y + plot.height + 8);
    }
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const db of [-100, -80, -60, -40, -20, 0]) {
      const y = dbfsToY(db, plot);
      ctx.beginPath();
      ctx.moveTo(plot.x, y);
      ctx.lineTo(plot.x + plot.width, y);
      ctx.stroke();
      ctx.fillText(`${db}`, plot.x - 8, y);
    }
    ctx.textAlign = "left";
    ctx.textBaseline = "bottom";
    ctx.fillText("dBFS", plot.x, plot.y - 2);
    ctx.strokeStyle = "#d9e2e8";
    ctx.strokeRect(plot.x, plot.y, plot.width, plot.height);

    ctx.strokeStyle = "#7bdfc5";
    ctx.beginPath();
    for (let k = 0; k < spectrum.freqHz.length; k++) {
      const x = frequencyToX(spectrum.freqHz[k], plot);
      const y = dbfsToY(spectrum.dbfs[k], plot);
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}
