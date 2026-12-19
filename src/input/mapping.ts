import { ClubType } from "../physics/Ballistics";
import { neutralIntent } from "./InputSource";
import type { PlayerIntent } from "./InputSource";

/**
 * Keys to intent, as a pure function so the binding table is testable with no DOM. The browser
 * shell around it only has to collect three things: which keys (and mouse buttons, as
 * `Mouse0`/`Mouse2`) are held, which went down this tick, and how far the pointer (and the wheel)
 * moved: sideways turns the turret, up and down moves the landing ring.
 */

/**
 * Turret yaw per tick from the keyboard. Expressed per-tick rather than per-second because the
 * caller is the fixed 60 Hz step and nothing else may call this -- the pointer's own delta
 * arrives per-tick for the same reason. Roughly 1.6 rad/s, matching the Phase 0 aim rate.
 */
const TURRET_KEY_STEP = 1.6 / 60;
/**
 * Landing distance per tick from the keyboard, metres: 30 m/s, so R or V sweeps the iron's whole
 * span in about a second and a half. Per-tick for the same reason as the turret step.
 */
export const RANGE_KEY_STEP = 30 / 60;

/** The trigger: the left mouse button, Space for standing still, and F under the WASD hand. */
const FIRE = ["Mouse0", "Space", "KeyF"];
/** The landing ring out and in. Not R/F as the shooting spec first had it: F already fires. */
const FARTHER = ["KeyR"];
const CLOSER = ["KeyV"];

const FORWARD = ["KeyW", "ArrowUp"];
const REVERSE = ["KeyS", "ArrowDown"];
const LEFT = ["KeyA", "ArrowLeft"];
const RIGHT = ["KeyD", "ArrowRight"];

const CLUB_KEYS: Readonly<Record<string, ClubType>> = {
  Digit1: ClubType.Putter,
  Digit2: ClubType.Iron,
  Digit3: ClubType.Driver,
};

/**
 * `out` lets the caller reuse one object across ticks, per the AGENTS.md no-allocation rule;
 * omitting it allocates, which is what tests want and the hot loop must not do.
 *
 * Opposed keys cancel to zero rather than letting the last one checked win: holding W and S
 * together during a panic stop should coast, not lurch in whichever direction the `if` chain
 * happened to test second.
 */
export function intentFromKeys(
  keysDown: ReadonlySet<string>,
  keysPressedThisTick: ReadonlySet<string>,
  pointerAimDelta: number,
  out: PlayerIntent = neutralIntent(),
  pointerRangeDelta = 0,
): PlayerIntent {
  out.throttle = axis(keysDown, FORWARD, REVERSE);
  out.steer = axis(keysDown, RIGHT, LEFT);
  out.brake = keysDown.has("ShiftLeft") || keysDown.has("ShiftRight");
  // F as well as Space: Space is the natural trigger when standing still, but it is awkward to
  // hold while the same hand is on WASD, so driving and firing at once wants a key under the
  // fingers already there.
  // The left mouse button is the main trigger; the keys stay for anyone not on a mouse. Mouse
  // buttons arrive as `Mouse<button>` codes in the same sets as keys, so this stays one table.
  // A press counts as held for the tick it arrived in, so a tap shorter than a tick -- down and up
  // between two samples -- still reaches the cart as a press and, a tick later, a release.
  out.fire = FIRE.some((k) => keysDown.has(k) || keysPressedThisTick.has(k));
  // Edge-triggered: a held right button cancels once, and the cart then waits for the trigger to
  // be let go before charging again.
  out.cancelCharge = keysPressedThisTick.has("Mouse2");
  // G calls in a held Mulligan Mortar (Stage 3.5c), on the press only. F would have been the
  // obvious key, but F already fires.
  out.callMortar = keysPressedThisTick.has("KeyG");
  // The aim help's two keys, on the press: Tab moves Beginner's lock to the next target, C turns the
  // caddie on or off.
  out.nextTarget = keysPressedThisTick.has("Tab");
  out.toggleCaddie = keysPressedThisTick.has("KeyC");

  const keyTurn = (bool(keysDown.has("KeyE")) - bool(keysDown.has("KeyQ"))) * TURRET_KEY_STEP;
  out.aimDelta = pointerAimDelta + keyTurn;
  out.aimRangeDelta = pointerRangeDelta + axis(keysDown, FARTHER, CLOSER) * RANGE_KEY_STEP;

  out.selectClub = null;
  for (const code of Object.keys(CLUB_KEYS)) {
    if (keysPressedThisTick.has(code)) {
      out.selectClub = CLUB_KEYS[code]!;
      break;
    }
  }

  return out;
}

function axis(keys: ReadonlySet<string>, positive: readonly string[], negative: readonly string[]): number {
  return bool(positive.some((k) => keys.has(k))) - bool(negative.some((k) => keys.has(k)));
}

function bool(v: boolean): number {
  return v ? 1 : 0;
}
