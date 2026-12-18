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
