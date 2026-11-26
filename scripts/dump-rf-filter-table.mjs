// NON-SHIPPED. Dumps the RF_Filter table for all 1001 dial values x 3 settings to
// docs/data/rf-filter-table.csv, using the real src/receiver code (loaded through Vite SSR so the
// extensionless TypeScript imports resolve). Data for Technical_Review §6a.
// Run: node scripts/dump-rf-filter-table.mjs
// tests/unit/rfFilter.test.ts rebuilds the same rows and fails if the CSV is stale.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const server = await createServer({
  root,
  configFile: false,
  logLevel: "silent",
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: "custom",
});
try {
  const rf = await server.ssrLoadModule("/src/receiver/rfFilter.ts");
  const tm = await server.ssrLoadModule("/src/receiver/tuningMapper.ts");
  const sos = await server.ssrLoadModule("/src/dsp/sos.ts");
  const plan = await server.ssrLoadModule("/src/config/frequencyPlan.ts");
  const lines = [
    "dialKhz,onBand,setting,centreHz,nominalBwHz,effectiveBwHz,lowerEdgeHz,upperEdgeHz,lowerMarginHz,upperMarginHz,clamped,maxPoleRadius",
  ];
  for (let dial = 600; dial <= 1600; dial++) {
    const m = tm.mapDialToScaled(dial);
    for (const setting of ["wide", "medium", "narrow"]) {
      const nominal = rf.RF_FILTER_TABLE[setting].bandwidthHz;
      const bw = rf.effectiveBandwidthHz(m.centreHz, nominal);
      const [f1, f2] = plan.bpfEdgesHz(m.centreHz, bw);
      const radius = sos.maxPoleRadius(rf.bpfSosForSetting(m.centreHz, setting));
      lines.push(
        [dial, m.onBand, setting, m.centreHz, nominal, bw, f1, f2, f1, plan.NYQUIST_HZ - f2, bw < nominal, radius.toFixed(4)].join(","),
      );
    }
  }
  const out = resolve(root, "docs/data/rf-filter-table.csv");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, lines.join("\n") + "\n", "utf8");
  console.log(`wrote ${out} (${lines.length - 1} rows)`);
} finally {
  await server.close();
}
