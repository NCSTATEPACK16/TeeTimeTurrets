import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CANNON_MOTION, GolfClub, WHEEL_STEER_LOCK, needleAngle, placeCart, recoilTravel, wheelSteer } from "./GolfClub";
import { BARREL_KITS, CANNON_NODES, MUZZLE_NODES } from "./cannonGraph";
import { CLUB_STATS, ClubType } from "../physics/Ballistics";
import { Cart, CART_COLLIDER, computeMuzzle } from "../sim/entities/Cart";

/**
 * The cannon's motion is a render-only animation over a rig the *simulation* owns the ends of:
 * `computeMuzzle` puts a shot at the equipped barrel kit's muzzle (`sim/cannon.ts` `MUZZLE`),
 * pitched to the club's loft on trunnions over the yaw ring. So the one thing these tests exist for
 * is the frame the ball leaves: on it, the muzzle the player sees has to be where the sim says.
 */

const CLUBS = [ClubType.Putter, ClubType.Iron, ClubType.Driver] as const;
const KIT: Readonly<Record<ClubType, string>> = {
  [ClubType.Putter]: BARREL_KITS.putter,
  [ClubType.Iron]: BARREL_KITS.iron,
  [ClubType.Driver]: BARREL_KITS.driver,
};

describe("the cannon's motion", () => {
  it("fires from a barrel at rest, kicks back, and is home before the fastest reload is up", () => {
    // `recoilTravel(0)` is the frame the shot leaves: the muzzle has to be where the sim put it.
    expect(recoilTravel(0)).toBe(0);
    expect(recoilTravel(CANNON_MOTION.kickSeconds)).toBeCloseTo(1, 9);
    expect(recoilTravel(CANNON_MOTION.kickSeconds + CANNON_MOTION.returnSeconds)).toBe(0);
    expect(recoilTravel(Infinity)).toBe(0);
    // A stream of putts never fires from a barrel still running home.
    const fastest = Math.min(...CLUBS.map((club) => CLUB_STATS[club].reloadSeconds));
    expect(CANNON_MOTION.kickSeconds + CANNON_MOTION.returnSeconds).toBeLessThanOrEqual(fastest + 1e-9);
  });

  it("reads the gauge, sits in the green while a flush is on, and runs into the red past it", () => {
    const idle = needleAngle(0, 1, false);
    const half = needleAngle(0.5, 1, false);
    const flush = needleAngle(1, 1, true);
    const over = needleAngle(1, 1, false);
    expect(idle).toBeLessThan(half);
    expect(half).toBeLessThan(flush);
    expect(flush).toBeCloseTo(CANNON_MOTION.needleFullRad, 9);
    expect(over).toBeGreaterThan(flush);
  });
});

describe("GolfClub poses the cannon", () => {
  it.each(CLUBS)("pitches to the %s's loft and shows that club's barrel kit alone", (club) => {
    const model = new GolfClub(club === ClubType.Driver ? ClubType.Putter : ClubType.Driver);
    model.setClub(club);
    const pitch = model.getObjectByName(CANNON_NODES.pitch)!;
    expect(pitch.rotation.x).toBeCloseTo(-(CLUB_STATS[club].loftDeg * Math.PI) / 180, 9);
    for (const other of CLUBS) expect(model.getObjectByName(KIT[other])!.visible, other).toBe(other === club);
    model.dispose();
  });

  it("kicks the body back on a shot and has it home by the next", () => {
    const model = new GolfClub(ClubType.Driver);
    const recoil = model.getObjectByName(CANNON_NODES.recoil)!;
    const reload = CLUB_STATS[ClubType.Driver].reloadSeconds;
    model.setCannon(0, 0); // the shot goes off
    expect(recoil.position.z).toBeCloseTo(0, 9);
    model.setCannon(0, CANNON_MOTION.kickSeconds / reload);
    expect(recoil.position.z).toBeCloseTo(-CANNON_MOTION.recoilM, 6);
    model.setCannon(0, 1);
    expect(recoil.position.z).toBeCloseTo(0, 9);
    model.dispose();
  });

  it("turns Putt-Putt's gatling one tube to the top per putt", () => {
    const model = new GolfClub(ClubType.Putter);
    const gatling = model.getObjectByName(BARREL_KITS.putter)!;
    const settled = CANNON_MOTION.feedSeconds / CLUB_STATS[ClubType.Putter].reloadSeconds;
    expect(gatling.rotation.z).toBeCloseTo(0, 9);
    for (const shot of [1, 2]) {
      model.setCannon(0, 0);
      model.setCannon(0, settled);
      expect(gatling.rotation.z, `putt ${shot}`).toBeCloseTo(shot * CANNON_MOTION.gatlingTurnRad, 6);
    }
    model.dispose();
  });

  it("heaps balls in the hopper only while the cart has ammo", () => {
    const model = new GolfClub(ClubType.Iron);
    const balls = model.getObjectByName(`merged:${CANNON_NODES.hopper}:ball`)!;
    expect(balls.visible).toBe(false);
    model.setBallLoaded(true);
    expect(balls.visible).toBe(true);
    model.dispose();
  });
});

describe("the ball leaves from the muzzle the player is looking at", () => {
  /**
   * The check that did not exist, and the reason a 0.26 m defect shipped with the cart in PR #9:
   * two green tests on either end of the rig and nothing asserting they met. So this one compares
   * the two ends directly and in world space: what `computeMuzzle` hands the ballistics, against
   * where `placeCart` and the exported graphs put the equipped kit's muzzle on the frame a shot
   * leaves. Nothing in between is asserted, on purpose.
   */
  function drawnMuzzle(cart: Cart, model: GolfClub): THREE.Vector3 {
    placeCart(model, cart.position, cart.heading, cart.turretYaw);
    model.setClub(cart.equippedClub);
    model.setCannon(0, 0); // the frame the shot goes off
    model.updateMatrixWorld(true);
    return model.getObjectByName(MUZZLE_NODES[cart.equippedClub])!.getWorldPosition(new THREE.Vector3());
  }

  function simMuzzle(cart: Cart): THREE.Vector3 {
    const out = { x: 0, y: 0, z: 0 };
    computeMuzzle(cart, out);
    return new THREE.Vector3(out.x, out.y, out.z);
  }

  /** A cart standing on flat ground at the origin: the capsule centre is one ground offset up. */
  function standingCart(club: ClubType, heading: number, turretOffset: number): Cart {
    return new Cart({ club, heading, turretOffset, position: { x: 0, y: CART_COLLIDER.groundOffset, z: 0 } });
  }

  it("puts the sim's muzzle within 1 cm of the drawn one, for every club", () => {
    for (const club of CLUBS) {
      const cart = standingCart(club, 0, 0);
      const model = new GolfClub(club);
      expect(drawnMuzzle(cart, model).distanceTo(simMuzzle(cart)), `${club}`).toBeLessThan(0.01);
      model.dispose();
    }
  });

  it("still agrees with the turret slewed and the chassis pointing somewhere else", () => {
    // The ring is forward of the cart's centre, so the muzzle depends on `heading` as well as
    // `turretYaw`, and the two are no longer the same angle. Heading 0, yaw 0 cannot tell them apart.
    const cases = [
      { heading: 0.9, turretOffset: -0.6, club: ClubType.Driver },
      { heading: -2.1, turretOffset: 1.3, club: ClubType.Putter },
      { heading: 2.6, turretOffset: 0, club: ClubType.Iron },
    ];
    for (const { heading, turretOffset, club } of cases) {
      const cart = standingCart(club, heading, turretOffset);
      const model = new GolfClub(club);
      const label = `heading ${heading} offset ${turretOffset}`;
      expect(drawnMuzzle(cart, model).distanceTo(simMuzzle(cart)), label).toBeLessThan(0.01);
      model.dispose();
    }
  });

  it("keeps agreeing when the cart is somewhere other than the origin", () => {
    const cart = new Cart({
      club: ClubType.Iron,
      heading: 0.4,
      turretOffset: 0.25,
      position: { x: -31.5, y: CART_COLLIDER.groundOffset + 4.2, z: 17.75 },
    });
    const model = new GolfClub(ClubType.Iron);
    expect(drawnMuzzle(cart, model).distanceTo(simMuzzle(cart))).toBeLessThan(0.01);
    model.dispose();
  });
});

describe("the cannon sits on the roof, never in it", () => {
  /** Bounds of the cannon as drawn, in world space. */
  function cannonBox(model: GolfClub): THREE.Box3 {
    model.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const drawnLayers = new THREE.Layers();
    const walk = (node: THREE.Object3D): void => {
      if (!node.visible) return;
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh && node.layers.test(drawnLayers)) box.expandByObject(mesh, true);
      for (const child of node.children) walk(child);
    };
    walk(model.getObjectByName("cn_ring")!);
    return box;
  }

  it.each(CLUBS)("keeps the %s kit above the canopy, recoiled or not, wherever it points", (club) => {
    const model = new GolfClub(club);
    model.setBallLoaded(true);
    const canopy = model.getObjectByName("canopy") as THREE.Mesh;
    model.updateMatrixWorld(true);
    canopy.geometry.computeBoundingBox();
    const roof = canopy.geometry.boundingBox!.clone().applyMatrix4(canopy.matrixWorld).max.y;

    expect(cannonBox(model).isEmpty(), "no cannon drawn, so nothing to be low").toBe(false);
    const low: string[] = [];
    for (const yaw of [0, 1.2, Math.PI, -2]) {
      model.setAimYaw(yaw);
      for (const reload of [0, CANNON_MOTION.kickSeconds / CLUB_STATS[club].reloadSeconds, 1]) {
        model.setCannon(0, reload);
        const bottom = cannonBox(model).min.y;
        if (bottom < roof - 0.005) low.push(`yaw ${yaw} reload ${reload.toFixed(2)}: ${(roof - bottom).toFixed(3)} m into the roof`);
      }
    }
    expect(low).toEqual([]);
    model.dispose();
  });
});

describe("the rider", () => {
  it("rides the cart by default and is disposed with it", () => {
    const cart = new GolfClub(ClubType.Driver);
    expect(cart.getObjectByName("driver_pelvis")).toBeDefined();
    expect(cart.getObjectByName("driver_cap")).toBeDefined();
    cart.dispose();
  });

  it("can be left off, for a cart that is scenery rather than someone's", () => {
    const cart = new GolfClub(ClubType.Driver, {}, { rider: false });
    expect(cart.getObjectByName("driver_pelvis")).toBeUndefined();
    cart.dispose();
  });

  it("is not painted by the cart's cosmetics", () => {
    const cart = new GolfClub(ClubType.Driver);
    cart.setSlotColor("chassis", 0xff0000);
    const shirt = cart.getObjectByName("driver_torso") as THREE.Mesh | undefined;
    expect(shirt).toBeDefined();
    expect((shirt!.material as THREE.MeshStandardMaterial).color.getHex()).not.toBe(0xff0000);
    cart.dispose();
  });
});

describe("what a cart costs to draw", () => {
  /** The layers a default camera renders. */
  const drawnLayers = new THREE.Layers();

  /** Meshes a camera would draw: every ancestor visible, and on a layer the camera renders. */
  function drawn(root: THREE.Object3D): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    const walk = (node: THREE.Object3D): void => {
      if (!node.visible) return;
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh && node.layers.test(drawnLayers)) out.push(mesh);
      for (const child of node.children) walk(child);
    };
    walk(root);
    return out;
  }

  /** The meshes the rig itself is made of, drawn or not, whose ancestors are all visible. */
  function rigMeshes(root: THREE.Object3D): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    const walk = (node: THREE.Object3D): void => {
      if (!node.visible) return;
      const mesh = node as THREE.Mesh;
      if (mesh.isMesh && !node.layers.test(drawnLayers)) out.push(mesh);
      for (const child of node.children) walk(child);
    };
    walk(root);
    return out;
  }

  /** Each copy a mesh draws, as a world matrix: one for a mesh, one per instance for the wheels. */
  function copies(mesh: THREE.Mesh): THREE.Matrix4[] {
    if (!(mesh as THREE.InstancedMesh).isInstancedMesh) return [mesh.matrixWorld];
    const inst = mesh as THREE.InstancedMesh;
    return Array.from({ length: inst.count }, (_, i) => {
      const m = new THREE.Matrix4();
      inst.getMatrixAt(i, m);
      return m.premultiply(inst.matrixWorld);
    });
  }

  /** Bounds of the actual vertices in world space: a transformed bounding box is not tight. */
  function worldBox(meshes: THREE.Mesh[]): THREE.Box3 {
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const mesh of meshes) {
      const position = mesh.geometry.getAttribute("position");
      for (const matrix of copies(mesh)) {
        for (let i = 0; i < position.count; i++) box.expandByPoint(v.fromBufferAttribute(position, i).applyMatrix4(matrix));
      }
    }
    return box;
  }

  function vertices(meshes: THREE.Mesh[]): number {
    return meshes.reduce((sum, mesh) => sum + mesh.geometry.getAttribute("position").count * copies(mesh).length, 0);
  }

  /**
   * Eight carts were about 78 draw calls each, over 600 a frame for the carts alone. The target
   * was about 150 for eight: one draw per material slot per posed part, not one per primitive, and
   * the wheels as one instanced tyre and one instanced rim draw for all four. That came to 21 a
   * cart with the old club turret.
   *
   * 34 with the Range Cannon (2026-12-15), whose barrel kit sets the count: the cart and rider are
   * 14 and the cannon up to 20, its eleven colours over seven posed parts (ring, pitch, recoil,
   * needle, hopper and the kit). About 270 for eight carts. Folding the cannon's fixed colours
   * into fewer slots is the next saving (docs/BACKLOG.md).
   *
   * 36 with cart v5 (2026-12-21): its head and tail lights are two fixed-colour slots, so two
   * draws a cart (`docs/art/specs/cart-v5.md`).
   */
  it.each(CLUBS)("draws a riding cart with the %s kit, loaded, in at most 36 meshes", (club) => {
    const cart = new GolfClub(club);
    cart.setBallLoaded(true);
    expect(drawn(cart).length).toBeLessThanOrEqual(36);
    cart.dispose();
  });

  it("draws every cart from the same geometry", () => {
    const a = new GolfClub(ClubType.Driver);
    const b = new GolfClub(ClubType.Putter);
    const geometries = (cart: GolfClub): Set<THREE.BufferGeometry> => {
      const set = new Set<THREE.BufferGeometry>();
      cart.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh && node.layers.test(drawnLayers)) set.add(mesh.geometry);
      });
      return set;
    };
    expect([...geometries(b)].every((g) => geometries(a).has(g))).toBe(true);
    expect(geometries(a).size).toBeGreaterThan(0);
    a.dispose();
    b.dispose();
  });

  /**
   * The drawn meshes are the rig's primitives merged per slot per posed part, so in any pose they
   * must cover exactly the same vertices over exactly the same box. A primitive merged into the
   * wrong part's frame would sit where that part was at rest and not follow its own.
   */
  it.each([ClubType.Putter, ClubType.Iron, ClubType.Driver])(
    "draws exactly the %s rig's geometry, whatever the pose",
    (club) => {
      const cart = new GolfClub(club);
      // Loaded, so the hopper's balls are drawn as well as rigged.
      cart.setBallLoaded(true);
      const poses: [number, number, number][] = [
        [0, 0, 1],
        [0.9, 1, 0.05],
        [-2.1, 0.5, 0.3],
      ];
      for (const [yaw, gauge, reload] of poses) {
        cart.setAimYaw(yaw);
        cart.setCannon(gauge, reload);
        cart.updateMatrixWorld(true);
        const rig = rigMeshes(cart);
        const shown = drawn(cart);
        expect(vertices(shown), `pose ${yaw},${gauge},${reload}`).toBe(vertices(rig));
        const a = worldBox(rig);
        const b = worldBox(shown);
        expect(b.min.distanceTo(a.min)).toBeLessThan(1e-5);
        expect(b.max.distanceTo(a.max)).toBeLessThan(1e-5);
      }
      cart.dispose();
    },
  );

  it("repaints the drawn meshes when a slot is repainted, the cannon's as well as the cart's", () => {
    const cart = new GolfClub(ClubType.Driver);
    cart.setSlotColor("chassis", 0xff0000);
    cart.setSlotColor("turret_housing", 0x00ff00);
    const painted = (hex: number): string[] =>
      drawn(cart)
        .filter((mesh) => (mesh.material as THREE.MeshStandardMaterial).color.getHex() === hex)
        .map((mesh) => mesh.name);
    expect(painted(0xff0000).length).toBeGreaterThan(0);
    expect(painted(0x00ff00).some((name) => name.startsWith(`merged:${CANNON_NODES.pitch}:`))).toBe(true);
    cart.dispose();
  });
});

describe("the wheels turn", () => {
  /** Where instance `i` of the instanced tyres puts a point given in the tyre's own frame, in the cart's frame. */
  function tyrePoint(cart: GolfClub, i: number, local: THREE.Vector3): THREE.Vector3 {
    const tyres = cart.getObjectByName("wheels:tires") as THREE.InstancedMesh;
    const m = new THREE.Matrix4();
    tyres.getMatrixAt(i, m);
    cart.updateMatrixWorld(true);
    return local.clone().applyMatrix4(m).applyMatrix4(tyres.parent!.matrixWorld);
  }

  it("rolls the tyres' tops forward, steers the fronts left for a left turn, and leaves the rears straight", () => {
    const cart = new GolfClub();
    // Rest: the tyre's local -X is its top (cart.json lays the axle along X by -pi/2 about Z).
    const top = new THREE.Vector3(-0.3, 0, 0);
    const restTop = tyrePoint(cart, 0, top);
    cart.setWheels(0.5, 0);
    const rolled = tyrePoint(cart, 0, top);
    // The model faces +Z: rolling forward carries the top toward +Z.
    expect(rolled.z - restTop.z).toBeCloseTo(0.3 * Math.sin(0.5), 4);

    const axle = new THREE.Vector3(0, 1, 0);
    const centre = new THREE.Vector3();
    const axleDir = (i: number) => tyrePoint(cart, i, axle).sub(tyrePoint(cart, i, centre));
    cart.setWheels(0, 0.3);
    // wheel_fl and wheel_fr sit at +Z: their axles turn; the rears' stay along X.
    for (const i of [0, 1]) expect(Math.abs(axleDir(i).z)).toBeCloseTo(Math.sin(0.3), 4);
    for (const i of [2, 3]) expect(axleDir(i).z).toBeCloseTo(0, 6);
    // Left for a +Z-facing cart is +X; a left-steered front points its nose there, so the axle's
    // +X end swings back toward -Z.
    const a = axleDir(0);
    expect(Math.sign(a.x) * a.z).toBeLessThan(0);

    // A right turn raises the sim heading, so a falling heading going forward is a left turn.
    expect(wheelSteer(1, -0.05, 0.01)).toBeGreaterThan(0);
    expect(wheelSteer(1, 0.05, 0.01)).toBeLessThan(0);
    expect(wheelSteer(0.001, 0.5, 0.01)).toBe(0);
    expect(wheelSteer(0.05, -1, 0.01)).toBe(WHEEL_STEER_LOCK);
    cart.dispose();
  });
});
