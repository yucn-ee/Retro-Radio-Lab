import { describe, expect, it } from "vitest";
import { maxDialAngle, minDialAngle, turnDial } from "../../src/game-preview/dial-gesture";

function at(degrees: number) {
  const radians = degrees * Math.PI / 180;
  return { x: Math.cos(radians), y: Math.sin(radians) };
}

describe("preview dial gesture", () => {
  it("preserves the tuned angle when the grip does not move", () => {
    expect(turnDial(65, at(90), at(90))).toBe(65);
  });

  it("crosses the bearing seam smoothly in both directions", () => {
    expect(turnDial(20, at(175), at(-175))).toBeCloseTo(30);
    expect(turnDial(20, at(-175), at(175))).toBeCloseTo(10);
  });

  it("ignores a sample through the hub and resumes from the far side", () => {
    const afterSwipe = turnDial(20, at(0), at(180));
    expect(afterSwipe).toBe(20);
    expect(turnDial(afterSwipe, at(180), at(190))).toBeCloseTo(30);
    expect(turnDial(20, { x: 0.05, y: 0 }, at(90))).toBe(20);
  });

  it.each([
    { stop: maxDialAngle, beforeStop: 145, beyond: 35, reversed: 30, direction: -1 },
    { stop: minDialAngle, beforeStop: -145, beyond: -35, reversed: -30, direction: 1 },
  ])("stops at $stop degrees without absorbing the first reverse movement", ({ stop, beforeStop, beyond, reversed, direction }) => {
    const angle = turnDial(beforeStop, at(0), at(beyond));
    expect(angle).toBe(stop);
    expect(turnDial(angle, at(beyond), at(reversed))).toBeCloseTo(stop + 5 * direction);
  });
});
