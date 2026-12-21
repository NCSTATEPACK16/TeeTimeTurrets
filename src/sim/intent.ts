import type { ClubType } from "../physics/Ballistics";
import type { CartIntent } from "./entities/Cart";
import type { AimDevice } from "./handicap";

/** `PlayerIntent.pickTarget` naming no cart: the field's default, which changes nothing. */
export const NO_PICK = -1;

/**
 * One tick of what a cart's driver wants: the cart's own controls plus a club choice.
 *
 * It lives in the sim rather than in `src/input/**` because the sim consumes it -- `Sim.step`, the
 * bot AI and a future server all speak it -- and the dependency has to run from the input layer
 * into the sim, never the other way. `input/InputSource.ts` re-exports it for the sources that
 * produce it.
 */
export interface PlayerIntent extends CartIntent {
  /** A club to switch to this tick, or null to keep the equipped one. */
  selectClub: ClubType | null;
  /**
   * Call in a held Mulligan Mortar this tick (Stage 3.5c): an edge, not a hold. Nothing happens
   * without one, and the countdown drops it.
   */
  callMortar: boolean;
  /** Beginner's lock moves to the next target to the right this tick (Tab): an edge. */
  nextTarget: boolean;
  /**
   * Beginner's lock moves to this rig this tick, or `NO_PICK` for none: the cart the player tapped,
   * named by the UI from where the carts are on screen (shooting spec §5, "tap the target"). An edge.
   * The UI only names a cart; the help decides whether it can be locked (`assist.ts`): alive, an
   * enemy in sight, near enough the turret, with a lead. Every other handicap ignores it.
   */
  pickTarget: number;
  /** Turn the caddie on or off this tick (C): an edge. Scratch has no caddie and ignores it. */
  toggleCaddie: boolean;
  /** What the player is aiming with: it sets how much the handicap helps (`handicap.ts`). */
  aimDevice: AimDevice;
}

/** A fresh idle intent: no throttle, no steer, nothing held. */
export function neutralIntent(): PlayerIntent {
  return {
    throttle: 0,
    steer: 0,
    brake: false,
    aimDelta: 0,
    aimRangeDelta: 0,
    fire: false,
    cancelCharge: false,
    waitForAim: false,
    selectClub: null,
    callMortar: false,
    nextTarget: false,
    pickTarget: NO_PICK,
    toggleCaddie: false,
    aimDevice: "mouse",
  };
}

/** Writes every field of `from` into `to`, so a step can change a copy and leave the caller's intent alone. */
export function copyIntent(from: PlayerIntent, to: PlayerIntent): PlayerIntent {
  to.throttle = from.throttle;
  to.steer = from.steer;
  to.brake = from.brake;
  to.aimDelta = from.aimDelta;
  to.aimRangeDelta = from.aimRangeDelta;
  to.fire = from.fire;
  to.cancelCharge = from.cancelCharge;
  to.waitForAim = from.waitForAim === true;
  to.selectClub = from.selectClub;
  to.callMortar = from.callMortar;
  to.nextTarget = from.nextTarget;
  to.pickTarget = from.pickTarget;
  to.toggleCaddie = from.toggleCaddie;
  to.aimDevice = from.aimDevice;
  return to;
}
