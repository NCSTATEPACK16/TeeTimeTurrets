import * as THREE from "three";
import { PREVIEW_MAX_POINTS } from "../sim/tickConstants";
import type { Vec3 } from "../sim/world";

/** The landing ring's radii, m: a target you can read from the chase camera at 100 m. */
const RING_INNER_M = 0.95;
const RING_OUTER_M = 1.25;
/** How far the ring floats over the ground it marks, so the turf does not swallow it. */
const RING_LIFT_M = 0.06;

/**
 * The aim arc (UI-SPEC H10): where the shot the player would fire now goes, from the muzzle to
 * the ground, and the **landing ring** where it comes down (shooting spec §5: aim where the ball
 * lands). The points come from `Sim.previewTrajectory`, which mirrors the ball's own flight, so the
 * arc, the ring and the shot cannot disagree. With the iron a faint second circle shows the divot.
 *
 * One fixed buffer sized to `PREVIEW_MAX_POINTS`, rewritten in place each frame and trimmed with
 * the draw range, so nothing is allocated per frame. Render-only.
 */
export class AimArc extends THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial> {
  private readonly positions: Float32Array;
  private readonly attribute: THREE.BufferAttribute;
  /** Flat on the ground where the arc ends. A child, so it is drawn and disposed with the arc. */
  private readonly ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  /** The divot's reach, a unit circle scaled to the club's `splashM`; hidden for other clubs. */
  private readonly divot: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;

  constructor() {
    const positions = new Float32Array(PREVIEW_MAX_POINTS * 3);
    const attribute = new THREE.BufferAttribute(positions, 3);
    attribute.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", attribute);
    super(geometry, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }));
    this.positions = positions;
    this.attribute = attribute;
    // The arc moves every frame and spans the course; precomputed bounds would cull it wrongly.
    this.frustumCulled = false;
    this.geometry.setDrawRange(0, 0);
    this.visible = false;

    const ringMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(RING_INNER_M, RING_OUTER_M, 40), ringMaterial);
    this.ring.rotation.x = -Math.PI / 2;
    const divotMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false });
    this.divot = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 48), divotMaterial);
    this.divot.rotation.x = -Math.PI / 2;
    this.divot.visible = false;
    for (const mark of [this.ring, this.divot]) {
      mark.frustumCulled = false;
      // Drawn over the turf rather than fighting it for depth.
      mark.renderOrder = 1;
      this.add(mark);
    }
  }

  /**
   * The first `count` of `points`, as `previewTrajectory` wrote them, with the landing ring on the
   * last. `divotM` is the equipped club's divot radius (`ClubStats.splashM`), 0 for none.
   */
  setPoints(points: readonly Vec3[], count: number, divotM = 0): void {
    const n = Math.min(count, PREVIEW_MAX_POINTS, points.length);
    for (let i = 0; i < n; i++) {
      const p = points[i]!;
      this.positions[i * 3] = p.x;
      this.positions[i * 3 + 1] = p.y;
      this.positions[i * 3 + 2] = p.z;
    }
    this.attribute.needsUpdate = true;
    this.geometry.setDrawRange(0, n);
    // One point is the muzzle alone: nothing to draw a line along.
    this.visible = n >= 2;
    if (n < 2) return;
    const land = points[n - 1]!;
    this.ring.position.set(land.x, land.y + RING_LIFT_M, land.z);
    this.divot.visible = divotM > 0;
    if (divotM > 0) {
      this.divot.position.copy(this.ring.position);
      this.divot.scale.setScalar(divotM);
    }
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.ring.geometry.dispose();
    this.ring.material.dispose();
    this.divot.geometry.dispose();
    this.divot.material.dispose();
  }
}
