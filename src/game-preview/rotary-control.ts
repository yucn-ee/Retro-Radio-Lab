import { limitDialAngle, maxDialAngle, turnDial } from "./dial-gesture";

type Point = { x: number; y: number };
type RotaryMapping = {
  toFraction(value: number): number;
  fromFraction(fraction: number): number;
  wraps?: boolean;
};

export function mountRotaryControl(
  control: HTMLElement,
  input: HTMLInputElement,
  onValue: (value: number) => boolean,
  onCommit?: () => void,
  onPosition?: (value: number) => void,
  stop = maxDialAngle,
  mapping?: RotaryMapping,
  sensitivity: (event: PointerEvent) => number = () => 1,
) {
  let drag: { id: number; point: Point; angle: number; adjusted: boolean; hub: boolean; axis?: "x" | "y" } | undefined;
  const angleFor = (value: number) => {
    const fraction = mapping?.toFraction(value) ?? (value - Number(input.min)) / (Number(input.max) - Number(input.min));
    return (2 * fraction - 1) * stop;
  };
  const valueAt = (angle: number) => {
    const fraction = (angle + stop) / (2 * stop);
    return mapping?.fromFraction(fraction) ?? Number(input.min) + fraction * (Number(input.max) - Number(input.min));
  };
  const gestureStop = mapping?.wraps ? Infinity : stop;

  function finish() {
    if (!drag) return;
    const { id } = drag;
    drag = undefined;
    control.removeAttribute("data-turning");
    if (control.hasPointerCapture(id)) control.releasePointerCapture(id);
    onPosition?.(input.valueAsNumber);
  }

  function pointAt(event: PointerEvent, bounds: DOMRect): Point {
    return {
      x: 2 * (event.clientX - bounds.left) / bounds.width - 1,
      y: 2 * (event.clientY - bounds.top) / bounds.height - 1,
    };
  }

  control.addEventListener("pointerdown", (event) => {
    if (drag || input.disabled || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    input.focus({ preventScroll: true });
    control.setPointerCapture(event.pointerId);
    const point = pointAt(event, control.getBoundingClientRect());
    drag = { id: event.pointerId, point, angle: angleFor(input.valueAsNumber), adjusted: false, hub: Math.hypot(point.x, point.y) < .5 };
    control.setAttribute("data-turning", "");
  });

  control.addEventListener("pointermove", (event) => {
    if (drag?.id !== event.pointerId) return;
    const bounds = control.getBoundingClientRect();
    const samples = event.getCoalescedEvents?.();
    const previousAngle = drag.angle;
    for (const sample of samples?.length ? samples : [event]) {
      const point = pointAt(sample, bounds);
      if (!drag.hub) {
        const delta = turnDial(drag.angle, drag.point, point, Infinity) - drag.angle;
        drag.angle = limitDialAngle(drag.angle + delta * sensitivity(event), gestureStop);
      } else {
        const right = point.x - drag.point.x;
        const up = drag.point.y - point.y;
        if (!drag.axis) {
          if (Math.max(Math.abs(right), Math.abs(up)) < .065) continue;
          drag.axis = Math.abs(right) >= Math.abs(up) ? "x" : "y";
        }
        drag.angle = limitDialAngle(drag.angle + 60 * sensitivity(event) * (drag.axis === "x" ? right : up), gestureStop);
      }
      drag.point = point;
    }
    if (drag.angle === previousAngle) return;
    const value = valueAt(drag.angle);
    if (onValue(value)) drag.adjusted = true;
    onPosition?.(value);
  });

  control.addEventListener("pointerup", (event) => {
    if (drag?.id !== event.pointerId) return;
    const adjusted = drag.adjusted;
    finish();
    if (adjusted) onCommit?.();
  });

  function cancel(event: PointerEvent) {
    if (drag?.id === event.pointerId) finish();
  }
  control.addEventListener("pointercancel", cancel);
  control.addEventListener("lostpointercapture", cancel);

  return { finish, get turning() { return drag !== undefined; } };
}
