import { describe, expect, it } from "vitest";
import { ConfigError, StageError } from "../../src/audio/offline";
import {
  DIAL_LABEL,
  SPECTRUM_X_LABEL,
  cuePlaybackGain,
  describeError,
  parseDialText,
  renderStatusText,
  seriesCaption,
  seriesToPoints,
} from "../../src/ui/receiverCorePanelFormat";
import { DIAL_KHZ_AXIS, SIMULATED_RF_AXIS } from "../../src/receiver/spectra";

describe("receiverCorePanelFormat", () => {
  it("keeps the scaled-Hz axis label distinct from the dial label", () => {
    expect(SPECTRUM_X_LABEL).toBe("Simulated RF (scaled Hz)");
    expect(DIAL_LABEL).toBe("Dial kHz");
    expect(SIMULATED_RF_AXIS.label).toBe(SPECTRUM_X_LABEL);
    expect(DIAL_KHZ_AXIS.label).toBe(DIAL_LABEL);
  });

  it("shows the tag and axis in a series caption", () => {
    const c = seriesCaption("Local spectrum", { tag: "measured", unit: "dBFS", axis: SIMULATED_RF_AXIS });
    expect(c).toContain("[measured]");
    expect(c).toContain("Simulated RF (scaled Hz)");
    expect(seriesCaption("x", { tag: "illustrative", unit: "dial kHz", axis: null })).toBe("x [illustrative] (dial kHz)");
  });

  it("formats generation and stale flag", () => {
    expect(renderStatusText(null, null)).toBe("No render yet");
    expect(renderStatusText(3, false)).toContain("generation 3, stale: no");
    expect(renderStatusText(4, true)).toContain("stale: yes");
  });

  it("describes errors by kind", () => {
    expect(describeError(new StageError("detectorOutput", undefined, "NaN"))).toBe('StageError: Stage "detectorOutput" failed: NaN');
    expect(describeError(new ConfigError("bad"))).toBe("ConfigError: bad");
    expect(describeError(new RangeError("r"))).toBe("RangeError: r");
    expect(describeError("oops")).toBe("Error: oops");
  });

  it("parses dial text and gates playback gain by power", () => {
    expect(parseDialText(" 1080 ")).toBe(1080);
    expect(Number.isNaN(parseDialText(""))).toBe(true);
    expect(cuePlaybackGain(0.7, true)).toBe(0.7);
    expect(cuePlaybackGain(0.7, false)).toBe(0);
    expect(cuePlaybackGain(5, true)).toBe(1);
    expect(cuePlaybackGain(Number.NaN, true)).toBe(0);
  });

  it("maps a series to plot points with clamping", () => {
    const plot = { x: 10, y: 20, width: 100, height: 50 };
    const pts = seriesToPoints([0, 12000, 24000], [0, -50, Number.NEGATIVE_INFINITY], plot, 24000, -100);
    expect(pts[0]).toEqual([10, 20]);
    expect(pts[1]).toEqual([60, 45]);
    expect(pts[2]).toEqual([110, 70]);
    expect(() => seriesToPoints([0], [0], plot, 0, -100)).toThrow(RangeError);
  });
});
