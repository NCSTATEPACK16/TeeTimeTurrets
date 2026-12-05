/**
 * The `M` map: a top-down plan of the course, with everything live drawn on top of it.
 *
 * UI-SPEC H8, which specified a corner minimap rendering "from `surfaceAt` alone -- no authored
 * map data, so nothing to keep in sync". That argument is kept and taken further: the shape comes
 * from `src/sim/mapGeometry.ts`, the same functions `tools/holePlan.ts` renders the committed
 * plans from, so the map and the reference drawing of the course cannot disagree.
 *
 * Two layers, because they change at completely different rates. The course itself is generated
 * from a seed and never moves, so it is rasterised once to an offscreen canvas and blitted;
 * carts and pickups move every frame and are drawn over the top. Redrawing a few thousand surface
 * runs and several thousand contour segments per frame, to produce a byte-identical image, is the
 * obvious way to make an overlay cost more than the game under it.
 *
 * It lives here rather than behind `ScreenManager` because the manager tears one screen down to
 * show another and has no overlay concept -- the round has to keep running underneath, which is
 * the whole point of a map you open mid-fight.
 *
 * The palette is deliberately not the plan's. The committed SVGs are a blueprint meant to be read
 * on paper; this is a HUD element read at a glance over live gameplay, and it follows the game's
 * own colours (concept sheet 08). Geometry drifting between the two would be a lie about the
 * course; a colour drifting is two media looking like themselves.
 */

import { SurfaceId } from "../sim/surfaces";
import { boundsOf, fitProjection, padBounds, toCourseFrame } from "./mapCamera";
import type { MapProjection, PlacedField } from "./mapCamera";
import type { ContourSegment, CorridorPolylines, SurfaceRun, Vec2 } from "../sim/mapGeometry";

/** Hidden, framed on the hole being played, or framed on the whole course. */
export type MapZoom = "hole" | "course";

/** An ellipse in a hole's local frame. Matches `src/sim/hazards.ts`'s `Ellipse`. */
export interface MapEllipse {
  readonly x: number;
  readonly z: number;
  readonly radiusX: number;
  readonly radiusZ: number;
  readonly rotation: number;
}

/** One hole's static geometry, already sampled, in its own local frame. */
export interface MapHole {
  /** 1-based, as printed on the map and on a tee sign. */
  readonly number: number;
  readonly field: PlacedField;
  readonly samples: number;
  readonly runs: readonly SurfaceRun[];
  readonly contours: readonly ContourSegment[];
  readonly corridor: CorridorPolylines;
  readonly green: MapEllipse;
  readonly tee: Vec2;
  readonly cup: Vec2;
}

/** Something that moves. Positions are in the course frame, already transformed. */
export interface MapMarker {
  readonly x: number;
  readonly z: number;
  readonly kind: "self" | "ally" | "enemy" | "pickup" | "flag" | "mortar" | "gopher" | "goldGopher";
  /** Radians, for the heading wedge on `self`. Ignored for every other kind. */
  readonly heading: number;
  /** A `flag`'s letter and who holds it, as the player sees it. Ignored for every other kind. */
  readonly label?: string;
  readonly side?: "us" | "them" | "none";
}

export const SURFACE_FILL: Readonly<Record<SurfaceId, string>> = {
  [SurfaceId.Green]: "#7ac95c",
  [SurfaceId.Fairway]: "#5aa544",
  [SurfaceId.Rough]: "#3d7a33",
  [SurfaceId.Sand]: "#d9c48a",
  [SurfaceId.Water]: "#3f7fb5",
  [SurfaceId.Bridge]: "#9a7b52",
  [SurfaceId.Tee]: "#86d266",
  [SurfaceId.Path]: "#d8d2c0",
};

export const MARKER_FILL: Readonly<Record<MapMarker["kind"], string>> = {
  self: "#ffffff",
  ally: "#6fb6ff",
  enemy: "#ff9a5c",
  pickup: "#ffd34d",
  flag: "#f2f2ee",
  mortar: "#ff3b2a",
  gopher: "#b8763c",
  goldGopher: "#f6c343",
};

/** A flag's disc by who holds it; the same blue and orange as the ally and enemy dots. */
export const FLAG_FILL: Readonly<Record<"us" | "them" | "none", string>> = {
  us: "#6fb6ff",
  them: "#ff9a5c",
  none: "#f2f2ee",
};

/** Course-frame metres of breathing room around the fitted content. */
const PAD_M = 12;
/** Canvas pixels held clear inside the panel edge. */
const PAD_PX = 18;

export class CourseMap {
  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  /**
   * Resolved on the first open, not on construction. Sampling a hole is tens of thousands of
   * `surfaceAt` calls, and paying that on every round entry taxes every player for a panel most
   * of them have not asked for. Pressing M is the moment they did ask.
   */
  private readonly holesFactory: () => readonly MapHole[];
  private holesCache: readonly MapHole[] | null = null;
  private readonly still: HTMLCanvasElement;
  private zoomMode: MapZoom | null = null;
  /** What the cached still was drawn for. A miss on any of these rebuilds it. */
  private stillKey = "";
  private projection: MapProjection | null = null;
  private readonly scratch = { x: 0, z: 0 };

  constructor(container: HTMLElement, holes: () => readonly MapHole[]) {
    this.root = document.createElement("div");
    this.root.className = "course-map";
    this.root.hidden = true;

    this.canvas = document.createElement("canvas");
    this.canvas.className = "course-map-canvas";
    this.root.appendChild(this.canvas);
    container.appendChild(this.root);

    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("course map needs a 2d canvas context");
    this.ctx = ctx;
    this.holesFactory = holes;
    this.still = document.createElement("canvas");
  }

  /** Null while closed. */
  get zoom(): MapZoom | null {
    return this.zoomMode;
  }

  get visible(): boolean {
    return this.zoomMode !== null;
  }

  /**
   * Closed -> the hole you are on -> the whole course -> closed.
   *
   * One key rather than a key and a modifier: the second press answering "and where is that on
   * the course" is the question the first press provokes, so it is the same gesture twice.
   */
  cycle(): void {
    this.zoomMode = this.zoomMode === null ? "hole" : this.zoomMode === "hole" ? "course" : null;
    this.root.hidden = this.zoomMode === null;
  }

  close(): void {
    this.zoomMode = null;
    this.root.hidden = true;
  }

  /**
   * Draws one frame. `focusHole` is the 1-based hole the "hole" zoom frames; it is ignored in
   * "course" zoom, which always fits everything.
   */
  draw(markers: readonly MapMarker[], focusHole: number): void {
    if (this.zoomMode === null) return;

    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    if (width <= 0 || height <= 0) return;

    const holes = (this.holesCache ??= this.holesFactory());
    const framed = this.zoomMode === "course" ? holes : holes.filter((h) => h.number === focusHole);
    const shown = framed.length > 0 ? framed : holes;

    const key = `${this.zoomMode}|${focusHole}|${width}x${height}`;
    if (this.stillKey !== key) {
      this.projection = fitProjection(
        padBounds(boundsOf(shown.map((h) => h.field)), PAD_M),
        width,
        height,
        PAD_PX,
      );
      this.rebuildStill(shown, width, height);
      this.stillKey = key;
    }
    const projection = this.projection;
    if (!projection) return;

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    this.ctx.clearRect(0, 0, width, height);
    this.ctx.drawImage(this.still, 0, 0);
    this.drawMarkers(markers, projection);
  }

  dispose(): void {
    this.root.remove();
  }

  /** The course itself: everything that is a function of the seed and therefore never moves. */
  private rebuildStill(shown: readonly MapHole[], width: number, height: number): void {
    const projection = this.projection;
    if (!projection) return;
    this.still.width = width;
    this.still.height = height;
    const ctx = this.still.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);

    for (const hole of shown) drawSurfaces(ctx, hole, projection);
    // Contours only when a single hole fills the panel. At course zoom they collapse into a grey
    // wash that hides the thing the view is for, which is where the holes are.
    if (this.zoomMode === "hole") {
      for (const hole of shown) drawContours(ctx, hole, projection, this.scratch);
    }
    for (const hole of shown) {
      drawCorridor(ctx, hole, projection, this.scratch);
      drawGreen(ctx, hole, projection, this.scratch);
      drawTeeAndCup(ctx, hole, projection, this.scratch);
    }
  }

  private drawMarkers(markers: readonly MapMarker[], p: MapProjection): void {
    const ctx = this.ctx;
    for (const marker of markers) {
      const x = p.x(marker.x);
      const y = p.y(marker.z);
      ctx.save();
      ctx.fillStyle = MARKER_FILL[marker.kind];
      if (marker.kind === "self") {
        // A wedge rather than a dot: on a course-wide view "which way am I pointing" is most of
        // what the map is being asked.
        // The cart moves along (cos, sin) of its heading in the course frame (`Cart.ts`), which
        // on this z-down canvas is heading + π/2 clockwise from the wedge's nose at -y.
        ctx.translate(x, y);
        ctx.rotate(marker.heading + Math.PI / 2);
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.lineTo(5, 5);
        ctx.lineTo(0, 2);
        ctx.lineTo(-5, 5);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (marker.kind === "mortar") {
        // A barrage on its way: a red ring where it lands, for the seconds it is coming.
        ctx.strokeStyle = MARKER_FILL.mortar;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
        ctx.fill();
      } else if (marker.kind === "flag") {
        // A lettered disc, bigger than a cart's dot: the flags are what the map is read for.
        ctx.fillStyle = FLAG_FILL[marker.side ?? "none"];
        ctx.beginPath();
        ctx.arc(x, y, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(0, 0, 0, 0.7)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = "#1d232a";
        ctx.font = "bold 10px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(marker.label ?? "", x, y + 0.5);
      } else {
        ctx.beginPath();
        ctx.arc(x, y, marker.kind === "pickup" ? 3 : 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

/** One scratch point, so projecting a hole-frame point allocates nothing. */
export interface Scratch {
  x: number;
  z: number;
}

export function drawSurfaces(ctx: CanvasRenderingContext2D, hole: MapHole, p: MapProjection): void {
  const { field, samples } = hole;
  const step = field.fieldSize / samples;
  const origin = -field.fieldSize / 2;
  // A run is a rectangle in the hole's local frame, so a rotated hole needs the canvas rotated
  // rather than four corners projected: an axis-aligned fill of a rotated hole would shear it.
  ctx.save();
  ctx.translate(p.x(field.offsetX), p.y(field.offsetZ));
  ctx.rotate(field.rotation);
  const s = p.scale;
  for (const run of hole.runs) {
    ctx.fillStyle = SURFACE_FILL[run.surface];
    const x = (origin + run.colStart * step) * s;
    const y = (origin + run.row * step) * s;
    // +1 px of overdraw on each axis kills the hairline seams between neighbouring runs.
    ctx.fillRect(x, y, (run.colEnd - run.colStart) * step * s + 1, step * s + 1);
  }
  ctx.restore();
}

function drawContours(ctx: CanvasRenderingContext2D, hole: MapHole, p: MapProjection, scratch: Scratch): void {
  ctx.save();
  ctx.strokeStyle = "rgba(20, 50, 28, 0.28)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const seg of hole.contours) {
    toCourseFrame(hole.field, seg.ax, seg.az, scratch);
    ctx.moveTo(p.x(scratch.x), p.y(scratch.z));
    toCourseFrame(hole.field, seg.bx, seg.bz, scratch);
    ctx.lineTo(p.x(scratch.x), p.y(scratch.z));
  }
  ctx.stroke();
  ctx.restore();
}

export function drawCorridor(ctx: CanvasRenderingContext2D, hole: MapHole, p: MapProjection, scratch: Scratch): void {
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 6]);
  strokePolyline(ctx, hole, hole.corridor.centre, p, scratch);
  ctx.restore();
}

function strokePolyline(
  ctx: CanvasRenderingContext2D,
  hole: MapHole,
  line: readonly Vec2[],
  p: MapProjection,
  scratch: Scratch,
): void {
  if (line.length === 0) return;
  ctx.beginPath();
  for (let i = 0; i < line.length; i++) {
    const point = line[i]!;
    toCourseFrame(hole.field, point.x, point.z, scratch);
    const px = p.x(scratch.x);
    const py = p.y(scratch.z);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
}

export function drawGreen(ctx: CanvasRenderingContext2D, hole: MapHole, p: MapProjection, scratch: Scratch): void {
  const g = hole.green;
  toCourseFrame(hole.field, g.x, g.z, scratch);
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  // The green's own rotation composes with the hole's placement in the course frame.
  ctx.ellipse(
    p.x(scratch.x),
    p.y(scratch.z),
    g.radiusX * p.scale,
    g.radiusZ * p.scale,
    g.rotation + hole.field.rotation,
    0,
    Math.PI * 2,
  );
  ctx.stroke();
  ctx.restore();
}

/** `numbered` false leaves the hole numbers off: the minimap turns, and turned numbers do not read. */
export function drawTeeAndCup(
  ctx: CanvasRenderingContext2D,
  hole: MapHole,
  p: MapProjection,
  scratch: Scratch,
  numbered = true,
): void {
  toCourseFrame(hole.field, hole.tee.x, hole.tee.z, scratch);
  const teeX = p.x(scratch.x);
  const teeY = p.y(scratch.z);
  toCourseFrame(hole.field, hole.cup.x, hole.cup.z, scratch);
  const cupX = p.x(scratch.x);
  const cupY = p.y(scratch.z);

  ctx.save();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.rect(teeX - 3, teeY - 3, 6, 6);
  ctx.fill();

  // The cup is a ringed dot rather than a flag glyph: at course zoom eighteen flags become
  // eighteen smudges, and the ring survives being three pixels across.
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cupX, cupY, 4, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#d94a3d";
  ctx.beginPath();
  ctx.arc(cupX, cupY, 2, 0, Math.PI * 2);
  ctx.fill();

  if (!numbered) {
    ctx.restore();
    return;
  }
  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  ctx.font = "600 11px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(String(hole.number), teeX, teeY - 8);
  ctx.restore();
}
