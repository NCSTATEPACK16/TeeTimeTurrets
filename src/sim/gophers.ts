import { hashChannel, mulberry32 } from "./rng";
import { SurfaceId } from "./surfaceId";
import type { Vec2 } from "./vec";

/**
 * Target Range's gophers (spec `docs/superpowers/specs/2026-11-30-target-range-design.md` §2.1):
 * burrows across the arena, gophers that pop out of them, duck back down, and score for whoever
 * bonks one with a ball. DOM-free and seeded, like the rest of the sim.
 *
 * The field owns its own stream (`GOPHER_CHANNEL`), so a battle match, which never builds one,
 * draws nothing from it, and the golden does not move.
 */

/** Channel index for the burrows' placement and the pop schedule, beside `MORTAR_CHANNEL` (6). */
export const GOPHER_CHANNEL = 7;
export const BURROW_COUNT = 40;
/** Metres between burrows, at least. */
export const BURROW_SPACING_M = 14;
/** Metres from the clubhouse (the spawn pads) to the nearest burrow, at least. */
export const BURROW_CLUBHOUSE_CLEAR_M = 28;
/** Most gophers up at once. */
export const MAX_UP = 10;
/** Seconds between pops: `POP_GAP_S` × 0.75–1.75. */
const POP_GAP_S = 0.6;
/** Seconds a gopher stays up: 4.5–7. */
const UP_MIN_S = 4.5;
const UP_SPREAD_S = 2.5;
/** Seconds a bonked gopher tumbles before it is gone. */
export const BONK_S = 1.2;
/** Seconds a burrow rests after its gopher goes down. */
const REST_S = 2;
/** 1 in this many pops is golden. */
const GOLDEN_ONE_IN = 8;
export const POINTS = 1;
export const GOLDEN_POINTS = 3;
/** Metres: a ball this close to a gopher's centre bonks it. */
export const HIT_RADIUS_M = 1.2;
/** Metres above the burrow of an up gopher's centre. */
export const GOPHER_CENTRE_M = 0.7;
/** A pop goes to one of this many burrows nearest the cart whose turn it is. */
const POP_CANDIDATES = 3;

export const GopherPhase = { Hidden: 0, Up: 1, Bonked: 2 } as const;
export type GopherPhase = (typeof GopherPhase)[keyof typeof GopherPhase];

export interface BurrowGround {
  readonly heightAt: (x: number, z: number) => number;
  readonly surfaceAt: (x: number, z: number) => SurfaceId;
  /** Inside the arena zone, or simply on the ground where there is none. */
  readonly inside: (x: number, z: number) => boolean;
  readonly bounds: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number };
  readonly clubhouse: Vec2 | null;
}

export interface Burrow {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const BURROW_SURFACES: ReadonlySet<SurfaceId> = new Set([
  SurfaceId.Fairway,
  SurfaceId.Rough,
  SurfaceId.Green,
  SurfaceId.Tee,
]);

/**
 * Where the burrows are: seeded rejection sampling over the zone. Deterministic for a seed and a
 * ground. May return fewer than `BURROW_COUNT` on a cramped ground; never more.
 */
export function placeBurrows(ground: BurrowGround, seed: number): Burrow[] {
  const random = mulberry32(hashChannel(seed, GOPHER_CHANNEL, 0));
  const out: Burrow[] = [];
  const { minX, maxX, minZ, maxZ } = ground.bounds;
  const spacingSq = BURROW_SPACING_M * BURROW_SPACING_M;
  for (let attempt = 0; attempt < BURROW_COUNT * 200 && out.length < BURROW_COUNT; attempt++) {
    const x = minX + random() * (maxX - minX);
    const z = minZ + random() * (maxZ - minZ);
    if (!ground.inside(x, z)) continue;
    if (!BURROW_SURFACES.has(ground.surfaceAt(x, z))) continue;
    const c = ground.clubhouse;
    if (c !== null && Math.hypot(x - c.x, z - c.z) < BURROW_CLUBHOUSE_CLEAR_M) continue;
    let crowded = false;
    for (const b of out) {
      const dx = b.x - x;
      const dz = b.z - z;
      if (dx * dx + dz * dz < spacingSq) {
        crowded = true;
        break;
      }
    }
    if (crowded) continue;
    out.push({ x, y: ground.heightAt(x, z), z });
  }
  return out;
}

/** What the field needs to know about the carts: where each is, by rig index. */
export interface GopherCarts {
  readonly count: number;
  x(i: number): number;
  z(i: number): number;
}

/** A flying ball, as the field checks it. */
export interface GopherBalls {
  readonly count: number;
  /** True for a ball in flight that has not hit anything yet. */
  live(i: number): boolean;
  x(i: number): number;
  y(i: number): number;
  z(i: number): number;
  firedBy(i: number): number;
  /** Mark ball `i` spent: one ball, one gopher. */
  spend(i: number): void;
}

/** Called once per bonk: the shooter, the burrow, the points, and where. */
export type OnBonk = (shooter: number, burrow: number, points: number, x: number, y: number, z: number) => void;
/** Called once per pop. */
export type OnPop = (burrow: number, x: number, y: number, z: number) => void;

export class GopherField {
  readonly burrows: readonly Burrow[];
  /** Per burrow: `GopherPhase`. */
  readonly phase: Uint8Array;
  /** Per burrow: seconds in its current phase. */
  readonly age: Float32Array;
  /** Per burrow: seconds its current up lasts. */
  private readonly upFor: Float32Array;
  /** Per burrow: 1 while its gopher is golden. */
  readonly golden: Uint8Array;
  /** Per burrow: sim time it may pop again. */
  private readonly restUntil: Float32Array;
  private random: () => number;
  private readonly seed: number;
  private readonly nearScratch = new Int32Array(POP_CANDIDATES);
  private readonly nearDScratch = new Float64Array(POP_CANDIDATES);
  private popClock = 0;
  private popTurn = 0;
  private time = 0;
  upCount = 0;

  constructor(burrows: readonly Burrow[], seed: number) {
    this.burrows = burrows;
    const n = burrows.length;
    this.phase = new Uint8Array(n);
    this.age = new Float32Array(n);
    this.upFor = new Float32Array(n);
    this.golden = new Uint8Array(n);
    this.restUntil = new Float32Array(n);
    this.seed = seed;
    this.random = mulberry32(hashChannel(seed, GOPHER_CHANNEL, 1));
  }

  /** Back to the start: every gopher down, the stream rewound. The burrows stay. */
  reset(): void {
    this.phase.fill(GopherPhase.Hidden);
    this.age.fill(0);
    this.upFor.fill(0);
    this.golden.fill(0);
    this.restUntil.fill(0);
    this.random = mulberry32(hashChannel(this.seed, GOPHER_CHANNEL, 1));
    this.popClock = 0;
    this.popTurn = 0;
    this.time = 0;
    this.upCount = 0;
  }

  /**
   * One tick: age every gopher, duck the ones whose time is up, pop new ones, then check every live
   * ball against every up gopher. Allocation-free.
   */
  step(dt: number, carts: GopherCarts, balls: GopherBalls, onBonk: OnBonk, onPop: OnPop): void {
    this.time += dt;
    const n = this.burrows.length;
    for (let i = 0; i < n; i++) {
      const phase = this.phase[i]!;
      if (phase === GopherPhase.Hidden) continue;
      this.age[i]! += dt;
      if (phase === GopherPhase.Up && this.age[i]! >= this.upFor[i]!) this.down(i);
      else if (phase === GopherPhase.Bonked && this.age[i]! >= BONK_S) this.down(i);
    }

    this.popClock -= dt;
    while (this.popClock <= 0) {
      this.popClock += POP_GAP_S * (0.75 + this.random());
      if (this.upCount >= MAX_UP || carts.count === 0) continue;
      const cart = this.popTurn % carts.count;
      this.popTurn++;
      const burrow = this.pickBurrow(carts.x(cart), carts.z(cart));
      if (burrow < 0) continue;
      this.phase[burrow] = GopherPhase.Up;
      this.age[burrow] = 0;
      this.upFor[burrow] = UP_MIN_S + this.random() * UP_SPREAD_S;
      this.golden[burrow] = this.random() * GOLDEN_ONE_IN < 1 ? 1 : 0;
      this.upCount++;
      const b = this.burrows[burrow]!;
      onPop(burrow, b.x, b.y, b.z);
    }

    const r2 = HIT_RADIUS_M * HIT_RADIUS_M;
    for (let k = 0; k < balls.count; k++) {
      if (!balls.live(k)) continue;
      const bx = balls.x(k);
      const by = balls.y(k);
      const bz = balls.z(k);
      for (let i = 0; i < n; i++) {
        if (this.phase[i] !== GopherPhase.Up) continue;
        const b = this.burrows[i]!;
        const dx = bx - b.x;
        const dy = by - (b.y + GOPHER_CENTRE_M);
        const dz = bz - b.z;
        if (dx * dx + dy * dy + dz * dz > r2) continue;
        balls.spend(k);
        const points = this.golden[i] === 1 ? GOLDEN_POINTS : POINTS;
        this.phase[i] = GopherPhase.Bonked;
        this.age[i] = 0;
        onBonk(balls.firedBy(k), i, points, b.x, b.y + GOPHER_CENTRE_M, b.z);
        break;
      }
    }
  }

  /**
   * The up gopher nearest (x, z), or -1 when none is up. For a bot's target; `Bonked` ones are
   * already scored and do not count.
   */
  nearestUp(x: number, z: number): number {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.burrows.length; i++) {
      if (this.phase[i] !== GopherPhase.Up) continue;
      const b = this.burrows[i]!;
      const d = (b.x - x) * (b.x - x) + (b.z - z) * (b.z - z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  /** The burrow nearest (x, z), whatever its state, or -1 on a field with none. */
  nearestBurrow(x: number, z: number): number {
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < this.burrows.length; i++) {
      const b = this.burrows[i]!;
      const d = (b.x - x) * (b.x - x) + (b.z - z) * (b.z - z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  private down(i: number): void {
    if (this.phase[i] === GopherPhase.Up || this.phase[i] === GopherPhase.Bonked) this.upCount--;
    this.phase[i] = GopherPhase.Hidden;
    this.age[i] = 0;
    this.golden[i] = 0;
    this.restUntil[i] = this.time + REST_S;
  }

  /**
   * One of the `POP_CANDIDATES` rested, hidden burrows nearest (x, z), drawn at random: near the
   * cart whose turn it is, without always the same hole. Allocation-free (insertion into a fixed
   * scratch).
   */
  private pickBurrow(x: number, z: number): number {
    const near = this.nearScratch;
    const nearD = this.nearDScratch;
    let found = 0;
    for (let i = 0; i < this.burrows.length; i++) {
      if (this.phase[i] !== GopherPhase.Hidden || this.restUntil[i]! > this.time) continue;
      const b = this.burrows[i]!;
      const d = (b.x - x) * (b.x - x) + (b.z - z) * (b.z - z);
      if (found === POP_CANDIDATES && d >= nearD[POP_CANDIDATES - 1]!) continue;
      let j = Math.min(found, POP_CANDIDATES - 1);
      while (j > 0 && nearD[j - 1]! > d) {
        near[j] = near[j - 1]!;
        nearD[j] = nearD[j - 1]!;
        j--;
      }
      near[j] = i;
      nearD[j] = d;
      if (found < POP_CANDIDATES) found++;
    }
    if (found === 0) return -1;
    return near[Math.min(found - 1, Math.floor(this.random() * found))]!;
  }
}
