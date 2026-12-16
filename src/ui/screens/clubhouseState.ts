import {
  CHASSIS_PAINTS,
  TIRE_OPTIONS,
  TURRET_SKINS,
  slotColorsFor,
  tireTypeFor,
} from "../../sim/loadout";
import type { Loadout } from "../../sim/loadout";
import { CLUB_STATS, ClubType } from "../../physics/Ballistics";
import { aimsRange, clubRange } from "../../sim/cannon";
import type { TireType } from "../../sim/entities/Cart";
import { DRIVER_UNLOCK_LEVEL, upgradeById } from "../../sim/upgrades";
import type { UpgradeId, UpgradeTiers } from "../../sim/upgrades";
import type { Profile } from "../../app/profile";

/**
 * Every decision the clubhouse makes, with no DOM. `ClubhouseScreen.ts` is the writer; this is
 * the part with logic worth testing, which is the same split `hudState.ts` uses.
 *
 * The model is **preview, then confirm**, because image 11 has a CONFIRM button. Clicking a
 * swatch repaints the cart on the turntable immediately and costs nothing; only CONFIRM spends
 * coins and equips. BACK throws the preview away. Anything else would charge a player for
 * looking.
 *
 * **Built from the profile** (Stage 8), owned set and all, and handing the updated profile back
 * through `profile`. Before Stage 8 the owned set was rebuilt from what was equipped, so a paint
 * bought and then swapped away from was for sale again on the next visit.
 *
 * **Upgrades buy at once**, outside preview-and-confirm: there is nothing to preview (Q7).
 */

export type Category = "skin" | "paint" | "tire";

export class ClubhouseState {
  private readonly owned = new Set<string>();
  private equippedLoadout: Loadout;
  private previewLoadout: Loadout;
  private balance: number;
  private readonly tiers: UpgradeTiers;
  private readonly level: number;
  private readonly xp: number;

  constructor(profile: Profile) {
    this.equippedLoadout = { ...profile.loadout };
    this.previewLoadout = { ...profile.loadout };
    this.balance = profile.coins;
    this.tiers = { ...profile.upgrades };
    this.level = profile.level;
    this.xp = profile.xp;
    // What the profile says was bought, and anything priced at zero.
    for (const option of [...CHASSIS_PAINTS, ...TURRET_SKINS, ...TIRE_OPTIONS]) {
      if (option.price === 0) this.owned.add(option.id);
    }
    for (const id of profile.owned) this.owned.add(id);
  }

  /** The profile as it now stands: what to save, and what the next visit is built from. */
  get profile(): Profile {
    const owned = [...CHASSIS_PAINTS, ...TURRET_SKINS, ...TIRE_OPTIONS]
      .filter((o) => o.price > 0 && this.owned.has(o.id))
      .map((o) => o.id);
    return {
      coins: this.balance,
      xp: this.xp,
      level: this.level,
      owned,
      loadout: { ...this.equippedLoadout },
      upgrades: { ...this.tiers },
    };
  }

  get driverUnlocked(): boolean {
    return this.level >= DRIVER_UNLOCK_LEVEL;
  }

  upgradeTier(id: UpgradeId): number {
    return this.tiers[id];
  }

  /** The next tier's price, or null once the upgrade is maxed. */
  nextUpgradePrice(id: UpgradeId): number | null {
    return upgradeById(id).tiers[this.tiers[id]]?.price ?? null;
  }

  /** Buy the next tier now. False, changing nothing, when maxed or unaffordable. */
  buyUpgrade(id: UpgradeId): boolean {
    const price = this.nextUpgradePrice(id);
    if (price === null || price > this.balance) return false;
    this.balance -= price;
    this.tiers[id] += 1;
    return true;
  }

  get coins(): number {
    return this.balance;
  }

  get equipped(): Readonly<Loadout> {
    return this.equippedLoadout;
  }

  get preview(): Readonly<Loadout> {
    return this.previewLoadout;
  }

  /** True while the preview differs from what is equipped -- what lights up CONFIRM. */
  get dirty(): boolean {
    const a = this.equippedLoadout;
    const b = this.previewLoadout;
    return a.paint !== b.paint || a.skin !== b.skin || a.tire !== b.tire;
  }

  /** Slot -> colour for the previewed loadout. Handed straight to `GolfClub.setSlotColors`. */
  get previewColors(): Record<string, number> {
    return slotColorsFor(this.previewLoadout);
  }

  get previewTire(): TireType {
    return tireTypeFor(this.previewLoadout);
  }

  /** Total price of everything previewed but not yet owned. Zero once everything is owned. */
  get pendingCost(): number {
    return this.pendingPurchases().reduce((sum, o) => sum + o.price, 0);
  }

  owns(id: string): boolean {
    return this.owned.has(id);
  }

  /** Owned already, or cheap enough to buy right now. */
  affordable(category: Category, id: string): boolean {
    const option = find(category, id);
    if (!option) return false;
    return this.owned.has(id) || option.price <= this.balance;
  }

  /** Preview an option. Costs nothing; unknown ids are ignored rather than blanking the cart. */
  select(category: Category, id: string): void {
    if (!find(category, id)) return;
    this.previewLoadout = { ...this.previewLoadout, [category]: id };
  }

  /**
   * Buy anything previewed and not owned, then equip. Returns false and changes nothing if the
   * player cannot afford the lot -- a partial purchase would equip half a look and bill for it.
   */
  confirm(): boolean {
    const cost = this.pendingCost;
    if (cost > this.balance) return false;
    this.balance -= cost;
    for (const option of this.pendingPurchases()) this.owned.add(option.id);
    this.equippedLoadout = { ...this.previewLoadout };
    return true;
  }

  /** BACK: discard the preview and go back to what is equipped. */
  cancel(): void {
    this.previewLoadout = { ...this.equippedLoadout };
  }

  private pendingPurchases(): { id: string; price: number }[] {
    const wanted: [Category, string][] = [
      ["paint", this.previewLoadout.paint],
      ["skin", this.previewLoadout.skin],
      ["tire", this.previewLoadout.tire],
    ];
    const out: { id: string; price: number }[] = [];
    for (const [category, id] of wanted) {
      if (this.owned.has(id)) continue;
      const option = find(category, id);
      if (option) out.push({ id: option.id, price: option.price });
    }
    return out;
  }
}

function find(
  category: Category,
  id: string,
): { readonly id: string; readonly price: number } | undefined {
  const list =
    category === "paint" ? CHASSIS_PAINTS : category === "skin" ? TURRET_SKINS : TIRE_OPTIONS;
  return list.find((o) => o.id === id);
}

/* ------------------------------------------------------------------------------------------- */

export interface StatBar {
  readonly label: string;
  /** 0..1, ready to be a width. Always "more is better", whatever the underlying unit. */
  readonly value: number;
  /** The real quantity, for a tooltip or a readout beside the bar. */
  readonly detail: string;
}

export interface ClubStatCard {
  readonly club: ClubType;
  readonly label: string;
  readonly bars: readonly StatBar[];
}

const CLUB_ORDER: readonly ClubType[] = [ClubType.Putter, ClubType.Iron, ClubType.Driver];

/**
 * Image 11's three bars per club, derived from `CLUB_STATS` and never retyped.
 *
 * POWER and RELOAD read straight off the table. RANGE reads the Range Cannon's range table
 * (`sim/cannon.ts`): the span a club can be aimed across, which is where the cannon will put the
 * shot, so the card and the shot cannot disagree. The table is integrated from the ballistics at
 * load over flat ground, never typed in; `cannon.test.ts` flies it as real balls. On a slope a shot
 * comes down nearer or farther, which the aim arc shows and a card cannot.
 *
 * The putter is not aimed: its worm burner skims to a first skip and rolls on, still a shot while
 * it is quick. Its bar is the skip, and its readout says it rolls.
 */
export function clubStatCards(): readonly ClubStatCard[] {
  const ranges = new Map<ClubType, number>();
  for (const club of CLUB_ORDER) ranges.set(club, clubRange(club).max);

  const maxPower = Math.max(...CLUB_ORDER.map((c) => CLUB_STATS[c].maxSpeed));
  const maxRange = Math.max(...ranges.values());
  const slowestReload = Math.max(...CLUB_ORDER.map((c) => CLUB_STATS[c].reloadSeconds));

  return CLUB_ORDER.map((club) => {
    const stats = CLUB_STATS[club];
    const range = ranges.get(club) ?? 0;
    return {
      club,
      label: club.toUpperCase(),
      bars: [
        {
          label: "POWER",
          value: stats.maxSpeed / maxPower,
          detail: `${stats.maxSpeed} m/s`,
        },
        {
          label: "RANGE",
          value: maxRange === 0 ? 0 : range / maxRange,
          detail: rangeDetail(club),
        },
        {
          // Inverted on purpose: a longer bar has to mean a better club, and a fast reload is
          // better. Drawing raw seconds would give the putter the shortest bar for its best stat.
          label: "RELOAD",
          value: slowestReload === 0 ? 0 : 1 - (stats.reloadSeconds - fastest()) / span(),
          detail: `${Number(stats.reloadSeconds.toFixed(2))} s`,
        },
      ],
    };
  });

  function fastest(): number {
    return Math.min(...CLUB_ORDER.map((c) => CLUB_STATS[c].reloadSeconds));
  }
  function span(): number {
    return Math.max(1e-6, slowestReload - fastest());
  }
}

/** The RANGE readout: the aimable span in whole metres, or for the putter, its skip and the roll. */
function rangeDetail(club: ClubType): string {
  const { min, max } = clubRange(club);
  return aimsRange(club) ? `${Math.round(min)}-${Math.round(max)} m` : `${Math.round(max)} m + roll`;
}
