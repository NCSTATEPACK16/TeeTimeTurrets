import { describe, expect, it } from "vitest";
import { ClubType } from "../physics/Ballistics";
import { arenaFromHole } from "../sim/arena";
import { clubRange } from "../sim/cannon";
import { fixedHoleSpec } from "../sim/course";
import { neutralIntent } from "../sim/intent";
import { Sim } from "../sim/world";
import { aimFeel, createAimFeel } from "./aimAssist";
import { mergeIntents } from "./MatchInput";
import { TouchPad } from "./touchPad";

/**
 * Smoke for the touch aim half (shooting spec §5): a finger dragged on the right half of the screen
 * turns the cannon 0.0055 rad a pixel and moves the landing ring the club's aimable span / 300 a
 * pixel, up farther. The drag goes through the touch pad and `MatchInput`'s merge into a real `Sim`,
 * and is read off the cart, whose turret and ring are what a shot leaves from and flies to.
 *
 * The rates are the spec's own numbers, written out here rather than imported, so a wrong constant
 * cannot pass. Two clubs, because the distance rate is a share of each club's span: the iron's and
 * the driver's differ by half again. And a drag on the left half, the drive half, aims nothing.
 */

/** An iPhone in landscape, px: the aim half is x >= 422. */
const WIDTH = 844;

describe("the touch aim half", () => {
  it("turns 0.0055 rad and moves the ring span/300 a pixel, on the right half only", async () => {
    const sim = await Sim.create(arenaFromHole(fixedHoleSpec()), { botCount: 0 });
    try {
      const cart = sim.cart;
      const pad = new TouchPad();
      pad.resize(WIDTH);
      const idle = neutralIntent();
      const merged = neutralIntent();
      const feel = createAimFeel();
      let span = 0;
      const tick = (): void => {
        sim.step(mergeIntents(idle, idle, pad.sample(span), feel, "touch", merged));
        pad.endTick();
      };

      for (const club of [ClubType.Iron, ClubType.Driver]) {
        const range = clubRange(club);
        span = range.max - range.min;
        // The club in hand and its ring in the middle of its span, so no drag below reaches an end.
        sim.step({ ...neutralIntent(), selectClub: club });
        sim.step({ ...neutralIntent(), aimRangeDelta: (range.min + range.max) / 2 - cart.aimRange });
        expect(cart.equippedClub).toBe(club);

        // Right and up, then left and down, in the same touch.
        pad.down(7, 600, 200);
        const drags: ReadonlyArray<readonly [number, number]> = [
          [640, 170],
          [580, 230],
        ];
        let x = 600;
        let y = 200;
        for (const [nx, ny] of drags) {
          const yaw = cart.turretYaw;
          const ring = cart.aimRange;
          pad.move(7, nx, ny);
          tick();
          expect(cart.turretYaw - yaw).toBeCloseTo((nx - x) * 0.0055, 9);
          expect(cart.aimRange - ring).toBeCloseTo((y - ny) * (span / 300), 9);
          console.log(
            `${club}: span ${span.toFixed(2)} m, drag ${nx - x}, ${ny - y} px -> turn ${(cart.turretYaw - yaw).toFixed(4)} rad, ring ${(cart.aimRange - ring).toFixed(3)} m`,
          );
          x = nx;
          y = ny;
        }
        pad.up(7, x, y);
        tick();
      }

      // The left half drives: a drag there leaves the aim alone. Read off the turret's angle on the hull
      // and the ring, not the turret's world yaw, which turns with a hull the stick steers.
      const offset = cart.turretOffset;
      const ring = cart.aimRange;
      pad.down(8, 200, 250);
      pad.move(8, 260, 190);
      tick();
      pad.up(8, 260, 190);
      tick();
      expect(cart.turretOffset).toBe(offset);
      expect(cart.aimRange).toBe(ring);
    } finally {
      sim.dispose();
    }
  });

  it("on Bogey, with the ring on the lead, turns a finger at 50% and pulls it 0.12 of the way to the lead", () => {
    const pad = new TouchPad();
    pad.resize(WIDTH);
    const idle = neutralIntent();
    // The ring right on a lead 0.1 rad to the right and 2 m farther: all of the friction, and the pull.
    const feel = aimFeel("bogey", 1, { has: true, miss: 0, turn: 0.1, range: 2 }, createAimFeel());
    pad.down(3, 700, 200);
    pad.move(3, 720, 190);
    const out = mergeIntents(idle, idle, pad.sample(46), feel, "touch", neutralIntent());
    expect(out.aimDelta).toBeCloseTo(20 * 0.0055 * 0.5 + 0.1 * 0.12, 12);
    expect(out.aimRangeDelta).toBeCloseTo(10 * (46 / 300) * 0.5 + 2 * 0.12, 12);
    expect(out.aimDevice).toBe("touch");
    pad.endTick();
    // A finger held still is not pulled: the pull helps a moving aim settle.
    const still = mergeIntents(idle, idle, pad.sample(46), feel, "touch", neutralIntent());
    expect([still.aimDelta, still.aimRangeDelta]).toEqual([0, 0]);
  });
});
