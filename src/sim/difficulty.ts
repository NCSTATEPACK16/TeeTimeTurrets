import type { CartKit } from "./upgrades";

/**
 * How hard the bots play, picked in Settings. `standard` is the game as it has always been, and is
 * an exact identity: every multiplier is 1 and the kit passes through untouched, so the golden
 * match does not move.
 *
 * - `family`: for a younger or newer player. Bots slew their turrets slower and scatter their
 *   shots much wider, and the player's cart is sturdier.
 * - `tough`: bots aim faster and tighter.
 *
 * The levers are the bots' own (`sim/bot.ts` scales aim rate and spread by `skill` already) plus
 * the player's health, because those change how a match *feels* without changing its rules.
 */
export type Difficulty = "family" | "standard" | "tough";

export const DIFFICULTIES: readonly Difficulty[] = ["family", "standard", "tough"];

export interface BotHandicap {
  /** Multiplies a bot's turret slew rate. */
  readonly aimRateScale: number;
  /** Multiplies a bot's shot spread, on top of its skill's own scale. */
  readonly spreadScale: number;
  /** Extra health on the player's cart, as a multiple of its kit's (rounded down). */
  readonly playerHealthScale: number;
}

export const BOT_HANDICAP: Readonly<Record<Difficulty, BotHandicap>> = {
  family: { aimRateScale: 0.55, spreadScale: 2.4, playerHealthScale: 1.5 },
  standard: { aimRateScale: 1, spreadScale: 1, playerHealthScale: 1 },
  tough: { aimRateScale: 1.3, spreadScale: 0.6, playerHealthScale: 1 },
};

/** The player's kit at a difficulty. `standard` returns the same object. */
export function kitAtDifficulty(kit: CartKit, difficulty: Difficulty): CartKit {
  const scale = BOT_HANDICAP[difficulty].playerHealthScale;
  if (scale === 1) return kit;
  return { ...kit, maxHealth: Math.floor(kit.maxHealth * scale) };
}
