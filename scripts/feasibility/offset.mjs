// NON-SHIPPED. Mis-tuning effect: retention of the target sidebands for a centre offset, per RF setting.
import { FS, designButterworthBandpass, gainDbAt, fmt } from "./lib.mjs";

const SETS = { narrow: [3000, 4], medium: [5000, 4], wide: [14000, 3] };
const out = [];
for (const [name, [bw, sec]] of Object.entries(SETS)) {
  for (const off of [0, 400, 800, 1600]) {
    const c = 8000 + off; // filter centre offset from the carrier
    const sos = designButterworthBandpass(FS, c - bw / 2, c + bw / 2, sec);
    const g = (f) => gainDbAt(sos, f);
    const car = g(8000);
    out.push(`${name} BW ${bw}x${sec} centre ${c} (offset ${off} Hz): carrier ${fmt(car, 2)} dB; LSB 7000 ${fmt(g(7000), 2)}; USB 9000 ${fmt(g(9000), 2)}; worst sideband vs carrier ${fmt(Math.min(g(7000), g(9000)) - car, 2)} dB; 5% of BW = ${bw * 0.05} Hz`);
  }
}
// edge table for the three settings at both stations and at the range extremes (margin M = 500)
console.log(out.join("\n"));
