import { describe, expect, it, vi } from "vitest";
import { createReceiverState } from "../../src/state/receiverState";
import { dbfsToY, drawSpectrum, frequencyTicks, frequencyToX, passbandRect } from "../../src/ui/spectrumView";

const plot = { x: 60, y: 20, width: 960, height: 200 };

describe("Task 12.1 spectrum helpers", () => {
  it("maps the full 0..24000 Hz axis with the plot offset", () => {
    expect(frequencyToX(0, plot)).toBe(60);
    expect(frequencyToX(12000, plot)).toBe(540);
    expect(frequencyToX(24000, plot)).toBe(1020);
  });

  it("maps -100..0 dBFS top to bottom and clamps the display floor/ceiling", () => {
    expect(dbfsToY(0, plot)).toBe(20);
    expect(dbfsToY(-50, plot)).toBe(120);
    expect(dbfsToY(-100, plot)).toBe(220);
    expect(dbfsToY(-Infinity, plot)).toBe(220);
    expect(dbfsToY(-120, plot)).toBe(220);
    expect(dbfsToY(3, plot)).toBe(20);
  });

  it("places and labels all six specified frequency ticks", () => {
    expect(frequencyTicks(plot)).toEqual([
      { hz: 0, x: 60, label: "0 Hz" },
      { hz: 4000, x: 220, label: "4000 Hz" },
      { hz: 8000, x: 380, label: "8000 Hz" },
      { hz: 12000, x: 540, label: "12000 Hz" },
      { hz: 16000, x: 700, label: "16000 Hz" },
      { hz: 20000, x: 860, label: "20000 Hz" },
    ]);
  });

  it.each([
    [8000, 5500, 10500, 280, 480],
    [16000, 13500, 18500, 600, 800],
  ])("projects the passband tuned to %i Hz", (center, lower, upper, left, right) => {
    const state = createReceiverState({ bpfCenterHz: center });
    const band = passbandRect(state.get(), plot);
    expect(band).toEqual({ x: left, y: 20, width: right - left, height: 200 });
    expect(band.x).toBe(frequencyToX(lower, plot));
    expect(band.x + band.width).toBe(frequencyToX(upper, plot));
  });

  it("derives the rectangle from updated bandwidth and tuning", () => {
    const state = createReceiverState();
    passbandRect(state.get(), plot);
    state.set({ bpfCenterHz: 16000, bpfBandwidthHz: 4000 });
    const band = passbandRect(state.get(), plot);
    expect(band.x).toBe(620); // 14000 Hz
    expect(band.x + band.width).toBe(780); // 18000 Hz
    expect(state.get().bpfBandwidthHz).toBe(4000);
  });
});

// A recording context verifies drawing commands in Node, not browser appearance.
function recordingContext() {
  return {
    canvas: { width: 1048, height: 264 },
    save: vi.fn(), restore: vi.fn(), clearRect: vi.fn(), fillRect: vi.fn(),
    strokeRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
    stroke: vi.fn(), fillText: vi.fn(),
  };
}

describe("drawSpectrum command checks (no browser visual test)", () => {
  it("plots a real FFT tone and reads current state on each draw", () => {
    const ctx = recordingContext();
    const state = createReceiverState();
    const n = 16384;
    const rf = Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin(2 * Math.PI * 512 * i / n));
    const original = rf.slice();
    drawSpectrum(ctx as unknown as CanvasRenderingContext2D, rf, state);
    const points = ctx.lineTo.mock.calls.slice(-n / 2);
    const peak = points.reduce((best, point) => point[1] < best[1] ? point : best);
    expect(peak[0]).toBe(124); // 1500 Hz on a 960-pixel plot starting at x=64.
    expect(peak[1]).toBeCloseTo(16 + 200 * 6.0206 / 100, 4);
    expect(ctx.strokeRect).toHaveBeenCalledWith(284, 16, 200, 200);
    state.set({ bpfCenterHz: 16000 });
    drawSpectrum(ctx as unknown as CanvasRenderingContext2D, rf, state);
    expect(ctx.strokeRect).toHaveBeenCalledWith(604, 16, 200, 200);
    expect(ctx.save).toHaveBeenCalledTimes(2);
    expect(ctx.restore).toHaveBeenCalledTimes(2);
    expect(rf).toEqual(original);
  });

  it("rejects a short RF buffer before drawing", () => {
    const ctx = recordingContext();
    expect(() => drawSpectrum(ctx as unknown as CanvasRenderingContext2D, new Float32Array(8), createReceiverState())).toThrow(RangeError);
    expect(ctx.clearRect).not.toHaveBeenCalled();
  });
});
