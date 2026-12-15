/**
 * Pure math, zero engine dependencies (no THREE, no Rapier, no DOM). Every function is a
 * plain in/out transform so it can be unit-tested standalone and reused identically on
 * a future authoritative server. Anything touching randomness takes an injected `random`
 * function rather than calling Math.random() itself -- authoritative sim code must use a
 * seeded RNG (see docs/ARCHITECTURE.md, "Determinism").
 */

export type { Vec3 } from "../sim/vec";
import type { Vec3 } from "../sim/vec";

export enum ClubType {
  Putter = "putter",
  Iron = "iron",
  Driver = "driver",
}

/**
 * What a club's ball does once it comes down, which is also how long it stays a shot:
 * - `roll`: skips and rolls, and still hurts while it rolls faster than `ROLL_LIVE_MPS` (the
 *   putter's worm burner);
 * - `bite`: checks up where it lands, keeping `BITE_KEEP` of its pace, and is done (the iron);
 * - `dead`: runs out under the turf's own drag, harmlessly (the driver).
 *
 * "Done" is literal: `combat.ts` lets a ball that has touched down hurt nobody unless its club
 * rolls. The ring is where the shot is decided, not wherever it happens to trickle.
 */
export type LandingRule = "roll" | "bite" | "dead";

export interface ClubStats {
  /**
   * Launch angle above horizontal, degrees; negative is struck down into the turf (the putter's
   * worm burner). It is also the Range Cannon's barrel pitch (`GolfClub.ts`), so the barrel the
   * player sees is the angle the ball leaves at.
   */
  loftDeg: number;
  /** Launch speed (m/s) for the shortest shot the club can be aimed at. */
  minSpeed: number;
  /** Launch speed (m/s) for the longest. Equal to `minSpeed` for a club with one shot: the putter. */
  maxSpeed: number;
  /**
   * Seconds of holding the trigger to fill the cannon's pressure gauge. Letting go within
   * `FLUSH_WINDOW_S` of full is a flushed shot (`FLUSH_BONUS_DAMAGE`). A tap still fires: power
   * comes from the aimed distance, never from the gauge.
   */
  chargeSeconds: number;
  /** Seconds before this club can fire again after a shot. */
  reloadSeconds: number;
  /** Aim-cone half-angle (degrees) applied as random spread on release. */
  spreadDeg: number;
  /** Health points one ball from this club takes off the cart it hits. */
  damage: number;
  /**
   * Multiplier on gravity for this club's ball in flight. The driver's 0.6 is the stinger: a low,
   * boring line that stays under a cart's height for its last stretch.
   */
  gravityScale: number;
  /** m/s the shot kicks the cart backwards at full speed; scales with launch speed below that. */
  recoil: number;
  /** What the ball does when it comes down. See `LandingRule`. */
  landing: LandingRule;
  /**
   * Divot radius, m: where this ball first comes down, every enemy cart whose centre is this close
   * takes `splashDamage` (`shots.ts`'s `applySplash`). 0 for none.
   */
  splashM: number;
  splashDamage: number;
  /**
   * The fraction of its speed a cart keeps when one of these balls hurts it; 1 is no knockback.
   * The driver's 0.4 knocks a cart off its line (`combat.ts`).
   */
  knockback: number;
  /** Hold the trigger for a stream: a shot on the press, and another every reload while held. */
  stream: boolean;
  /**
   * The nearest and farthest landing the cannon will aim this club at, m from the muzzle, for a
   * club with a range of speeds. The range table (`sim/cannon.ts`) clamps them to what the speeds
   * actually reach. Unused, and 0, for the putter, which has one shot.
   */
  minRangeM: number;
  maxRangeM: number;
}

/** Seconds after the gauge fills in which letting go flushes the shot. */
export const FLUSH_WINDOW_S = 0.25;
/** What a flushed shot adds to its ball's damage. */
export const FLUSH_BONUS_DAMAGE = 1;
/** A rolling ball (`landing: "roll"`) hurts only while faster than this, m/s. */
export const ROLL_LIVE_MPS = 5;
/** The share of its pace a biting ball keeps when it lands. */
export const BITE_KEEP = 0.15;

/**
 * The Range Cannon's three shots (docs/superpowers/specs/2026-12-14-shooting-rigs-design.md §4,
 * the user's pick on 2026-12-15). Each club has a job, and the numbers are where the prototype
 * left them -- starting values for play-testing, not measured constants:
 * - putter, the **worm burner**: struck down at the turf, it skips and rolls, and holding the
 *   trigger streams it out of a three-tube gatling. Short, fast, 1 a ball.
 * - iron, the **pitch**: lobbed out of a mortar bell, it bites where it lands and kicks up a divot
 *   that clips anyone close. 2, and 1 for the divot.
 * - driver, the **stinger**: a long, low line out of the Big Dog barrel. 3, and it knocks the cart
 *   it hits off its line.
 *
 * Against 8 health that is 8 putts, 4 pitches or 3 stingers (spec §10, question 3).
 *
 * The aim is a landing distance, not a charge: `sim/cannon.ts` turns the distance into a launch
 * speed between `minSpeed` and `maxSpeed`. Holding the trigger fills a gauge whose only use is the
 * flush.
 */
export const CLUB_STATS: Record<ClubType, ClubStats> = {
  [ClubType.Putter]: {
    loftDeg: -4,
    minSpeed: 26,
    maxSpeed: 26,
    chargeSeconds: 0.3,
    reloadSeconds: 0.35,
    spreadDeg: 0.4,
    damage: 1,
    gravityScale: 1,
    recoil: 0.6,
    landing: "roll",
    splashM: 0,
    splashDamage: 0,
    knockback: 1,
    stream: true,
    minRangeM: 0,
    maxRangeM: 0,
  },
  [ClubType.Iron]: {
    loftDeg: 30,
    minSpeed: 9,
    maxSpeed: 30,
    chargeSeconds: 0.3,
    reloadSeconds: 1.0,
    spreadDeg: 3,
    damage: 2,
    gravityScale: 1.4,
    recoil: 3.6,
    landing: "bite",
    splashM: 3.5,
    splashDamage: 1,
    knockback: 1,
    stream: false,
    minRangeM: 10,
    maxRangeM: 56,
  },
  [ClubType.Driver]: {
    loftDeg: 7,
    minSpeed: 22,
    maxSpeed: 54,
    chargeSeconds: 0.3,
    reloadSeconds: 1.8,
    spreadDeg: 5,
    damage: 3,
    gravityScale: 0.6,
    recoil: 6,
    landing: "dead",
    splashM: 0,
    splashDamage: 0,
    knockback: 0.4,
    stream: false,
    minRangeM: 30,
    maxRangeM: 100,
  },
};

/**
 * Per-surface tuning moved to `src/sim/surfaces.ts` and is now live rather than aspirational.
 * It is keyed on `rolling` (coefficient of rolling resistance) and `bounceScale` instead of
 * restitution/friction, because there is one heightfield collider for the whole course --
 * a material that varies by position cannot be expressed as collider properties and has to
 * be applied per tick in `Sim.step()`. There is exactly one surface table; do not add
 * another here.
 */

/**
 * yawRadians: 0 aims down world +X (matches src/sim/terrain.ts / src/sim/world.ts convention).
 * `power01` picks the speed between the club's `minSpeed` and `maxSpeed`; `sim/cannon.ts` is what
 * turns an aimed distance into it. Returns a launch velocity vector, before any aim-spread.
 */
export function computeLaunchVelocity(club: ClubType, power01: number, yawRadians: number): Vec3 {
  return computeLaunchVelocityInto(club, power01, yawRadians, { x: 0, y: 0, z: 0 });
}

/** `computeLaunchVelocity`, written into `out`, for the fixed tick and the per-frame aim arc. */
export function computeLaunchVelocityInto(club: ClubType, power01: number, yawRadians: number, out: Vec3): Vec3 {
  const stats = CLUB_STATS[club];
  const speed = launchSpeed(club, power01);
  const loft = degToRad(stats.loftDeg);
  const horizontal = Math.cos(loft) * speed;
  const vertical = Math.sin(loft) * speed;
  out.x = Math.cos(yawRadians) * horizontal;
  out.y = vertical;
  out.z = Math.sin(yawRadians) * horizontal;
  return out;
}

/** The launch speed, m/s, for `power01` of the club's span. */
export function launchSpeed(club: ClubType, power01: number): number {
  const stats = CLUB_STATS[club];
  return lerp(stats.minSpeed, stats.maxSpeed, clamp01(power01));
}

/**
 * Randomized aim error within the club's accuracy cone, applied to yaw only (horizontal
 * spread reads more clearly than vertical spread for a top-down/chase camera). `random`
 * must be a seeded PRNG in any authoritative context -- see module doc comment.
 */
export function applyAimSpread(yawRadians: number, club: ClubType, random: () => number): number {
  const stats = CLUB_STATS[club];
  const spreadRadians = degToRad(stats.spreadDeg);
  const errorFraction = random() * 2 - 1; // -1..1
  return yawRadians + spreadRadians * errorFraction;
}

/**
 * Quadratic aerodynamic drag: F = -0.5 * rho * Cd * A * |v| * v, opposing velocity.
 * This is the physically correct model; the Phase 0 spike instead uses Rapier's cheaper
 * linear damping (F = -k * v) on the ball body, which is a reasonable arcade approximation
 * but under-decelerates fast shots and over-decelerates slow rolls relative to real drag.
 * This function exists for Phase 2+ if per-tick force-based drag turns out to feel better;
 * wiring it changes already-tuned Phase 0 feel, so it is not called anywhere yet.
 */
export interface DragParams {
  airDensity: number; // kg/m^3, ~1.2 at sea level
  dragCoefficient: number; // dimensionless, ~0.2-0.3 for a dimpled golf ball
  crossSectionAreaM2: number; // pi * r^2
}

export function computeDragForce(velocity: Vec3, params: DragParams): Vec3 {
  const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
  if (speed < 1e-6) return { x: 0, y: 0, z: 0 };
  const magnitude = 0.5 * params.airDensity * params.dragCoefficient * params.crossSectionAreaM2 * speed;
  return {
    x: -magnitude * velocity.x,
    y: -magnitude * velocity.y,
    z: -magnitude * velocity.z,
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}
