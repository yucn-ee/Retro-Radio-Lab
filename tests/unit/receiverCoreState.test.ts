import { describe, expect, it, vi } from "vitest";
import {
  RECEIVER_STATE_DEFAULTS,
  STATION_SEARCH_VIEW,
  createReceiverState,
  deriveM1State,
  type ControlPatch,
} from "../../src/receiver";

const asPatch = (o: unknown) => o as ControlPatch;

describe("Receiver_Core state defaults", () => {
  it("has the catalogue defaults and derived M1 fields", () => {
    const s = createReceiverState().get();
    expect(s).toMatchObject({
      power: false,
      tuningKhz: 820,
      volume: 0.5,
      rfBandwidthSetting: "wide",
      antennaAngleDeg: 0,
      serviceMode: false,
      detectorMode: "ideal",
      detectorTauUs: 1000,
      audioLpfCutoffHz: 6000,
      outputGain: 0.5,
    });
    expect(s).toEqual(RECEIVER_STATE_DEFAULTS);
    expect(Object.isFrozen(s)).toBe(true);
  });

  it("derives M1 fields from the controls and keeps them legal", () => {
    const st = createReceiverState();
    st.set({ tuningKhz: 1080, rfBandwidthSetting: "medium", volume: 0.25 });
    expect(st.get()).toMatchObject({ bpfCenterHz: 8000, bpfBandwidthHz: 5000, bpfSections: 4, outputGain: 0.25 });
    st.set({ tuningKhz: 1075, rfBandwidthSetting: "wide" });
    const { bpfCenterHz, bpfBandwidthHz } = st.get();
    expect(bpfCenterHz - bpfBandwidthHz / 2).toBeGreaterThanOrEqual(500);
    expect(deriveM1State(st.get()).bpfBandwidthHz).toBe(bpfBandwidthHz);
  });

  it("ignores derived keys in a patch", () => {
    const st = createReceiverState();
    st.set(asPatch({ bpfCenterHz: 9999, outputGain: 0.9 }));
    expect(st.get()).toEqual(RECEIVER_STATE_DEFAULTS);
  });
});

describe("Receiver_Core state validation", () => {
  const invalid: Array<[string, unknown]> = [
    ["power non-boolean", { power: 1 }],
    ["tuning 599", { tuningKhz: 599 }],
    ["tuning 1601", { tuningKhz: 1601 }],
    ["tuning 1080.5", { tuningKhz: 1080.5 }],
    ["tuning NaN", { tuningKhz: NaN }],
    ["volume -0.1", { volume: -0.1 }],
    ["volume 1.1", { volume: 1.1 }],
    ["volume NaN", { volume: NaN }],
    ["rf setting unknown", { rfBandwidthSetting: "huge" }],
    ["antenna -1", { antennaAngleDeg: -1 }],
    ["antenna 180", { antennaAngleDeg: 180 }],
    ["antenna Infinity", { antennaAngleDeg: Infinity }],
    ["serviceMode non-boolean", { serviceMode: "yes" }],
    ["detectorMode unknown", { detectorMode: "diode" }],
    ["tau 19", { detectorTauUs: 19 }],
    ["tau 2001", { detectorTauUs: 2001 }],
    ["tau NaN", { detectorTauUs: NaN }],
    ["cutoff 1199", { audioLpfCutoffHz: 1199 }],
    ["cutoff 6001", { audioLpfCutoffHz: 6001 }],
    ["cutoff -Infinity", { audioLpfCutoffHz: -Infinity }],
  ];

  it.each(invalid)("set() rejects %s and keeps state", (_n, patch) => {
    const st = createReceiverState({ tuningKhz: 1080 });
    const before = st.get();
    expect(() => st.set(asPatch(patch))).toThrow(RangeError);
    expect(st.get()).toBe(before);
  });

  it.each(invalid)("createReceiverState() rejects %s", (_n, patch) => {
    expect(() => createReceiverState(asPatch(patch))).toThrow(RangeError);
  });

  it("accepts the range boundaries", () => {
    const st = createReceiverState();
    st.set({ tuningKhz: 600, antennaAngleDeg: 179.9, detectorTauUs: 20, audioLpfCutoffHz: 1200, volume: 0 });
    st.set({ tuningKhz: 1600, antennaAngleDeg: 0, detectorTauUs: 2000, audioLpfCutoffHz: 6000, volume: 1 });
    expect(st.get().tuningKhz).toBe(1600);
  });

  it("does not partially apply an invalid patch", () => {
    const st = createReceiverState();
    expect(() => st.set({ power: true, detectorTauUs: 5 })).toThrow(RangeError);
    expect(st.get().power).toBe(false);
  });

  it("drops unknown keys", () => {
    const st = createReceiverState(asPatch({ foo: 1 }));
    st.set(asPatch({ power: true, bar: 2 }));
    expect(st.get().power).toBe(true);
    expect("foo" in st.get() || "bar" in st.get()).toBe(false);
  });
});

describe("Receiver_Core state subscribers and JSON", () => {
  it("a throwing subscriber does not stop later subscribers", () => {
    const st = createReceiverState();
    const later = vi.fn();
    st.subscribe(() => {
      throw new Error("boom");
    });
    st.subscribe(later);
    expect(() => st.set({ power: true })).not.toThrow();
    expect(later).toHaveBeenCalledTimes(1);
    expect(st.get().power).toBe(true);
  });

  it("does not notify on a failed set()", () => {
    const st = createReceiverState();
    const fn = vi.fn();
    st.subscribe(fn);
    expect(() => st.set({ volume: 2 })).toThrow(RangeError);
    expect(fn).not.toHaveBeenCalled();
  });

  it("round-trips through JSON", () => {
    const st = createReceiverState({
      power: true,
      tuningKhz: 1090,
      rfBandwidthSetting: "narrow",
      antennaAngleDeg: 33.5,
      serviceMode: true,
      detectorMode: "rc",
      detectorTauUs: 250,
      audioLpfCutoffHz: 2000,
    });
    const parsed = JSON.parse(JSON.stringify(st.get()));
    expect(parsed).toEqual(st.get());
    expect(createReceiverState(parsed).get()).toEqual(st.get());
  });
});

describe("STATION_SEARCH_VIEW", () => {
  it("is tagged illustrative throughout", () => {
    expect(STATION_SEARCH_VIEW.length).toBeGreaterThan(0);
    expect(STATION_SEARCH_VIEW.every((e) => e.tag === "illustrative")).toBe(true);
  });
});
