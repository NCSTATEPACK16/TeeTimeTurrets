import type { ClubType } from "../physics/Ballistics";
import type { Handicap } from "../sim/handicap";
import type { MatchPhase } from "../sim/match";

/**
 * Which of the chips stacked by FIRE show this frame, and how (shooting spec §5, UI-SPEC H15). Apple's
 * touch guidance is to show only what can be used now, so each chip shows exactly while the sim would
 * act on its press. DOM-free, so node tests it against a real `Sim`; `touchControls.ts` draws it.
 *
 * - The clubs, while the cart is alive: a dead cart ignores a club choice (`Sim.stepRig`). In the
 *   countdown they show, since a club can be changed then.
 * - The driver, locked until level 2 (`Cart.driverLocked`), shows with a lock rather than hiding, so
 *   the player knows it is coming. The cart refuses it.
 * - The caddie, on Bogey and Beginner, outside Target Range, while alive: everywhere else the aim
 *   help is off and a press does nothing (`stepAssist`).
 * - The Mulligan Mortar, while one is held, the match is live and the cart alive: the only time
 *   `callMortar` acts.
 *
 * The horn, the map and pause always show while the controls do: each acts dead or alive.
 */
export interface TouchChips {
  /** The putter, iron and driver chips. */
  clubs: boolean;
  /** The club in hand: its chip is raised. */
  club: ClubType;
  /** The driver is locked until level 2: its chip shows a lock. */
  driverLocked: boolean;
  /** The caddie chip. */
  caddie: boolean;
  /** The caddie is on (`Assist.caddie`): its chip is lit. */
  caddieOn: boolean;
  /** The mortar chip. */
  mortar: boolean;
}

/** What `touchChips` reads: a `Sim` satisfies it. */
export interface ChipSim {
  readonly cart: {
    readonly dead: boolean;
    readonly equippedClub: ClubType;
    readonly driverLocked: boolean;
    readonly mortars: number;
  };
  readonly match: { readonly phase: MatchPhase };
  readonly handicap: Handicap;
  readonly mode: "battle" | "range";
  readonly assist: { readonly caddie: boolean };
}

export function createTouchChips(club: ClubType): TouchChips {
  return { clubs: false, club, driverLocked: false, caddie: false, caddieOn: false, mortar: false };
}

/** This frame's chips into `out`, which is reused: the match screen calls it every frame. */
export function touchChips(sim: ChipSim, out: TouchChips): TouchChips {
  const cart = sim.cart;
  const alive = !cart.dead;
  out.clubs = alive;
  out.club = cart.equippedClub;
  out.driverLocked = cart.driverLocked;
  out.caddie = alive && sim.handicap !== "scratch" && sim.mode !== "range";
  out.caddieOn = sim.assist.caddie;
  out.mortar = alive && cart.mortars > 0 && sim.match.phase === "live";
  return out;
}
