import { describe, expect, it } from "vitest";
import { buildCourseWorld } from "./courseWorld";
import { authoredCourse } from "./authoredCourse";
import { toCourseFrame } from "./courseGeometry";
import { pointInPolygon } from "./hazards";
import { createSpawnSet } from "./spawn";
import { SurfaceId } from "./surfaces";

/** The seed main.ts ships, so this exercises the course the player is actually handed. */
const COURSE_SEED = 2026;

const world = buildCourseWorld(authoredCourse(COURSE_SEED), COURSE_SEED);

/** A placed hole's cup, in the course frame. */
function cupOf(index: number): { x: number; z: number } {
  const hole = world.holes[index]!;
  const out = { x: 0, z: 0 };
  toCourseFrame(hole.placement, hole.spec.cup.x, hole.spec.cup.z, out);
  return out;
}

describe("buildCourseWorld", () => {
  it("places every hole exactly once, in course order", () => {
    expect(world.holes).toHaveLength(18);
    expect(world.holes.map((h) => h.spec.index)).toEqual([...Array(18).keys()]);
  });

  /**
   * The failure this module exists to prevent, and it is silent.
   *
   * `createCourseSurfaces` takes per-hole `Surfaces` alongside the blended `CourseTerrain`. Build
   * those per-hole surfaces against a *second* `createTerrain(spec)` rather than the one the
   * terrain blended and nothing throws -- the two heightfields are equal but separate, and the
   * course reads materials from one while standing on the other. Asserting the cup reads as green
   * is the cheapest thing that catches it: a cup is the middle of a green by construction, so any
   * disagreement between the material lookup and the placement shows up here first.
   */
  it("puts green under every cup, so materials and placement agree", () => {
    for (let i = 0; i < 18; i++) {
      const cup = cupOf(i);
      expect(world.surfaces.surfaceAt(cup.x, cup.z), `hole ${i + 1}`).toBe(SurfaceId.Green);
    }
  });

  it("covers every cup with its own course ground rather than leaving it outside the bounds", () => {
    for (let i = 0; i < 18; i++) {
      const cup = cupOf(i);
      expect(cup.x).toBeGreaterThanOrEqual(world.terrain.bounds.minX);
      expect(cup.x).toBeLessThanOrEqual(world.terrain.bounds.maxX);
      expect(cup.z).toBeGreaterThanOrEqual(world.terrain.bounds.minZ);
      expect(cup.z).toBeLessThanOrEqual(world.terrain.bounds.maxZ);
      expect(Number.isFinite(world.terrain.heightAt(cup.x, cup.z))).toBe(true);
    }
  });

  /**
   * `Sim.loadCourse` passes `world.holes` straight to `createSpawnSet` as `SpawnHole[]`. That is a
   * structural claim TypeScript checks at the call site and nothing checks at runtime, so this
   * runs the real function over the real array: eighteen tees, each facing its own cup.
   */
  /**
   * A pond the brief asks for has to be water where the player drives. The course reads a point's
   * material from whichever hole owns that ground, so a pond drawn on a neighbour's ground is rough:
   * nothing throws, and the pond is simply not there. Stage 9 shipped exactly that: capping side
   * ponds left holes 15 and 18 facing each other, each on the other's ground, at 5% and 6% water.
   */
  it("keeps at least half of every pond the briefs place as water on the course", () => {
    let ponds = 0;
    for (const hole of world.holes) {
      for (const poly of hole.spec.water) {
        ponds++;
        const xs = poly.points.map((p) => p.x);
        const zs = poly.points.map((p) => p.z);
        const at = { x: 0, z: 0 };
        let inside = 0;
        let wet = 0;
        for (let x = Math.min(...xs); x <= Math.max(...xs); x += 2) {
          for (let z = Math.min(...zs); z <= Math.max(...zs); z += 2) {
            if (!pointInPolygon(x, z, poly)) continue;
            inside++;
            toCourseFrame(hole.placement, x, z, at);
            if (world.surfaces.surfaceAt(at.x, at.z) === SurfaceId.Water) wet++;
          }
        }
        // The premise: a real pond was sampled, not a sliver that rounds to anything.
        expect(inside, `hole ${hole.spec.index + 1}`).toBeGreaterThan(500);
        expect(wet / inside, `hole ${hole.spec.index + 1}'s pond`).toBeGreaterThan(0.5);
      }
    }
    // Every pond the briefs ask for was checked: holes 4, 12, 13, 15, 16 and 18.
    expect(ponds).toBe(6);
  });

  it("hands spawn a usable set of eighteen tees", () => {
    const set = createSpawnSet(world.holes, (x, z) => world.terrain.heightAt(x, z));
    expect(set).toHaveLength(18);
    expect(set.map((s) => s.hole)).toEqual([...Array(18).keys()]);
    for (const point of set) {
      expect(Number.isFinite(point.y)).toBe(true);
      expect(Number.isFinite(point.heading)).toBe(true);
    }
  });

  it("is deterministic: the same seed builds the same course", () => {
    const again = buildCourseWorld(authoredCourse(COURSE_SEED), COURSE_SEED);
    expect(again.holes.map((h) => h.placement)).toEqual(world.holes.map((h) => h.placement));
    const cup = cupOf(7);
    expect(again.terrain.heightAt(cup.x, cup.z)).toBe(world.terrain.heightAt(cup.x, cup.z));
  });
});
