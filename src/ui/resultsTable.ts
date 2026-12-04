import type { CoreTestReport, MetricResult } from "../verify/coreTests";

/** One display row; every field is already formatted text. */
export interface ResultRow {
  test: string;
  metric: string;
  value: string;
  unit: string;
  threshold: string;
  status: string;
}

export const MISSING = "\u2014";

/** Format a number for display; null, undefined and NaN become an em dash. */
export function formatNumber(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return MISSING;
  if (v === Infinity) return "\u221E";
  if (v === -Infinity) return "-\u221E";
  if (v === 0) return "0";
  const a = Math.abs(v);
  if (a < 1e-3 || a >= 1e7) return v.toExponential(3);
  return v.toFixed(a >= 100 ? 1 : 3);
}

function fromMetric(test: string, m: MetricResult): ResultRow {
  return {
    test,
    metric: m.name,
    value: formatNumber(m.value),
    unit: m.unit,
    threshold: formatNumber(m.threshold),
    status: m.status,
  };
}

/** Pure conversion of a Core Test report into table rows (fixed order). */
export function reportToRows(report: CoreTestReport): ResultRow[] {
  const rows: ResultRow[] = [];
  const c1 = report.coreTest1;
  for (const m of c1.peaks) rows.push(fromMetric("Core Test 1", m));

  const c2 = report.coreTest2;
  for (const m of [c2.sinad, c2.nre, c2.thd, c2.dominantFrequency]) {
    rows.push(fromMetric("Core Test 2 (Station A)", m));
  }
  rows.push({
    test: "Core Test 2 (Station A)",
    metric: "delay",
    value: formatNumber(c2.delayMs),
    unit: "ms",
    threshold: MISSING,
    status: "REPORT",
  });
  for (const m of c2.stationB) rows.push(fromMetric("Core Test 2 (Station B)", m));

  const c3 = report.coreTest3;
  const c3Metrics = [c3.acrA, c3.acrB, ...c3.dirA, ...c3.dirB, c3.dirWorstA, c3.dirWorstB];
  for (const m of c3Metrics) rows.push(fromMetric("Core Test 3", m));

  const rep = report.reproducibility;
  rows.push({
    test: "Reproducibility",
    metric: "maxAbsDiff",
    value: formatNumber(rep.maxAbsDiff),
    unit: "",
    threshold: formatNumber(rep.toleranceUsed),
    status: rep.status,
  });

  const pb = report.passband;
  rows.push({
    test: "Passband (tuned A)",
    metric: "width",
    value: formatNumber(pb.widthHz),
    unit: "Hz",
    threshold: MISSING,
    status: pb.status,
  });
  rows.push({
    test: "Passband (tuned A)",
    metric: "ripple",
    value: formatNumber(pb.rippleDb),
    unit: "dB",
    threshold: MISSING,
    status: pb.status,
  });
  return rows;
}

const COLUMNS: ReadonlyArray<keyof ResultRow> = [
  "test",
  "metric",
  "value",
  "unit",
  "threshold",
  "status",
];

/** Replace the body of a <table> with the given rows (header row is kept if present). */
export function renderRows(table: HTMLTableElement, rows: readonly ResultRow[]): void {
  const doc = table.ownerDocument;
  const body = table.tBodies[0] ?? table.appendChild(doc.createElement("tbody"));
  body.replaceChildren();
  for (const row of rows) {
    const tr = doc.createElement("tr");
    for (const col of COLUMNS) {
      const td = doc.createElement("td");
      td.textContent = row[col];
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
}
