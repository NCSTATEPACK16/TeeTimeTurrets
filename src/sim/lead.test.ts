import { describe, expect, it } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import { CLUB_STATS, ClubType, computeLaunchVelocityInto } from "../physics/Ballistics";
import { BallPool } from "./entities/BallPool";
import { BALL_RADIUS } from "./entities/ballShape";
import { CART_COLLIDER, Cart } from "./entities/Cart";
import { TURRET_GEOMETRY, flightTick, muzzleReach, muzzleRise, powerForRange } from "./cannon";
import { neutralIntent } from "./intent";
import { createLeadSolution, solveLead } from "./lead";
import { GRAVITY } from "./physicsWorld";
import { SURFACES, SurfaceId } from "./surfaces";
import { FIXED_DT, SOLVER_SUBSTEPS } from "./tickConstants";

/**
 * Smoke for the lead (shooting spec §9 step 3): a cart driving straight is led with no miss, and one
 * holding a steady turn is led to within 0.1 m. Each case drives real `Cart`s over flat fairway --
 * moved by their own desired translation, which is what the character controller does on open flat
 * ground -- solves the lead once, then fires the shot the ring would fire when the ball leaves: at
 * the solved spot, from wherever the shooter's turret then is. The ball is flown tick by tick at the
 * speed the range table picks (iron and driver), or as a real Rapier ball (the putter, whose skip
 * and roll no arithmetic flies), while the target drives on. The miss is the distance from the ball
 * to the target's centre when the ball comes down, or at its closest pass for the putter.
 */

const FAIRWAY = SURFACES[SurfaceId.Fairway];
/** Seconds of full throttle that bring a cart to its steady speed and turn. */
const SETTLE_S = 4;

interface Drive {
  throttle: number;
  steer: number;
}

/** A cart on flat ground at y = 0, driven to its steady state. `drive: null` parks it. */
function cart(x: number, z: number, heading: number, drive: Drive | null): { cart: Cart; drive: Drive | null } {
  const c = new Cart({ position: { x, y: CART_COLLIDER.groundOffset, z }, heading });
  for (let i = 0; i < SETTLE_S / FIXED_DT && drive !== null; i++) step(c, drive);
  // Settled where we asked, heading as asked: only its speed and turn carry over.
  c.position.x = x;
  c.position.z = z;
  c.heading = heading;
  return { cart: c, drive };
}

const intent = neutralIntent();
function step(c: Cart, drive: Drive | null): void {
  intent.throttle = drive?.throttle ?? 0;
  intent.steer = drive?.steer ?? 0;
  intent.brake = drive === null;
  c.step(intent, FIXED_DT, FAIRWAY, 0);
  c.position.x += c.desiredTranslation.x;
  c.position.z += c.desiredTranslation.z;
}

interface Shot {
  club: ClubType;
  shooter: { cart: Cart; drive: Drive | null };
  target: { cart: Cart; drive: Drive | null };
  /** Seconds from the solve until the ball leaves. */
  launchInS: number;
}

/** The turret pivot of `c`, and the muzzle and launch that put a ball at (x, z) from it. */
function launchAt(c: Cart, club: ClubType, x: number, z: number, p: { x: number; y: number; z: number }, v: { x: number; y: number; z: number }): void {
  const f = TURRET_GEOMETRY.pivotForward;
  const px = c.position.x + Math.cos(c.heading) * f;
  const pz = c.position.z + Math.sin(c.heading) * f;
  const yaw = Math.atan2(z - pz, x - px);
  const reach = muzzleReach(club);
  const range = Math.hypot(x - px, z - pz) - reach;
  p.x = px + Math.cos(yaw) * reach;
  p.y = TURRET_GEOMETRY.pivotHeight + muzzleRise(club);
  p.z = pz + Math.sin(yaw) * reach;
  computeLaunchVelocityInto(club, powerForRange(club, range), yaw, v);
}

/** Solve, wait until the ball leaves, then fly a pitch or a stinger and the target together. */
function missOfAimedShot(s: Shot): number {
  const lead = createLeadSolution();
  expect(solveLead(s.shooter.cart, s.club, s.target.cart, s.launchInS, lead), "no lead was found").toBe(true);
  for (let i = 0; i < Math.round(s.launchInS / FIXED_DT); i++) {
    step(s.shooter.cart, s.shooter.drive);
    step(s.target.cart, s.target.drive);
  }
  const p = { x: 0, y: 0, z: 0 };
  const v = { x: 0, y: 0, z: 0 };
  launchAt(s.shooter.cart, s.club, lead.x, lead.z, p, v);
  const t = s.target.cart.position;
  for (let tick = 0; tick < 600; tick++) {
    const bx = p.x;
    const by = p.y;
    const bz = p.z;
    const tx = t.x;
    const tz = t.z;
    flightTick(p, v, CLUB_STATS[s.club].gravityScale);
    step(s.target.cart, s.target.drive);
    if (p.y <= BALL_RADIUS) {
      // Both, at the moment inside the tick the ball came down.
      const f = (by - BALL_RADIUS) / (by - p.y);
      return Math.hypot(bx + (p.x - bx) * f - (tx + (t.x - tx) * f), bz + (p.z - bz) * f - (tz + (t.z - tz) * f));
    }
  }
  throw new Error("the ball never came down");
}

const TOP: Drive = { throttle: 1, steer: 0 };

/** The nearest two points come inside one tick, from their offset at its start and at its end. */
function closestPass(ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const s = len2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + az * dz) / len2)) : 0;
  return Math.hypot(ax + dx * s, az + dz * s);
}

describe("the lead", () => {
  it("leads a cart driving straight with no miss, across, away and toward, from a cart that moves too", () => {
    const misses = [
      // A pitch at a cart crossing 35 m out, from a parked cart, leaving next tick.
      missOfAimedShot({ club: ClubType.Iron, shooter: cart(0, 0, 0, null), target: cart(35, -12, Math.PI / 2, TOP), launchInS: FIXED_DT }),
      // A stinger at a cart running away, from a cart at full speed, leaving in a quarter second.
      missOfAimedShot({ club: ClubType.Driver, shooter: cart(0, 0, 0, TOP), target: cart(55, 10, 0.2, TOP), launchInS: 0.25 }),
      // A pitch at a cart driving at the shooter: the guesses have to come in, not go out.
      missOfAimedShot({ club: ClubType.Iron, shooter: cart(0, 0, 0, null), target: cart(70, 5, Math.PI, TOP), launchInS: FIXED_DT }),
    ];
    // "No miss" is the range table's own error: it lands a real ball within 3 mm of its aim.
    expect(misses.map((m) => Math.round(m * 100) / 100)).toEqual([0, 0, 0]);
  });

  it("leads a cart holding a steady turn to within 0.1 m", () => {
    const misses = [
      missOfAimedShot({ club: ClubType.Iron, shooter: cart(0, 0, 0, null), target: cart(30, -10, 1.2, { throttle: 1, steer: 0.5 }), launchInS: FIXED_DT }),
      missOfAimedShot({ club: ClubType.Driver, shooter: cart(0, 0, 0, TOP), target: cart(60, 20, -0.4, { throttle: 1, steer: -0.3 }), launchInS: 0.25 }),
    ];
    for (const miss of misses) expect(miss).toBeLessThan(0.1);
  });

  it("leads a crossing cart with a real putt, which skips and rolls", async () => {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    try {
      world.timestep = FIXED_DT;
      world.integrationParameters.numSolverIterations = SOLVER_SUBSTEPS;
      // Open flat fairway, as `physicsWorld.ts` makes the ground: friction 0.8, restitution 0.15.
      world.createCollider(RAPIER.ColliderDesc.cuboid(200, 1, 200).setTranslation(0, -1, 0).setFriction(0.8).setRestitution(0.15));
      const pool = new BallPool(world, {
        heightAt: () => 0,
        tuningAt: (_x, _z, out) => {
          out.rolling = FAIRWAY.rolling;
          out.bounceScale = FAIRWAY.bounceScale;
          out.cartSpeedScale = FAIRWAY.cartSpeedScale;
          out.isHazard = false;
        },
      });
      const shooter = cart(0, 0, 0, null);
      const target = cart(22, -14, Math.PI / 2, TOP);
      const lead = createLeadSolution();
      expect(solveLead(shooter.cart, ClubType.Putter, target.cart, FIXED_DT, lead), "no lead was found").toBe(true);
      step(shooter.cart, null);
      step(target.cart, TOP);

      const p = { x: 0, y: 0, z: 0 };
      const v = { x: 0, y: 0, z: 0 };
      launchAt(shooter.cart, ClubType.Putter, lead.x, lead.z, p, v);
      const ball = pool.acquire(0)!;
      ball.club = ClubType.Putter;
      ball.body.setTranslation(p, true);
      ball.body.setLinvel(v, true);
      // The game's order: the shot is launched, the world steps, the pool reads it and then drags it.
      let closest = Infinity;
      let sim = 0;
      const t = target.cart.position;
      for (let tick = 0; tick < 180; tick++) {
        const rx = p.x - t.x;
        const rz = p.z - t.z;
        world.step();
        pool.sync();
        sim += FIXED_DT;
        pool.step(FIXED_DT, sim);
        step(target.cart, TOP);
        p.x = ball.position[0]!;
        p.z = ball.position[2]!;
        // Over a tick the two close by up to 0.7 m, so take the closest pass inside it, not the ends.
        closest = Math.min(closest, closestPass(rx, rz, p.x - t.x, p.z - t.z));
      }
      expect(closest).toBeLessThan(0.25);
    } finally {
      world.free();
    }
  });
});
