import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Target Range's gophers on screen (spec 2026-11-30 §3): a dirt mound at every burrow, and a toy
 * gopher that springs out of it, ducks back down, and flips over when bonked. Render only: it reads
 * the sim's gopher state each frame and keeps its own springs, so the motion is smooth however the
 * ticks fall.
 *
 * Three instanced draws in all: the mounds, the brown gophers and the golden ones. A gopher's
 * instance in the colour it is not is scaled to nothing.
 */

/** What the renderer reads off the sim's `GopherField`, structurally (`src/sim/gophers.ts`). */
export interface GopherView {
  readonly burrows: readonly { readonly x: number; readonly y: number; readonly z: number }[];
  /** 0 hidden, 1 up, 2 bonked (`GopherPhase`). */
  readonly phase: ArrayLike<number>;
  /** Seconds in the current phase. */
  readonly age: ArrayLike<number>;
  readonly golden: ArrayLike<number>;
}

const UP = 1;
const BONKED = 2;

/** Metres below the burrow of a gopher's feet when it is down: all of it under the ground. */
const SUNK_M = 1.25;
/** Metres below the burrow of its feet at full pop: its haunches stay in the hole. */
const UP_M = 0.12;
/** The pop spring: stiff and under-damped, so it overshoots and wobbles once. */
const SPRING_K = 170;
const SPRING_DAMP = 11;
/** Metres a bonked gopher is thrown up before it drops back into the hole. */
const BONK_HOP_M = 1.1;
/** Seconds of the tumble (the sim's `BONK_S`). */
const BONK_S = 1.2;
/** The mound's scale: a little wider than the gopher, not a crater round it. */
const MOUND_SCALE = 1.05;
/** Overall scale: a toy, big enough to read from the chase camera at 30 m. */
const SCALE = 1.6;

const BROWN = new THREE.Color(0x9a6233);
const BROWN_DARK = new THREE.Color(0x6e4220);
const CREAM = new THREE.Color(0xf3dfb8);
const INK = new THREE.Color(0x161616);
const WHITE = new THREE.Color(0xffffff);
const PINK = new THREE.Color(0xe88a8a);
const GOLD = new THREE.Color(0xf2c032);
const GOLD_DARK = new THREE.Color(0xc98d12);
const GOLD_LIGHT = new THREE.Color(0xfff0a8);
const DIRT = new THREE.Color(0x7a5532);
const HOLE = new THREE.Color(0x24170c);

export interface GopherRender {
  readonly group: THREE.Group;
  update(view: GopherView, cameraX: number, cameraZ: number, elapsed: number, dt: number): void;
  dispose(): void;
}

function coloured(geometry: THREE.BufferGeometry, colour: THREE.Color): THREE.BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  const count = g.getAttribute("position").count;
  const c = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    c[i * 3] = colour.r;
    c[i * 3 + 1] = colour.g;
    c[i * 3 + 2] = colour.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  g.deleteAttribute("uv");
  return g;
}

export function part(geometry: THREE.BufferGeometry, colour: THREE.Color, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  geometry.scale(sx, sy, sz);
  geometry.translate(x, y, z);
  return coloured(geometry, colour);
}

/**
 * One gopher, facing +x, its feet at y 0 (the hole's mouth), about 0.75 m tall before `SCALE`.
 * Built from spheres and boxes, flat-shaded in the toy style. `wearing` is parts to add before it is
 * scaled (`part`'s output), which it takes and disposes.
 */
export function gopherGeometry(golden: boolean, wearing: readonly THREE.BufferGeometry[] = []): THREE.BufferGeometry {
  const fur = golden ? GOLD : BROWN;
  const furDark = golden ? GOLD_DARK : BROWN_DARK;
  const belly = golden ? GOLD_LIGHT : CREAM;
  const parts = [
    // Body and head: one tall egg and a round head.
    part(new THREE.SphereGeometry(0.26, 10, 8), fur, 0, 0.26, 0, 1, 1.25, 1),
    part(new THREE.SphereGeometry(0.2, 10, 8), fur, 0.02, 0.62, 0),
    part(new THREE.SphereGeometry(0.17, 8, 6), belly, 0.12, 0.25, 0, 0.7, 1.15, 1),
    // Muzzle, nose, teeth.
    part(new THREE.SphereGeometry(0.1, 8, 6), belly, 0.17, 0.57, 0, 1, 0.8, 1.1),
    part(new THREE.SphereGeometry(0.035, 6, 4), PINK, 0.27, 0.61, 0),
    part(new THREE.BoxGeometry(0.02, 0.07, 0.035), WHITE, 0.25, 0.49, 0.022),
    part(new THREE.BoxGeometry(0.02, 0.07, 0.035), WHITE, 0.25, 0.49, -0.022),
    // Eyes.
    // Eyes: on the face's surface, not inside the head (its radius is 0.2 about x 0.02, y 0.62).
    part(new THREE.SphereGeometry(0.045, 6, 4), INK, 0.19, 0.71, 0.085),
    part(new THREE.SphereGeometry(0.045, 6, 4), INK, 0.19, 0.71, -0.085),
    part(new THREE.SphereGeometry(0.014, 4, 3), WHITE, 0.23, 0.73, 0.075),
    part(new THREE.SphereGeometry(0.014, 4, 3), WHITE, 0.23, 0.73, -0.095),
    // Ears.
    part(new THREE.SphereGeometry(0.06, 6, 4), furDark, -0.02, 0.8, 0.14, 0.6, 1, 1),
    part(new THREE.SphereGeometry(0.06, 6, 4), furDark, -0.02, 0.8, -0.14, 0.6, 1, 1),
    // Paws, held up in front.
    part(new THREE.SphereGeometry(0.06, 6, 4), furDark, 0.2, 0.36, 0.11),
    part(new THREE.SphereGeometry(0.06, 6, 4), furDark, 0.2, 0.36, -0.11),
    ...wearing,
  ];
  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  merged.scale(SCALE, SCALE, SCALE);
  merged.computeVertexNormals();
  return merged;
}

/** A dirt mound with a dark hole in it, centred on the burrow, top at y ~0.12. */
export function moundGeometry(): THREE.BufferGeometry {
  const ring = part(new THREE.CylinderGeometry(0.55, 0.95, 0.16, 12, 1, true), DIRT, 0, 0.06, 0);
  const torus = new THREE.TorusGeometry(0.5, 0.09, 6, 12);
  torus.rotateX(Math.PI / 2);
  const lip = part(torus, DIRT, 0, 0.13, 0);
  const hole = part(new THREE.CircleGeometry(0.5, 12), HOLE, 0, 0, 0);
  hole.rotateX(-Math.PI / 2);
  hole.translate(0, 0.14, 0);
  const merged = mergeGeometries([ring, lip, hole], false)!;
  ring.dispose();
  lip.dispose();
  hole.dispose();
  merged.scale(MOUND_SCALE, MOUND_SCALE, MOUND_SCALE);
  merged.computeVertexNormals();
  return merged;
}

export function createGopherRender(burrows: GopherView["burrows"]): GopherRender {
  const group = new THREE.Group();
  group.name = "gophers";
  const n = burrows.length;
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

  const moundGeo = moundGeometry();
  const mounds = new THREE.InstancedMesh(moundGeo, material, Math.max(1, n));
  mounds.count = n;
  const m = new THREE.Matrix4();
  burrows.forEach((b, i) => mounds.setMatrixAt(i, m.makeTranslation(b.x, b.y - 0.02, b.z)));
  mounds.instanceMatrix.needsUpdate = true;
  mounds.receiveShadow = true;
  mounds.name = "gopher-mounds";
  group.add(mounds);

  const brownGeo = gopherGeometry(false);
  const goldGeo = gopherGeometry(true);
  const brown = new THREE.InstancedMesh(brownGeo, material, Math.max(1, n));
  const gold = new THREE.InstancedMesh(goldGeo, material, Math.max(1, n));
  for (const mesh of [brown, gold]) {
    mesh.count = n;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true;
    // Instances move every frame across the whole arena; stale bounds would cull them.
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  brown.name = "gophers-brown";
  gold.name = "gophers-golden";

  // Per burrow: the spring's height (0 down, 1 up) and its velocity, and the last phase seen.
  const height = new Float32Array(n);
  const velocity = new Float32Array(n);
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, "YXZ");
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  return {
    group,
    update(view, cameraX, cameraZ, elapsed, dt) {
      const step = Math.min(dt, 1 / 30);
      for (let i = 0; i < n; i++) {
        const b = burrows[i]!;
        const phase = view.phase[i]!;
        const target = phase === UP ? 1 : 0;
        // Spring toward the target; a bonk is drawn by its own curve below, not the spring.
        if (phase !== BONKED) {
          const a = SPRING_K * (target - height[i]!) - SPRING_DAMP * velocity[i]!;
          velocity[i]! += a * step;
          height[i]! += velocity[i]! * step;
        }
        const golden = view.golden[i] === 1;
        const show = phase === BONKED || height[i]! > 0.02;
        const live = golden ? gold : brown;
        const other = golden ? brown : gold;
        other.setMatrixAt(i, hidden);
        if (!show) {
          live.setMatrixAt(i, hidden);
          continue;
        }
        // Face the camera, with a little look-about while up.
        const facing = Math.atan2(-(cameraZ - b.z), cameraX - b.x);
        const wiggle = Math.sin(elapsed * 6 + i * 1.7) * 0.18;
        let y = b.y - SUNK_M + height[i]! * (SUNK_M - UP_M);
        let pitch = 0;
        let spin = 0;
        if (phase === BONKED) {
          // Thrown up and over backwards, spinning, then down the hole.
          const t = Math.min(1, view.age[i]! / BONK_S);
          const hop = 4 * t * (1 - t);
          y = b.y + BONK_HOP_M * hop - 1.2 * t * t;
          pitch = -t * Math.PI * 1.6;
          spin = t * Math.PI * 3;
          height[i] = 0;
          velocity[i] = 0;
        }
        euler.set(pitch, facing + (phase === BONKED ? spin : wiggle), Math.sin(elapsed * 9 + i) * 0.05 * height[i]!);
        quaternion.setFromEuler(euler);
        position.set(b.x, y, b.z);
        // A squash on the way up and a stretch at the top: the toy's life.
        const squash = 1 + Math.max(-0.25, Math.min(0.25, velocity[i]! * 0.02));
        scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
        live.setMatrixAt(i, m.compose(position, quaternion, scale));
      }
      brown.instanceMatrix.needsUpdate = true;
      gold.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      moundGeo.dispose();
      brownGeo.dispose();
      goldGeo.dispose();
      material.dispose();
      mounds.dispose();
      brown.dispose();
      gold.dispose();
      group.clear();
    },
  };
}
