import { TASK_C, TASK_D, TASK_E } from "../receiver";

/**
 * Compact pass-zone meters for the C/D/E task feedback. Every bound comes from the public evaluator
 * thresholds (`TASK_C/D/E`), and every value from the current task metrics of the latest fresh
 * render (Task Monitor `confirmed`, which carries the latest render's measured inputs). The bar range
 * and scale are display only; the printed number is the unclamped measurement.
 */
export type MeterTask = "C" | "D" | "E";
export type MeterState = "calibrated" | "confirming" | "adjusting";

interface Meter {
  label: string;
  value: number;
  unit: string;
  digits: number;
  better: "higher" | "lower";
  limit: number;
  range: [number, number];
  /**
   * Bar scale. "sqrt" spreads small values (for example a 0.07 dB voice loss) so a fine
   * adjustment stays visible; the pass-zone edge is drawn on the same scale, so the verdict and
   * the zone always agree. Display only: the value and the evaluator are unchanged.
   */
  scale?: "linear" | "sqrt";
  title?: string;
}
interface Check { label: string; parts: { name: string; value: number; limit: number; better: "higher" | "lower"; digits: number }[] }

const ok = (v: number, limit: number, better: "higher" | "lower") => Number.isFinite(v) && (better === "higher" ? v >= limit : v <= limit);

function broadcast(m: Record<string, number>, teMax: number, etaMin: number): Check {
  return { label: "Broadcast Safety Check", parts: [
    // 4 digits: the Audio LPF moves this error by about 0.0001-0.001, which 3 digits would hide.
    { name: "tracking error", value: m.broadcastTrackingErrorPost, limit: teMax, better: "lower", digits: 4 },
    { name: "level ratio", value: m.broadcastEfficiency, limit: etaMin, better: "higher", digits: 3 },
  ] };
}

export function metersFor(task: MeterTask, m: Record<string, number>): (Meter | Check)[] {
  if (task === "C") return [
    { label: "Adjacent interference rejection", value: m.dirDb, unit: "dB", digits: 1, better: "higher", limit: TASK_C.dirMinDb, range: [0, 60] },
    { label: "Voice preservation (1700 Hz)", value: m.fidelity1700Db, unit: "dB", digits: 2, better: "higher", limit: TASK_C.fidelity1700MinDb, range: [-12, 0] },
  ];
  if (task === "D") return [
    { label: "Envelope tracking error", value: m.trackingErrorPost, unit: "", digits: 3, better: "lower", limit: TASK_D.serviceTeMax, range: [0, 0.2] },
    { label: "Recovered signal level", value: m.efficiency, unit: "× ideal", digits: 3, better: "higher", limit: TASK_D.etaMin, range: [0, 1] },
    broadcast(m, TASK_D.broadcastTeMax, TASK_D.etaMin),
  ];
  const loss = Math.max(m.voiceLossDb1000, m.voiceLossDb1700);
  return [
    // 0-50 dB: the 1200-6000 Hz cutoff range measures about 4-47 dB, so no position is clamped.
    { label: "Hiss reduction", value: m.hissReductionDb, unit: "dB", digits: 1, better: "higher", limit: TASK_E.hissReductionMinDb, range: [0, 50] },
    { label: "Voice preservation (worst of 1000/1700 Hz)", value: loss, unit: "dB loss", digits: 3, better: "lower", limit: TASK_E.voiceLossMaxDb, range: [0, 6], scale: "sqrt",
      title: `1000 Hz loss ${m.voiceLossDb1000?.toFixed(3)} dB · 1700 Hz loss ${m.voiceLossDb1700?.toFixed(3)} dB · bar uses a square-root scale` },
    broadcast(m, TASK_E.broadcastTeMax, TASK_E.etaMin),
  ];
}

/** Bar position (0-100) of `v` on a meter's display scale. Exported for tests. */
export function meterPosition(meter: Pick<Meter, "range" | "scale">, v: number): number {
  const [lo, hi] = meter.range;
  const t = (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo);
  return 100 * (meter.scale === "sqrt" ? Math.sqrt(t) : t);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function meterRow(meter: Meter) {
  const pass = ok(meter.value, meter.limit, meter.better);
  const row = el("li", "cal-meter");
  row.dataset.ok = String(pass);
  if (meter.title) row.title = meter.title;
  const head = el("div", "cal-meter-head");
  const value = Number.isFinite(meter.value) ? `${meter.value.toFixed(meter.digits)}${meter.unit ? ` ${meter.unit}` : ""}` : "unavailable";
  head.append(el("span", "cal-meter-label", meter.label), el("span", "cal-meter-value", value));
  const bar = el("div", "cal-meter-bar");
  bar.setAttribute("role", "img");
  const zone = el("span", "cal-meter-zone");
  const at = `${meterPosition(meter, meter.limit).toFixed(1)}%`;
  if (meter.better === "higher") { zone.style.left = at; zone.style.right = "0"; } else { zone.style.left = "0"; zone.style.width = at; }
  bar.append(zone);
  if (Number.isFinite(meter.value)) {
    const mark = el("span", "cal-meter-mark");
    mark.style.left = `${meterPosition(meter, meter.value).toFixed(1)}%`;
    bar.append(mark);
  }
  const sign = meter.better === "higher" ? "≥" : "≤";
  bar.setAttribute("aria-label", `${meter.label} ${value}; pass zone ${sign} ${meter.limit}${meter.unit ? ` ${meter.unit}` : ""}; ${pass ? "in zone" : "outside zone"}`);
  const foot = el("div", "cal-meter-foot");
  foot.append(
    el("span", "", `${meter.better === "higher" ? "Higher" : "Lower"} is better · pass ${sign} ${meter.limit}${meter.unit ? ` ${meter.unit}` : ""}`),
    el("span", "cal-meter-verdict", pass ? "OK" : "Needs care"),
  );
  row.append(head, bar, foot);
  return row;
}

function checkRow(check: Check) {
  const pass = check.parts.every((p) => ok(p.value, p.limit, p.better));
  const row = el("li", "cal-meter cal-check");
  row.dataset.ok = String(pass);
  const head = el("div", "cal-meter-head");
  head.append(el("span", "cal-meter-label", check.label), el("span", "cal-meter-verdict", pass ? "OK" : "Needs care"));
  const foot = el("div", "cal-meter-foot");
  foot.textContent = check.parts.map((p) => `${p.name} ${Number.isFinite(p.value) ? p.value.toFixed(p.digits) : "unavailable"} ${p.better === "higher" ? "≥" : "≤"} ${p.limit} ${ok(p.value, p.limit, p.better) ? "✓" : "✗"}`).join(" · ");
  row.append(head, foot);
  return row;
}

/** Replaces `target` children with the status badge and meter rows of a fresh reading. */
export function paintCalibrationMeters(target: HTMLElement, task: MeterTask, state: MeterState, metrics: Record<string, number>) {
  const badge = el("p", "cal-status", state === "calibrated" ? "CALIBRATED" : state === "confirming" ? "Confirming · fresh reading in progress" : "Adjusting");
  badge.dataset.state = state;
  const list = el("ul", "cal-meters");
  for (const item of metersFor(task, metrics)) list.append("parts" in item ? checkRow(item) : meterRow(item));
  target.dataset.task = task;
  delete target.dataset.checking;
  target.replaceChildren(badge, list);
}

/**
 * A new measurement is running. Keeps the rows of the same task so the panel does not jump, but
 * hides every old value, marker and verdict (CSS on `data-checking`) until the fresh reading arrives.
 * Returns false when there are no rows of this task to keep.
 */
export function markCalibrationChecking(target: HTMLElement, task: MeterTask): boolean {
  if (target.dataset.task !== task || !target.querySelector(".cal-meters")) return false;
  target.dataset.checking = "";
  const badge = target.querySelector<HTMLElement>(".cal-status");
  if (badge) { badge.textContent = "Checking · new reading in progress"; badge.dataset.state = "checking"; }
  return true;
}
