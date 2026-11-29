import { describe, expect, it } from "vitest";
import { FS } from "../../src/config/frequencyPlan";
import { SpeechClipMissingError } from "../../src/audio/speech";
import { validateStation } from "../../src/audio/synthesis";
import {
  BROADCAST_CHECK_CLIP_MAX_SAMPLES,
  BROADCAST_UNAVAILABLE_REASON,
  SERVICE_SIGNAL,
  buildBroadcastCheckClipFromMessage,
  serviceStationConfig,
  tryBuildBroadcastCheckClip,
} from "../../src/receiver/serviceSignal";

describe("Service_Test_Signal", () => {
  it("has the specified values", () => {
    expect(SERVICE_SIGNAL).toEqual({ carrierHz: 8000, toneHz: 1200, modIndex: 0.6, carrierAmplitude: 0.25 });
  });
  it("builds a valid Station A tone config", () => {
    const s = serviceStationConfig();
    expect(s).toMatchObject({
      id: "A",
      enabled: true,
      carrierHz: 8000,
      carrierPhaseRad: 0,
      carrierAmplitude: 0.25,
      modIndex: 0.6,
      modulator: { kind: "tone", hz: 1200 },
    });
    expect(() => validateStation(s)).not.toThrow();
  });
});

describe("Broadcast_Check_Clip", () => {
  const message = (n: number) => Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * 300 * i / FS));

  it("caps the clip at 5 s", () => {
    const clip = buildBroadcastCheckClipFromMessage(message(8 * FS));
    expect(clip.rf.length).toBe(BROADCAST_CHECK_CLIP_MAX_SAMPLES);
    expect(clip.rf.length / FS).toBeLessThanOrEqual(5);
    expect(buildBroadcastCheckClipFromMessage(message(FS)).rf.length).toBe(FS);
  });

  it("has envelope Ac(1+m x) with |m x| <= m and finite samples", () => {
    const x = message(FS);
    const clip = buildBroadcastCheckClipFromMessage(x);
    expect(clip.modIndex).toBe(0.8);
    expect(clip.carrierHz).toBe(8000);
    for (let i = 0; i < x.length; i += 97) {
      expect(clip.envelope[i]).toBeCloseTo(0.25 * (1 + 0.8 * x[i]), 6);
      expect(Math.abs(clip.rf[i])).toBeLessThanOrEqual(clip.envelope[i] + 1e-6);
      expect(Number.isFinite(clip.rf[i])).toBe(true);
    }
    expect(Math.max(...clip.envelope)).toBeLessThanOrEqual(0.25 * 1.8 + 1e-6);
  });

  it("rejects empty, non-finite or over-range messages", () => {
    expect(() => buildBroadcastCheckClipFromMessage(new Float32Array(0))).toThrow(RangeError);
    expect(() => buildBroadcastCheckClipFromMessage(Float32Array.of(0, NaN))).toThrow(RangeError);
    expect(() => buildBroadcastCheckClipFromMessage(Float32Array.of(0, 1.5))).toThrow(RangeError);
  });

  it("reports taskD.broadcastUnavailable when the clip is missing, without a clip", async () => {
    const missing = async () => {
      throw new SpeechClipMissingError();
    };
    const r = await tryBuildBroadcastCheckClip({}, missing);
    expect(r).toEqual({ available: false, reason: BROADCAST_UNAVAILABLE_REASON });
    expect(BROADCAST_UNAVAILABLE_REASON).toBe("taskD.broadcastUnavailable");
  });

  it("rethrows other errors", async () => {
    const bad = async () => {
      throw new Error("boom");
    };
    await expect(tryBuildBroadcastCheckClip({}, bad)).rejects.toThrow("boom");
  });
});
