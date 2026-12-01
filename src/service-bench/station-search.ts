import { GAME_DIAL } from "../receiver";
import { stationSearch, type MeasurementFrame } from "./measurements";

// A dial-space guide, never derived from or presented as an FFT publication.
export function stationSearchFrame(dialKhz: number): MeasurementFrame {
  const dial = Math.max(GAME_DIAL.min, Math.min(GAME_DIAL.max, dialKhz));
  const start = Math.max(GAME_DIAL.min, Math.min(GAME_DIAL.max - 60, dial - 30));
  return { ...stationSearch, searchDialKhz: dial,
    xAxis: { label: "Local dial kHz · illustrative", min: start, max: start + 60,
      ticks: Array.from({ length: 7 }, (_, i) => Math.ceil(start / 10) * 10 + i * 10).filter(v => v <= start + 60) } };
}

export function drawStationSearch(ctx: CanvasRenderingContext2D, frame: MeasurementFrame, width: number, height: number, font: number) {
  const dial = frame.searchDialKhz!;
  const left = 23, right = width - 23;
  const x = (value: number, min: number, max: number) => left + (right - left) * (value - min) / (max - min);
  const line = (x1: number, y1: number, x2: number, y2: number) => {
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  };
  ctx.font = `${font}px ui-monospace, monospace`;
  ctx.textBaseline = "middle";
  // The complete band stays visible above the detail lens; no fabricated spectral amplitudes.
  const overviewY = font * 1.35;
  ctx.fillStyle = "#cad88425";
  ctx.fillRect(x(frame.xAxis.min, 600, 1600), overviewY - 4, (right-left)*.06, 8);
  ctx.strokeStyle = "#acbfb080";
  line(left, overviewY, right, overviewY);
  for (const value of [600, 800, 1000, 1200, 1400, 1600]) {
    ctx.fillStyle = "#d4d9cc"; ctx.textAlign = "center";
    ctx.fillText(String(value), x(value, 600, 1600), overviewY + font * 1.1);
  }
  for (const station of frame.stations ?? []) {
    ctx.strokeStyle = "#f1c596";
    const sx = x(station.dialKhz, 600, 1600);
    line(sx, overviewY-5, sx, overviewY+5);
  }
  ctx.strokeStyle = "#d6e6a6";
  line(x(dial, 600, 1600), overviewY - 8, x(dial, 600, 1600), overviewY + 8);
  const top = overviewY + font * 2.4, bottom = height - font * 2.1;
  if (bottom <= top) return;
  const {min,max,ticks=[]} = frame.xAxis;
  ctx.strokeStyle = "#acbfb046";
  for (const tick of ticks) {
    const tx = x(tick,min,max);
    line(tx,top,tx,bottom);
    ctx.fillStyle = "#e6ecdf"; ctx.textAlign = "center";
    ctx.fillText(String(tick),tx,bottom+font*.85);
  }
  ctx.save(); ctx.beginPath(); ctx.rect(left,top,right-left,bottom-top); ctx.clip();
  for (const [index,station] of (frame.stations ?? []).entries()) {
    const sx = x(station.dialKhz,min,max);
    if (sx < left || sx > right) continue;
    ctx.strokeStyle = ctx.fillStyle = index ? "#f1c596" : "#d6e6a6";
    ctx.setLineDash(index ? [4,3] : []);
    line(sx,top+font*.8,sx,bottom);
    ctx.setLineDash([]); ctx.textAlign = "center";
    ctx.fillText(String(station.dialKhz),sx,top+font*.4);
  }
  const cursorX=x(dial,min,max);
  ctx.strokeStyle="#e6ecdf"; line(cursorX,top,cursorX,bottom);
  ctx.beginPath();ctx.moveTo(cursorX-4,bottom);ctx.lineTo(cursorX+4,bottom);ctx.lineTo(cursorX,bottom-6);ctx.closePath();
  ctx.fillStyle="#e6ecdf";ctx.fill();ctx.restore();
  ctx.fillStyle="#e6ecdf";ctx.textAlign="right";
  ctx.fillText(`${dial} kHz · local guide`,right,height-font*.45);
}
