import { describe, expect, it } from "vitest";
import { CLUB_STATS, ClubType, FLUSH_BONUS_DAMAGE, ROLL_LIVE_MPS } from "../physics/Ballistics";
import { ScriptedInputSource } from "../input/ScriptedInputSource";
import type { ScriptedStep } from "../input/ScriptedInputSource";
import { neutralIntent } from "./intent";
import { BOT_FIRE_RANGE, BOT_STANDOFF } from "./bot";
import { fixedHoleSpec } from "./course";
import { arenaFromHole } from "./arena";
import type { PooledBall } from "./entities/BallPool";
import { CART_HULL } from "./entities/Cart";
import { Sim } from "./world";

/**
 * The putter is the Range Cannon's worm burner: struck down at the turf at one speed, it skims at
 * cart height to its first skip about 14 m out, then rolls on. A rolling putt still hurts while it
 * is quick (`ROLL_LIVE_MPS`), so a putt is a shot wherever it is low enough to meet a hull and
 * either still in the air or still fast. It is the shot every bot takes, from `BOT_STANDOFF` out to
 * `BOT_FIRE_RANGE`, so those are the ranges it has to be a shot at.
 */

const TPS = 60;
const seconds = (n: number): number => Math.round(n * TPS);

function run(sim: Sim, script: ScriptedStep[]): void {
  const src = new ScriptedInputSource(script);
  const total = script.reduce((a, b) => a + b.ticks, 0);
  for (let i = 0; i < total; i++) {
    sim.step(src.sample());
    src.endTick();
  }
}

async function settledSim(): Promise<Sim> {
  const sim = await Sim.create(arenaFromHole(fixedHoleSpec()), { botCount: 0 });
  for (let i = 0; i < seconds(1); i++) sim.step(neutralIntent());
  return sim;
}

function flying(sim: Sim): PooledBall[] {
  const balls = (sim as unknown as { ballPool: { all: readonly PooledBall[] } }).ballPool.all;
  return balls.filter((b) => b.state === "flying");
}

describe("the putter's worm burner", () => {
  it("is low enough to hit a cart, and still live, at every range a bot fires it from", async () => {
    const sim = await settledSim();
    run(sim, [{ ticks: 2, intent: { selectClub: ClubType.Putter } }]);
    const from = { ...sim.cart.position };
    // A tap: the putter fires as the trigger goes down, and once is all a tap gets.
    run(sim, [
      { ticks: 1, intent: { fire: true } },
      { ticks: 1, intent: {} },
    ]);
    const [ball] = flying(sim);
    expect(ball, "the tap fired nothing").toBeDefined();

    const ranges = [BOT_STANDOFF, (BOT_STANDOFF + BOT_FIRE_RANGE) / 2, BOT_FIRE_RANGE];
    const seen: string[] = [];
    for (let tick = 0; tick < seconds(4) && seen.length < ranges.length; tick++) {
      sim.step();
      const p = ball!.body.translation();
      const v = ball!.body.linvel();
      const range = ranges[seen.length]!;
      if (Math.hypot(p.x - from.x, p.z - from.z) < range) continue;
      const h = p.y - sim.heightAt(p.x, p.z);
      const speed = Math.hypot(v.x, v.y, v.z);
      const live = !ball!.touchedDown || speed > ROLL_LIVE_MPS;
      seen.push(`${range} m: ${h.toFixed(2)} m up, ${speed.toFixed(1)} m/s, ${live ? "live" : "dead"}`);
      expect(h, seen.join("; ")).toBeGreaterThan(0);
      expect(h, seen.join("; ")).toBeLessThan(CART_HULL.height);
      expect(live, seen.join("; ")).toBe(true);
    }
    expect(seen, "the putt stopped short").toHaveLength(ranges.length);
  });

  it("only flies one speed, so it has no distance to aim", () => {
    const putter = CLUB_STATS[ClubType.Putter];
    expect(putter.minSpeed).toBe(putter.maxSpeed);
    expect(putter.stream).toBe(true);
  });
});

describe("a fired ball's damage", () => {
  it.each([
    ["held past the window", seconds(2), CLUB_STATS[ClubType.Driver].damage],
    ["flushed", Math.ceil(CLUB_STATS[ClubType.Driver].chargeSeconds * TPS) + 2, CLUB_STATS[ClubType.Driver].damage + FLUSH_BONUS_DAMAGE],
  ])("is the club's, plus one when flushed: a stinger %s carries %#", async (_how, holdTicks, damage) => {
    const sim = await settledSim();
    run(sim, [
      { ticks: 2, intent: { selectClub: ClubType.Driver } },
      { ticks: holdTicks, intent: { fire: true } },
      { ticks: 1, intent: {} },
    ]);
    const balls = flying(sim);
    expect(balls).toHaveLength(1);
    expect(balls[0]!.damage).toBe(damage);
  });
});
