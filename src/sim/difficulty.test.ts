import { describe, expect, it } from "vitest";
import { neutralIntent } from "../input/InputSource";
import { Cart } from "./entities/Cart";
import { mulberry32 } from "./rng";
import { BOT_FIRE_RANGE, computeBotIntent, createBotMind } from "./bot";
import { BOT_HANDICAP, kitAtDifficulty } from "./difficulty";
import { DEFAULT_KIT } from "./upgrades";

/** One tick's turret slew for a bot aiming at a target well off its bearing, at a difficulty. */
function slew(handicap: (typeof BOT_HANDICAP)["standard"] | null): number {
  const bot = new Cart({ position: { x: 0, y: 0, z: 0 }, heading: 0, maxHealth: 8 });
  const out = neutralIntent();
  const mind = handicap === null ? createBotMind(0.5) : createBotMind(0.5, handicap);
  // Target 90 degrees off the turret, inside fire range: the bot slews at its full rate.
  computeBotIntent(bot, { x: 0, z: BOT_FIRE_RANGE - 2, dead: false }, 1 / 60, mulberry32(7), out, mind);
  return Math.abs(out.aimDelta);
}

describe("difficulty", () => {
  it("leaves standard exactly as it was, and makes family bots slower and the player sturdier", () => {
    // Standard is an identity: the same kit object, and the same slew as a mind with no handicap.
    expect(kitAtDifficulty(DEFAULT_KIT, "standard")).toBe(DEFAULT_KIT);
    expect(slew(BOT_HANDICAP.standard)).toBe(slew(null));

    expect(slew(BOT_HANDICAP.family)).toBeLessThan(slew(BOT_HANDICAP.standard));
    expect(slew(BOT_HANDICAP.tough)).toBeGreaterThan(slew(BOT_HANDICAP.standard));
    expect(kitAtDifficulty(DEFAULT_KIT, "family").maxHealth).toBeGreaterThan(DEFAULT_KIT.maxHealth);
  });
});
