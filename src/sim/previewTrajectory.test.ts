import { describe, expect, it } from "vitest";
import { ClubType } from "../physics/Ballistics";
import { ScriptedInputSource } from "../input/ScriptedInputSource";
import type { ScriptedStep } from "../input/ScriptedInputSource";
import { neutralIntent } from "./intent";
import { fixedHoleSpec } from "./course";
import { arenaFromHole } from "./arena";
import { BALL_RADIUS } from "./entities/ballShape";
import { POOL_SIZE } from "./entities/BallPool";
import { POOL_TRANSFORM_STRIDE, Sim, createPreviewBuffer } from "./world";

/**
 * `previewTrajectory` is the one place a read can corrupt play: if it advanced the ball or touched
 * the Rapier world, the shot would resolve twice. These tests hold it to its contract -- the sim is
 * byte-identical across a preview call -- and check that the arc it draws actually predicts where a
 * fired ball lands, because a preview that lies is worse than no preview.
 */

const TPS = 60;
const seconds = (n: number): number => Math.round(n * TPS);

function play(sim: Sim, script: readonly ScriptedStep[]): void {
  const src = new ScriptedInputSource(script);
  const total = script.reduce((a, b) => a + b.ticks, 0);
  for (let i = 0; i < total; i++) {
    sim.step(src.sample());
    src.endTick();
  }
}

describe("Sim.previewTrajectory", () => {
  it("leaves the sim byte-identical -- it advances nothing", async () => {
    const sim = await Sim.create(arenaFromHole(fixedHoleSpec()), { botCount: 0 });
    for (let i = 0; i < seconds(0.5); i++) sim.step(neutralIntent());

    const before = {
      cart: { ...sim.cart.position },
      pool: sim.currentPoolTransforms.slice(),
      ammo: sim.cart.ammo,
      turretYaw: sim.cart.turretYaw,
    };

    const buf = createPreviewBuffer();
    for (let i = 0; i < 100; i++) sim.previewTrajectory(0.8, sim.cart.turretYaw, buf);

    // The pool buffer is every ball's synced transform from the last step; if a preview had
    // advanced or spawned a ball this would change.
    expect(sim.cart.position).toEqual(before.cart);
    expect(sim.currentPoolTransforms).toEqual(before.pool);
    expect(sim.cart.ammo).toBe(before.ammo);
    expect(sim.cart.turretYaw).toBe(before.turretYaw);
  });

  it("writes an arc that rises from the muzzle and descends to the ground", async () => {
    const sim = await Sim.create(arenaFromHole(fixedHoleSpec()), { botCount: 0 });
    play(sim, [{ ticks: 2, intent: { selectClub: ClubType.Putter } }]);
    for (let i = 0; i < seconds(0.5); i++) sim.step(neutralIntent());

    const buf = createPreviewBuffer();
    const n = sim.previewTrajectory(1.0, sim.cart.turretYaw, buf);

    expect(n).toBeGreaterThan(2);
    // First point is the muzzle, well above ground; the last sits on the surface.
    const first = buf[0]!;
    const last = buf[n - 1]!;
    expect(first.y - sim.heightAt(first.x, first.z)).toBeGreaterThan(1);
    expect(last.y - sim.heightAt(last.x, last.z)).toBeLessThan(BALL_RADIUS + 0.05);
    // It went somewhere down-range.
    expect(Math.hypot(last.x - first.x, last.z - first.z)).toBeGreaterThan(3);
  });

  it("lands a fired iron on its landing ring, within 0.5 m", async () => {
    const sim = await Sim.create(arenaFromHole(fixedHoleSpec()), { botCount: 0 });
    // The iron, its ring wound out to 40 m, and the cart settled so the muzzle and aim are stable.
    play(sim, [{ ticks: 2, intent: { selectClub: ClubType.Iron } }]);
    play(sim, [{ ticks: 1, intent: { aimRangeDelta: 40 - sim.cart.aimRange } }]);
    for (let i = 0; i < seconds(0.5); i++) sim.step(neutralIntent());
    expect(sim.cart.aimRange).toBeCloseTo(40, 6);

    const from = { ...sim.cart.position };
    const buf = createPreviewBuffer();
    const n = sim.previewTrajectory(sim.cart.aimPower, sim.cart.turretYaw, buf);
    const ring = { x: buf[n - 1]!.x, z: buf[n - 1]!.z };

    // A tap: the gauge clubs fire as the trigger is let go.
    play(sim, [
      { ticks: 1, intent: { fire: true } },
      { ticks: 1, intent: {} },
    ]);

    // Follow the one ball in the air to its first ground contact: where the ring says it lands
    // (carry, not roll; an iron bites there anyway).
    let landing: { x: number; z: number } | null = null;
    for (let tick = 0; tick < seconds(4) && landing === null; tick++) {
      sim.step();
      for (let i = 0; i < POOL_SIZE; i++) {
        const flat = i * POOL_TRANSFORM_STRIDE;
        if (sim.currentPoolTransforms[flat + 7] !== 1) continue;
        const x = sim.currentPoolTransforms[flat]!;
        const y = sim.currentPoolTransforms[flat + 1]!;
        const z = sim.currentPoolTransforms[flat + 2]!;
        if (Math.hypot(x - from.x, z - from.z) > 2 && y - sim.heightAt(x, z) < BALL_RADIUS * 1.4) landing = { x, z };
        break;
      }
    }

    expect(landing, "the shot never came down").not.toBeNull();
    const error = Math.hypot(ring.x - landing!.x, ring.z - landing!.z);
    expect(error, `ring ${JSON.stringify(ring)} vs real ${JSON.stringify(landing)}`).toBeLessThan(0.5);
    // And the ring is where it was aimed, measured from the muzzle as the aim is, give or take the
    // slope: the table assumes flat ground, the arc reads the real one.
    const muzzle = buf[0]!;
    expect(Math.abs(Math.hypot(ring.x - muzzle.x, ring.z - muzzle.z) - 40)).toBeLessThan(2);
  });
});
