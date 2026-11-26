// NON-SHIPPED. Antenna bearing choice: DIR vs antenna angle for the three RF settings.
import { FS, applySos, whiteNoise, toneStation, add, toneAmp, meanPower, m1Detector, designButterworthBandpass, db10, db20, fmt } from "./lib.mjs";

const N = 48000;
const gFloor = 0.05;
const gain = (phi, th) => Math.max(Math.abs(Math.cos(((th - phi) * Math.PI) / 180)), gFloor);
const SETS = { narrow: [3000, 4], medium: [5000, 4], wide: [14000, 3] };
const noise = whiteNoise(N, 12345, 0.022);
const out = [];
for (const [thT, thI] of [[30, 70], [30, 50]]) {
  out.push(`Bearings T=${thT} I=${thI} (separation ${thI - thT} deg)`);
  for (const phi of [thT, thT - 36, thT + 36, thT + 50, (thI + 90) % 180, thI - 10]) {
    const p = ((phi % 180) + 180) % 180;
    const gT = gain(p, thT), gI = gain(p, thI);
    const row = [`  phi=${fmt(p, 0)} gT=${fmt(gT, 3)} gI=${fmt(gI, 3)}`];
    for (const [name, [bw, sec]] of Object.entries(SETS)) {
      const sos = designButterworthBandpass(FS, 8000 - bw / 2, 8000 + bw / 2, sec);
      const a = toneStation(N, 8000, 1000, 0.25, 0.8, 0, gT);
      const b = toneStation(N, 16000, 1400, 0.25, 0.8, 0.4, gI);
      const bp = applySos(add(a, b), sos);
      const det = m1Detector(bp);
      const dir = db20(toneAmp(det, 1000) / toneAmp(det, 1400));
      const snr = db10(meanPower(applySos(a, sos)) / meanPower(applySos(noise, sos)));
      row.push(`${name}: SNR ${fmt(snr, 1)} DIR ${fmt(dir, 1)}`);
    }
    out.push(row.join(" | "));
  }
}
console.log(out.join("\n"));
