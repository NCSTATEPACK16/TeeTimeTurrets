import { describe, expect, it } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import { CLUB_STATS, ClubType, computeLaunchVelocityInto } from "../physics/Ballistics";
import { TURRET_GEOMETRY, muzzleReach, muzzleRise, powerForRange } from "./cannon";
import { stepDraw } from "./draw";
import { BallPool } from "./entities/BallPool";
import { CART_COLLIDER, Cart } from "./entities/Cart";
import { DRAW_CAP } from "./handicap";
import { neutralIntent } from "./intent";
import { createLeadSolution, solveLead } from "./lead";
import { NO_KILLER } from "./matchConfig";
import { GRAVITY } from "./physicsWorld";
import { SURFACES, SurfaceId } from "./surfaces";
import { FIXED_DT, SOLVER_SUBSTEPS } from "./tickConstants";

/**
 * Smoke for the draw (shooting spec §9 step 3): it never bends a ball harder than its handicap's
 * cap. Real Rapier balls over flat ground, each fired at a crossing cart's lead; the cart then
 * stands on the brakes, the dodge the draw has to chase. The push the draw gave each tick is read
 * back off the ball's own velocity after the world stepped it: in the air, Rapier changes the
 * sideways velocity only by its drag, `v / (1 + damping * dt)`, so whatever else changed is the draw.
 */

const FAIRWAY = SURFACES[SurfaceId.Fairway];
/** The pooled ball's linear damping (`BallPool.ts`). */
const DAMPING = 0.05;

interface Flight {
  /** The hardest push any tick gave, m/s². */
  hardest: number;
  /** How far the ball came down from the cart's centre then, across the ground, m. */
  miss: number;
}

async function flyAtBrakingCart(club: ClubType, cap: number): Promise<Flight> {
  await RAPIER.init();
  const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
  try {
    world.timestep = FIXED_DT;
    world.integrationParameters.numSolverIterations = SOLVER_SUBSTEPS;
    world.createCollider(RAPIER.ColliderDesc.cuboid(300, 1, 300).setTranslation(0, -1, 0).setFriction(0.8).setRestitution(0.15));
    const pool = new BallPool(world, { heightAt: () => 0 });
    const shooter = new Cart({ position: { x: 0, y: CART_COLLIDER.groundOffset, z: 0 } });
    const target = new Cart({ position: { x: 0, y: CART_COLLIDER.groundOffset, z: 0 }, heading: Math.PI / 2 });
    const intent = neutralIntent();
    intent.throttle = 1;
    for (let i = 0; i < 240; i++) target.step(intent, FIXED_DT, FAIRWAY, 0);
    target.position.x = club === ClubType.Driver ? 60 : 35;
    target.position.z = -15;
    const carts = [shooter, target];

    // Fired at the lead, exactly: without the brakes this would be a hit.
    const lead = createLeadSolution();
    expect(solveLead(shooter, club, target, 0, lead)).toBe(true);
    const ball = pool.acquire(0)!;
    ball.club = club;
    ball.home = 1;
    ball.drawCap = cap;
    const v = { x: 0, y: 0, z: 0 };
    computeLaunchVelocityInto(club, powerForRange(club, lead.range), lead.yaw, v);
    const reach = muzzleReach(club);
    const px = TURRET_GEOMETRY.pivotForward;
    ball.body.setTranslation({ x: px + Math.cos(lead.yaw) * reach, y: TURRET_GEOMETRY.pivotHeight + muzzleRise(club), z: Math.sin(lead.yaw) * reach }, true);
    ball.body.setLinvel(v, true);
    ball.body.setGravityScale(CLUB_STATS[club].gravityScale, true);

    intent.throttle = 0;
    intent.brake = true;
    let hardest = 0;
    let before: [number, number] | null = null;
    let sim = 0;
    for (let tick = 0; tick < 600; tick++) {
      // The game's order: the world steps the ball; next tick the pool, then the draw, then the carts.
      world.step();
      pool.sync();
      const vel = ball.velocity;
      if (before !== null) {
        const ax = (vel[0]! * (1 + DAMPING * FIXED_DT) - before[0]) / FIXED_DT;
        const az = (vel[2]! * (1 + DAMPING * FIXED_DT) - before[1]) / FIXED_DT;
        hardest = Math.max(hardest, Math.hypot(ax, az));
      }
      sim += FIXED_DT;
      pool.step(FIXED_DT, sim);
      if (ball.touchedDown) {
        const p = ball.position;
        return { hardest, miss: Math.hypot(p[0]! - target.position.x, p[2]! - target.position.z) };
      }
      before = [vel[0]!, vel[2]!];
      stepDraw(pool, carts, FIXED_DT);
      target.step(intent, FIXED_DT, FAIRWAY, 0);
      target.position.x += target.desiredTranslation.x;
      target.position.z += target.desiredTranslation.z;
      // A ball with no home is one the draw gave up on: then nothing more may push it.
      if (ball.home === NO_KILLER) before = [vel[0]!, vel[2]!];
    }
    throw new Error("the ball never came down");
  } finally {
    world.free();
  }
}

describe("the draw", () => {
  it.each([
    ["Bogey", "bogey"],
    ["Beginner", "beginner"],
  ] as const)("never bends a ball harder than %s's cap, chasing a cart that brakes", async (_name, handicap) => {
    const cap = DRAW_CAP[handicap];
    for (const club of [ClubType.Iron, ClubType.Driver]) {
      const drawn = await flyAtBrakingCart(club, cap);
      // The cap holds, to Rapier's single precision...
      expect(drawn.hardest).toBeLessThan(cap + 1e-3);
      // ...and was reached: the draw pushed as hard as it is allowed to.
      expect(drawn.hardest).toBeGreaterThan(cap * 0.99);
      // A cap of 0, Scratch's, pushes nothing at all, and braking made a real miss.
      const straight = await flyAtBrakingCart(club, 0);
      expect(straight.hardest).toBeLessThan(1e-3);
      expect(straight.miss).toBeGreaterThan(5);
      // The draw bent the ball toward the cart.
      expect(drawn.miss).toBeLessThan(straight.miss - 1);
    }
  });
});
