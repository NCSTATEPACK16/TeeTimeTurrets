import * as THREE from "three";
import { gopherGeometry, moundGeometry, part } from "./gophers";
import { BONKED_S, CritterKind, CritterState, RISE_S } from "../sim/run/critters";
import type { CritterField } from "../sim/run/critters";
import { BossState } from "../sim/run/boss";
import type { Boss } from "../sim/run/boss";
import { BOSS, LOB_RADIUS_M } from "../sim/run/runConfig";

/**
 * The run's gophers, their boss, the balls they throw and the rings that say where those land. The
 * job is read off the hat: a red headband runs, a yellow hard hat digs, a blue cap throws. Render
 * only: it reads the sim's arrays each frame and draws between the last two ticks.
 *
 * One instanced draw per kind, whatever the crowd.
 */

/** Bigger than Target Range's: these have to read while they are coming at you. */
const SIZE = 1.35;
const BOSS_SIZE = 4.6;
/** Metres a gopher is sunk when it is all the way down its hole. */
const SUNK_M = 2.1;
const DANGER = 0xff3b2a;
const STARS = 4;

export interface RunCritterRender {
  readonly group: THREE.Group;
  /** Called where a thrown ball comes down, for the dirt. */
  onLand: ((x: number, y: number, z: number) => void) | null;
  /** `alpha` is how far the frame is between the last tick and the one before. */
  update(field: CritterField, boss: Boss, heightAt: (x: number, z: number) => number, elapsed: number, alpha: number): void;
  dispose(): void;
}

function hats(): THREE.BufferGeometry[][] {
  const RED = new THREE.Color(0xd8302a);
  const YELLOW = new THREE.Color(0xf7c21a);
  const BLUE = new THREE.Color(0x2467d6);
  const WHITE = new THREE.Color(0xffffff);
  const GOLD = new THREE.Color(0xffc928);
  const band = new THREE.CylinderGeometry(0.205, 0.215, 0.075, 12, 1);
  const knot = new THREE.BoxGeometry(0.16, 0.05, 0.05);
  const dome = (): THREE.BufferGeometry => new THREE.SphereGeometry(0.235, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  return [
    [part(band, RED, 0.02, 0.765, 0), part(knot, RED, -0.24, 0.75, 0.05), part(new THREE.BoxGeometry(0.16, 0.05, 0.05), RED, -0.24, 0.71, -0.04)],
    [part(dome(), YELLOW, 0.01, 0.7, 0, 1, 0.95, 1), part(new THREE.CylinderGeometry(0.29, 0.29, 0.03, 14), YELLOW, 0.04, 0.71, 0)],
    [
      part(dome(), BLUE, 0.0, 0.7, 0, 1, 0.8, 1),
      part(new THREE.BoxGeometry(0.2, 0.025, 0.26), BLUE, 0.27, 0.73, 0),
      // A ball in hand, up by its ear.
      part(new THREE.SphereGeometry(0.085, 8, 6), WHITE, 0.12, 0.62, 0.32),
      part(new THREE.SphereGeometry(0.06, 6, 4), new THREE.Color(0x6e4220), 0.1, 0.52, 0.28, 1, 1.6, 1),
    ],
    // The boss: a crown.
    [
      part(new THREE.CylinderGeometry(0.19, 0.17, 0.09, 10, 1), GOLD, 0.01, 0.85, 0),
      ...[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2;
        return part(new THREE.ConeGeometry(0.045, 0.13, 4), GOLD, 0.01 + Math.cos(a) * 0.15, 0.95, Math.sin(a) * 0.15);
      }),
    ],
  ];
}

export function createRunCritterRender(capacity: number, lobs: number): RunCritterRender {
  const group = new THREE.Group();
  group.name = "run-critters";
  const wearing = hats();
  const fur = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const bossFur = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [fur, bossFur];
  const instanced = (geometry: THREE.BufferGeometry, material: THREE.Material, count: number, name: string): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.name = name;
    geometries.push(geometry);
    group.add(mesh);
    return mesh;
  };
  const kinds = [CritterKind.Runner, CritterKind.Digger, CritterKind.Thrower].map((kind) => {
    const mesh = instanced(gopherGeometry(false, wearing[kind]!), fur, capacity, `run-gophers-${kind}`);
    mesh.castShadow = true;
    return mesh;
  });
  const mounds = instanced(moundGeometry(), fur, capacity, "run-mounds");

  const bossGeometry = gopherGeometry(false, wearing[3]!);
  geometries.push(bossGeometry);
  const bossMesh = new THREE.Mesh(bossGeometry, bossFur);
  bossMesh.name = "run-boss";
  bossMesh.castShadow = true;
  bossMesh.visible = false;
  bossMesh.rotation.order = "YXZ";
  group.add(bossMesh);
  const starMaterial = new THREE.MeshBasicMaterial({ color: 0xffe14a });
  materials.push(starMaterial);
  const stars = instanced(new THREE.OctahedronGeometry(0.42), starMaterial, STARS, "run-stars");

  const ballMaterial = new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x883322 });
  materials.push(ballMaterial);
  const balls = instanced(new THREE.IcosahedronGeometry(0.34, 1), ballMaterial, lobs, "run-lobs");

  const danger = (opacity: number): THREE.MeshBasicMaterial => {
    const m = new THREE.MeshBasicMaterial({
      color: DANGER,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    materials.push(m);
    return m;
  };
  const ringGeometry = new THREE.RingGeometry(0.88, 1, 40);
  ringGeometry.rotateX(-Math.PI / 2);
  const discGeometry = new THREE.CircleGeometry(1, 40);
  discGeometry.rotateX(-Math.PI / 2);
  const rings = instanced(ringGeometry, danger(0.95), lobs, "run-rings");
  const discs = instanced(discGeometry, danger(0.38), lobs, "run-discs");

  // The slam's ring is wide enough to cross a slope, so it is laid on the ground point by point.
  const slamRing = laidDisc(0.94);
  const slamFill = laidDisc(0);
  geometries.push(slamRing.geometry, slamFill.geometry);
  const slamMeshes = [
    new THREE.Mesh(slamRing.geometry, danger(0.95)),
    new THREE.Mesh(slamFill.geometry, danger(0.38)),
  ];
  for (const mesh of slamMeshes) {
    mesh.name = "run-slam";
    mesh.frustumCulled = false;
    mesh.visible = false;
    group.add(mesh);
  }

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const euler = new THREE.Euler(0, 0, 0, "YZX");
  const level = new THREE.Quaternion();
  const counts = [0, 0, 0];
  const inAir = new Uint8Array(lobs);

  const ringAt = (n: number, x: number, y: number, z: number, radius: number, fill: number): void => {
    position.set(x, y + 0.2, z);
    rings.setMatrixAt(n, matrix.compose(position, level, scale.setScalar(radius)));
    discs.setMatrixAt(n, matrix.compose(position, level, scale.setScalar(Math.max(0.01, radius * fill))));
  };

  return {
    group,
    onLand: null,
    update(field, boss, heightAt, elapsed, alpha) {
      counts.fill(0);
      let moundCount = 0;
      for (let i = 0; i < capacity; i++) {
        const state = field.state[i]!;
        if (state === CritterState.None) continue;
        const kind = field.kind[i]!;
        const x = field.prevX[i]! + (field.x[i]! - field.prevX[i]!) * alpha;
        const z = field.prevZ[i]! + (field.z[i]! - field.prevZ[i]!) * alpha;
        const ground = heightAt(x, z);
        const age = field.age[i]!;
        const digging = kind === CritterKind.Digger;
        if (state === CritterState.Rise || (digging && state !== CritterState.Bonked)) {
          // The mound heaves as it travels.
          const heave = state === CritterState.Move ? 1.15 + 0.15 * Math.sin(elapsed * 14 + i) : 1;
          position.set(x, ground, z);
          mounds.setMatrixAt(moundCount++, matrix.compose(position, level, scale.set(heave, heave * 1.6, heave)));
          if (digging && state === CritterState.Move) continue;
        }
        let y = ground;
        let lean = 0;
        let size = SIZE;
        let squash = 1;
        let yaw = -field.facing[i]!;
        if (state === CritterState.Rise) y -= SUNK_M * (1 - Math.min(1, age / RISE_S)) ** 2;
        else if (state === CritterState.Bonked) {
          const t = Math.min(1, age / BONKED_S);
          y += 3.2 * 4 * t * (1 - t) * 0.6;
          lean = t * Math.PI * 2.4;
          yaw += t * 9;
          size *= 1 - t * t;
        } else if (digging) {
          y -= 0.35 + (state === CritterState.Windup ? SUNK_M * Math.max(0, 1 - age / 0.2) : 0);
          lean = state === CritterState.Windup ? 0.5 * Math.min(1, age / 0.8) : -0.6 * Math.max(0, 1 - age / 0.3);
        } else if (state === CritterState.Windup) {
          lean = 0.45 * Math.min(1, age / 0.6);
          squash = 0.92;
        } else if (state === CritterState.Recover) {
          lean = 0.5 * Math.sin(age * 16) * Math.max(0, 1 - age);
        } else {
          // Bounding along, leaning into it.
          const pace = kind === CritterKind.Runner ? 13 : 8;
          const bound = Math.abs(Math.sin(elapsed * pace * 0.5 + i));
          y += bound * (kind === CritterKind.Runner ? 0.5 : 0.22);
          squash = 0.92 + bound * 0.16;
          lean = kind === CritterKind.Runner ? -0.28 : 0;
        }
        euler.set(0, yaw, lean);
        quaternion.setFromEuler(euler);
        position.set(x, y, z);
        kinds[kind]!.setMatrixAt(counts[kind]!++, matrix.compose(position, quaternion, scale.set(size, size * squash, size)));
      }
      for (let k = 0; k < kinds.length; k++) commit(kinds[k]!, counts[k]!);
      commit(mounds, moundCount);

      let ringCount = 0;
      let ballCount = 0;
      for (let i = 0; i < lobs; i++) {
        const k = i * 3;
        if (field.lobActive[i] === 0) {
          if (inAir[i] === 1) this.onLand?.(field.lobTo[k]!, field.lobTo[k + 1]!, field.lobTo[k + 2]!);
          inAir[i] = 0;
          continue;
        }
        inAir[i] = 1;
        const t = Math.min(1, field.lobAge[i]! / field.lobFor[i]!);
        const rise = 2 + field.lobFor[i]! * 3;
        const at = (n: number): number => field.lobFrom[k + n]! + (field.lobTo[k + n]! - field.lobFrom[k + n]!) * t;
        position.set(at(0), at(1) + rise * 4 * t * (1 - t), at(2));
        balls.setMatrixAt(ballCount++, matrix.compose(position, level, scale.setScalar(1)));
        ringAt(ringCount++, field.lobTo[k]!, field.lobTo[k + 1]!, field.lobTo[k + 2]!, LOB_RADIUS_M, t);
      }
      const slam = boss.slam01;
      for (const mesh of slamMeshes) mesh.visible = slam >= 0;
      if (slam >= 0) {
        slamRing.lay(boss.slamX, boss.slamZ, BOSS.slamRadiusM, heightAt);
        slamFill.lay(boss.slamX, boss.slamZ, BOSS.slamRadiusM * slam, heightAt);
      }
      commit(balls, ballCount);
      commit(rings, ringCount);
      commit(discs, ringCount);
      drawBoss(boss, elapsed, alpha);
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      group.traverse((o) => {
        if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      });
    },
  };

  function drawBoss(boss: Boss, elapsed: number, alpha: number): void {
    bossMesh.visible = boss.state !== BossState.Out;
    if (!bossMesh.visible) return commit(stars, 0);
    const x = boss.prevX + (boss.x - boss.prevX) * alpha;
    const y = boss.prevY + (boss.y - boss.prevY) * alpha;
    const z = boss.prevZ + (boss.z - boss.prevZ) * alpha;
    let tall = 1;
    let lean = 0;
    let roll = 0;
    if (boss.state === BossState.Walk) roll = 0.09 * Math.sin(elapsed * 6);
    else if (boss.state === BossState.Crouch) tall = 1 - 0.32 * Math.min(1, boss.age / BOSS.crouchS);
    else if (boss.state === BossState.Air) tall = 1.12;
    else if (boss.state === BossState.Dazed) {
      tall = 0.86 + 0.14 * Math.min(1, boss.age / 0.3);
      roll = 0.2 * Math.sin(elapsed * 5);
    } else if (boss.state === BossState.Barrage) lean = 0.16 * Math.sin(elapsed * 22);
    else if (boss.state === BossState.Call) tall = 1 + 0.1 * Math.sin(boss.age * 25);
    else if (boss.state === BossState.Down) lean = Math.min(1, boss.age / 0.7) ** 2 * (Math.PI / 2);
    bossMesh.position.set(x, y, z);
    bossMesh.rotation.set(roll, -boss.facing, lean);
    bossMesh.scale.set(BOSS_SIZE / Math.sqrt(tall), BOSS_SIZE * tall, BOSS_SIZE / Math.sqrt(tall));
    // Open to damage: it glows, and stars go round its crown.
    const dazed = boss.state === BossState.Dazed;
    bossFur.emissive.setHex(dazed ? 0x6a5200 : 0x000000);
    if (!dazed) return commit(stars, 0);
    for (let i = 0; i < STARS; i++) {
      const a = elapsed * 4 + (i / STARS) * Math.PI * 2;
      position.set(x + Math.cos(a) * 2.3, y + BOSS_SIZE * 1.72, z + Math.sin(a) * 2.3);
      stars.setMatrixAt(i, matrix.compose(position, level, scale.setScalar(1)));
    }
    commit(stars, STARS);
  }
}

/** A flat ring (a disc, from 0) that can be laid over the ground at any spot and size. */
function laidDisc(inner: number): {
  readonly geometry: THREE.BufferGeometry;
  lay(x: number, z: number, radius: number, heightAt: (x: number, z: number) => number): void;
} {
  const geometry = new THREE.RingGeometry(inner, 1, 48, inner > 0 ? 1 : 5);
  geometry.rotateX(-Math.PI / 2);
  const unit = Float32Array.from(geometry.attributes.position!.array);
  const laid = geometry.attributes.position as THREE.BufferAttribute;
  laid.setUsage(THREE.DynamicDrawUsage);
  return {
    geometry,
    lay(x, z, radius, heightAt) {
      for (let i = 0; i < laid.count; i++) {
        const px = x + unit[i * 3]! * radius;
        const pz = z + unit[i * 3 + 2]! * radius;
        laid.setXYZ(i, px, heightAt(px, pz) + 0.15, pz);
      }
      laid.needsUpdate = true;
    },
  };
}

function commit(mesh: THREE.InstancedMesh, count: number): void {
  mesh.count = count;
  mesh.instanceMatrix.needsUpdate = true;
}
