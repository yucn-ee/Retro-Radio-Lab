import { describe, expect, it } from "vitest";
import {
  CT1_FFT_N,
  CT1_FFT_START,
  EXPECTED_PEAKS,
  coreTest1,
  coreTest1FromSpectrum,
} from "../../src/verify/coreTests";
import { FS } from "../../src/config/frequencyPlan";

interface Stn {
  carrierHz: number;
  toneHz: number;
  amp: number;
  m: number;
}

/** Composite built analytically: sum of A(1 + m sin(2 pi t f_tone)) sin(2 pi t f_carrier). */
function composite(stations: Stn[], length = FS): Float32Array {
  const x = new Float32Array(length);
  for (let n = 0; n < length; n++) {
    let s = 0;
    for (const st of stations) {
      const t = n / FS;
      s +=
        st.amp *
        (1 + st.m * Math.sin(2 * Math.PI * st.toneHz * t)) *
        Math.sin(2 * Math.PI * st.carrierHz * t);
    }
    x[n] = s;
  }
  return x;
}

const A: Stn = { carrierHz: 8000, toneHz: 1000, amp: 0.25, m: 0.8 };
const B: Stn = { carrierHz: 16000, toneHz: 1400, amp: 0.25, m: 0.8 };

const DF = FS / CT1_FFT_N;
const byHz = (r: ReturnType<typeof coreTest1>, hz: number) => {
  const d = r.details.find((x) => x.expectedHz === hz);
  if (!d) throw new Error(`no detail for ${hz}`);
  return d;
};

describe("Core Test 1: expected peaks", () => {
  it("lists the six plan frequencies in report order", () => {
    expect(EXPECTED_PEAKS.map((p) => p.hz)).toEqual([7000, 8000, 9000, 14600, 16000, 17400]);
    expect(EXPECTED_PEAKS).toHaveLength(6);
  });

  it("uses the MC-1 window start and the 2.93 Hz resolution", () => {
    expect(CT1_FFT_START).toBe(4800);
    expect(DF).toBeCloseTo(2.9297, 3);
  });
});

describe("Core Test 1: synthetic composite", () => {
  it("passes with all six peaks at the right frequency and level", () => {
    const r = coreTest1(composite([A, B]));
    expect(r.status).toBe("PASS");
    expect(r.details).toHaveLength(6);
    expect(r.peaks).toHaveLength(12);
    for (const d of r.details) {
      expect(d.found).toBe(true);
      expect(Math.abs(d.measuredHz - d.expectedHz)).toBeLessThan(1);
      // Hann scalloping up to ~1.4 dB is largely removed by the parabolic
      // interpolation; 0.5 dB is the allowed residual.
      expect(Math.abs(d.levelDbfs - d.expectedLevelDbfs)).toBeLessThan(0.5);
    }
    expect(byHz(r, 8000).expectedLevelDbfs).toBeCloseTo(-12.04, 2);
    expect(byHz(r, 7000).expectedLevelDbfs).toBeCloseTo(-20, 5);
    for (const p of r.peaks) expect(p.status).toBe("PASS");
  });

  it("accepts an AudioBuffer-like object at 48 kHz", () => {
    const data = composite([A, B]);
    const r = coreTest1({ sampleRate: FS, length: data.length, getChannelData: () => data });
    expect(r.status).toBe("PASS");
  });

  it("fails when Station B is missing, A peaks still pass", () => {
    const r = coreTest1(composite([A]));
    expect(r.status).toBe("FAIL");
    for (const hz of [7000, 8000, 9000]) expect(byHz(r, hz).pass).toBe(true);
    for (const hz of [14600, 16000, 17400]) expect(byHz(r, hz).pass).toBe(false);
    expect(r.reasons).toHaveLength(3);
  });

  it("fails the A peaks when carrier A is 30 Hz off, B still passes", () => {
    const r = coreTest1(composite([{ ...A, carrierHz: 8030 }, B]));
    expect(r.status).toBe("FAIL");
    for (const hz of [7000, 8000, 9000]) expect(byHz(r, hz).pass).toBe(false);
    for (const hz of [14600, 16000, 17400]) expect(byHz(r, hz).pass).toBe(true);
  });

  it("fails sidebands at -65 dBFS on level but passes at -59 dBFS", () => {
    // Sideband amplitude = amp * m / 2, so m = 2 * 10^(dB/20) / amp.
    const mFor = (db: number) => (2 * Math.pow(10, db / 20)) / B.amp;
    const low = coreTest1(composite([A, { ...B, m: mFor(-65) }]));
    expect(low.status).toBe("FAIL");
    for (const hz of [14600, 17400]) {
      const d = byHz(low, hz);
      expect(d.pass).toBe(false);
      expect(d.levelDbfs).toBeLessThan(-60);
    }
    expect(byHz(low, 16000).pass).toBe(true);

    const ok = coreTest1(composite([A, { ...B, m: mFor(-59) }]));
    expect(ok.status).toBe("PASS");
    expect(byHz(ok, 14600).levelDbfs).toBeGreaterThan(-60);
  });

  it("rejects a wrong sample rate and a too-short buffer", () => {
    const data = composite([A, B]);
    expect(() =>
      coreTest1({ sampleRate: 44100, length: data.length, getChannelData: () => data }),
    ).toThrow(RangeError);
    expect(() => coreTest1(new Float32Array(CT1_FFT_START + CT1_FFT_N - 1))).toThrow(RangeError);
  });
});

/** Spectrum with parabolic peaks: level - c (k - v)^2 for |k - v| <= 3, else -120 dBFS. */
function handSpectrum(peaks: Array<{ hz: number; level: number }>) {
  const n = CT1_FFT_N / 2 + 1;
  const freqHz = new Float64Array(n);
  const dbfs = new Float64Array(n).fill(-120);
  for (let k = 0; k < n; k++) freqHz[k] = k * DF;
  const c = 2;
  for (const p of peaks) {
    const v = p.hz / DF;
    for (let k = Math.ceil(v - 3); k <= Math.floor(v + 3); k++) {
      dbfs[k] = Math.max(dbfs[k], p.level - c * (k - v) * (k - v));
    }
  }
  return { freqHz, dbfs };
}

const planPeaks = (shift: Record<number, number> = {}, level = -20) =>
  EXPECTED_PEAKS.map((e) => ({ hz: e.hz + (shift[e.hz] ?? 0), level }));

describe("Core Test 1: pure spectrum", () => {
  it("recovers a known parabola vertex (frequency and level)", () => {
    const r = coreTest1FromSpectrum(handSpectrum(planPeaks({ 8000: 3.3 }, -20)));
    expect(r.status).toBe("PASS");
    const d = byHz(r, 8000);
    expect(d.measuredHz).toBeCloseTo(8003.3, 6);
    expect(d.levelDbfs).toBeCloseTo(-20, 6);
  });

  it("applies the +/-10 Hz limit at the boundary", () => {
    const inside = coreTest1FromSpectrum(handSpectrum(planPeaks({ 8000: 9.99 })));
    expect(byHz(inside, 8000).pass).toBe(true);
    const outside = coreTest1FromSpectrum(handSpectrum(planPeaks({ 8000: 10.01 })));
    const d = byHz(outside, 8000);
    expect(d.found).toBe(true);
    expect(d.pass).toBe(false);
    expect(outside.status).toBe("FAIL");
  });

  it("gates on the -60 dBFS floor strictly", () => {
    expect(coreTest1FromSpectrum(handSpectrum(planPeaks({}, -59.9))).status).toBe("PASS");
    expect(coreTest1FromSpectrum(handSpectrum(planPeaks({}, -60.1))).status).toBe("FAIL");
  });

  it("reports a flat two-bin plateau as one maximum at the midpoint", () => {
    const s = handSpectrum(planPeaks());
    const k = Math.round(8000 / DF);
    s.dbfs[k - 1] = -40;
    s.dbfs[k] = -20;
    s.dbfs[k + 1] = -20;
    s.dbfs[k + 2] = -40;
    const d = byHz(coreTest1FromSpectrum(s), 8000);
    expect(d.found).toBe(true);
    expect(d.measuredHz).toBeCloseTo((k + 0.5) * DF, 6);
  });

  it("reports not found when the window has no local maximum", () => {
    const s = handSpectrum(planPeaks());
    const k = Math.round(8000 / DF);
    for (let i = k - 10; i <= k + 10; i++) s.dbfs[i] = -50 + 0.1 * (i - k); // rising ramp
    const r = coreTest1FromSpectrum(s);
    const d = byHz(r, 8000);
    expect(d.found).toBe(false);
    expect(Number.isNaN(d.measuredHz)).toBe(true);
    expect(r.status).toBe("FAIL");
  });

  it("rejects malformed spectra", () => {
    expect(() =>
      coreTest1FromSpectrum({ freqHz: new Float64Array(5), dbfs: new Float64Array(4) }),
    ).toThrow(RangeError);
  });
});
