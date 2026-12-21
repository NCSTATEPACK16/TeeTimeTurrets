import { describe, expect, it } from "vitest";
import { arenaFromHole } from "../sim/arena";
import { fixedHoleSpec } from "../sim/course";
import { neutralIntent } from "../sim/intent";
import { Sim } from "../sim/world";
import { createAimFeel } from "./aimAssist";
import { mergeIntents } from "./MatchInput";
import { STICK_DEADZONE_PX, STICK_RADIUS_PX, TouchPad } from "./touchPad";

/**
 * Smoke for the touch drive half (shooting spec §5): a thumb on the left half is a floating stick,
 * centred where it lands. Pushing it is analogue throttle (up) and steer (sideways); lifting the thumb
 * zeroes both, exactly, so the cart's throttle spool sees a real release. BRAKE is held like a pedal.
 * Then the stick drives a real `Sim`'s cart through `MatchInput`'s merge, so the numbers reach the
 * thing that moves.
 */

/** An iPhone in landscape, px: the drive half is x < 422. */
const WIDTH = 844;
const R = STICK_RADIUS_PX;
const DEAD = STICK_DEADZONE_PX;

describe("the touch drive half", () => {
  it("gives analogue throttle and steer from where the thumb landed, and zeroes both when it lifts", () => {
    const pad = new TouchPad();
    pad.resize(WIDTH);
    const read = (): [number, number, boolean] => {
      const i = pad.sample(0);
      pad.endTick();
      return [i.throttle, i.steer, i.brake];
    };

    pad.down(1, 150, 300);
    expect(read()).toEqual([0, 0, false]);
    // Straight up to the rim: full throttle.
    pad.move(1, 150, 300 - R);
    expect(read()).toEqual([1, 0, false]);
    // Half the travel to the right, past the deadzone: that share of full steer, no throttle.
    pad.move(1, 150 + R / 2, 300);
    const [throttle, steer] = read();
    expect(throttle).toBe(0);
    expect(steer).toBeCloseTo((R / 2 - DEAD) / (R - DEAD), 12);
    // A thumb resting a few pixels off its spot reads exactly nothing.
    pad.move(1, 153, 297);
    expect(read()).toEqual([0, 0, false]);
    // Down and left at 45°, beyond the rim: reverse and left, on a circle, not a square.
    pad.move(1, 150 - 100, 300 + 100);
    const [back, left] = read();
    expect(back).toBeCloseTo(-Math.SQRT1_2, 12);
    expect(left).toBeCloseTo(-Math.SQRT1_2, 12);

    // A thumb that wanders far right drags its centre along, so pushing back left answers within one
    // rim: full left two rims back from the far end, not a third of the way back across the screen.
    pad.up(1, 50, 400);
    expect(read()).toEqual([0, 0, false]);
    pad.down(1, 150, 300);
    pad.move(1, 400, 300);
    expect(read()).toEqual([0, 1, false]);
    pad.move(1, 400 - 2 * R, 300);
    expect(read()).toEqual([0, -1, false]);

    // BRAKE held with the stick: both. Then the thumb lifts: throttle and steer are exactly 0.
    pad.down(2, 700, 330, "brake");
    pad.move(1, 400 - 2 * R, 300 - R);
    const [t2, s2, b2] = read();
    expect(t2).toBeGreaterThan(0);
    expect(s2).toBeLessThan(0);
    expect(b2).toBe(true);
    pad.up(1, 400 - 2 * R, 300 - R);
    expect(read()).toEqual([0, 0, true]);
    pad.up(2, 700, 330);
    expect(read()).toEqual([0, 0, false]);
    console.log(`half a push right steers ${steer.toFixed(4)}; a 45° push past the rim gives ${back.toFixed(4)}, ${left.toFixed(4)}`);
  });

  it("drives a real cart forward and round, and lets go of it when the thumb lifts", async () => {
    const sim = await Sim.create(arenaFromHole(fixedHoleSpec()), { botCount: 0 });
    try {
      const cart = sim.cart;
      const pad = new TouchPad();
      pad.resize(WIDTH);
      const idle = neutralIntent();
      const merged = neutralIntent();
      const feel = createAimFeel();
      const tick = (): void => {
        sim.step(mergeIntents(idle, idle, pad.sample(0), feel, "touch", merged));
        pad.endTick();
      };
      const heading = cart.heading;
      // Up and to the right, held for a second.
      pad.down(4, 120, 280);
      pad.move(4, 120 + R / 2, 280 - R);
      for (let i = 0; i < 60; i++) tick();
      const speed = cart.speed;
      expect(speed).toBeGreaterThan(5);
      expect(cart.heading).not.toBe(heading);
      expect(merged.throttle).toBeGreaterThan(0.8);
      // Lifted: the cart is driven no more, and coasts down.
      pad.up(4, 120 + R / 2, 280 - R);
      tick();
      expect([merged.throttle, merged.steer]).toEqual([0, 0]);
      for (let i = 0; i < 30; i++) tick();
      expect(cart.speed).toBeLessThan(speed);
      console.log(`a second of stick: ${speed.toFixed(2)} m/s, turned ${(cart.heading - heading).toFixed(3)} rad; half a second after lifting: ${cart.speed.toFixed(2)} m/s`);
    } finally {
      sim.dispose();
    }
  });
});
