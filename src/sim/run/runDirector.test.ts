import { expect, it } from "vitest";
import { ClubType } from "../../physics/Ballistics";
import { arenaFromCourse } from "../arena";
import { authoredCourse } from "../authoredCourse";
import { buildCourseWorld } from "../courseWorld";
import { neutralIntent } from "../intent";
import { Sim } from "../world";
import { CRITTER_CAPACITY } from "./critters";
import { INTRO_S, MULLIGANS, RUN_HOLES } from "./runConfig";

/** Turns the putter on the nearest gopher that is up and holds the trigger: a player who only shoots. */
function playHoleOne(sim: Sim, log: string[], seconds = 150): number {
  const run = sim.run!;
  const intent = neutralIntent();
  intent.selectClub = ClubType.Putter;
  let phase = "";
  for (let tick = 0; tick < 60 * seconds; tick++) {
    if (run.phase !== phase) log.push((phase = run.phase));
    if (run.phase === "pick" || sim.matchOver) return tick;
    const me = sim.cart.position;
    let best = Infinity;
    intent.aimDelta = 0;
    for (let i = 0; i < CRITTER_CAPACITY; i++) {
      if (!run.field.hittable(i)) continue;
      const dx = run.field.x[i]! - me.x;
      const dz = run.field.z[i]! - me.z;
      const d = Math.hypot(dx, dz);
      if (d >= best) continue;
      best = d;
      const off = Math.atan2(dz, dx) - sim.cart.turretYaw;
      intent.aimDelta = Math.atan2(Math.sin(off), Math.cos(off));
    }
    // Up to the thrower that hangs back, and no nearer the cup than that once it opens.
    intent.throttle = run.phase === "fight" && best > 14 ? 0.6 : 0;
    intent.steer = Math.max(-1, Math.min(1, sim.cart.turretOffset * 2));
    intent.fire = best < 30;
    sim.step(intent);
  }
  return -1;
}

it("plays a hole of the run on the shipped course: waves, cup, pick, next hole, and the same again", async () => {
  const sim = await Sim.create(arenaFromCourse(buildCourseWorld(authoredCourse(2026), 2026)), {
    botCount: 1,
    mode: "run",
    matchDurationS: 3600,
  });
  const run = sim.run!;
  const log: string[] = [];
  const ticks = playHoleOne(sim, log);
  expect(log).toEqual(["intro", "fight", "cup", "pick"]);
  expect(ticks).toBeGreaterThan(INTRO_S * 60);
  // Every gopher of the three waves was shot, not merely waited out.
  const all = RUN_HOLES[0]!.waves.reduce((n, w) => n + w.runners + w.diggers + w.throwers, 0);
  expect(run.bonks).toBe(all);
  expect(sim.match.pointsFor(0)).toBe(all);
  expect(run.results[0]!.played).toBe(true);
  expect(run.mulligans).toBe(MULLIGANS - run.results[0]!.knockouts);

  const perk = run.offers[0]!;
  expect(perk).toBeGreaterThanOrEqual(0);
  run.pick(sim, 0);
  expect(run.hole).toBe(1);
  expect(Object.values(run.perks).reduce((a, b) => a + b, 0)).toBe(1);
  const next = run.routes[1]!;
  expect(Math.hypot(sim.cart.position.x - next.startX, sim.cart.position.z - next.startZ)).toBeLessThan(0.01);

  // A rematch is a rerun: two starts from the top, fought the same way, stand in the same place.
  const replay = (): number[] => {
    sim.reset();
    playHoleOne(sim, [], 7);
    return [run.hole, run.bonks, sim.cart.position.x, sim.cart.position.z, ...run.field.x, ...run.field.z];
  };
  const once = replay();
  expect(once[0]).toBe(0);
  expect(once[1]).toBeGreaterThan(0);
  expect(replay()).toEqual(once);
  sim.dispose();
}, 15_000);
