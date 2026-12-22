/**
 * The cover on the run's holes: hay bales, range-ball crates, low stone walls and ball washers
 * beside the route. Placed once from the seed, solid to carts and balls through `staticShapes`, and
 * a circle each for the gophers to run round. Low enough to shoot over from the turret.
 */
import type { StaticShape } from "../clubhouse";
import type { Obstacle } from "../lineOfSight";
import { hashChannel, mulberry32 } from "../rng";
import { SurfaceId } from "../surfaces";
import { RUN_CHANNEL } from "./runConfig";

export type CoverKind = "bale" | "crate" | "wall" | "washer";

export interface CoverPiece {
  readonly kind: CoverKind;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** About +Y, as `StaticShape.yaw`. */
  readonly yaw: number;
}

/** Half extents, metres; the renderer builds to these. */
export const COVER_HALF: Readonly<Record<CoverKind, { readonly x: number; readonly y: number; readonly z: number }>> = {
  bale: { x: 1.1, y: 0.75, z: 0.75 },
  crate: { x: 0.8, y: 0.8, z: 0.8 },
  wall: { x: 2.4, y: 0.55, z: 0.35 },
  washer: { x: 0.35, y: 0.65, z: 0.35 },
};

const KINDS: readonly CoverKind[] = ["bale", "wall", "crate", "bale", "crate", "washer", "bale", "wall"];
/** Pieces a hole, the lane left open down the middle, and how far out they go, metres. */
const PER_HOLE = 22;
const LANE_M = 3.5;
const REACH_M = 19;
const START_CLEAR_M = 14;
const CUP_CLEAR_M = 9;
const SPACING_M = 5;
/** Sunk this far into the ground, so a slope never shows a gap under one. */
const SINK_M = 0.35;

export interface CoverRoute {
  readonly startX: number;
  readonly startZ: number;
  readonly cupX: number;
  readonly cupZ: number;
}

export interface CoverGround {
  heightAt(x: number, z: number): number;
  surfaceAt(x: number, z: number): SurfaceId;
}

export function placeCover(routes: readonly CoverRoute[], ground: CoverGround, seed: number): CoverPiece[] {
  const random = mulberry32(hashChannel(seed, RUN_CHANNEL, 1));
  const out: CoverPiece[] = [];
  for (const r of routes) {
    const dx = r.cupX - r.startX;
    const dz = r.cupZ - r.startZ;
    const length = Math.hypot(dx, dz);
    const ux = dx / length;
    const uz = dz / length;
    let placed = 0;
    for (let attempt = 0; attempt < PER_HOLE * 30 && placed < PER_HOLE; attempt++) {
      const along = START_CLEAR_M + random() * (length + 6 - START_CLEAR_M);
      const across = (LANE_M + random() * (REACH_M - LANE_M)) * (random() < 0.5 ? -1 : 1);
      const turn = random();
      const x = r.startX + ux * along - uz * across;
      const z = r.startZ + uz * along + ux * across;
      if (Math.hypot(x - r.cupX, z - r.cupZ) < CUP_CLEAR_M) continue;
      const surface = ground.surfaceAt(x, z);
      if (surface === SurfaceId.Water || surface === SurfaceId.Green) continue;
      if (out.some((p) => Math.hypot(p.x - x, p.z - z) < SPACING_M)) continue;
      const kind = KINDS[placed % KINDS.length]!;
      // Walls and bales stand across the line of play, near enough, so they are worth hiding behind.
      const yaw = Math.PI / 2 - Math.atan2(uz, ux) + (turn - 0.5) * 0.9;
      out.push({ kind, x, y: ground.heightAt(x, z), z, yaw });
      placed++;
    }
  }
  return out;
}

export function coverShapes(cover: readonly CoverPiece[]): StaticShape[] {
  return cover.map((p) => {
    const h = COVER_HALF[p.kind];
    const hy = h.y + SINK_M / 2;
    return { name: p.kind, kind: "box", x: p.x, y: p.y - SINK_M + hy, z: p.z, hx: h.x, hy, hz: h.z, yaw: p.yaw };
  });
}

export function coverObstacles(cover: readonly CoverPiece[]): Obstacle[] {
  return cover.map((p) => {
    const h = COVER_HALF[p.kind];
    return { x: p.x, z: p.z, halfX: h.x, halfZ: h.z, cos: Math.cos(p.yaw), sin: Math.sin(p.yaw), top: p.y + h.y * 2 };
  });
}
