import { ClubType } from "../physics/Ballistics";
import { NO_PICK, neutralIntent } from "../sim/intent";
import type { PlayerIntent } from "../sim/intent";
import type { PadMenuEdges } from "./gamepadMapping";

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
 * Buttons on top of the halves are named by the shell when a finger lands on one:
 * - FIRE (the spec's SWING): a tap fires; held, the putter streams and the iron and driver fill the
 *   gauge and fire on release, as the mouse button and R2 do. A finger dragged while it holds FIRE
 *   aims as the aim half does, so one thumb can hold a shot and nudge its ring (Apple's
 *   hold-and-drag-to-aim).
 * - CANCEL appears while a gauge fills: letting the FIRE finger go on it backs the shot off. The
 *   spec's "drag off the button" would back off every shot whose ring was nudged by dragging, so it
 *   is a place to let go instead, far enough up and left of FIRE that no nudge reaches it.
 * - BRAKE is held like a pedal.
 * - A tap on either half, a finger down and up again within `TAP_MAX_TICKS` having moved less than
 *   `TAP_SLOP_PX`, names the cart under it, if any, for Beginner's lock (`pickTarget`; spec §5 "tap
 *   the target"). The shell's `picker` says which cart is where; the sim decides whether it locks.
 *   A tap fires nothing: only FIRE does.
 * - The chips stacked by FIRE act on the press: a club (putter, iron, driver; the cart refuses a locked
 *   driver), the caddie on or off, and a held Mulligan Mortar called in. The horn, the map and pause
 *   are the match screen's, as the pad's Y, Select and Start are, so they come out of `menuEdges`,
 *   not the intent.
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

/** A finger that moves less than this from where it landed, px, and lifts in time, is a tap. */
export const TAP_SLOP_PX = 10;

/** A tap lifts within this many ticks of landing: 0.3 s. Longer is a hold, on the stick or the aim pad. */
export const TAP_MAX_TICKS = 18;

/** The buttons laid over the halves, by the name the shell reads off the element a finger lands on. */
export type TouchControl =
  | "brake"
  | "fire"
  | "cancel"
  | "putter"
  | "iron"
  | "driver"
  | "caddie"
  | "mortar"
  | "horn"
  | "map"
  | "pause";

/** A club chip's club. */
const CHIP_CLUB: Readonly<Partial<Record<TouchControl, ClubType>>> = {
  putter: ClubType.Putter,
  iron: ClubType.Iron,
  driver: ClubType.Driver,
};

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
  /** The finger holding FIRE, or `NONE`, and where it was at its last event: it aims as it drags. */
  private fireId = NONE;
  private fireX = 0;
  private fireY = 0;
  /** FIRE went down since the last tick: a tap shorter than a tick still fires. */
  private firePressed = false;
  /** Back off this tick: the FIRE finger let go on CANCEL, CANCEL was tapped, or the browser took the finger. */
  private backOff = false;
  /** A chip or screen button pressed since the last tick: what it asks for, once. */
  private club: ClubType | null = null;
  private caddie = false;
  private mortar = false;
  private readonly menu: PadMenuEdges = { pause: false, map: false, horn: false };
  /** The finger on a chip or screen button, and which: its pressed state. */
  private chipId = NONE;
  private chip: TouchControl | null = null;
  /** Where CANCEL is on screen while it shows, px; `cancelW` 0 while it does not. */
  private cancelX = 0;
  private cancelY = 0;
  private cancelW = 0;
  private cancelH = 0;
  /** Where the aim finger and the stick's thumb landed, px, and the ticks each has been down: for a tap. */
  private aimDownX = 0;
  private aimDownY = 0;
  private aimTicks = 0;
  private stickDownX = 0;
  private stickDownY = 0;
  private stickTicks = 0;
  /** A tap since the last tick, and where it lifted, px. */
  private tapped = false;
  private tapX = 0;
  private tapY = 0;
  /**
   * The rig whose cart is at (`x`, `y`) on screen, or `NO_PICK`: set by the shell from where the
   * nameplates put the carts (`ui/tapTargets.ts`). Until it is, a tap names nothing.
   */
  picker: (x: number, y: number) => number = () => NO_PICK;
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
    if (control === "fire") {
      if (this.fireId !== NONE) return;
      this.fireId = id;
      this.fireX = x;
      this.fireY = y;
      this.firePressed = true;
      return;
    }
    if (control === "cancel") {
      this.backOff = true;
      return;
    }
    if (control !== null) {
      this.chipId = id;
      this.chip = control;
      const club = CHIP_CLUB[control];
      if (club !== undefined) this.club = club;
      else if (control === "caddie") this.caddie = true;
      else if (control === "mortar") this.mortar = true;
      else if (control === "horn") this.menu.horn = true;
      else if (control === "map") this.menu.map = true;
      else if (control === "pause") this.menu.pause = true;
      return;
    }
    if (x < this.width / 2) {
      if (this.stickId !== NONE) return;
      this.stickId = id;
      this.stickOX = this.stickX = this.stickDownX = x;
      this.stickOY = this.stickY = this.stickDownY = y;
      this.stickTicks = 0;
      return;
    }
    if (this.aimId !== NONE) return;
    this.aimId = id;
    this.aimX = this.aimDownX = x;
    this.aimY = this.aimDownY = y;
    this.aimTicks = 0;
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
    if (id === this.fireId) {
      this.dragX += x - this.fireX;
      this.dragY += y - this.fireY;
      this.fireX = x;
      this.fireY = y;
      return;
    }
    if (id !== this.aimId) return;
    this.dragX += x - this.aimX;
    this.dragY += y - this.aimY;
    this.aimX = x;
    this.aimY = y;
  }

  /**
   * A finger lifted. Its last movement still counts this tick; a lifted thumb leaves the stick at rest.
   * The FIRE finger let go on CANCEL backs the shot off; let go anywhere else, it lets the shot go. A
   * finger on either half that barely moved and lifted in time was a tap.
   */
  up(id: number, x: number, y: number): void {
    this.move(id, x, y);
    if (id === this.fireId && this.onCancel(x, y)) this.backOff = true;
    if (id === this.aimId) this.tapIf(this.aimDownX, this.aimDownY, this.aimTicks, x, y);
    if (id === this.stickId) this.tapIf(this.stickDownX, this.stickDownY, this.stickTicks, x, y);
    this.release(id);
  }

  private tapIf(fromX: number, fromY: number, ticks: number, x: number, y: number): void {
    if (ticks > TAP_MAX_TICKS || Math.hypot(x - fromX, y - fromY) >= TAP_SLOP_PX) return;
    this.tapped = true;
    this.tapX = x;
    this.tapY = y;
  }

  /**
   * The browser took a finger back (`pointercancel`: a system gesture, an alert). It is let go with
   * no last movement, since its position is not reliable. A shot it held is backed off: the player
   * did not choose to let it go.
   */
  cancel(id: number): void {
    this.touched = true;
    if (id === this.fireId) this.backOff = true;
    this.release(id);
  }

  /** Every finger up, and nothing banked: the window lost focus mid-touch. A held shot backs off. */
  clear(): void {
    if (this.fireId !== NONE) this.backOff = true;
    this.aimId = NONE;
    this.stickId = NONE;
    this.brakeId = NONE;
    this.fireId = NONE;
    this.firePressed = false;
    this.chipId = NONE;
    this.chip = null;
    this.tapped = false;
    this.dragX = 0;
    this.dragY = 0;
  }

  /**
   * Where CANCEL is on screen, px, while it shows; `width` 0 when it does not. The shell reads it off
   * the element as the FIRE finger moves.
   */
  setCancelZone(x: number, y: number, width: number, height: number): void {
    this.cancelX = x;
    this.cancelY = y;
    this.cancelW = width;
    this.cancelH = height;
  }

  /** True while a finger is down or one moved this tick: touch is the input in use. */
  get active(): boolean {
    return (
      this.touched ||
      this.aimId !== NONE ||
      this.stickId !== NONE ||
      this.brakeId !== NONE ||
      this.fireId !== NONE ||
      this.chipId !== NONE
    );
  }

  /** The chip or screen button a finger is on now, for its pressed state; null for none. */
  get chipDown(): TouchControl | null {
    return this.chip;
  }

  /**
   * The horn, the map and pause, pressed since the last call: the match screen's, not the cart's. Read
   * once a tick, paused or not, as `GamepadSource.menuEdges` is; reading spends them.
   */
  menuEdges(out: PadMenuEdges): PadMenuEdges {
    out.pause = this.menu.pause;
    out.map = this.menu.map;
    out.horn = this.menu.horn;
    this.menu.pause = false;
    this.menu.map = false;
    this.menu.horn = false;
    return out;
  }

  /** A finger holds FIRE: its pressed state, and while a gauge fills, CANCEL shows. */
  get fireDown(): boolean {
    return this.fireId !== NONE;
  }

  /** `id` is the finger holding FIRE. The shell refreshes CANCEL's zone for it. */
  isFire(id: number): boolean {
    return id !== NONE && id === this.fireId;
  }

  /** The FIRE finger is over CANCEL now: letting go would back off. CANCEL shows it. */
  get overCancel(): boolean {
    return this.fireId !== NONE && this.onCancel(this.fireX, this.fireY);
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
    if (id === this.fireId) this.fireId = NONE;
    if (id === this.chipId) {
      this.chipId = NONE;
      this.chip = null;
    }
  }

  private onCancel(x: number, y: number): boolean {
    return this.cancelW > 0 && x >= this.cancelX && x <= this.cancelX + this.cancelW && y >= this.cancelY && y <= this.cancelY + this.cancelH;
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
    // Held, or pressed since the last tick: a tap down and up between two ticks is still a press, and
    // a tick later a release. A FIRE finger let go on CANCEL is let go in the same tick as the back
    // off, so nothing fires. One still down when CANCEL is tapped holds on: the cart's back off then
    // waits for it to lift (`CartIntent.cancelCharge`) rather than starting a fresh shot.
    out.fire = this.fireId !== NONE || (this.firePressed && !this.backOff);
    out.cancelCharge = this.backOff;
    out.selectClub = this.club;
    out.callMortar = this.mortar;
    out.nextTarget = false;
    out.pickTarget = this.tapped ? this.picker(this.tapX, this.tapY) : NO_PICK;
    out.toggleCaddie = this.caddie;
    out.aimDelta = this.dragX * TOUCH_TURN_RAD_PER_PX;
    // Screen Y grows downward, so a drag up is negative: farther. Never -0, as the throttle.
    out.aimRangeDelta = this.dragY === 0 ? 0 : -this.dragY * rangeSpanM * TOUCH_RANGE_SPAN_PER_PX;
    out.aimDevice = "touch";
    return out;
  }

  /** After `sample()`: this tick's movement and presses are spent, and each finger down is a tick older. */
  endTick(): void {
    if (this.aimId !== NONE) this.aimTicks++;
    if (this.stickId !== NONE) this.stickTicks++;
    this.tapped = false;
    this.dragX = 0;
    this.dragY = 0;
    this.touched = false;
    this.firePressed = false;
    this.backOff = false;
    this.club = null;
    this.caddie = false;
    this.mortar = false;
  }
}
