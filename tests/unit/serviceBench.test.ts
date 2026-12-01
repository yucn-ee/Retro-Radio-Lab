import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createReceiverState, emptyReceptionMetrics, type RenderResult, type TaggedSeries } from "../../src/receiver";
import { detectorScale, sameRFSettings, toggleHold } from "../../src/service-bench/bench-state";
import { createMeasurementFeed, type MeasurementDisplay } from "../../src/service-bench/measurement-feed";
import { receiverFrames, stationSearch } from "../../src/service-bench/measurements";
import { readRadioSettings, setRadioSettings } from "../../src/service-bench/receiver-control-adapter";
import { benchTasks, storyBeatOrder, taskOrder } from "../../src/service-bench/tasks";

const scheduler = vi.hoisted(() => {
  const results = new Set<(result: RenderResult) => void>();
  const errors = new Set<(stage: string, kept: RenderResult | null) => void>();
  let generation = 0;
  return {
    results,
    errors,
    reset() { generation = 0; results.clear(); errors.clear(); },
    onRenderResult: vi.fn((fn: (result: RenderResult) => void) => {
      results.add(fn);
      return () => { results.delete(fn); };
    }),
    onRenderError: vi.fn((fn: (stage: string, kept: RenderResult | null) => void) => {
      errors.add(fn);
      return () => { errors.delete(fn); };
    }),
    requestRender: vi.fn(() => ++generation),
    notifyPowerChanged: vi.fn(),
    disposeRenderScheduler: vi.fn(() => { generation = 0; }),
  };
});

vi.mock(import("../../src/receiver"), async (load) => ({
  ...await load(),
  onRenderResult: scheduler.onRenderResult,
  onRenderError: scheduler.onRenderError,
  requestRender: scheduler.requestRender,
  notifyPowerChanged: scheduler.notifyPowerChanged,
  disposeRenderScheduler: scheduler.disposeRenderScheduler,
}));

function fixture(renderGeneration: number): RenderResult {
  const measured = <T>(data: T, unit: string): TaggedSeries<T> => ({ data, unit, tag: "measured", axis: null });
  const freqHz = new Float64Array([0, 1000, 7300, 24000]);
  const dbfs = new Float64Array([-80, -45, -12, -80]);
  const audioSamples = Float32Array.from({ length: 20000 }, () => .25);
  const samples = audioSamples.subarray(0, 4800);
  return {
    renderGeneration,
    stale: false,
    signalStrengthDb: null,
    snrDb: null,
    carrierLossDb: null,
    tuningErrorDialKhz: null,
    tuningOffsetHz: measured(0, "scaled Hz"),
    tuningOffsetDialKhz: measured(0, "dial kHz"),
    rfInputSpectrum: measured({ freqHz, dbfs }, "dBFS"),
    rfFilteredSpectrum: measured({ freqHz, dbfs }, "dBFS"),
    filterResponse: { data: { freqHz, magDb: dbfs }, tag: "analytic", unit: "dB", axis: null },
    rfFilterCentreHz: { data: 8000, tag: "analytic", unit: "scaled Hz", axis: null },
    amWaveform: measured({ samples, startSample: 4800, sampleRate: 48000 }, "amplitude"),
    referenceEnvelope: { ...measured(samples, "amplitude"), tag: "illustrative" },
    detectorOutput: measured(samples, "amplitude"),
    detectorOutputSource: "rectifier",
    postChainOutput: measured(samples, "amplitude"),
    detectorReference: null,
    detectorAlignment: null,
    detectorMetrics: null,
    audioFilter: null,
    receptionMetrics: measured(emptyReceptionMetrics(), ""),
    audioOutput: measured({ getChannelData: () => audioSamples } as unknown as AudioBuffer, "amplitude"),
  };
}

describe("service bench receiver integration", () => {
  let feed: ReturnType<typeof createMeasurementFeed> | undefined;

  beforeEach(() => { scheduler.reset(); feed = undefined; vi.clearAllMocks(); });
  afterEach(() => feed?.clear());

  it("previews the four MVP engineering tasks across the original seven beats", () => {
    expect(taskOrder.map((task) => benchTasks[task].mode)).toEqual([
      "rf-spectrum", "rf-filter", "am-waveform", "rf-filter",
      "detector-output", "audio-output", "audio-output", "rf-spectrum",
    ]);
    expect([...new Set(taskOrder.map((task) => benchTasks[task].beat))]).toEqual(storyBeatOrder);
    const engineering = taskOrder.map((task) => benchTasks[task].title).filter((title) => title.startsWith("Task "));
    expect(engineering).toEqual([
      "Task B — Frequency Tuning", "Task C — RF Band-pass Filtering",
      "Task D — Envelope Detector Calibration", "Task E — Audio Low-pass Filtering",
    ]);
    expect(benchTasks.detector.objective).toContain("time constant");
  });

  it("reads and patches the official state without changing story controls", () => {
    const store = createReceiverState({ serviceMode: true, detectorMode: "rc", antennaAngleDeg: 80 });
    setRadioSettings(store, { frequencyKhz: 1075, bandwidth: "wide", volume: 0 });
    expect(readRadioSettings(store.get())).toEqual({ frequencyKhz: 1075, bandwidth: "wide", volume: 0 });
    expect(store.get()).toMatchObject({
      serviceMode: true, detectorMode: "rc", antennaAngleDeg: 80, outputGain: 0,
      bpfCenterHz: 6000, bpfBandwidthHz: 11000,
    });
    const before = store.get();
    setRadioSettings(store, { volume: .25 });
    expect(sameRFSettings(before, store.get())).toBe(true);
    setRadioSettings(store, { frequencyKhz: 1076 });
    expect(sameRFSettings(before, store.get())).toBe(false);
  });

  it("keeps the RC artwork's logarithmic calibration", () => {
    expect(detectorScale.fromFraction(0)).toBe(20);
    expect(detectorScale.fromFraction(.5)).toBe(200);
    expect(detectorScale.fromFraction(1)).toBe(2000);
  });

  it("passes actual axes, tags and units through to the display, preserving the fixed dial guide", () => {
    const result = fixture(1);
    const frames = receiverFrames(result, { bpfCenterHz: 8000, bpfBandwidthHz: 5000 });
    expect(stationSearch.xAxis).toMatchObject({ label: "Dial kHz", min: 600, max: 1600 });
    expect(stationSearch.stations?.map(({ dialKhz }) => dialKhz)).toEqual([1080, 1090]);
    expect(frames["rf-filter"].traces[0].xValues).toBe(result.rfFilteredSpectrum.data.freqHz);
    expect(frames["rf-filter"].traces[0].samples).toBe(result.rfFilteredSpectrum.data.dbfs);
    expect(frames["rf-filter"].traces[1].samples).toBe(result.rfInputSpectrum.data.dbfs);
    expect(frames["rf-filter"].traces[2].samples).toBe(result.filterResponse.data.magDb);
    expect(frames["rf-filter"].traces.map(({ unit }) => unit)).toEqual(["dBFS", "dBFS", "dB"]);
    expect(frames["am-waveform"].traces.map(({ tag }) => tag)).toEqual(["measured", "illustrative"]);
    expect(frames["rf-filter"].xAxis).toMatchObject({ label: "scaled kHz", tickScale: .001, max: 24000 });
    expect(frames["rf-filter"].rf?.edgesHz).toEqual([5500, 10500]);
    expect(frames["am-waveform"].xAxis).toMatchObject({ min: 0, max: 4 });
    expect(frames["detector-output"].xAxis.max).toBe(8);
    expect(frames["audio-output"].xAxis.max).toBe(16);
    const clamped = createReceiverState({ tuningKhz: 1075, rfBandwidthSetting: "wide" }).get();
    expect(receiverFrames({ ...result, rfFilterCentreHz: { ...result.rfFilterCentreHz, data: clamped.bpfCenterHz } }, clamped)["rf-filter"].rf?.edgesHz).toEqual([500, 11500]);
    expect(frames["audio-output"].traces[0].samples[0]).toBe(.25);
  });

  it("overlays the analytic detector reference at the published lag and preserves raw-source labels", () => {
    const r = fixture(1);
    const ref = { ...r.postChainOutput, tag: "analytic" as const };
    const aligned = { ...r, detectorReference: ref, detectorAlignment: { data: { lagSamples: 3, gain: 1, meanPost: 0, meanReference: 0 }, tag: "measured" as const, unit: "samples", axis: null } };
    const traces = receiverFrames(aligned, { bpfCenterHz: 9000, bpfBandwidthHz: 5000 })["detector-output"].traces;
    expect(traces[0].label).toBe("Rectifier");
    expect(traces[1].samples[0]).toBe(r.postChainOutput.data[0]);
    expect(traces[2].tag).toBe("analytic");
    expect(traces[2].xValues![0]).toBe(3 * 1000 / 48000);
    expect(receiverFrames(r, { bpfCenterHz: 9000, bpfBandwidthHz: 5000 })["rf-filter"].rf?.centerHz).toBe(8000);
    expect(receiverFrames(r, { bpfCenterHz: 8000, bpfBandwidthHz: 5000 })["audio-spectrum"].traces).toEqual([]);
  });

  it("uses the published service centre for effective bandwidth even with an off-band dial", () => {
    const offDial = createReceiverState({ tuningKhz: 700, rfBandwidthSetting: "wide", serviceMode: true }).get();
    expect(receiverFrames(fixture(1), offDial)["rf-filter"].rf?.edgesHz).toEqual([1000, 15000]);
  });

  it("only publishes the most recent committed render and holds a prior frame without scheduling", () => {
    const displays: MeasurementDisplay[] = [];
    feed = createMeasurementFeed((display) => displays.push(display));
    const original = createReceiverState({ power: true, tuningKhz: 1080 }).get();
    feed.request(original);
    feed.request({ ...original, tuningKhz: 1081 });
    for (const notify of scheduler.results) notify(fixture(1));
    expect(displays.at(-1)?.status).toBe("loading");
    for (const notify of scheduler.results) notify(fixture(2));
    const latest = displays.at(-1)?.publication ?? null;
    expect(latest?.settings.tuningKhz).toBe(1081);
    const calls = scheduler.requestRender.mock.calls.length;
    expect(toggleHold(null, latest)).toBe(latest);
    expect(toggleHold(latest, latest)).toBe(null);
    expect(scheduler.requestRender).toHaveBeenCalledTimes(calls);
  });

  it("keeps a stale result after a failure and clears publication and subscriptions on power-off", () => {
    const displays: MeasurementDisplay[] = [];
    feed = createMeasurementFeed((display) => displays.push(display));
    const snapshot = createReceiverState({ power: true, tuningKhz: 1080 }).get();
    feed.request(snapshot);
    for (const notify of scheduler.results) notify(fixture(1));
    feed.request(snapshot);
    for (const notify of scheduler.errors) notify("test", { ...fixture(1), stale: true });
    for (const notify of scheduler.results) notify({ ...fixture(1), stale: true });
    expect(displays.at(-1)).toMatchObject({ status: "stale", publication: { result: { stale: true } } });

    feed.clear();
    expect(displays.at(-1)).toEqual({ status: "unavailable", publication: null });
    expect(scheduler.notifyPowerChanged).toHaveBeenCalledWith(false);
    expect(scheduler.disposeRenderScheduler).not.toHaveBeenCalled();
    expect(scheduler.results.size).toBe(0);
    feed.request({ ...snapshot, power: false });
    expect(scheduler.requestRender).toHaveBeenCalledTimes(2);
    feed.request(snapshot);
    for (const notify of scheduler.errors) notify("test", null);
    expect(displays.at(-1)).toEqual({ status: "unavailable", publication: null });
  });
});
