import { describe, expect, it } from "vitest";
import { CLUB_STATS, ClubType, launchSpeed } from "../physics/Ballistics";
import { arenaFromHole } from "./arena";
import { powerForRange } from "./cannon";
import { fixedHoleSpec } from "./course";
import type { Vec2XZ } from "./entities/Cart";
import { neutralIntent } from "./intent";
import type { PlayerIntent } from "./intent";
import { FIXED_DT } from "./tickConstants";
import { Sim } from "./world";

/**
 * Smoke for shooting spec §5: during a shot the landing ring holds its spot on the ground while the
 * cart moves, an aim input still nudges it, and the ball goes to the spot. A real `Sim` on one hole,
 * so the cart is moved by the character controller over real ground, as in a match.
 */
describe("the landing ring during a shot", () => {
  it("holds its spot while the cart drives, moves with a nudge, and is where the ball is sent", async () => {
    const sim = await Sim.create(arenaFromHole(fixedHoleSpec()), { botCount: 0 });
    try {
      const intent = neutralIntent();
      const tick = (set: Partial<PlayerIntent>): void => {
        Object.assign(intent, neutralIntent(), set);
        sim.step(intent);
      };
      const cart = sim.cart;
      const ring: Vec2XZ = { x: 0, z: 0 };
      /** Drives `ticks` ticks with the trigger held, returning how far the ring strayed from `spot`. */
      const driveHolding = (ticks: number, spot: Vec2XZ, set: Partial<PlayerIntent>): number => {
        let worst = 0;
        for (let i = 0; i < ticks; i++) {
          tick({ fire: true, ...set });
          cart.ringSpot(ring);
          worst = Math.max(worst, Math.hypot(ring.x - spot.x, ring.z - spot.z));
        }
        return worst;
      };

      for (let i = 0; i < 30; i++) tick({});
      tick({ selectClub: ClubType.Iron });
      // The ring 40 m out and well off the bonnet, so driving swings the turret.
      for (let i = 0; i < 20; i++) tick({ aimDelta: 0.02, aimRangeDelta: 0.75 });
      expect(cart.ringHeld).toBe(false);

      tick({ fire: true });
      expect(cart.ringHeld, "the gauge started but the ring is not held").toBe(true);
      const spot = { ...cart.ringSpot(ring) };
      const from = { x: cart.position.x, z: cart.position.z };
      const turret = cart.turretOffset;
      const strayed = driveHolding(90, spot, { throttle: 1, steer: 0.6 });
      // The premise: the cart really went somewhere, turning, so a ring that followed it would stray.
      expect(Math.hypot(cart.position.x - from.x, cart.position.z - from.z)).toBeGreaterThan(8);
      expect(strayed).toBeLessThan(1e-6);
      // And it held by turning the turret, not because nothing moved.
      expect(Math.abs(cart.turretOffset - turret)).toBeGreaterThan(0.2);

      // A nudge moves the spot, and the ring then holds the new one.
      driveHolding(10, spot, { throttle: 1, aimDelta: 0.01 });
      const nudged = { ...cart.ringSpot(ring) };
      expect(Math.hypot(nudged.x - spot.x, nudged.z - spot.z)).toBeGreaterThan(1);
      expect(driveHolding(20, nudged, { throttle: 1, steer: -0.5 })).toBeLessThan(1e-6);

      // Let go at speed: the ball leaves for the spot from the muzzle where the cart now is.
      const cursor = sim.events.cursor();
      tick({ throttle: 1, steer: -0.5 });
      let muzzle: { x: number; z: number } | null = null;
      for (let s = cursor.begin(); s < sim.events.total; s++) {
        const e = sim.events.at(s)!;
        if (e.kind === "shot" && e.actor === 0) muzzle = { x: e.x, z: e.z };
      }
      cursor.end();
      expect(muzzle, "no shot left the muzzle").not.toBeNull();
      expect(cart.ringHeld).toBe(false);
      const ball = (sim as unknown as { ballPool: { all: readonly { state: string; club: ClubType | null; position: Float64Array }[] } })
        .ballPool.all.find((b) => b.state === "flying" && b.club === ClubType.Iron)!;
      // One tick out: gravity is vertical and air drag comes off after the move, so the ball's sideways
      // travel over its first tick is exactly its launch velocity, in direction and in speed.
      const dx = ball.position[0]! - muzzle!.x;
      const dz = ball.position[2]! - muzzle!.z;
      const toSpot = Math.atan2(nudged.z - muzzle!.z, nudged.x - muzzle!.x);
      expect(Math.abs(Math.atan2(dz, dx) - toSpot)).toBeLessThan(1e-4);
      const range = Math.hypot(nudged.x - muzzle!.x, nudged.z - muzzle!.z);
      const along = launchSpeed(ClubType.Iron, powerForRange(ClubType.Iron, range)) * Math.cos((CLUB_STATS[ClubType.Iron].loftDeg * Math.PI) / 180);
      expect(Math.hypot(dx, dz) / FIXED_DT).toBeCloseTo(along, 2);
    } finally {
      sim.dispose();
    }
  });
});
