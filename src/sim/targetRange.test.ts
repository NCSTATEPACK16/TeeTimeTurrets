import { describe, expect, it } from "vitest";
import { miniCourse } from "./testing/miniCourse";
import { GOLDEN_POINTS, GopherField, GopherPhase, POINTS } from "./gophers";
import { Sim } from "./world";

/**
 * Target Range's smoke check (spec 2026-11-30 §2): a seeded match on the two-hole mini course, with
 * bots, has gophers pop, get bonked and score for whoever bonked them, and nobody hurts anybody.
 */
describe("Target Range", () => {
  it("pops gophers, scores bonks to their shooters, hurts nobody, and leaves battle without gophers", async () => {
    const ground = miniCourse(2).ground;
    const battle = await Sim.create(ground, { botCount: 3 });
    expect(battle.gophers).toBeNull();
    battle.dispose();

    const sim = await Sim.create(ground, { botCount: 3, mode: "range", matchDurationS: 50 });
    const field = sim.gophers!;
    expect(field.burrows.length).toBeGreaterThan(10);
    expect(sim.captures.sites.length).toBe(0);

    let pops = 0;
    const scored = new Map<number, number>();
    let hurt = 0;
    const cursor = sim.events.cursor();
    for (let t = 0; t < 3000; t++) {
      sim.step();
      for (let seq = cursor.begin(); seq < sim.events.total; seq++) {
        const e = sim.events.at(seq)!;
        if (e.kind === "gopherUp") pops++;
        if (e.kind === "gopher") scored.set(e.actor, (scored.get(e.actor) ?? 0) + e.amount);
        if (e.kind === "hit" || e.kind === "kill" || e.kind === "ram") hurt++;
      }
      cursor.end();
    }
    expect(pops).toBeGreaterThan(20);
    expect(hurt).toBe(0);
    for (const rig of sim.rigs) expect(rig.cart.health.hp).toBe(rig.cart.health.max);
    // The bots found and bonked gophers, and the scoreboard holds exactly what the events said.
    expect(scored.size).toBeGreaterThan(0);
    for (let i = 0; i < sim.rigs.length; i++) expect(sim.match.pointsFor(i)).toBe(scored.get(i) ?? 0);
    sim.dispose();
  });

  it("bonks a gopher with a ball through its centre, once, golden for three", () => {
    const field = new GopherField([{ x: 0, y: 0, z: 0 }], 11);
    const carts = { count: 1, x: () => 0, z: () => 0 };
    let spent = false;
    const balls = {
      count: 1,
      live: () => !spent,
      x: () => 0.3,
      y: () => 0.8,
      z: () => -0.2,
      firedBy: () => 4,
      spend: () => {
        spent = true;
      },
    };
    const away = { ...balls, live: () => false };
    // Let it pop with no ball near.
    for (let i = 0; i < 120 && field.phase[0] !== GopherPhase.Up; i++) field.step(1 / 60, carts, away, () => {}, () => {});
    expect(field.phase[0]).toBe(GopherPhase.Up);
    const golden = field.golden[0] === 1;
    const bonks: number[] = [];
    field.step(1 / 60, carts, balls, (shooter, _b, points) => bonks.push(shooter, points), () => {});
    field.step(1 / 60, carts, balls, (shooter, _b, points) => bonks.push(shooter, points), () => {});
    expect(bonks).toEqual([4, golden ? GOLDEN_POINTS : POINTS]);
    expect(field.phase[0]).toBe(GopherPhase.Bonked);
  });
});
