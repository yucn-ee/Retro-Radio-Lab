import { drawStationSearch } from "./station-search";
import { assetLayout } from "./asset-layout";
import type { Axis, MeasurementFrame } from "./measurements";

const colors = {
  current: "#d6e6a6",
  reference: "#f1c596",
  guide: "#b3d9e4",
  grid: "#acbfb046",
  text: "#e6ecdf",
  band: "#cad88425",
  edge: "#d6e3aa",
} as const;

function axisNumber(value: number) {
  return String(Number(value.toFixed(3)));
}

function ticks(axis: Axis) {
  return axis.ticks ?? Array.from({ length: 5 }, (_, i) => axis.min + i * (axis.max - axis.min) / 4);
}

export function mountScope(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("The Service Bench requires Canvas 2D");
  const context = ctx;
  let frame: MeasurementFrame | null = null;
  let compare = false;

  function line(x1: number, y1: number, x2: number, y2: number) {
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
  }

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
    const { xAxis, yAxis, traces, rf, stations } = frame;
    const dual = frame.responseAxis || rf;
    const { narrowCssPx, wideCssPx, breakpointCssPx } = assetLayout.scopeAxisFont;
    const fontSize = width < breakpointCssPx ? narrowCssPx : wideCssPx;
    if (frame.searchDialKhz !== undefined) {
      drawStationSearch(context, frame, width, height, fontSize);
      return;
    }
    context.font = `${fontSize}px ui-monospace, monospace`;
    context.textBaseline = "middle";
    const yTicks = stations ? [] : ticks(yAxis);
    const xLabel = (value: number) => axisNumber(value * (xAxis.tickScale ?? 1));
    const lastWidth = context.measureText(xLabel(xAxis.max)).width;
    const yLabelWidth = Math.max(
      dual ? context.measureText(yAxis.label).width : 0,
      ...yTicks.map((tick) => context.measureText(axisNumber(tick)).width),
    );
    const left = stations ? 20 : yLabelWidth + 12;
    const right = width - (dual ? yLabelWidth + 12 : lastWidth / 2 + 9);
    const top = stations ? 5 : fontSize + 7;
    const annotationY = top - fontSize - 1;
    const bottom = height - fontSize * 1.85 - 4;
    const w = right - left;
    const h = bottom - top;
    if (w <= 0 || h <= 0) return;
    const xScale = (value: number) => left + w * (value - xAxis.min) / (xAxis.max - xAxis.min);
    const yScale = (value: number) => bottom - h * (value - yAxis.min) / (yAxis.max - yAxis.min);

    if (rf) {
      const [start, end] = rf.edgesHz.map(xScale);
      context.fillStyle = colors.band;
      context.fillRect(Math.max(left, start), top, Math.min(right, end) - Math.max(left, start), h);
    }

    context.strokeStyle = colors.grid;
    context.lineWidth = 1;
    for (const tick of yTicks) {
      const y = yScale(tick);
      line(left, y, right, y);
      context.fillStyle = dual ? colors.current : colors.text;
      context.textAlign = "right";
      context.fillText(axisNumber(tick), left - 5, y);
      if (dual) {
        context.fillStyle = colors.guide;
        context.textAlign = "left";
        context.fillText(axisNumber(tick), right + 5, y);
      }
    }
    context.fillStyle = colors.text;
    context.textAlign = "center";
    for (const tick of ticks(xAxis)) {
      const x = xScale(tick);
      line(x, top, x, bottom);
      context.fillText(xLabel(tick), x, bottom + fontSize * .8);
    }
    context.textAlign = "right";
    context.fillText(xAxis.label, right, height - fontSize * .48 - 1);
    if (!stations) {
      context.fillStyle = dual ? colors.current : colors.text;
      context.textAlign = dual ? "right" : "left";
      context.fillText(yAxis.label, dual ? left - 5 : left, annotationY);
    }
    if (dual) {
      context.textAlign = "left";
      context.fillStyle = colors.guide;
      context.fillText("dB", right + 5, annotationY);
      context.textAlign = "center";
      context.fillStyle = colors.edge;
      if (rf)
      context.fillText(
        `−3 dB: ${rf.edgesHz.map(xLabel).join("–")}`,
        (left + right) / 2,
        annotationY,
      );
    }

    if (stations) {
      context.strokeStyle = colors.grid;
      line(left, bottom, right, bottom);
      stations.forEach(({ dialKhz }, index) => {
        const x = xScale(dialKhz);
        const y = top + h * (index ? .45 : .16);
        context.strokeStyle = context.fillStyle = index ? colors.reference : colors.current;
        context.setLineDash(index ? [4, 3] : []);
        line(x, y, x, bottom);
        context.setLineDash([]);
        context.textAlign = index ? "left" : "right";
        context.fillText(String(dialKhz), x + (index ? 6 : -6), y);
      });
    }

    if (frame.cutoffHz !== undefined) {
      context.textAlign = "center"; context.fillStyle = colors.edge;
      context.fillText(`Cutoff ${frame.cutoffHz} Hz`, (left + right) / 2, annotationY);
      context.strokeStyle = colors.edge; context.setLineDash([3, 3]);
      line(xScale(frame.cutoffHz), top, xScale(frame.cutoffHz), bottom); context.setLineDash([]);
    }
    context.save();
    context.beginPath();
    context.rect(left, top, w, h);
    context.clip();
    if (rf) {
      context.strokeStyle = "#d6e3aa91";
      context.setLineDash([3, 3]);
      for (const edge of rf.edgesHz) line(xScale(edge), top, xScale(edge), bottom);
      context.setLineDash([]);
      context.strokeStyle = "#e6ecdf80";
      line(xScale(rf.centerHz), top, xScale(rf.centerHz), bottom);
    }

    // Plot every original bin. Rasterizing the polyline keeps narrow peaks without averaging.
    for (const trace of [...traces].reverse()) {
      if (trace.role === "reference" && !compare) continue;
      context.strokeStyle = colors[trace.role];
      context.lineWidth = trace.role === "current" ? 1.5 : 1.1;
      context.setLineDash(trace.role === "reference" ? [6, 3] : trace.tag === "analytic" ? [2, 3] : []);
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
    if (rf) {
      context.fillStyle = colors.edge;
      for (const edge of rf.edgesHz) {
        context.beginPath();
        context.arc(xScale(edge), yScale(-3), 2.5, 0, Math.PI * 2);
        context.fill();
      }
    }
    context.restore();
  }

  new ResizeObserver(draw).observe(canvas);
  return {
    show(next: MeasurementFrame | null, showReference: boolean) {
      if (frame === next && compare === showReference) return;
      frame = next;
      compare = showReference;
      draw();
    },
  };
}
