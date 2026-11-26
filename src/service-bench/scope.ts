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
    const { xAxis, yAxis, passband, traces, markers, stations } = frame;
    const { narrowCssPx, wideCssPx, breakpointCssPx } = assetLayout.scopeAxisFont;
    const fontSize = width < breakpointCssPx ? narrowCssPx : wideCssPx;
    context.font = `${fontSize}px ui-monospace, monospace`;
    const tickLabels = (min: number, max: number) =>
      Array.from({ length: 5 }, (_, index) => axisNumber(min + index * (max - min) / 4));
    const xTicks = tickLabels(xAxis.min, xAxis.max);
    const yTicks = tickLabels(yAxis.max, yAxis.min);
    const widestYTick = Math.max(...yTicks.map((label) => context.measureText(label).width));
    const endXTick = context.measureText(xTicks[xTicks.length - 1]).width;
    const [xInset, yInset, xSize, ySize] = assetLayout.screen.plot;
    // Keep larger tick labels within the screen, even on a narrow handset.
    const left = Math.max(xInset * width, widestYTick + 10);
    const right = Math.min((xInset + xSize) * width, width - endXTick / 2 - 4);
    const top = Math.max(yInset * height, fontSize * 1.1 + 2);
    const bottom = Math.min((yInset + ySize) * height, height - fontSize * 2 - 2);
    const w = right - left;
    const h = bottom - top;
    if (w <= 0 || h <= 0) return;
    const xScale = (value: number) => left + w * (value - xAxis.min) / (xAxis.max - xAxis.min);
    const yScale = (value: number) => bottom - h * (value - yAxis.min) / (yAxis.max - yAxis.min);

    context.strokeStyle = "#58536a";
    context.lineWidth = 1;
    context.fillStyle = "#d4c2cb";
    context.textBaseline = "middle";

    (stations ? [] : yTicks).forEach((label, index) => {
      const y = top + index * h / (yTicks.length - 1);
      context.beginPath();
      context.moveTo(left, y);
      context.lineTo(right, y);
      context.stroke();
      context.textAlign = "right";
      context.fillText(label, left - 6, y);
    });
    xTicks.forEach((label, index) => {
      const x = left + index * w / (xTicks.length - 1);
      context.beginPath();
      context.moveTo(x, top);
      context.lineTo(x, bottom);
      context.stroke();
      context.textAlign = "center";
      context.fillText(label, x, bottom + fontSize * .82);
    });
    context.textAlign = "left";
    context.fillText(yAxis.label, left, top - fontSize * .73);
    context.textAlign = "right";
    context.fillText(xAxis.label, right, height - fontSize * .55);

    if (stations) {
      context.strokeStyle = "#a6bacc";
      context.beginPath();
      context.moveTo(left, bottom);
      context.lineTo(right, bottom);
      context.stroke();
      stations.forEach(({ dialKhz }, index) => {
        const x = xScale(dialKhz);
        const y = top + h * (index ? .38 : .14);
        context.strokeStyle = context.fillStyle = index ? colors.reference : colors.guide;
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(x, bottom);
        context.stroke();
        context.textAlign = index ? "left" : "right";
        context.fillText(String(dialKhz), x + (index ? 6 : -6), y);
      });
    }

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
      context.beginPath();
      let started = false;
      for (let i = 0; i < trace.samples.length; i += 1) {
        const value = trace.samples[i];
        const xValue = trace.xValues ? trace.xValues[i]
          : xAxis.min + i * (xAxis.max - xAxis.min) / Math.max(1, trace.samples.length - 1);
        if (!Number.isFinite(value) || !Number.isFinite(xValue)) {
          started = false;
          continue;
        }
        const x = xScale(xValue);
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
