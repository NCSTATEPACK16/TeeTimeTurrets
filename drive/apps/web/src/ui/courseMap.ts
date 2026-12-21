import { colToX, rowToZ, type CourseJson, type GridInfo } from '@gcs/level-schema';
import type { ClubhouseSite } from '../level/clubhouseSite';
import type { HoleInfo } from '../level/holeLocator';
import { uiConfig } from './uiConfig';

/** What the map draws from: the level's surface grid, its palette and its holes. */
export interface CourseMapSource {
  grid: GridInfo;
  /** Row-major material ids, row 0 north (Level.material). */
  material: Uint8Array;
  materials: CourseJson['materials'];
  holes: readonly HoleInfo[];
  /** The level's clubhouse, drawn as a house icon; null when it has none. */
  clubhouse?: ClubhouseSite | null;
}

/** Where the cart is and which way it points, for one map frame. */
export interface MapPose {
  x: number;
  z: number;
  /** The cart's horizontal forward vector (need not be unit length). */
  forwardX: number;
  forwardZ: number;
  /** The hole in the surface chip, ringed on the map. */
  hole: HoleInfo | null;
}

const INK = '#142018';
const CREAM = '#fff4dc';
const CLAY = '#c84b31';
const SUN = '#f6c343';

/**
 * The course as a picture: a corner map under the surface chip that turns with the cart, and a
 * full, north-up map of all eighteen holes on N (or the d-pad's up).
 *
 * The ground is the level's 1 m surface grid, baked once into an offscreen canvas in the packet's
 * own material colours, so fairways, greens, bunkers, water and cart paths read as they do on the
 * ground. Markers are drawn on top each redraw, upright whatever the corner map's turn: numbered
 * tee discs and flags, the current hole's line, and the cart's arrow. Redraws are throttled
 * (`uiConfig.map`), so on an iPad the map costs a couple of 2D fills a frame at most.
 */
export class CourseMap {
  private readonly baked: HTMLCanvasElement;
  private readonly corner: HTMLCanvasElement;
  private readonly cornerCtx: CanvasRenderingContext2D;
  private readonly overlay: HTMLElement;
  private readonly full: HTMLCanvasElement;
  private readonly fullCtx: CanvasRenderingContext2D;
  private readonly x0: number;
  private readonly z0: number;
  private readonly worldW: number;
  private readonly worldH: number;
  private sinceCorner = Infinity;
  private sinceFull = Infinity;

  constructor(
    private readonly source: CourseMapSource,
    cornerSlot: HTMLElement,
    overlayRoot: HTMLElement,
  ) {
    const { grid } = source;
    this.x0 = colToX(grid, -0.5);
    this.z0 = rowToZ(grid, -0.5);
    this.worldW = grid.width * grid.cellSize;
    this.worldH = grid.height * grid.cellSize;
    this.baked = bakeGround(source);

    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const px = uiConfig.map.cornerPx;
    this.corner = document.createElement('canvas');
    this.corner.className = 'hud-minimap';
    this.corner.width = this.corner.height = Math.round(px * dpr);
    this.corner.style.width = this.corner.style.height = `${px}px`;
    this.corner.setAttribute('aria-label', 'Map around the cart');
    cornerSlot.append(this.corner);
    this.cornerCtx = this.corner.getContext('2d')!;

    this.overlay = document.createElement('div');
    this.overlay.className = 'hud-fullmap';
    this.overlay.hidden = true;
    this.overlay.innerHTML = `<div class="hud-fullmap-title mn-sticker">Tee Time Links · <span class="mn-key">N</span> to close</div>`;
    this.full = document.createElement('canvas');
    this.full.setAttribute('aria-label', 'Course map');
    this.overlay.append(this.full);
    overlayRoot.append(this.overlay);
    this.fullCtx = this.full.getContext('2d')!;
  }

  get fullOpen(): boolean {
    return !this.overlay.hidden;
  }

  toggleFull(): void {
    this.overlay.hidden = !this.overlay.hidden;
    this.sinceFull = Infinity;
  }

  update(frameSeconds: number, pose: MapPose): void {
    this.sinceCorner += frameSeconds;
    if (this.sinceCorner >= 1 / uiConfig.map.cornerHz) {
      this.sinceCorner = 0;
      this.drawCorner(pose);
    }
    if (!this.overlay.hidden) {
      this.sinceFull += frameSeconds;
      if (this.sinceFull >= 1 / uiConfig.map.fullHz) {
        this.sinceFull = 0;
        this.drawFull(pose);
      }
    }
  }

  dispose(): void {
    this.corner.remove();
    this.overlay.remove();
  }

  /** Heading-up, centred on the cart, clipped to a disc. */
  private drawCorner(pose: MapPose): void {
    const ctx = this.cornerCtx;
    const size = this.corner.width;
    const half = size / 2;
    const scale = half / uiConfig.map.cornerRadiusM;
    // Turn the world so the cart's forward points up the canvas (world z is canvas y: north up).
    const turn = -Math.PI / 2 - Math.atan2(pose.forwardZ, pose.forwardX);
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const project = (wx: number, wz: number): [number, number] => {
      const dx = (wx - pose.x) * scale;
      const dz = (wz - pose.z) * scale;
      return [half + dx * cos - dz * sin, half + dx * sin + dz * cos];
    };

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#1e4d2b';
    ctx.fillRect(0, 0, size, size);
    ctx.translate(half, half);
    ctx.rotate(turn);
    ctx.scale(scale, scale);
    ctx.translate(-pose.x, -pose.z);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.baked, this.x0, this.z0, this.worldW, this.worldH);
    ctx.restore();

    const unit = size / uiConfig.map.cornerPx;
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half, 0, Math.PI * 2);
    ctx.clip();
    this.drawHoles(ctx, project, unit, pose.hole, false);
    ctx.restore();
    drawArrow(ctx, half, half, -Math.PI / 2, unit);
  }

  /** North-up, the whole course fitted into the window. */
  private drawFull(pose: MapPose): void {
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const cssSide = Math.floor(Math.min(innerWidth * 0.86, innerHeight * 0.78));
    const aspect = this.worldW / this.worldH;
    const cssW = aspect >= 1 ? cssSide : Math.round(cssSide * aspect);
    const cssH = aspect >= 1 ? Math.round(cssSide / aspect) : cssSide;
    if (this.full.width !== Math.round(cssW * dpr) || this.full.height !== Math.round(cssH * dpr)) {
      this.full.width = Math.round(cssW * dpr);
      this.full.height = Math.round(cssH * dpr);
      this.full.style.width = `${cssW}px`;
      this.full.style.height = `${cssH}px`;
    }
    const ctx = this.fullCtx;
    const scale = this.full.width / this.worldW;
    const project = (wx: number, wz: number): [number, number] => [(wx - this.x0) * scale, (wz - this.z0) * scale];
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.baked, 0, 0, this.full.width, this.full.height);
    this.drawHoles(ctx, project, dpr, pose.hole, true);
    const [cx, cy] = project(pose.x, pose.z);
    drawArrow(ctx, cx, cy, Math.atan2(pose.forwardZ, pose.forwardX), dpr * 1.3);
  }

  /** The clubhouse icon, tee discs with the hole number, flags on the greens, and the current hole's line. */
  private drawHoles(
    ctx: CanvasRenderingContext2D,
    project: (x: number, z: number) => [number, number],
    unit: number,
    current: HoleInfo | null,
    all: boolean,
  ): void {
    const r = (uiConfig.map.teePx / 2) * unit * (all ? 1.7 : 1);
    const site = this.source.clubhouse;
    if (site) drawHouse(ctx, ...project(site.x, site.z), uiConfig.map.clubhousePx * unit * (all ? 1.5 : 1));
    if (current) {
      const [ax, ay] = project(current.tee.x, current.tee.z);
      const [bx, by] = project(current.pin.x, current.pin.z);
      ctx.save();
      ctx.setLineDash([5 * unit, 4 * unit]);
      ctx.lineWidth = 2.5 * unit;
      ctx.strokeStyle = SUN;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.restore();
    }
    for (const hole of this.source.holes) {
      drawFlag(ctx, ...project(hole.pin.x, hole.pin.z), unit * (all ? 1.2 : 1));
    }
    ctx.font = `800 ${Math.round(r * 1.15)}px Rubik, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const hole of this.source.holes) {
      const [tx, ty] = project(hole.tee.x, hole.tee.z);
      const on = current?.number === hole.number;
      ctx.beginPath();
      ctx.arc(tx, ty, on ? r * 1.25 : r, 0, Math.PI * 2);
      ctx.fillStyle = on ? SUN : CREAM;
      ctx.fill();
      ctx.lineWidth = 2 * unit;
      ctx.strokeStyle = INK;
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.fillText(String(hole.number), tx, ty + 0.5 * unit);
    }
  }
}

/** The surface grid as an image: one material colour per cell, a touch darker so markers read. */
export function bakeGround(source: Pick<CourseMapSource, 'grid' | 'material' | 'materials'>): HTMLCanvasElement {
  const { grid, material, materials } = source;
  const scale = uiConfig.map.bakePx / Math.max(grid.width, grid.height);
  const w = Math.max(1, Math.round(grid.width * scale));
  const h = Math.max(1, Math.round(grid.height * scale));
  const palette = new Uint8ClampedArray(256 * 3);
  const shade = uiConfig.map.groundShade;
  for (const m of materials) {
    const hex = Number.parseInt(m.color.replace('#', ''), 16);
    palette[m.id * 3] = ((hex >> 16) & 255) * shade;
    palette[m.id * 3 + 1] = ((hex >> 8) & 255) * shade;
    palette[m.id * 3 + 2] = (hex & 255) * shade;
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(w, h);
  for (let j = 0; j < h; j++) {
    const row = Math.min(grid.height - 1, Math.floor(j / scale));
    for (let i = 0; i < w; i++) {
      const col = Math.min(grid.width - 1, Math.floor(i / scale));
      const id = material[row * grid.width + col]!;
      const o = (j * w + i) * 4;
      image.data[o] = palette[id * 3]!;
      image.data[o + 1] = palette[id * 3 + 1]!;
      image.data[o + 2] = palette[id * 3 + 2]!;
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** The cart: a cream arrow with an ink edge, pointing along `angle` (canvas radians, 0 = +x). */
function drawArrow(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, unit: number): void {
  const s = uiConfig.map.arrowPx * unit;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(s * 1.25, 0);
  ctx.lineTo(-s * 0.85, s * 0.8);
  ctx.lineTo(-s * 0.4, 0);
  ctx.lineTo(-s * 0.85, -s * 0.8);
  ctx.closePath();
  ctx.fillStyle = CLAY;
  ctx.fill();
  ctx.lineWidth = 2.5 * unit;
  ctx.strokeStyle = CREAM;
  ctx.stroke();
  ctx.restore();
}

/** A pin flag planted at (x, y). */
/** A little clubhouse, upright on screen whichever way the map turns: walls, roof and a door. */
function drawHouse(ctx: CanvasRenderingContext2D, x: number, y: number, width: number): void {
  const w = width / 2;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = width * 0.12;
  ctx.strokeStyle = INK;
  ctx.fillStyle = CREAM;
  ctx.beginPath();
  ctx.rect(x - w * 0.8, y - w * 0.2, w * 1.6, w * 1.1);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = CLAY;
  ctx.beginPath();
  ctx.moveTo(x - w, y - w * 0.15);
  ctx.lineTo(x, y - w);
  ctx.lineTo(x + w, y - w * 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.fillRect(x - w * 0.18, y + w * 0.3, w * 0.36, w * 0.6);
  ctx.restore();
}

function drawFlag(ctx: CanvasRenderingContext2D, x: number, y: number, unit: number): void {
  ctx.save();
  ctx.lineWidth = 1.6 * unit;
  ctx.strokeStyle = INK;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - 11 * unit);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x, y - 11 * unit);
  ctx.lineTo(x + 8 * unit, y - 8.5 * unit);
  ctx.lineTo(x, y - 6 * unit);
  ctx.closePath();
  ctx.fillStyle = CLAY;
  ctx.fill();
  ctx.restore();
}

