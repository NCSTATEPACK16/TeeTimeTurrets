import { CLUB_STATS, ClubType, launchSpeed } from "../physics/Ballistics";
import type { Vec3 } from "./course";
import { BALL_RADIUS } from "./entities/ballShape";
import { FIXED_DT, SOLVER_SUBSTEPS } from "./tickConstants";

/**
 * The Range Cannon (docs/superpowers/specs/2026-12-14-shooting-rigs-design.md §3.2): where its
 * shots leave from, and how far each one goes.
 *
 * **Where a shot leaves from.** The cannon sits on the roof ring the turret yaws on, `turret_pivot`
 * in `cart.json`, and pitches on trunnions 0.50 m above it. Each club has its own barrel kit, and
 * each kit's muzzle is a fixed point in the barrel's frame (`MUZZLE`): pitch that point to the
 * club's `loftDeg` and it is where the ball appears. These numbers live in the sim rather than only
 * in the renderer because `computeMuzzle` needs them, and the renderer reads them back from here
 * (`GolfClub.ts`), so the barrel the player sees and the shot cannot disagree. The kit that builds
 * the cannon (`art/shooting_rigs_kit.py`) states the same two numbers; `cannonGraph.test.ts` holds
 * the exported graph to them.
 *
 * **How far a shot goes.** The player aims a landing distance, and the cannon picks the speed.
 * The range table is built once, at load, over flat ground from the muzzle, with `flightTick`: the
 * integration the aim arc (`shots.ts`'s `previewTrajectory`) also runs, and the one Rapier runs on
 * the real ball. Flat ground is the simplification: on a slope the ball lands nearer or farther, and
 * the aim arc, which does read the ground, shows where.
 *
 * Pure and DOM-free; no Rapier. `cannon.test.ts` flies the table's speeds as real Rapier balls from
 * the real pool, so a constant here that drifts from the world's fails there.
 */

/** `physicsWorld.ts`'s GRAVITY; that module imports Rapier, so the number is repeated here. */
const GRAVITY = 9.81;
/** The pooled ball's linear damping (`BallPool.ts`), which imports this module's neighbours. */
const LINEAR_DAMPING = 0.05;
const SUBSTEP_DT = FIXED_DT / SOLVER_SUBSTEPS;
/** Rapier takes drag off once per step, as `v / (1 + damping * dt)`. */
const DRAG_PER_TICK = 1 / (1 + LINEAR_DAMPING * FIXED_DT);

/**
 * Moves a ball's position `p` and velocity `v` on by one fixed tick, exactly as Rapier moves the
 * real one (`SOLVER_SUBSTEPS`): in each substep, gravity, then the move; at the end of the step, air
 * drag. `gravityScale` is the club's. Allocates nothing, so the aim arc can call it every frame.
 */
export function flightTick(p: Vec3, v: Vec3, gravityScale: number): void {
  const fall = GRAVITY * gravityScale * SUBSTEP_DT;
  for (let k = 0; k < SOLVER_SUBSTEPS; k++) {
    v.y -= fall;
    p.x += v.x * SUBSTEP_DT;
    p.y += v.y * SUBSTEP_DT;
    p.z += v.z * SUBSTEP_DT;
  }
  v.x *= DRAG_PER_TICK;
  v.y *= DRAG_PER_TICK;
  v.z *= DRAG_PER_TICK;
}

/**
 * The turret's mount, measured from the ground the cart rests on and from the chassis origin.
 */
export const TURRET_GEOMETRY = {
  /**
   * Height of the yaw ring, `turret_pivot` in `cart.json`, above the ground: the roof. The cannon's
   * graph hangs from this node at its own origin.
   */
  ringHeight: 2.05,
  /**
   * Height of the cannon's pitch axis -- its trunnions, `cn_pitch` -- above the ground: 0.50 m over
   * the ring. The muzzles swing about this point as the club changes.
   */
  pivotHeight: 2.55,
  /**
   * How far forward of the chassis origin the ring sits, along the cart's own heading. The ring is
   * bolted to the roof, so the chassis carries it round and slewing the turret spins it in place:
   * this is the only reason `computeMuzzle` depends on `heading` and not on `turretYaw` alone.
   */
  pivotForward: 0.45,
} as const;

/**
 * Each barrel kit's muzzle in the barrel's own frame, before it pitches: `up` above the trunnion
 * axis and `out` along the barrel. Putt-Putt's three tubes sit high on the body; the lob mortar's
 * bell and Big Dog's long barrel sit on its centre line.
 */
export const MUZZLE: Readonly<Record<ClubType, { readonly up: number; readonly out: number }>> = {
  [ClubType.Putter]: { up: 0.13, out: 0.86 },
  [ClubType.Iron]: { up: 0.04, out: 0.86 },
  [ClubType.Driver]: { up: 0.04, out: 1.4 },
};

/** Height of `club`'s muzzle above the trunnions once pitched to its loft, m. */
export function muzzleRise(club: ClubType): number {
  const launch = degToRad(CLUB_STATS[club].loftDeg);
  const m = MUZZLE[club];
  return m.up * Math.cos(launch) + m.out * Math.sin(launch);
}

/** How far ahead of the trunnions `club`'s muzzle sits once pitched to its loft, m. */
export function muzzleReach(club: ClubType): number {
  const launch = degToRad(CLUB_STATS[club].loftDeg);
  const m = MUZZLE[club];
  return -m.up * Math.sin(launch) + m.out * Math.cos(launch);
}

/** Speeds the range table tries per club, evenly over the club's span. */
const TABLE_STEPS = 64;
/** Long enough for any club to come down: the slowest, highest pitch lands inside 3 s. */
const MAX_FLIGHT_TICKS = 600;

interface RangeTable {
  /** Landing distance from the muzzle on flat ground, m, at power `k / (TABLE_STEPS - 1)`. */
  readonly landing: Float64Array;
  /** The span the cannon aims this club over, m from the muzzle. */
  readonly min: number;
  readonly max: number;
}

/** The aimable span of a club, m from the muzzle. `min === max` for a club with one shot. */
export interface ClubRange {
  readonly min: number;
  readonly max: number;
}

const tables: Readonly<Record<ClubType, RangeTable>> = {
  [ClubType.Putter]: buildTable(ClubType.Putter),
  [ClubType.Iron]: buildTable(ClubType.Iron),
  [ClubType.Driver]: buildTable(ClubType.Driver),
};

/** Whether the player aims this club's distance at all. The putter has one shot, and does not. */
export function aimsRange(club: ClubType): boolean {
  const stats = CLUB_STATS[club];
  return stats.maxSpeed > stats.minSpeed;
}

/** Where `club` can be aimed, m from the muzzle on flat ground. */
export function clubRange(club: ClubType): ClubRange {
  return tables[club];
}

/** `rangeM` pulled inside the club's aimable span. */
export function clampRange(club: ClubType, rangeM: number): number {
  const t = tables[club];
  return Math.min(t.max, Math.max(t.min, rangeM));
}

/**
 * The power, 0..1 of the club's speed span, that lands `club`'s ball `rangeM` from the muzzle on
 * flat ground. Outside the club's span it is the nearest end. A one-shot club is always 1.
 */
export function powerForRange(club: ClubType, rangeM: number): number {
  if (!aimsRange(club)) return 1;
  const t = tables[club];
  const d = Math.min(t.max, Math.max(t.min, rangeM));
  const landing = t.landing;
  // Landing distance rises with speed at a fixed pitch, so the table is sorted: find the pair of
  // speeds that bracket the distance and interpolate between them.
  let lo = 0;
  let hi = TABLE_STEPS - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (landing[mid]! <= d) lo = mid;
    else hi = mid;
  }
  const a = landing[lo]!;
  const b = landing[hi]!;
  const f = b > a ? Math.min(1, Math.max(0, (d - a) / (b - a))) : 0;
  return (lo + f) / (TABLE_STEPS - 1);
}

/** Where `club`'s ball lands at `power01`, m from the muzzle on flat ground: the table, read the other way. */
export function rangeForPower(club: ClubType, power01: number): number {
  const landing = tables[club].landing;
  const at = Math.min(1, Math.max(0, power01)) * (TABLE_STEPS - 1);
  const k = Math.min(TABLE_STEPS - 2, Math.floor(at));
  return landing[k]! + (landing[k + 1]! - landing[k]!) * (at - k);
}

function buildTable(club: ClubType): RangeTable {
  const stats = CLUB_STATS[club];
  const landing = new Float64Array(TABLE_STEPS);
  for (let k = 0; k < TABLE_STEPS; k++) landing[k] = carry(club, launchSpeed(club, k / (TABLE_STEPS - 1)));
  const first = landing[0]!;
  const last = landing[TABLE_STEPS - 1]!;
  if (!aimsRange(club)) return { landing, min: first, max: first };
  return {
    landing,
    min: Math.min(last, Math.max(first, stats.minRangeM)),
    max: Math.max(first, Math.min(last, stats.maxRangeM)),
  };
}

/**
 * How far from the muzzle `club`'s ball comes down on flat ground at `speed`, m: the first time its
 * centre is a radius above the ground, interpolated inside the tick it crossed.
 */
function carry(club: ClubType, speed: number): number {
  const stats = CLUB_STATS[club];
  const launch = degToRad(stats.loftDeg);
  const p = { x: 0, y: TURRET_GEOMETRY.pivotHeight + muzzleRise(club), z: 0 };
  const v = { x: Math.cos(launch) * speed, y: Math.sin(launch) * speed, z: 0 };
  for (let tick = 0; tick < MAX_FLIGHT_TICKS; tick++) {
    const px = p.x;
    const py = p.y;
    flightTick(p, v, stats.gravityScale);
    if (p.y <= BALL_RADIUS) return px + (p.x - px) * ((py - BALL_RADIUS) / Math.max(1e-9, py - p.y));
  }
  return p.x;
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}
