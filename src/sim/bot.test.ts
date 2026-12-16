import { describe, expect, it } from "vitest";
import { neutralIntent } from "../input/InputSource";
import type { PlayerIntent } from "../input/InputSource";
import { Cart } from "./entities/Cart";
import { ClubType } from "../physics/Ballistics";
import { TURRET_GEOMETRY, muzzleReach } from "./cannon";
import { mulberry32 } from "./rng";
import {
  BOT_ENGAGE_RANGE,
  BOT_FIRE_RANGE,
  BOT_FIRE_TOLERANCE,
  BOT_RANGE_RATE,
  BOT_STANDOFF,
  BOT_STUCK_S,
  BOT_UNSTICK_S,
  computeBotIntent,
  createBotMind,
} from "./bot";
import type { BotMind } from "./bot";

/** A distance the bot both aims and fires at: within its putter's reach. */
const INSIDE_FIRE_RANGE = BOT_FIRE_RANGE - 2;

const DT = 1 / 60;

/** A bot cart, with the putter every bot carries unless a test hands it another club. */
function botAt(x: number, z: number, heading = 0, club: ClubType = ClubType.Putter): Cart {
  return new Cart({ position: { x, y: 0, z }, heading, maxHealth: 8, club });
}

function intentFor(
  bot: Cart,
  target: { x: number; z: number; dead?: boolean },
  random: () => number = mulberry32(1),
  mind: BotMind | null = null,
): PlayerIntent {
  const out = neutralIntent();
  computeBotIntent(bot, { x: target.x, z: target.z, dead: target.dead ?? false }, DT, random, out, mind);
  return out;
}

describe("computeBotIntent", () => {
  it("closes on a target beyond its engagement range instead of idling at it", () => {
    /**
     * This used to assert the opposite -- that a bot idles outside `BOT_ENGAGE_RANGE` "rather than
     * pathfinding across the course" -- and that was right for the arena it was written against,
     * where a single generated hole put every cart within a few tens of metres of the next.
     *
     * The authored eighteen-hole routing broke the premise rather than the rule. Carts are dealt
     * one to a hole, and the closest two tees on the whole course are **74 m** apart while the
     * closest pair a six-cart roster actually gets is **75 m** -- both outside the 40 m range. Every
     * bot in the match sat still for the whole match, and nothing asserted otherwise.
     *
     * Closing is still not pathfinding: it is a straight-line drive at the target, with no
     * navigation, no obstacle avoidance and no memory, exactly as before.
     */
    const intent = intentFor(botAt(0, 0), { x: BOT_ENGAGE_RANGE + 5, z: 0 });
    expect(intent.throttle).toBe(1);
  });

  it("steers while closing, so the drive is at the target and not merely forward", () => {
    const far = BOT_ENGAGE_RANGE * 4;
    expect(intentFor(botAt(0, 0), { x: far, z: far }).steer).toBeGreaterThan(0);
    expect(intentFor(botAt(0, 0), { x: far, z: -far }).steer).toBeLessThan(0);
  });

  it("does not aim or shoot at a target it has not closed on", () => {
    // The weapon stays a 40 m weapon. Closing changed where the bot drives, not what it can hit,
    // and a bot that shot the moment it had a bearing would snipe across the whole course.
    const intent = intentFor(botAt(0, 0), { x: BOT_ENGAGE_RANGE + 5, z: 0 });
    expect(intent.aimDelta).toBe(0);
    expect(intent.fire).toBe(false);
  });

  it("idles against a dead target, so it cannot camp a respawn point", () => {
    const intent = intentFor(botAt(0, 0), { x: 5, z: 0, dead: true });
    expect(intent.throttle).toBe(0);
    expect(intent.fire).toBe(false);
  });

  it("drives at a target it can see and stops closing at the standoff", () => {
    expect(intentFor(botAt(0, 0), { x: 30, z: 0 }).throttle).toBe(1);
    expect(intentFor(botAt(0, 0), { x: 4, z: 0 }).throttle).toBe(0);
  });

  it("brakes once it is well inside the standoff, rather than idling on momentum alone", () => {
    expect(intentFor(botAt(0, 0), { x: BOT_STANDOFF * 0.4, z: 0 }).brake).toBe(true);
    expect(intentFor(botAt(0, 0), { x: BOT_STANDOFF * 0.9, z: 0 }).brake).toBe(false);
  });

  it("steers toward the target and the sign follows which side it is on", () => {
    expect(intentFor(botAt(0, 0), { x: 20, z: 20 }).steer).toBeGreaterThan(0);
    expect(intentFor(botAt(0, 0), { x: 20, z: -20 }).steer).toBeLessThan(0);
  });

  it("slews the turret toward the target at a bounded rate rather than snapping to it", () => {
    const bot = botAt(0, 0);
    // Target dead abeam: a 90 degree aim error the bot must not close in one tick.
    const intent = intentFor(bot, { x: 0, z: 20 });
    expect(intent.aimDelta).toBeGreaterThan(0);
    expect(Math.abs(intent.aimDelta)).toBeLessThan(Math.PI / 2);
    expect(Math.abs(intent.aimDelta)).toBeLessThanOrEqual(1.2 * DT + 1e-9);
  });

  it("streams the putter: holds the trigger the whole time it is aimed and in range", () => {
    const bot = botAt(0, 0);
    expect(intentFor(bot, { x: INSIDE_FIRE_RANGE, z: 0 }).fire).toBe(true);
    // A full gauge changes nothing for a stream: the putter fires on the held trigger, once per
    // reload, and has no gauge to let go of.
    (bot as unknown as { chargeHeld: number }).chargeHeld = 1;
    expect(intentFor(bot, { x: INSIDE_FIRE_RANGE, z: 0 }).fire).toBe(true);
  });

  it("fills the gauge part way with a gauge club, then lets go", () => {
    // Cart.step fills the gauge while `fire` is held; the release is what fires. Half full is the
    // bot's let-go point, so it never flushes: that edge is the player's.
    const bot = botAt(0, 0, 0, ClubType.Iron);
    expect(intentFor(bot, { x: INSIDE_FIRE_RANGE, z: 0 }).fire).toBe(true);
    (bot as unknown as { chargeHeld: number }).chargeHeld = 0.5;
    expect(intentFor(bot, { x: INSIDE_FIRE_RANGE, z: 0 }).fire).toBe(false);
  });

  it("aims but holds fire at a target it is tracking from beyond its weapon's reach", () => {
    // The bot equips the putter, a short-range club. Between the tracking range and the fire
    // range it lines the turret up but does not pull the trigger, so it does not empty its
    // magazine into the dirt while still closing. A target dead ahead so the aim is not the gate.
    const tracking = (BOT_FIRE_RANGE + BOT_ENGAGE_RANGE) / 2;
    const intent = intentFor(botAt(0, 0), { x: tracking, z: 0 });
    expect(intent.fire).toBe(false);
    // It is genuinely aimed -- the hold is the range gate, not a bad bearing.
    expect(intent.aimDelta).toBe(0);
  });

  it("does not hold fire while badly off-aim", () => {
    // Target behind the bot: aim error is pi, far outside the fire tolerance. Placed in range so
    // the bearing is the only thing stopping the shot.
    expect(intentFor(botAt(0, 0), { x: -INSIDE_FIRE_RANGE, z: 0 }).fire).toBe(false);
    expect(BOT_FIRE_TOLERANCE).toBeLessThan(Math.PI / 4);
  });

  it("does not hold fire with no ammo", () => {
    const bot = botAt(0, 0);
    bot.ammo = 0;
    expect(intentFor(bot, { x: INSIDE_FIRE_RANGE, z: 0 }).fire).toBe(false);
  });

  it("nudges the shot inside the club's spread cone on the tick it leaves", () => {
    const bot = botAt(0, 0);
    // A random that returns 1 puts the spread at the positive edge of the cone.
    const spread = intentFor(bot, { x: INSIDE_FIRE_RANGE, z: 0 }, () => 1).aimDelta;
    const centred = intentFor(bot, { x: INSIDE_FIRE_RANGE, z: 0 }, () => 0.5).aimDelta;
    expect(spread).toBeGreaterThan(centred);
  });

  it("is deterministic for a fixed seed", () => {
    const a = botAt(0, 0);
    const b = botAt(0, 0);
    expect(intentFor(a, { x: INSIDE_FIRE_RANGE, z: 0 }, mulberry32(7)).aimDelta).toBe(
      intentFor(b, { x: INSIDE_FIRE_RANGE, z: 0 }, mulberry32(7)).aimDelta,
    );
  });

  it("never asks to change club", () => {
    expect(intentFor(botAt(0, 0), { x: INSIDE_FIRE_RANGE, z: 0 }).selectClub).toBeNull();
  });
});

describe("bot range winding", () => {
  // The cart's aim is a landing distance measured from the muzzle; a bot winds it onto its target.
  const wanted = (distance: number, club: ClubType): number => distance - TURRET_GEOMETRY.pivotForward - muzzleReach(club);

  it("winds the landing ring out toward a far target, and in toward a near one, at a bounded rate", () => {
    const bot = botAt(0, 0, 0, ClubType.Iron);
    const step = BOT_RANGE_RATE * DT;
    bot.aimRange = 25;
    expect(intentFor(bot, { x: 40, z: 0 }).aimRangeDelta).toBeCloseTo(step, 9);
    expect(intentFor(bot, { x: 12, z: 0 }).aimRangeDelta).toBeCloseTo(-step, 9);
  });

  it("lands the ring on the target, measured from the muzzle, once it is within a tick's wind", () => {
    const bot = botAt(0, 0, 0, ClubType.Iron);
    bot.aimRange = wanted(30, ClubType.Iron) - 0.1;
    expect(intentFor(bot, { x: 30, z: 0 }).aimRangeDelta).toBeCloseTo(0.1, 9);
  });
});

describe("bot ammo seeking", () => {
  it("with no ammo, drives to the nearest ammo it knows of instead of at the enemy", () => {
    const bot = botAt(0, 0);
    bot.ammo = 0;
    const mind = createBotMind(0.5);
    mind.hasAmmoTarget = true;
    mind.ammoX = 0;
    mind.ammoZ = 20;
    const intent = intentFor(bot, { x: 20, z: 0 }, mulberry32(1), mind);
    expect(intent.steer).toBe(1); // toward +z, the ammo; the enemy dead ahead would be 0
    expect(intent.throttle).toBe(1);
  });

  it("drives right onto the ammo rather than stopping at a standoff from it", () => {
    const bot = botAt(0, 0);
    bot.ammo = 0;
    const mind = createBotMind(0.5);
    mind.hasAmmoTarget = true;
    mind.ammoX = 5;
    mind.ammoZ = 0;
    // The enemy is inside the standoff, so a bot fighting it would hold station, not drive.
    const intent = intentFor(bot, { x: BOT_STANDOFF - 3, z: 0 }, mulberry32(1), mind);
    expect(intent.throttle).toBe(1);
    expect(intent.brake).toBe(false);
  });

  it("fights on while it still has ammo, whatever ammo is lying around", () => {
    const bot = botAt(0, 0);
    const mind = createBotMind(0.5);
    mind.hasAmmoTarget = true;
    mind.ammoX = 0;
    mind.ammoZ = 20;
    expect(intentFor(bot, { x: 20, z: 0 }, mulberry32(1), mind).steer).toBe(0);
  });
});

describe("bot unsticking", () => {
  it("backs out after trying to drive for BOT_STUCK_S without getting anywhere", () => {
    const bot = botAt(0, 0);
    const mind = createBotMind(0.5);
    const ticks = Math.ceil(BOT_STUCK_S / DT) + 1;
    let last = neutralIntent();
    // The cart never moves: it is wedged against something.
    for (let i = 0; i < ticks; i++) last = intentFor(bot, { x: 100, z: 0 }, mulberry32(1), mind);
    expect(last.throttle).toBe(-1);
    expect(last.steer).not.toBe(0);
  });

  it("goes back to the fight once it has backed out for BOT_UNSTICK_S", () => {
    const bot = botAt(0, 0);
    const mind = createBotMind(0.5);
    const ticks = Math.ceil((BOT_STUCK_S + BOT_UNSTICK_S) / DT) + 2;
    let last = neutralIntent();
    for (let i = 0; i < ticks; i++) {
      last = intentFor(bot, { x: 100, z: 0 }, mulberry32(1), mind);
      // Backing out works: the cart moves while reversing.
      if (last.throttle < 0) bot.position.x -= 0.1;
    }
    expect(last.throttle).toBe(1);
  });

  it("does not count holding station at the standoff as being stuck", () => {
    const bot = botAt(0, 0);
    const mind = createBotMind(0.5);
    const ticks = Math.ceil((BOT_STUCK_S * 2) / DT);
    for (let i = 0; i < ticks; i++) {
      expect(intentFor(bot, { x: BOT_STANDOFF - 1, z: 0 }, mulberry32(1), mind).throttle).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("bot skill", () => {
  it("a low-skill bot throws its shot wider than a high-skill one on the same draw", () => {
    const shot = (skill: number): number => {
      const bot = botAt(0, 0);
      return intentFor(bot, { x: INSIDE_FIRE_RANGE, z: 0 }, () => 1, createBotMind(skill)).aimDelta;
    };
    expect(shot(0)).toBeGreaterThan(shot(1));
  });

  it("a high-skill bot slews its turret faster", () => {
    const slew = (skill: number): number =>
      Math.abs(intentFor(botAt(0, 0), { x: 0, z: INSIDE_FIRE_RANGE }, mulberry32(1), createBotMind(skill)).aimDelta);
    expect(slew(1)).toBeGreaterThan(slew(0));
  });
});
