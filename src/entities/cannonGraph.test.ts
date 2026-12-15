import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BARREL_KITS, CANNON_GRAPH, CANNON_NODES, MUZZLE_NODES } from "./cannonGraph";
import { buildGraph } from "./primitiveGraph";
import { ClubType } from "../physics/Ballistics";
import { MUZZLE, TURRET_GEOMETRY } from "../sim/cannon";

/**
 * `cannon.json` is exported from `art/shooting_rigs_kit.py`, and the sim states the two numbers a
 * shot depends on without reading it: the trunnions' height over the ring (`TURRET_GEOMETRY`) and
 * each barrel kit's muzzle (`MUZZLE`). A re-export that moved either would put the ball somewhere
 * the barrel is not, so these hold the graph to the sim (spec §9 step 2: the graph loads and every
 * contract node exists).
 */

const CLUBS = [ClubType.Putter, ClubType.Iron, ClubType.Driver] as const;

describe("the Range Cannon graph", () => {
  it("carries every node the pose contract names", () => {
    const built = buildGraph(CANNON_GRAPH);
    const names = [...Object.values(CANNON_NODES), ...Object.values(BARREL_KITS), ...Object.values(MUZZLE_NODES)];
    expect(names.filter((name) => built.named.get(name) === undefined)).toEqual([]);
    built.dispose();
  });

  it("rests every posed node at no rotation, so one angle is the whole pose (spec §3.3)", () => {
    const built = buildGraph(CANNON_GRAPH);
    for (const name of [CANNON_NODES.pitch, CANNON_NODES.needle, CANNON_NODES.drumLeft, CANNON_NODES.drumRight, BARREL_KITS.putter]) {
      const r = built.named.get(name)!.rotation;
      expect([r.x, r.y, r.z], name).toEqual([0, 0, 0]);
    }
    expect(built.named.get(CANNON_NODES.recoil)!.position.z, "recoil at rest").toBeCloseTo(0, 6);
    built.dispose();
  });

  it("pitches on trunnions where TURRET_GEOMETRY puts them over the ring", () => {
    const built = buildGraph(CANNON_GRAPH);
    built.root.updateMatrixWorld(true);
    const pitch = built.named.get(CANNON_NODES.pitch)!.getWorldPosition(new THREE.Vector3());
    expect(pitch.y).toBeCloseTo(TURRET_GEOMETRY.pivotHeight - TURRET_GEOMETRY.ringHeight, 3);
    expect(pitch.x).toBeCloseTo(0, 3);
    expect(pitch.z).toBeCloseTo(0, 3);
    built.dispose();
  });

  it.each(CLUBS)("puts the %s kit's muzzle where the sim's MUZZLE says, facing +Z, within 1 cm", (club) => {
    const built = buildGraph(CANNON_GRAPH);
    built.root.updateMatrixWorld(true);
    const pitch = built.named.get(CANNON_NODES.pitch)!;
    const muzzle = built.named.get(MUZZLE_NODES[club])!.getWorldPosition(new THREE.Vector3());
    const local = pitch.worldToLocal(muzzle);
    expect(local.distanceTo(new THREE.Vector3(0, MUZZLE[club].up, MUZZLE[club].out))).toBeLessThan(0.01);
    built.dispose();
  });

  it("uses every slot it declares -- an unused slot is a swatch that paints nothing", () => {
    const used = new Set<string>();
    const walk = (n: { slot: string; children?: readonly unknown[] | null }): void => {
      used.add(n.slot);
      for (const c of n.children ?? []) walk(c as typeof n);
    };
    walk(CANNON_GRAPH.root);
    expect([...used].sort()).toEqual(Object.keys(CANNON_GRAPH.slots).sort());
  });
});
