import { describe, expect, it } from "vitest";
import { RANGE_POINTS_TO_WIN } from "./matchConfig";
import { miniCourse } from "./testing/miniCourse";
import { Sim } from "./world";

/**
 * Target Range's finish line (user, 19 Dec 2026): the match ends on the tick a cart reaches
 * `RANGE_POINTS_TO_WIN` gopher points, not on the clock. A seeded range match on the mini course,
 * three bots, a three-minute clock: a bot gets to 8 a little over a minute in, so the match has to
 * end on that tick with the clock still running, and a battle still has no finish line.
 */
const CLOCK_S = 180;
const GOLDEN_OVERSHOOT = 2; // A golden gopher is 3: a cart on 7 finishes on 10.

function topOf(sim: Sim): { rig: number; points: number } {
  let rig = 0;
  for (let i = 1; i < sim.rigs.length; i++) if (sim.match.pointsFor(i) > sim.match.pointsFor(rig)) rig = i;
  return { rig, points: sim.match.pointsFor(rig) };
}

describe("Target Range's finish line", () => {
  it("ends the match on the tick a cart reaches 8 gophers, before the clock; a battle has none", async () => {
    const ground = miniCourse(2).ground;
    const sim = await Sim.create(ground, { botCount: 3, mode: "range", matchDurationS: CLOCK_S });
    const clockTicks = CLOCK_S * 60;
    let ticks = 0;
    let before = 0;
    while (!sim.matchOver && ticks < clockTicks + 10) {
      before = topOf(sim).points;
      sim.step();
      ticks++;
    }
    const top = topOf(sim);
    const scores = sim.rigs.map((_, i) => sim.match.pointsFor(i)).join(", ");
    console.log(
      `range: over after ${ticks} ticks (${(ticks / 60).toFixed(1)} s of a ${CLOCK_S} s clock), ` +
        `${sim.matchTimeRemaining.toFixed(1)} s left; leader rig ${top.rig} on ${top.points} (${before} the tick before); ` +
        `scores ${scores}; topScorer ${sim.match.topScorer()}`,
    );
    expect(sim.matchOver).toBe(true);
    // Before the clock, which keeps the time it stopped at...
    expect(ticks).toBeLessThan(clockTicks);
    expect(sim.matchTimeRemaining).toBeGreaterThan(1);
    // ...and on the very tick the leader crossed the line, not a tick later.
    expect(before).toBeLessThan(RANGE_POINTS_TO_WIN);
    expect(top.points).toBeGreaterThanOrEqual(RANGE_POINTS_TO_WIN);
    expect(top.points).toBeLessThanOrEqual(RANGE_POINTS_TO_WIN + GOLDEN_OVERSHOOT);
    expect(sim.match.topScorer()).toBe(top.rig);
    // Frozen: a step after the end scores nothing more.
    sim.step();
    expect(topOf(sim).points).toBe(top.points);
    sim.dispose();

    const battle = await Sim.create(ground, { botCount: 1, matchDurationS: CLOCK_S });
    console.log(`battle: pointsToWin ${battle.match.pointsToWin}, range: ${RANGE_POINTS_TO_WIN}`);
    expect(battle.match.pointsToWin).toBe(0);
    battle.dispose();
  });
});
