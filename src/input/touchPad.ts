import { neutralIntent } from "../sim/intent";
import type { PlayerIntent } from "../sim/intent";

/**
 * Touch to intent (shooting spec §5, BACKLOG #34d), as a DOM-free state machine, so every decision
 * is tested in node the way `intentFromKeys` and `intentFromPad` are for keys and pads. The browser
 * shell (`TouchSource`) only forwards pointer events here, with the screen's size.
 *
 * The screen is split into Apple's two thumb regions: the left half drives and the right half aims.
 * - The drive half is a floating stick: it appears where the thumb lands, and pushing the thumb away
 *   from that spot is throttle (up) and steer (sideways), analogue, as a pad's left stick is.
 * - The aim half is a relative touchpad, like a mouse under pointer lock: a finger dragged sideways
 *   turns the cannon, and dragged up or down moves the landing ring farther or closer. Where the
 *   finger lands does not matter, only how far it moves.
 * Buttons on top of the halves (BRAKE) are named by the shell when a finger lands on one.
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

/**
 * How far the thumb pushes from where it landed for full throttle or steer, px. The stick's ring is
 * drawn this big round its knob's travel, about 2 cm across with the knob on an iPhone.
 */
export const STICK_RADIUS_PX = 56;

/**
 * Inside this distance from where the thumb landed, the stick reads exactly 0 on both axes, px. A
 * resting thumb rolls a pixel or two, and the cart's throttle spool restarts whenever the throttle
 * touches 0 or changes sign, so it must read exactly 0 rather than jitter round it (as
 * `gamepadMapping.ts`'s `STICK_DEADZONE` does for a pad).
 */
export const STICK_DEADZONE_PX = 8;

/** The buttons laid over the halves, by the name the shell reads off the element a finger lands on. */
export type TouchControl = "brake";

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
  /**
   * The drive half's thumb, or `NONE`; where the stick's centre is; and where the thumb is. The centre
   * starts where the thumb landed and is dragged along behind a thumb that pushes past
   * `STICK_RADIUS_PX`, so turning back answers at once however far the thumb has wandered.
   */
  private stickId = NONE;
  private stickOX = 0;
  private stickOY = 0;
  private stickX = 0;
  private stickY = 0;
  /** The finger on BRAKE, or `NONE`. */
  private brakeId = NONE;
  /** A touch event arrived since the last tick. */
  private touched = false;
  private readonly intent: PlayerIntent = neutralIntent();

  /** The screen's width, px. The shell calls it at start and on every resize. */
  resize(width: number): void {
    this.width = width;
  }

  /**
   * A finger went down at (`x`, `y`), on `control` if it landed on a button. Off the buttons, on the
   * left half it becomes the stick, centred where it landed, and on the right half the aim finger.
   * A second finger on a half that already has one is ignored rather than fighting the first.
   */
  down(id: number, x: number, y: number, control: TouchControl | null = null): void {
    this.touched = true;
    if (control === "brake") {
      if (this.brakeId === NONE) this.brakeId = id;
      return;
    }
    if (x < this.width / 2) {
      if (this.stickId !== NONE) return;
      this.stickId = id;
      this.stickOX = this.stickX = x;
      this.stickOY = this.stickY = y;
      return;
    }
    if (this.aimId !== NONE) return;
    this.aimId = id;
    this.aimX = x;
    this.aimY = y;
  }

  /** A finger moved: the aim finger's movement counts as a delta from its last event. */
  move(id: number, x: number, y: number): void {
    this.touched = true;
    if (id === this.stickId) {
      this.stickX = x;
      this.stickY = y;
      // Past the rim, the centre follows the thumb, so the knob stays on the rim.
      const dx = x - this.stickOX;
      const dy = y - this.stickOY;
      const d = Math.hypot(dx, dy);
      if (d > STICK_RADIUS_PX) {
        const k = (d - STICK_RADIUS_PX) / d;
        this.stickOX += dx * k;
        this.stickOY += dy * k;
      }
      return;
    }
    if (id !== this.aimId) return;
    this.dragX += x - this.aimX;
    this.dragY += y - this.aimY;
    this.aimX = x;
    this.aimY = y;
  }

  /** A finger lifted. Its last movement still counts this tick; a lifted thumb leaves the stick at rest. */
  up(id: number, x: number, y: number): void {
    this.move(id, x, y);
    this.release(id);
  }

  /**
   * The browser took a finger back (`pointercancel`: a system gesture, an alert). It is let go with
   * no last movement, since its position is not reliable.
   */
  cancel(id: number): void {
    this.touched = true;
    this.release(id);
  }

  /** Every finger up, and nothing banked: the window lost focus mid-touch. */
  clear(): void {
    this.aimId = NONE;
    this.stickId = NONE;
    this.brakeId = NONE;
    this.dragX = 0;
    this.dragY = 0;
  }

  /** True while a finger is down or one moved this tick: touch is the input in use. */
  get active(): boolean {
    return this.touched || this.aimId !== NONE || this.stickId !== NONE || this.brakeId !== NONE;
  }

  /** A thumb is on the stick: draw it, centred on (`stickCentreX`, `stickCentreY`), its knob `knobX`, `knobY` off it. */
  get stickDown(): boolean {
    return this.stickId !== NONE;
  }

  get stickCentreX(): number {
    return this.stickOX;
  }

  get stickCentreY(): number {
    return this.stickOY;
  }

  /** The knob's offset from the centre, px, inside `STICK_RADIUS_PX`. */
  get knobX(): number {
    return this.stickX - this.stickOX;
  }

  get knobY(): number {
    return this.stickY - this.stickOY;
  }

  /** A finger is on BRAKE: its pressed state. */
  get brakeDown(): boolean {
    return this.brakeId !== NONE;
  }

  private release(id: number): void {
    if (id === this.aimId) this.aimId = NONE;
    if (id === this.stickId) this.stickId = NONE;
    if (id === this.brakeId) this.brakeId = NONE;
  }

  /**
   * The intent for this tick. `rangeSpanM` is the club in hand's aimable span (`clubRange`), which a
   * drag's distance is a share of. `out` is reused, as `intentFromKeys`'s is; left out, the pad's own
   * object is.
   */
  sample(rangeSpanM: number, out: PlayerIntent = this.intent): PlayerIntent {
    out.throttle = 0;
    out.steer = 0;
    if (this.stickId !== NONE) {
      // Radial, as the pad's stick: the deadzone's edge is 0 and the rim is 1, in every direction.
      const dx = this.stickX - this.stickOX;
      const dy = this.stickY - this.stickOY;
      const d = Math.hypot(dx, dy);
      if (d > STICK_DEADZONE_PX) {
        const scale = Math.min(1, (d - STICK_DEADZONE_PX) / (STICK_RADIUS_PX - STICK_DEADZONE_PX)) / d;
        out.steer = dx * scale;
        // Screen Y grows downward: a push up is forward. Never -0, as the pad's stick.
        out.throttle = dy === 0 ? 0 : -dy * scale;
      }
    }
    out.brake = this.brakeId !== NONE;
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
