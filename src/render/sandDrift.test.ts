import { describe, expect, it } from "vitest";
import { mulberry32 } from "../sim/rng";
import { SurfaceId } from "../sim/surfaces";
import { DRIFT_RANGE_M, SandDrift } from "./sandDrift";

describe("sand drift", () => {
  it("lifts wisps only off sand near the camera, down-wind, and none with the amount at 0", () => {
    // A bunker: everything with x > 20 is sand.
    const surfaceAt = (x: number): SurfaceId => (x > 20 ? SurfaceId.Sand : SurfaceId.Rough);
    const wisps: { x: number; z: number; dx: number; dz: number }[] = [];
    const emitter = { sandDrift: (x: number, _y: number, z: number, dx: number, dz: number) => void wisps.push({ x, z, dx, dz }) };
    const drift = new SandDrift({ surfaceAt, heightAt: () => 0, random: mulberry32(5), amount: 1 });
    for (let i = 0; i < 120; i++) drift.update(1 / 60, 0, 0, emitter);

    expect(wisps.length).toBeGreaterThan(0);
    for (const w of wisps) {
      expect(w.x).toBeGreaterThan(20);
      expect(Math.hypot(w.x, w.z)).toBeLessThanOrEqual(DRIFT_RANGE_M + 1e-9);
      // Down-wind: from the south-west, so toward +x and +z.
      expect(w.dx).toBeGreaterThan(0);
      expect(w.dz).toBeGreaterThan(0);
    }

    const off = new SandDrift({ surfaceAt: () => SurfaceId.Sand, heightAt: () => 0, random: mulberry32(5), amount: 0 });
    expect(off.update(1, 0, 0, emitter)).toBe(0);
  });
});
