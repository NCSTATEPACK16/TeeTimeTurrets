import { describe, expect, it } from "vitest";
import { createAimFeel } from "../input/aimAssist";
import { mergeIntents, mergeMenuEdges } from "../input/MatchInput";
import { TouchPad } from "../input/touchPad";
import type { TouchControl } from "../input/touchPad";
import { ClubType } from "../physics/Ballistics";
import { arenaFromHole } from "../sim/arena";
import { fixedHoleSpec } from "../sim/course";
import { neutralIntent } from "../sim/intent";
import type { SimOptions } from "../sim/world";
import { Sim } from "../sim/world";
import { DEFAULT_KIT } from "../sim/upgrades";
import { createTouchChips, touchChips } from "./touchChips";

/**
 * Smoke for the chips stacked by FIRE (shooting spec §5, UI-SPEC H15): a club chip equips its club and
 * the cart refuses a locked driver; the caddie chip turns the caddie on and off and shows only where
 * the aim help is on; the mortar chip shows only while a mortar is held and calls it in; the horn,
 * the map and pause each come out of the menu edges once. Through `MatchInput`'s merge into a real
 * `Sim`, read off what the sim keeps and the events it pushes.
 */

const WIDTH = 844;
/** Where the chips are on a phone, px: on the right half, over the aim pad. */
const AT: Readonly<Record<string, { x: number; y: number }>> = {
  putter: { x: 696, y: 218 },
  iron: { x: 752, y: 218 },
  driver: { x: 808, y: 218 },
  caddie: { x: 640, y: 218 },
  mortar: { x: 584, y: 218 },
  horn: { x: 88, y: 34 },
  map: { x: 666, y: 38 },
  pause: { x: 34, y: 34 },
};

async function rig(options: SimOptions = {}) {
  const sim = await Sim.create(arenaFromHole(fixedHoleSpec()), { botCount: 0, ...options });
  const pad = new TouchPad();
  pad.resize(WIDTH);
  const idle = neutralIntent();
  const merged = neutralIntent();
  const feel = createAimFeel();
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      sim.step(mergeIntents(idle, idle, pad.sample(46), feel, "touch", merged));
      pad.endTick();
    }
  };
  /** A finger taps `chip`: down, a tick, up. */
  const tap = (chip: TouchControl, id = 7): void => {
    const p = AT[chip]!;
    pad.down(id, p.x, p.y, chip);
    tick();
    pad.up(id, p.x, p.y);
    tick();
  };
  const chips = createTouchChips(sim.cart.equippedClub);
  return { sim, pad, tick, tap, chips: () => touchChips(sim, chips) };
}

describe("touch chips", () => {
  it("equips the club tapped, refuses a locked driver, and neither aims nor drives", async () => {
    const { sim, pad, tick, tap, chips } = await rig({ handicap: "bogey" });
    try {
      expect(chips().clubs).toBe(true);
      expect(chips().driverLocked).toBe(false);
      for (const [chip, club] of [
        ["iron", ClubType.Iron],
        ["putter", ClubType.Putter],
        ["driver", ClubType.Driver],
        ["iron", ClubType.Iron],
      ] as const) {
        // Every tap is a change, so none passes by already being in hand.
        expect(sim.cart.equippedClub).not.toBe(club);
        tap(chip);
        expect(sim.cart.equippedClub).toBe(club);
        expect(chips().club).toBe(club);
      }
      // A finger resting on a chip and sliding is the chip's: no turn, no distance, no throttle.
      const yaw = sim.cart.turretYaw;
      const range = sim.cart.aimRange;
      pad.down(3, AT.iron!.x, AT.iron!.y, "iron");
      pad.move(3, AT.iron!.x - 40, AT.iron!.y - 40);
      const intent = pad.sample(46);
      expect([intent.aimDelta, intent.aimRangeDelta, intent.throttle, intent.steer]).toEqual([0, 0, 0, 0]);
      tick();
      pad.up(3, AT.iron!.x - 40, AT.iron!.y - 40);
      tick();
      expect([sim.cart.turretYaw, sim.cart.aimRange]).toEqual([yaw, range]);
    } finally {
      sim.dispose();
    }

    const locked = await rig({ kit: { ...DEFAULT_KIT, driver: false } });
    try {
      expect(locked.chips().driverLocked).toBe(true);
      const start = locked.sim.cart.equippedClub;
      const other = start === ClubType.Iron ? ClubType.Putter : ClubType.Iron;
      locked.tap(other === ClubType.Iron ? "iron" : "putter");
      expect(locked.sim.cart.equippedClub).toBe(other);
      locked.tap("driver");
      expect(locked.sim.cart.equippedClub).toBe(other);
    } finally {
      locked.sim.dispose();
    }
  });

  it("turns the caddie on and off where the aim help is on, and hides it where it is not", async () => {
    const { sim, tap, chips } = await rig({ handicap: "bogey" });
    try {
      expect(chips().caddie).toBe(true);
      const start = sim.assist.caddie;
      tap("caddie");
      expect(sim.assist.caddie).toBe(!start);
      expect(chips().caddieOn).toBe(!start);
      tap("caddie");
      expect(sim.assist.caddie).toBe(start);
      sim.setHandicap("scratch");
      expect(chips().caddie).toBe(false);
    } finally {
      sim.dispose();
    }

    const range = await rig({ handicap: "beginner", mode: "range" });
    try {
      expect(range.chips().caddie).toBe(false);
    } finally {
      range.sim.dispose();
    }
  });

  it("shows the mortar chip only while one is held and live, and calls it in", async () => {
    const countdown = await rig({ countdownS: 3 });
    try {
      // Test setup, not game code: the player has earned a mortar.
      countdown.sim.cart.mortars = 1;
      expect(countdown.chips().clubs).toBe(true);
      expect(countdown.chips().mortar).toBe(false);
    } finally {
      countdown.sim.dispose();
    }

    const { sim, tap, chips } = await rig();
    try {
      expect(chips().mortar).toBe(false);
      sim.cart.mortars = 1;
      expect(chips().mortar).toBe(true);
      const cursor = sim.events.cursor();
      tap("mortar");
      let called = 0;
      for (let s = cursor.begin(); s < sim.events.total; s++) {
        const e = sim.events.at(s)!;
        if (e.kind === "mortarCalled" && e.actor === 0) called++;
      }
      cursor.end();
      expect(called).toBe(1);
      expect(sim.cart.mortars).toBe(0);
      expect(chips().mortar).toBe(false);
    } finally {
      sim.dispose();
    }

    // A wreck: nothing it could press shows.
    const dead = touchChips(
      {
        cart: { dead: true, equippedClub: ClubType.Iron, driverLocked: false, mortars: 1 },
        match: { phase: "live" },
        handicap: "beginner",
        mode: "battle",
        assist: { caddie: true },
      },
      createTouchChips(ClubType.Iron),
    );
    expect([dead.clubs, dead.caddie, dead.mortar]).toEqual([false, false, false]);
  });

  it("gives the horn, the map and pause once each, through the menu edges", () => {
    const pad = new TouchPad();
    pad.resize(WIDTH);
    const none = { pause: false, map: false, horn: false };
    const touch = { pause: false, map: false, horn: false };
    const out = { pause: false, map: false, horn: false };
    const read = () => ({ ...mergeMenuEdges(none, pad.menuEdges(touch), out) });
    expect(read()).toEqual({ pause: false, map: false, horn: false });
    for (const chip of ["horn", "map", "pause"] as const) {
      const p = AT[chip]!;
      pad.down(9, p.x, p.y, chip);
      expect(read()).toEqual({ ...none, [chip]: true });
      // Still held: once per press, not once per tick.
      expect(read()).toEqual(none);
      pad.up(9, p.x, p.y);
      expect(read()).toEqual(none);
    }
    // Neither the horn, the map nor pause is in the intent: they are the match screen's.
    pad.down(9, AT.horn!.x, AT.horn!.y, "horn");
    const intent = pad.sample(46);
    expect([intent.fire, intent.brake, intent.callMortar, intent.toggleCaddie, intent.selectClub]).toEqual([
      false,
      false,
      false,
      false,
      null,
    ]);
  });
});
