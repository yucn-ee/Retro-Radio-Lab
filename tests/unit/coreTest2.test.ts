import { describe, expect, it } from "vitest";
import { StageError } from "../../src/audio/offline";
import { FS } from "../../src/config/frequencyPlan";
import {
  EXPECTED_ASYMMETRY_DB,
  STATION_B_THD_NOTE,
  assembleCoreTest2,
  evaluateRecovery,
  sidebandAsymmetry,
} from "../../src/verify/coreTests";

const LEN = 48000;

/** y[n] = sum of amp * sin(2*pi*hz*n/FS) over the parts, plus a tiny DC. */
function signal(parts: Array<[number, number]>, dc = 0.001): Float32Array {
  const y = new Float32Array(LEN);
  for (let n = 0; n < LEN; n++) {
    let v = dc;
    for (const [hz, amp] of parts) v += amp * Math.sin((2 * Math.PI * hz * n) / FS);
    y[n] = v;
  }
  return y;
}

// Each evaluation runs several direct DFTs, so allow generous time.
const T = 60000;

describe("evaluateRecovery (gated, Station A)", () => {
  it("clean 1000 Hz tone passes every check", () => {
    const r = evaluateRecovery(signal([[1000, 0.7]]), 1000, { gated: true });
    expect(r.sinad.value).toBeGreaterThan(60);
    expect(r.nre.value).toBeLessThan(0.1);
    expect(r.thd.value).toBeLessThan(0.1);
    expect(r.dominantFrequency.value).toBe(1000);
    expect(r.status).toBe("PASS");
    expect(r.sinad.status).toBe("PASS");
    expect(r.delay.status).toBe("REPORT");
    expect(Number.isFinite(r.delay.value)).toBe(true);
    expect(r.investigate).toEqual([]);
  }, T);

  it("2000 Hz harmonic 0.06: THD 6 % and SINAD 20log10(1/0.06) = 24.4 dB both fail", () => {
    const r = evaluateRecovery(signal([[1000, 1], [2000, 0.06]]), 1000, { gated: true });
    expect(r.thd.value).toBeCloseTo(6, 1);
    expect(r.sinad.value).toBeCloseTo(24.44, 1);
    expect(r.thd.status).toBe("FAIL");
    expect(r.sinad.status).toBe("FAIL");
    expect(r.status).toBe("FAIL");
    expect(r.investigate.length).toBeGreaterThan(0);
  }, T);

  it("2000 Hz harmonic 0.04: THD 4 % passes, SINAD 27.96 dB fails", () => {
    const r = evaluateRecovery(signal([[1000, 1], [2000, 0.04]]), 1000, { gated: true });
    expect(r.thd.value).toBeCloseTo(4, 1);
    expect(r.sinad.value).toBeCloseTo(27.96, 1);
    expect(r.thd.status).toBe("PASS");
    expect(r.sinad.status).toBe("FAIL");
    expect(r.status).toBe("FAIL");
  }, T);

  it("in-band 1500 Hz tone 0.02: SINAD 33.98 dB, NRE 2 %, passes", () => {
    const r = evaluateRecovery(signal([[1000, 1], [1500, 0.02]]), 1000, { gated: true });
    expect(r.sinad.value).toBeCloseTo(33.98, 1);
    expect(r.nre.value).toBeCloseTo(2, 1);
    expect(r.status).toBe("PASS");
  }, T);

  it("SINAD boundary: r slightly below 10^(-30/20) passes, slightly above fails", () => {
    const r0 = 10 ** (-30 / 20);
    const below = evaluateRecovery(signal([[1000, 1], [1500, r0 * 0.99]]), 1000, { gated: true });
    expect(below.sinad.value).toBeGreaterThan(30);
    expect(below.sinad.status).toBe("PASS");
    const above = evaluateRecovery(signal([[1000, 1], [1500, r0 * 1.01]]), 1000, { gated: true });
    expect(above.sinad.value).toBeLessThan(30);
    expect(above.sinad.status).toBe("FAIL");
  }, T);

  it("NRE fails: 1500 Hz at 0.08 gives NRE about 8 %", () => {
    const r = evaluateRecovery(signal([[1000, 1], [1500, 0.08]]), 1000, { gated: true });
    expect(r.nre.value).toBeCloseTo(8, 1);
    expect(r.nre.status).toBe("FAIL");
    expect(r.status).toBe("FAIL");
  }, T);

  it("dominant frequency 1500 Hz fails even though 1000 Hz is present", () => {
    const r = evaluateRecovery(signal([[1000, 0.5], [1500, 1]]), 1000, { gated: true });
    expect(r.dominantFrequency.value).toBe(1500);
    expect(r.dominantFrequency.status).toBe("FAIL");
    expect(r.status).toBe("FAIL");
  }, T);

  it("propagates errors: short buffer (RangeError) and NaN in the window (StageError)", () => {
    expect(() => evaluateRecovery(new Float32Array(1000), 1000, { gated: true })).toThrow(
      RangeError,
    );
    const y = signal([[1000, 0.7]]);
    y[10000] = NaN;
    expect(() => evaluateRecovery(y, 1000, { gated: true })).toThrow(StageError);
  }, T);
});

describe("evaluateRecovery (not gated, Station B)", () => {
  it("failing signal at 1400 Hz reports everything, wouldPass false", () => {
    const r = evaluateRecovery(signal([[1400, 1], [1900, 0.08]]), 1400, { gated: false });
    for (const m of [r.sinad, r.nre, r.thd, r.delay, r.dominantFrequency]) {
      expect(m.status).toBe("REPORT");
    }
    expect(r.status).toBe("REPORT");
    expect(r.wouldPass).toBe(false);
    expect(r.nre.value).toBeCloseTo(8, 1);
  }, T);

  it("THD uses the 2800 Hz harmonic: 0.05 gives about 5 %", () => {
    const r = evaluateRecovery(signal([[1400, 1], [2800, 0.05]]), 1400, { gated: false });
    expect(r.thd.value).toBeCloseTo(5, 1);
    // 2800 Hz is outside the 20-2500 Hz SINAD band, so SINAD does not see it.
    expect(r.sinad.value).toBeGreaterThan(60);
  }, T);
});

describe("sidebandAsymmetry", () => {
  it("computes gains and signed asymmetry", () => {
    const a = sidebandAsymmetry(0.1, 0.1 * 10 ** (-0.079 / 20), 0.1, 0.1 * 10 ** (-0.01 / 20));
    expect(a.gainLsbDb).toBeCloseTo(-0.079, 9);
    expect(a.gainUsbDb).toBeCloseTo(-0.01, 9);
    expect(a.asymmetryDb).toBeCloseTo(0.069, 9);
    expect(a.asymmetryDb).toBeCloseTo(EXPECTED_ASYMMETRY_DB, 9);
  });

  it("swapping the sidebands flips the sign", () => {
    const a = sidebandAsymmetry(0.1, 0.099, 0.1, 0.0999);
    const b = sidebandAsymmetry(0.1, 0.0999, 0.1, 0.099);
    expect(b.asymmetryDb).toBeCloseTo(-a.asymmetryDb, 12);
  });

  it("rejects non-positive or non-finite amplitudes", () => {
    expect(() => sidebandAsymmetry(0, 1, 1, 1)).toThrow(RangeError);
    expect(() => sidebandAsymmetry(1, NaN, 1, 1)).toThrow(RangeError);
  });
});

describe("assembleCoreTest2", () => {
  const good = evaluateRecovery(signal([[1000, 0.7]]), 1000, { gated: true });
  const bad = evaluateRecovery(signal([[1000, 1], [2000, 0.06]]), 1000, { gated: true });
  const bGood = evaluateRecovery(signal([[1400, 0.7]]), 1400, { gated: false });
  const bBad = evaluateRecovery(signal([[1400, 1], [1900, 0.08]]), 1400, { gated: false });
  const asym = sidebandAsymmetry(0.1, 0.0999, 0.1, 0.1);

  it("Station A PASS with a failing Station B diagnostic is PASS", () => {
    const r = assembleCoreTest2(good, bBad, asym);
    expect(r.status).toBe("PASS");
    expect(r.delayMs).toBe(good.delay.value);
    expect(r.stationB.every((m) => m.status === "REPORT")).toBe(true);
    const thdB = r.stationB.find((m) => m.name === "Station B THD");
    expect(thdB?.note).toBe(STATION_B_THD_NOTE);
    expect(thdB?.note).toContain("2800 Hz");
    expect(r.stationB.map((m) => m.name)).toContain("USB-LSB asymmetry");
    expect(r.stationBInvestigate.length).toBeGreaterThan(0);
  }, T);

  it("Station A FAIL is FAIL whatever Station B does", () => {
    for (const b of [bGood, bBad]) {
      const r = assembleCoreTest2(bad, b, asym);
      expect(r.status).toBe("FAIL");
      expect(r.reasons.length).toBeGreaterThan(0);
    }
  }, T);
});
