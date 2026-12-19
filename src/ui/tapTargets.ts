import { NO_PICK } from "../sim/intent";

/**
 * Where each bot's cart is on screen this frame, so a tap can name it (shooting spec §5 and §6, "tap
 * the target": Beginner's lock). Filled from the nameplate projections as the plates are placed
 * (`MatchScreen.drawNameplates`): each cart is a capsule on screen from its position, the middle of
 * its body, up to its plate, `TAP_RADIUS_M` round at the cart's distance and never under
 * `TAP_MIN_RADIUS_PX`, so the cart and its plate are both the target.
 *
 * The UI only names the cart under the finger, through `PlayerIntent.pickTarget`; the sim decides
 * whether it can be locked. DOM-free and three-free: the projection is passed in, the game's
 * (`RenderScene.projectToScreen`) or, in the smoke, the same arithmetic on a node camera.
 */

/** A world point to screen pixels; false when it is off the view. */
export type ProjectToScreen = (x: number, y: number, z: number, out: { x: number; y: number }) => boolean;

/** How far round a cart's centre line a tap still names it, m: about half a cart's length. */
export const TAP_RADIUS_M = 1.4;
/** A far cart's capsule is never thinner than this round, px: a 56 px target, over Apple's 44 pt. */
export const TAP_MIN_RADIUS_PX = 28;

export class TapTargets {
  /** Per bot: the body's end of the capsule, the plate's end, its radius, px, and whether it is on screen. */
  private readonly ax: Float32Array;
  private readonly ay: Float32Array;
  private readonly bx: Float32Array;
  private readonly by: Float32Array;
  private readonly r: Float32Array;
  private readonly on: Uint8Array;
  private readonly point = { x: 0, y: 0 };

  constructor(bots: number) {
    this.ax = new Float32Array(bots);
    this.ay = new Float32Array(bots);
    this.bx = new Float32Array(bots);
    this.by = new Float32Array(bots);
    this.r = new Float32Array(bots);
    this.on = new Uint8Array(bots);
  }

  /**
   * Bot `i`'s cart, at (`x`, `y`, `z`) with its plate `plateLiftM` above, through `project`. A cart
   * whose body is off the view cannot be tapped this frame.
   */
  place(i: number, project: ProjectToScreen, x: number, y: number, z: number, plateLiftM: number): void {
    const p = this.point;
    if (!project(x, y, z, p)) {
      this.on[i] = 0;
      return;
    }
    const ax = p.x;
    const ay = p.y;
    // The plate end, and the scale at the cart's distance from the line between them; with the plate
    // off the top of the view, the body alone at the least radius.
    const plate = project(x, y + plateLiftM, z, p);
    const bx = plate ? p.x : ax;
    const by = plate ? p.y : ay;
    const pxPerM = Math.hypot(bx - ax, by - ay) / Math.max(1e-6, plateLiftM);
    this.ax[i] = ax;
    this.ay[i] = ay;
    this.bx[i] = bx;
    this.by[i] = by;
    this.r[i] = Math.max(TAP_MIN_RADIUS_PX, TAP_RADIUS_M * pxPerM);
    this.on[i] = 1;
  }

  /** Bot `i` cannot be tapped this frame: it is out, or there is no frame yet. */
  hide(i: number): void {
    this.on[i] = 0;
  }

  /**
   * The cart under (`x`, `y`), px, as a rig index (bot `i` is rig `i + 1`), or `NO_PICK` on open
   * ground. Where capsules overlap, the one whose centre line is nearest the finger.
   */
  pick(x: number, y: number): number {
    let best = NO_PICK;
    let bestD = Infinity;
    for (let i = 0; i < this.on.length; i++) {
      if (this.on[i] === 0) continue;
      const d = distanceToSegment(x, y, this.ax[i]!, this.ay[i]!, this.bx[i]!, this.by[i]!);
      if (d <= this.r[i]! && d < bestD) {
        bestD = d;
        best = i + 1;
      }
    }
    return best;
  }
}

function distanceToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
