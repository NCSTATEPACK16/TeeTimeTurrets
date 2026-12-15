import { BOT_HANDICAP } from "./difficulty";
import type { BotHandicap } from "./difficulty";
import { CLUB_STATS, applyAimSpread } from "../physics/Ballistics";
import type { PlayerIntent } from "./intent";
import type { Cart } from "./entities/Cart";
import { teamOf } from "./matchConfig";
import { TURRET_GEOMETRY, muzzleReach } from "./cannon";
import { createNavRoute } from "./navGraph";
import type { NavRoute } from "./navGraph";

/**
 * The AI opponent, as one pure function of exactly the state it needs: its own cart, and where
 * the thing it is fighting happens to be. Structural rather than a method on `Cart` or `Sim`,
 * the same way `hudState.ts`'s `HudSource` is -- it makes the whole behaviour testable with no
 * Rapier world and no `Sim` at all.
 *
 * DOM-free and Rapier-free like everything else in `src/sim/**`. Deliberately has no memory:
 * everything it needs to decide is already on the cart it is driving.
 */

/**
 * Metres. Outside this the bot drives at its target but does not aim or shoot.
 *
 * It used to idle out here instead, on the reasoning that closing would be pathfinding across the
 * course. That held while the arena was one generated hole and every cart was tens of metres from
 * the next. The authored eighteen-hole routing deals carts one to a hole: the closest two tees on
 * the whole course are 74 m apart, so under the old rule every bot in every match stood still from
 * the opening tick and arena combat did not happen at all.
 *
 * Closing is not pathfinding. It is the same straight-line drive the bot already did inside this
 * range -- no navigation, no obstacle avoidance, no memory -- so a bot can still be stopped by
 * water or a wood between it and its target. That is a real gap and it is deferred, not solved
 * here; what is fixed is that the bot now tries.
 */
export const BOT_ENGAGE_RANGE = 40;
/**
 * Metres. Inside this the bot stops closing and holds station.
 *
 * Bots fire the **putter**, the Range Cannon's worm burner (`CLUB_STATS`): struck down at the turf,
 * it is at cart height all the way to its first skip about 14 m out and stays a shot while it rolls
 * fast (`putterWormBurner.test.ts`). The standoff puts the target just past that skip, where the
 * ball is low and still quick. Far enough that a bot is not parked on its target's bonnet, close
 * enough that the 0.4 deg spread still lands on a 1.8 m hull.
 */
export const BOT_STANDOFF = 15;
/**
 * How near a bot holding at the zone's edge (#52) stops short of its drive point: about its braking
 * distance from top speed (20^2 / (2 * 24) = 8.3 m), so it stops on the point rather than orbiting it.
 */
const BOT_EDGE_HOLD_M = 8;
/**
 * Metres. The bot pulls the trigger only inside this. Aiming still begins at `BOT_ENGAGE_RANGE`,
 * so the turret is lined up before the target is in range. Short of where a worm burner rolling on
 * the course slows below `ROLL_LIVE_MPS` (27 to 38 m, by direction, measured on the fixed hole), so
 * every trigger pull is a shot that can still connect (`putterWormBurner.test.ts`). Off the tee a
 * putt is down to 4 m/s by 30 m, so a bot firing from there wasted it.
 */
export const BOT_FIRE_RANGE = 25;
/**
 * Metres. A bot that is not its side's flag runner leaves a target this far away, or a dead one,
 * for the nearest capture flag its side does not own (Stage 3.5c): one that would otherwise cross
 * the course for a kill takes a flag on the way.
 */
export const BOT_FLAG_DIVERT_M = 120;
/** Radians per second of turret slew. Bounded so the bot's aim is not instant and omniscient. */
export const BOT_AIM_RATE = 1.2;
/** Radians. Inside this bearing error the bot considers itself on target and starts charging. */
export const BOT_FIRE_TOLERANCE = 0.12;
/** Radians of heading error at which the bot asks for full steering lock. */
export const BOT_STEER_FULL = 0.6;
/**
 * Channel index for a bot's RNG, alongside terrain (0), surfaces (1) and course layout (2).
 * `hashChannel(seed, index, BOT_CHANNEL, botIndex)` gives each bot its own independent stream,
 * so bot behaviour is reproducible per seed and no bot's draws shift another's.
 */
export const BOT_CHANNEL = 3;

/** Seconds of driving without making `BOT_PROGRESS_M` of headway before the bot calls itself stuck. */
export const BOT_STUCK_S = 2;
/** Seconds the bot reverses on full lock to get off whatever it was wedged against. */
export const BOT_UNSTICK_S = 1;
/** Metres a driving bot has to cover for it to count as getting somewhere. */
const BOT_PROGRESS_M = 1;
/**
 * Metres per second a bot can wind its landing ring in or out (`Cart.aimRange`). Bounded for the
 * same reason the turret's slew is: a bot's aim is not instant.
 */
export const BOT_RANGE_RATE = 30;
/**
 * How full a bot lets the gauge get before it lets go with the iron or the driver. Half: it fires
 * promptly and never flushes, which is the player's edge to take.
 */
const BOT_GAUGE_RELEASE = 0.5;

/**
 * The little a bot remembers between ticks, owned by its rig in `world.ts`. The intent function
 * stays a function of its inputs; this is one of them.
 *
 * - `skill`, 0..1, fixed for the bot's life and drawn from its own seeded stream: how tight its
 *   shots are and how fast it slews. 0.5 is the untuned bot.
 * - `stuckFor`/`unstickFor`/`anchor*`: progress tracking, for backing off an obstacle it has been
 *   driving into. Driving is a straight line with no pathfinding (see `BOT_ENGAGE_RANGE`), so a
 *   tree between a bot and its target used to hold it there for the rest of the match.
 * - `hasAmmoTarget`/`ammoX`/`ammoZ`: the nearest ammo, written by `world.ts` each tick, which a
 *   bot with an empty magazine drives to instead of at the enemy.
 * - `hasHealTarget`/`healX`/`healZ`: a hot dog for a hurt bot out of the fight to drive to,
 *   written by `world.ts` each tick (`BOT_HEAL_FRACTION`, `BOT_HEAL_RANGE_M`). Ammo comes first.
 * - `hasSteer`/`steerX`/`steerZ`: where to *point* the cart this tick, when that is not the place it
 *   is going -- the next waypoint of a route round a pond or a building (Stage 6, `navGraph.ts`).
 *   Written by `world.ts`; distances, holding and firing are still measured to the real goal.
 * - `route`/`routeAt`/`routeOn`/`routeGoalX`/`routeGoalZ`/`replanNow`: `world.ts`'s route-following
 *   state. The route buffer is allocated here, once per bot, never in the tick.
 */
export interface BotMind {
  skill: number;
  /** The difficulty's scale on aim rate and spread (`sim/difficulty.ts`); 1 and 1 at `standard`. */
  aimRateScale: number;
  spreadScale: number;
  stuckFor: number;
  unstickFor: number;
  anchorX: number;
  anchorZ: number;
  hasAmmoTarget: boolean;
  ammoX: number;
  ammoZ: number;
  hasHealTarget: boolean;
  healX: number;
  healZ: number;
  hasSteer: boolean;
  steerX: number;
  steerZ: number;
  readonly route: NavRoute;
  routeAt: number;
  routeOn: boolean;
  routeGoalX: number;
  routeGoalZ: number;
  /** Plan at the next chance, off the bot's schedule: just respawned, or just backed off. */
  replanNow: boolean;
}

/** A bot at or below this fraction of its health goes for a hot dog, if it is out of the fight. */
export const BOT_HEAL_FRACTION = 1 / 3;
/** Metres. The farthest hot dog a hurt bot will detour to. */
export const BOT_HEAL_RANGE_M = 60;

export function createBotMind(skill: number, handicap: BotHandicap = BOT_HANDICAP.standard): BotMind {
  return {
    skill,
    aimRateScale: handicap.aimRateScale,
    spreadScale: handicap.spreadScale,
    stuckFor: 0,
    unstickFor: 0,
    anchorX: 0,
    anchorZ: 0,
    hasAmmoTarget: false,
    ammoX: 0,
    ammoZ: 0,
    hasHealTarget: false,
    healX: 0,
    healZ: 0,
    hasSteer: false,
    steerX: 0,
    steerZ: 0,
    route: createNavRoute(),
    routeAt: 0,
    routeOn: false,
    routeGoalX: 0,
    routeGoalZ: 0,
    replanNow: true,
  };
}

/**
 * Channel index for a bot's skill draw, alongside `BOT_CHANNEL` and `SPAWN_CHANNEL`. Its own
 * stream rather than a draw from the bot's, so giving bots a skill shifts none of their other
 * draws.
 */
export const BOT_SKILL_CHANNEL = 5;

/**
 * What the bot is engaging. Not a `Cart`, because the bot must not be able to read its target's
 * ammo, charge or health -- and because `dead` is the only thing about the target beyond its
 * position that the bot is allowed to know.
 */
export interface BotTarget {
  readonly x: number;
  readonly z: number;
  /** A dead target is not engaged at all: that is what stops a bot camping a respawn point. */
  readonly dead: boolean;
  /**
   * A building stands between them (`clearOfObstacles`). The bot still closes and aims, but holds
   * its fire: a shot into a wall is a round wasted. Optional, and false when left out.
   */
  readonly hidden?: boolean;
  /**
   * Where to *drive* while fighting this target, when that is not the target itself: `world.ts`
   * puts it inside the arena zone (#52) when the target stands outside, so a bot closes on the edge
   * nearest its enemy and fights from there instead of following it out. Aim and range are still
   * taken to the target. Both left out: drive at the target.
   */
  readonly driveX?: number;
  readonly driveZ?: number;
  /**
   * The drive point is a place to go and sit, not a way to the target: a capture flag
   * (Stage 3.5c). The bot holds there, as it does at the zone's edge, however far its target is,
   * and goes there even with no living target to fight. Optional, and false when left out.
   */
  readonly holdAtDrive?: boolean;
}

/** `pickTarget`'s answer when there is no living enemy to fight. */
export const NO_TARGET = -1;

/**
 * Metres. A bot keeps the enemy it is already fighting unless another is at least this much
 * closer. Without it two enemies at similar range make the bot flick between them every tick and
 * fight neither.
 */
export const TARGET_SWITCH_MARGIN = 15;

/** What `pickTarget` may know about a cart: where it is and whether it is alive. */
export interface TargetCandidate {
  readonly position: { readonly x: number; readonly z: number };
  readonly dead: boolean;
}

/**
 * The rig index `self` should fight: the nearest living enemy (`teamOf`), holding on to `current`
 * while it is still a living enemy and nothing else is `TARGET_SWITCH_MARGIN` closer.
 * `NO_TARGET` when every enemy is dead. Allocation-free; it runs per bot per tick.
 */
export function pickTarget(self: number, current: number, carts: readonly TargetCandidate[]): number {
  const me = carts[self]!.position;
  const myTeam = teamOf(self);
  let best = NO_TARGET;
  let bestDistance = Infinity;
  let currentDistance = Infinity;
  for (let i = 0; i < carts.length; i++) {
    const other = carts[i]!;
    if (i === self || other.dead || teamOf(i) === myTeam) continue;
    const d = Math.hypot(other.position.x - me.x, other.position.z - me.z);
    if (i === current) currentDistance = d;
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  }
  if (currentDistance !== Infinity && bestDistance > currentDistance - TARGET_SWITCH_MARGIN) return current;
  return best;
}

/**
 * Writes this tick's intent for `bot` into `out`.
 *
 * Aim, drive and fire, and nothing else -- no pathfinding, no hazard avoidance beyond what
 * `cartSpeedScale` already does for free through the shared `Cart.step`. It does head straight for
 * ammo when its magazine is empty, and for a hot dog when it is hurt and out of the fight (see
 * `BotMind`), in a straight line like everything else it drives.
 *
 * The firing model is the interesting part. `Cart.step` charges while `fire` is held and shoots
 * on the *release* edge, so a bot that simply held the trigger would never fire. Instead the bot
 * reads its own `charge` and lets go once it is charged enough -- which makes a charge-and-release
 * weapon drivable from a function with no state of its own.
 *
 * `random` is consumed at most once per call, and only on a release tick.
 */
export function computeBotIntent(
  bot: Cart,
  target: BotTarget,
  dt: number,
  random: () => number,
  out: PlayerIntent,
  mind: BotMind | null = null,
): void {
  out.throttle = 0;
  out.steer = 0;
  out.brake = false;
  out.aimDelta = 0;
  out.aimRangeDelta = 0;
  out.fire = false;
  out.cancelCharge = false;
  out.selectClub = null;
  out.callMortar = false;

  // Backing off an obstacle overrides everything else until it is done.
  if (mind !== null && mind.unstickFor > 0) {
    mind.unstickFor -= dt;
    out.throttle = -1;
    out.steer = 1;
    if (mind.unstickFor <= 1e-9) {
      mind.unstickFor = 0;
      mind.replanNow = true;
      resetProgress(bot, mind);
    }
    return;
  }

  // An empty magazine sends the bot to the nearest ammo, all the way onto it: a bot that holds
  // station at its enemy with nothing to shoot is a target, not an opponent.
  if (mind !== null && bot.ammo <= 0 && mind.hasAmmoTarget) {
    out.steer = steerToward(bot, mind, mind.ammoX, mind.ammoZ);
    out.throttle = 1;
    trackProgress(bot, mind, dt, out);
    return;
  }

  // A hurt bot out of the fight goes for a hot dog; `world.ts` only offers one when that holds.
  if (mind !== null && mind.hasHealTarget) {
    out.steer = steerToward(bot, mind, mind.healX, mind.healZ);
    out.throttle = 1;
    trackProgress(bot, mind, dt, out);
    return;
  }

  const dx = target.x - bot.position.x;
  const dz = target.z - bot.position.z;
  const distance = Math.hypot(dx, dz);
  if ((target.dead && target.holdAtDrive !== true) || distance < 1e-6) {
    if (mind !== null) resetProgress(bot, mind);
    // Idle means stopped: a bot left coasting at speed when its enemy dies rolls on for 25 m,
    // out of the zone as often as not.
    out.brake = true;
    return;
  }

  const bearing = Math.atan2(dz, dx);

  // Drive: turn the chassis toward the target and close to the standoff, then hold station. This
  // runs at any distance -- see `BOT_ENGAGE_RANGE` for why it no longer stops at it. Toward the
  // drive point when there is one, which `world.ts` keeps inside the zone.
  const driveDx = (target.driveX ?? target.x) - bot.position.x;
  const driveDz = (target.driveZ ?? target.z) - bot.position.z;
  const driveDistance = Math.hypot(driveDx, driveDz);
  out.steer = steerToward(bot, mind, bot.position.x + driveDx, bot.position.z + driveDz);
  if (target.holdAtDrive === true || driveDistance < distance - 1e-6) {
    // A drive point short of the target is the zone's edge: the bot drives to it and holds there,
    // braking inside `BOT_EDGE_HOLD_M` -- about its stopping distance from top speed -- so it neither
    // orbits the point nor rolls out past it.
    out.throttle = driveDistance > BOT_EDGE_HOLD_M ? 1 : 0;
    out.brake = driveDistance <= BOT_EDGE_HOLD_M;
  } else {
    out.throttle = distance > BOT_STANDOFF ? 1 : 0;
    out.brake = distance < BOT_STANDOFF * 0.5;
  }
  if (mind !== null && trackProgress(bot, mind, dt, out)) return;

  // Beyond the tracking range the bot only drives -- no aim, no fire. Closing changed where the
  // bot goes (see `BOT_ENGAGE_RANGE`), not what it can hit. A dead target is never shot at: only a
  // bot driving to a flag gets this far with one.
  if (distance > BOT_ENGAGE_RANGE || target.dead) return;

  // Skill 0.5 is exactly the untuned bot: both scales are 1 there.
  const skill = mind === null ? 0.5 : mind.skill;
  // The difficulty's scales are exactly 1 at `standard`, so the untuned arithmetic is unchanged.
  const aimRate = BOT_AIM_RATE * (0.75 + 0.5 * skill) * (mind === null ? 1 : mind.aimRateScale);
  const spreadScale = (1.6 - 1.2 * skill) * (mind === null ? 1 : mind.spreadScale);

  // Aim: ease the turret toward the bearing at a bounded rate. Done from the full tracking range
  // so the turret is lined up before the target is close enough to shoot.
  const aimError = wrapAngle(bearing - bot.turretYaw);
  const maxSlew = aimRate * dt;
  out.aimDelta = Math.min(maxSlew, Math.max(-maxSlew, aimError));

  // Range: wind the landing ring onto the target, measured from the muzzle as the cart's own
  // `aimRange` is, at a bounded rate. A club with one shot (the putter) ignores it.
  const club = bot.equippedClub;
  const wanted = distance - TURRET_GEOMETRY.pivotForward - muzzleReach(club);
  const maxWind = BOT_RANGE_RATE * dt;
  out.aimRangeDelta = Math.min(maxWind, Math.max(-maxWind, wanted - bot.aimRange));

  // Fire only within the putter's actual reach, on top of being aimed and having ammo -- see
  // `BOT_FIRE_RANGE` for why a bot that shot the moment it had a bearing would just waste its
  // magazine. The putter streams while the trigger is held; the iron and driver fill the gauge part
  // way and fire as it is let go.
  const wantsToFire =
    distance <= BOT_FIRE_RANGE && Math.abs(aimError) < BOT_FIRE_TOLERANCE && bot.ammo > 0 && target.hidden !== true;
  const stream = CLUB_STATS[club].stream;
  out.fire = wantsToFire && (stream || bot.charge < BOT_GAUGE_RELEASE);

  // On the tick the shot leaves, offset the turret inside the club's own accuracy cone, widened or
  // tightened by skill. The player's shots are deliberately unaffected. A stream fires on any tick
  // the trigger is held and the reload runs out in (`Cart.step` counts the reload down first); the
  // gauge fires on the release.
  const firesNow = stream ? out.fire && bot.reloadRemaining <= dt + 1e-9 : wantsToFire && !out.fire && bot.charge > 0;
  if (firesNow) {
    out.aimDelta += applyAimSpread(0, club, random) * spreadScale;
  }
}

/** Full-lock-scaled steering at a point, or at the mind's steer point when it has one. */
function steerToward(bot: Cart, mind: BotMind | null, x: number, z: number): number {
  const sx = mind !== null && mind.hasSteer ? mind.steerX : x;
  const sz = mind !== null && mind.hasSteer ? mind.steerZ : z;
  return clampSigned(wrapAngle(Math.atan2(sz - bot.position.z, sx - bot.position.x) - bot.heading) / BOT_STEER_FULL);
}

/**
 * Counts time spent driving without headway, and starts backing off once it reaches
 * `BOT_STUCK_S`. Returns true when it has taken over `out` for that. Holding station is not
 * driving, so it never counts.
 */
function trackProgress(bot: Cart, mind: BotMind, dt: number, out: PlayerIntent): boolean {
  if (out.throttle <= 0) {
    resetProgress(bot, mind);
    return false;
  }
  if (Math.hypot(bot.position.x - mind.anchorX, bot.position.z - mind.anchorZ) > BOT_PROGRESS_M) {
    resetProgress(bot, mind);
    return false;
  }
  mind.stuckFor += dt;
  if (mind.stuckFor < BOT_STUCK_S - 1e-9) return false;
  mind.stuckFor = 0;
  mind.unstickFor = BOT_UNSTICK_S;
  out.throttle = -1;
  out.steer = 1;
  out.brake = false;
  return true;
}

function resetProgress(bot: Cart, mind: BotMind): void {
  mind.stuckFor = 0;
  mind.anchorX = bot.position.x;
  mind.anchorZ = bot.position.z;
}

/** Folds an angle into [-PI, PI], so an error either side of the wrap turns the short way. */
function wrapAngle(radians: number): number {
  return Math.atan2(Math.sin(radians), Math.cos(radians));
}

function clampSigned(v: number): number {
  return Math.min(1, Math.max(-1, v));
}

/**
 * Whether a bot holding a Mulligan Mortar calls it in now (Stage 3.5c, spec §3.5): on a living,
 * visible target between `BOT_FIRE_RANGE` and `maxRange` away, with no cart of its own side
 * standing in the ring. Friendly fire is off, so the last is about looks: a barrage into its own
 * melee reads as a mistake. Draws no randomness, so it shifts no stream.
 */
export function shouldCallMortar(
  bot: { readonly mortars: number; readonly position: { readonly x: number; readonly z: number } },
  target: BotTarget,
  allyNearTarget: boolean,
  maxRange: number,
): boolean {
  if (bot.mortars <= 0 || target.dead || target.hidden === true || allyNearTarget) return false;
  const d = Math.hypot(target.x - bot.position.x, target.z - bot.position.z);
  return d >= BOT_FIRE_RANGE && d <= maxRange;
}
