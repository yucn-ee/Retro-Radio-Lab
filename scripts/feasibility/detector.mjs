// NON-SHIPPED. Task D feasibility: RC detector ripple/clipping on candidate service signals,
// then the same tau on the final broadcast chain (speech proxy = public/test-audio/speech-test.wav).
import fs from "node:fs";
import {
  FS, TWO_PI, applySos, toneStation, bufferStation, rcDetector, mulberry32,
  designButterworthLowpass, designButterworthHighpass, fmt, db20, toneAmp,
} from "./lib.mjs";

const out = [];
const log = (s = "") => out.push(s);
const AC = 0.25;

function ripple(y, fc, start, end) {
  const P = Math.round(FS / fc);
  let mean = 0;
  for (let i = start; i < end; i++) mean += y[i];
  mean /= end - start;
  // boxcar over one carrier period removes the carrier-frequency component exactly
  let mn = 1e9, mx = -1e9;
  for (let i = start + P; i < end - P; i++) {
    let s = 0;
    for (let k = -Math.floor(P / 2); k < P - Math.floor(P / 2); k++) s += y[i + k];
    const r = y[i] - s / P;
    if (r < mn) mn = r;
    if (r > mx) mx = r;
  }
  return (mx - mn) / mean;
}
function trackErr(y, e, start, end) {
  let my = 0, me = 0;
  for (let i = start; i < end; i++) { my += y[i]; me += e[i]; }
  my /= end - start; me /= end - start;
  let sye = 0, see = 0;
  for (let i = start; i < end; i++) { sye += (y[i] - my) * (e[i] - me); see += (e[i] - me) ** 2; }
  const g = sye / see;
  let num = 0, den = 0;
  for (let i = start; i < end; i++) { const r = g * (e[i] - me); num += (y[i] - my - r) ** 2; den += r * r; }
  return Math.sqrt(num / den);
}
const tauGrid = [];
for (let t = 20; t <= 6000; t *= 1.12) tauGrid.push(Math.round(t));

// Modes (env OPTB): unset/"sweep" = history tables + Option B sweep; "joint" = joint pass regions on a fine grid;
// "pick" = service candidates near the broadcast knee; "final" = full table for SVC_FM/SVC_M;
// "phase2" = pass-region edges vs carrier phase (T_SVC, T_FB, ETA_MIN, SVC list); "phase" = per-tau phase table.
// The history section below (first review) uses the UNALIGNED tracking error and is kept for reference only.
// ---------- service signal candidates ----------
log("## Task D service-signal candidates (N=48000, window 4800..28799, Ac=0.25)");
log("analytic: tau_clip = sqrt(1-m^2)/(m 2 pi fm); ripple droop ~ T_c/tau");
const N = 48000, S0 = 4800, S1 = 28800;
const cands = [];
for (const fc of [8000, 12000, 16000]) {
  for (const [fm, m] of [[450, 0.5], [300, 0.5], [200, 0.4], [150, 0.4], [200, 0.3], [250, 0.4], [100, 0.4]]) cands.push([fc, fm, m]);
}
const results = [];
for (const [fc, fm, m] of cands) {
  const x = toneStation(N, fc, fm, AC, m, 0);
  const e = new Float64Array(N);
  for (let i = 0; i < N; i++) e[i] = AC * (1 + m * Math.sin(TWO_PI * fm * i / FS));
  const rows = tauGrid.map((tau) => {
    const y = rcDetector(x, tau);
    return { tau, rip: ripple(y, fc, S0, S1), te: trackErr(y, e, S0, S1) };
  });
  const passRows = rows.filter((r) => r.rip <= 0.08 && r.te <= 0.08);
  const lo = passRows.length ? passRows[0].tau : null;
  const hi = passRows.length ? passRows[passRows.length - 1].tau : null;
  const tauClip = (Math.sqrt(1 - m * m) / (m * TWO_PI * fm)) * 1e6;
  const tauRip = (1e6 / fc) / 0.08;
  results.push({ fc, fm, m, rows, lo, hi });
  log(`fc ${fc} fm ${fm} m ${m}: T_c ${fmt(1e6 / fc, 1)} us, tau_clip(analytic) ${fmt(tauClip, 0)} us, tau_ripple(0.08 approx) ${fmt(tauRip, 0)} us; numeric pass [${lo}, ${hi}] us`);
}
// detailed curve for the chosen candidate set
for (const [fc, fm, m] of [[16000, 200, 0.4], [16000, 150, 0.4], [8000, 450, 0.5]]) {
  const r = results.find((q) => q.fc === fc && q.fm === fm && q.m === m);
  log("");
  log(`curve fc ${fc} fm ${fm} m ${m}: tau(us) ripple TE`);
  for (const row of r.rows.filter((_, i) => i % 3 === 0)) log(`  ${row.tau} ${fmt(row.rip, 3)} ${fmt(row.te, 3)}`);
}

// ---------- speech proxy ----------
const buf = fs.readFileSync("public/test-audio/speech-test.wav");
const nSrc = (buf.length - 44) / 2;
const src = new Float64Array(nSrc);
for (let i = 0; i < nSrc; i++) src[i] = buf.readInt16LE(44 + 2 * i) / 32768;
const ratio = 22050 / FS;
const nUp = Math.floor(nSrc / ratio);
let up = new Float64Array(nUp + 4800);
for (let i = 0; i < nUp; i++) {
  const p = i * ratio, k = Math.floor(p), f = p - k;
  up[4800 + i] = src[k] * (1 - f) + (src[k + 1] ?? 0) * f;
}
up = applySos(applySos(up, designButterworthHighpass(FS, 80, 2)), designButterworthLowpass(FS, 1700, 8));
let pk = 0;
for (const v of up) pk = Math.max(pk, Math.abs(v));
for (let i = 0; i < up.length; i++) up[i] /= pk;
let ss = 0;
for (let i = 4800; i < up.length; i++) ss += up[i] ** 2;
log("");
log(`## Speech proxy: ${(up.length / FS).toFixed(2)} s, RMS ${fmt(Math.sqrt(ss / (up.length - 4800)), 3)} of peak 1 (crest ${fmt(1 / Math.sqrt(ss / (up.length - 4800)), 2)})`);

function finalChain(y) {
  return applySos(applySos(y, designButterworthLowpass(FS, 2500, 4)), designButterworthHighpass(FS, 20, 2));
}
log("## Final broadcast: RC detector at tau, then audio LPF 2500 Hz + DC block; TE_post vs same chain on reference envelope (carrier 8000 Hz, Ac 0.25)");
log("rows: m ; tau(us) ; raw TE ; post-LPF TE (SINAD-like dB = -20log10 TE)");
const taus = [20, 40, 70, 100, 150, 200, 300, 500, 800, 1200, 1800, 3000];
const postTable = {};
for (const m of [0.8, 0.5, 0.3]) {
  const x = bufferStation(up, 8000, AC, m, 0);
  const e = new Float64Array(up.length);
  for (let i = 0; i < up.length; i++) e[i] = AC * (1 + m * up[i]);
  const eF = finalChain(e);
  const s = 9600, t = up.length - 4800;
  log(`m=${m}`);
  postTable[m] = {};
  for (const tau of taus) {
    const y = rcDetector(x, tau);
    const raw = trackErr(y, e, s, t);
    const post = trackErr(finalChain(y), eF, s, t);
    postTable[m][tau] = post;
    log(`  tau ${tau}: raw TE ${fmt(raw, 3)}; post TE ${fmt(post, 3)} (${fmt(-db20(post), 1)} dB)`);
  }
}
log("## Same table with a mock 'sinusoid' worst case at 1700 Hz: analytic tau_clip(m=0.8)=" + fmt((Math.sqrt(1 - 0.64) / (0.8 * TWO_PI * 1700)) * 1e6, 0) + " us; m=0.5: " + fmt((Math.sqrt(0.75) / (0.5 * TWO_PI * 1700)) * 1e6, 0) + " us; m=0.3: " + fmt((Math.sqrt(0.91) / (0.3 * TWO_PI * 1700)) * 1e6, 0) + " us");
// ---------- M1 detector on the same speech (reference for the recommended arrangement) ----------
log("");
log("## M1 detector (|x| + 2500 Hz LPF + 20 Hz DC block) on the same speech proxy, TE vs reference envelope through the same filters");
for (const m of [0.8, 0.5]) {
  const x = bufferStation(up, 8000, AC, m, 0);
  const e = new Float64Array(up.length);
  for (let i = 0; i < up.length; i++) e[i] = AC * (1 + m * up[i]);
  const y = finalChain(Float64Array.from(x, Math.abs));
  log(`  m=${m}: TE ${fmt(trackErr(y, finalChain(e), 9600, up.length - 4800), 4)}`);
}
// ---------- alternative: service signal that mimics speech bandwidth, judged post-LPF ----------
log("");
log("## Alternative R-F: service signal fc 8000, fm 1000, m 0.5, judged after the 2500 Hz LPF (tone, window 4800..28799)");
{
  const fm = 1000, m = 0.5;
  const x = toneStation(48000, 8000, fm, AC, m, 0);
  const e = new Float64Array(48000);
  for (let i = 0; i < 48000; i++) e[i] = AC * (1 + m * Math.sin(TWO_PI * fm * i / FS));
  const eF = finalChain(e);
  for (const tau of [20, 40, 70, 100, 150, 200, 300, 500, 800, 1200]) {
    const y = rcDetector(x, tau);
    log(`  tau ${tau}: raw ripple ${fmt(ripple(y, 8000, 4800, 28800), 3)}; raw TE ${fmt(trackErr(y, e, 4800, 28800), 3)}; post TE ${fmt(trackErr(finalChain(y), eF, 4800, 28800), 4)}`);
  }
}
// =====================================================================================
// OPTION B (developer decision): ONE RC detector for the service test signal AND the final broadcast.
// Shown = raw RC output. Judged = after the post-detector chain (M1 2500 Hz LPF -> 20 Hz HPF -> optional Audio_LPF).
// =====================================================================================
const MODE = process.env.OPTB ?? "sweep";
const D_LPF = designButterworthLowpass(FS, 2500, 4);
const D_HPF = designButterworthHighpass(FS, 20, 2);
const lpfCache = new Map();
function audioLpf(c) {
  if (!lpfCache.has(c)) lpfCache.set(c, designButterworthLowpass(FS, c, 8));
  return lpfCache.get(c);
}
/** M1 detector-stage LPF + DC block, then the optional 8th-order Audio_LPF. */
function post(y, cutoff) {
  let z = applySos(applySos(y, D_LPF), D_HPF);
  if (cutoff) z = applySos(z, audioLpf(cutoff));
  return z;
}
/** Tracking error after a least-squares gain fit, plus the fitted audio-band gain (post y vs post reference). */
const MAXLAG = 8; // samples (+-167 us): a constant detector delay is not distortion
/** Delay-aligned tracking error: best integer lag in +-MAXLAG samples, then DC removal + LS gain fit. */
function trackGain(y, e, s, t) {
  const align = process.env.NOALIGN !== undefined ? 0 : MAXLAG;
  let best = null;
  for (let lag = -align; lag <= align; lag++) {
    const r = trackGain0(y, e, s + align + 1, t - align - 1, lag);
    if (!best || r.te < best.te) best = { ...r, lag };
  }
  if (align === 0) return best;
  // fractional refinement: linear-interpolated delay in 0.1-sample steps around the best integer lag
  const L = best.lag;
  for (let k = -9; k <= 9; k++) {
    if (k === 0) continue;
    const lag = L + k / 10;
    const r = trackGain0(y, e, s + align + 1, t - align - 1, lag);
    if (r.te < best.te) best = { ...r, lag };
  }
  return best;
}
function trackGain0(y, e, s, t, lag = 0) {
  const k0 = Math.floor(lag), fr = lag - k0;
  const at = fr === 0 ? (i) => y[i + k0] : (i) => y[i + k0] * (1 - fr) + y[i + k0 + 1] * fr;
  let my = 0, me = 0;
  for (let i = s; i < t; i++) { my += at(i); me += e[i]; }
  my /= t - s; me /= t - s;
  let sye = 0, see = 0;
  for (let i = s; i < t; i++) { sye += (at(i) - my) * (e[i] - me); see += (e[i] - me) ** 2; }
  const g = sye / see;
  let num = 0, den = 0;
  for (let i = s; i < t; i++) { const r = g * (e[i] - me); num += (at(i) - my - r) ** 2; den += r * r; }
  return { te: Math.sqrt(num / den), gain: g };
}
function meanOf(y, s, t) { let m = 0; for (let i = s; i < t; i++) m += y[i]; return m / (t - s); }

const optTau = [];
for (let t = 20; t <= 3000; t *= 1.12) optTau.push(Math.round(t));

function serviceRows(fc, fm, m, cutoff) {
  const x = toneStation(N, fc, fm, AC, m, 0);
  const e = new Float64Array(N);
  for (let i = 0; i < N; i++) e[i] = AC * (1 + m * Math.sin(TWO_PI * fm * i / FS));
  const eP = post(e, cutoff);
  return optTau.map((tau) => {
    const y = rcDetector(x, tau);
    const yP = post(y, cutoff);
    const tg = trackGain(yP, eP, S0, S1);
    const aud = toneAmp(yP, fm);
    return {
      tau,
      rawRip: ripple(y, fc, S0, S1),
      rawTE: trackGain(y, e, S0, S1).te,
      eta: meanOf(y, S0, S1) / AC,                 // DC detector efficiency
      postTE: tg.te,
      gain: tg.gain,                                // audio-band gain vs ideal envelope
      leak: toneAmp(yP, fc) / aud,                  // residual carrier (8000 Hz) after the chain, relative to the audio tone
    };
  });
}

const speechCache = {};
function speechRows(m, cutoff) {
  const x = bufferStation(up, 8000, AC, m, 0);
  const e = new Float64Array(up.length);
  for (let i = 0; i < up.length; i++) e[i] = AC * (1 + m * up[i]);
  const eP = post(e, cutoff);
  const s = 9600, t = up.length - 4800;
  return optTau.map((tau) => {
    const y = rcDetector(x, tau);
    const tg = trackGain(post(y, cutoff), eP, s, t);
    return { tau, rawTE: trackGain(y, e, s, t).te, eta: meanOf(y, s, t) / (AC), postTE: tg.te, gain: tg.gain };
  });
}

if (MODE === "sweep") {
  log("");
  log("## OPTION B sweep. Chain: RC -> 2500 Hz LPF (4th) -> 20 Hz HPF [-> Audio_LPF 8th]. Carrier 8000 Hz, Ac 0.25.");
  log("columns: tau | raw ripple | raw TE | eta(DC) | post TE | audio gain | carrier leak (post, relative to audio tone)");
  const svc = [[300, 0.5], [250, 0.5], [200, 0.5], [150, 0.5], [300, 0.4], [200, 0.4], [150, 0.4], [100, 0.4], [300, 0.3], [200, 0.3]];
  for (const [fm, m] of svc) {
    const rows = serviceRows(8000, fm, m, 0);
    log(`-- service fc 8000 fm ${fm} m ${m}  (analytic tau_clip ${fmt((Math.sqrt(1 - m * m) / (m * TWO_PI * fm)) * 1e6, 0)} us)`);
    for (const r of rows.filter((_, i) => i % 2 === 0)) {
      log(`   ${r.tau} | ${fmt(r.rawRip, 3)} | ${fmt(r.rawTE, 3)} | ${fmt(r.eta, 3)} | ${fmt(r.postTE, 4)} | ${fmt(r.gain, 3)} | ${fmt(r.leak, 5)}`);
    }
  }
  for (const m of [0.8, 0.5]) {
    for (const cutoff of [0, 1725, 2000, 2425]) {
      const rows = speechRows(m, cutoff);
      log(`-- final broadcast (speech) m ${m}, Audio_LPF ${cutoff || "none (2500 detector LPF only)"}`);
      for (const r of rows.filter((_, i) => i % 2 === 0)) {
        log(`   ${r.tau} | rawTE ${fmt(r.rawTE, 3)} | eta ${fmt(r.eta, 3)} | postTE ${fmt(r.postTE, 4)} | gain ${fmt(r.gain, 3)}`);
      }
    }
  }
}
if (MODE === "joint") {
  const fine = [];
  for (let t = 60; t <= 2000; t *= 1.05) fine.push(Math.round(t));
  const saveTau = optTau.splice(0, optTau.length, ...fine); // reuse row builders on the fine grid
  void saveTau;
  const edges = (rows, ok) => {
    const p = rows.filter(ok);
    return p.length ? [p[0].tau, p[p.length - 1].tau] : null;
  };
  const ETA_MIN = 0.70;
  log("");
  log("## JOINT: fine tau grid 60..2000 us (ratio 1.05). eta threshold " + ETA_MIN);
  // final broadcast safe regions
  const fb = {};
  for (const m of [0.8, 0.5]) {
    for (const cutoff of [0, 1725, 2000, 2425]) {
      const rows = speechRows(m, cutoff);
      fb[`${m}/${cutoff}`] = rows;
      const line = [0.08, 0.10, 0.15].map((T) => {
        const e = edges(rows, (r) => r.postTE <= T && r.eta >= ETA_MIN);
        return `T_fb ${T}: ${e ? `[${e[0]}, ${e[1]}]` : "none"}`;
      });
      log(`broadcast m ${m} cutoff ${cutoff || "2500-only"}: ${line.join("; ")}`);
    }
  }
  // service candidates
  const cand = [];
  for (const fm of [200, 300, 450, 600, 800, 1000, 1200]) for (const m of [0.4, 0.5, 0.6]) cand.push([fm, m]);
  log("");
  log("service candidates (carrier 8000, post chain 2500 LPF): pass interval for T_svc with eta >= " + ETA_MIN + "; analytic tau_clip");
  const svcRows = {};
  for (const [fm, m] of cand) {
    const rows = serviceRows(8000, fm, m, 0);
    svcRows[`${fm}/${m}`] = rows;
    const tauClip = (Math.sqrt(1 - m * m) / (m * TWO_PI * fm)) * 1e6;
    const cols = [0.05, 0.08, 0.10].map((T) => {
      const e = edges(rows, (r) => r.postTE <= T && r.eta >= ETA_MIN);
      return `T ${T}: ${e ? `[${e[0]}, ${e[1]}]` : "none"}`;
    });
    log(`fm ${fm} m ${m} (tau_clip ${fmt(tauClip, 0)}): ${cols.join("; ")}`);
  }
  // eta vs carrier phase (6 samples per carrier period)
  log("");
  log("eta = mean(y)/Ac vs carrier phase (tau 100, 150, 250, 400, 1000 us), service tone fm 450 m 0.5");
  for (const ph of [0, 15, 30, 45, 60, 90]) {
    const x = toneStation(N, 8000, 450, AC, 0.5, (ph * Math.PI) / 180);
    const cells = [100, 150, 250, 400, 1000].map((tau) => fmt(meanOf(rcDetector(x, tau), S0, S1) / AC, 3));
    log(`  phase ${ph} deg: ${cells.join(" ")}`);
  }
  // carrier leak after chains at small tau
  log("");
  log("carrier leak (8000 Hz amplitude / audio tone amplitude) after chain; service fm 300 m 0.5");
  for (const cutoff of [0, 1725, 2425]) {
    const rows = serviceRows(8000, 300, 0.5, cutoff);
    log(`  Audio_LPF ${cutoff || "none"}: ` + [20, 50, 98, 154, 242].map((tt) => {
      const r = rows.reduce((b, q) => (Math.abs(q.tau - tt) < Math.abs(b.tau - tt) ? q : b));
      return `tau ${r.tau}: ${fmt(20 * Math.log10(r.leak + 1e-12), 1)} dB`;
    }).join("; "));
  }
  // joint intersection for chosen pairs
  log("");
  log("JOINT = service(T_svc, cutoff none) ??broadcast(T_fb, every Task E cutoff 1725..2425 and none)");
  const joint = (sKey, Tsvc, m, Tfb) => {
    const srows = svcRows[sKey];
    const keys = [0, 1725, 2000, 2425].map((c) => `${m}/${c}`);
    const ok = (i) => srows[i].postTE <= Tsvc && srows[i].eta >= ETA_MIN
      && keys.every((k) => fb[k][i].postTE <= Tfb && fb[k][i].eta >= ETA_MIN);
    const p = [];
    for (let i = 0; i < srows.length; i++) if (ok(i)) p.push(srows[i].tau);
    return p.length ? [p[0], p[p.length - 1]] : null;
  };
  for (const sKey of ["300/0.5", "450/0.5", "600/0.5", "800/0.5", "1000/0.5", "600/0.6", "800/0.6", "1000/0.6", "1200/0.6"]) {
    for (const Tsvc of [0.05, 0.08, 0.10]) {
      for (const m of [0.8, 0.5]) {
        for (const Tfb of [0.08, 0.10]) {
          const j = joint(sKey, Tsvc, m, Tfb);
          log(`  svc ${sKey} T_svc ${Tsvc} x broadcast m ${m} T_fb ${Tfb}: ${j ? `[${j[0]}, ${j[1]}]` : "EMPTY"}`);
        }
      }
    }
  }
  // inside-check: service-only region within broadcast-only region
  log("");
  log("service-only region ??broadcast safe region ? (broadcast union over cutoffs: intersection of all)");
}
if (MODE === "pick") {
  const fine = [];
  for (let t = 60; t <= 2000; t *= 1.05) fine.push(Math.round(t));
  optTau.splice(0, optTau.length, ...fine);
  const edges = (rows, ok) => { const p = rows.filter(ok); return p.length ? `[${p[0].tau}, ${p[p.length - 1].tau}]` : "none"; };
  log("");
  log("## PICK: service candidates near the broadcast knee (carrier 8000, 2500 Hz post chain). eta>=0.70. broadcast m0.8 T_fb 0.15 -> [150, 279]");
  for (const fm of [500, 550, 600, 650, 700, 750]) {
    for (const m of [0.4, 0.5, 0.6]) {
      const rows = serviceRows(8000, fm, m, 0);
      const tauClip = (Math.sqrt(1 - m * m) / (m * TWO_PI * fm)) * 1e6;
      log(`fm ${fm} m ${m} tau_clip ${fmt(tauClip, 0)}: ` + [0.10, 0.12, 0.15].map((T) => `T ${T} ${edges(rows, (r) => r.postTE <= T && r.eta >= 0.70)}`).join("; "));
    }
  }
}
if (MODE === "final") {
  const fm = Number(process.env.SVC_FM ?? 1200), m = Number(process.env.SVC_M ?? 0.6);
  const taus = [20, 40, 60, 100, 130, 152, 200, 250, 300, 331, 348, 365, 400, 500, 800, 1200, 1500];
  optTau.splice(0, optTau.length, ...taus);
  log("");
  log(`## FINAL TABLE: service fc 8000 fm ${fm} m ${m} (tau_clip ${fmt((Math.sqrt(1 - m * m) / (m * TWO_PI * fm)) * 1e6, 0)} us), carrier phase 0, delay-aligned TE`);
  log("tau | raw ripple | raw TE | eta | VHR loss dB | post TE | carrier leak dB (2500 chain)");
  const sv = serviceRows(8000, fm, m, 0);
  for (const r of sv) log(`${r.tau} | ${fmt(r.rawRip, 3)} | ${fmt(r.rawTE, 3)} | ${fmt(r.eta, 3)} | ${fmt(20 * Math.log10(r.eta), 1)} | ${fmt(r.postTE, 4)} | ${fmt(20 * Math.log10(r.leak + 1e-12), 1)}`);
  log("");
  log("FINAL BROADCAST (speech proxy 4.95 s), post-chain TE: tau | m0.8 2500-only | m0.8 LPF1725 | m0.8 LPF2000 | m0.8 LPF2425 | m0.5 2500-only | m0.5 LPF2000");
  const cols = [[0.8, 0], [0.8, 1725], [0.8, 2000], [0.8, 2425], [0.5, 0], [0.5, 2000]].map(([mm, c]) => speechRows(mm, c));
  taus.forEach((tau, i) => log(`${tau} | ${cols.map((c) => fmt(c[i].postTE, 4)).join(" | ")}`));
}
if (MODE === "phase2") {
  // pass-region edges vs carrier phase (delay-aligned TE, eta >= 0.70), thresholds from env
  const TSVC = Number(process.env.T_SVC ?? 0.08), TFB = Number(process.env.T_FB ?? 0.10), ETAMIN = Number(process.env.ETA_MIN ?? 0.7079);
  const grid = [];
  for (let t = 100; t <= 700; t *= 1.02) grid.push(Math.round(t));
  const edgeOf = (arr, ok) => { const p = arr.filter(ok); return p.length ? `[${p[0].tau}, ${p[p.length - 1].tau}]` : "none"; };
  const cands = (process.env.SVC ?? "1200/0.6,1000/0.6,1200/0.5").split(",").map((s) => s.split("/").map(Number));
  log("");
  log(`## PHASE2 edges, T_svc ${TSVC}, T_fb ${TFB}, eta >= ${ETAMIN}, grid 100..700 ratio 1.02`);
  for (const ph of [0, 15, 30, 45]) {
    const phr = (ph * Math.PI) / 180;
    const bro = {};
    for (const mm of [0.8, 0.5]) {
      const xs = bufferStation(up, 8000, AC, mm, phr);
      const es = new Float64Array(up.length);
      for (let i = 0; i < up.length; i++) es[i] = AC * (1 + mm * up[i]);
      for (const cutoff of [0, 1725, 2425]) {
        const eP = post(es, cutoff);
        const rows = grid.map((tau) => {
          const y = rcDetector(xs, tau);
          return { tau, te: trackGain(post(y, cutoff), eP, 9600, up.length - 4800).te, eta: meanOf(y, 9600, up.length - 4800) / AC };
        });
        bro[`${mm}/${cutoff}`] = rows;
        log(`phase ${ph} broadcast m ${mm} cutoff ${cutoff || "2500-only"}: ${edgeOf(rows, (r) => r.te <= TFB && r.eta >= ETAMIN)}`);
      }
    }
    for (const [fm, m] of cands) {
      const x = toneStation(N, 8000, fm, AC, m, phr);
      const e = new Float64Array(N);
      for (let i = 0; i < N; i++) e[i] = AC * (1 + m * Math.sin(TWO_PI * fm * i / FS));
      const eP = post(e, 0);
      const rows = grid.map((tau) => {
        const y = rcDetector(x, tau);
        return { tau, te: trackGain(post(y, 0), eP, S0, S1).te, eta: meanOf(y, S0, S1) / AC };
      });
      log(`phase ${ph} service fm ${fm} m ${m}: ${edgeOf(rows, (r) => r.te <= TSVC && r.eta >= ETAMIN)}`);
      if (process.env.CURVE) log(`   curve: ` + rows.filter((_, i) => i % 4 === 0).map((r) => `${r.tau}:${fmt(r.te, 3)}/${fmt(r.eta, 3)}`).join(" "));
    }
  }
}
if (MODE === "phase") {
  // robustness of the chosen service signal and the broadcast to carrier phase
  const fm = Number(process.env.SVC_FM ?? 700), m = Number(process.env.SVC_M ?? 0.5);
  const grid = [];
  for (let t = 100; t <= 600; t *= 1.04) grid.push(Math.round(t));
  log("");
  log(`## PHASE robustness: service fm ${fm} m ${m}; broadcast m 0.8 and 0.5; post chain 2500 only. columns: tau | eta | svc postTE | fb0.8 postTE | fb0.5 postTE`);
  for (const ph of [0, 30, 45]) {
    log(`phase ${ph} deg`);
    const x = toneStation(N, 8000, fm, AC, m, (ph * Math.PI) / 180);
    const e = new Float64Array(N);
    for (let i = 0; i < N; i++) e[i] = AC * (1 + m * Math.sin(TWO_PI * fm * i / FS));
    const eP = post(e, 0);
    const spx = {};
    for (const mm of [0.8, 0.5]) {
      const xs = bufferStation(up, 8000, AC, mm, (ph * Math.PI) / 180);
      const es = new Float64Array(up.length);
      for (let i = 0; i < up.length; i++) es[i] = AC * (1 + mm * up[i]);
      spx[mm] = { xs, eP: post(es, 0) };
    }
    for (const tau of grid.filter((_, i) => i % 3 === 0)) {
      const y = rcDetector(x, tau);
      const t1 = trackGain(post(y, 0), eP, S0, S1).te;
      const cells = [0.8, 0.5].map((mm) => trackGain(post(rcDetector(spx[mm].xs, tau), 0), spx[mm].eP, 9600, up.length - 4800).te);
      log(`  ${tau} | ${fmt(meanOf(y, S0, S1) / AC, 3)} | ${fmt(t1, 4)} | ${fmt(cells[0], 4)} | ${fmt(cells[1], 4)}`);
    }
  }
}
console.log(out.join("\n"));
