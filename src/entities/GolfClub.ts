import * as THREE from "three";
import { CLUB_STATS, ClubType } from "../physics/Ballistics";
import { CART_COLLIDER } from "../sim/entities/Cart";
import { CART_GRAPH } from "./cartGraph";
import { BARREL_KITS, CANNON_GRAPH, CANNON_NODES } from "./cannonGraph";
import { DRIVER_GRAPH } from "./driverGraph";
import { buildGraph, drawBySlot } from "./primitiveGraph";
import type { BuiltGraph, SlotColors, SlotDraw } from "./primitiveGraph";

/**
 * The hero cart: chassis, canopy, a rider at the wheel, and the Range Cannon on the roof -- a red
 * pneumatic ball gun with a barrel kit per club (docs/superpowers/specs/2026-12-14-shooting-rigs-design.md
 * §3.2). Built to concept images 01 (form language), 03 (chase cam), 04 (recoil launch) and 14.
 *
 * The geometry is not written here. It is authored in Blender and exported as parameter graphs
 * (`graphs/cart.json`, `graphs/cannon.json` and `graphs/driver.json`, `ASSET_PIPELINE.md` section
 * 4), and this class does what it always did: pose them. No mesh data crosses the line, so
 * `AGENTS.md`'s procedural-primitives rule is intact.
 *
 * Render-facing only: it owns no Rapier body and no authoritative state. Every frame it is handed
 * a snapshot from `sim/entities/Cart.ts` and poses itself to match.
 *
 * The cannon pitches to the equipped club's own `loftDeg`, and each kit's muzzle is where
 * `sim/cannon.ts`'s `MUZZLE` says. Both come from the sim, so the barrel the player sees is exactly
 * where `computeMuzzle` says the ball leaves from -- one set of numbers, not a visual copy that can
 * drift out of step with the ballistics. `cannonGraph.test.ts` and `GolfClub.test.ts` hold them.
 */

/** Node names the pose code addresses. The graphs are generated, so a rename in Blender has to
 *  surface as a loud failure here rather than a cart that silently stops aiming. */
const TURRET_PIVOT = "turret_pivot";

const KIT_NODES: Readonly<Record<ClubType, string>> = {
  [ClubType.Putter]: BARREL_KITS.putter,
  [ClubType.Iron]: BARREL_KITS.iron,
  [ClubType.Driver]: BARREL_KITS.driver,
};

/**
 * The cannon's motion, in seconds, metres and radians. Render-only: none of it moves a shot.
 *
 * Everything is derived each frame from the two numbers the sim already publishes, the gauge and
 * how far through the reload the cart is, so there is nothing for a render frame to get out of
 * step with.
 */
export const CANNON_MOTION = {
  /** How far the body kicks back along the barrel on a shot, m. */
  recoilM: 0.13,
  /** Seconds the kick takes to reach full travel: a snap. */
  kickSeconds: 0.05,
  /** Seconds the body then takes to run home. */
  returnSeconds: 0.3,
  /** The needle's angle on an empty gauge and on a full one, which sits in the green. */
  needleEmptyRad: (-130 * Math.PI) / 180,
  needleFullRad: (45 * Math.PI) / 180,
  /** Where the needle rests between shots, as a gauge reading: a little pressure in the line. */
  needleIdle: 0.25,
  /** Held past the flush window, the needle runs on into the red. */
  needleOver: 1.2,
  /** The gatling turns one tube to the top per shot. */
  gatlingTurnRad: (2 * Math.PI) / 3,
  /** Seconds that turn takes. */
  feedSeconds: 0.18,
} as const;

/**
 * How far back the body is, 0..1 of `recoilM`, `seconds` after a shot: a snap back, then an
 * easing run home. Infinity is at rest.
 */
export function recoilTravel(seconds: number): number {
  if (!(seconds >= 0) || seconds >= CANNON_MOTION.kickSeconds + CANNON_MOTION.returnSeconds) return 0;
  if (seconds < CANNON_MOTION.kickSeconds) return seconds / CANNON_MOTION.kickSeconds;
  const t = (seconds - CANNON_MOTION.kickSeconds) / CANNON_MOTION.returnSeconds;
  return (1 - t) * (1 - t);
}

/**
 * The gauge needle's angle for one frame. Filling, it reads the gauge; held past the flush window
 * it runs on into the red; with nothing held it settles back to idle over the reload, as the line
 * repressurises.
 */
export function needleAngle(gauge01: number, reload01: number, flushReady: boolean): number {
  let reading: number;
  if (gauge01 > 0) reading = gauge01 >= 1 && !flushReady ? CANNON_MOTION.needleOver : gauge01;
  else reading = CANNON_MOTION.needleIdle * clamp01(reload01);
  return CANNON_MOTION.needleEmptyRad + (CANNON_MOTION.needleFullRad - CANNON_MOTION.needleEmptyRad) * reading;
}

/** The four wheels, each a tyre with its rim as a child. */
const WHEEL_NODES = ["wheel_fl", "wheel_fr", "wheel_rl", "wheel_rr"] as const;

/** The tyre radius in `cart.json`, m: spin is distance over this. */
export const WHEEL_RADIUS = 0.3;
/** Front-to-rear axle distance in `cart.json` (z +0.76 and -0.78), m: the steer angle's lever. */
export const WHEELBASE = 1.54;
/** The drawn steering lock, rad. */
export const WHEEL_STEER_LOCK = 0.5;

/**
 * The front wheels' steer angle for one frame's motion, radians, positive turning left: a
 * kinematic bicycle, atan(wheelbase x yaw rate / speed), which is atan(wheelbase x turn / distance)
 * since the frame time cancels. `alongM` is the signed distance along the heading and `turnRad`
 * the heading's change, in the sim's convention, where a right turn increases the heading.
 * Below `crawlM` of travel the wheels point straight, so a cart pivoting in place does not flap.
 *
 * Derived rather than read because the renderer never receives a steer input: `CartTransform`
 * carries position, heading and turret yaw, and the bots' intents stay in the sim.
 */
export function wheelSteer(alongM: number, turnRad: number, crawlM: number): number {
  if (Math.abs(alongM) < crawlM) return 0;
  const angle = Math.atan((WHEELBASE * -turnRad) / alongM);
  return Math.min(WHEEL_STEER_LOCK, Math.max(-WHEEL_STEER_LOCK, angle));
}

/**
 * Every cart node something poses at runtime: the turret's yaw and the wheels. `drawBySlot` merges
 * everything else into these, so a node missing from here would be drawn frozen at rest.
 */
const POSED_NODES: readonly string[] = [TURRET_PIVOT, ...WHEEL_NODES];

/**
 * Every cannon node something poses: the pitch, the recoil, the needle, the hopper whose balls come
 * and go, and the barrel kits that swap `visible`. The drum ears are left out, merged into the
 * pitch frame they ride on: spinning them would cost four draws a cart for a detail the chase camera
 * barely sees, on a game that has to run on a phone.
 */
const CANNON_POSED: readonly string[] = [
  CANNON_NODES.pitch,
  CANNON_NODES.recoil,
  CANNON_NODES.needle,
  CANNON_NODES.hopper,
  ...Object.values(KIT_NODES),
];

export interface GolfClubOptions {
  /** A seated rider at the wheel. Off for a cart that is scenery rather than somebody's. */
  rider?: boolean;
}

export class GolfClub extends THREE.Group {
  private readonly graph: BuiltGraph;
  /** The Range Cannon, hung under `turret_pivot`. Its own graph: see `cannonGraph.ts`. */
  private readonly cannon: BuiltGraph;
  private readonly rider: BuiltGraph | null;
  /**
   * What is actually drawn: one mesh per material slot per posed part, from geometry every cart
   * shares. The graphs above are the rig -- posed, named, measured by tests -- and are never drawn
   * themselves (`drawBySlot`). About 18 draws a cart rather than 78.
   */
  private readonly draws: SlotDraw[] = [];
  private readonly turretPivot: THREE.Object3D;
  /** Pitches the cannon to the equipped club's loft. */
  private readonly pitch: THREE.Object3D;
  /** Slides the body, hopper, gauge and barrel kit back along the barrel on a shot. */
  private readonly recoil: THREE.Object3D;
  private readonly needle: THREE.Object3D;
  private readonly kits: Readonly<Record<ClubType, THREE.Object3D>>;
  /** The balls heaped in the hopper: shown while the cart has ammo. */
  private readonly hopperBalls: THREE.Object3D;
  private equippedClub: ClubType;
  /**
   * Shots seen go off, counted from the reload restarting. The gatling's turn accumulates one tube
   * per shot, and that is animation state: it lives here rather than in `Cart` for the renderer's
   * sake.
   */
  private feeds = 0;
  private lastReload01 = 1;
  /**
   * The wheels as drawn: one tyre and one rim `InstancedMesh`, four instances each, on the slots'
   * own materials so a tyre or rim cosmetic still repaints them. The wheel nodes' own merged
   * merged meshes are hidden. Two draws for four wheels, rather than eight.
   */
  private readonly wheelDraws: THREE.InstancedMesh[] = [];
  private readonly wheelRest: { position: THREE.Vector3; quaternion: THREE.Quaternion }[] = [];
  private readonly steerQ = new THREE.Quaternion();
  private readonly spinQ = new THREE.Quaternion();
  private readonly wheelQ = new THREE.Quaternion();
  private readonly wheelMatrix = new THREE.Matrix4();

  constructor(
    initialClub: ClubType = ClubType.Driver,
    slotColors: SlotColors = {},
    options: GolfClubOptions = {},
  ) {
    super();
    this.equippedClub = initialClub;

    this.graph = buildGraph(CART_GRAPH, slotColors);
    this.add(this.graph.root);
    this.turretPivot = this.requireNode(this.graph, TURRET_PIVOT);
    // Merged before the cannon is hung on the turret: the merge takes every mesh under the graph's
    // root, and run after, it folds a second, frozen copy of the cannon into the turret's draws.
    this.draws.push(drawBySlot(CART_GRAPH, this.graph, POSED_NODES));

    // The cannon sits on the yaw ring at the ring's own origin, so it turns with the turret. The
    // same paint goes in: the loadout's `turret_housing` and `turret_barrel` are the cannon's now.
    this.cannon = buildGraph(CANNON_GRAPH, slotColors);
    this.turretPivot.add(this.cannon.root);
    this.draws.push(drawBySlot(CANNON_GRAPH, this.cannon, CANNON_POSED));

    // The rider is his own graph with his own four material slots, so a chassis repaint cannot
    // reach his trousers and `cartGraph.test.ts`'s slot assertions still hold.
    this.rider = options.rider === false ? null : buildGraph(DRIVER_GRAPH);
    if (this.rider) this.add(this.rider.root);
    // The rider is never posed, so the whole of him merges into his root, one draw per slot.
    if (this.rider) this.draws.push(drawBySlot(DRIVER_GRAPH, this.rider, []));

    this.pitch = this.requireNode(this.cannon, CANNON_NODES.pitch);
    this.recoil = this.requireNode(this.cannon, CANNON_NODES.recoil);
    this.needle = this.requireNode(this.cannon, CANNON_NODES.needle);
    this.kits = {
      [ClubType.Putter]: this.requireNode(this.cannon, KIT_NODES[ClubType.Putter]),
      [ClubType.Iron]: this.requireNode(this.cannon, KIT_NODES[ClubType.Iron]),
      [ClubType.Driver]: this.requireNode(this.cannon, KIT_NODES[ClubType.Driver]),
    };
    const hopper = this.requireNode(this.cannon, CANNON_NODES.hopper);
    const balls = hopper.children.find((c) => c.name === `merged:${CANNON_NODES.hopper}:ball`);
    if (!balls) throw new Error(`cannon graph: the hopper "${CANNON_NODES.hopper}" has no balls to show`);
    this.hopperBalls = balls;
    this.hopperBalls.visible = false;

    // All three kits ship in the graph and only the equipped one is drawn. Toggling `visible`
    // rather than rebuilding geometry matters because the renderer assigns the club every frame.
    this.showOnly(initialClub);
    this.applyLoft(initialClub);
    this.setCannon(0, 1);
    this.buildWheels();
  }

  /**
   * Hides the wheel nodes' own merged meshes and draws all four from the first wheel's, which is
   * every wheel's: the four are the same primitives in the same frame, only placed apart.
   */
  private buildWheels(): void {
    const first = this.requireNode(this.graph, WHEEL_NODES[0]);
    const parent = first.parent!;
    for (const slot of ["tires", "rims"]) {
      const merged = first.children.find((c) => c.name === `merged:${WHEEL_NODES[0]}:${slot}`) as THREE.Mesh | undefined;
      if (!merged) throw new Error(`cart graph: wheel "${WHEEL_NODES[0]}" has no ${slot} to draw`);
      const draw = new THREE.InstancedMesh(merged.geometry, merged.material, WHEEL_NODES.length);
      draw.name = `wheels:${slot}`;
      parent.add(draw);
      this.wheelDraws.push(draw);
    }
    for (const name of WHEEL_NODES) {
      const wheel = this.requireNode(this.graph, name);
      this.wheelRest.push({ position: wheel.position.clone(), quaternion: wheel.quaternion.clone() });
      // Its own merged tyre and rim are not drawn; the rig node itself stays, for tests that measure it.
      for (const child of wheel.children) if (child.name.startsWith("merged:")) child.visible = false;
    }
    this.setWheels(0, 0);
    // The wheels spin and steer about their own centres, so the bounds set at rest hold.
    for (const draw of this.wheelDraws) draw.computeBoundingSphere();
  }

  /**
   * Turns the wheels: `spinRad` about the axle, positive rolling forward, and `steerRad` on the
   * front pair, positive to the left. Render only; see `wheelSteer`. No allocation.
   */
  setWheels(spinRad: number, steerRad: number): void {
    const Y = WHEEL_AXIS;
    for (let i = 0; i < this.wheelRest.length; i++) {
      const rest = this.wheelRest[i]!;
      // The fronts sit toward +Z, where the model faces.
      this.steerQ.setFromAxisAngle(UP, rest.position.z > 0 ? steerRad : 0);
      // A tyre's axle is its local Y, which the rest pose (-pi/2 about Z) lays along +X. Rolling
      // toward +Z turns its top forward: positive about +X, so positive about that local Y.
      this.spinQ.setFromAxisAngle(Y, spinRad);
      this.wheelQ.copy(this.steerQ).multiply(rest.quaternion).multiply(this.spinQ);
      this.wheelMatrix.compose(rest.position, this.wheelQ, ONE);
      for (const draw of this.wheelDraws) draw.setMatrixAt(i, this.wheelMatrix);
    }
    for (const draw of this.wheelDraws) draw.instanceMatrix.needsUpdate = true;
  }

  /** Swap the barrel kit and pitch to its loft. Stats live in physics/Ballistics.ts; this is the look. */
  setClub(club: ClubType): void {
    if (club === this.equippedClub) return;
    this.equippedClub = club;
    this.showOnly(club);
    this.applyLoft(club);
  }

  /** yawRadians: turret rotation relative to the chassis, matching a tank turret. */
  setAimYaw(yawRadians: number): void {
    this.turretPivot.rotation.y = yawRadians;
  }

  /**
   * Pose the cannon from what the sim already publishes: `gauge01` is the pressure gauge filling,
   * `reload01` in [0,1] is how far through the reload the cart is -- 0 is the frame the shot went
   * off and 1 is ready again -- and `flushReady` says the flush window is open. The body kicks back
   * and runs home, the gatling turns a fresh tube to the top, and the needle reads the gauge.
   */
  setCannon(gauge01: number, reload01: number, flushReady = false): void {
    // A reload that restarted since the last frame is a shot that went off.
    if (reload01 < this.lastReload01 - 1e-6) this.feeds++;
    this.lastReload01 = reload01;
    const seconds = reload01 >= 1 ? Infinity : reload01 * CLUB_STATS[this.equippedClub].reloadSeconds;
    this.recoil.position.z = -CANNON_MOTION.recoilM * recoilTravel(seconds);
    const feed = Math.min(1, seconds / CANNON_MOTION.feedSeconds);
    this.kits[ClubType.Putter].rotation.z = CANNON_MOTION.gatlingTurnRad * (this.feeds - 1 + easeInOut(feed));
    this.needle.rotation.z = needleAngle(gauge01, reload01, flushReady);
  }

  /** Shows the balls heaped in the hopper: the cart has ammo to fire. */
  setBallLoaded(loaded: boolean): void {
    this.hopperBalls.visible = loaded;
  }

  /**
   * Repaints one material slot, on the cart and the cannon alike: the turret's two slots are the
   * cannon's now. A slot's material is shared by every part using it, so this is a single colour
   * write and not a tree walk -- which is what lets the clubhouse preview a paint live while the
   * turntable spins. The rider's slots are deliberately not reachable: they share no names with
   * the cart's.
   */
  setSlotColor(slot: string, color: number): void {
    this.graph.setSlotColor(slot, color);
    this.cannon.setSlotColor(slot, color);
  }

  /**
   * Paints this cart as one team's: the canopy and the rider's shirt, the two surfaces no
   * cosmetic owns (`src/render/teamColors.ts`). A rider-less cart just gets the canopy.
   */
  setTeamColors(canopy: number, shirt: number): void {
    this.graph.setSlotColor("canopy", canopy);
    this.rider?.setSlotColor("shirt", shirt);
  }

  /** Applies a whole cosmetic at once. Slots the graph does not declare are ignored. */
  setSlotColors(colors: SlotColors): void {
    for (const [slot, color] of Object.entries(colors)) this.setSlotColor(slot, color);
  }

  /** Call once before this instance is discarded: frees geometries/materials, per AGENTS.md. */
  dispose(): void {
    // The instanced wheels share the merged wheel geometry, which `draws` frees.
    for (const draw of this.wheelDraws) {
      draw.removeFromParent();
      draw.dispose();
    }
    for (const draw of this.draws) draw.dispose();
    this.graph.dispose();
    this.cannon.dispose();
    this.rider?.dispose();
  }

  private requireNode(graph: BuiltGraph, name: string): THREE.Object3D {
    const node = graph.named.get(name);
    if (!node) {
      throw new Error(
        `${graph === this.cannon ? "cannon" : "cart"} graph is missing the node "${name}" the renderer ` +
          `poses. Re-export from Blender with that object present, or update GolfClub.ts if it was ` +
          `deliberately renamed.`,
      );
    }
    return node;
  }

  private showOnly(club: ClubType): void {
    for (const type of [ClubType.Putter, ClubType.Iron, ClubType.Driver]) {
      this.kits[type].visible = type === club;
    }
  }

  /**
   * Negative X-rotation lifts a +Z-facing barrel: Putt-Putt dips 4 deg at the turf, the lob mortar
   * cocks up 30 and Big Dog sits at 7. The player can read the club from across the fairway.
   */
  private applyLoft(club: ClubType): void {
    this.pitch.rotation.x = -((CLUB_STATS[club].loftDeg * Math.PI) / 180);
  }
}

/**
 * Puts a cart model where the simulation says its cart is.
 *
 * Sim yaw and Three yaw are different conventions and the conversion is easy to get subtly
 * wrong. Sim yaw 0 points down world +X; a Three object with `rotation.y = t` points its local
 * +Z (the cart's forward) at world (sin t, 0, cos t). Setting those equal gives t = PI/2 - yaw.
 * The turret pivot is a *child* of the cart group, so its local rotation is the difference of the
 * two converted angles, which simplifies to (heading - turretYaw).
 *
 * It lives here rather than inside `RenderScene` for one reason: it is half of the muzzle
 * agreement. `computeMuzzle` says in world coordinates where a shot leaves; this says in world
 * coordinates where the club head is drawn. A test that copied these three lines would agree with
 * its own copy rather than with the renderer, and the 0.26 m defect this file used to carry is
 * exactly what that kind of test fails to see.
 */
export function placeCart(
  model: GolfClub,
  position: { x: number; y: number; z: number },
  heading: number,
  turretYaw: number,
): void {
  // The sim's cart position is the capsule centre; the model's origin is at ground level.
  model.position.set(position.x, position.y - CART_COLLIDER.groundOffset, position.z);
  model.rotation.y = Math.PI / 2 - heading;
  model.setAimYaw(heading - turretYaw);
}

const UP = new THREE.Vector3(0, 1, 0);
const WHEEL_AXIS = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
}
