/**
 * The run's gophers that fight back, and the balls they throw. Three jobs, each readable at a glance
 * and each asking the player for something different:
 * - a runner charges and bumps you: shoot it early, or bowl it over at speed;
 * - a digger tunnels at you and comes up close to throw dirt: it can only be hit while it is up;
 * - a thrower keeps its distance and lobs balls at where you will be: get out of the ring.
 *
 * Fixed arrays, stepped in the sim tick with no allocation. No Rapier bodies: a gopher is a point
 * with a radius, as Target Range's are, and a thrown ball is an arc between two points.
 */
import {
  CRITTER,
  LOB_RADIUS_M,
  LOB_SPEED,
  TOUCH_M,
} from "./runConfig";

export const CRITTER_CAPACITY = 36;
export const LOB_CAPACITY = 24;

export const CritterKind = { Runner: 0, Digger: 1, Thrower: 2 } as const;
export type CritterKind = (typeof CritterKind)[keyof typeof CritterKind];

export const CritterState = {
  /** A free slot. */
  None: 0,
  /** Coming up out of the ground. It can be hit already. */
  Rise: 1,
  /** On the move. A digger moving is a mound: out of reach. */
  Move: 2,
  /** Winding up: a digger's dirt, a thrower's ball. */
  Windup: 3,
  /** Bumped back, or getting its breath. */
  Recover: 4,
  /** Bonked, tumbling. Cannot be hit again. */
  Bonked: 5,
} as const;

export const RISE_S = 0.5;
export const BONKED_S = 0.8;
const RUNNER_RECOVER_S = 1.1;
const DIGGER_WINDUP_S = 0.9;
const DIGGER_UP_S = 1.8;
const THROW_WINDUP_S = 0.7;
const THROW_REST_S = 2.6;
/** Gophers keep this far apart, metres. */
const SEPARATION_M = 1.8;

const HP: readonly number[] = [CRITTER.runner.hp, CRITTER.digger.hp, CRITTER.thrower.hp];

/** What the field asks of the world: the ground, where the player is, and how to hurt them. */
export interface CritterWorld {
  heightAt(x: number, z: number): number;
  /** Dry ground inside the stakes: somewhere a gopher may stand. */
  standable(x: number, z: number): boolean;
  readonly playerX: number;
  readonly playerZ: number;
  readonly playerVx: number;
  readonly playerVz: number;
  /** False while the player is knocked out: the gophers mill about. */
  readonly playerUp: boolean;
  random(): number;
  hurt(damage: number, fromX: number, fromZ: number): void;
}

/** Cover as the gophers see it: a circle to go round. */
export interface Blocker {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export class CritterField {
  readonly kind = new Uint8Array(CRITTER_CAPACITY);
  readonly state = new Uint8Array(CRITTER_CAPACITY);
  readonly x = new Float64Array(CRITTER_CAPACITY);
  readonly y = new Float64Array(CRITTER_CAPACITY);
  readonly z = new Float64Array(CRITTER_CAPACITY);
  /** Where each was a tick ago, for the renderer to draw between. */
  readonly prevX = new Float64Array(CRITTER_CAPACITY);
  readonly prevZ = new Float64Array(CRITTER_CAPACITY);
  /** The way it faces, radians, 0 down +X. */
  readonly facing = new Float64Array(CRITTER_CAPACITY);
  /** Seconds in its state. */
  readonly age = new Float64Array(CRITTER_CAPACITY);
  readonly hp = new Int32Array(CRITTER_CAPACITY);
  /** Per gopher, a number in 0..1 that makes it weave and strafe its own way. */
  private readonly quirk = new Float64Array(CRITTER_CAPACITY);
  /** Up and not yet bonked. */
  alive = 0;

  readonly lobActive = new Uint8Array(LOB_CAPACITY);
  readonly lobAge = new Float64Array(LOB_CAPACITY);
  readonly lobFor = new Float64Array(LOB_CAPACITY);
  readonly lobFrom = new Float64Array(LOB_CAPACITY * 3);
  readonly lobTo = new Float64Array(LOB_CAPACITY * 3);

  blockers: readonly Blocker[] = [];

  clear(): void {
    this.state.fill(CritterState.None);
    this.lobActive.fill(0);
    this.alive = 0;
  }

  /** True for one a ball can hit: up, or coming up; not a digger under its mound. */
  hittable(i: number): boolean {
    const s = this.state[i]!;
    if (s === CritterState.None || s === CritterState.Bonked) return false;
    return !(this.kind[i] === CritterKind.Digger && s === CritterState.Move);
  }

  spawn(kind: CritterKind, x: number, z: number, world: CritterWorld): number {
    for (let i = 0; i < CRITTER_CAPACITY; i++) {
      if (this.state[i] !== CritterState.None) continue;
      this.kind[i] = kind;
      this.state[i] = CritterState.Rise;
      this.age[i] = 0;
      this.x[i] = this.prevX[i] = x;
      this.z[i] = this.prevZ[i] = z;
      this.y[i] = world.heightAt(x, z);
      this.hp[i] = HP[kind]!;
      this.facing[i] = Math.atan2(world.playerZ - z, world.playerX - x);
      this.quirk[i] = world.random();
      this.alive++;
      return i;
    }
    return -1;
  }

  /** Takes `damage` off gopher `i`; true when that bonked it. */
  damage(i: number, damage: number): boolean {
    if (!this.hittable(i)) return false;
    this.hp[i]! -= damage;
    if (this.hp[i]! > 0) return false;
    this.set(i, CritterState.Bonked);
    this.alive--;
    return true;
  }

  /** The nearest gopher that can be hit within `reach` of a point, leaving out `except`, or -1. */
  nearest(x: number, z: number, reach: number, except: number): number {
    let best = -1;
    let bestD = reach * reach;
    for (let i = 0; i < CRITTER_CAPACITY; i++) {
      if (i === except || !this.hittable(i)) continue;
      const d = (this.x[i]! - x) ** 2 + (this.z[i]! - z) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  step(dt: number, world: CritterWorld): void {
    this.prevX.set(this.x);
    this.prevZ.set(this.z);
    for (let i = 0; i < CRITTER_CAPACITY; i++) {
      const s = this.state[i]!;
      if (s === CritterState.None) continue;
      this.age[i]! += dt;
      if (s === CritterState.Bonked) {
        if (this.age[i]! >= BONKED_S) this.state[i] = CritterState.None;
        continue;
      }
      if (s === CritterState.Rise) {
        if (this.age[i]! >= RISE_S) this.set(i, CritterState.Move);
        continue;
      }
      const kind = this.kind[i]!;
      if (kind === CritterKind.Runner) this.stepRunner(i, dt, world);
      else if (kind === CritterKind.Digger) this.stepDigger(i, dt, world);
      else this.stepThrower(i, dt, world);
      this.y[i] = world.heightAt(this.x[i]!, this.z[i]!);
    }
    this.stepLobs(dt, world);
  }

  private stepRunner(i: number, dt: number, world: CritterWorld): void {
    const dx = world.playerX - this.x[i]!;
    const dz = world.playerZ - this.z[i]!;
    const d = Math.hypot(dx, dz) || 1;
    if (this.state[i] === CritterState.Recover) {
      // Bounced off: back the way it came, slowing.
      const back = 7 * Math.max(0, 1 - this.age[i]! / 0.5);
      this.move(i, (-dx / d) * back * dt, (-dz / d) * back * dt, world);
      if (this.age[i]! >= RUNNER_RECOVER_S) this.set(i, CritterState.Move);
      return;
    }
    if (!world.playerUp) return this.wander(i, dt, world);
    if (d < TOUCH_M) {
      world.hurt(CRITTER.runner.damage, this.x[i]!, this.z[i]!);
      this.set(i, CritterState.Recover);
      return;
    }
    // A weave that dies away close in, so a pack does not arrive in a line.
    const weave = Math.sin(this.age[i]! * 3 + this.quirk[i]! * 20) * 0.7 * Math.min(1, d / 15);
    const heading = Math.atan2(dz, dx) + weave;
    const speed = CRITTER.runner.speed * (0.85 + 0.3 * this.quirk[i]!);
    this.facing[i] = heading;
    this.move(i, Math.cos(heading) * speed * dt, Math.sin(heading) * speed * dt, world);
  }

  private stepDigger(i: number, dt: number, world: CritterWorld): void {
    const s = this.state[i]!;
    const dx = world.playerX - this.x[i]!;
    const dz = world.playerZ - this.z[i]!;
    const d = Math.hypot(dx, dz) || 1;
    if (s === CritterState.Windup) {
      this.facing[i] = Math.atan2(dz, dx);
      if (this.age[i]! < DIGGER_WINDUP_S) return;
      if (world.playerUp && d < CRITTER.digger.reachM) world.hurt(CRITTER.digger.damage, this.x[i]!, this.z[i]!);
      this.set(i, CritterState.Recover);
      return;
    }
    if (s === CritterState.Recover) {
      if (this.age[i]! >= DIGGER_UP_S) this.set(i, CritterState.Move);
      return;
    }
    if (!world.playerUp) return this.wander(i, dt, world);
    if (d < CRITTER.digger.reachM - 1 && this.age[i]! > 1.2) {
      this.set(i, CritterState.Windup);
      return;
    }
    if (d < 2.5) return;
    this.facing[i] = Math.atan2(dz, dx);
    this.move(i, (dx / d) * CRITTER.digger.speed * dt, (dz / d) * CRITTER.digger.speed * dt, world);
  }

  private stepThrower(i: number, dt: number, world: CritterWorld): void {
    const dx = world.playerX - this.x[i]!;
    const dz = world.playerZ - this.z[i]!;
    const d = Math.hypot(dx, dz) || 1;
    const s = this.state[i]!;
    if (!world.playerUp) {
      if (s !== CritterState.Move) this.set(i, CritterState.Move);
      return this.wander(i, dt, world);
    }
    this.facing[i] = Math.atan2(dz, dx);
    if (s === CritterState.Windup) {
      if (this.age[i]! < THROW_WINDUP_S) return;
      // At where the player will be, a little short of a perfect lead: turning always beats it.
      const flight = d / LOB_SPEED + 0.5;
      const tx = world.playerX + world.playerVx * flight * 0.7;
      const tz = world.playerZ + world.playerVz * flight * 0.7;
      this.lob(this.x[i]!, this.y[i]! + 1.4, this.z[i]!, tx, tz, flight, world);
      this.set(i, CritterState.Move);
      return;
    }
    const rest = THROW_REST_S * (0.8 + 0.5 * this.quirk[i]!);
    if (this.age[i]! >= rest && d < CRITTER.thrower.farM + 12) {
      this.set(i, CritterState.Windup);
      return;
    }
    // In when far, out when crowded, sideways between.
    const inward = d > CRITTER.thrower.farM ? 1 : d < CRITTER.thrower.nearM ? -1 : 0;
    const side = this.quirk[i]! < 0.5 ? -1 : 1;
    const across = inward === 0 ? side * 0.6 : 0.25 * side;
    const speed = CRITTER.thrower.speed * dt;
    this.move(i, ((dx / d) * inward - (dz / d) * across) * speed, ((dz / d) * inward + (dx / d) * across) * speed, world);
  }

  /** Nobody to fight: a slow circle. */
  private wander(i: number, dt: number, world: CritterWorld): void {
    const heading = this.age[i]! * 0.9 + this.quirk[i]! * 6.28;
    this.facing[i] = heading;
    this.move(i, Math.cos(heading) * 2 * dt, Math.sin(heading) * 2 * dt, world);
  }

  /** One step, kept off its neighbours, round the cover and on ground it can stand on. */
  private move(i: number, dx: number, dz: number, world: CritterWorld): void {
    let x = this.x[i]! + dx;
    let z = this.z[i]! + dz;
    for (let j = 0; j < CRITTER_CAPACITY; j++) {
      if (j === i || this.state[j] === CritterState.None || this.state[j] === CritterState.Bonked) continue;
      const ox = x - this.x[j]!;
      const oz = z - this.z[j]!;
      const d2 = ox * ox + oz * oz;
      if (d2 >= SEPARATION_M * SEPARATION_M || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const push = (SEPARATION_M - d) * 0.15;
      x += (ox / d) * push;
      z += (oz / d) * push;
    }
    for (let b = 0; b < this.blockers.length; b++) {
      const p = this.blockers[b]!;
      const ox = x - p.x;
      const oz = z - p.z;
      const d = Math.hypot(ox, oz);
      if (d >= p.radius || d < 1e-6) continue;
      x = p.x + (ox / d) * p.radius;
      z = p.z + (oz / d) * p.radius;
    }
    if (!world.standable(x, z)) return;
    this.x[i] = x;
    this.z[i] = z;
  }

  /** A ball thrown from one spot to another, landing `flight` seconds from now. */
  lob(x: number, y: number, z: number, toX: number, toZ: number, flight: number, world: CritterWorld): void {
    for (let i = 0; i < LOB_CAPACITY; i++) {
      if (this.lobActive[i] === 1) continue;
      this.lobActive[i] = 1;
      this.lobAge[i] = 0;
      this.lobFor[i] = flight;
      const k = i * 3;
      this.lobFrom[k] = x;
      this.lobFrom[k + 1] = y;
      this.lobFrom[k + 2] = z;
      this.lobTo[k] = toX;
      this.lobTo[k + 1] = world.heightAt(toX, toZ);
      this.lobTo[k + 2] = toZ;
      return;
    }
  }

  private stepLobs(dt: number, world: CritterWorld): void {
    for (let i = 0; i < LOB_CAPACITY; i++) {
      if (this.lobActive[i] === 0) continue;
      this.lobAge[i]! += dt;
      if (this.lobAge[i]! < this.lobFor[i]!) continue;
      this.lobActive[i] = 0;
      const x = this.lobTo[i * 3]!;
      const z = this.lobTo[i * 3 + 2]!;
      if (world.playerUp && Math.hypot(world.playerX - x, world.playerZ - z) <= LOB_RADIUS_M) world.hurt(1, x, z);
    }
  }

  private set(i: number, state: number): void {
    this.state[i] = state;
    this.age[i] = 0;
  }
}
