export const minDialAngle = -150;
export const maxDialAngle = 150;

export function limitDialAngle(angle: number, stop = maxDialAngle): number {
  return Math.max(-stop, Math.min(stop, angle));
}

interface Point {
  readonly x: number;
  readonly y: number;
}

// Points are measured from the knob center, in units of its radius.
export function turnDial(angle: number, previous: Point, current: Point, stop = maxDialAngle): number {
  const dx = current.x - previous.x;
  const dy = current.y - previous.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return angle;

  // A swipe that crosses the hub has no clear rotation, even when the browser
  // only reports samples on either side. Re-anchor at the latest sample.
  const nearest = Math.max(0, Math.min(1, -(previous.x * dx + previous.y * dy) / lengthSquared));
  if (Math.hypot(previous.x + nearest * dx, previous.y + nearest * dy) < .22) return angle;

  const cross = previous.x * current.y - previous.y * current.x;
  const dot = previous.x * current.x + previous.y * current.y;
  const delta = Math.atan2(cross, dot) * 180 / Math.PI;
  return limitDialAngle(angle + delta, stop);
}
