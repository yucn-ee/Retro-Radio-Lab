import { afterEach, describe, expect, it, vi } from "vitest";
import { detectorScale, loadTask, setAnalysisMode, setRotary, toggleHold } from "../../src/service-bench/bench-state";
import { createMeasurementFeed } from "../../src/service-bench/measurement-feed";
import { type MeasurementDisplay, type MeasurementPublication } from "../../src/service-bench/measurements";
import { illustrativeStationSearch, mockCarrierKhz, renderMockMeasurements } from "../../src/service-bench/mock-adapter";
import { taskOrder } from "../../src/service-bench/tasks";

describe("service bench preview", () => {
  afterEach(() => vi.useRealTimers());

  it("loads all nine task snapshots without any game progression", () => {
    expect(taskOrder.map((id) => loadTask(id, mockCarrierKhz).analyzer.mode)).toEqual([
      "rf-spectrum", "rf-spectrum", "rf-filter", "am-waveform", "rf-filter",
      "detector-output", "audio-output", "audio-output", "rf-spectrum",
    ]);
    expect(loadTask("ending", mockCarrierKhz).receiver.powered).toBe(false);
  });

  it("snaps and clamps controls in the new units without mutating the previous state", () => {
    const initial = loadTask("tuning", mockCarrierKhz);
    const tuned = setRotary(initial, "frequencyKhz", 1084.6);
    expect(tuned.receiver.frequencyKhz).toBe(1085);
    expect(initial.receiver.frequencyKhz).toBe(1077);
    expect(setRotary(initial, "antennaAngleDeg", -1).receiver.antennaAngleDeg).toBe(179);
    expect(setRotary(initial, "antennaAngleDeg", 180).receiver.antennaAngleDeg).toBe(0);
    expect(setRotary(initial, "detectorTauUs", 8).receiver.detectorTauUs).toBe(20);
    expect(setRotary(initial, "detectorTauUs", 8000).receiver.detectorTauUs).toBe(2000);
    expect(setRotary(initial, "audioLpfCutoffHz", 1000).receiver.audioLpfCutoffHz).toBe(1200);
    expect(setRotary(initial, "audioLpfCutoffHz", 6500).receiver.audioLpfCutoffHz).toBe(6000);
    expect(setRotary(initial, "volume", .235).receiver.volume).toBe(.24);
    expect(setRotary(initial, "volume", Number.NaN)).toBe(initial);
  });

  it("uses a reversible logarithmic RC scale with 200 µs at the physical midpoint", () => {
    expect(detectorScale.fromFraction(0)).toBe(20);
    expect(detectorScale.fromFraction(.5)).toBe(200);
    expect(detectorScale.fromFraction(1)).toBe(2000);
    expect(detectorScale.toFraction(200)).toBeCloseTo(.5);
    expect(detectorScale.fromFraction(detectorScale.toFraction(335))).toBeCloseTo(335);
  });

  it("holds the last publication without measuring pending settings", async () => {
    const initial = loadTask("detector", mockCarrierKhz);
    const publication = (await renderMockMeasurements(initial.receiver))!;
    const adjusted = setRotary(initial, "frequencyKhz", 1083);
    const held = toggleHold(adjusted, { status: "loading", publication });
    expect(held.analyzer.held?.publication).toBe(publication);
    expect(held.analyzer.held?.publication.dialKhz).toBe(mockCarrierKhz);
    expect(setAnalysisMode(held, "audio-output").analyzer.held).toBe(null);
    expect(toggleHold(held, { status: "loading", publication }).analyzer.held).toBe(null);
    expect(toggleHold(adjusted, { status: "unavailable", publication: null })).toBe(adjusted);
    expect(toggleHold(adjusted, { status: "stale", publication }).analyzer.held?.stale).toBe(true);
  });

  it("separates the static illustrative search from local scaled-Hz mock plots", async () => {
    const initial = loadTask("filtering", mockCarrierKhz).receiver;
    const wide = (await renderMockMeasurements(initial))!;
    const narrow = (await renderMockMeasurements({ ...initial, bandwidth: "narrow", frequencyKhz: 1081 }))!;
    expect(wide.tag).toBe("illustrative");
    const search = illustrativeStationSearch;
    expect(search.xAxis).toEqual({ label: "Dial kHz", min: 600, max: 1600 });
    expect(search.traces).toHaveLength(0);
    expect(search.stations?.map((station) => station.dialKhz)).toEqual([1080, 1090]);
    expect(wide.frames).not.toHaveProperty("rf-spectrum");
    expect(wide.frames["rf-filter"].xAxis.label).toBe("Simulated RF (scaled Hz)");
    const local = wide.frames["rf-filter"];
    for (const trace of local.traces) {
      expect(trace.xValues?.length).toBe(trace.samples.length);
      expect(trace.xValues?.[0]).toBe(local.xAxis.min);
      expect(trace.xValues?.[trace.samples.length - 1]).toBe(local.xAxis.max);
    }
    expect(wide.frames["rf-filter"].passband).toEqual([1000, 15000]);
    expect(narrow.frames["rf-filter"].passband).toEqual([6500, 9500]);
    for (const [mode, frame] of Object.entries(wide.frames)) {
      expect(frame.mode).toBe(mode);
      expect(frame.xAxis.max).toBeGreaterThan(frame.xAxis.min);
      expect(frame.yAxis.max).toBeGreaterThan(frame.yAxis.min);
      expect(frame.traces.every((trace) => Array.from(trace.samples).every(Number.isFinite))).toBe(true);
    }
  });

  it("publishes antenna readings and keeps playback volume out of plotted data", async () => {
    const state = loadTask("antenna", mockCarrierKhz);
    const before = (await renderMockMeasurements(state.receiver))!;
    const aligned = setRotary(state, "antennaAngleDeg", 35);
    const after = (await renderMockMeasurements(aligned.receiver))!;
    expect(after.reading.signalDb).toBeGreaterThan(before.reading.signalDb);
    expect(after.reading.snrDb!).toBeGreaterThan(before.reading.snrDb!);
    const muted = (await renderMockMeasurements({ ...state.receiver, volume: 0 }))!;
    expect(muted.frames["audio-output"]).toEqual(before.frames["audio-output"]);
    expect(await renderMockMeasurements({ ...state.receiver, powered: false })).toBeNull();
  });

  it("debounces commits and retains the last publication on error", async () => {
    vi.useFakeTimers();
    const initial = loadTask("antenna", mockCarrierKhz).receiver;
    const measure = vi.fn(renderMockMeasurements);
    const displays: MeasurementDisplay[] = [];
    const feed = createMeasurementFeed(measure, (display) => displays.push(display));
    const last = () => displays.at(-1)!;
    feed.request(initial);
    feed.request({ ...initial, frequencyKhz: 1081 });
    expect(last()).toEqual({ status: "loading", publication: null });
    await vi.advanceTimersByTimeAsync(149);
    expect(measure).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(measure).toHaveBeenCalledTimes(1);
    expect(last().status).toBe("ready");
    const publication = last().publication!;
    expect(publication.dialKhz).toBe(1081);
    measure.mockRejectedValueOnce(new Error("mock source unavailable"));
    feed.request(initial);
    expect(last()).toEqual({ status: "loading", publication });
    await vi.advanceTimersByTimeAsync(150);
    expect(last()).toEqual({ status: "stale", publication });
    feed.request({ ...initial, powered: false });
    expect(last()).toEqual({ status: "unavailable", publication: null });
    expect(measure).toHaveBeenCalledTimes(2);
  });

  it("discards a result that completes after a newer commit or after power-off", async () => {
    vi.useFakeTimers();
    const initial = loadTask("antenna", mockCarrierKhz).receiver;
    const publication = (await renderMockMeasurements(initial))!;
    const measure = vi.fn(renderMockMeasurements);
    let resolve: (value: MeasurementPublication) => void = () => {};
    measure.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
    const publish = vi.fn<(display: MeasurementDisplay) => void>();
    const feed = createMeasurementFeed(measure, publish);
    feed.request(initial);
    await vi.advanceTimersByTimeAsync(150);
    feed.request({ ...initial, frequencyKhz: 1081 });
    await vi.advanceTimersByTimeAsync(150);
    expect(publish.mock.lastCall?.[0].publication?.dialKhz).toBe(1081);
    feed.request({ ...initial, powered: false });
    resolve(publication);
    await vi.advanceTimersByTimeAsync(0);
    expect(publish.mock.lastCall?.[0]).toEqual({ status: "unavailable", publication: null });
  });
});
