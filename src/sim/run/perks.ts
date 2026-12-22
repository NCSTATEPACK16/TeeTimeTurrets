/**
 * The upgrades a run offers, one of three after each hole. They last the run and stack. The stat ones
 * are written onto the cart through `applyKit`, over what the player already owns; the shot ones are
 * read where the shot is resolved (`shots.ts`, `critters.ts`).
 */
import type { Cart } from "../entities/Cart";
import type { CartKit } from "../upgrades";

export type PerkId = "reload" | "bag" | "armor" | "split" | "skip" | "divot" | "mortar" | "repair";

export interface Perk {
  readonly id: PerkId;
  readonly name: string;
  readonly note: string;
  /** The most times it can be taken. */
  readonly max: number;
}

export const PERKS: readonly Perk[] = [
  { id: "reload", name: "Quick Hands", note: "Reload 25% faster", max: 3 },
  { id: "bag", name: "Tour Bag", note: "Carry 50 more balls, and get them now", max: 2 },
  { id: "armor", name: "Roll Cage", note: "3 more health", max: 3 },
  { id: "split", name: "Split Shot", note: "Every shot fires 2 extra balls", max: 2 },
  { id: "skip", name: "Skip Shot", note: "A ball that bonks a gopher skips on to the next one", max: 3 },
  { id: "divot", name: "Deep Divots", note: "Iron and mortar splashes reach wider and hit harder", max: 2 },
  { id: "mortar", name: "Standing Order", note: "Start every hole with a Mulligan Mortar", max: 1 },
  { id: "repair", name: "Pit Crew", note: "Full repair after every hole", max: 1 },
];

export type PerkLevels = Record<PerkId, number>;

export function noPerks(): PerkLevels {
  return { reload: 0, bag: 0, armor: 0, split: 0, skip: 0, divot: 0, mortar: 0, repair: 0 };
}

/** Three different upgrades that can still be taken, as indices into `PERKS`; -1 where there are none. */
export function dealPerks(levels: PerkLevels, random: () => number, out: Int32Array): void {
  for (let slot = 0; slot < out.length; slot++) {
    let open = 0;
    for (let i = 0; i < PERKS.length; i++) if (canTake(levels, out, slot, i)) open++;
    let pick = Math.floor(random() * open);
    out[slot] = -1;
    for (let i = 0; i < PERKS.length; i++) {
      if (!canTake(levels, out, slot, i)) continue;
      if (pick-- === 0) {
        out[slot] = i;
        break;
      }
    }
  }
}

function canTake(levels: PerkLevels, dealt: Int32Array, slot: number, i: number): boolean {
  for (let s = 0; s < slot; s++) if (dealt[s] === i) return false;
  return levels[PERKS[i]!.id] < PERKS[i]!.max;
}

/**
 * The cart's stats from what the player owns plus the run's upgrades. Health keeps its place on the
 * bar: `applyKit` refills it, and an upgrade is not a free repair beyond the health it adds.
 */
export function applyPerkStats(cart: Cart, kit: CartKit, levels: PerkLevels): void {
  const before = cart.health.hp;
  const grew = kit.maxHealth + 3 * levels.armor - cart.health.max;
  cart.applyKit(
    kit.tire,
    kit.maxHealth + 3 * levels.armor,
    kit.maxAmmo + 50 * levels.bag,
    kit.reloadScale * 0.75 ** levels.reload,
    kit.driver,
  );
  cart.health.hp = Math.min(cart.health.max, before + Math.max(0, grew));
}
