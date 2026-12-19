import { ClubType, applyAimSpread } from "../physics/Ballistics";
import { TURRET_GEOMETRY, aimsRange, clampRange, muzzleReach } from "./cannon";
import { CART_HULL } from "./entities/Cart";
import type { Cart, Vec2XZ } from "./entities/Cart";
import {
  BEGINNER_CONE_MARGIN_RAD,
  BEGINNER_CYCLE_CONE_RAD,
  BEGINNER_HOLD_RAD,
  BEGINNER_LOST_S,
  BEGINNER_RANGE_RATE_M_PER_S,
  BEGINNER_RANGE_WEIGHT,
  BEGINNER_READY_M,
  BEGINNER_READY_RAD,
  BEGINNER_SPREAD,
  BEGINNER_TUNING,
  BOGEY_CONE_RAD,
  BOGEY_DRAW_M,
  BOGEY_FOCUS_M,
  DRAW_CAP,
  caddieClub,
} from "./handicap";
import { NO_PICK, copyIntent, neutralIntent } from "./intent";
import type { PlayerIntent } from "./intent";
import { createLeadSolution, solveLead } from "./lead";
import type { LeadSolution } from "./lead";
import { clearOfObstacles } from "./lineOfSight";
import { NO_RIG } from "./events";
import { NO_KILLER, teamOf } from "./matchConfig";
import type { CartRig } from "./rigs";
import { FIXED_DT } from "./tickConstants";
import type { Sim } from "./world";

/**
 * The player's aim help in the sim (shooting spec §6): whose lead the player is shown, and what
 * that changes about a shot. It is the sim's because what it does changes where a ball goes and when
 * it leaves. Everything here reads sim state and the player's intent, so a replay of the same
 * intents plays the same help.
 *
 * Per tick, before the player's cart steps (`stepAssist`):
 * - **Bogey**: the focus is the enemy whose lead lies nearest the ring, within `BOGEY_FOCUS_M`, of
 *   those within `BOGEY_CONE_RAD` of the turret and in sight. Its lead is what the HUD draws.
 * - **Beginner**: the focus is the lock. A target is locked by itself when its lead is within the
 *   device's cone of the turret, next target (Tab) moves the lock to the right, a tap on a cart moves
 *   it there if that cart could be locked (`PlayerIntent.pickTarget`), and the lock is let go
 *   when it dies, falls `BEGINNER_HOLD_RAD` off the turret, or has had no lead for `BEGINNER_LOST_S`.
 *   While a shot is in progress the turret turns itself onto the lock's lead, and a shot let go before
 *   it is lined up waits for it (`CartIntent.waitForAim`).
 * As a shot leaves (`shots.ts`): it draws toward the focus (`drawHomeFor`, `draw.ts`), on Bogey only
 * if the ring sits within `BOGEY_DRAW_M` of the lead, and a Beginner's locked shot takes a little of
 * the club's spread from the match's seeded stream (`assistSpread`).
 *
 * Scratch has none of it. Neither do the bots, and neither does Target Range, whose carts cannot be
 * hurt: there is nothing to lead.
 */

/** Channel index for the assisted shots' spread, beside `GOPHER_CHANNEL` (7). */
export const ASSIST_CHANNEL = 8;

/** How far above a cart's position its sight line is taken, m: the hull's middle, as bots use. */
const EYE_M = 1;

/** The clubs the caddie tries, shortest first. */
const CADDIE_ORDER: readonly ClubType[] = [ClubType.Putter, ClubType.Iron, ClubType.Driver];

/** The player's help, written in place every tick. Read by the HUD and the input layer. */
export class PlayerAssist {
  /**
   * The rig the help is on now, or `NO_KILLER`: the target whose lead is shown. On Bogey the one
   * nearest the ring; on Beginner the lock, on the ticks it has a lead.
   */
  focus = NO_KILLER;
  /**
   * The focus's lead, solved this tick, `ok` false without a focus. For the club in hand, or with the
   * caddie on and no shot in progress, for the club the caddie hands (`lead.club`).
   */
  readonly lead: LeadSolution = createLeadSolution();
  /** Beginner's lock, or `NO_KILLER`. Unlike the focus it is kept from tick to tick. */
  lock = NO_KILLER;
  /** Beginner: after this tick's turn the shot in hand is lined up on the lock's lead. */
  aligned = false;
  /**
   * The caddie is on: between shots it hands the club for the focus's lead (`caddieClub`), and every
   * lead is solved for the club it would hand. The player's to keep: a rematch leaves it, and a new
   * handicap starts it as that handicap does (`caddieStartsOn`).
   */
  caddie = false;
  /** Seconds the lock has had no lead. */
  private lockLostFor = 0;
  /** A shot is in progress this tick: no new lock and no club handed, and leads are for the club in hand. */
  private busy = false;
  /** A candidate's lead, before it wins. */
  private readonly trial: LeadSolution = createLeadSolution();
  /** The caddie's second choice of club, while it checks it. */
  private readonly spare: LeadSolution = createLeadSolution();
  /** The intent the player's cart steps with when the help changes it. */
  private readonly out: PlayerIntent = neutralIntent();

  /** Nothing focused or locked. A rematch, a death and Scratch all start here. The caddie is kept. */
  clear(): void {
    this.lock = NO_KILLER;
    this.lockLostFor = 0;
    this.clearTick();
  }

  /** This tick's answer, empty: the lock is kept. */
  private clearTick(): void {
    this.focus = NO_KILLER;
    this.lead.ok = false;
    this.aligned = false;
  }

  /** The candidate just solved into `trial` becomes the focus. */
  private take(index: number): void {
    this.focus = index;
    copyLead(this.trial, this.lead);
  }

  /**
   * The help's tick on Bogey or Beginner. Returns the intent the cart steps with: the player's own, or
   * a copy the help has added its turn or the caddie's club to.
   */
  step(sim: Sim, cart: Cart, intent: PlayerIntent): PlayerIntent {
    this.clearTick();
    this.busy = intent.fire || cart.charge > 0 || cart.waitingToFire;
    // C turns the caddie on or off; picking a club by hand turns it off.
    if (intent.toggleCaddie) this.turnCaddie(sim, cart, !this.caddie);
    else if (intent.selectClub !== null) this.turnCaddie(sim, cart, false);
    if (sim.handicap === "bogey") {
      this.lock = NO_KILLER;
      this.lockLostFor = 0;
      this.pickNearRing(sim, cart);
      return this.handClub(sim, cart, intent);
    }
    return this.handClub(sim, cart, this.stepBeginner(sim, cart, intent));
  }

  /**
   * Bogey's focus: of the enemies in sight within the cone, the one whose lead is nearest the ring,
   * if within `BOGEY_FOCUS_M`.
   */
  private pickNearRing(sim: Sim, cart: Cart): void {
    let best = BOGEY_FOCUS_M;
    for (let i = 1; i < sim.rigs.length; i++) {
      const target = sim.rigs[i]!.cart;
      if (!isEnemyInSight(sim, cart, i, target)) continue;
      if (Math.abs(offTurret(cart, target)) > BOGEY_CONE_RAD) continue;
      if (!this.solveFor(cart, target, this.trial)) continue;
      const miss = aimMiss(cart, this.trial.x, this.trial.z);
      if (miss < best) {
        best = miss;
        this.take(i);
      }
    }
  }

  /**
   * Beginner's tick: the lock kept, moved or found, then the turret turned onto its lead while a shot
   * is in progress.
   */
  private stepBeginner(sim: Sim, cart: Cart, intent: PlayerIntent): PlayerIntent {
    if (this.lock !== NO_KILLER) {
      const target = sim.rigs[this.lock]!.cart;
      if (target.dead || Math.abs(offTurret(cart, target)) > BEGINNER_HOLD_RAD) this.lock = NO_KILLER;
    }
    if (intent.nextTarget) this.relock(this.nextToTheRight(sim, cart));
    if (intent.pickTarget !== NO_PICK) this.relock(this.pickable(sim, cart, intent.pickTarget));
    if (this.lock === NO_KILLER && !this.busy) {
      this.relock(this.bestInCone(sim, cart, BEGINNER_TUNING[intent.aimDevice].coneRad));
    }
    if (this.lock !== NO_KILLER) {
      const target = sim.rigs[this.lock]!.cart;
      if (isEnemyInSight(sim, cart, this.lock, target) && this.solveFor(cart, target, this.trial)) {
        this.lockLostFor = 0;
        this.take(this.lock);
      } else {
        this.lockLostFor += FIXED_DT;
        if (this.lockLostFor >= BEGINNER_LOST_S - 1e-9) this.lock = NO_KILLER;
      }
    }
    // A lead for another club is the caddie's, between shots: nothing to line up until it is in hand.
    const club = cart.equippedClub;
    if (this.focus === NO_KILLER || this.lead.club !== club) return intent;

    // Lined up: the turret onto the lead's bearing and, for a club aimed by distance, the ring onto its
    // range. The turn is the help's only while a shot is in progress; the player's own aim adds to it.
    const out = copyIntent(intent, this.out);
    const ranged = aimsRange(club);
    const yawError = wrapAngle(this.lead.yaw - cart.turretYaw);
    const rangeError = ranged ? this.lead.range - cart.aimRange : 0;
    if (this.busy) {
      const slew = BEGINNER_TUNING[intent.aimDevice].slewRadPerS * FIXED_DT;
      const wind = BEGINNER_RANGE_RATE_M_PER_S * FIXED_DT;
      out.aimDelta += clampAbs(yawError, slew);
      out.aimRangeDelta += clampAbs(rangeError, wind);
    }
    const yawAfter = wrapAngle(yawError - out.aimDelta);
    const rangeAfter = ranged ? this.lead.range - clampRange(club, cart.aimRange + out.aimRangeDelta) : 0;
    this.aligned = Math.abs(yawAfter) < BEGINNER_READY_RAD && Math.abs(rangeAfter) < BEGINNER_READY_M;
    out.waitForAim = !this.aligned;
    return out;
  }

  /** A new lock, if there is one to take. */
  private relock(index: number): void {
    if (index === NO_KILLER) return;
    this.lock = index;
    this.lockLostFor = 0;
  }

  /**
   * Beginner's pick: of the enemies in sight whose lead is within `coneRad` of the turret, the one
   * with the least turn to its lead, a metre of range counting `BEGINNER_RANGE_WEIGHT` rad.
   */
  private bestInCone(sim: Sim, cart: Cart, coneRad: number): number {
    let best = NO_KILLER;
    let bestScore = Infinity;
    for (let i = 1; i < sim.rigs.length; i++) {
      if (!this.leadInCone(sim, cart, i, coneRad)) continue;
      const score = Math.abs(wrapAngle(this.trial.yaw - cart.turretYaw)) + this.trial.range * BEGINNER_RANGE_WEIGHT;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best;
  }

  /**
   * Next target: the enemy to the right of the lock, by bearing from the turret, of those with a lead
   * within `BEGINNER_CYCLE_CONE_RAD`; after the rightmost, round to the leftmost. With no lock, the
   * best of them. `NO_KILLER` when there is no other.
   */
  private nextToTheRight(sim: Sim, cart: Cart): number {
    if (this.lock === NO_KILLER) return this.bestInCone(sim, cart, BEGINNER_CYCLE_CONE_RAD);
    const from = offTurret(cart, sim.rigs[this.lock]!.cart);
    let right = NO_KILLER;
    let rightAt = Infinity;
    let leftmost = NO_KILLER;
    let leftmostAt = Infinity;
    for (let i = 1; i < sim.rigs.length; i++) {
      if (i === this.lock || !this.leadInCone(sim, cart, i, BEGINNER_CYCLE_CONE_RAD)) continue;
      const at = offTurret(cart, sim.rigs[i]!.cart);
      if (at > from && at < rightAt) {
        right = i;
        rightAt = at;
      }
      if (at < leftmostAt) {
        leftmost = i;
        leftmostAt = at;
      }
    }
    return right !== NO_KILLER ? right : leftmost;
  }

  /**
   * The cart the player tapped, `i`, if it can be locked, or `NO_KILLER`: a rig that exists and is
   * not the player, an enemy alive and in sight, no further off the turret than a lock is kept
   * (`BEGINNER_HOLD_RAD`), and with a lead. Any cone, unlike Tab's: the player chose it. The index
   * comes from the UI, so it is checked rather than trusted.
   */
  private pickable(sim: Sim, cart: Cart, i: number): number {
    if (!Number.isInteger(i) || i < 1 || i >= sim.rigs.length) return NO_KILLER;
    const target = sim.rigs[i]!.cart;
    if (!isEnemyInSight(sim, cart, i, target)) return NO_KILLER;
    if (Math.abs(offTurret(cart, target)) > BEGINNER_HOLD_RAD) return NO_KILLER;
    return this.solveFor(cart, target, this.trial) ? i : NO_KILLER;
  }

  /** Rig `i` is an enemy in sight whose lead, solved into `trial`, is within `coneRad` of the turret. */
  private leadInCone(sim: Sim, cart: Cart, i: number, coneRad: number): boolean {
    const target = sim.rigs[i]!.cart;
    if (!isEnemyInSight(sim, cart, i, target)) return false;
    if (Math.abs(offTurret(cart, target)) > coneRad + BEGINNER_CONE_MARGIN_RAD) return false;
    if (!this.solveFor(cart, target, this.trial)) return false;
    return Math.abs(wrapAngle(this.trial.yaw - cart.turretYaw)) <= coneRad;
  }

  /** `target`'s lead into `out`: for the club in hand, or between shots with the caddie on, for its club. */
  private solveFor(cart: Cart, target: Cart, out: LeadSolution): boolean {
    if (!this.caddie || this.busy) return solveLead(cart, cart.equippedClub, target, FIXED_DT, out);
    return this.caddieSolve(cart, target, out);
  }

  /**
   * The lead with the club the caddie would hand. It reads the lead, not the cart: a cart racing away
   * from 40 m is past the iron's reach by the time a pitch gets there, so it is the driver's. The club
   * for where the cart is now goes first, and is kept if its own lead stays in its band; otherwise the
   * first other club whose lead falls in its band; failing that, the first club's lead.
   */
  private caddieSolve(cart: Cart, target: Cart, out: LeadSolution): boolean {
    const locked = cart.driverLocked;
    const now = Math.hypot(target.position.x - cart.position.x, target.position.z - cart.position.z);
    const first = caddieClub(now, cart.equippedClub, locked);
    if (solveLead(cart, first, target, FIXED_DT, out) && caddieClub(out.range, first, locked) === first) return true;
    for (let k = 0; k < CADDIE_ORDER.length; k++) {
      const club = CADDIE_ORDER[k]!;
      if (club === first || (club === ClubType.Driver && locked)) continue;
      if (!solveLead(cart, club, target, FIXED_DT, this.spare)) continue;
      if (caddieClub(this.spare.range, club, locked) !== club) continue;
      copyLead(this.spare, out);
      return true;
    }
    return solveLead(cart, first, target, FIXED_DT, out);
  }

  /** Between shots, the caddie puts the club for the focus's lead in hand, and says so. */
  private handClub(sim: Sim, cart: Cart, intent: PlayerIntent): PlayerIntent {
    if (!this.caddie || this.busy || this.focus === NO_KILLER) return intent;
    const club = this.lead.club;
    if (club === cart.equippedClub) return intent;
    const out = intent === this.out ? intent : copyIntent(intent, this.out);
    out.selectClub = club;
    const p = cart.position;
    sim.events.push("caddie", sim.tickCount, 0, this.focus, this.lead.range, p.x, p.y, p.z, club);
    return out;
  }

  /** The caddie on or off, said in the event log for the HUD's toast. */
  private turnCaddie(sim: Sim, cart: Cart, on: boolean): void {
    if (this.caddie === on) return;
    this.caddie = on;
    const p = cart.position;
    sim.events.push("caddie", sim.tickCount, 0, NO_RIG, on ? 1 : 0, p.x, p.y, p.z);
  }
}

/**
 * The player's help for this tick, run before the player's cart steps. Returns the intent the cart
 * should step with: the player's own, or a copy with the help's turn or the caddie's club in it.
 */
export function stepAssist(sim: Sim, rig: CartRig, intent: PlayerIntent): PlayerIntent {
  const assist = sim.assist;
  if (sim.handicap === "scratch" || sim.mode === "range" || rig.cart.dead) {
    assist.clear();
    return intent;
  }
  return assist.step(sim, rig.cart, intent);
}

/**
 * The cart the player's shot leaving now should draw toward, by rig index, or `NO_KILLER`: the focus,
 * and on Bogey only when the ring sits within `BOGEY_DRAW_M` of its lead.
 */
export function drawHomeFor(sim: Sim, cart: Cart): number {
  if (DRAW_CAP[sim.handicap] <= 0) return NO_KILLER;
  const assist = sim.assist;
  if (assist.focus === NO_KILLER || !assist.lead.ok) return NO_KILLER;
  if (sim.handicap === "bogey" && aimMiss(cart, assist.lead.x, assist.lead.z) > BOGEY_DRAW_M) return NO_KILLER;
  return assist.focus;
}

/**
 * How far off its line the player's shot leaving now goes, rad: on Beginner with a lock, a draw from
 * the match's seeded stream inside `BEGINNER_SPREAD` of the club's own aim cone, as a bot's shot takes
 * its spread (`bot.ts`). Every other shot of the player's goes where it is aimed, and draws nothing.
 */
export function assistSpread(sim: Sim, club: ClubType): number {
  if (sim.handicap !== "beginner" || sim.assist.focus === NO_KILLER) return 0;
  return applyAimSpread(0, club, sim.assistRandom) * BEGINNER_SPREAD;
}

/**
 * The shot in hand, fired now, would hit the focus: the HUD's green. On Beginner when it is lined up
 * (`aligned`). On Bogey when the ring sits on the lead within the target's hull, or near enough that
 * the draw bends it the rest of the way: within `BOGEY_DRAW_M`, and within what the cap can bend over
 * the flight, a·T²/2.
 */
export function onTarget(sim: Sim): boolean {
  const assist = sim.assist;
  const cart = sim.cart;
  if (assist.focus === NO_KILLER || !assist.lead.ok || assist.lead.club !== cart.equippedClub) return false;
  if (sim.handicap === "beginner") return assist.aligned;
  const miss = aimMiss(cart, assist.lead.x, assist.lead.z);
  if (miss <= CART_HULL.radius) return true;
  const t = assist.lead.time;
  return miss <= BOGEY_DRAW_M && miss <= CART_HULL.radius + 0.5 * DRAW_CAP[sim.handicap] * t * t;
}

/**
 * How far the spot (`x`, `z`) is from where the shot in hand goes, m. For a club aimed by distance,
 * from the ring (`Cart.ringSpot`). For the putter, which streams along a line rather than landing on
 * a ring, from its line of fire out of the muzzle.
 */
export function aimMiss(cart: Cart, x: number, z: number): number {
  if (aimsRange(cart.equippedClub)) {
    cart.ringSpot(ringScratch);
    return Math.hypot(x - ringScratch.x, z - ringScratch.z);
  }
  const yaw = cart.turretYaw;
  const forward = TURRET_GEOMETRY.pivotForward;
  const reach = muzzleReach(cart.equippedClub);
  const mx = cart.position.x + Math.cos(cart.heading) * forward + Math.cos(yaw) * reach;
  const mz = cart.position.z + Math.sin(cart.heading) * forward + Math.sin(yaw) * reach;
  const dx = x - mx;
  const dz = z - mz;
  const along = dx * Math.cos(yaw) + dz * Math.sin(yaw);
  if (along <= 0) return Math.hypot(dx, dz);
  return Math.abs(dz * Math.cos(yaw) - dx * Math.sin(yaw));
}

/** Rig `i` is on the other side, alive, and not behind a building from `cart`. */
function isEnemyInSight(sim: Sim, cart: Cart, i: number, target: Cart): boolean {
  if (target.dead || teamOf(i) === teamOf(0)) return false;
  const a = cart.position;
  const b = target.position;
  return clearOfObstacles(sim.obstacles, a.x, a.y + EYE_M, a.z, b.x, b.y + EYE_M, b.z);
}

/** The bearing from `cart` to `target`, from the turret's line, rad: positive is to the right. */
function offTurret(cart: Cart, target: Cart): number {
  const bearing = Math.atan2(target.position.z - cart.position.z, target.position.x - cart.position.x);
  return wrapAngle(bearing - cart.turretYaw);
}

/** Folds an angle into [-PI, PI]. */
function wrapAngle(radians: number): number {
  return Math.atan2(Math.sin(radians), Math.cos(radians));
}

/** Every field of one lead into another. */
function copyLead(from: LeadSolution, to: LeadSolution): void {
  to.ok = from.ok;
  to.club = from.club;
  to.x = from.x;
  to.z = from.z;
  to.time = from.time;
  to.yaw = from.yaw;
  to.range = from.range;
}

function clampAbs(value: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, value));
}

const ringScratch: Vec2XZ = { x: 0, z: 0 };
