/**
 * Task 13.4 measurement: joint Task D pass-region edges of the SHIPPED rc-mode code at carrier phases
 * 0, 15, 30 and 45 degrees. Skipped unless RRL_MEASURE_13_4 is set (it takes about a minute):
 *
 *   $env:RRL_MEASURE_13_4 = "1"; npm.cmd test -- tests/unit/detectorPassRegion.measure.test.ts
 *
 * What is measured: the Service_Test_Signal (8000 Hz, 1200 Hz tone, m 0.6, A_c 0.25) through the
 * analytic harness (`helpers/detectorHarness.ts`: analytic RF, same Butterworth SOS as the browser's
 * IIRFilterNode chain, double precision) and then the shipped `completeRenderChain` (`rcDetect` ->
 * `detectorChain` -> metrics, plus the Broadcast_Safety_Check with the Detector_Chain only).
 * Thresholds: service post-chain TE <= 0.08, eta >= 0.708, broadcast TE <= 0.10, broadcast eta >= 0.708.
 *
 * Broadcast clip: the Milestone 1 speech file `public/test-audio/speech-test.wav` (16-bit mono 22050 Hz),
 * prepared in Node exactly like `scripts/feasibility/detector.mjs` (linear-interpolation resample to
 * 48 kHz with 100 ms of leading silence, 80 Hz HPF 2nd order, 1700 Hz LPF 8th order, peak 1), then the
 * shipped `buildBroadcastCheckClipFromMessage` (m 0.8, 5 s cap). That is NOT the browser path
 * (`decodeAudioData` resampling and `renderSpeechPrefilter` through OfflineAudioContext): the browser
 * measurement is still pending. If the file cannot be loaded here the synthetic stand-in is used and
 * the log says so.
 */
import { describe, expect, it } from "vitest";
import { FS } from "../../src/config/frequencyPlan";
import { designButterworthHighpass, designButterworthLowpass } from "../../src/dsp/sos";
import type { DetectorMetrics } from "../../src/receiver/dataInterface";
import { buildBroadcastCheckClipFromMessage, type BroadcastCheckClip } from "../../src/receiver/serviceSignal";
import { applySosFloat64 } from "../../src/receiver/snr";
import type { RfBandwidthSetting } from "../../src/receiver/state";
import { clipAtPhase, serviceRender, standInClip } from "./helpers/detectorHarness";

const enabled = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.RRL_MEASURE_13_4 === "1";

async function loadRealClip(): Promise<{ clip: BroadcastCheckClip; label: string }> {
  try {
    const mod = (await import("../../public/test-audio/speech-test.wav?inline")) as { default: string };
    const b64 = mod.default.slice(mod.default.indexOf(",") + 1);
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const dv = new DataView(bytes.buffer);
    const rate = dv.getUint32(24, true);
    const bits = dv.getUint16(34, true);
    const channels = dv.getUint16(22, true);
    if (rate !== 22050 || bits !== 16 || channels !== 1) throw new Error(`unexpected WAV format ${rate}/${bits}/${channels}`);
    const nSrc = (bytes.length - 44) >> 1;
    const src = new Float64Array(nSrc);
    for (let i = 0; i < nSrc; i++) src[i] = dv.getInt16(44 + 2 * i, true) / 32768;
    const ratio = 22050 / FS;
    const nUp = Math.floor(nSrc / ratio);
    const up = new Float32Array(nUp + 4800);
    for (let i = 0; i < nUp; i++) {
      const p = i * ratio;
      const k = Math.floor(p);
      const f = p - k;
      up[4800 + i] = src[k] * (1 - f) + (src[k + 1] ?? 0) * f;
    }
    const filtered = applySosFloat64(
      [...designButterworthHighpass(FS, 80, 2), ...designButterworthLowpass(FS, 1700, 8)],
      up,
    );
    let pk = 0;
    for (const v of filtered) pk = Math.max(pk, Math.abs(v));
    for (let i = 0; i < filtered.length; i++) filtered[i] /= pk;
    return {
      clip: buildBroadcastCheckClipFromMessage(filtered, "stand-in: M1 speech test clip (Final_Broadcast not yet produced)"),
      label: `real M1 speech clip, Node preparation (${(filtered.length / FS).toFixed(2)} s, capped to 5 s)`,
    };
  } catch (e) {
    return { clip: standInClip(5), label: `SYNTHETIC stand-in (real WAV not loadable in Node: ${String(e)})` };
  }
}

const GRID_LO = 100;
const GRID_HI = 450;
const COARSE = 5;

interface Edges {
  joint: [number, number] | null;
  svcTe: [number, number] | null;
  svcEta: [number, number] | null;
  bcTe: [number, number] | null;
  bcEta: [number, number] | null;
}

function measureEdges(
  baseClip: BroadcastCheckClip,
  phaseDeg: number,
  setting: RfBandwidthSetting,
  log: (s: string) => void,
): Edges {
  const phase = (phaseDeg * Math.PI) / 180;
  const clip = clipAtPhase(baseClip, phase);
  const cache = new Map<number, DetectorMetrics>();
  const get = (tau: number): DetectorMetrics => {
    let m = cache.get(tau);
    if (!m) {
      const out = serviceRender({ detectorMode: "rc", detectorTauUs: tau, rfBandwidthSetting: setting }, clip, phase);
      if (!out.rc || !out.rc.metrics) throw new Error(`no metrics at tau ${tau}`);
      m = out.rc.metrics;
      cache.set(tau, m);
    }
    return m;
  };
  const preds: Record<keyof Edges, (m: DetectorMetrics) => boolean> = {
    svcTe: (m) => m.trackingErrorPost <= 0.08,
    svcEta: (m) => m.efficiency >= 0.708,
    bcTe: (m) => m.broadcastTrackingErrorPost <= 0.1,
    bcEta: (m) => m.broadcastEfficiency >= 0.708,
    joint: (m) =>
      m.trackingErrorPost <= 0.08 && m.efficiency >= 0.708 && m.broadcastTrackingErrorPost <= 0.1 && m.broadcastEfficiency >= 0.708,
  };
  const edgesOf = (pred: (m: DetectorMetrics) => boolean): [number, number] | null => {
    const coarse: number[] = [];
    for (let t = GRID_LO; t <= GRID_HI; t += COARSE) if (pred(get(t))) coarse.push(t);
    if (coarse.length === 0) return null;
    const first = coarse[0];
    const last = coarse[coarse.length - 1];
    for (let t = first; t <= last; t += COARSE) if (!pred(get(t))) throw new Error(`pass region not contiguous at ${t}`);
    let lo = first;
    for (let t = Math.max(GRID_LO, first - COARSE + 1); t < first; t++) if (pred(get(t))) { lo = t; break; }
    let hi = last;
    for (let t = Math.min(GRID_HI, last + COARSE - 1); t > last; t--) if (pred(get(t))) { hi = t; break; }
    return [lo, hi];
  };
  const edges: Edges = {
    joint: edgesOf(preds.joint),
    svcTe: edgesOf(preds.svcTe),
    svcEta: edgesOf(preds.svcEta),
    bcTe: edgesOf(preds.bcTe),
    bcEta: edgesOf(preds.bcEta),
  };
  log(`MEASURE13.4 phase ${phaseDeg} deg, ${setting}: ${JSON.stringify(edges)}`);
  return edges;
}

describe.skipIf(!enabled)("Task D joint pass region (measurement, shipped rc-mode code)", () => {
  it("measures the edges at carrier phases 0, 15, 30, 45 degrees", async () => {
    const lines: string[] = [];
    const log = (s: string): void => {
      lines.push(s);
    };
    const { clip, label } = await loadRealClip();
    log(`MEASURE13.4 broadcast clip: ${label}; clip ${(clip.rf.length / FS).toFixed(2)} s; grid ${GRID_LO}..${GRID_HI} us, coarse ${COARSE} us then 1 us at the edges`);
    const results: Record<string, Edges> = {};
    for (const ph of [0, 15, 30, 45]) results[`medium@${ph}`] = measureEdges(clip, ph, "medium", log);
    for (const setting of ["wide", "narrow"] as const) results[`${setting}@0`] = measureEdges(clip, 0, setting, log);
    log(`MEASURE13.4 JSON ${JSON.stringify(results)}`);
    console.log(lines.join("\n"));
    const j0 = results["medium@0"].joint;
    expect(j0).not.toBeNull();
    expect(j0![0]).toBeGreaterThan(100);
    expect(j0![1]).toBeLessThan(450);
  }, 1_200_000);
});
