import { describe, expect, it } from "vitest";
import { ClubType } from "../physics/Ballistics";
import { arenaFromHole } from "./arena";
import { fixedHoleSpec } from "./course";
import { CADDIE_HYSTERESIS_M, CADDIE_IRON_UNDER_M, CADDIE_PUTTER_UNDER_M, caddieClub } from "./handicap";
import { neutralIntent } from "./intent";
import { DEFAULT_KIT } from "./upgrades";
import { Sim } from "./world";

/**
 * Smoke for the caddie (shooting spec §6): it hands the club for the lead's range, putter under 24 m,
 * iron under 54, driver beyond, each line moved 2 m away from the club in hand so a lead on it keeps
 * the club; and it never hands a locked driver. First the bands on their own, then the caddie in a
 * real match, handing clubs to Beginner's lock as a bot charges the player's standing cart.
 */

/** The ranges, m, at which the caddie's club changed as a lead swept from `from` to `to`. */
function sweep(from: number, to: number, start: ClubType, driverLocked: boolean): { at: number; club: ClubType }[] {
  const changes: { at: number; club: ClubType }[] = [];
  let club = start;
  const step = from < to ? 0.25 : -0.25;
  for (let r = from; step > 0 ? r <= to : r >= to; r += step) {
    const next = caddieClub(r, club, driverLocked);
    if (next !== club) changes.push({ at: r, club: next });
    club = next;
  }
  return changes;
}

interface Tick {
  held: ClubType;
  leadClub: ClubType | null;
  leadRange: number;
}

/** Beginner against one bot charging the player's standing cart, the turret kept on the bot. */
async function chargingBot(driver: boolean): Promise<{ picks: ClubType[]; ticks: Tick[]; followed: boolean; handPickTurnsItOff: boolean }> {
  const sim = await Sim.create(arenaFromHole(fixedHoleSpec()), {
    botCount: 1,
    handicap: "beginner",
    kit: { ...DEFAULT_KIT, driver },
  });
  try {
    const cart = sim.cart;
    const bot = sim.rigs[1]!.cart;
    const intent = neutralIntent();
    const picks: ClubType[] = [];
    const ticks: Tick[] = [];
    let followed = true;
    const step = (selectClub: ClubType | null): { club: ClubType | null; amount: number }[] => {
      Object.assign(intent, neutralIntent());
      intent.selectClub = selectClub;
      const bearing = Math.atan2(bot.position.z - cart.position.z, bot.position.x - cart.position.x);
      intent.aimDelta = Math.atan2(Math.sin(bearing - cart.turretYaw), Math.cos(bearing - cart.turretYaw));
      const cursor = sim.events.cursor();
      sim.step(intent);
      const said: { club: ClubType | null; amount: number }[] = [];
      for (let s = cursor.begin(); s < sim.events.total; s++) {
        const e = sim.events.at(s)!;
        if (e.kind === "caddie") said.push({ club: e.club, amount: e.amount });
      }
      cursor.end();
      return said;
    };
    expect(sim.assist.caddie, "Beginner starts with the caddie on").toBe(true);
    // Until the caddie hands the putter, as the bot gets close.
    for (let tick = 0; tick < 300 && !picks.includes(ClubType.Putter); tick++) {
      for (const e of step(null)) {
        if (e.club === null) continue;
        picks.push(e.club);
        if (cart.equippedClub !== e.club) followed = false;
      }
      const lead = sim.assist.lead;
      ticks.push({ held: cart.equippedClub, leadClub: lead.ok ? lead.club : null, leadRange: lead.range });
    }
    // Picking a club by hand turns the caddie off, says so, and the caddie hands nothing after it.
    const said = step(ClubType.Iron);
    let kept = true;
    for (let i = 0; i < 30; i++) {
      for (const e of step(null)) if (e.club !== null) kept = false;
      if (cart.equippedClub !== ClubType.Iron) kept = false;
    }
    const handPickTurnsItOff = !sim.assist.caddie && said.some((e) => e.club === null && e.amount === 0) && kept;
    return { picks, ticks, followed, handPickTurnsItOff };
  } finally {
    sim.dispose();
  }
}

describe("the caddie", () => {
  it("switches its bands 2 m past each line, both ways, and skips a locked driver", () => {
    // The spec's numbers, written out: lines at 24 and 54 m, each 2 m past on the way out and back.
    // Swept in quarter metres, so going down the first range under a line is a quarter under it.
    expect(sweep(0, 100, ClubType.Putter, false)).toEqual([
      { at: 26, club: ClubType.Iron },
      { at: 56, club: ClubType.Driver },
    ]);
    expect(sweep(100, 0, ClubType.Driver, false)).toEqual([
      { at: 51.75, club: ClubType.Iron },
      { at: 21.75, club: ClubType.Putter },
    ]);
    expect(sweep(0, 100, ClubType.Putter, true)).toEqual([{ at: 26, club: ClubType.Iron }]);
    expect(sweep(100, 0, ClubType.Iron, true)).toEqual([{ at: 21.75, club: ClubType.Putter }]);
  });

  it("hands each club in a match as the lead closes, holding the club in hand across the line", async () => {
    const free = await chargingBot(true);
    const locked = await chargingBot(false);
    const show = (t: Tick[], held: ClubType, lo: number, hi: number): string =>
      t
        .filter((x) => x.held === held && x.leadClub === held && x.leadRange >= lo && x.leadRange < hi)
        .map((x) => x.leadRange.toFixed(1))
        .join(" ");
    const h = CADDIE_HYSTERESIS_M;
    const driverAcross = show(free.ticks, ClubType.Driver, CADDIE_IRON_UNDER_M - h, CADDIE_IRON_UNDER_M);
    const ironAcross = show(free.ticks, ClubType.Iron, CADDIE_PUTTER_UNDER_M - h, CADDIE_PUTTER_UNDER_M);
    const ironForDriver = show(locked.ticks, ClubType.Iron, CADDIE_IRON_UNDER_M + h, Infinity);
    console.log(
      `picks: ${free.picks.join(" > ")}; driver locked: ${locked.picks.join(" > ")}\n` +
        `driver kept for leads under ${CADDIE_IRON_UNDER_M} m: ${driverAcross}\n` +
        `iron kept for leads under ${CADDIE_PUTTER_UNDER_M} m: ${ironAcross}\n` +
        `driver locked, iron for leads in the driver's band: ${ironForDriver}`,
    );

    expect(free.picks).toEqual([ClubType.Driver, ClubType.Iron, ClubType.Putter]);
    expect(free.followed, "the club in hand did not follow a pick").toBe(true);
    expect(driverAcross, "the driver was not kept across its line").not.toBe("");
    expect(ironAcross, "the iron was not kept across its line").not.toBe("");

    expect(locked.picks).toEqual([ClubType.Iron, ClubType.Putter]);
    expect(locked.ticks.some((t) => t.held === ClubType.Driver || t.leadClub === ClubType.Driver)).toBe(false);
    expect(ironForDriver, "no lead fell in the driver's band, so the lock was never tested").not.toBe("");

    expect(free.handPickTurnsItOff, "a club picked by hand left the caddie on").toBe(true);
  });
});
