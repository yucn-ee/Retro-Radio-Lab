import { describe, expect, it, vi } from "vitest";
import {
  BPF_DEFAULT_BANDWIDTH_HZ,
  CARRIER_A_HZ,
  CARRIER_B_HZ,
} from "../../src/config/frequencyPlan";
import {
  RECEIVER_STATE_DEFAULTS,
  createReceiverState,
  type ReceiverStateData,
} from "../../src/state/receiverState";

const asPatch = (o: unknown) => o as Partial<ReceiverStateData>;

describe("Receiver_State defaults", () => {
  it("starts at 8000 / 5000 / 4 / 1 matching the frequency plan", () => {
    const s = createReceiverState().get();
    expect(s).toEqual({ bpfCenterHz: 8000, bpfBandwidthHz: 5000, bpfSections: 4, outputGain: 1 });
    expect(s.bpfCenterHz).toBe(CARRIER_A_HZ);
    expect(s.bpfBandwidthHz).toBe(BPF_DEFAULT_BANDWIDTH_HZ);
    expect(RECEIVER_STATE_DEFAULTS).toEqual(s);
  });
});

describe("Receiver_State snapshots", () => {
  it("returns a frozen snapshot that cannot be mutated", () => {
    const st = createReceiverState();
    const snap = st.get();
    expect(Object.isFrozen(snap)).toBe(true);
    expect(() => {
      (snap as ReceiverStateData).bpfCenterHz = 1234;
    }).toThrow(TypeError);
    expect(st.get().bpfCenterHz).toBe(8000);
  });

  it("is not affected by later mutation of the init object", () => {
    const init = { bpfCenterHz: 16000 };
    const st = createReceiverState(init);
    init.bpfCenterHz = 9000;
    expect(st.get().bpfCenterHz).toBe(16000);
  });

  it("is not affected by later mutation of the patch object", () => {
    const st = createReceiverState();
    const patch = { bpfCenterHz: 16000 };
    st.set(patch);
    patch.bpfCenterHz = 9000;
    expect(st.get().bpfCenterHz).toBe(16000);
  });

  it("keeps earlier snapshots unchanged after set()", () => {
    const st = createReceiverState();
    const before = st.get();
    st.set({ outputGain: 0.5 });
    expect(before.outputGain).toBe(1);
    expect(st.get().outputGain).toBe(0.5);
  });
});

describe("Receiver_State valid updates", () => {
  it("round-trips a full patch", () => {
    const st = createReceiverState();
    st.set({ bpfCenterHz: 10000, bpfBandwidthHz: 3000, bpfSections: 2, outputGain: 0.25 });
    expect(st.get()).toEqual({ bpfCenterHz: 10000, bpfBandwidthHz: 3000, bpfSections: 2, outputGain: 0.25 });
  });

  it("keeps other fields on a partial patch", () => {
    const st = createReceiverState();
    st.set({ bpfSections: 6 });
    expect(st.get()).toEqual({ ...RECEIVER_STATE_DEFAULTS, bpfSections: 6 });
  });

  it("tunes to Station B", () => {
    const st = createReceiverState();
    st.set({ bpfCenterHz: CARRIER_B_HZ });
    expect(st.get().bpfCenterHz).toBe(16000);
  });

  it("accepts a valid init", () => {
    const st = createReceiverState({ bpfCenterHz: 16000, outputGain: 0 });
    expect(st.get()).toEqual({ ...RECEIVER_STATE_DEFAULTS, bpfCenterHz: 16000, outputGain: 0 });
  });

  it("accepts an edge just below Nyquist (center 21000, bandwidth 5000, f2 = 23500)", () => {
    const st = createReceiverState();
    st.set({ bpfCenterHz: 21000 });
    expect(st.get().bpfCenterHz).toBe(21000);
  });
});

describe("Receiver_State invalid updates", () => {
  const invalid: Array<[string, Partial<ReceiverStateData>]> = [
    ["center -1", { bpfCenterHz: -1 }],
    ["center 24001", { bpfCenterHz: 24001 }],
    ["bandwidth 0", { bpfBandwidthHz: 0 }],
    ["bandwidth negative", { bpfBandwidthHz: -100 }],
    ["sections 0", { bpfSections: 0 }],
    ["sections 9", { bpfSections: 9 }],
    ["sections 2.5", { bpfSections: 2.5 }],
    ["gain -0.1", { outputGain: -0.1 }],
    ["gain 1.1", { outputGain: 1.1 }],
    ["center NaN", { bpfCenterHz: NaN }],
    ["center +Infinity", { bpfCenterHz: Infinity }],
    ["center -Infinity", { bpfCenterHz: -Infinity }],
    ["bandwidth NaN", { bpfBandwidthHz: NaN }],
    ["bandwidth +Infinity", { bpfBandwidthHz: Infinity }],
    ["bandwidth -Infinity", { bpfBandwidthHz: -Infinity }],
    ["sections NaN", { bpfSections: NaN }],
    ["sections +Infinity", { bpfSections: Infinity }],
    ["sections -Infinity", { bpfSections: -Infinity }],
    ["gain NaN", { outputGain: NaN }],
    ["gain +Infinity", { outputGain: Infinity }],
    ["gain -Infinity", { outputGain: -Infinity }],
    ["upper edge >= Nyquist (23000 / 5000)", { bpfCenterHz: 23000 }],
    ["lower edge <= 0 (2000 / 5000)", { bpfCenterHz: 2000 }],
    ["center exactly 24000", { bpfCenterHz: 24000 }],
    ["center 0", { bpfCenterHz: 0 }],
    ["explicit undefined center", { bpfCenterHz: undefined }],
  ];

  it.each(invalid)("set() rejects %s with RangeError and keeps state", (_name, patch) => {
    const st = createReceiverState({ bpfCenterHz: 12000, outputGain: 0.5 });
    const before = st.get();
    const beforeCopy = { ...before };
    expect(() => st.set(patch)).toThrow(RangeError);
    expect(st.get()).toEqual(beforeCopy);
    expect(st.get()).toBe(before);
  });

  it.each(invalid)("createReceiverState() rejects %s", (_name, patch) => {
    expect(() => createReceiverState(patch)).toThrow(RangeError);
  });

  it("does not partially apply a patch when one field is invalid", () => {
    const st = createReceiverState();
    expect(() => st.set({ bpfCenterHz: 16000, outputGain: 2 })).toThrow(RangeError);
    expect(st.get()).toEqual(RECEIVER_STATE_DEFAULTS);
  });
});

describe("Receiver_State unknown fields", () => {
  it("ignores unknown keys in set()", () => {
    const st = createReceiverState();
    st.set(asPatch({ bpfCenterHz: 16000, foo: 1 }));
    expect(st.get()).toEqual({ ...RECEIVER_STATE_DEFAULTS, bpfCenterHz: 16000 });
    expect("foo" in st.get()).toBe(false);
  });

  it("ignores unknown keys in createReceiverState()", () => {
    const st = createReceiverState(asPatch({ foo: 1 }));
    expect(st.get()).toEqual(RECEIVER_STATE_DEFAULTS);
    expect("foo" in st.get()).toBe(false);
  });
});

describe("Receiver_State subscribe", () => {
  it("notifies once with the new state after a successful set()", () => {
    const st = createReceiverState();
    const fn = vi.fn();
    st.subscribe(fn);
    st.set({ bpfCenterHz: 16000 });
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(st.get());
    expect(fn.mock.calls[0][0].bpfCenterHz).toBe(16000);
  });

  it("does not notify on a failed set()", () => {
    const st = createReceiverState();
    const fn = vi.fn();
    st.subscribe(fn);
    expect(() => st.set({ outputGain: 5 })).toThrow(RangeError);
    expect(fn).not.toHaveBeenCalled();
  });

  it("stops notifying after unsubscribe; unsubscribing twice is harmless", () => {
    const st = createReceiverState();
    const fn = vi.fn();
    const off = st.subscribe(fn);
    st.set({ outputGain: 0.5 });
    off();
    expect(() => off()).not.toThrow();
    st.set({ outputGain: 0.25 });
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
