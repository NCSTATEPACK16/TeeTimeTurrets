import { ClubType } from "../physics/Ballistics";

/**
 * How much help the player's aim gets, by golf name (shooting spec §6). A setting, saved with the
 * others (`app/settings.ts`), and handed to the match as `SimOptions.handicap`:
 *
 * - `scratch`: no help. The aim is the player's own, as it has always been.
 * - `bogey`: the lead ring on the target nearest the ring, aim that slows near it, and a little draw.
 * - `beginner`: lock-on, a turret that lines the shot up by itself, the caddie, and more draw.
 *
 * Bots get none of it: it is the player's. The sim's default is `scratch`, so a match made without
 * one plays exactly as before, which is what keeps the arena golden still.
 */
export type Handicap = "scratch" | "bogey" | "beginner";

export const HANDICAPS: readonly Handicap[] = ["scratch", "bogey", "beginner"];

/**
 * The handicap a player starts on (spec §6, "Default for"): Bogey with a mouse or a pad, Beginner
 * where touch is the main input, since aiming with a thumb on glass is the hardest of the three.
 */
export function defaultHandicap(touchFirst: boolean): Handicap {
  return touchFirst ? "beginner" : "bogey";
}

/**
 * The draw's cap, m/s² (spec §6): the most a shot is bent toward where its target will be. The
 * prototype's numbers. It rescues a near miss after a cart speeds up or brakes; it cannot chase one
 * that has turned away, and Scratch gets none.
 */
export const DRAW_CAP: Readonly<Record<Handicap, number>> = { scratch: 0, bogey: 2.0, beginner: 4.5 };

/** Bogey shows the lead of the target whose lead is nearest the ring, and only within this, m. */
export const BOGEY_FOCUS_M = 9;

/** A Bogey shot draws only toward the target whose lead the ring sits on within this, m. */
export const BOGEY_DRAW_M = 3;

/** Bogey looks for a lead among targets within this angle either side of the turret, rad (45°). */
export const BOGEY_CONE_RAD = Math.PI / 4;

/**
 * What the player is aiming with, which sets how much help each handicap gives (spec §6's tuning
 * table): a thumb on glass needs more than a stick, and a stick more than a mouse. Part of the
 * intent (`PlayerIntent.aimDevice`), so a replay plays the help it was played with.
 */
export type AimDevice = "mouse" | "pad" | "touch";

export interface BeginnerTuning {
  /** A target is locked by itself when its lead is within this of the turret, rad. */
  readonly coneRad: number;
  /** How fast the turret turns itself onto the lock's lead during a shot, rad/s. */
  readonly slewRadPerS: number;
}

const DEG = Math.PI / 180;

/** Beginner's lock-on, by device: the prototype's measured numbers. Touch is step 4's. */
export const BEGINNER_TUNING: Readonly<Record<AimDevice, BeginnerTuning>> = {
  mouse: { coneRad: 18 * DEG, slewRadPerS: 2.4 },
  pad: { coneRad: 24 * DEG, slewRadPerS: 3.0 },
  touch: { coneRad: 28 * DEG, slewRadPerS: 3.5 },
};

/** Candidates for a lock are looked at this far outside the cone by bearing, rad, before their lead is solved. */
export const BEGINNER_CONE_MARGIN_RAD = 10 * DEG;

/** A lock is scored by how far its lead is off the turret, rad, plus this per metre of range: near wins a tie. */
export const BEGINNER_RANGE_WEIGHT = 0.003;

/** Next target (Tab) looks this far either side of the turret, rad. */
export const BEGINNER_CYCLE_CONE_RAD = 60 * DEG;

/** A lock more than this far off the turret is let go at once, rad. */
export const BEGINNER_HOLD_RAD = 60 * DEG;

/** A lock with no lead to shoot at (out of range, out of sight) is let go after this long, s. */
export const BEGINNER_LOST_S = 0.35;

/** How fast the ring's distance winds onto the lock's lead during a shot, m/s. */
export const BEGINNER_RANGE_RATE_M_PER_S = 70;

/** The shot is lined up when the aim is within this of the lead's bearing, rad (0.8°)... */
export const BEGINNER_READY_RAD = 0.8 * DEG;

/** ...and the ring within this of the lead's distance, m. */
export const BEGINNER_READY_M = 1.5;

/** A shot let go before it is lined up waits for the turret this long at most, s. */
export const BEGINNER_WAIT_S = 0.4;

/**
 * A locked shot leaves this fraction of the club's own aim cone (`ClubStats.spreadDeg`) off its line,
 * drawn from the match's seeded stream: lock-on that never misses would be an aimbot, and the draw
 * pulls most of it back in.
 */
export const BEGINNER_SPREAD = 0.35;

/**
 * The caddie (spec §6) hands the club for the lead's range: the putter under this, m...
 */
export const CADDIE_PUTTER_UNDER_M = 24;

/** ...the iron under this, and the driver beyond, m. */
export const CADDIE_IRON_UNDER_M = 54;

/** Each line moves this far away from the club in hand, m, so a lead sitting on it does not flicker the pick. */
export const CADDIE_HYSTERESIS_M = 2;

/**
 * Whether the caddie starts on: never for Scratch, which ignores C; on for Beginner; off for Bogey,
 * where C turns it on. Picking a club by hand turns it off.
 */
export function caddieStartsOn(handicap: Handicap): boolean {
  return handicap === "beginner";
}

/**
 * The caddie's club for a lead `rangeM` away, with `current` in hand. A line sits
 * `CADDIE_HYSTERESIS_M` farther out when the club in hand is the one below it, and nearer when it is
 * the one above, so the club in hand is kept across the line until the lead is clear of it. A locked
 * driver is never handed: the iron covers its band.
 */
export function caddieClub(rangeM: number, current: ClubType, driverLocked: boolean): ClubType {
  const putterUnder = CADDIE_PUTTER_UNDER_M + (current === ClubType.Putter ? CADDIE_HYSTERESIS_M : -CADDIE_HYSTERESIS_M);
  const ironUnder = CADDIE_IRON_UNDER_M + (current === ClubType.Driver ? -CADDIE_HYSTERESIS_M : CADDIE_HYSTERESIS_M);
  if (rangeM < putterUnder) return ClubType.Putter;
  if (rangeM < ironUnder || driverLocked) return ClubType.Iron;
  return ClubType.Driver;
}
