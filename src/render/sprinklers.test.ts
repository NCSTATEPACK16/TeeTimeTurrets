import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { DROPLETS, SPRINKLERS_PER_GREEN, createSprinklers } from "./sprinklers";

describe("sprinklers", () => {
  it("stands its heads on the apron of each green, facing in, and draws nothing at amount 0", () => {
    const greens = [
      { x: 0, z: 0 },
      { x: 200, z: 50 },
    ];
    const s = createSprinklers({ greens, heightAt: (x) => x * 0.01, seed: 3, amount: 1 });
    const heads = s.group.getObjectByName("sprinkler-heads") as THREE.InstancedMesh;
    const water = s.group.getObjectByName("sprinkler-water") as THREE.Points;
    expect(heads.count).toBe(greens.length * SPRINKLERS_PER_GREEN);
    expect(water.geometry.getAttribute("position").count).toBe(heads.count * DROPLETS);

    // Every head is outside the 12 m capture ring, on its own ground, and aimed at its green.
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const aim = water.geometry.getAttribute("aHead");
    for (let i = 0; i < heads.count; i++) {
      heads.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      const green = greens[Math.floor(i / SPRINKLERS_PER_GREEN)]!;
      const r = Math.hypot(p.x - green.x, p.z - green.z);
      expect(r).toBeGreaterThan(12);
      expect(p.y).toBeCloseTo(p.x * 0.01, 5);
      const facing = aim.getW(i * DROPLETS);
      expect(Math.cos(facing) * (green.x - p.x) + Math.sin(facing) * (green.z - p.z)).toBeCloseTo(r, 4);
    }
    s.update(3, 800);
    s.dispose();
    expect(s.group.children).toHaveLength(0);

    expect(createSprinklers({ greens, heightAt: () => 0, seed: 3, amount: 0 }).group.children).toHaveLength(0);
  });
});
