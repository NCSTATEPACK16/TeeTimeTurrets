import { neutralIntent } from "../sim/intent";
import type { PlayerIntent } from "../sim/intent";

/**
 * Touch to intent (shooting spec §5, BACKLOG #34d), as a DOM-free state machine, so every decision
 * is tested in node the way `intentFromKeys` and `intentFromPad` are for keys and pads. The browser
 * shell (`TouchSource`) only forwards pointer events here, with the screen's size.
 *
 * The screen is split into Apple's two thumb regions: the left half drives and the right half aims.
 * The aim half is a relative touchpad, like a mouse under pointer lock: a finger dragged sideways
 * turns the cannon, and dragged up or down moves the landing ring farther or closer. Where the finger
 * lands does not matter, only how far it moves.
 *
 * Pixels are CSS pixels, which are points on an iPhone or iPad.
 */

/** Turret yaw per pixel dragged on the aim half, rad (spec §5): about twice the mouse's 0.0025. */
export const TOUCH_TURN_RAD_PER_PX = 0.0055;

/**
 * Landing distance per pixel dragged up or down, as a share of the club's aimable span: spec §5's
 * "range/300 per px". In the prototype (`docs/prototypes/shooting-lab/lab.js`, `gather`) a drag adds
 * -dy/300 to a distance counted in fractions of the range, and that is multiplied by
 * `span = hi - lo`, the club's aimable span. Here that span is `clubRange(club).max - .min`
 * (`sim/cannon.ts`): 46 m for the iron, 0.153 m a pixel, and 68.4 m for the driver, 0.228 m a pixel.
 * The putter is not aimed by distance. Up is farther, as with the mouse.
 */
export const TOUCH_RANGE_SPAN_PER_PX = 1 / 300;

/** No pointer: the id a slot holds while no finger is on it. Pointer ids are never negative. */
const NONE = -1;

export class TouchPad {
  /** The screen's width, px. The halves meet at half of it. */
  private width = 0;
  /** The aim half's finger, or `NONE`, and where it was at its last event. */
  private aimId = NONE;
  private aimX = 0;
  private aimY = 0;
  /** Pixels the aim half has been dragged since the last tick: right and down are positive. */
  private dragX = 0;
  private dragY = 0;
  /** A touch event arrived since the last tick. */
  private touched = false;
  private readonly intent: PlayerIntent = neutralIntent();

  /** The screen's width, px. The shell calls it at start and on every resize. */
  resize(width: number): void {
    this.width = width;
  }

  /**
   * A finger went down at (`x`, `y`). On the right half it becomes the aim finger, if there is not one
   * already; a second finger there is ignored rather than fighting the first.
   */
  down(id: number, x: number, y: number): void {
    this.touched = true;
    if (x < this.width / 2 || this.aimId !== NONE) return;
    this.aimId = id;
    this.aimX = x;
    this.aimY = y;
  }

  /** A finger moved. Only the aim finger's movement counts, as a delta from its last event. */
  move(id: number, x: number, y: number): void {
    this.touched = true;
    if (id !== this.aimId) return;
    this.dragX += x - this.aimX;
    this.dragY += y - this.aimY;
    this.aimX = x;
    this.aimY = y;
  }

  /** A finger lifted. Its last movement still counts this tick. */
  up(id: number, x: number, y: number): void {
    this.move(id, x, y);
    if (id === this.aimId) this.aimId = NONE;
  }

  /**
   * The browser took a finger back (`pointercancel`: a system gesture, an alert). It is let go with
   * no last movement, since its position is not reliable.
   */
  cancel(id: number): void {
    this.touched = true;
    if (id === this.aimId) this.aimId = NONE;
  }

  /** Every finger up, and nothing banked: the window lost focus mid-touch. */
  clear(): void {
    this.aimId = NONE;
    this.dragX = 0;
    this.dragY = 0;
  }

  /** True while a finger is down or one moved this tick: touch is the input in use. */
  get active(): boolean {
    return this.touched || this.aimId !== NONE;
  }

  /**
   * The intent for this tick. `rangeSpanM` is the club in hand's aimable span (`clubRange`), which a
   * drag's distance is a share of. `out` is reused, as `intentFromKeys`'s is; left out, the pad's own
   * object is.
   */
  sample(rangeSpanM: number, out: PlayerIntent = this.intent): PlayerIntent {
    out.throttle = 0;
    out.steer = 0;
    out.brake = false;
    out.fire = false;
    out.cancelCharge = false;
    out.selectClub = null;
    out.callMortar = false;
    out.nextTarget = false;
    out.toggleCaddie = false;
    out.aimDelta = this.dragX * TOUCH_TURN_RAD_PER_PX;
    // Screen Y grows downward, so a drag up is negative: farther.
    out.aimRangeDelta = -this.dragY * rangeSpanM * TOUCH_RANGE_SPAN_PER_PX;
    out.aimDevice = "touch";
    return out;
  }

  /** After `sample()`: this tick's movement is spent. */
  endTick(): void {
    this.dragX = 0;
    this.dragY = 0;
    this.touched = false;
  }
}
