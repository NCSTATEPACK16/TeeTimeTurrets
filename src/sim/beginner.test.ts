import { describe, expect, it } from "vitest";
import { CLUB_STATS, ClubType } from "../physics/Ballistics";
import { arenaFromHole } from "./arena";
import { fixedHoleSpec } from "./course";
import type { Handicap } from "./handicap";
import { BEGINNER_SPREAD, BEGINNER_WAIT_S } from "./handicap";
import { neutralIntent } from "./intent";
import { FIXED_DT } from "./tickConstants";
import { Sim } from "./world";

/**
 * Smoke for Beginner (shooting spec §6): a locked shot leaves a little off its line, by a draw from
 * the match's own seeded stream. The same seed plays the same spread, another seed another, and no
 * shot strays past `BEGINNER_SPREAD` of the club's aim cone. A real `Sim` with one bot, whose charge
 * at the player's standing cart is what gets locked.
 */

interface Shot {
  /** The ball's heading off the turret's, rad: the spread. */
  offset: number;
  /** Ticks from letting go to the ball leaving: the wait for the turret to line up. */
  waited: number;
  /** The rig the help was locked on as the ball left. */
  lock: number;
}

/** Three iron shots at the bot from a standing cart, each let go the tick after it is pressed. */
async function threeShots(handicap: Handicap, seed?: number): Promise<Shot[]> {
  const ground = arenaFromHole(fixedHoleSpec());
  const sim = await Sim.create(seed === undefined ? ground : { ...ground, seed }, { botCount: 1, handicap });
  try {
    const cart = sim.cart;
    const bot = sim.rigs[1]!.cart;
    const intent = neutralIntent();
    const shots: Shot[] = [];
    let pressedAt = -1;
    for (let tick = 0; tick < 400 && shots.length < 3; tick++) {
      Object.assign(intent, neutralIntent());
      if (tick === 0) intent.selectClub = ClubType.Iron;
      const range = Math.hypot(bot.position.x - cart.position.x, bot.position.z - cart.position.z);
      const shooting = pressedAt >= 0;
      if (!shooting) {
        // Point the turret at the bot, as a player would, and pull once the shot is there to take.
        const bearing = Math.atan2(bot.position.z - cart.position.z, bot.position.x - cart.position.x);
        intent.aimDelta = Math.atan2(Math.sin(bearing - cart.turretYaw), Math.cos(bearing - cart.turretYaw));
        const ready = handicap === "scratch" ? range < 50 : sim.assist.lock === 1;
        if (ready && cart.canFire && tick > 0) {
          intent.fire = true;
          pressedAt = tick;
        }
      }
      const cursor = sim.events.cursor();
      sim.step(intent);
      let muzzle: { x: number; z: number } | null = null;
      for (let s = cursor.begin(); s < sim.events.total; s++) {
        const e = sim.events.at(s)!;
        if (e.kind === "shot" && e.actor === 0) muzzle = { x: e.x, z: e.z };
      }
      cursor.end();
      if (muzzle === null) continue;
      // The new ball is the player's nearest the muzzle, one tick out. Its velocity points where it
      // was sent: gravity is vertical, air drag shortens it, and the draw has not had a tick yet.
      let nearest = Infinity;
      let heading = NaN;
      for (const ball of sim.ballPool.all) {
        if (ball.state !== "flying" || ball.firedBy !== 0) continue;
        const d = Math.hypot(ball.position[0]! - muzzle.x, ball.position[2]! - muzzle.z);
        if (d < nearest) {
          nearest = d;
          const v = ball.body.linvel();
          heading = Math.atan2(v.z, v.x);
        }
      }
      const off = heading - cart.turretYaw;
      shots.push({ offset: Math.atan2(Math.sin(off), Math.cos(off)), waited: tick - pressedAt - 1, lock: sim.assist.lock });
      pressedAt = -1;
    }
    return shots;
  } finally {
    sim.dispose();
  }
}

describe("Beginner's spread", () => {
  it("is drawn from the match's seed: the same seed plays it again, another plays another", async () => {
    const cone = (CLUB_STATS[ClubType.Iron].spreadDeg * Math.PI) / 180;
    const first = await threeShots("beginner");
    const again = await threeShots("beginner");
    const other = await threeShots("beginner", 0x5eed);
    const scratch = await threeShots("scratch");
    const show = (shots: Shot[]): string =>
      shots.map((s) => `${(s.offset * 1000).toFixed(3)} mrad after ${s.waited} ticks`).join(", ");
    console.log(`first: ${show(first)}\nagain: ${show(again)}\nother seed: ${show(other)}\nscratch: ${show(scratch)}`);

    // The premise: three shots each, every Beginner one locked on the bot as it left, and none waiting
    // past the cap for the turret to line up.
    for (const shots of [first, again, other, scratch]) expect(shots).toHaveLength(3);
    for (const s of [...first, ...again, ...other]) {
      expect(s.lock, "a Beginner shot left without a lock").toBe(1);
      expect(s.waited).toBeLessThanOrEqual(Math.round(BEGINNER_WAIT_S / FIXED_DT));
    }
    // The measure reads nothing where there is no spread: Scratch's shots go where they are aimed.
    for (const s of scratch) expect(Math.abs(s.offset)).toBeLessThan(1e-5);

    expect(again.map((s) => s.offset)).toEqual(first.map((s) => s.offset));
    expect(other.map((s) => s.offset)).not.toEqual(first.map((s) => s.offset));
    for (const s of [...first, ...other]) {
      expect(Math.abs(s.offset)).toBeGreaterThan(1e-5);
      expect(Math.abs(s.offset)).toBeLessThanOrEqual(BEGINNER_SPREAD * cone + 1e-6);
    }
  });
});
