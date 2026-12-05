/**
 * H8's corner minimap: the always-on radar in the top-right of every in-game concept shot (02, 03,
 * 08, 09, 14). The `M` map (`courseMap.ts`) stays the big, still plan you stop to read; this one is
 * read at a glance while driving, so it follows the player and turns with the cart: up on the
 * minimap is always the way the cart is pointing.
 *
 * The course is rasterised once, at the minimap's own scale, to an offscreen canvas. Each frame
 * blits it turned about the player and draws the moving markers over it, so a frame costs one
 * `drawImage` and a handful of arcs. Markers past the edge (a flag, an ally across the course) are
 * pinned to the rim, pointing the way to them.
 *
 * The geometry helpers are `courseMap.ts`'s, so the two maps cannot disagree about the course.
 */

import { SurfaceId } from "../sim/surfaces";
import { boundsOf, padBounds } from "./mapCamera";
import type { MapProjection } from "./mapCamera";
import {
  FLAG_FILL,
  MARKER_FILL,
  SURFACE_FILL,
  drawCorridor,
  drawGreen,
  drawSurfaces,
  drawTeeAndCup,
} from "./courseMap";
import type { MapHole, MapMarker, Scratch } from "./courseMap";

/** Metres across the minimap, edge to edge. About a long drive each way. */
export const MINI_MAP_SPAN_M = 280;
/** CSS pixels, square. Matches `.mini-map` in `hud.css`. */
export const MINI_MAP_SIZE_PX = 176;
/** CSS pixels kept clear inside the frame for pinned markers. */
const RIM_PX = 12;

/** Where a marker lands on the minimap, in CSS pixels from its centre, and whether it was pinned. */
export interface RadarPoint {
  x: number;
  y: number;
  pinned: boolean;
}

/**
 * Course-frame offset (`dx`, `dz`, metres from the player) to minimap pixels, turned so the
 * player's `heading` points up, and pinned to a circle of `radiusPx` if it falls outside it.
 *
 * The cart moves along (cos heading, sin heading) in the course frame (`Cart.ts`), which on a
 * canvas with z down is `heading + π/2` clockwise from up; turning the world back by that puts the
 * way ahead at the top.
 */
export function radarPoint(
  dx: number,
  dz: number,
  heading: number,
  pxPerM: number,
  radiusPx: number,
  out: RadarPoint,
): RadarPoint {
  const turn = -(heading + Math.PI / 2);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  const x = (dx * c - dz * s) * pxPerM;
  const y = (dx * s + dz * c) * pxPerM;
  const r = Math.hypot(x, y);
  if (r > radiusPx && r > 0) {
    out.x = (x / r) * radiusPx;
    out.y = (y / r) * radiusPx;
    out.pinned = true;
  } else {
    out.x = x;
    out.y = y;
    out.pinned = false;
  }
  return out;
}

export class MiniMap {
  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly holesFactory: () => readonly MapHole[];
  private still: HTMLCanvasElement | null = null;
  private stillMinX = 0;
  private stillMinZ = 0;
  private dpr = 1;
  private readonly scratch: Scratch = { x: 0, z: 0 };
  private readonly point: RadarPoint = { x: 0, y: 0, pinned: false };

  constructor(container: HTMLElement, holes: () => readonly MapHole[]) {
    this.root = document.createElement("div");
    this.root.className = "mini-map";
    this.canvas = document.createElement("canvas");
    this.canvas.className = "mini-map__canvas";
    this.root.appendChild(this.canvas);
    const north = document.createElement("span");
    north.className = "mini-map__ahead";
    north.setAttribute("aria-hidden", "true");
    this.root.appendChild(north);
    container.appendChild(this.root);
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("minimap needs a 2d canvas context");
    this.ctx = ctx;
    this.holesFactory = holes;
  }

  set hidden(value: boolean) {
    if (this.root.hidden !== value) this.root.hidden = value;
  }

  /**
   * One frame, centred on the player at (`x`, `z`) facing `heading`. `markers` are everything else;
   * a `self` marker among them is ignored, since the player is always the centre.
   */
  draw(markers: readonly MapMarker[], x: number, z: number, heading: number): void {
    if (this.root.hidden) return;
    const dpr = Math.min(2, Math.max(1, globalThis.devicePixelRatio || 1));
    const size = Math.round(MINI_MAP_SIZE_PX * dpr);
    if (this.canvas.width !== size || this.canvas.height !== size) {
      this.canvas.width = size;
      this.canvas.height = size;
    }
    if (this.still === null || this.dpr !== dpr) this.rebuildStill(dpr);
    const still = this.still;
    if (!still) return;

    const ctx = this.ctx;
    const k = (MINI_MAP_SIZE_PX * dpr) / MINI_MAP_SPAN_M;
    const half = size / 2;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = SURFACE_FILL[SurfaceId.Rough];
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(-(heading + Math.PI / 2));
    ctx.drawImage(still, -(x - this.stillMinX) * k, -(z - this.stillMinZ) * k);
    ctx.restore();

    // Markers in CSS pixels, scaled once, so their sizes do not depend on the screen's density.
    ctx.save();
    ctx.translate(half, half);
    ctx.scale(dpr, dpr);
    const radius = MINI_MAP_SIZE_PX / 2 - RIM_PX;
    const pxPerM = MINI_MAP_SIZE_PX / MINI_MAP_SPAN_M;
    // Draw order: pickups, then carts, then flags and mortars on top, then the player.
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < markers.length; i++) {
        const m = markers[i]!;
        const layer = m.kind === "pickup" ? 0 : m.kind === "ally" || m.kind === "enemy" ? 1 : m.kind === "self" ? -1 : 2;
        if (layer !== pass) continue;
        const p = radarPoint(m.x - x, m.z - z, heading, pxPerM, radius, this.point);
        // Far pickups and plain gophers are left off the rim; a golden one is worth the chase.
        if (p.pinned && (m.kind === "pickup" || m.kind === "gopher")) continue;
        this.drawMarker(m, p);
      }
    }
    drawSelf(ctx);
    ctx.restore();
  }

  dispose(): void {
    this.root.remove();
    this.still = null;
  }

  private drawMarker(m: MapMarker, p: RadarPoint): void {
    const ctx = this.ctx;
    ctx.globalAlpha = p.pinned ? 0.85 : 1;
    if (m.kind === "flag") {
      ctx.fillStyle = FLAG_FILL[m.side ?? "none"];
      ctx.beginPath();
      ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#142018";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#142018";
      ctx.font = "800 10px Rubik, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(m.label ?? "", p.x, p.y + 0.5);
    } else if (m.kind === "mortar") {
      ctx.strokeStyle = MARKER_FILL.mortar;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = MARKER_FILL[m.kind];
      ctx.beginPath();
      ctx.arc(p.x, p.y, m.kind === "pickup" ? 3 : 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#142018";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** The whole course at the minimap's scale, north up, drawn once. */
  private rebuildStill(dpr: number): void {
    const holes = this.holesFactory();
    if (holes.length === 0) return;
    const k = (MINI_MAP_SIZE_PX * dpr) / MINI_MAP_SPAN_M;
    const bounds = padBounds(boundsOf(holes.map((h) => h.field)), MINI_MAP_SPAN_M / 2);
    const width = Math.ceil((bounds.maxX - bounds.minX) * k);
    const height = Math.ceil((bounds.maxZ - bounds.minZ) * k);
    const still = document.createElement("canvas");
    still.width = width;
    still.height = height;
    const ctx = still.getContext("2d");
    if (!ctx) return;
    const p: MapProjection = {
      scale: k,
      x: (cx) => (cx - bounds.minX) * k,
      y: (cz) => (cz - bounds.minZ) * k,
    };
    ctx.fillStyle = SURFACE_FILL[SurfaceId.Rough];
    ctx.fillRect(0, 0, width, height);
    for (const hole of holes) drawSurfaces(ctx, hole, p);
    for (const hole of holes) {
      drawCorridor(ctx, hole, p, this.scratch);
      drawGreen(ctx, hole, p, this.scratch);
      drawTeeAndCup(ctx, hole, p, this.scratch, false);
    }
    this.still = still;
    this.stillMinX = bounds.minX;
    this.stillMinZ = bounds.minZ;
    this.dpr = dpr;
  }
}

/** The player: a cream arrow at the centre, always pointing up. */
function drawSelf(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = "#fff4dc";
  ctx.strokeStyle = "#142018";
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.lineTo(7, 7);
  ctx.lineTo(0, 3);
  ctx.lineTo(-7, 7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}
