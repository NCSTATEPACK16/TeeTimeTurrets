import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { createGopherRender } from "./gophers";

describe("gopher render", () => {
  it("shows an up gopher out of its hole in its own colour, hides a down one, and disposes clean", () => {
    const burrows = [
      { x: 0, y: 2, z: 0 },
      { x: 10, y: 2, z: 0 },
      { x: 20, y: 2, z: 0 },
    ];
    const r = createGopherRender(burrows);
    const brown = r.group.getObjectByName("gophers-brown") as THREE.InstancedMesh;
    const gold = r.group.getObjectByName("gophers-golden") as THREE.InstancedMesh;
    // Burrow 0 up and brown, 1 down, 2 up and golden; a second of springing.
    const view = { burrows, phase: [1, 0, 1], age: [1, 0, 1], golden: [0, 0, 1] };
    for (let f = 0; f < 60; f++) r.update(view, 5, 5, f / 60, 1 / 60);

    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    // Not `decompose`: on a zero matrix it does not report a zero scale.
    const at = (mesh: THREE.InstancedMesh, i: number) => {
      mesh.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      s.setFromMatrixScale(m);
      return { y: p.y, shown: s.y > 1e-6 };
    };
    expect(at(brown, 0).shown).toBe(true);
    expect(at(gold, 0).shown).toBe(false);
    // Popped: its feet within a few centimetres of the hole's mouth, so it stands out of the ground.
    expect(at(brown, 0).y).toBeGreaterThan(2 - 0.3);
    expect(at(brown, 1).shown).toBe(false);
    expect(at(gold, 1).shown).toBe(false);
    expect(at(gold, 2).shown).toBe(true);
    expect(at(brown, 2).shown).toBe(false);

    r.dispose();
    expect(r.group.children).toHaveLength(0);
  });
});
