/**
 * The nine-hole run: which hole and wave it is, what the player's balls do to the gophers, the cup
 * shot, the upgrade picks, the mulligans and the score. Built only for a `run` match and stepped by
 * `Sim.step` where Target Range's gophers are, after the pool has this tick's positions.
 */
import { CLUB_STATS } from "../../physics/Ballistics";
import type { Vec2 } from "../mapGeometry";
import type { PooledBall } from "../entities/BallPool";
import { NO_RIG } from "../events";
import { applyDamage } from "../health";
import { NO_KILLER } from "../matchConfig";
import { MORTAR_SPLASH_DAMAGE, MORTAR_SPLASH_M } from "../mortar";
import { killCart } from "../respawn";
import { copyCartTransform, placeRig } from "../rigs";
import { hashChannel, mulberry32 } from "../rng";
import { holdPrevious, syncCurrentCart } from "../snapshot";
import type { SpawnPoint } from "../spawn";
import { SurfaceId } from "../surfaces";
import { DEFAULT_KIT } from "../upgrades";
import type { CartKit } from "../upgrades";
import type { Sim } from "../world";
import { Boss, BossState } from "./boss";
import { COVER_HALF, coverObstacles, coverShapes, placeCover } from "./cover";
import type { CoverPiece } from "./cover";
import type { StaticShape } from "../clubhouse";
import type { Obstacle } from "../lineOfSight";
import { CRITTER_CAPACITY, CritterField, CritterKind, CritterState } from "./critters";
import type { CritterWorld } from "./critters";
import { PERKS, applyPerkStats, dealPerks, noPerks } from "./perks";
import type { PerkLevels } from "./perks";
import {
  AMMO_PER_BONK,
  BOGEY_TIME_SCALE,
  BOSS,
  BOWL_SPEED,
  CRITTER_HIT_M,
  CUP_RADIUS_M,
  CUP_S,
  CUP_SHOT_MIN_M,
  CUP_SUNK_HOLD_S,
  HOLE_AMMO,
  HOLE_HEAL,
  HURT_GAP_S,
  INTRO_S,
  LOW_AMMO,
  LOW_AMMO_EVERY_S,
  MULLIGANS,
  RESPAWN_BACK_M,
  RIVAL_HEALTH,
  RUN_CHANNEL,
  RUN_HOLES,
  SPAWN_CLEAR_M,
  START_DISTANCES_M,
  TOUCH_M,
  WAVE_ALONG,
  WAVE_OVERLAP,
  WAVE_SPREAD_M,
} from "./runConfig";
import type { RunHoleSpec } from "./runConfig";

export type RunPhase = "intro" | "fight" | "cup" | "pick" | "over";

/** Metres above its feet of a gopher's middle, at the size they are drawn. */
const CRITTER_CENTRE_M = 0.8;
/** How far a skipping ball looks for its next gopher, and how fast it goes, m and m/s. */
const SKIP_REACH_M = 18;
const SKIP_SPEED = 30;
/** The boss, as the thing a skipping ball last hit. */
const HIT_BOSS = -2;
const HIT_NONE = -1;
/** The rival's rig. It is on the other team already (`teamOf`). */
const RIVAL = 1;

/** One hole of the run, as placed on the course. */
export interface RunRoute {
  readonly spec: RunHoleSpec;
  readonly startX: number;
  readonly startZ: number;
  readonly cupX: number;
  readonly cupZ: number;
  readonly length: number;
}

/** The card's line for one hole. */
export interface RunHoleResult {
  played: boolean;
  timeS: number;
  /** Strokes to par, negative under. */
  toPar: number;
  sunk: boolean;
  knockouts: number;
}

export interface RunGround {
  heightAt(x: number, z: number): number;
  surfaceAt(x: number, z: number): SurfaceId;
  inside(x: number, z: number): boolean;
  /** Tee and cup of a course hole, counted from 1, in the course frame. */
  hole(number: number): { readonly tee: Vec2; readonly cup: Vec2 };
}

/**
 * The stretch of each hole a run plays: from the first dry, playable spot 120 m or less from the cup
 * on the tee's side of it, the straightest first.
 */
export function layRoutes(ground: RunGround): RunRoute[] {
  return RUN_HOLES.map((spec) => {
    const { tee, cup } = ground.hole(spec.courseHole);
    const back = Math.atan2(tee.z - cup.z, tee.x - cup.x);
    for (const surface of [SurfaceId.Fairway, SurfaceId.Rough]) {
      for (const distance of START_DISTANCES_M) {
        for (let k = 0; k <= 12; k++) {
          const angle = back + Math.ceil(k / 2) * (k % 2 === 0 ? -1 : 1) * 0.09;
          const x = cup.x + Math.cos(angle) * distance;
          const z = cup.z + Math.sin(angle) * distance;
          if (!ground.inside(x, z) || ground.surfaceAt(x, z) !== surface) continue;
          return { spec, startX: x, startZ: z, cupX: cup.x, cupZ: cup.z, length: distance };
        }
      }
    }
    throw new Error(`layRoutes: no start for a run on hole ${spec.courseHole}`);
  });
}

export class RunDirector {
  readonly routes: readonly RunRoute[];
  readonly cover: readonly CoverPiece[];
  readonly coverShapes: readonly StaticShape[];
  readonly coverObstacles: readonly Obstacle[];
  readonly field = new CritterField();
  readonly boss = new Boss();
  readonly perks: PerkLevels = noPerks();
  readonly results: readonly RunHoleResult[];
  /** The upgrades on offer in `pick`, as indices into `PERKS`; -1 for none. */
  readonly offers = new Int32Array(3).fill(-1);

  phase: RunPhase = "intro";
  /** Seconds in the phase. */
  phaseAge = 0;
  hole = 0;
  /** The wave that came up last, counted from 0; -1 before the first. */
  wave = -1;
  mulligans = MULLIGANS;
  bonks = 0;
  /** Seconds spent fighting this hole: what par is measured against. */
  holeTime = 0;
  /** Every wave of every hole was cleared, rather than the last mulligan spent. */
  completed = false;
  /** Goes up on each move to a hole, so the renderer can cut its camera rather than sweep it. */
  arrivals = 0;

  /** What the player owns, which the upgrades build on. `Sim.create` sets it. */
  kit: CartKit = DEFAULT_KIT;

  private readonly ground: RunGround;
  private readonly seed: number;
  private readonly startHole: number;
  private random: () => number;
  private hurtIn = 0;
  private ballIn = 0;
  private wasDead = false;
  private cupOpenedAt = 0;
  private sunkAt = -1;
  private rivalIn = false;
  /** Per pooled ball: the flight its skips are counted for, how many, and what it last hit. */
  private readonly skipFlight = new Float64Array(64).fill(-1);
  private readonly skips = new Uint8Array(64);
  private readonly lastHit = new Int32Array(64).fill(HIT_NONE);
  private readonly velocity = { x: 0, y: 0, z: 0 };
  private readonly spot: { x: number; y: number; z: number; heading: number; hole: number } = { x: 0, y: 0, z: 0, heading: 0, hole: 0 };
  private readonly world: CritterWorld & { playerX: number; playerZ: number; playerVx: number; playerVz: number; playerUp: boolean };
  /** The sim being stepped, for `world.hurt`; set at the top of each step. */
  private sim: Sim | null = null;

  constructor(ground: RunGround, seed: number, startHole = 0) {
    this.ground = ground;
    this.seed = seed;
    this.startHole = Math.max(0, Math.min(RUN_HOLES.length - 1, startHole));
    this.routes = layRoutes(ground);
    this.cover = placeCover(this.routes, ground, seed);
    this.coverShapes = coverShapes(this.cover);
    this.coverObstacles = coverObstacles(this.cover);
    this.field.blockers = this.cover.map((p) => {
      const h = COVER_HALF[p.kind];
      return { x: p.x, z: p.z, radius: Math.hypot(h.x, h.z) + 0.5 };
    });
    this.results = RUN_HOLES.map(() => ({ played: false, timeS: 0, toPar: 0, sunk: false, knockouts: 0 }));
    this.random = mulberry32(hashChannel(seed, RUN_CHANNEL, 0));
    const run = this;
    this.world = {
      heightAt: (x, z) => ground.heightAt(x, z),
      standable: (x, z) => ground.inside(x, z) && ground.surfaceAt(x, z) !== SurfaceId.Water,
      playerX: 0,
      playerZ: 0,
      playerVx: 0,
      playerVz: 0,
      playerUp: true,
      random: () => run.random(),
      hurt: (damage, x, z) => run.hurtPlayer(damage, x, z),
    };
    this.hole = this.startHole;
    this.beginHole();
  }

  get route(): RunRoute {
    return this.routes[this.hole]!;
  }

  get waves(): number {
    return this.route.spec.waves.length;
  }

  /** Everything still to beat on the ground: gophers, the rival, the boss. */
  get enemiesLeft(): number {
    return this.field.alive + (this.rivalIn ? 1 : 0) + (this.boss.up ? 1 : 0);
  }

  get cupOpen(): boolean {
    return this.phase === "cup" && this.sunkAt < 0;
  }

  /** Strokes to par over the holes finished, and the knockouts on this one. */
  get toPar(): number {
    let total = 0;
    for (const r of this.results) total += r.played ? r.toPar : r.knockouts;
    return total;
  }

  /** Back to the first hole, as `Sim.reset` puts everything else back. */
  reset(sim: Sim): void {
    this.random = mulberry32(hashChannel(this.seed, RUN_CHANNEL, 0));
    for (const id of Object.keys(this.perks) as (keyof PerkLevels)[]) this.perks[id] = 0;
    applyPerkStats(sim.cart, this.kit, this.perks);
    for (const r of this.results) {
      r.played = false;
      r.timeS = 0;
      r.toPar = 0;
      r.sunk = false;
      r.knockouts = 0;
    }
    this.mulligans = MULLIGANS;
    this.hurtIn = 0;
    this.ballIn = 0;
    this.bonks = 0;
    this.completed = false;
    this.hole = this.startHole;
    this.skipFlight.fill(-1);
    this.beginHole();
  }

  /** After every rig is on its spot, for a new match and a rematch alike: the opening load, and the rival away. */
  open(sim: Sim): void {
    this.wasDead = false;
    this.stock(sim);
    this.retireRival(sim);
  }

  /** Where the player starts the hole. */
  startPoint(): SpawnPoint {
    return this.alongRoute(0);
  }

  /** Where the player comes back: a little way back from where they went down. */
  respawnPoint(x: number, z: number): SpawnPoint {
    const r = this.route;
    const along = ((x - r.startX) * (r.cupX - r.startX) + (z - r.startZ) * (r.cupZ - r.startZ)) / r.length;
    return this.alongRoute(Math.max(0, Math.min(r.length, along) - RESPAWN_BACK_M));
  }

  /** The player took upgrade `slot` of the three on offer: on to the next hole. */
  pick(sim: Sim, slot: number): void {
    const offer = this.offers[slot];
    if (this.phase !== "pick" || offer === undefined || offer < 0) return;
    const perk = PERKS[offer]!;
    this.perks[perk.id] += 1;
    applyPerkStats(sim.cart, this.kit, this.perks);
    this.hole++;
    this.beginHole();
    sim.ballPool.releaseAll();
    placeRig(sim.rigs[0]!, this.startPoint());
    sim.cart.speed = 0;
    this.stock(sim);
    if (perk.id === "bag") sim.cart.addAmmo(50);
    syncCurrentCart(sim);
    holdPrevious(sim);
    this.arrivals++;
  }

  step(sim: Sim, dt: number): void {
    this.sim = sim;
    this.phaseAge += dt;
    this.hurtIn = Math.max(0, this.hurtIn - dt);
    this.readPlayer(sim);
    this.countKnockout(sim);
    this.trickleBalls(sim, dt);
    if (this.phase === "over") return;

    this.field.step(dt, this.world);
    this.boss.step(dt, this.world, this.field);
    this.bowl(sim);
    this.strikeBalls(sim);
    this.splash(sim);

    if (this.rivalIn && sim.rigs[RIVAL]!.cart.dead) this.retireRival(sim);

    switch (this.phase) {
      case "intro":
        if (this.phaseAge >= INTRO_S) {
          this.setPhase("fight");
          this.nextWave(sim);
        }
        return;
      case "fight":
        this.holeTime += dt;
        if (this.wave < this.waves - 1) {
          if (this.enemiesLeft <= WAVE_OVERLAP) this.nextWave(sim);
        } else if (this.enemiesLeft === 0 && !sim.cart.dead) {
          this.setPhase("cup");
          this.cupOpenedAt = sim.simTime;
          this.sunkAt = -1;
          this.field.lobActive.fill(0);
        }
        return;
      case "cup":
        if (this.sunkAt < 0) this.watchCup(sim);
        if (this.sunkAt >= 0 ? this.phaseAge - this.sunkAt >= CUP_SUNK_HOLD_S : this.phaseAge >= CUP_S) this.finishHole(sim);
        return;
      case "pick":
        return;
    }
  }

  private beginHole(): void {
    this.setPhase("intro");
    // A run started on the last hole (`?hole=3`) is there for the boss: straight to the last wave.
    this.wave = this.startHole > 0 && this.startHole === this.routes.length - 1 ? this.waves - 2 : -1;
    this.holeTime = 0;
    this.sunkAt = -1;
    this.field.clear();
    this.boss.clear();
  }

  private stock(sim: Sim): void {
    const cart = sim.cart;
    cart.ammo = Math.min(cart.maxAmmo, Math.max(cart.ammo, HOLE_AMMO));
    if (this.perks.mortar > 0) cart.mortars = 1;
  }

  private finishHole(sim: Sim): void {
    const r = this.results[this.hole]!;
    const par = this.route.spec.parS;
    r.played = true;
    r.timeS = this.holeTime;
    r.sunk = this.sunkAt >= 0;
    r.toPar = (this.holeTime <= par ? -1 : this.holeTime <= par * BOGEY_TIME_SCALE ? 0 : 1) - (r.sunk ? 1 : 0) + r.knockouts;
    sim.cart.heal(this.perks.repair > 0 ? sim.cart.health.max : HOLE_HEAL);
    if (this.hole === this.routes.length - 1) {
      this.completed = true;
      this.end(sim);
      return;
    }
    dealPerks(this.perks, this.random, this.offers);
    this.setPhase("pick");
  }

  private end(sim: Sim): void {
    this.setPhase("over");
    sim.match.finish();
  }

  private trickleBalls(sim: Sim, dt: number): void {
    this.ballIn = sim.cart.ammo < LOW_AMMO && !sim.cart.dead ? this.ballIn + dt : 0;
    if (this.ballIn < LOW_AMMO_EVERY_S) return;
    this.ballIn = 0;
    sim.cart.addAmmo(1);
  }

  private setPhase(phase: RunPhase): void {
    this.phase = phase;
    this.phaseAge = 0;
  }

  private readPlayer(sim: Sim): void {
    const cart = sim.cart;
    const w = this.world;
    w.playerX = cart.position.x;
    w.playerZ = cart.position.z;
    w.playerVx = Math.cos(cart.heading) * cart.speed;
    w.playerVz = Math.sin(cart.heading) * cart.speed;
    w.playerUp = !cart.dead;
  }

  /** A knockout, however it came -- a gopher, the rival, a pond -- costs a stroke and a mulligan. */
  private countKnockout(sim: Sim): void {
    const dead = sim.cart.dead;
    if (dead && !this.wasDead) {
      this.mulligans--;
      this.results[this.hole]!.knockouts++;
      if (this.mulligans <= 0) this.end(sim);
    }
    this.wasDead = dead;
  }

  private nextWave(sim: Sim): void {
    this.wave++;
    const wave = this.route.spec.waves[this.wave]!;
    const along = this.route.length * WAVE_ALONG[Math.min(this.wave, WAVE_ALONG.length - 1)]!;
    for (let i = 0; i < wave.runners; i++) this.spawnNear(sim, CritterKind.Runner, along);
    for (let i = 0; i < wave.diggers; i++) this.spawnNear(sim, CritterKind.Digger, along);
    for (let i = 0; i < wave.throwers; i++) this.spawnNear(sim, CritterKind.Thrower, along + 10);
    if (wave.boss) {
      const at = this.alongRoute(along);
      this.boss.spawn(at.x, at.z, this.world);
      sim.events.push("gopherUp", sim.tickCount, NO_RIG, NO_RIG, 0, at.x, at.y, at.z);
    }
    if (wave.rival && sim.rigs.length > RIVAL) this.bringRival(sim, along);
  }

  /** One gopher, up round a spot on the route: off the player, on ground it can stand on. */
  private spawnNear(sim: Sim, kind: CritterKind, along: number): void {
    const at = this.alongRoute(along);
    let x = at.x;
    let z = at.z;
    for (let attempt = 0; attempt < 10; attempt++) {
      const angle = this.random() * 2 * Math.PI;
      const reach = Math.sqrt(this.random()) * WAVE_SPREAD_M;
      const px = at.x + Math.cos(angle) * reach;
      const pz = at.z + Math.sin(angle) * reach;
      if (!this.world.standable(px, pz)) continue;
      x = px;
      z = pz;
      if (Math.hypot(px - this.world.playerX, pz - this.world.playerZ) >= SPAWN_CLEAR_M) break;
    }
    const i = this.field.spawn(kind, x, z, this.world);
    if (i >= 0) sim.events.push("gopherUp", sim.tickCount, NO_RIG, i, 0, x, this.field.y[i]!, z);
  }

  private bringRival(sim: Sim, along: number): void {
    const rig = sim.rigs[RIVAL]!;
    placeRig(rig, this.alongRoute(along));
    rig.cart.heading += Math.PI;
    rig.cart.setMaxHealth(RIVAL_HEALTH);
    rig.cart.revive();
    if (rig.mind !== null) rig.mind.replanNow = true;
    this.rivalIn = true;
    this.snapRival(sim);
  }

  /** Off the hole, dead with no way back, until a wave brings it. */
  private retireRival(sim: Sim): void {
    this.rivalIn = false;
    const rig = sim.rigs[RIVAL];
    if (rig === undefined) return;
    if (sim.teamPads !== null) placeRig(rig, sim.teamPads[1]![0]!);
    rig.cart.dead = true;
    rig.cart.health.hp = 0;
    rig.cart.respawnTimer = Infinity;
    this.snapRival(sim);
  }

  private snapRival(sim: Sim): void {
    syncCurrentCart(sim);
    copyCartTransform(sim.currentBotCarts[RIVAL - 1]!, sim.previousBotCarts[RIVAL - 1]!);
  }

  /** The player's cart into a gopher at speed: over it goes. */
  private bowl(sim: Sim): void {
    const w = this.world;
    if (!w.playerUp || Math.hypot(w.playerVx, w.playerVz) < BOWL_SPEED) return;
    for (let i = 0; i < CRITTER_CAPACITY; i++) {
      if (!this.field.hittable(i)) continue;
      const dx = this.field.x[i]! - w.playerX;
      const dz = this.field.z[i]! - w.playerZ;
      // A step wider than a runner's own reach, so at speed the cart gets there first.
      if (Math.hypot(dx, dz) > TOUCH_M + 0.4 || dx * w.playerVx + dz * w.playerVz < 0) continue;
      this.hit(sim, i, 99, this.field.x[i]!, this.field.y[i]! + CRITTER_CENTRE_M, this.field.z[i]!, null, false);
    }
  }

  /** Every ball of the player's in flight against every gopher that is up, then the boss. */
  private strikeBalls(sim: Sim): void {
    const balls = sim.ballPool.all;
    const f = this.field;
    for (let b = 0; b < balls.length; b++) {
      const ball = balls[b]!;
      if (ball.state !== "flying" || ball.spent || ball.firedBy !== 0) continue;
      if (this.skipFlight[b] !== ball.firedAt) {
        this.skipFlight[b] = ball.firedAt;
        this.skips[b] = 0;
        this.lastHit[b] = HIT_NONE;
      }
      const x = ball.position[0]!;
      const y = ball.position[1]!;
      const z = ball.position[2]!;
      let struck: number = HIT_NONE;
      for (let i = 0; i < CRITTER_CAPACITY; i++) {
        if (i === this.lastHit[b] || !f.hittable(i)) continue;
        const dx = x - f.x[i]!;
        const dy = y - (f.y[i]! + CRITTER_CENTRE_M);
        const dz = z - f.z[i]!;
        if (dx * dx + dy * dy + dz * dz > CRITTER_HIT_M * CRITTER_HIT_M) continue;
        struck = i;
        break;
      }
      if (struck >= 0) {
        this.hit(sim, struck, ball.damage, x, y, z, ball.club, false);
      } else if (this.boss.up && this.lastHit[b] !== HIT_BOSS) {
        const c = this.boss;
        if (Math.hypot(x - c.x, y - (c.y + BOSS.centreM), z - c.z) > BOSS.hitM) continue;
        struck = HIT_BOSS;
        this.hitBoss(sim, ball.damage, x, y, z, ball.club, false);
      } else continue;
      sim.stats.directHits += 1;
      this.skipOn(b, ball, struck);
    }
  }

  /** One ball, one gopher -- unless it skips on to the next (the Skip Shot upgrade). */
  private skipOn(b: number, ball: PooledBall, struck: number): void {
    this.lastHit[b] = struck;
    const x = ball.position[0]!;
    const y = ball.position[1]!;
    const z = ball.position[2]!;
    const next = this.skips[b]! < this.perks.skip ? this.field.nearest(x, z, SKIP_REACH_M, struck) : -1;
    if (next < 0) {
      ball.spent = true;
      return;
    }
    this.skips[b]!++;
    const dx = this.field.x[next]! - x;
    const dz = this.field.z[next]! - z;
    const flat = Math.hypot(dx, dz) || 1;
    const t = flat / SKIP_SPEED;
    this.velocity.x = dx / t;
    this.velocity.z = dz / t;
    this.velocity.y = (this.field.y[next]! + CRITTER_CENTRE_M - y) / t + 0.5 * 9.81 * t;
    ball.body.setGravityScale(1, true);
    ball.body.setLinvel(this.velocity, true);
  }

  /** An iron's divot or a mortar's round, on everything near where it came down. */
  private splash(sim: Sim): void {
    const pool = sim.ballPool;
    for (let t = 0; t < pool.touchdownCount; t++) {
      const ball = pool.all[pool.touchdowns[t]!]!;
      if (ball.firedBy !== 0) continue;
      const stats = ball.club === null ? null : CLUB_STATS[ball.club];
      const radius = (stats === null ? MORTAR_SPLASH_M : stats.splashM) * (1 + 0.5 * this.perks.divot);
      const damage = (stats === null ? MORTAR_SPLASH_DAMAGE : stats.splashDamage) + this.perks.divot;
      const x = ball.position[0]!;
      const y = ball.position[1]!;
      const z = ball.position[2]!;
      for (let i = 0; i < CRITTER_CAPACITY; i++) {
        if (!this.field.hittable(i)) continue;
        if (Math.hypot(this.field.x[i]! - x, this.field.z[i]! - z) > radius) continue;
        this.hit(sim, i, damage, this.field.x[i]!, this.field.y[i]! + CRITTER_CENTRE_M, this.field.z[i]!, ball.club, true);
      }
      if (this.boss.up && Math.hypot(this.boss.x - x, this.boss.z - z) <= radius + 1.5) {
        this.hitBoss(sim, damage, x, y, z, ball.club, true);
      }
    }
  }

  private hit(sim: Sim, i: number, damage: number, x: number, y: number, z: number, club: PooledBall["club"], splash: boolean): void {
    if (!this.field.damage(i, damage)) {
      sim.events.push("hit", sim.tickCount, 0, NO_RIG, damage, x, y, z, club, splash);
      return;
    }
    this.bonks++;
    sim.match.scorePoints(0, 1);
    sim.cart.addAmmo(AMMO_PER_BONK);
    sim.events.push("gopher", sim.tickCount, 0, i, 1, x, y, z);
  }

  private hitBoss(sim: Sim, damage: number, x: number, y: number, z: number, club: PooledBall["club"], splash: boolean): void {
    const dealt = this.boss.damage(damage);
    if (dealt <= 0) return;
    sim.events.push("hit", sim.tickCount, 0, NO_RIG, dealt, x, y, z, club, splash);
    if (this.boss.state !== BossState.Down) return;
    // Its runners go down with it: the big finish is the finish.
    this.bonks++;
    sim.match.scorePoints(0, 1);
    sim.events.push("gopher", sim.tickCount, 0, NO_RIG, 10, x, y, z);
    for (let i = 0; i < CRITTER_CAPACITY; i++) {
      if (this.field.state[i] === CritterState.None || this.field.state[i] === CritterState.Bonked) continue;
      this.field.state[i] = CritterState.Bonked;
      this.field.age[i] = 0;
      this.field.alive--;
    }
  }

  private hurtPlayer(damage: number, x: number, z: number): void {
    const sim = this.sim!;
    const cart = sim.cart;
    if (cart.dead || cart.protectedFor > 0 || this.hurtIn > 0 || this.phase !== "fight") return;
    this.hurtIn = HURT_GAP_S;
    const y = cart.position.y;
    if (cart.absorbHit()) {
      sim.events.push("plateBroken", sim.tickCount, NO_RIG, 0, cart.shield, x, y, z);
      return;
    }
    // Where it came from, not where the cart is: the damage flash points there.
    sim.events.push("hit", sim.tickCount, NO_RIG, 0, damage, x, y, z);
    if (applyDamage(cart.health, damage)) killCart(sim, cart, 0, NO_KILLER);
  }

  private watchCup(sim: Sim): void {
    const r = this.route;
    if (Math.hypot(sim.cart.position.x - r.cupX, sim.cart.position.z - r.cupZ) < CUP_SHOT_MIN_M) return;
    const balls = sim.ballPool.all;
    for (let b = 0; b < balls.length; b++) {
      const ball = balls[b]!;
      if (ball.state === "idle" || ball.firedBy !== 0 || ball.firedAt < this.cupOpenedAt) continue;
      const x = ball.position[0]!;
      const z = ball.position[2]!;
      if (Math.hypot(x - r.cupX, z - r.cupZ) > CUP_RADIUS_M) continue;
      const y = this.ground.heightAt(r.cupX, r.cupZ);
      if (ball.position[1]! - y > 1.2) continue;
      this.sunkAt = this.phaseAge;
      sim.ballPool.release(ball);
      sim.events.push("gopher", sim.tickCount, 0, NO_RIG, 1, r.cupX, y, r.cupZ);
      return;
    }
  }

  /** A spot `metres` along the route, facing the cup. One reused object. */
  private alongRoute(metres: number): SpawnPoint {
    const r = this.route;
    const t = metres / r.length;
    const at = this.spot;
    at.x = r.startX + (r.cupX - r.startX) * t;
    at.z = r.startZ + (r.cupZ - r.startZ) * t;
    at.y = this.ground.heightAt(at.x, at.z);
    at.hole = r.spec.courseHole - 1;
    at.heading = Math.atan2(r.cupZ - r.startZ, r.cupX - r.startX);
    return at;
  }
}
