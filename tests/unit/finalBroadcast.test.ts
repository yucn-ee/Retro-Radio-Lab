import { describe, expect, it } from "vitest";
import { FS } from "../../src/config/frequencyPlan";
import {
  DIRECTIONAL_ANTENNA_POLICY,
  FINAL_BROADCAST_INPUT_LABEL,
  FINAL_BROADCAST_LABEL,
  FINAL_BROADCAST_STAND_IN_SOURCE,
  FinalBroadcastCancelledError,
  createFinalBroadcastPrerender,
  finalBroadcastParamsOf,
  renderFinalBroadcast,
  type FinalBroadcastResult,
  type FinalBroadcastState,
} from "../../src/receiver";

// Task 16.2 (Req 6.9, 6.10, 6.12, 6.13). Node, pure TypeScript chain.
//
// The message is a REPRODUCIBLE TEST SIGNAL, not broadcast material: two tones, 400 Hz at 0.5 and
// 1000 Hz at 0.3 (peak 0.8), both an integer number of cycles in every 0.1 s, so their amplitudes can be
// fitted exactly. It stands in for the Nov. 4 sign-off, which is still being produced.
//
// Quality metric (test-only): "tone-fit SINAD". Over the judged window, least-squares fit of DC plus
// sin/cos at 400 and 1000 Hz to the output; SINAD = 10 log10(P_fit / P_residual). The residual holds
// noise, hiss, the whistle and every distortion product (diagonal clipping included). It does not
// depend on the chain delay (the fit has free phase).

const TONES = [
  { hz: 400, a: 0.5 },
  { hz: 1000, a: 0.3 },
] as const;
const TEST_SIGNAL_SOURCE = "test signal: 400 Hz + 1000 Hz tones (task 16.2), not broadcast material";

function testMessage(seconds: number): Float32Array {
  const x = new Float32Array(Math.round(seconds * FS));
  for (let i = 0; i < x.length; i++) {
    let v = 0;
    for (const t of TONES) v += t.a * Math.sin((2 * Math.PI * t.hz * i) / FS);
    x[i] = v;
  }
  return x;
}

/** Solves the small normal-equation system A c = b (Gaussian elimination with partial pivoting). */
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = c + 1; r < n; r++) {
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = m[r][n];
    for (let k = r + 1; k < n; k++) s -= m[r][k] * x[k];
    x[r] = s / m[r][r];
  }
  return x;
}

/** Tone-fit SINAD in dB over [start, end). */
function toneFitSinadDb(y: Float32Array, start: number, end: number): number {
  const basis = (i: number): number[] => {
    const v = [1];
    for (const t of TONES) {
      const w = (2 * Math.PI * t.hz * i) / FS;
      v.push(Math.sin(w), Math.cos(w));
    }
    return v;
  };
  const k = 1 + 2 * TONES.length;
  const ata = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const atb = new Array<number>(k).fill(0);
  for (let i = start; i < end; i++) {
    const v = basis(i);
    for (let r = 0; r < k; r++) {
      atb[r] += v[r] * y[i];
      for (let c = 0; c < k; c++) ata[r][c] += v[r] * v[c];
    }
  }
  const coef = solve(ata, atb);
  let pFit = 0;
  let pRes = 0;
  for (let i = start; i < end; i++) {
    const v = basis(i);
    let fit = 0;
    for (let r = 0; r < k; r++) fit += coef[r] * v[r];
    const ac = fit - coef[0];
    pFit += ac * ac;
    pRes += (y[i] - fit) ** 2;
  }
  return 10 * Math.log10(pFit / pRes);
}

const SECONDS = 1.5;
const WIN_START = 9600; // skip 200 ms of filter start-up
const WIN_END = Math.round(SECONDS * FS) - 4800; // and the last 100 ms
const MSG = testMessage(SECONDS);

/** Player calibration that passes Task B to E: dial 1080, MEDIUM, Tau 200 us, cutoff 2000 Hz. */
const CALIBRATED: FinalBroadcastState = {
  power: true,
  tuningKhz: 1080,
  rfBandwidthSetting: "medium",
  detectorTauUs: 200,
  audioLpfCutoffHz: 2000,
};

const cache = new Map<string, FinalBroadcastResult>();
async function render(patch: Partial<FinalBroadcastState> = {}): Promise<FinalBroadcastResult> {
  const key = JSON.stringify(patch);
  const hit = cache.get(key);
  if (hit) return hit;
  const r = await renderFinalBroadcast({ ...CALIBRATED, ...patch }, MSG, { messageSource: TEST_SIGNAL_SOURCE });
  if (r === null) throw new Error("render expected");
  cache.set(key, r);
  return r;
}
const sinad = async (patch: Partial<FinalBroadcastState> = {}): Promise<number> =>
  toneFitSinadDb((await render(patch)).samples, WIN_START, WIN_END);

describe("Final_Broadcast goes through the full AM chain (Req 6.9, 6.10)", () => {
  it("labels the output as an AM pipeline render, records the message source and never holds the message", async () => {
    const r = await render();
    expect(r.label).toBe(FINAL_BROADCAST_LABEL);
    expect(r.inputLabel).toBe(FINAL_BROADCAST_INPUT_LABEL);
    expect(r.messageSource).toBe(TEST_SIGNAL_SOURCE);
    expect(r.lengthSamples).toBe(MSG.length);
    expect(r.samples).not.toBe(MSG);
    for (const v of Object.values(r)) expect(v).not.toBe(MSG);
    let peak = 0;
    for (let i = 4800; i < r.samples.length; i++) {
      expect(Number.isFinite(r.samples[i])).toBe(true);
      peak = Math.max(peak, Math.abs(r.samples[i]));
    }
    expect(peak).toBeGreaterThan(0.3);
    expect(peak).toBeLessThan(1);
  });

  it("is not the clean source: the receiver adds residual noise, hiss and chain delay", async () => {
    const r = await render();
    // A clean copy of the message would fit the two tones almost exactly (> 100 dB).
    expect(toneFitSinadDb(MSG, WIN_START, WIN_END)).toBeGreaterThan(100);
    const s = toneFitSinadDb(r.samples, WIN_START, WIN_END);
    expect(s).toBeLessThan(60);
    // Sample-by-sample the output is not a scaled copy of the message (the chain delays it).
    let num = 0;
    let den = 0;
    for (let i = WIN_START; i < WIN_END; i++) {
      num += r.samples[i] * MSG[i];
      den += MSG[i] * MSG[i];
    }
    const g = num / den;
    let err = 0;
    for (let i = WIN_START; i < WIN_END; i++) err += (r.samples[i] - g * MSG[i]) ** 2;
    expect(err / (g * g * den)).toBeGreaterThan(0.01);
  });

  it("uses the player's calibration: tuning, RF setting, Tau and cutoff each change the output", async () => {
    const base = (await render()).samples;
    for (const patch of [
      { tuningKhz: 1081 },
      { rfBandwidthSetting: "wide" as const },
      { detectorTauUs: 300 },
      { audioLpfCutoffHz: 2400 },
    ]) {
      const other = (await render(patch)).samples;
      expect(Array.from(other.slice(20000, 20100)), JSON.stringify(patch)).not.toEqual(Array.from(base.slice(20000, 20100)));
    }
  });

  it("records the calibration that ran (filter centre follows the dial)", async () => {
    const r = await render({ tuningKhz: 1082 });
    expect(r.params).toMatchObject({
      tuningKhz: 1082,
      onBand: true,
      stationId: "A",
      rfCentreHz: 8800,
      rfBandwidthSetting: "medium",
      antennaGains: { A: 1, B: 1 },
      detectorTauUs: 200,
      audioLpfCutoffHz: 2000,
    });
  });

  it("uses the MVP fixed antenna: antennaAngleDeg has no effect; the directional policy is opt-in only", async () => {
    const a = await renderFinalBroadcast({ ...CALIBRATED, antennaAngleDeg: 0 }, MSG);
    const b = await renderFinalBroadcast({ ...CALIBRATED, antennaAngleDeg: 120 }, MSG);
    expect(Array.from(b!.samples)).toEqual(Array.from(a!.samples));
    expect(a!.params.antennaGains).toEqual({ A: 1, B: 1 });
    const d = await renderFinalBroadcast({ ...CALIBRATED, antennaAngleDeg: 120 }, MSG, { antenna: DIRECTIONAL_ANTENNA_POLICY });
    expect(d!.params.antennaGains.A).toBeCloseTo(0.05, 9);
    expect(Array.from(d!.samples.slice(20000, 20100))).not.toEqual(Array.from(a!.samples.slice(20000, 20100)));
  });

  it("off-band and Station B tuning do not deliver the message (noise only / the whistle station)", async () => {
    const good = await sinad();
    for (const tuningKhz of [1085, 820]) {
      const r = await render({ tuningKhz });
      expect(r.params.onBand).toBe(false);
      expect(await sinad({ tuningKhz })).toBeLessThan(good - 20);
    }
    const b = await render({ tuningKhz: 1090 });
    expect(b.params.stationId).toBe("B");
    expect(await sinad({ tuningKhz: 1090 })).toBeLessThan(good - 20);
  });

  it("renders nothing when the radio is off and validates the calibration before heavy work", async () => {
    expect(await renderFinalBroadcast({ ...CALIBRATED, power: false }, MSG)).toBeNull();
    await expect(renderFinalBroadcast({ ...CALIBRATED, detectorTauUs: 10 }, MSG)).rejects.toThrow(RangeError);
    await expect(renderFinalBroadcast({ ...CALIBRATED, audioLpfCutoffHz: 7000 }, MSG)).rejects.toThrow(RangeError);
    await expect(renderFinalBroadcast(CALIBRATED, new Float32Array(100))).rejects.toThrow(RangeError);
    const bad = MSG.slice();
    bad[5000] = 1.5;
    await expect(renderFinalBroadcast(CALIBRATED, bad)).rejects.toThrow(RangeError);
  });
});

describe("Task D and E passing settings keep the broadcast quality (task 16.2)", () => {
  it("every corner of the measured Task D x Task E pass regions gives a clean broadcast", async () => {
    const rows: string[] = [];
    for (const detectorTauUs of [170, 330]) {
      for (const audioLpfCutoffHz of [1750, 2400]) {
        const s = await sinad({ detectorTauUs, audioLpfCutoffHz });
        rows.push(`tau ${detectorTauUs} us, cutoff ${audioLpfCutoffHz} Hz: ${s.toFixed(2)} dB`);
        expect(s, `tau ${detectorTauUs}, cutoff ${audioLpfCutoffHz}`).toBeGreaterThanOrEqual(15);
      }
    }
    // eslint-disable-next-line no-console
    console.log(`[task 16.2] tone-fit SINAD, MEDIUM dial 1080, Task D x E corners: ${rows.join(" | ")}`);
  });

  it("failing settings are measurably worse: clipping Tau, hissy cutoff, WIDE whistle", async () => {
    const good = await sinad();
    const clipping = await sinad({ detectorTauUs: 1000 }); // default Tau, Task D NOT_YET (diagonal clipping)
    const hissy = await sinad({ audioLpfCutoffHz: 6000 }); // default cutoff, Task E NOT_YET (hiss)
    const wide = await sinad({ rfBandwidthSetting: "wide" }); // Task C NOT_YET (whistle)
    // eslint-disable-next-line no-console
    console.log(
      `[task 16.2] tone-fit SINAD: calibrated ${good.toFixed(2)} dB, Tau 1000 us ${clipping.toFixed(2)} dB, ` +
        `cutoff 6000 Hz ${hissy.toFixed(2)} dB, WIDE ${wide.toFixed(2)} dB`,
    );
    expect(good).toBeGreaterThanOrEqual(15);
    expect(good).toBeGreaterThan(clipping + 3);
    // Estimated difference about 3 dB (hiss 3-6 kHz at about -22 dB re voice adds to the RF noise floor).
    expect(good).toBeGreaterThan(hissy + 1.5);
    expect(good).toBeGreaterThan(wide + 3);
  });
});

describe("pre-render: loading state, cancellation and stale results (Req 6.12, 6.13)", () => {
  const msgLoader = async (): Promise<Float32Array> => MSG;

  it("goes idle -> loading -> ready; the stand-in source is recorded with the default label", async () => {
    const pre = createFinalBroadcastPrerender(() => CALIBRATED, { loadMessage: msgLoader, messageSource: TEST_SIGNAL_SOURCE });
    const seen: string[] = [];
    pre.subscribe((s) => seen.push(s));
    expect(pre.status()).toBe("idle");
    const p = pre.ready();
    expect(pre.status()).toBe("loading");
    expect(pre.result()).toBeNull();
    expect(pre.start()).toBe(p);
    const r = await p;
    expect(pre.status()).toBe("ready");
    expect(pre.result()).toBe(r);
    expect(r!.messageSource).toBe(TEST_SIGNAL_SOURCE);
    expect(seen).toEqual(["loading", "ready"]);
    expect(FINAL_BROADCAST_STAND_IN_SOURCE).toContain("stand-in");
  });

  it("cancel while loading: the promise rejects, the result is never published, a new start renders again", async () => {
    const pre = createFinalBroadcastPrerender(() => CALIBRATED, { loadMessage: msgLoader });
    const p = pre.start();
    pre.cancel();
    await expect(p).rejects.toBeInstanceOf(FinalBroadcastCancelledError);
    expect(pre.status()).toBe("cancelled");
    expect(pre.result()).toBeNull();
    expect(pre.error()).toBeNull();
    const r = await pre.start();
    expect(pre.status()).toBe("ready");
    expect(pre.result()).toBe(r);
  });

  it("a superseded run never overwrites the newer one (restart while the message is still loading)", async () => {
    let state: FinalBroadcastState = CALIBRATED;
    let releaseFirst: (m: Float32Array) => void = () => undefined;
    let calls = 0;
    const pre = createFinalBroadcastPrerender(() => state, {
      loadMessage: () => {
        calls++;
        if (calls === 1) return new Promise<Float32Array>((res) => (releaseFirst = res));
        return Promise.resolve(MSG);
      },
    });
    const first = pre.start();
    state = { ...CALIBRATED, detectorTauUs: 300 };
    const second = pre.restart();
    releaseFirst(MSG);
    await expect(first).rejects.toBeInstanceOf(FinalBroadcastCancelledError);
    const r = await second;
    expect(pre.status()).toBe("ready");
    expect(pre.result()).toBe(r);
    expect(r!.params.detectorTauUs).toBe(300);
  });

  it("isStale after a calibration change or power off; restart renders the live state", async () => {
    let state: FinalBroadcastState = CALIBRATED;
    const pre = createFinalBroadcastPrerender(() => state, { loadMessage: msgLoader });
    await pre.ready();
    expect(pre.isStale()).toBe(false);
    state = { ...CALIBRATED, antennaAngleDeg: 90 }; // fixed antenna: not a calibration change
    expect(pre.isStale()).toBe(false);
    state = { ...CALIBRATED, audioLpfCutoffHz: 2200 };
    expect(pre.isStale()).toBe(true);
    const r = await pre.restart();
    expect(pre.isStale()).toBe(false);
    expect(r!.params.audioLpfCutoffHz).toBe(2200);
    state = { ...state, power: false };
    expect(pre.isStale()).toBe(true);
  });

  it("an error is reported once and a later start retries", async () => {
    let fail = true;
    const pre = createFinalBroadcastPrerender(() => CALIBRATED, {
      loadMessage: async () => {
        if (fail) throw new Error("clip missing");
        return MSG;
      },
    });
    await expect(pre.start()).rejects.toThrow("clip missing");
    expect(pre.status()).toBe("error");
    expect(String(pre.error())).toContain("clip missing");
    fail = false;
    await pre.start();
    expect(pre.status()).toBe("ready");
  });

  it("an aborted signal cancels a direct render", async () => {
    const ctl = new AbortController();
    ctl.abort();
    await expect(renderFinalBroadcast(CALIBRATED, MSG, { signal: ctl.signal })).rejects.toBeInstanceOf(
      FinalBroadcastCancelledError,
    );
    const ctl2 = new AbortController();
    const p = renderFinalBroadcast(CALIBRATED, MSG, { signal: ctl2.signal });
    setTimeout(() => ctl2.abort(), 0);
    await expect(p).rejects.toBeInstanceOf(FinalBroadcastCancelledError);
  });

  it("params of a state are pure and match what a render records", async () => {
    expect(finalBroadcastParamsOf(CALIBRATED)).toEqual((await render()).params);
  });
});

describe("35 s Final_Broadcast in Node (time is informational; Chrome measurement is task 10.4)", () => {
  it("renders 35 s of the test signal end to end, finite and labelled; a cancel mid-render stops it", async () => {
    const msg = testMessage(35);
    const t0 = performance.now();
    const r = await renderFinalBroadcast(CALIBRATED, msg, { messageSource: TEST_SIGNAL_SOURCE });
    const ms = performance.now() - t0;
    expect(r!.lengthSamples).toBe(35 * FS);
    expect(r!.durationS).toBe(35);
    for (let i = 4800; i < r!.samples.length; i += 97) expect(Number.isFinite(r!.samples[i])).toBe(true);
    const tail = toneFitSinadDb(r!.samples, 30 * FS, 34 * FS);
    // eslint-disable-next-line no-console
    console.log(`[task 16.2] 35 s render in Node: ${ms.toFixed(0)} ms (renderMs ${r!.renderMs.toFixed(0)}), SINAD 30-34 s ${tail.toFixed(2)} dB`);
    expect(tail).toBeGreaterThanOrEqual(15);

    const ctl = new AbortController();
    const p = renderFinalBroadcast(CALIBRATED, msg, { signal: ctl.signal });
    setTimeout(() => ctl.abort(), 0);
    await expect(p).rejects.toBeInstanceOf(FinalBroadcastCancelledError);
  }, 120_000);
});
