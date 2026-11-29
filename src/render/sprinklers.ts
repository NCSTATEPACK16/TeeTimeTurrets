import * as THREE from "three";
import { fxRandom } from "./fxRandom";

/**
 * Stage 3.5b's fairway sprinklers: impact sprinklers on the greens' aprons, each sweeping a fan of
 * water back and forth, tick-tick-tick. Render only and seeded, like `ambientLife.ts`.
 *
 * The water is all vertex shader. Each droplet is a point with a fixed slot in its sprinkler's
 * stream; from the time uniform it works out when it left the nozzle, which way the head was
 * pointing then, and where its parabola has taken it since. One draw for every sprinkler's water,
 * plus one instanced draw for the little brass heads.
 */

export interface Sprinklers {
  readonly group: THREE.Group;
  update(elapsed: number, viewportHeightPx: number): void;
  dispose(): void;
}

export interface SprinklerOptions {
  /** Greens to water: sprinklers stand round each, outside its capture ring. */
  readonly greens: readonly { readonly x: number; readonly z: number }[];
  readonly heightAt: (x: number, z: number) => number;
  readonly seed: number;
  /** 0 draws nothing; 1 the full count. */
  readonly amount: number;
}

/** Sprinklers per green at `amount` 1. */
export const SPRINKLERS_PER_GREEN = 2;
/** Droplets in flight per sprinkler. */
export const DROPLETS = 180;
/** Metres from a green's centre: past the 12 m capture ring, on the apron. */
const RING_M = 17;
/** Droplet launch speed (m/s) and elevation: a throw of about 9 m. */
const LAUNCH_SPEED = 9.5;
const LAUNCH_ELEVATION = 0.5;
const GRAVITY = 9.8;
/** Seconds a droplet flies before it is recycled: about the time to land from the nozzle. */
const FLIGHT_S = 1.05;
/** The head's sweep: half-angle, and seconds for one pass. */
const SWEEP_HALF = Math.PI * 0.42;
const SWEEP_S = 9;

export function createSprinklers(options: SprinklerOptions): Sprinklers {
  const group = new THREE.Group();
  group.name = "sprinklers";
  const perGreen = Math.round(SPRINKLERS_PER_GREEN * Math.max(0, Math.min(1, options.amount)));
  const random = fxRandom(options.seed, 43);
  const heads: { x: number; y: number; z: number; facing: number }[] = [];
  for (const green of options.greens) {
    const start = random() * Math.PI * 2;
    for (let k = 0; k < perGreen; k++) {
      const a = start + (k * Math.PI * 2) / Math.max(1, perGreen);
      const x = green.x + Math.cos(a) * RING_M;
      const z = green.z + Math.sin(a) * RING_M;
      // Each faces the green, so its fan waters the putting surface and not the rough.
      heads.push({ x, y: options.heightAt(x, z), z, facing: Math.atan2(green.z - z, green.x - x) });
    }
  }
  const time = { value: 0 };
  const viewport = { value: 720 };
  if (heads.length === 0) {
    return { group, update() {}, dispose() {} };
  }

  // The heads: a short brass riser each.
  const headGeometry = new THREE.CylinderGeometry(0.05, 0.07, 0.3, 8);
  headGeometry.translate(0, 0.15, 0);
  const headMaterial = new THREE.MeshStandardMaterial({ color: 0xb08a3e, metalness: 0.4, roughness: 0.5 });
  const headMesh = new THREE.InstancedMesh(headGeometry, headMaterial, heads.length);
  const m = new THREE.Matrix4();
  heads.forEach((h, i) => headMesh.setMatrixAt(i, m.makeTranslation(h.x, h.y, h.z)));
  headMesh.instanceMatrix.needsUpdate = true;
  headMesh.name = "sprinkler-heads";
  group.add(headMesh);

  // The water: one point per droplet slot. `aHead` is its sprinkler (x, y, z, facing); `aSlot` is
  // its place in the stream (0..1) and a per-sprinkler phase.
  const count = heads.length * DROPLETS;
  const headAttr = new Float32Array(count * 4);
  const slotAttr = new Float32Array(count * 2);
  const position = new Float32Array(count * 3);
  for (let i = 0; i < heads.length; i++) {
    const h = heads[i]!;
    const phase = random() * SWEEP_S;
    for (let d = 0; d < DROPLETS; d++) {
      const j = i * DROPLETS + d;
      headAttr.set([h.x, h.y + 0.3, h.z, h.facing], j * 4);
      slotAttr[j * 2] = (d + random() * 0.5) / DROPLETS;
      slotAttr[j * 2 + 1] = phase;
      position.set([h.x, h.y, h.z], j * 3);
    }
  }
  const waterGeometry = new THREE.BufferGeometry();
  waterGeometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  waterGeometry.setAttribute("aHead", new THREE.BufferAttribute(headAttr, 4));
  waterGeometry.setAttribute("aSlot", new THREE.BufferAttribute(slotAttr, 2));
  const waterMaterial = new THREE.ShaderMaterial({
    uniforms: { uTime: time, uViewport: viewport },
    vertexShader: `
uniform float uTime;
uniform float uViewport;
attribute vec4 aHead;
attribute vec2 aSlot;
varying float vAlpha;
const float FLIGHT = ${FLIGHT_S.toFixed(3)};
const float SPEED = ${LAUNCH_SPEED.toFixed(3)};
const float ELEV = ${LAUNCH_ELEVATION.toFixed(3)};
const float G = ${GRAVITY.toFixed(3)};
const float SWEEP_HALF = ${SWEEP_HALF.toFixed(4)};
const float SWEEP_S = ${SWEEP_S.toFixed(3)};
void main() {
  // How long this droplet has been flying, and when it left.
  float age = fract(uTime / FLIGHT + aSlot.x) * FLIGHT;
  float born = uTime - age + aSlot.y;
  // The head ticks across its arc and back: a triangle wave, stepped so it jerks like the real
  // thing rather than gliding.
  float sweep = abs(fract(born / SWEEP_S) * 2.0 - 1.0) * 2.0 - 1.0;
  sweep = floor(sweep * 24.0 + 0.5) / 24.0;
  float yaw = aHead.w + sweep * SWEEP_HALF;
  // Each droplet its own speed, so the stream breaks into spray toward the end.
  float speed = SPEED * (0.55 + 0.45 * fract(aSlot.x * 97.13));
  vec3 p = aHead.xyz;
  p.x += cos(yaw) * cos(ELEV) * speed * age;
  p.z += sin(yaw) * cos(ELEV) * speed * age;
  p.y += sin(ELEV) * speed * age - 0.5 * G * age * age;
  p.y = max(p.y, aHead.y - 0.25);
  vAlpha = (1.0 - smoothstep(0.75, 1.0, age / FLIGHT)) * 0.95;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(0.1 * uViewport / max(0.5, -mv.z), 1.0, 6.0);
}`,
    fragmentShader: `
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.15, length(c)) * vAlpha;
  if (a < 0.02) discard;
  gl_FragColor = vec4(vec3(0.86, 0.94, 1.0) * a, a);
}`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const water = new THREE.Points(waterGeometry, waterMaterial);
  water.name = "sprinkler-water";
  water.frustumCulled = false;
  group.add(water);

  return {
    group,
    update(elapsed, viewportHeightPx) {
      time.value = elapsed;
      viewport.value = viewportHeightPx;
    },
    dispose() {
      headGeometry.dispose();
      headMaterial.dispose();
      headMesh.dispose();
      waterGeometry.dispose();
      waterMaterial.dispose();
      group.clear();
    },
  };
}
