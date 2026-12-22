import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { part } from "./gophers";
import { COVER_HALF } from "../sim/run/cover";
import type { CoverKind, CoverPiece } from "../sim/run/cover";
import { CUP_RADIUS_M, CUP_SHOT_MIN_M } from "../sim/run/runConfig";
import type { RunRoute } from "../sim/run/runDirector";

/**
 * What the run stands on its holes: the cover (`sim/run/cover.ts`, drawn to the sim's own sizes), a
 * mown stripe down each route, and the cup's beacon while the bonus shot is on. Render only.
 */
export interface RunCoverRender {
  readonly group: THREE.Group;
  /** The hole being played, and whether its cup is open to the bonus shot. */
  update(hole: number, cupOpen: boolean, elapsed: number): void;
  dispose(): void;
}

/** Half the mown width, one stripe's length along the route, and how finely it is laid, metres. */
const STRIPE_HALF_M = 11;
const STRIPE_M = 6;
const LAY_M = 1.5;

const c = (hex: number): THREE.Color => new THREE.Color(hex);

function coverGeometry(kind: CoverKind): THREE.BufferGeometry {
  const h = COVER_HALF[kind];
  const box = (hex: number, x: number, y: number, z: number, w: number, t: number, d: number): THREE.BufferGeometry =>
    part(new THREE.BoxGeometry(w, t, d), c(hex), x, y, z);
  const parts: THREE.BufferGeometry[] = [];
  if (kind === "bale") {
    parts.push(box(0xd9b24c, 0, h.y, 0, h.x * 2, h.y * 2, h.z * 2));
    for (const x of [-0.5, 0.5]) parts.push(box(0x9c5a2a, x, h.y, 0, 0.09, h.y * 2 + 0.05, h.z * 2 + 0.05));
    for (const y of [0.4, 0.8, 1.15]) parts.push(box(0xc09636, 0, y, 0, h.x * 2 + 0.03, 0.05, h.z * 2 + 0.03));
  } else if (kind === "wall") {
    let k = 0;
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 6; i++) {
        const w = (h.x * 2) / 6;
        const x = -h.x + w * (i + 0.5) + (row % 2 === 0 ? 0 : w * 0.18);
        const tone = [0x9b968a, 0x857f74, 0xaaa598][k++ % 3]!;
        parts.push(box(tone, x, 0.18 + row * 0.35, 0, w * 0.94, 0.33, h.z * 2 * (k % 2 === 0 ? 1 : 0.88)));
      }
    }
  } else if (kind === "crate") {
    parts.push(box(0x2f7a43, 0, h.y * 0.82, 0, h.x * 2, h.y * 1.64, h.z * 2));
    for (const y of [0.2, 0.75, 1.25]) parts.push(box(0xfff4dc, 0, y, 0, h.x * 2 + 0.04, 0.09, h.z * 2 + 0.04));
    for (let i = 0; i < 9; i++) {
      parts.push(part(new THREE.IcosahedronGeometry(0.26, 1), c(0xffffff), ((i % 3) - 1) * 0.48, h.y * 1.68, (Math.floor(i / 3) - 1) * 0.48));
    }
  } else {
    parts.push(part(new THREE.CylinderGeometry(0.07, 0.09, 1, 8), c(0x2b2b2b), 0, 0.5, 0));
    parts.push(part(new THREE.CylinderGeometry(0.24, 0.24, 0.6, 10), c(0xc83a2b), 0, 1, 0));
    parts.push(part(new THREE.SphereGeometry(0.13, 8, 6), c(0xffffff), 0, 1.36, 0));
  }
  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false)!;
  for (const p of parts) p.dispose();
  // Down past the sink, so a slope shows no gap under a downhill edge.
  merged.computeVertexNormals();
  return merged;
}

/** One route's mown band, laid on the ground: light and dark stripes across the line of play. */
function stripeGeometry(route: RunRoute, heightAt: (x: number, z: number) => number): THREE.BufferGeometry {
  const ux = (route.cupX - route.startX) / route.length;
  const uz = (route.cupZ - route.startZ) / route.length;
  const rows = Math.ceil((route.length + 12) / LAY_M);
  const cols = Math.ceil((STRIPE_HALF_M * 2) / LAY_M);
  const positions: number[] = [];
  const colours: number[] = [];
  const index: number[] = [];
  for (let r = 0; r <= rows; r++) {
    const along = -12 + r * LAY_M;
    // Each stripe owns its rows, so the edge between two is crisp.
    const light = Math.floor((along + 60) / STRIPE_M) % 2 === 0;
    for (let k = 0; k <= cols; k++) {
      const across = -STRIPE_HALF_M + (k / cols) * STRIPE_HALF_M * 2;
      const x = route.startX + ux * along - uz * across;
      const z = route.startZ + uz * along + ux * across;
      positions.push(x, heightAt(x, z) + 0.06, z);
      // Soft at the sides and the ends.
      const edge = Math.min(1, (STRIPE_HALF_M - Math.abs(across)) / 2.5, r / 3, (rows - r) / 3);
      const a = Math.max(0, edge) * (light ? 0.34 : 0.26);
      if (light) colours.push(0.72, 0.95, 0.3, a);
      else colours.push(0.05, 0.28, 0.06, a);
      if (r < rows && k < cols) {
        const i = r * (cols + 1) + k;
        index.push(i, i + 1, i + cols + 1, i + 1, i + cols + 2, i + cols + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colours, 4));
  g.setIndex(index);
  return g;
}

export function createRunCoverRender(
  cover: readonly CoverPiece[],
  routes: readonly RunRoute[],
  heightAt: (x: number, z: number) => number,
): RunCoverRender {
  const group = new THREE.Group();
  group.name = "run-cover";
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const instances: THREE.InstancedMesh[] = [];

  const solid = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  materials.push(solid);
  const matrix = new THREE.Matrix4();
  for (const kind of Object.keys(COVER_HALF) as CoverKind[]) {
    const pieces = cover.filter((p) => p.kind === kind);
    if (pieces.length === 0) continue;
    const geometry = coverGeometry(kind);
    geometries.push(geometry);
    const mesh = new THREE.InstancedMesh(geometry, solid, pieces.length);
    pieces.forEach((p, i) => mesh.setMatrixAt(i, matrix.makeRotationY(p.yaw).setPosition(p.x, p.y - 0.08, p.z)));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = `run-cover-${kind}`;
    instances.push(mesh);
    group.add(mesh);
  }

  const mown = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  materials.push(mown);
  const stripes = routes.map((route) => {
    const geometry = stripeGeometry(route, heightAt);
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, mown);
    mesh.name = "run-stripes";
    group.add(mesh);
    return mesh;
  });

  // The beacon: a shaft of light on the pin, the cup's own ring, and the line to shoot from outside.
  const glow = (colour: number, opacity: number): THREE.MeshBasicMaterial => {
    const m = new THREE.MeshBasicMaterial({
      color: colour,
      transparent: true,
      opacity,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    materials.push(m);
    return m;
  };
  const beacon = new THREE.Group();
  beacon.name = "run-beacon";
  beacon.visible = false;
  const shaftGeometry = new THREE.CylinderGeometry(CUP_RADIUS_M * 0.7, CUP_RADIUS_M, 26, 24, 1, true);
  shaftGeometry.translate(0, 13, 0);
  const shaft = new THREE.Mesh(shaftGeometry, glow(0xffd84a, 0.3));
  const cupGeometry = new THREE.RingGeometry(CUP_RADIUS_M * 0.8, CUP_RADIUS_M, 32);
  cupGeometry.rotateX(-Math.PI / 2);
  const lineGeometry = new THREE.RingGeometry(CUP_SHOT_MIN_M - 0.25, CUP_SHOT_MIN_M, 64);
  lineGeometry.rotateX(-Math.PI / 2);
  const cupRing = new THREE.Mesh(cupGeometry, glow(0xffd84a, 0.95));
  const line = new THREE.Mesh(lineGeometry, glow(0xffffff, 0.7));
  cupRing.position.y = line.position.y = 0.25;
  beacon.add(shaft, cupRing, line);
  geometries.push(shaftGeometry, cupGeometry, lineGeometry);
  group.add(beacon);

  return {
    group,
    update(hole, cupOpen, elapsed) {
      for (let i = 0; i < stripes.length; i++) stripes[i]!.visible = i === hole;
      beacon.visible = cupOpen;
      if (!cupOpen) return;
      const r = routes[hole]!;
      beacon.position.set(r.cupX, heightAt(r.cupX, r.cupZ), r.cupZ);
      const pulse = 1 + 0.12 * Math.sin(elapsed * 6);
      shaft.scale.set(pulse, 1, pulse);
    },
    dispose() {
      for (const mesh of instances) mesh.dispose();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
