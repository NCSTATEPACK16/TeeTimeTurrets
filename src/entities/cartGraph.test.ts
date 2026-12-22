import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CART_GRAPH, CART_SLOTS } from "./cartGraph";
import { CANNON_GRAPH } from "./cannonGraph";
import { buildGraph } from "./primitiveGraph";
import { TURRET_GEOMETRY } from "../sim/entities/Cart";

/**
 * `cart.json` is authored in Blender and re-exported by hand, so nothing in the type system stops
 * a re-export from quietly moving a part. These are the invariants a re-export must not break.
 *
 * The turret ring is not cosmetic. The Range Cannon hangs from it (`cannonGraph.ts`), and
 * `sim/entities/Cart.ts` `computeMuzzle` puts a shot where `TURRET_GEOMETRY` says that ring is. If
 * the two disagree the ball leaves from somewhere the player is not looking -- and it looks like a
 * physics bug, not an art bug, which is the expensive way to find it. `GolfClub.test.ts` holds the
 * whole chain, ring to muzzle.
 */

function worldOf(built: ReturnType<typeof buildGraph>, name: string): THREE.Vector3 {
  built.root.updateMatrixWorld(true);
  const node = built.named.get(name);
  if (!node) throw new Error(`no node named ${name}`);
  return node.getWorldPosition(new THREE.Vector3());
}

describe("the cart graph matches what the sim believes about the cart", () => {
  it("stands the yaw ring on the roof, on the centreline, where TURRET_GEOMETRY says", () => {
    const built = buildGraph(CART_GRAPH);
    const ring = worldOf(built, "turret_pivot");
    expect(ring.y, "ring height").toBeCloseTo(TURRET_GEOMETRY.ringHeight, 3);
    expect(ring.z, "ring forward").toBeCloseTo(TURRET_GEOMETRY.pivotForward, 3);
    expect(ring.x, "ring on the centreline").toBeCloseTo(0, 3);
    built.dispose();
  });

  it("carries no turret of its own: the cannon is a graph of its own, hung on the ring", () => {
    const built = buildGraph(CART_GRAPH);
    expect(built.named.get("turret_pivot")!.children.filter((c) => c.name !== "")).toEqual([]);
    for (const gone of ["barrel_pitch", "housing_pitch", "turret_pedestal", "head_slot"]) {
      expect(built.named.get(gone), gone).toBeUndefined();
    }
    built.dispose();
  });

  it("stands the cart on the ground -- the group origin is the ground-contact centre", () => {
    const built = buildGraph(CART_GRAPH);
    built.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(built.root);
    // Wheels touch y=0. A graph re-exported with a stale parent offset floats or sinks the cart,
    // which the chase camera then frames wrongly for the whole round.
    expect(box.min.y).toBeCloseTo(0, 2);
    built.dispose();
  });
});

describe("material slots", () => {
  it("declares the loadout's slots, less the turret's two, which the cannon paints, plus v5's fixed lamps", () => {
    // `lamp` and `tail` (cart v5's head and tail lights) are fixed colours, in no loadout cosmetic.
    expect(Object.keys(CART_GRAPH.slots).sort()).toEqual([
      "canopy",
      "chassis",
      "club_bag",
      "frame",
      "lamp",
      "rims",
      "seats",
      "tail",
      "tires",
    ]);
  });

  it("uses every declared slot -- an unused slot is a swatch that paints nothing", () => {
    const used = new Set<string>();
    const walk = (n: { slot: string; children?: readonly unknown[] | null }): void => {
      used.add(n.slot);
      for (const c of n.children ?? []) walk(c as typeof n);
    };
    walk(CART_GRAPH.root);
    expect([...used].sort()).toEqual(Object.keys(CART_GRAPH.slots).sort());
  });

  it("leaves no loadout slot unpainted: the cart and the cannon between them have all nine", () => {
    // ASSET_PIPELINE.md section 2.1's nine names are what a cosmetic is keyed by. A slot that
    // neither graph declares is a swatch in the clubhouse that changes nothing on the cart.
    const painted = new Set([...Object.keys(CART_GRAPH.slots), ...Object.keys(CANNON_GRAPH.slots)]);
    expect(CART_SLOTS).toHaveLength(9);
    for (const slot of CART_SLOTS) expect(painted.has(slot), slot).toBe(true);
  });
});

describe("the parts the renderer addresses by name", () => {
  it("carries the turret ring the cannon hangs from", () => {
    const built = buildGraph(CART_GRAPH);
    expect(built.named.get("turret_pivot")).toBeDefined();
    built.dispose();
  });

  it("carries four wheels, each with a rim as its child so the rim rolls with it", () => {
    const built = buildGraph(CART_GRAPH);
    for (const tag of ["fl", "fr", "rl", "rr"]) {
      const wheel = built.named.get(`wheel_${tag}`);
      expect(wheel, `wheel_${tag}`).toBeDefined();
      expect(built.named.get(`rim_${tag}`)?.parent).toBe(wheel);
    }
    built.dispose();
  });
});
