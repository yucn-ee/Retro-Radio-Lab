import { describe, expect, it } from "vitest";
import { loadTask, setAnalysisMode, setRotary, toggleHold } from "../../src/service-bench/bench-state";
import { measurementModes, type MeasurementMode } from "../../src/service-bench/measurements";
import { mockCarrierKhz, mockMeasurementAdapter as source } from "../../src/service-bench/mock-adapter";
import { taskOrder } from "../../src/service-bench/tasks";

describe("service bench preview", () => {
  it("loads all nine task snapshots without any game progression", () => {
    expect(taskOrder.map((id) => loadTask(id, mockCarrierKhz).analyzer.mode)).toEqual([
      "rf-spectrum", "rf-spectrum", "rf-spectrum", "am-waveform", "rf-filter",
      "detector-output", "audio-output", "audio-output", "rf-spectrum",
    ]);
    expect(loadTask("ending", mockCarrierKhz).receiver.powered).toBe(false);
  });

  it("snaps and clamps adjustments without mutating the existing settings", () => {
    const before = loadTask("antenna", mockCarrierKhz);
    const tuned = setRotary(before, "frequencyKhz", 1115);
    expect(tuned.receiver.frequencyKhz).toBe(1120);
    expect(before.receiver.frequencyKhz).toBe(mockCarrierKhz);
    expect(setRotary(before, "antennaDegrees", -180).receiver.antennaDegrees).toBe(-150);
    expect(setRotary(before, "detectorRcMs", 1.46).receiver.detectorRcMs).toBe(1.5);
    expect(setRotary(before, "volumePercent", Number.NaN)).toBe(before);
  });

  it("does not change a held frame or reading while the live receiver moves", () => {
    const state = loadTask("detector", mockCarrierKhz);
    const held = toggleHold(state, source);
    const adjusted = setRotary(held, "frequencyKhz", 1300);

    expect(adjusted.analyzer.held).toBe(held.analyzer.held);
    expect(source.reception(adjusted.receiver)).not.toEqual(held.analyzer.held?.reading);
    expect(setAnalysisMode(adjusted, "audio-output").analyzer.held).toBe(null);
    expect(toggleHold(adjusted, source).analyzer.held).toBe(null);
    const standby = loadTask("intro", mockCarrierKhz);
    expect(toggleHold(standby, source)).toBe(standby);
  });

  it("keeps the mock signal and SNR responsive to the same loop setting", () => {
    const state = loadTask("antenna", mockCarrierKhz);
    const aligned = setRotary(state, "antennaDegrees", 35);
    const before = source.reception(state.receiver);
    const after = source.reception(aligned.receiver);
    expect(after.strengthPercent).toBeGreaterThan(before.strengthPercent);
    expect(after.snrDb!).toBeGreaterThan(before.snrDb!);
    expect(source.reception({ ...aligned.receiver, powered: false })).toEqual({
      strengthPercent: 0, snrDb: null, tuned: false,
    });
  });

  it("provides finite display samples and a shrinking RF passband", () => {
    const receiver = loadTask("filtering", mockCarrierKhz).receiver;
    for (const mode of Object.keys(measurementModes) as MeasurementMode[]) {
      const frame = source.frame(receiver, mode);
      expect(frame.mode).toBe(mode);
      expect(frame.xAxis.max).toBeGreaterThan(frame.xAxis.min);
      expect(frame.yAxis.max).toBeGreaterThan(frame.yAxis.min);
      expect(frame.traces.length).toBeGreaterThan(1);
      expect(frame.traces.every((trace) => Array.from(trace.samples).every(Number.isFinite))).toBe(true);
    }
    const wide = source.frame(receiver, "rf-filter").passband!;
    const narrow = source.frame({ ...receiver, bandwidth: "narrow" }, "rf-filter").passband!;
    expect(narrow[0]).toBeGreaterThan(wide[0]);
    expect(narrow[1]).toBeLessThan(wide[1]);
    const muted = source.frame({ ...receiver, volumePercent: 0 }, "audio-output");
    expect(muted.traces.every((trace) => Array.from(trace.samples).every((sample) => sample === muted.yAxis.min))).toBe(true);
  });
});
