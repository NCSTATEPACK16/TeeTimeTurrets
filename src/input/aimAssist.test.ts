import { describe, expect, it } from "vitest";
import { ASSIST_CONE_RAD, ASSIST_MIN_SCALE, ASSIST_RANGE_M, aimAssistScale, aimFeel, createAimFeel } from "./aimAssist";
import type { AimFeel, AssistTarget, FeelLead } from "./aimAssist";

/** Pad aim assist (Stage 4b, spec §2.2): a slowdown measured from the turret's yaw. */

const at = (bearing: number, distance: number, eligible = true): AssistTarget => ({
  x: Math.cos(bearing) * distance,
  z: Math.sin(bearing) * distance,
  eligible,
});

describe("aim assist", () => {
  it("slows the stick most dead on an enemy, and not at all outside the cone", () => {
    expect(aimAssistScale(0, 0, 0, [at(0, 30)], 1)).toBeCloseTo(ASSIST_MIN_SCALE, 12);
    expect(aimAssistScale(0, 0, 0, [at(ASSIST_CONE_RAD / 2, 30)], 1)).toBeCloseTo((1 + ASSIST_MIN_SCALE) / 2, 12);
    expect(aimAssistScale(0, 0, 0, [at(ASSIST_CONE_RAD + 0.01, 30)], 1)).toBe(1);
  });

  it("measures from the turret's yaw, whichever way the turret points", () => {
    // An enemy straight ahead of a turret turned to face +Z, and across the ±π seam.
    expect(aimAssistScale(Math.PI / 2, 0, 0, [at(Math.PI / 2, 30)], 1)).toBeCloseTo(ASSIST_MIN_SCALE, 12);
    expect(aimAssistScale(Math.PI - 0.01, 0, 0, [at(-Math.PI + 0.01, 30)], 1)).toBeLessThan(1);
    // The turret faces away: nothing.
    expect(aimAssistScale(Math.PI, 0, 0, [at(0, 30)], 1)).toBe(1);
  });

  it("ignores an ineligible cart, one out of range, and targets past the count", () => {
    expect(aimAssistScale(0, 0, 0, [at(0, 30, false)], 1)).toBe(1);
    expect(aimAssistScale(0, 0, 0, [at(0, ASSIST_RANGE_M + 1)], 1)).toBe(1);
    expect(aimAssistScale(0, 0, 0, [at(1, 30), at(0, 30)], 1)).toBe(1);
  });
});

/**
 * The aim help's feel (shooting spec §6), one per handicap: Scratch keeps the pad slowdown above,
 * Bogey slows every device near the lead and pulls a moving pad aim, in place of it, and Beginner
 * has none. Set up where both could act: an enemy dead ahead, and a lead the ring sits right on.
 */
describe("the aim help's feel", () => {
  const deadOn = aimAssistScale(0, 0, 0, [at(0, 30)], 1);
  const lead = (miss: number, has = true): FeelLead => ({ has, miss, turn: 0.1, range: 2 });
  const read = (f: AimFeel): number[] => [f.mouseScale, f.padTurnScale, f.padRangeScale, f.padPull, f.touchScale, f.touchPull];

  it("keeps Scratch's pad slowdown, replaces it on Bogey near the lead, and leaves Beginner alone", () => {
    const f = createAimFeel();
    // The premise: the Scratch slowdown is fully on here.
    expect(deadOn).toBeCloseTo(ASSIST_MIN_SCALE, 12);

    // Scratch: the pad's turn slows on the enemy, as it always has; the mouse, a finger and distance
    // never do.
    expect(read(aimFeel("scratch", deadOn, lead(0), f))).toEqual([1, ASSIST_MIN_SCALE, 1, 0, 1, 0]);

    // Bogey on the lead: mouse 70%, pad 45% on turn and distance, touch 50%, and the pad's 7% and a
    // finger's 12% pull to the lead. Not 45% of the 40% the Scratch slowdown would give: one help,
    // not two stacked.
    const on = read(aimFeel("bogey", deadOn, lead(0), f));
    expect(on[0]).toBeCloseTo(0.7, 12);
    expect(on[1]).toBeCloseTo(0.45, 12);
    expect(on[2]).toBeCloseTo(0.45, 12);
    expect(on[3]).toBe(0.07);
    expect(on[4]).toBeCloseTo(0.5, 12);
    expect(on[5]).toBe(0.12);
    expect([f.turnToLead, f.rangeToLead]).toEqual([0.1, 2]);
    // Halfway to 2.5 m the slowdown is halfway gone; at 2.5 m all of it; the pull reaches to 8 m.
    expect(read(aimFeel("bogey", deadOn, lead(1.25), f))[1]).toBeCloseTo(0.725, 12);
    expect(read(aimFeel("bogey", deadOn, lead(1.25), f))[4]).toBeCloseTo(0.75, 12);
    expect(read(aimFeel("bogey", deadOn, lead(2.5), f))).toEqual([1, 1, 1, 0.07, 1, 0.12]);
    expect(read(aimFeel("bogey", deadOn, lead(8), f))).toEqual([1, 1, 1, 0, 1, 0]);
    // No lead: nothing, and the Scratch slowdown does not come back on Bogey.
    expect(read(aimFeel("bogey", deadOn, lead(0, false), f))).toEqual([1, 1, 1, 0, 1, 0]);

    // Beginner: none. Its turret lines the shot up in the sim.
    expect(read(aimFeel("beginner", deadOn, lead(0), f))).toEqual([1, 1, 1, 0, 1, 0]);
    expect([f.turnToLead, f.rangeToLead]).toEqual([0, 0]);
  });
});
