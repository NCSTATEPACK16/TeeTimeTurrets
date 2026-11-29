import * as THREE from "three";
import { fxRandom } from "./fxRandom";

/**
 * Stage 3.5b's ambient life: birds wheeling over the arena and pollen drifting through the
 * sunlight near the camera. Render only: the sim never sees either, nothing collides with them, and
 * they are seeded (`fxRandom`) so two captures of one moment match.
 *
 * Both are animated entirely in the vertex shader from a time uniform, so a frame costs two uniform
 * writes and no CPU work per bird or mote:
 * - **Birds** fly circles round anchors over the arena (the capture flags and the clubhouse), a
 *   small flock to each, with a slow drift of the circle's centre, a flap, a bob and a bank into the
 *   turn. One instanced draw. Dark silhouettes, as birds read against a bright sky.
 * - **Pollen** is a box of points that wraps round the camera, so wherever the player drives the air
 *   near them has a little floating fluff catching the light. One draw, additive, no depth write.
 */

export interface AmbientLife {
  readonly group: THREE.Group;
  /** `elapsed` in seconds; the camera's world position; the drawing buffer's height in pixels. */
  update(elapsed: number, camera: THREE.Vector3, viewportHeightPx: number): void;
  /**
   * A blast at (`x`, `z`): every flock circling within `STARTLE_RANGE_M` scatters, wheeling wider
   * and higher for a few seconds before it settles back to its circle. Returns how many flocks did.
   */
  startle(x: number, z: number): number;
  dispose(): void;
}

/** Metres from a flock's anchor within which a blast scatters it. */
export const STARTLE_RANGE_M = 140;

export interface AmbientLifeOptions {
  /** Points the flocks circle over. */
  readonly anchors: readonly { readonly x: number; readonly z: number }[];
  readonly heightAt: (x: number, z: number) => number;
  readonly seed: number;
  /** 0 draws nothing; 1 is the full count. */
  readonly amount: number;
}

/** Birds per flock, and flocks at most (one per anchor). */
export const BIRDS_PER_FLOCK = 6;
const MAX_FLOCKS = 4;
/** Motes at `amount` 1. */
export const POLLEN_COUNT = 260;
/** Metres: the box of air round the camera the pollen fills. */
const POLLEN_BOX = new THREE.Vector3(44, 12, 44);

const BIRD_COLOUR = 0x2c3338;
const POLLEN_COLOUR = 0xfff1c8;

export function createAmbientLife(options: AmbientLifeOptions): AmbientLife {
  const group = new THREE.Group();
  group.name = "ambient-life";
  const amount = Math.max(0, Math.min(1, options.amount));
  const birds = amount > 0 ? createBirds(options) : null;
  const pollen = amount > 0 ? createPollen(options.seed, Math.round(POLLEN_COUNT * amount)) : null;
  if (birds) group.add(birds.mesh);
  if (pollen) group.add(pollen.points);

  let now = 0;
  return {
    group,
    update(elapsed, camera, viewportHeightPx) {
      now = elapsed;
      if (birds) birds.time.value = elapsed;
      if (pollen) {
        pollen.time.value = elapsed;
        pollen.camera.value.copy(camera);
        pollen.viewport.value = viewportHeightPx;
      }
    },
    startle(x, z) {
      if (!birds) return 0;
      let scattered = 0;
      for (let f = 0; f < birds.anchors.length; f++) {
        const a = birds.anchors[f]!;
        if (Math.hypot(a.x - x, a.z - z) > STARTLE_RANGE_M) continue;
        // A flock already scattering is not restarted, or a firefight would pin it in the air.
        if (now - birds.startle.value[f]! < STARTLE_S * 0.6) continue;
        birds.startle.value[f] = now;
        scattered++;
      }
      return scattered;
    },
    dispose() {
      if (birds) {
        birds.mesh.geometry.dispose();
        (birds.mesh.material as THREE.Material).dispose();
      }
      if (pollen) {
        pollen.points.geometry.dispose();
        (pollen.points.material as THREE.Material).dispose();
      }
      group.clear();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Birds

/**
 * One bird, local frame: +x forward, +z the left wing, y up, about 1.6 m tip to tip. `aWing` is 0 on
 * the body and the wing roots and ±1 at the tips, so the flap moves only the outer wing.
 */
export function birdGeometry(): { position: Float32Array; wing: Float32Array } {
  // prettier-ignore
  const tris = [
    // body: a thin diamond, two triangles
    [0.5, 0, 0, 0], [-0.1, 0.06, 0.08, 0], [-0.45, 0, 0, 0],
    [0.5, 0, 0, 0], [-0.45, 0, 0, 0], [-0.1, 0.06, -0.08, 0],
    // left wing
    [0.18, 0, 0.04, 0], [-0.12, 0, 0.04, 0], [-0.2, 0, 0.8, 1],
    // right wing
    [0.18, 0, -0.04, 0], [-0.2, 0, -0.8, -1], [-0.12, 0, -0.04, 0],
    // tail
    [-0.35, 0, 0, 0], [-0.62, 0, 0.14, 0], [-0.62, 0, -0.14, 0],
  ];
  const position = new Float32Array(tris.length * 3);
  const wing = new Float32Array(tris.length);
  tris.forEach(([x, y, z, w], i) => {
    position[i * 3] = x!;
    position[i * 3 + 1] = y!;
    position[i * 3 + 2] = z!;
    wing[i] = w!;
  });
  return { position, wing };
}

/** Seconds a scattered flock takes to settle back to its circle. */
const STARTLE_S = 7;

interface Birds {
  mesh: THREE.Mesh;
  time: { value: number };
  /** When each flock was last startled, in `time`'s seconds; far in the past when never. */
  startle: { value: number[] };
  anchors: readonly { readonly x: number; readonly z: number }[];
}

function createBirds(options: AmbientLifeOptions): Birds | null {
  const anchors = options.anchors.slice(0, MAX_FLOCKS);
  if (anchors.length === 0) return null;
  const random = fxRandom(options.seed, 41);
  const count = anchors.length * BIRDS_PER_FLOCK;

  const shape = birdGeometry();
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(shape.position, 3));
  geometry.setAttribute("aWing", new THREE.BufferAttribute(shape.wing, 1));
  // Per bird: the circle (centre x, centre z, radius, height) and its motion (start angle, angular
  // speed with the sign giving the direction, flap phase, flap rate).
  const orbit = new Float32Array(count * 4);
  const motion = new Float32Array(count * 4);
  const flock = new Float32Array(count);
  let i = 0;
  for (let f = 0; f < anchors.length; f++) {
    const anchor = anchors[f]!;
    // A flock shares a circle's centre and direction; each bird has its own lane and place in it.
    const dir = random() < 0.5 ? -1 : 1;
    const baseRadius = 26 + random() * 24;
    const baseHeight = options.heightAt(anchor.x, anchor.z) + 26 + random() * 14;
    const baseAngle = random() * Math.PI * 2;
    const speed = 7 + random() * 3;
    for (let b = 0; b < BIRDS_PER_FLOCK; b++, i++) {
      const radius = baseRadius + (random() - 0.5) * 10;
      orbit[i * 4] = anchor.x + (random() - 0.5) * 8;
      orbit[i * 4 + 1] = anchor.z + (random() - 0.5) * 8;
      orbit[i * 4 + 2] = radius;
      orbit[i * 4 + 3] = baseHeight + (random() - 0.5) * 5;
      motion[i * 4] = baseAngle + b * 0.12 + random() * 0.08;
      motion[i * 4 + 1] = (dir * speed) / radius;
      motion[i * 4 + 2] = random() * Math.PI * 2;
      motion[i * 4 + 3] = 7 + random() * 3;
      flock[i] = f;
    }
  }
  geometry.setAttribute("aOrbit", new THREE.InstancedBufferAttribute(orbit, 4));
  geometry.setAttribute("aMotion", new THREE.InstancedBufferAttribute(motion, 4));
  geometry.setAttribute("aFlock", new THREE.InstancedBufferAttribute(flock, 1));
  geometry.instanceCount = count;

  const time = { value: 0 };
  const startle = { value: Array.from({ length: MAX_FLOCKS }, () => -1e4) };
  const material = new THREE.MeshBasicMaterial({ color: BIRD_COLOUR, side: THREE.DoubleSide, fog: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBirdTime = time;
    shader.uniforms.uStartle = startle;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uBirdTime;
uniform float uStartle[${MAX_FLOCKS}];
attribute float aFlock;
attribute float aWing;
attribute vec4 aOrbit;
attribute vec4 aMotion;`,
      )
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = vec3(position);
{
  // Flap: the tips rise and fall; the glide every few seconds holds them level.
  // Startled: up and out at once, settling back over STARTLE_S. Each bird by its own amount.
  float since = uBirdTime - uStartle[int(aFlock + 0.5)];
  float scare = since < 0.0 ? 0.0 : smoothstep(0.0, 0.5, since) * (1.0 - smoothstep(2.0, ${STARTLE_S.toFixed(1)}, since));
  scare *= 0.6 + 0.4 * fract(aMotion.z * 7.31);
  float glide = smoothstep(0.2, 0.6, sin(uBirdTime * 0.45 + aMotion.z)) * (1.0 - scare);
  transformed.y += sin(uBirdTime * aMotion.w + aMotion.z) * (0.55 + 0.35 * scare) * abs(aWing) * (1.0 - glide);
  float ang = aMotion.x + uBirdTime * aMotion.y;
  float dir = sign(aMotion.y);
  vec2 fwd = vec2(-sin(ang), cos(ang)) * dir;
  vec2 side = vec2(-fwd.y, fwd.x);
  vec3 local = transformed * 1.5;
  vec3 turned = vec3(local.x * fwd.x - local.z * side.x, local.y, local.x * fwd.y - local.z * side.y);
  // Bank: the inside wing dips.
  turned.y += local.z * 0.3 * dir;
  // The circle's centre wanders, and the bird bobs on it.
  vec2 drift = vec2(sin(uBirdTime * 0.031 + aOrbit.x), cos(uBirdTime * 0.027 + aOrbit.y)) * 22.0;
  float bob = sin(uBirdTime * 0.8 + aMotion.z) * 1.2;
  float radius = aOrbit.z * (1.0 + 1.6 * scare);
  transformed = vec3(aOrbit.x + drift.x + cos(ang) * radius, aOrbit.w + bob + 22.0 * scare, aOrbit.y + drift.y + sin(ang) * radius) + turned;
}`,
      );
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "birds";
  // The vertex shader places every bird, so the geometry's own bounds mean nothing.
  mesh.frustumCulled = false;
  return { mesh, time, startle, anchors };
}

// ---------------------------------------------------------------------------------------------
// Pollen

interface Pollen {
  points: THREE.Points;
  time: { value: number };
  camera: { value: THREE.Vector3 };
  viewport: { value: number };
}

function createPollen(seed: number, count: number): Pollen | null {
  if (count <= 0) return null;
  const random = fxRandom(seed, 42);
  const base = new Float32Array(count * 3);
  const drift = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    base[i * 3] = random();
    base[i * 3 + 1] = random();
    base[i * 3 + 2] = random();
    // A slow drift down-wind and a wobble of its own.
    drift[i * 4] = 0.006 + random() * 0.01;
    drift[i * 4 + 1] = (random() - 0.5) * 0.004;
    drift[i * 4 + 2] = random() * Math.PI * 2;
    drift[i * 4 + 3] = 0.05 + random() * 0.07;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(base, 3));
  geometry.setAttribute("aDrift", new THREE.BufferAttribute(drift, 4));

  const time = { value: 0 };
  const camera = { value: new THREE.Vector3() };
  const viewport = { value: 720 };
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: time,
      uCamera: camera,
      uViewport: viewport,
      uBox: { value: POLLEN_BOX.clone() },
      uColour: { value: new THREE.Color(POLLEN_COLOUR) },
    },
    vertexShader: `
uniform float uTime;
uniform vec3 uCamera;
uniform float uViewport;
uniform vec3 uBox;
attribute vec4 aDrift;
varying float vFade;
void main() {
  // Each mote's place in a box that wraps round the camera: fract keeps it in [0, 1).
  vec3 p = position;
  p.x += uTime * aDrift.x;
  p.z += uTime * aDrift.y;
  p.y += sin(uTime * aDrift.w * 6.2831 + aDrift.z) * 0.03 - uTime * 0.002;
  vec3 cell = fract(p - uCamera / uBox);
  vec3 world = uCamera + (cell - 0.5) * uBox;
  world.y -= 2.0;
  // Fade in from the box's edges, so a mote wrapping round never pops.
  vec3 edge = min(cell, 1.0 - cell);
  vFade = smoothstep(0.0, 0.12, min(min(edge.x, edge.z), edge.y));
  vec4 mv = viewMatrix * vec4(world, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(0.09 * uViewport / max(0.5, -mv.z), 1.0, 9.0);
  // Twinkle: some catch the light more than others, and it moves.
  vFade *= 0.55 + 0.45 * sin(uTime * 1.7 + aDrift.z * 3.0);
}`,
    fragmentShader: `
uniform vec3 uColour;
varying float vFade;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.1, length(c)) * vFade * 0.8;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColour * a, a);
}`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.name = "pollen";
  points.frustumCulled = false;
  return { points, time, camera, viewport };
}
