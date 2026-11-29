import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { BIRDS_PER_FLOCK, POLLEN_COUNT, birdGeometry, createAmbientLife } from "./ambientLife";

describe("ambient life", () => {
  it("puts a flock over each anchor and pollen by the preset's amount, and draws nothing at 0", () => {
    const anchors = [
      { x: 10, z: 0 },
      { x: -40, z: 60 },
      { x: 400, z: -20 },
    ];
    const life = createAmbientLife({ anchors, heightAt: () => 3, seed: 7, amount: 0.5 });
    const birds = life.group.getObjectByName("birds") as THREE.Mesh;
    const pollen = life.group.getObjectByName("pollen") as THREE.Points;
    expect((birds.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(anchors.length * BIRDS_PER_FLOCK);
    expect(pollen.geometry.getAttribute("position").count).toBe(Math.round(POLLEN_COUNT * 0.5));
    // Each flock flies above its anchor's ground: every bird's height is over 3 m + 20 m.
    const orbit = birds.geometry.getAttribute("aOrbit");
    for (let i = 0; i < orbit.count; i++) expect(orbit.getW(i)).toBeGreaterThan(23);
    life.update(12, new THREE.Vector3(1, 2, 3), 900);
    // A blast beside the first anchor scatters its flock and the one 80 m away, not the one 385 m off;
    // a second blast straight after does not restart them.
    expect(life.startle(15, 5)).toBe(2);
    expect(life.startle(15, 5)).toBe(0);
    life.dispose();
    expect(life.group.children).toHaveLength(0);

    const none = createAmbientLife({ anchors, heightAt: () => 0, seed: 7, amount: 0 });
    expect(none.group.children).toHaveLength(0);

    // Only the wing tips flap, one each side.
    const { wing } = birdGeometry();
    expect([...wing].filter((w) => w === 1)).toHaveLength(1);
    expect([...wing].filter((w) => w === -1)).toHaveLength(1);
  });
});
