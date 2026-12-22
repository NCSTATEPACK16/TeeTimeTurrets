/**
 * The giant gopher. It walks at the player, then does one of three things in turn, each shown before
 * it lands: a leap that slams down inside a ring, a barrage of thrown balls, or a call for runners.
 * After a slam it sits dazed, and that is when to unload on it (`BOSS.dazedScale`).
 */
import { CritterKind } from "./critters";
import type { CritterField, CritterWorld } from "./critters";
import { BOSS, LOB_SPEED, TOUCH_M } from "./runConfig";

export const BossState = { Out: 0, Walk: 1, Crouch: 2, Air: 3, Dazed: 4, Barrage: 5, Call: 6, Down: 7 } as const;
export type BossState = (typeof BossState)[keyof typeof BossState];

/** The order it attacks in. The slam comes round most, because the slam is the opening. */
const ATTACKS: readonly BossState[] = [BossState.Crouch, BossState.Barrage, BossState.Crouch, BossState.Call];
/** The leap clears this much, metres, at the top. */
const LEAP_HEIGHT_M = 9;

export class Boss {
  state: BossState = BossState.Out;
  age = 0;
  x = 0;
  y = 0;
  z = 0;
  prevX = 0;
  prevY = 0;
  prevZ = 0;
  facing = 0;
  hp = 0;
  /** Where the leap lands: the ring. Meaningful in `Crouch` and `Air`. */
  slamX = 0;
  slamZ = 0;
  private fromX = 0;
  private fromZ = 0;
  private turn = 0;
  private thrown = 0;

  get up(): boolean {
    return this.state !== BossState.Out && this.state !== BossState.Down;
  }

  /** 0..1 through the slam's warning, or -1 with no slam coming. */
  get slam01(): number {
    if (this.state === BossState.Crouch) return this.age / (BOSS.crouchS + BOSS.airS);
    if (this.state === BossState.Air) return (BOSS.crouchS + this.age) / (BOSS.crouchS + BOSS.airS);
    return -1;
  }

  clear(): void {
    this.state = BossState.Out;
    this.age = 0;
    this.hp = 0;
    this.turn = 0;
  }

  spawn(x: number, z: number, world: CritterWorld): void {
    this.clear();
    this.hp = BOSS.hp;
    this.state = BossState.Walk;
    this.x = this.prevX = x;
    this.z = this.prevZ = z;
    this.y = this.prevY = world.heightAt(x, z);
  }

  /** Takes a hit; returns the damage done, tripled while it is dazed. */
  damage(amount: number): number {
    if (!this.up) return 0;
    const dealt = Math.min(this.hp, this.state === BossState.Dazed ? amount * BOSS.dazedScale : amount);
    this.hp -= dealt;
    if (this.hp <= 0) this.set(BossState.Down);
    return dealt;
  }

  step(dt: number, world: CritterWorld, field: CritterField): void {
    if (this.state === BossState.Out) return;
    this.prevX = this.x;
    this.prevY = this.y;
    this.prevZ = this.z;
    this.age += dt;
    const dx = world.playerX - this.x;
    const dz = world.playerZ - this.z;
    const d = Math.hypot(dx, dz) || 1;
    switch (this.state) {
      case BossState.Walk: {
        this.facing = Math.atan2(dz, dx);
        if (d > 7) this.stand(this.x + (dx / d) * BOSS.speed * dt, this.z + (dz / d) * BOSS.speed * dt, world);
        if (d < TOUCH_M + 1.5) world.hurt(1, this.x, this.z);
        if (this.age >= BOSS.walkS && world.playerUp) {
          const next = ATTACKS[this.turn % ATTACKS.length]!;
          this.turn++;
          this.thrown = 0;
          if (next === BossState.Crouch) this.aimSlam(world, d);
          this.set(next);
        }
        return;
      }
      case BossState.Crouch:
        if (this.age >= BOSS.crouchS) {
          this.fromX = this.x;
          this.fromZ = this.z;
          this.set(BossState.Air);
        }
        return;
      case BossState.Air: {
        const t = Math.min(1, this.age / BOSS.airS);
        this.x = this.fromX + (this.slamX - this.fromX) * t;
        this.z = this.fromZ + (this.slamZ - this.fromZ) * t;
        this.y = world.heightAt(this.x, this.z) + LEAP_HEIGHT_M * 4 * t * (1 - t);
        if (t < 1) return;
        if (world.playerUp && Math.hypot(world.playerX - this.x, world.playerZ - this.z) <= BOSS.slamRadiusM) {
          world.hurt(BOSS.slamDamage, this.x, this.z);
        }
        this.set(BossState.Dazed);
        return;
      }
      case BossState.Dazed:
        if (this.age >= BOSS.dazedS) this.set(BossState.Walk);
        return;
      case BossState.Barrage: {
        this.facing = Math.atan2(dz, dx);
        const due = Math.floor((this.age / BOSS.barrageS) * BOSS.barrageBalls);
        while (this.thrown < Math.min(due, BOSS.barrageBalls)) {
          this.thrown++;
          const flight = d / LOB_SPEED + 0.9;
          const spread = 9;
          field.lob(
            this.x,
            this.y + 5,
            this.z,
            world.playerX + world.playerVx * flight * 0.6 + (world.random() - 0.5) * 2 * spread,
            world.playerZ + world.playerVz * flight * 0.6 + (world.random() - 0.5) * 2 * spread,
            flight,
            world,
          );
        }
        if (this.age >= BOSS.barrageS + 0.6) this.set(BossState.Walk);
        return;
      }
      case BossState.Call:
        if (this.age < BOSS.callS) return;
        for (let i = 0; i < BOSS.callRunners; i++) {
          const a = this.facing + (i - (BOSS.callRunners - 1) / 2) * 0.8;
          const x = this.x + Math.cos(a) * 6;
          const z = this.z + Math.sin(a) * 6;
          if (world.standable(x, z)) field.spawn(CritterKind.Runner, x, z, world);
        }
        this.set(BossState.Walk);
        return;
    }
  }

  /** At where the player is heading, no farther than it can jump. */
  private aimSlam(world: CritterWorld, d: number): void {
    const lead = (BOSS.crouchS + BOSS.airS) * 0.35;
    let tx = world.playerX + world.playerVx * lead;
    let tz = world.playerZ + world.playerVz * lead;
    if (d > 45) {
      tx = this.x + ((tx - this.x) * 45) / d;
      tz = this.z + ((tz - this.z) * 45) / d;
    }
    const ok = world.standable(tx, tz);
    this.slamX = ok ? tx : this.x;
    this.slamZ = ok ? tz : this.z;
    this.facing = Math.atan2(this.slamZ - this.z, this.slamX - this.x);
  }

  private stand(x: number, z: number, world: CritterWorld): void {
    if (!world.standable(x, z)) return;
    this.x = x;
    this.z = z;
    this.y = world.heightAt(x, z);
  }

  private set(state: BossState): void {
    this.state = state;
    this.age = 0;
  }
}
