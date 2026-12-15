import { CLUB_STATS, ROLL_LIVE_MPS } from "../physics/Ballistics";
import type { ClubType } from "../physics/Ballistics";
import { applyDamage } from "./health";
import { teamOf } from "./matchConfig";
import type { Cart } from "./entities/Cart";
import type { PooledBall } from "./entities/BallPool";

/**
 * The combat orchestrator: the only module in the project that reads Rapier collision events.
 *
 * It sits alongside world.ts rather than inside it, following the leaf-module split the ammo
 * system established (BallPool.ts / Pickup.ts): world.ts imports this, this imports nothing from
 * world.ts, and the damage rules stay testable without a Sim.
 *
 * Every existing proximity check in this codebase (isGrounded, ballsNear) is polling; this is
 * deliberately not. A ball crossing a target at 40 m/s covers 0.67 m per tick,
 * so a radius check either misses it or has to be wide enough to register hits that visibly
 * missed. Real contact events do not have that failure.
 *
 * See docs/superpowers/specs/2026-09-02-targets-health-combat-design.md §4.
 */

/**
 * One stroke of damage: what the water costs. A ball does its club's `damage` instead
 * (`CLUB_STATS`), which for the putter and iron is this same one point.
 */
export const STROKE_DAMAGE = 1;

/**
 * A ram does one point of damage per `RAM_MPS_PER_DAMAGE` m/s of closing speed, up to
 * `RAM_MAX_DAMAGE`. It used to be 0.8 per m/s uncapped, which against an 8-point bar made every
 * ram at speed a kill -- for both carts. Ramming hurts; shooting stays the way to kill something.
 */
const RAM_MPS_PER_DAMAGE = 6;
export const RAM_MAX_DAMAGE = 2;
/**
 * m/s. When one cart's own approach speed exceeds the other's by more than this, it is the rammer
 * and takes half the damage it deals. Inside it -- a head-on -- both take the full amount.
 */
const RAMMER_MARGIN_MPS = 1;
/** Below this, contact between two carts is parking, not ramming: no damage and no shove. */
export const SHUNT_MIN_SPEED = 3;
/** Fraction of the closing speed each cart carries away from a shunt as `shuntVelocity`. */
export const SHUNT_VELOCITY_TRANSFER = 0.5;
/**
 * m/s of shove, along the ball's line, that a knockback club (the driver's stinger) gives the cart
 * it hurts, on top of taking its speed down to the club's `knockback` share. Decays like a shunt.
 */
export const KNOCKBACK_SHOVE_MPS = 3;

/** What a collider handle turns out to belong to: a fired ball, or a cart. */
export type Actor = { kind: "ball"; ball: PooledBall } | { kind: "cart"; cart: Cart; index: number };

/**
 * Collider handle -> entity. A drained collision event carries two integer handles and nothing
 * else, so this lookup is the whole reason the spec's `{ targets, carts, stats }` context could
 * not work as written -- see the implementation plan's stated departures.
 */
export class CombatRegistry {
  private readonly actors = new Map<number, Actor>();

  /** The pooled ball itself, not just its body: `firedBy` is what a kill is attributed to. */
  registerBall(handle: number, ball: PooledBall): void {
    this.actors.set(handle, { kind: "ball", ball });
  }

  /** `index` is the cart's index in `Sim.rigs` -- the same index the scoreboard, the bot
   *  array and the nameplates all use, so no second identity has to be mapped to it. */
  registerCart(handle: number, cart: Cart, index: number): void {
    this.actors.set(handle, { kind: "cart", cart, index });
  }

  get(handle: number): Actor | undefined {
    return this.actors.get(handle);
  }

  /** Forgets every handle, for a world that is being rebuilt: its handles start over. */
  clear(): void {
    this.actors.clear();
  }
}

/** The slice of RAPIER.EventQueue this module uses -- narrow so tests can script contacts. */
export interface CollisionEventSource {
  drainCollisionEvents(f: (handle1: number, handle2: number, started: boolean) => void): void;
}

export interface CombatContext {
  registry: CombatRegistry;
  /**
   * A fired ball connected with something. `shooter` is the rig that fired it; `x`/`y`/`z` are the
   * ball's position at impact, which is where a hit marker floats.
   *
   * This replaces `ctx.stats.directHits += 1` written inline here, and the move is the fix for
   * `docs/TEST-AND-SPEC-PITFALLS.md` §4: `Stats` is the **player's**, and crediting it from a
   * module that could not tell whose ball it was meant a bot's hit inflated the player's
   * accuracy. `world.ts` now decides, and it decides by asking whether `shooter` is rig 0.
   *
   * `club` is what the ball was fired with, null for a mortar round: the hit marker's word.
   */
  onBallHit: (
    shooter: number,
    victim: number,
    damage: number,
    x: number,
    y: number,
    z: number,
    club: ClubType | null,
  ) => void;
  /**
   * A ram hurt a cart. `rammer` is the other cart, `victim` the one that took `damage`, and
   * `x`/`y`/`z` is where the victim was. Reported for feedback only; the damage is already applied.
   */
  onRamDamage: (rammer: number, victim: number, damage: number, x: number, y: number, z: number) => void;
  /**
   * A shield plate took a hit or a ram whole: `attacker` landed it, `victim` lost the plate and no
   * damage. `byBall` tells a shot from a ram, since only a shot counts toward accuracy. Optional so
   * a test context that never meets a shield need not supply it.
   */
  onShieldHit?: (attacker: number, victim: number, byBall: boolean, x: number, y: number, z: number) => void;
  /**
   * Called once, on the contact that takes a cart from above zero HP to zero.
   *
   * `victim` and `killer` are rig indices; `killer` is `NO_KILLER` for a death nobody caused.
   * Both are passed rather than looked up, because a `rigs.indexOf` at the point of a kill would
   * be a second way of answering a question the registry already answered.
   */
  onCartKilled: (cart: Cart, victim: number, killer: number) => void;
  /**
   * Target Range: nobody hurts anybody. A ball glances off a cart with no damage and no credit, and
   * a ram shoves without hurting. Absent or false: the arena's rules.
   */
  harmless?: boolean;
}

/**
 * World-space velocity of a cart, reconstructed from the state the cart owns rather than read off
 * its rigid body: the body is kinematic, so its "velocity" is whatever translation the character
 * controller last resolved, which is not the cart's intent. This is the same set of terms
 * Cart.step folds into desiredTranslation.
 */
function cartVelocity(cart: Cart, out: { x: number; z: number }): void {
  out.x = Math.cos(cart.heading) * cart.speed + cart.recoil.x + cart.shuntVelocity.x;
  out.z = Math.sin(cart.heading) * cart.speed + cart.recoil.z + cart.shuntVelocity.z;
}

// Per-tick scratch, reused across contacts, per the AGENTS.md no-allocation-in-the-hot-loop rule.
const velA = { x: 0, z: 0 };
const velB = { x: 0, z: 0 };

/**
 * Drains one tick's collision events and resolves each independently -- no cross-contact state,
 * matching how BallPool.step already treats each pooled ball.
 */
export function processContacts(queue: CollisionEventSource, ctx: CombatContext): void {
  // The handler is one module-level function rather than a closure over `ctx`, which would be a
  // new function object every tick; `ctx` rides in this slot for the length of the drain.
  drainContext = ctx;
  try {
    queue.drainCollisionEvents(handleContact);
  } finally {
    drainContext = null;
  }
}

/** The context `processContacts` is draining for; null outside a drain. */
let drainContext: CombatContext | null = null;

function handleContact(handle1: number, handle2: number, started: boolean): void {
  const ctx = drainContext;
  if (!started || ctx === null) return;
  const a = ctx.registry.get(handle1);
  const b = ctx.registry.get(handle2);
  if (!a || !b) return;

  if (a.kind === "ball" && b.kind === "cart") return ballHitsCart(a.ball, b, ctx);
  if (b.kind === "ball" && a.kind === "cart") return ballHitsCart(b.ball, a, ctx);
  if (a.kind === "cart" && b.kind === "cart") return cartsShunt(a, b, ctx);
}

function ballHitsCart(ball: PooledBall, victim: { cart: Cart; index: number }, ctx: CombatContext): void {
  // A shot hurts while it is in the air, once. A landed ball is ammo lying on the grass, and a
  // spent one already hit something -- the hull and the capsule are two contacts, not two hits.
  if (ball.state !== "flying" || ball.spent) return;
  // Once it has come down, only a rolling club's ball is still a shot, and only while it has pace
  // (`LandingRule`). A pitch that bit or a stinger running out is done.
  if (ball.touchedDown && !rollingLive(ball)) return;
  if (ctx.harmless === true) return;
  const cart = victim.cart;
  // A cart awaiting respawn is out of the world: it takes no damage, no stroke, and generates
  // no accuracy credit for whoever shot at it. `world.ts` freezes it for the same reason.
  if (cart.dead) return;
  // Spawn protection reads exactly like death here, and for the same reason: the cart is not a
  // valid thing to have hit, so the shot earns nothing either. Ramming is deliberately not
  // guarded -- a cart that cannot be shot and cannot be pushed can park inside an enemy.
  if (cart.protectedFor > 0) return;
  // Friendly fire is off (docs/DECISIONS.md, 2026-09-26), and a cart's own ball is the same case:
  // a teammate's shot passes through as if the cart were not there, and earns nothing.
  if (sameSide(ball.firedBy, victim.index)) return;

  ball.spent = true;
  ball.struck = victim.index;
  const at = ball.body.translation();
  // A shield plate takes the shot whole, with the same guards as a hit: a protected or dead cart
  // never gets this far, so it never loses a plate to a shot that could not have hurt it.
  if (cart.absorbHit()) {
    ctx.onShieldHit?.(ball.firedBy, victim.index, true, at.x, at.y, at.z);
    return;
  }
  ctx.onBallHit(ball.firedBy, victim.index, ball.damage, at.x, at.y, at.z, ball.club);
  if (applyDamage(cart.health, ball.damage)) {
    ctx.onCartKilled(cart, victim.index, ball.firedBy);
    return;
  }
  if (ball.club !== null) knockBack(cart, ball, CLUB_STATS[ball.club].knockback);
}

/** Whether a ball that has touched down is still a shot: its club rolls, and it has pace. */
function rollingLive(ball: PooledBall): boolean {
  if (ball.club === null || CLUB_STATS[ball.club].landing !== "roll") return false;
  const v = ball.velocity;
  return Math.hypot(v[0]!, v[1]!, v[2]!) > ROLL_LIVE_MPS;
}

/**
 * A stinger knocks the cart it hurts off its line: its speed down to `keep` of what it was, and a
 * shove along the ball's flight. `keep` of 1 is no knockback.
 */
function knockBack(cart: Cart, ball: PooledBall, keep: number): void {
  if (keep >= 1) return;
  cart.speed *= keep;
  const v = ball.velocity;
  const along = Math.hypot(v[0]!, v[2]!);
  if (along < 1e-6) return;
  cart.shuntVelocity.x += (v[0]! / along) * KNOCKBACK_SHOVE_MPS;
  cart.shuntVelocity.z += (v[2]! / along) * KNOCKBACK_SHOVE_MPS;
}

/**
 * Both carts take damage and both are shoved apart. The shove is added to `shuntVelocity`, which
 * Cart decays exactly like recoil -- never an impulse, because a KinematicCharacterController
 * receives none (docs/DECISIONS.md, physics ownership).
 *
 * Not counted in `directHits`: that stat feeds shot accuracy, and ramming is not a shot.
 *
 * A ram kill is attributed to the **other** cart -- a ram is something one cart did to another,
 * which is what a kill is. Both dying in one contact scores both, each against the other; that is
 * two deaths and two kills, and pretending it is anything else would need a rule nobody has asked
 * for.
 */
function cartsShunt(
  first: { cart: Cart; index: number },
  second: { cart: Cart; index: number },
  ctx: CombatContext,
): void {
  const a = first.cart;
  const b = second.cart;
  cartVelocity(a, velA);
  cartVelocity(b, velB);
  const closing = Math.hypot(velA.x - velB.x, velA.z - velB.z);
  if (closing < SHUNT_MIN_SPEED) return;

  // A ram can kill, and it takes the same stroke penalty a shot does -- death has one path.
  // Teammates still bounce off each other; they just do not hurt each other.
  if (ctx.harmless !== true && !sameSide(first.index, second.index)) {
    const damage = Math.min(RAM_MAX_DAMAGE, Math.floor(closing / RAM_MPS_PER_DAMAGE));
    // Who drove into whom: each cart's own speed toward the other along the line between them.
    const lx = b.position.x - a.position.x;
    const lz = b.position.z - a.position.z;
    const l = Math.hypot(lx, lz) || 1;
    const aApproach = (velA.x * lx + velA.z * lz) / l;
    const bApproach = -(velB.x * lx + velB.z * lz) / l;
    const toA = aApproach > bApproach + RAMMER_MARGIN_MPS ? Math.floor(damage / 2) : damage;
    const toB = bApproach > aApproach + RAMMER_MARGIN_MPS ? Math.floor(damage / 2) : damage;
    if (toA > 0 && a.absorbHit()) {
      ctx.onShieldHit?.(second.index, first.index, false, a.position.x, a.position.y, a.position.z);
    } else if (toA > 0) {
      const lethal = applyDamage(a.health, toA);
      ctx.onRamDamage(second.index, first.index, toA, a.position.x, a.position.y, a.position.z);
      if (lethal) ctx.onCartKilled(a, first.index, second.index);
    }
    if (toB > 0 && b.absorbHit()) {
      ctx.onShieldHit?.(first.index, second.index, false, b.position.x, b.position.y, b.position.z);
    } else if (toB > 0) {
      const lethal = applyDamage(b.health, toB);
      ctx.onRamDamage(first.index, second.index, toB, b.position.x, b.position.y, b.position.z);
      if (lethal) ctx.onCartKilled(b, second.index, first.index);
    }
  }

  // Along the line between them, so the pair separates rather than being flung sideways. Two
  // carts exactly co-located (only reachable synthetically) fall back to the closing direction.
  let dx = a.position.x - b.position.x;
  let dz = a.position.z - b.position.z;
  let length = Math.hypot(dx, dz);
  if (length < 1e-6) {
    dx = velA.x - velB.x;
    dz = velA.z - velB.z;
    length = closing;
  }

  const push = (closing * SHUNT_VELOCITY_TRANSFER) / length;
  a.shuntVelocity.x += dx * push;
  a.shuntVelocity.z += dz * push;
  b.shuntVelocity.x -= dx * push;
  b.shuntVelocity.z -= dz * push;
}

/** Whether two rigs are on the same side, a rig counting as on its own. */
export function sameSide(a: number, b: number): boolean {
  return a === b || (a >= 0 && b >= 0 && teamOf(a) === teamOf(b));
}
