import type { ClubType } from "../physics/Ballistics";
import { clubRange } from "../sim/cannon";
import { NO_PICK, neutralIntent } from "../sim/intent";
import type { PlayerIntent } from "../sim/intent";
import type { InputSource } from "./InputSource";
import { createAimFeel } from "./aimAssist";
import type { AimFeel } from "./aimAssist";
import { GamepadSource } from "./GamepadSource";
import { KeyboardMouseSource } from "./KeyboardMouseSource";
import { TouchSource } from "./TouchSource";
import type { PadMenuEdges } from "./gamepadMapping";

/** Which input the player last used. Drives the pause rule, the glyphs, the touch controls and aim assist. */
export type ActiveInput = "keyboard" | "pad" | "touch";

/**
 * Keyboard and mouse, a gamepad, and touch, at once (Stage 4b; touch since shooting step 4). Any of
 * them drives the cart; none has to be chosen. Each tick all three are sampled and folded into one
 * intent (`mergeIntents`).
 *
 * `active` is whichever source last did anything, starting at the keyboard, or at touch on a device
 * whose main input is a touch screen. It is what `MatchScreen` asks before treating a lost pointer
 * lock as a pause: on a pad or a touch screen there is no lock to lose (spec §1, "Pointer lock does
 * not exist on iOS").
 */
export class MatchInput implements InputSource {
  readonly keyboard: KeyboardMouseSource;
  readonly pad = new GamepadSource();
  readonly touch: TouchSource;
  private readonly intent: PlayerIntent = neutralIntent();
  private readonly touchEdges: PadMenuEdges = { pause: false, map: false, horn: false };
  private readonly edges: PadMenuEdges = { pause: false, map: false, horn: false };
  active: ActiveInput;
  /**
   * How the aim help shapes this tick's aim, by device (`aimAssist.ts`'s `aimFeel`), written by the
   * match screen before `sample()`. Left alone it changes nothing.
   */
  readonly feel: AimFeel = createAimFeel();

  /** `touchFirst`: a touch screen is the device's main input (`(pointer: coarse)`), so touch starts active. */
  constructor(canvas: HTMLElement, options: { touchFirst?: boolean } = {}) {
    this.keyboard = new KeyboardMouseSource(canvas);
    this.touch = new TouchSource(canvas);
    this.active = options.touchFirst === true ? "touch" : "keyboard";
  }

  /** The player's mouse sensitivity setting. */
  set sensitivity(value: number) {
    this.keyboard.sensitivity = value;
  }

  /** The club equipped now, which the pad's L1/R1 step from, and whose span a touch drag's distance is a share of. */
  set club(value: ClubType) {
    this.pad.club = value;
    const range = clubRange(value);
    this.touch.rangeSpan = range.max - range.min;
  }

  /**
   * Reads the pad and the keyboard's state for this tick. Call once per tick, before `sample()` and
   * `menuEdges()`, paused or not, so a Start press is seen while the match is frozen.
   */
  poll(): void {
    this.pad.poll();
    // The keyboard before touch: a laptop with a touch screen keeps its keyboard layout while a key is
    // held, rather than flickering to the touch controls at every tap.
    if (this.pad.active) this.active = "pad";
    else if (this.keyboard.active) this.active = "keyboard";
    else if (this.touch.active) this.active = "touch";
  }

  sample(): PlayerIntent {
    return mergeIntents(this.keyboard.sample(), this.pad.sample(), this.touch.sample(), this.feel, this.active, this.intent);
  }

  /** Start, Select and the pad's horn this tick, and the touch layout's pause, map and horn. */
  menuEdges(): PadMenuEdges {
    return mergeMenuEdges(this.pad.menuEdges(), this.touch.pad.menuEdges(this.touchEdges), this.edges);
  }

  lockPointer(): void {
    if (this.active === "keyboard") this.keyboard.lockPointer();
  }

  endTick(): void {
    this.keyboard.endTick();
    this.pad.endTick();
    this.touch.endTick();
  }

  dispose(): void {
    this.keyboard.dispose();
    this.pad.dispose();
    this.touch.dispose();
  }
}

/**
 * One tick's intent from the keyboard and mouse (`k`), the pad (`p`) and touch (`t`), written into
 * `out`:
 * - axes: whichever is furthest from 0, so a source left at rest never cancels another;
 * - buttons: any;
 * - aim, turn and distance both: the sum, since a mouse, a stick and a finger are all deltas, each
 *   shaped by the aim help for its own device (`feel`);
 * - a club choice: the keyboard's, then touch's, then the pad's, if more than one made one this tick;
 * - a cart picked for Beginner's lock: touch's, the only source that names one;
 * - the device the help is tuned for: the one in use (`active`).
 *
 * Pure, so node can test it; `MatchInput.sample` is its one caller.
 */
export function mergeIntents(
  k: PlayerIntent,
  p: PlayerIntent,
  t: PlayerIntent,
  f: AimFeel,
  active: ActiveInput,
  out: PlayerIntent,
): PlayerIntent {
  out.throttle = pickAxis(pickAxis(k.throttle, p.throttle), t.throttle);
  out.steer = pickAxis(pickAxis(k.steer, p.steer), t.steer);
  out.brake = k.brake || p.brake || t.brake;
  out.fire = k.fire || p.fire || t.fire;
  out.cancelCharge = k.cancelCharge || p.cancelCharge || t.cancelCharge;
  out.callMortar = k.callMortar || p.callMortar || t.callMortar;
  out.nextTarget = k.nextTarget || p.nextTarget || t.nextTarget;
  out.pickTarget = t.pickTarget !== NO_PICK ? t.pickTarget : k.pickTarget !== NO_PICK ? k.pickTarget : p.pickTarget;
  out.toggleCaddie = k.toggleCaddie || p.toggleCaddie || t.toggleCaddie;
  // Bogey's pull acts only on a tick the stick or the finger is moving the aim: it helps a moving aim
  // settle, and never drags one the player has stopped.
  const padPull = p.aimDelta !== 0 || p.aimRangeDelta !== 0 ? f.padPull : 0;
  const touchPull = t.aimDelta !== 0 || t.aimRangeDelta !== 0 ? f.touchPull : 0;
  const pull = padPull + touchPull;
  out.aimDelta = k.aimDelta * f.mouseScale + p.aimDelta * f.padTurnScale + t.aimDelta * f.touchScale + f.turnToLead * pull;
  out.aimRangeDelta =
    k.aimRangeDelta * f.mouseScale + p.aimRangeDelta * f.padRangeScale + t.aimRangeDelta * f.touchScale + f.rangeToLead * pull;
  out.selectClub = k.selectClub ?? t.selectClub ?? p.selectClub;
  out.aimDevice = active === "pad" ? "pad" : active === "touch" ? "touch" : "mouse";
  return out;
}

/** The pad's (`p`) and touch's (`t`) match-screen buttons this tick, into `out`: either one's press counts. */
export function mergeMenuEdges(p: PadMenuEdges, t: PadMenuEdges, out: PadMenuEdges): PadMenuEdges {
  out.pause = p.pause || t.pause;
  out.map = p.map || t.map;
  out.horn = p.horn || t.horn;
  return out;
}

function pickAxis(a: number, b: number): number {
  return Math.abs(b) > Math.abs(a) ? b : a;
}
