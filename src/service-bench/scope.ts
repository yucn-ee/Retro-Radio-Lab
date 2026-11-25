import { assetLayout } from "./asset-layout";
import type { MeasurementFrame } from "./measurements";

const colors = {
  current: "#c8d3b7",
  reference: "#eab992",
  guide: "#a6bacc",
} as const;

function axisNumber(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, "");
}

export function mountScope(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("The Service Bench requires Canvas 2D");
  const context = ctx;
  let frame: MeasurementFrame | null = null;
  let compare = false;

  function draw() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = window.devicePixelRatio || 1;
    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);

    if (frame === null) return;
    const { xAxis, yAxis, passband, traces, markers } = frame;
    const [xInset, yInset, xSize, ySize] = assetLayout.screen.plot;
    const left = xInset * width;
    const top = yInset * height;
    const w = xSize * width;
    const h = ySize * height;
    const bottom = top + h;
    const right = left + w;
    const xScale = (value: number) => left + w * (value - xAxis.min) / (xAxis.max - xAxis.min);
    const yScale = (value: number) => bottom - h * (value - yAxis.min) / (yAxis.max - yAxis.min);

    context.strokeStyle = "#58536a";
    context.lineWidth = 1;
    context.fillStyle = "#d4c2cb";
    context.font = `${width < 395 ? 11 : 12}px ui-monospace, monospace`;
    context.textBaseline = "middle";
    const intervals = 4;

    for (let i = 0; i <= 4; i += 1) {
      const y = top + i * h / 4;
      context.beginPath();
      context.moveTo(left, y);
      context.lineTo(right, y);
      context.stroke();
      context.textAlign = "right";
      context.fillText(axisNumber(yAxis.max - i * (yAxis.max - yAxis.min) / 4), left - 6, y);
    }
    for (let i = 0; i <= intervals; i += 1) {
      const x = left + i * w / intervals;
      context.beginPath();
      context.moveTo(x, top);
      context.lineTo(x, bottom);
      context.stroke();
      context.textAlign = "center";
      context.fillText(axisNumber(xAxis.min + i * (xAxis.max - xAxis.min) / intervals), x, bottom + 10);
    }
    context.textAlign = "left";
    context.fillText(yAxis.label, left, Math.max(5, top - 6));
    context.textAlign = "right";
    context.fillText(xAxis.label, right, height - 6);

    context.save();
    context.beginPath();
    context.rect(left, top, w, h);
    context.clip();
    if (passband) {
      const x = xScale(passband[0]);
      const passWidth = xScale(passband[1]) - x;
      context.fillStyle = "#c8d3b722";
      context.fillRect(x, top, passWidth, h);
      context.strokeStyle = "#c8d3b778";
      context.strokeRect(x, top, passWidth, h);
    }
    for (const marker of markers ?? []) {
      const x = xScale(marker.x);
      context.beginPath();
      context.setLineDash([4, 4]);
      context.strokeStyle = "#e9d49c";
      context.moveTo(x, top);
      context.lineTo(x, bottom);
      context.stroke();
      context.setLineDash([]);
      context.textAlign = x > right - 28 ? "right" : "left";
      context.fillStyle = "#fff0c7";
      context.fillText(marker.label, x + (x > right - 28 ? -4 : 4), top + 11);
    }

    // Draw the live trace on top when comparison fixtures overlap.
    for (const trace of [...traces].reverse()) {
      if (trace.role === "reference" && !compare) continue;
      context.strokeStyle = colors[trace.role];
      context.lineWidth = trace.role === "current" ? 1.7 : 1.2;
      context.setLineDash(trace.role === "reference" ? [4, 3] : []);
      const [start, end] = trace.xRange ?? [xAxis.min, xAxis.max];
      context.beginPath();
      let started = false;
      for (let i = 0; i < trace.samples.length; i += 1) {
        const value = trace.samples[i];
        if (!Number.isFinite(value)) {
          started = false;
          continue;
        }
        const x = xScale(start + i * (end - start) / Math.max(1, trace.samples.length - 1));
        if (started) context.lineTo(x, yScale(value));
        else context.moveTo(x, yScale(value));
        started = true;
      }
      context.stroke();
    }
    context.restore();
  }

  new ResizeObserver(draw).observe(canvas);
  return {
    show(next: MeasurementFrame | null, showReference: boolean) {
      frame = next;
      compare = showReference;
      draw();
    },
  };
}
