import type { AimDevice, Handicap } from "../sim/handicap";

/**
 * Aim assist for the pad (Stage 4b, spec §2.2): the right stick turns the turret slower while it
 * is lined up on a visible enemy, so a twin-stick player can hold a target a mouse player would
 * simply click on. It only ever **scales** the aim the pad emits. It reads where the carts are and
 * which enemies the player can see, and writes nothing back. The sim, the bots, the golden and a
 * future server never know it exists, and keyboard and mouse never get it (`MatchInput`).
 *
 * Measured from the turret's yaw, not the screen centre: the chase camera sits 0.7 m to the
 * turret's right (`CHASE_SIDE`), so the middle of the screen is not where a shot goes.
 *
 * Pure and allocation-free, so it runs every tick and is tested in node.
 *
 * Since the handicap (shooting spec §6) this is Scratch's: Bogey's feel near the lead replaces it,
 * and Beginner has none (`aimFeel`, below).
 */

/** Inside this angle either side of an enemy, the stick slows. About 9°. */
export const ASSIST_CONE_RAD = 0.15;
/** The stick's rate dead on an enemy: 40% of what the player asked for. */
export const ASSIST_MIN_SCALE = 0.4;
/** Further than this, nothing slows: about the iron's reach. */
export const ASSIST_RANGE_M = 70;

/** One cart the player might be aiming at. */
export interface AssistTarget {
  x: number;
  z: number;
  /** An enemy, alive, and in the player's line of sight right now. */
  eligible: boolean;
}

/**
 * The factor to multiply the pad's `aimDelta` by this tick: 1 away from every eligible target,
 * falling linearly to `ASSIST_MIN_SCALE` on the nearest one's bearing. `count` targets of
 * `targets` are read, so a caller can keep one fixed array.
 */
export function aimAssistScale(
  turretYaw: number,
  fromX: number,
  fromZ: number,
  targets: readonly AssistTarget[],
  count: number,
): number {
  let scale = 1;
  for (let i = 0; i < count; i++) {
    const t = targets[i]!;
    if (!t.eligible) continue;
    const dx = t.x - fromX;
    const dz = t.z - fromZ;
    const d = Math.hypot(dx, dz);
    if (d > ASSIST_RANGE_M || d < 1e-6) continue;
    const off = Math.abs(wrap(Math.atan2(dz, dx) - turretYaw));
    if (off >= ASSIST_CONE_RAD) continue;
    const s = ASSIST_MIN_SCALE + (1 - ASSIST_MIN_SCALE) * (off / ASSIST_CONE_RAD);
    if (s < scale) scale = s;
  }
  return scale;
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Bogey's aim feel by device (shooting spec §6): how much of the aim gets through with the ring on
 * the focus's lead, and how far toward the lead a moving aim is pulled each tick. A mouse is not
 * pulled: it is precise enough, and a pull under a hand reads as the game fighting it.
 */
export const BOGEY_FEEL: Readonly<Record<AimDevice, { readonly friction: number; readonly pull: number }>> = {
  mouse: { friction: 0.7, pull: 0 },
  pad: { friction: 0.45, pull: 0.07 },
  touch: { friction: 0.5, pull: 0.12 },
};

/** Bogey slows the aim while the ring is within this of the lead, m: all of the friction on it, none at the edge. */
export const BOGEY_SLOW_M = 2.5;

/** Bogey pulls a moving aim toward the lead while the ring is within this of it, m. */
export const BOGEY_PULL_M = 8;

/** How the help shapes the player's aim this tick, by source. Read by `MatchInput.sample`. */
export interface AimFeel {
  /** Multiplies the mouse's and the keys' turn and distance. */
  mouseScale: number;
  /** Multiplies the pad's turn. */
  padTurnScale: number;
  /** Multiplies the pad's distance. */
  padRangeScale: number;
  /** The share of `turnToLead` and `rangeToLead` added on a tick the pad is aiming: Bogey's pull. */
  padPull: number;
  /** Multiplies a finger's turn and distance on the touch aim half. */
  touchScale: number;
  /** As `padPull`, on a tick a finger is aiming. */
  touchPull: number;
  /** From the aim to the lead: the turn, rad, and the distance, m. */
  turnToLead: number;
  rangeToLead: number;
}

export function createAimFeel(): AimFeel {
  return { mouseScale: 1, padTurnScale: 1, padRangeScale: 1, padPull: 0, touchScale: 1, touchPull: 0, turnToLead: 0, rangeToLead: 0 };
}

/** The focus's lead as the aim feel reads it. */
export interface FeelLead {
  /** There is one this tick, for the club in hand. */
  has: boolean;
  /** How far the shot in hand lands from it, m (`assist.ts`'s `aimMiss`). */
  miss: number;
  /** The turn, rad, and the distance, m, from the aim to it. */
  turn: number;
  range: number;
}

/**
 * The aim feel for this tick, one help per handicap rather than two stacked:
 * - Scratch: the pad's slowdown on a visible enemy, as it has always been (`padScale`, from
 *   `aimAssistScale`), on the turn only. Nothing else.
 * - Bogey: with the ring within `BOGEY_SLOW_M` of the focus's lead, every device's turn and distance
 *   slow toward its friction; within `BOGEY_PULL_M`, a moving pad or finger aim is pulled toward the
 *   lead. This replaces the Scratch slowdown, which never applies on Bogey.
 * - Beginner: none. The turret lines the shot up itself (`assist.ts`).
 *
 * Touch on Scratch is a finger's own, as the mouse is: the Scratch slowdown is the pad's, from before
 * the handicap, and touch did not exist then.
 */
export function aimFeel(handicap: Handicap, padScale: number, lead: FeelLead, out: AimFeel): AimFeel {
  out.mouseScale = 1;
  out.padTurnScale = handicap === "scratch" ? padScale : 1;
  out.padRangeScale = 1;
  out.padPull = 0;
  out.touchScale = 1;
  out.touchPull = 0;
  out.turnToLead = 0;
  out.rangeToLead = 0;
  if (handicap !== "bogey" || !lead.has) return out;
  out.mouseScale = slowed(BOGEY_FEEL.mouse.friction, lead.miss);
  out.padTurnScale = slowed(BOGEY_FEEL.pad.friction, lead.miss);
  out.padRangeScale = out.padTurnScale;
  out.touchScale = slowed(BOGEY_FEEL.touch.friction, lead.miss);
  if (lead.miss < BOGEY_PULL_M) {
    out.padPull = BOGEY_FEEL.pad.pull;
    out.touchPull = BOGEY_FEEL.touch.pull;
    out.turnToLead = lead.turn;
    out.rangeToLead = lead.range;
  }
  return out;
}

/** `friction` with the ring on the lead, rising to 1 at `BOGEY_SLOW_M`. */
function slowed(friction: number, miss: number): number {
  if (miss >= BOGEY_SLOW_M) return 1;
  return friction + (1 - friction) * (miss / BOGEY_SLOW_M);
}
