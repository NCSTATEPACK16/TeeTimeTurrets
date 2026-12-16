import { describe, expect, it } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import { CLUB_STATS, ClubType, launchSpeed } from "../physics/Ballistics";
import { BallPool } from "./entities/BallPool";
import { BALL_RADIUS } from "./entities/ballShape";
import { GRAVITY } from "./physicsWorld";
import { FIXED_DT, SOLVER_SUBSTEPS } from "./tickConstants";
import { TURRET_GEOMETRY, clubRange, muzzleRise, powerForRange } from "./cannon";

/**
 * The Range Cannon's promise is that the player picks where a shot lands and the cannon picks the
 * speed. The table that makes the pick is integrated in plain arithmetic at load, so this flies the
 * speeds it picks as real Rapier balls, built by the real pool in a world set up as
 * `physicsWorld.ts` sets up the game's, and checks they come down where they were aimed (spec §9
 * step 1: within 0.5 m across each club's span). Over flat ground: on the course, the aim arc is
 * what reads the slope, and `previewTrajectory.test.ts` holds a real shot to that.
 */

describe("the Range Cannon's range table", () => {
  it.each([ClubType.Iron, ClubType.Driver])(
    "lands a real %s ball within 0.5 m of the aim on flat ground, across its span",
    async (club) => {
      await RAPIER.init();
      const world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
      world.timestep = FIXED_DT;
      world.integrationParameters.numSolverIterations = SOLVER_SUBSTEPS;
      const pool = new BallPool(world, { heightAt: () => 0 });
      const stats = CLUB_STATS[club];
      const launch = (stats.loftDeg * Math.PI) / 180;
      const { min, max } = clubRange(club);

      const misses: string[] = [];
      for (const aim of [min, min + (max - min) / 4, (min + max) / 2, max - (max - min) / 4, max]) {
        const ball = pool.acquire(0)!;
        const speed = launchSpeed(club, powerForRange(club, aim));
        ball.body.setTranslation({ x: 0, y: TURRET_GEOMETRY.pivotHeight + muzzleRise(club), z: 0 }, true);
        ball.body.setLinvel({ x: Math.cos(launch) * speed, y: Math.sin(launch) * speed, z: 0 }, true);
        ball.body.setGravityScale(stats.gravityScale, true);

        // No ground body: the ball falls through y = 0, and the landing is the tick it crossed one
        // radius above it, interpolated, which is where the table measures to.
        let landed = Number.NaN;
        let prev = ball.body.translation();
        for (let tick = 0; tick < 600 && Number.isNaN(landed); tick++) {
          world.step();
          const p = ball.body.translation();
          if (p.y <= BALL_RADIUS) landed = prev.x + (p.x - prev.x) * ((prev.y - BALL_RADIUS) / (prev.y - p.y));
          prev = p;
        }
        if (!(Math.abs(landed - aim) < 0.5)) misses.push(`aimed ${aim.toFixed(1)} m, landed ${landed.toFixed(2)} m`);
      }
      expect(misses).toEqual([]);
      expect(max - min, "the club has no span to aim across").toBeGreaterThan(20);
    },
  );
});
