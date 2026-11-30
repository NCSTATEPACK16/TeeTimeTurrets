import { describe, expect, it } from "vitest";
import RAPIER from "@dimforge/rapier3d-compat";
import { initPhysics } from "./physicsInit";

describe("initPhysics", () => {
  it("hands every caller the same load, so overlapping calls cannot instantiate Rapier twice", async () => {
    // The title's prefetch and Sim.create, overlapping: one promise, not two loads.
    const prefetch = initPhysics();
    const create = initPhysics();
    expect(create).toBe(prefetch);
    await Promise.all([prefetch, create]);
    expect(initPhysics()).toBe(prefetch);

    // And the loaded module works: a ball dropped in a world falls.
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 5, 0));
    world.createCollider(RAPIER.ColliderDesc.ball(0.5), body);
    for (let i = 0; i < 30; i++) world.step();
    expect(body.translation().y).toBeLessThan(5);
    world.free();
  });
});
