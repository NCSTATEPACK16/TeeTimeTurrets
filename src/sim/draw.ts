import { CLUB_STATS, ROLL_LIVE_MPS } from "../physics/Ballistics";
import type { BallPool, PooledBall } from "./entities/BallPool";
import { BALL_RADIUS } from "./entities/ballShape";
import { CART_COLLIDER } from "./entities/Cart";
import type { Cart } from "./entities/Cart";
import { predictMover } from "./lead";
import { NO_KILLER } from "./matchConfig";

/**
 * The draw (shooting spec §6): with the aim help on, a ball curves toward where its target will be
 * when it gets there. It draws, fades, or on a putt breaks. Every tick the predicted miss `e` -- the
 * target's lead (`predictMover`) against where the ball is heading if nothing bends it -- becomes
 * a push of `a = 2e / T²`, where `T` is the time the ball has left, capped at the ball's handicap
 * (`DRAW_CAP`). Over and over, that steers the miss out as long as the cap allows, and no faster.
 *
 * It changes where a ball goes, so it is the sim's and authoritative: direct velocity changes, as
 * the pool's rolling drag makes them, read from sim state only, allocating nothing.
 *
 * Only the player's balls have a `home`, picked as they leave (`assist.ts`). A ball stops drawing,
 * for good, once it has hurt someone, once an iron or a driver has come down, once a putt has rolled
 * below `ROLL_LIVE_MPS`, or once its target is dead.
 */

/** Gravity, as `physicsWorld.ts` has it; that module imports Rapier. */
const GRAVITY = 9.81;
/** Closer than this the ball is all but there: a last-instant shove would only jolt it. */
const DRAW_MIN_S = 0.06;
/** Further than this it is no shot at anyone yet. */
const DRAW_MAX_S = 6;

const lead = { x: 0, z: 0 };
const pushed = { x: 0, y: 0, z: 0 };

/** Bends every ball with a home, once, by `dt`'s worth. `carts` is every cart, in rig order. */
export function stepDraw(pool: BallPool, carts: readonly Cart[], dt: number): void {
  const balls = pool.all;
  for (let i = 0; i < balls.length; i++) {
    const ball = balls[i]!;
    if (ball.home === NO_KILLER) continue;
    if (!drawBall(ball, carts[ball.home], dt)) ball.home = NO_KILLER;
  }
}

/** One ball's draw. False when it is done drawing for good. */
function drawBall(ball: PooledBall, target: Cart | undefined, dt: number): boolean {
  if (ball.state !== "flying" || ball.spent || ball.club === null || target === undefined || target.dead) return false;
  const stats = CLUB_STATS[ball.club];
  const p = ball.position;
  const v = ball.velocity;
  const vx = v[0]!;
  const vy = v[1]!;
  const vz = v[2]!;
  let t: number;
  if (!ball.touchedDown) {
    // In the air: until it comes down to the ground the target stands on.
    const g = GRAVITY * stats.gravityScale;
    const above = p[1]! - (target.position.y - CART_COLLIDER.groundOffset + BALL_RADIUS);
    if (above <= 0) return true;
    t = (vy + Math.sqrt(vy * vy + 2 * g * above)) / g;
  } else {
    // A putt on the ground: until it rolls up to the target, while it is still a shot.
    if (stats.landing !== "roll") return false;
    const speed = Math.hypot(vx, vz);
    if (speed < ROLL_LIVE_MPS) return false;
    t = Math.hypot(target.position.x - p[0]!, target.position.z - p[2]!) / speed;
  }
  if (!(t > DRAW_MIN_S) || t > DRAW_MAX_S) return true;

  predictMover(target, t, lead);
  let ax = (2 * (lead.x - (p[0]! + vx * t))) / (t * t);
  let az = (2 * (lead.z - (p[2]! + vz * t))) / (t * t);
  const a = Math.hypot(ax, az);
  if (a > ball.drawCap) {
    const k = a > 0 ? ball.drawCap / a : 0;
    ax *= k;
    az *= k;
  }
  pushed.x = vx + ax * dt;
  pushed.y = vy;
  pushed.z = vz + az * dt;
  ball.body.setLinvel(pushed, true);
  // Rapier keeps velocity in single precision, so the cache holds what `linvel()` would now return.
  v[0] = Math.fround(pushed.x);
  v[1] = Math.fround(pushed.y);
  v[2] = Math.fround(pushed.z);
  return true;
}
