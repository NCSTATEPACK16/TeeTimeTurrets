import { ClubType } from "../physics/Ballistics";
import { PUTT_LEAD_MAX_M, TURRET_GEOMETRY, aimsRange, clubRange, flightTimeForRange, muzzleReach } from "./cannon";
import { FIXED_DT } from "./tickConstants";

/**
 * The lead (shooting spec §6): where to put the landing ring so the ball arrives where a moving
 * cart will be, rather than where it is. Without one a moving cart is nearly unhittable: the
 * prototype measured 1–3% of shots, and 21–27% with this solve (`docs/prototypes/shooting-lab/`).
 *
 * It reads sim state only -- a cart's position, heading, speed and turn rate -- so the player's
 * assist and a bot could run the same solve, and a server would get the same answer. Pure,
 * allocation-free and Rapier-free: the caller owns every output object.
 *
 * **How.** A cart is assumed to keep its speed and its rate of turn. The solve is for the moment
 * the ball and the cart arrive together: for a guess of that moment it asks the range table how long
 * a shot to where the cart will be then takes (`flightTimeForRange`, flown with `flightTick`, or the
 * putter's measured run), and it corrects the guess, five times (spec §6). The prototype moved the
 * guess to that answer each time. This takes the secant through the last two guesses instead: it
 * settles a crossing cart to the millimetre as the prototype's step does, and also a cart driving at
 * or away from the shooter, where five of the prototype's steps leave the spot still moving by more
 * than `LEAD_SETTLED_M` (`lead.test.ts`). Distances are measured from the muzzle where the shooter
 * will be when the ball leaves, so a cart driving while it shoots still leads correctly.
 *
 * It cannot see a cart change its mind. Braking or a new turn after the ball leaves is the dodge,
 * and the spec keeps it (§7, "Why misses remain").
 */

/** What the lead reads of a cart. A `Cart` is one. */
export interface LeadMover {
  readonly position: { readonly x: number; readonly z: number };
  /** Chassis yaw, radians. */
  readonly heading: number;
  /** Signed speed along `heading`, m/s. */
  readonly speed: number;
  /** Rad/s of turn, positive as `heading` grows. */
  readonly turnRate: number;
}

/** A turn slower than this is a straight line: the arc's radius would be numerically huge. */
const STRAIGHT_RAD_S = 1e-4;

/**
 * Where `m` will be `t` seconds from now if it keeps its speed and its rate of turn, written into
 * `out`: on a turn, the arc's chord, in closed form.
 *
 * The arc starts half a tick's turn on from `heading`. A cart turns and then moves, every tick
 * (`Cart.stepDrive`), so each step runs along the heading at the end of its tick, and that polygon
 * is the arc begun half a turn-step later. Predicting from the heading itself puts a pitch at a cart
 * on half lock a quarter of a metre off its centre (`lead.test.ts`).
 */
export function predictMover(m: LeadMover, t: number, out: { x: number; z: number }): { x: number; z: number } {
  const w = m.turnRate;
  const h = m.heading + w * FIXED_DT * 0.5;
  if (Math.abs(w) < STRAIGHT_RAD_S) {
    out.x = m.position.x + Math.cos(h) * m.speed * t;
    out.z = m.position.z + Math.sin(h) * m.speed * t;
    return out;
  }
  const r = m.speed / w;
  out.x = m.position.x + r * (Math.sin(h + w * t) - Math.sin(h));
  out.z = m.position.z - r * (Math.cos(h + w * t) - Math.cos(h));
  return out;
}

/** A solved lead. Made once per caller with `createLeadSolution` and written in place. */
export interface LeadSolution {
  /** Whether the club can reach where the target will be. Nothing else is meaningful without it. */
  ok: boolean;
  /** The club it was solved for. */
  club: ClubType;
  /** Where the ball meets the target: the spot to put the ring on, world XZ over flat ground. */
  x: number;
  z: number;
  /** Seconds from now until the ball gets there: until it leaves, then its flight. */
  time: number;
  /**
   * The turret yaw, world space, that points at the spot from where the shooter is now, and the
   * landing distance from its muzzle that reaches it: the aim that puts the ring on the lead.
   */
  yaw: number;
  range: number;
}

export function createLeadSolution(): LeadSolution {
  return { ok: false, club: ClubType.Putter, x: 0, z: 0, time: 0, yaw: 0, range: 0 };
}

/** The spec's count: five corrections, each a look-up in the range table. */
export const LEAD_ITERATIONS = 5;

/**
 * How far outside a club's span a lead may fall and still count, m. The ring stops at the span's end
 * and the shot lands that much short or long: the iron's 3.5 m divot or the draw still covers it.
 */
export const LEAD_SLACK_M = 1.5;

/**
 * How far the last correction may still move the spot, m, for the lead to count as settled. A cart
 * running straight away from a slowing putt is one the ball cannot catch: the guesses run off after
 * it instead of settling, and that is reported as no lead.
 */
export const LEAD_SETTLED_M = 0.5;

/** No shot in the game is in the air or rolling for longer, s; a guess past it is a runaway. */
const MAX_LEAD_S = 8;

const shooterAt = { x: 0, z: 0 };
const guess = { x: 0, z: 0 };

/**
 * Solves `club`'s lead on `target` for `shooter`, whose ball leaves `launchInS` seconds from now,
 * into `out`. Returns `out.ok`.
 */
export function solveLead(
  shooter: LeadMover,
  club: ClubType,
  target: LeadMover,
  launchInS: number,
  out: LeadSolution,
): boolean {
  out.ok = false;
  out.club = club;
  const forward = TURRET_GEOMETRY.pivotForward;
  const reach = muzzleReach(club);

  // The turret's pivot when the ball leaves: the shooter keeps its own speed and turn until then.
  predictMover(shooter, launchInS, shooterAt);
  const launchHeading = shooter.heading + shooter.turnRate * launchInS;
  const px = shooterAt.x + Math.cos(launchHeading) * forward;
  const pz = shooterAt.z + Math.sin(launchHeading) * forward;

  // `miss(t)`: how much later than `t` a ball aimed at where the target is at `t` gets there. The
  // lead is its root. The first correction is the prototype's step from "where it is now".
  let tPrev = 0;
  let missPrev = arrival(club, target, 0, px, pz, reach, launchInS);
  let t = missPrev;
  let step = t;
  for (let k = 1; k < LEAD_ITERATIONS; k++) {
    const miss = arrival(club, target, t, px, pz, reach, launchInS) - t;
    let next = t + miss;
    const slope = (miss - missPrev) / (t - tPrev);
    if (Number.isFinite(slope) && Math.abs(slope) > 1e-9) {
      const secant = t - miss / slope;
      if (secant >= 0 && secant <= MAX_LEAD_S) next = secant;
    }
    tPrev = t;
    missPrev = miss;
    step = next - t;
    t = next;
    if (step === 0) break;
  }
  if (!(t >= 0 && t <= MAX_LEAD_S)) return false;
  if (Math.abs(step * target.speed) > LEAD_SETTLED_M) return false;

  predictMover(target, t, guess);
  const d = Math.hypot(guess.x - px, guess.z - pz) - reach;
  const min = aimsRange(club) ? clubRange(club).min - LEAD_SLACK_M : 0;
  const max = aimsRange(club) ? clubRange(club).max + LEAD_SLACK_M : PUTT_LEAD_MAX_M;
  if (d < min || d > max) return false;

  // The aim from where the shooter is now: what puts the ring on the spot this tick.
  const nx = shooter.position.x + Math.cos(shooter.heading) * forward;
  const nz = shooter.position.z + Math.sin(shooter.heading) * forward;
  out.x = guess.x;
  out.z = guess.z;
  out.time = t;
  out.yaw = Math.atan2(guess.z - nz, guess.x - nx);
  out.range = Math.hypot(guess.x - nx, guess.z - nz) - reach;
  out.ok = true;
  return true;
}

/**
 * Seconds from now until a ball from the pivot at (`px`, `pz`), leaving in `launchInS`, gets to
 * where `target` will be `t` seconds from now. Writes the spot into `guess`.
 */
function arrival(
  club: ClubType,
  target: LeadMover,
  t: number,
  px: number,
  pz: number,
  reach: number,
  launchInS: number,
): number {
  predictMover(target, t, guess);
  return launchInS + flightTimeForRange(club, Math.hypot(guess.x - px, guess.z - pz) - reach);
}
