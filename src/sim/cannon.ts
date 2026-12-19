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
 * **How long a shot takes.** The same table keeps each speed's flight time, and the putter, which
 * is not aimed by distance, has a measured run along the ground (`PUTT_RUN_S`). The lead
 * (`sim/lead.ts`) reads both to put a ring where a moving cart will be when the ball gets there.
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
  /** Seconds from the muzzle to that landing, at the same speeds: what the lead (`lead.ts`) reads. */
  readonly flight: Float64Array;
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
  return tableIndex(tables[club], rangeM) / (TABLE_STEPS - 1);
}

/**
 * Seconds `club`'s ball takes to get `rangeM` from the muzzle over flat ground: to come down there,
 * for a club aimed by distance, flown with `flightTick` like the rest of the table; along its skip
 * and roll, for the putter (`PUTT_RUN_S`). What the lead (`lead.ts`) iterates against. Outside the
 * club's span it is the nearest end's.
 */
export function flightTimeForRange(club: ClubType, rangeM: number): number {
  if (!aimsRange(club)) return puttTime(rangeM);
  const flight = tables[club].flight;
  const at = tableIndex(tables[club], rangeM);
  const k = Math.min(TABLE_STEPS - 2, Math.floor(at));
  return flight[k]! + (flight[k + 1]! - flight[k]!) * (at - k);
}

/**
 * Where `rangeM`, pulled inside the club's span, falls in `t`, as a fractional step: landing distance
 * rises with speed at a fixed pitch, so the table is sorted, and the pair of speeds that bracket the
 * distance are found and interpolated between.
 */
function tableIndex(t: RangeTable, rangeM: number): number {
  const d = Math.min(t.max, Math.max(t.min, rangeM));
  const landing = t.landing;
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
  return lo + f;
}

/**
 * The putter's worm burner over flat fairway: seconds from the muzzle to each whole metre, 0 to 40.
 * Measured, not integrated: after it skips (touching down 14 m out, 0.55 s after it leaves) the ball
 * slides and then rolls under Rapier's contact friction and the turf's drag (`BallPool`), which no
 * arithmetic here reproduces. Flown as a real pooled ball in Rapier 0.20 over a flat fairway,
 * December 2026; on rough it is 0.07 s slower at 30 m and on a green 0.02 s quicker, which the lead
 * accepts. `lead.test.ts` leads a real putt with it, so a putter retune that moves the run fails there.
 */
const PUTT_RUN_S: readonly number[] = [
  0, 0.039, 0.077, 0.116, 0.155, 0.194, 0.233, 0.272, 0.311, 0.35, 0.389, 0.428, 0.468, 0.507, 0.547, 0.595,
  0.645, 0.695, 0.745, 0.797, 0.85, 0.904, 0.96, 1.017, 1.076, 1.137, 1.199, 1.264, 1.332, 1.402, 1.475, 1.551,
  1.632, 1.717, 1.808, 1.906, 2.013, 2.131, 2.265, 2.416, 2.575,
];

/**
 * How far out the lead takes a putt, m from the muzzle. Spec §12: on the course the worm burner is
 * still a shot (above `ROLL_LIVE_MPS`) to 27–38 m depending on the ground; this is the far end.
 */
export const PUTT_LEAD_MAX_M = 38;

function puttTime(rangeM: number): number {
  const d = Math.min(PUTT_RUN_S.length - 1, Math.max(0, rangeM));
  const k = Math.min(PUTT_RUN_S.length - 2, Math.floor(d));
  return PUTT_RUN_S[k]! + (PUTT_RUN_S[k + 1]! - PUTT_RUN_S[k]!) * (d - k);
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
  const flight = new Float64Array(TABLE_STEPS);
  const out = { distance: 0, seconds: 0 };
  for (let k = 0; k < TABLE_STEPS; k++) {
    carry(club, launchSpeed(club, k / (TABLE_STEPS - 1)), out);
    landing[k] = out.distance;
    flight[k] = out.seconds;
  }
  const first = landing[0]!;
  const last = landing[TABLE_STEPS - 1]!;
  if (!aimsRange(club)) return { landing, flight, min: first, max: first };
  return {
    landing,
    flight,
    min: Math.min(last, Math.max(first, stats.minRangeM)),
    max: Math.max(first, Math.min(last, stats.maxRangeM)),
  };
}

/**
 * Where and when `club`'s ball comes down on flat ground at `speed`: m from the muzzle and seconds
 * after it left, the first time its centre is a radius above the ground, interpolated inside the
 * tick it crossed.
 */
function carry(club: ClubType, speed: number, out: { distance: number; seconds: number }): void {
  const stats = CLUB_STATS[club];
  const launch = degToRad(stats.loftDeg);
  const p = { x: 0, y: TURRET_GEOMETRY.pivotHeight + muzzleRise(club), z: 0 };
  const v = { x: Math.cos(launch) * speed, y: Math.sin(launch) * speed, z: 0 };
  for (let tick = 0; tick < MAX_FLIGHT_TICKS; tick++) {
    const px = p.x;
    const py = p.y;
    flightTick(p, v, stats.gravityScale);
    if (p.y <= BALL_RADIUS) {
      const f = (py - BALL_RADIUS) / Math.max(1e-9, py - p.y);
      out.distance = px + (p.x - px) * f;
      out.seconds = (tick + f) * FIXED_DT;
      return;
    }
  }
  out.distance = p.x;
  out.seconds = MAX_FLIGHT_TICKS * FIXED_DT;
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}
