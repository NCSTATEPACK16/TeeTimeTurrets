import * as THREE from "three";
import { LEAD_DOTS } from "../render/leadView";
import type { LeadView } from "../render/leadView";

/** The lead ring's radii, m: a little wider than the landing ring, so the two read apart as they meet. */
const RING_INNER_M = 1.0;
const RING_OUTER_M = 1.28;
/** Over the landing ring's own lift, so the two do not fight where they overlap. */
const RING_LIFT_M = 0.08;
const DOT_RADIUS_M = 0.16;
/** The dots ride at about a hubcap's height, where the cart will be. */
const DOT_LIFT_M = 0.25;
/** The ring breathes by this much, so it reads as a marker rather than course paint. */
const PULSE = 0.06;
const PULSE_RAD_PER_S = 8;
const GOLD = 0xf6c343;
const GREEN = 0x7dff6a;

/**
 * The aim help's marks on the course (UI-SPEC H21): a gold ring on the focus's lead, where the shot
 * should land, and dots along the target's path to it. Both turn green when a shot fired now would
 * hit. Fed a `LeadView` each frame and drawn whatever the camera sees, as the aim arc is.
 *
 * Made once; the dots are one instanced mesh whose count is trimmed, so nothing is allocated per
 * frame. Render-only.
 */
export class LeadMarks extends THREE.Group {
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly dots: THREE.InstancedMesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private readonly dotMatrix = new THREE.Matrix4();

  constructor() {
    super();
    const ringMaterial = new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.95, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(RING_INNER_M, RING_OUTER_M, 40), ringMaterial);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.renderOrder = 1;
    this.ring.frustumCulled = false;
    const dotMaterial = new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.85, depthWrite: false });
    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(DOT_RADIUS_M, 8, 6), dotMaterial, LEAD_DOTS);
    this.dots.frustumCulled = false;
    this.dots.count = 0;
    this.add(this.ring, this.dots);
    this.visible = false;
  }

  /** This frame's lead, or nothing. `elapsedSeconds` paces the ring's breathing. */
  set(view: LeadView | undefined, elapsedSeconds: number): void {
    if (view === undefined || !view.shown) {
      this.visible = false;
      return;
    }
    this.visible = true;
    const color = view.onTarget ? GREEN : GOLD;
    this.ring.material.color.setHex(color);
    this.dots.material.color.setHex(color);
    this.ring.position.set(view.x, view.y + RING_LIFT_M, view.z);
    this.ring.scale.setScalar(1 + PULSE * Math.sin(elapsedSeconds * PULSE_RAD_PER_S));
    const n = Math.min(view.dotCount, LEAD_DOTS);
    for (let i = 0; i < n; i++) {
      const p = view.dots[i]!;
      this.dotMatrix.makeTranslation(p.x, p.y + DOT_LIFT_M, p.z);
      this.dots.setMatrixAt(i, this.dotMatrix);
    }
    this.dots.count = n;
    this.dots.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.ring.geometry.dispose();
    this.ring.material.dispose();
    this.dots.geometry.dispose();
    this.dots.material.dispose();
    this.dots.dispose();
  }
}
