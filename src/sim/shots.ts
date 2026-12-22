/**
 * Firing: a trigger pull into a pooled ball, crediting a hit, the Mulligan Mortar (its target,
 * barrage and splash), and the read-only aim-preview arc.
 *
 * Split out of `world.ts` in Stage 9 (docs/superpowers/specs/2026-11-28-stage-9-refactor-design.md
 * §4): functions over the `Sim`, called by its fixed step in the order they always ran.
 */
import { CLUB_STATS, FLUSH_BONUS_DAMAGE, computeLaunchVelocityInto } from "../physics/Ballistics";
import type { ClubType } from "../physics/Ballistics";
import { computeMuzzle } from "./entities/Cart";
import { flightTick } from "./cannon";
import { BALL_RADIUS } from "./entities/ballShape";
import { sameSide } from "./combat";
import { applyDamage } from "./health";
import {
  Barrage,
  MORTAR_BALLS,
  MORTAR_BALL_DAMAGE,
  MORTAR_DROP_HEIGHT_M,
  MORTAR_MAX_RANGE_M,
  MORTAR_SPLASH_DAMAGE,
  MORTAR_SPLASH_M,
} from "./mortar";
import type { Vec3 } from "./course";
import { NO_TARGET } from "./bot";
import { NO_RIG } from "./events";
import { PREVIEW_MAX_POINTS, PREVIEW_MAX_TICKS, PREVIEW_SAMPLE_STRIDE } from "./tickConstants";
import type { Sim } from "./world";
import type { CartRig } from "./rigs";
import { killCart } from "./respawn";
import { assistSpread, drawHomeFor } from "./assist";
import { DRAW_CAP } from "./handicap";

export function writePreviewPoint(out: Vec3[], i: number, x: number, y: number, z: number): void {
  const p = out[i]!;
  p.x = x;
  p.y = y;
  p.z = z;
}

/** Handed to Rapier; read, never kept. */
export const IDENTITY_ROTATION = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

/** Radians between a split shot's balls. */
const SPLIT_FAN_RAD = 0.09;

export const ZERO_VECTOR = Object.freeze({ x: 0, y: 0, z: 0 });

/**
 * A mortar call: where it lands, then a barrage slot with its six impact points drawn now.
 * The player's lands where the aim arc of the equipped club ends -- the landing ring -- capped at
 * `MORTAR_MAX_RANGE_M` and pulled inside the zone. Refused, keeping the mortar, only when every
 * slot is in use.
 */
export function callMortar(sim: Sim, rig: CartRig): void {
  const cart = rig.cart;
  let slot: Barrage | null = null;
  for (const b of sim.barrages) if (!b.active && slot === null) slot = b;
  if (slot === null) return;
  const target = mortarTarget(sim, rig, sim.clampScratch);
  cart.mortars = 0;
  slot.start(rig.index, sim.tickCount, target.x, target.z, sim.mortarRandom);
  const y = sim.playfield.heightAt(target.x, target.z);
  sim.events.push("mortarCalled", sim.tickCount, rig.index, NO_RIG, 0, target.x, y, target.z);
}

export function mortarTarget(sim: Sim, rig: CartRig, out: { x: number; z: number }): { x: number; z: number } {
  const cart = rig.cart;
  const from = cart.position;
  let dx: number;
  let dz: number;
  if (rig.random === null) {
    // The player aims with the arc: `previewTrajectory` reads rig 0's cart.
    const n = previewTrajectory(sim, cart.aimPower, cart.turretYaw, sim.mortarArc);
    const land = sim.mortarArc[Math.max(0, n - 1)]!;
    dx = land.x - from.x;
    dz = land.z - from.z;
  } else {
    // A bot aims where its target is now, with no lead, so a target that keeps moving escapes
    // the ring as the player can (spec §3.5). `shouldCallMortar` only calls on a living one.
    const target = rig.targetIndex === NO_TARGET ? cart : sim.rigs[rig.targetIndex]!.cart;
    dx = target.position.x - from.x;
    dz = target.position.z - from.z;
  }
  const d = Math.hypot(dx, dz);
  if (d > MORTAR_MAX_RANGE_M) {
    dx *= MORTAR_MAX_RANGE_M / d;
    dz *= MORTAR_MAX_RANGE_M / d;
  }
  out.x = from.x + dx;
  out.z = from.z + dz;
  if (sim.zone !== null) sim.zone.clampInside(out.x, out.z, out);
  return out;
}

/**
 * Drops each live barrage's balls on their ticks. A ball is a pooled body like any shot, so every
 * rule that makes a shot hurt applies to it unchanged; one the pool cannot supply is skipped.
 */
export function stepBarrages(sim: Sim): void {
  for (let b = 0; b < sim.barrages.length; b++) {
    const barrage = sim.barrages[b]!;
    if (!barrage.active) continue;
    while (barrage.spawned < MORTAR_BALLS && barrage.dropTick(barrage.spawned) <= sim.tickCount) {
      const i = barrage.spawned++;
      const pooled = sim.ballPool.acquire(barrage.owner, true);
      if (pooled === null) continue;
      const x = barrage.impacts[i * 2]!;
      const z = barrage.impacts[i * 2 + 1]!;
      const at = sim.muzzleScratch;
      at.x = x;
      at.y = sim.playfield.heightAt(x, z) + MORTAR_DROP_HEIGHT_M;
      at.z = z;
      pooled.body.setTranslation(at, true);
      pooled.body.setRotation(IDENTITY_ROTATION, true);
      pooled.body.setAngvel(ZERO_VECTOR, true);
      pooled.body.setLinvel(sim.mortarVelocity, true);
      pooled.body.setGravityScale(1, true);
      pooled.damage = MORTAR_BALL_DAMAGE;
      pooled.mortar = true;
    }
    if (barrage.spawned >= MORTAR_BALLS) barrage.clear();
  }
}

/**
 * Splash from every ball that touched down this step: a mortar round's `MORTAR_SPLASH_DAMAGE` to
 * every enemy within `MORTAR_SPLASH_M`, and a club's divot (`ClubStats.splashM`, the iron's) the
 * same way at the club's own radius and damage. Credited to whoever fired it. It repeats the guards
 * a direct hit has in `combat.ts`: a dead, protected or same-side cart is untouched, a shield plate
 * takes it whole, and the cart the ball already hit is spared.
 *
 * Target Range's carts are never hurt, by a splash any more than by a ball.
 */
export function applySplash(sim: Sim): void {
  const pool = sim.ballPool;
  const balls = pool.all;
  const harmless = sim.mode === "range";
  for (let t = 0; t < pool.touchdownCount; t++) {
    const ball = balls[pool.touchdowns[t]!]!;
    const stats = ball.club === null ? null : CLUB_STATS[ball.club];
    const radius = stats === null ? MORTAR_SPLASH_M : stats.splashM;
    const damage = stats === null ? MORTAR_SPLASH_DAMAGE : stats.splashDamage;
    if (harmless || radius <= 0 || damage <= 0) continue;
    const bx = ball.position[0]!;
    const by = ball.position[1]!;
    const bz = ball.position[2]!;
    for (let i = 0; i < sim.rigs.length; i++) {
      const cart = sim.rigs[i]!.cart;
      if (i === ball.struck || cart.dead || cart.protectedFor > 0 || sameSide(ball.firedBy, i)) continue;
      if (Math.hypot(cart.position.x - bx, cart.position.z - bz) > radius) continue;
      if (cart.absorbHit()) {
        sim.events.push("plateBroken", sim.tickCount, ball.firedBy, i, cart.shield, bx, by, bz);
        continue;
      }
      sim.tally.damaged(ball.firedBy, i, damage, sim.tickCount);
      sim.events.push("hit", sim.tickCount, ball.firedBy, i, damage, bx, by, bz, ball.club, true);
      if (applyDamage(cart.health, damage)) killCart(sim, cart, i, ball.firedBy);
    }
  }
}

/**
 * A fired ball connected, and `shooter` is the rig that fired it. `Sim.stats` is the **player's**
 * -- it is the accuracy the results screen reports -- so only rig 0's hits may write it. The event
 * is everyone's: whoever reads the log decides whose hits it shows.
 */
export function creditHit(
  sim: Sim,
  shooter: number,
  victim: number,
  damage: number,
  x: number,
  y: number,
  z: number,
  club: ClubType | null = null,
): void {
  if (shooter === 0) sim.stats.directHits += 1;
  sim.tally.damaged(shooter, victim, damage, sim.tickCount);
  sim.events.push("hit", sim.tickCount, shooter, victim, damage, x, y, z, club);
}

/**
 * A trigger pull. With ammo it spawns a pooled ball at the muzzle; at zero ammo it was a blank,
 * whose recoil `Cart` has already applied. Only the player's shots count toward `Sim.stats`.
 */
export function resolveShot(sim: Sim, rig: CartRig): void {
  const cart = rig.cart;
  const isPlayer = rig.index === 0;
  if (!cart.shot.hasBall) {
    if (isPlayer) sim.lastShotWasStrike = false;
    pushDry(sim, rig);
    return;
  }

  // The player's shot may take a bot's ball out of the air rather than be refused; a bot's may
  // not (BallPool.acquire, and docs/DECISIONS.md, 2026-09-27).
  const pooled = sim.ballPool.acquire(rig.index, isPlayer);
  if (!pooled) {
    // Every pooled body is in flight at once. `Cart.fire()` already spent the round on the
    // assumption a ball would spawn; refund it so sim degrades to a true no-op.
    cart.addAmmo(1);
    if (isPlayer) sim.lastShotWasStrike = false;
    pushDry(sim, rig);
    return;
  }

  if (isPlayer) {
    sim.lastShotWasStrike = true;
    // "A shot fired" for accuracy purposes is a ball actually leaving the muzzle -- distinct
    // from ammo's own decrement, which a 0-ammo blank also triggers.
    sim.stats.shotsFired += 1;
  }
  if (cart.shot.held) {
    // The ring held its spot while the cart moved, this tick's move included: the ball goes to the
    // spot from where the turret is now, so the spot marked is the spot shot at.
    cart.aimAt(cart.shot.spotX, cart.shot.spotZ);
    cart.shot.yaw = cart.turretYaw;
    cart.shot.power01 = cart.aimPower;
  }
  // A Beginner's locked shot takes a little spread; the turret stays where it was aimed.
  if (isPlayer) cart.shot.yaw += assistSpread(sim, cart.shot.club);
  computeMuzzle(cart, sim.muzzleScratch);
  pooled.body.setTranslation(sim.muzzleScratch, true);
  pooled.body.setRotation(IDENTITY_ROTATION, true);
  pooled.body.setAngvel(ZERO_VECTOR, true);
  pooled.body.setLinvel(
    computeLaunchVelocityInto(cart.shot.club, cart.shot.power01, cart.shot.yaw, sim.launchScratch),
    true,
  );
  // Set on every shot: the pool recycles bodies, so a putter ball may last have been a driver's.
  const stats = CLUB_STATS[cart.shot.club];
  pooled.body.setGravityScale(stats.gravityScale, true);
  pooled.damage = stats.damage + (cart.shot.flush ? FLUSH_BONUS_DAMAGE : 0);
  pooled.club = cart.shot.club;
  if (isPlayer) {
    // The aim help's draw: toward the target the help is on, if the shot was aimed at it.
    pooled.home = drawHomeFor(sim, cart);
    pooled.drawCap = DRAW_CAP[sim.handicap];
  }
  const m = sim.muzzleScratch;
  sim.events.push("shot", sim.tickCount, rig.index, NO_RIG, cart.shot.flush ? 1 : 0, m.x, m.y, m.z, cart.shot.club);
  if (isPlayer && sim.run !== null && sim.run.perks.split > 0) splitShot(sim, rig, pooled.damage, sim.run.perks.split);
}

/** The run's Split Shot: a pair of extra balls fanned either side of the one just fired, per level. */
function splitShot(sim: Sim, rig: CartRig, damage: number, pairs: number): void {
  const shot = rig.cart.shot;
  for (let i = 0; i < pairs * 2; i++) {
    const extra = sim.ballPool.acquire(rig.index, true);
    if (extra === null) return;
    const yaw = shot.yaw + (i % 2 === 0 ? 1 : -1) * SPLIT_FAN_RAD * (1 + Math.floor(i / 2));
    extra.body.setTranslation(sim.muzzleScratch, true);
    extra.body.setRotation(IDENTITY_ROTATION, true);
    extra.body.setAngvel(ZERO_VECTOR, true);
    extra.body.setLinvel(computeLaunchVelocityInto(shot.club, shot.power01, yaw, sim.launchScratch), true);
    extra.body.setGravityScale(CLUB_STATS[shot.club].gravityScale, true);
    extra.damage = damage;
    extra.club = shot.club;
  }
}

/** A trigger pull that put nothing in the air, at the cart's own muzzle. */
export function pushDry(sim: Sim, rig: CartRig): void {
  computeMuzzle(rig.cart, sim.muzzleScratch);
  const m = sim.muzzleScratch;
  sim.events.push("dry", sim.tickCount, rig.index, NO_RIG, 0, m.x, m.y, m.z);
}

/**
 * A read-only forward integration of the shot that firing *now* would make, for the aim-preview
 * arc (UI-SPEC H10). Fills `out` with points from the muzzle to the ball's first ground contact
 * and returns how many it wrote.
 *
 * **It touches no Rapier state and advances nothing** -- `Sim` is byte-identical before and after.
 * It flies the shot with `flightTick`, Rapier's own integration of the ball (`cannon.ts`), rather
 * than reading the live world, so it is a pure function of its inputs. It predicts the
 * carry, not the roll: the arc ends where the ball lands, because that is what a player aims with.
 *
 * The equipped club is read from the cart, not passed: its loft sets both the muzzle and the
 * launch elevation. `power01` is the shot's place in the club's speed span -- the cart's
 * `aimPower` for the shot it would fire now. `out` is a caller-held buffer of at least
 * `PREVIEW_MAX_POINTS` reused `Vec3`s.
 */
export function previewTrajectory(sim: Sim, power01: number, yaw: number, out: Vec3[]): number {
  // Both scratches are the preview's to move: the muzzle becomes the ball, the launch its velocity.
  const p = sim.previewScratch;
  computeMuzzle(sim.cart, p);
  const v = computeLaunchVelocityInto(sim.cart.equippedClub, power01, yaw, sim.launchScratch);
  const gravityScale = CLUB_STATS[sim.cart.equippedClub].gravityScale;
  const bounds = sim.playfield.bounds;
  const capacity = Math.min(out.length, PREVIEW_MAX_POINTS);

  let n = 0;
  writePreviewPoint(out, n++, p.x, p.y, p.z); // the muzzle itself

  let above = p.y - (sim.playfield.heightAt(p.x, p.z) + BALL_RADIUS);
  for (let tick = 1; tick <= PREVIEW_MAX_TICKS && n < capacity; tick++) {
    const x0 = p.x;
    const z0 = p.z;
    flightTick(p, v, gravityScale);

    const nowAbove = p.y - (sim.playfield.heightAt(p.x, p.z) + BALL_RADIUS);
    if (nowAbove <= 0) {
      // Back up to where the ball crossed the ground inside the tick, so the ring is where the shot
      // lands rather than up to a tick past it (0.8 m for a stinger). The real ball is stopped
      // there too: it is the one body with CCD. The point rests on the surface.
      const t = above > 0 ? above / (above - nowAbove) : 0;
      const x = x0 + (p.x - x0) * t;
      const z = z0 + (p.z - z0) * t;
      writePreviewPoint(out, n++, x, sim.playfield.heightAt(x, z) + BALL_RADIUS, z);
      break;
    }
    above = nowAbove;
    const outside = p.x < bounds.minX || p.x > bounds.maxX || p.z < bounds.minZ || p.z > bounds.maxZ;
    if (outside || tick % PREVIEW_SAMPLE_STRIDE === 0) writePreviewPoint(out, n++, p.x, p.y, p.z);
    if (outside) break;
  }
  return n;
}
