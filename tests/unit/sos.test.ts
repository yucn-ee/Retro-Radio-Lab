import { describe, expect, it } from "vitest";
import {
  butterworthQs,
  designButterworthBandpass,
  designButterworthHighpass,
  designButterworthLowpass,
  maxPoleRadius,
  sosResponse,
  type Sos,
} from "../../src/dsp/sos";

const FS = 48000;
// Values below are the TypeScript analytic frequency response (double precision),
// not browser IIRFilterNode measurements. `note` prints them for the dev log.
const note = (s: string) => console.log(s);

const db = (sos: Sos, f: number) => sosResponse(sos, FS, Float64Array.of(f)).magDb[0] as number;

/** Independent stability check: Jury triangle for z^2 + a1 z + a2 (real coefficients). */
function insideUnitCircleJury(a1: number, a2: number): boolean {
  return Math.abs(a2) < 1 && Math.abs(a1) < 1 + a2;
}

/** Independent pole radius: roots of z^2 + a1 z + a2 via the quadratic formula. */
function poleRadii(a1: number, a2: number): number[] {
  const disc = a1 * a1 - 4 * a2;
  if (disc < 0) return [Math.sqrt(a2), Math.sqrt(a2)];
  const r = Math.sqrt(disc);
  return [Math.abs((-a1 + r) / 2), Math.abs((-a1 - r) / 2)];
}

function expectStable(sos: Sos): void {
  for (const sec of sos) {
    for (const c of sec) expect(Number.isFinite(c)).toBe(true);
    const [, , , a1, a2] = sec;
    expect(insideUnitCircleJury(a1, a2)).toBe(true);
    for (const r of poleRadii(a1, a2)) expect(r).toBeLessThan(1);
  }
}

/** Closed-form analog-prototype magnitude (dB) of a bilinear Butterworth band-pass. */
function bandpassClosedFormDb(f: number, f1: number, f2: number, n: number): number {
  const warp = (x: number) => 2 * FS * Math.tan((Math.PI * x) / FS);
  const w1 = warp(f1);
  const w2 = warp(f2);
  const w0 = Math.sqrt(w1 * w2);
  const om = warp(f);
  const x = (om * om - w0 * w0) / (om * (w2 - w1));
  return -10 * Math.log10(1 + Math.pow(Math.abs(x), 2 * n));
}
const lowpassClosedFormDb = (f: number, fc: number, n: number) => {
  const warp = (x: number) => 2 * FS * Math.tan((Math.PI * x) / FS);
  return -10 * Math.log10(1 + Math.pow(warp(f) / warp(fc), 2 * n));
};
const highpassClosedFormDb = (f: number, fc: number, n: number) => {
  const warp = (x: number) => 2 * FS * Math.tan((Math.PI * x) / FS);
  return -10 * Math.log10(1 + Math.pow(warp(fc) / warp(f), 2 * n));
};

const A = designButterworthBandpass(FS, 5500, 10500, 4);
const B = designButterworthBandpass(FS, 13500, 18500, 4);
const THREE_DB = -3.0103;

describe("4-section band-pass A (8 kHz) and B (16 kHz)", () => {
  it("has center and sideband gains near 0 dB (design table)", () => {
    expect(db(A, 8000)).toBeCloseTo(0, 1);
    expect(Math.abs(db(A, 7000) - -0.0)).toBeLessThan(0.05);
    expect(Math.abs(db(A, 9000) - -0.009)).toBeLessThan(0.05);
    expect(Math.abs(db(B, 16000))).toBeLessThan(0.05);
    expect(Math.abs(db(B, 14600) - -0.079)).toBeLessThan(0.05);
    expect(Math.abs(db(B, 17400) - -0.01)).toBeLessThan(0.05);
    note(
      `A gains 7k/8k/9k: ${db(A, 7000).toFixed(4)} / ${db(A, 8000).toFixed(4)} / ${db(A, 9000).toFixed(4)} dB; ` +
        `B gains 14.6k/16k/17.4k: ${db(B, 14600).toFixed(4)} / ${db(B, 16000).toFixed(4)} / ${db(B, 17400).toFixed(4)} dB`,
    );
  });

  it("is -3.0103 dB at the edge frequencies (+/-0.05 dB)", () => {
    const edges: Array<[Sos, number]> = [
      [A, 5500],
      [A, 10500],
      [B, 13500],
      [B, 18500],
    ];
    for (const [sos, f] of edges) {
      expect(Math.abs(db(sos, f) - THREE_DB)).toBeLessThan(0.05);
      note(`edge ${f} Hz: ${db(sos, f).toFixed(4)} dB`);
    }
  });

  it("meets ACR >= 30 dB and is within 1 dB of the 43.50 dB design value", () => {
    const acrA = db(A, 8000) - db(A, 16000);
    const acrB = db(B, 16000) - db(B, 8000);
    note(`ACR(A) = ${acrA.toFixed(3)} dB, ACR(B) = ${acrB.toFixed(3)} dB`);
    for (const acr of [acrA, acrB]) {
      expect(acr).toBeGreaterThanOrEqual(30);
      expect(Math.abs(acr - 43.5)).toBeLessThanOrEqual(1);
    }
  });

  it("has all poles inside the unit circle (independent check) and max radius ~0.9080", () => {
    expectStable(A);
    expectStable(B);
    expect(A).toHaveLength(4);
    expect(B).toHaveLength(4);
    expect(Math.abs(maxPoleRadius(A) - 0.908)).toBeLessThan(1e-3);
    expect(Math.abs(maxPoleRadius(B) - 0.908)).toBeLessThan(1e-3);
    note(`max pole radius A = ${maxPoleRadius(A).toFixed(5)}, B = ${maxPoleRadius(B).toFixed(5)}`);
  });

  it("matches the closed-form analog-prototype response within 0.01 dB", () => {
    for (const f of [3000, 5500, 8000, 10500, 14000, 16000, 20000]) {
      expect(Math.abs(db(A, f) - bandpassClosedFormDb(f, 5500, 10500, 4))).toBeLessThan(0.01);
    }
    for (const f of [3000, 8000, 13500, 16000, 18500, 21000]) {
      expect(Math.abs(db(B, f) - bandpassClosedFormDb(f, 13500, 18500, 4))).toBeLessThan(0.01);
    }
  });

  it("sosResponse agrees with direct polynomial evaluation at e^{jw}", () => {
    const f = 6200;
    const w = (2 * Math.PI * f) / FS;
    let re = 1;
    let im = 0;
    for (const [b0, b1, b2, a1, a2] of A) {
      const nr = b0 + b1 * Math.cos(w) + b2 * Math.cos(2 * w);
      const ni = -b1 * Math.sin(w) - b2 * Math.sin(2 * w);
      const dr = 1 + a1 * Math.cos(w) + a2 * Math.cos(2 * w);
      const di = -a1 * Math.sin(w) - a2 * Math.sin(2 * w);
      const d2 = dr * dr + di * di;
      const hr = (nr * dr + ni * di) / d2;
      const hi = (ni * dr - nr * di) / d2;
      [re, im] = [re * hr - im * hi, re * hi + im * hr];
    }
    const resp = sosResponse(A, FS, Float64Array.of(f));
    expect(resp.magDb[0]).toBeCloseTo(20 * Math.log10(Math.hypot(re, im)), 9);
    expect(resp.phaseRad[0]).toBeCloseTo(Math.atan2(im, re), 9);
  });
});

describe("Butterworth Q values", () => {
  const close = (got: number[], want: number[]) => {
    expect(got).toHaveLength(want.length);
    got.forEach((g, i) => expect(Math.abs(g - (want[i] as number))).toBeLessThan(1e-6));
  };
  it("matches the design tables", () => {
    close(butterworthQs(2), [0.7071068]);
    close(butterworthQs(4), [0.5411961, 1.306563]);
    close(butterworthQs(8), [0.5097956, 0.6013449, 0.8999762, 2.5629154]);
  });
});

describe("detector, DC-block and speech filters", () => {
  const near = (actual: number, want: number, tol = 0.1) =>
    expect(Math.abs(actual - want)).toBeLessThan(tol);

  it("4th-order 2500 Hz low-pass matches the design table", () => {
    const lp = designButterworthLowpass(FS, 2500, 4);
    near(db(lp, 2500), -3.01);
    near(db(lp, 2000), -0.66);
    near(db(lp, 8000), -43.5);
    near(db(lp, 16000), -81.7);
    expectStable(lp);
    note(
      `LPF4/2500: 2000=${db(lp, 2000).toFixed(3)} 2500=${db(lp, 2500).toFixed(3)} 8000=${db(lp, 8000).toFixed(3)} 16000=${db(lp, 16000).toFixed(3)} dB`,
    );
    for (const f of [1000, 2500, 6600, 8000, 16000]) {
      expect(Math.abs(db(lp, f) - lowpassClosedFormDb(f, 2500, 4))).toBeLessThan(0.01);
    }
  });

  it("2nd-order 20 Hz high-pass matches the design table", () => {
    const hp = designButterworthHighpass(FS, 20, 2);
    near(db(hp, 20), -3.01);
    near(db(hp, 100), -0.007, 0.01);
    expectStable(hp);
    note(`HPF2/20: 20=${db(hp, 20).toFixed(4)} 100=${db(hp, 100).toFixed(4)} dB`);
    for (const f of [5, 20, 100, 1000]) {
      expect(Math.abs(db(hp, f) - highpassClosedFormDb(f, 20, 2))).toBeLessThan(0.01);
    }
  });

  it("8th-order 1700 Hz speech low-pass matches the design table", () => {
    const sp = designButterworthLowpass(FS, 1700, 8);
    const table: Array<[number, number]> = [
      [1500, -0.54],
      [1700, -3.01],
      [2000, -11.7],
      [2500, -27.1],
      [5500, -84.4],
    ];
    for (const [f, want] of table) near(db(sp, f), want);
    expectStable(sp);
    note(`LPF8/1700: ${table.map(([f]) => `${f}=${db(sp, f).toFixed(3)}`).join(" ")} dB`);
    for (const f of [1000, 1700, 2500]) {
      expect(Math.abs(db(sp, f) - lowpassClosedFormDb(f, 1700, 8))).toBeLessThan(0.01);
    }
  });
});

describe("real-pole pairing (wide bands)", () => {
  const cases: Array<[number, number, number]> = [
    [500, 20000, 3],
    [100, 23000, 3],
  ];
  it.each(cases)("band %d-%d Hz, %d sections", (f1, f2, n) => {
    const sos = designButterworthBandpass(FS, f1, f2, n);
    expect(sos).toHaveLength(n);
    expectStable(sos);
    const realPairs = sos.filter(([, , , a1, a2]) => a1 * a1 - 4 * a2 >= 0).length;
    note(`wide ${f1}-${f2}/${n}: real-pole sections=${realPairs}, max radius=${maxPoleRadius(sos).toFixed(4)}`);
    expect(realPairs).toBeGreaterThanOrEqual(1);
    const warp = (x: number) => 2 * FS * Math.tan((Math.PI * x) / FS);
    const fc = (FS / Math.PI) * Math.atan(Math.sqrt(warp(f1) * warp(f2)) / (2 * FS));
    expect(Math.abs(db(sos, fc))).toBeLessThan(0.01);
    expect(Math.abs(db(sos, f1) - THREE_DB)).toBeLessThan(0.05);
    expect(Math.abs(db(sos, f2) - THREE_DB)).toBeLessThan(0.05);
  });
});

describe("invalid inputs throw RangeError", () => {
  const bp = (fs: number, f1: number, f2: number, n: number) => () =>
    designButterworthBandpass(fs, f1, f2, n);
  it("band-pass", () => {
    expect(bp(FS, 0, 5000, 4)).toThrow(RangeError);
    expect(bp(FS, -1, 5000, 4)).toThrow(RangeError);
    expect(bp(FS, 5000, 5000, 4)).toThrow(RangeError);
    expect(bp(FS, 6000, 5000, 4)).toThrow(RangeError);
    expect(bp(FS, 5000, 24000, 4)).toThrow(RangeError);
    expect(bp(FS, 5000, 30000, 4)).toThrow(RangeError);
    expect(bp(NaN, 5000, 6000, 4)).toThrow(RangeError);
    expect(bp(Infinity, 5000, 6000, 4)).toThrow(RangeError);
    expect(bp(FS, NaN, 6000, 4)).toThrow(RangeError);
    expect(bp(FS, 5000, Infinity, 4)).toThrow(RangeError);
    expect(bp(FS, 5000, 6000, 0)).toThrow(RangeError);
    expect(bp(FS, 5000, 6000, 2.5)).toThrow(RangeError);
  });
  it("low-pass and high-pass", () => {
    for (const design of [designButterworthLowpass, designButterworthHighpass]) {
      expect(() => design(FS, 0, 2)).toThrow(RangeError);
      expect(() => design(FS, 24000, 2)).toThrow(RangeError);
      expect(() => design(FS, 30000, 2)).toThrow(RangeError);
      expect(() => design(FS, NaN, 2)).toThrow(RangeError);
      expect(() => design(FS, 1000, 0)).toThrow(RangeError);
      expect(() => design(FS, 1000, 3)).toThrow(RangeError);
      expect(() => design(NaN, 1000, 2)).toThrow(RangeError);
    }
    expect(() => butterworthQs(5)).toThrow(RangeError);
  });
});
