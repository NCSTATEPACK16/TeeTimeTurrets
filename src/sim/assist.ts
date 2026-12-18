import { TURRET_GEOMETRY, aimsRange, muzzleReach } from "./cannon";
import type { Cart, Vec2XZ } from "./entities/Cart";
import { BOGEY_CONE_RAD, BOGEY_DRAW_M, BOGEY_FOCUS_M, DRAW_CAP } from "./handicap";
import type { PlayerIntent } from "./intent";
import { createLeadSolution, solveLead } from "./lead";
import type { LeadSolution } from "./lead";
import { clearOfObstacles } from "./lineOfSight";
import { NO_KILLER, teamOf } from "./matchConfig";
import type { CartRig } from "./rigs";
import { FIXED_DT } from "./tickConstants";
import type { Sim } from "./world";

/**
 * The player's aim help in the sim (shooting spec §6): whose lead the player is shown, and what
 * that changes about a shot. It is the sim's because the draw it hands a ball changes where the
 * ball goes. Everything here reads sim state and the player's intent, so a replay of the same
 * intents plays the same help.
 *
 * Per tick, before the player's cart steps (`stepAssist`):
 * - **Bogey**: the focus is the enemy whose lead lies nearest the ring, within `BOGEY_FOCUS_M`, of
 *   those within `BOGEY_CONE_RAD` of the turret and in sight. Its lead is what the HUD draws.
 * As a shot leaves (`drawHomeFor`): a Bogey shot whose ring sits within `BOGEY_DRAW_M` of the focus's
 * lead draws toward that target (`draw.ts`), up to its handicap's cap.
 *
 * Scratch has none of it. Neither do the bots, and neither does Target Range, whose carts cannot be
 * hurt: there is nothing to lead.
 */

/** How far above a cart's position its sight line is taken, m: the hull's middle, as bots use. */
const EYE_M = 1;

/** The player's help, written in place every tick. Read by the HUD and the input layer. */
export class PlayerAssist {
  /** The rig the help is on now, or `NO_KILLER`: the target whose lead is shown. */
  focus = NO_KILLER;
  /** The focus's lead with the club in hand, solved this tick. `ok` is false without a focus. */
  readonly lead: LeadSolution = createLeadSolution();
  /** A candidate's lead, before it wins. */
  private readonly trial: LeadSolution = createLeadSolution();

  /** Nothing focused. A rematch, a death and Scratch all start here. */
  clear(): void {
    this.focus = NO_KILLER;
    this.lead.ok = false;
  }

  /** The candidate just solved into `trial` becomes the focus. */
  private take(index: number): void {
    const from = this.trial;
    const to = this.lead;
    this.focus = index;
    to.ok = from.ok;
    to.club = from.club;
    to.x = from.x;
    to.z = from.z;
    to.time = from.time;
    to.yaw = from.yaw;
    to.range = from.range;
  }

  /**
   * Bogey's focus: of the enemies in sight within the cone, the one whose lead is nearest the ring,
   * if within `BOGEY_FOCUS_M`.
   */
  pickNearRing(sim: Sim, cart: Cart): void {
    let best = BOGEY_FOCUS_M;
    for (let i = 1; i < sim.rigs.length; i++) {
      const target = sim.rigs[i]!.cart;
      if (!isEnemyInSight(sim, cart, i, target)) continue;
      const bearing = Math.atan2(target.position.z - cart.position.z, target.position.x - cart.position.x);
      if (Math.abs(wrapAngle(bearing - cart.turretYaw)) > BOGEY_CONE_RAD) continue;
      if (!solveLead(cart, cart.equippedClub, target, FIXED_DT, this.trial)) continue;
      const miss = aimMiss(cart, this.trial.x, this.trial.z);
      if (miss < best) {
        best = miss;
        this.take(i);
      }
    }
  }
}

/**
 * The player's help for this tick, run before the player's cart steps. Returns the intent the cart
 * should step with: the player's own, for now; Beginner's turret and the caddie will change it.
 */
export function stepAssist(sim: Sim, rig: CartRig, intent: PlayerIntent): PlayerIntent {
  const assist = sim.assist;
  assist.clear();
  const cart = rig.cart;
  if (sim.handicap === "scratch" || sim.mode === "range" || cart.dead) return intent;
  if (sim.handicap === "bogey") assist.pickNearRing(sim, cart);
  return intent;
}

/**
 * The cart the player's shot leaving now should draw toward, by rig index, or `NO_KILLER`: on Bogey,
 * the focus, when the ring sits within `BOGEY_DRAW_M` of its lead.
 */
export function drawHomeFor(sim: Sim, cart: Cart): number {
  if (DRAW_CAP[sim.handicap] <= 0) return NO_KILLER;
  const assist = sim.assist;
  if (assist.focus === NO_KILLER || !assist.lead.ok) return NO_KILLER;
  if (sim.handicap === "bogey" && aimMiss(cart, assist.lead.x, assist.lead.z) > BOGEY_DRAW_M) return NO_KILLER;
  return assist.focus;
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

/** Folds an angle into [-PI, PI]. */
function wrapAngle(radians: number): number {
  return Math.atan2(Math.sin(radians), Math.cos(radians));
}

const ringScratch: Vec2XZ = { x: 0, z: 0 };
