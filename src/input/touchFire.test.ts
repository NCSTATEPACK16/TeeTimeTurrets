import { describe, expect, it } from "vitest";
import { ClubType } from "../physics/Ballistics";
import { arenaFromHole } from "../sim/arena";
import { clubRange } from "../sim/cannon";
import { fixedHoleSpec } from "../sim/course";
import { neutralIntent } from "../sim/intent";
import { Sim } from "../sim/world";
import { createAimFeel } from "./aimAssist";
import { mergeIntents } from "./MatchInput";
import { TouchPad } from "./touchPad";

/**
 * Smoke for FIRE and CANCEL (shooting spec §5): a tap fires once; a hold fills the iron's gauge and
 * fires on release, flushed when let go as it fills; a finger dragged while it holds FIRE nudges the
 * held ring; and letting go on CANCEL backs the shot off without firing. Counted off the sim's own
 * `shot` events from a real `Sim`, through `MatchInput`'s merge: what the HUD, the sound and the
 * scoreboard all read.
 */

const WIDTH = 844;
/** Where FIRE and CANCEL are, px, as the layout puts them on a phone: CANCEL well up and left. */
const FIRE = { x: 770, y: 316 };
const CANCEL = { x: 560, y: 120, w: 72, h: 72 };

async function rig() {
  const sim = await Sim.create(arenaFromHole(fixedHoleSpec()), { botCount: 0 });
  const pad = new TouchPad();
  pad.resize(WIDTH);
  const idle = neutralIntent();
  const merged = neutralIntent();
  const feel = createAimFeel();
  const range = clubRange(ClubType.Iron);
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      sim.step(mergeIntents(idle, idle, pad.sample(range.max - range.min), feel, "touch", merged));
      pad.endTick();
    }
  };
  /** Ticks `n`, and the player's shots in them, flushed or not. */
  const shotsIn = (n: number): { shots: number; flushed: number } => {
    const cursor = sim.events.cursor();
    tick(n);
    let shots = 0;
    let flushed = 0;
    for (let s = cursor.begin(); s < sim.events.total; s++) {
      const e = sim.events.at(s)!;
      if (e.kind !== "shot" || e.actor !== 0) continue;
      shots++;
      if (e.amount > 0) flushed++;
    }
    cursor.end();
    return { shots, flushed };
  };
  const hold = (club: ClubType): void => {
    sim.step({ ...neutralIntent(), selectClub: club });
    while (!sim.cart.canFire) tick();
  };
  return { sim, pad, tick, shotsIn, hold, span: range.max - range.min };
}

describe("touch FIRE and CANCEL", () => {
  it("fires once for a tap, with the putter and with the iron", async () => {
    const { sim, pad, shotsIn, hold } = await rig();
    try {
      for (const club of [ClubType.Putter, ClubType.Iron]) {
        hold(club);
        // Down and up between two ticks: still a shot, and only one.
        pad.down(1, FIRE.x, FIRE.y, "fire");
        pad.up(1, FIRE.x, FIRE.y);
        expect(shotsIn(60).shots).toBe(1);
      }
    } finally {
      sim.dispose();
    }
  });

  it("fills the iron's gauge while held, nudges its ring as the finger drags, and flushes on release", async () => {
    const { sim, pad, tick, shotsIn, hold, span } = await rig();
    try {
      hold(ClubType.Iron);
      pad.down(2, FIRE.x, FIRE.y, "fire");
      // 0.3 s fills the gauge; held, nothing has left yet.
      expect(shotsIn(18).shots).toBe(0);
      expect(sim.cart.charge).toBe(1);
      expect(sim.cart.flushReady).toBe(true);
      // The thumb slides 30 px up on FIRE: the held ring moves 30 * span/300 farther. To 5e-6 m, not
      // to the bit: a held ring is solved back from its spot on the ground each tick.
      const ring = sim.cart.aimRange;
      pad.move(2, FIRE.x, FIRE.y - 30);
      tick();
      expect(sim.cart.aimRange - ring).toBeCloseTo(30 * (span / 300), 5);
      // Let go inside the flush window: one shot, flushed.
      pad.up(2, FIRE.x, FIRE.y - 30);
      expect(shotsIn(30)).toEqual({ shots: 1, flushed: 1 });
    } finally {
      sim.dispose();
    }
  });

  it("backs off a held shot let go on CANCEL, and the next tap still fires", async () => {
    const { sim, pad, tick, shotsIn, hold } = await rig();
    try {
      hold(ClubType.Iron);
      pad.setCancelZone(CANCEL.x, CANCEL.y, CANCEL.w, CANCEL.h);
      pad.down(3, FIRE.x, FIRE.y, "fire");
      tick(10);
      expect(sim.cart.charge).toBeGreaterThan(0);
      // Dragged up and left onto CANCEL, and let go there: nothing leaves, and the gauge is empty.
      pad.move(3, CANCEL.x + 30, CANCEL.y + 30);
      expect(pad.overCancel).toBe(true);
      pad.up(3, CANCEL.x + 30, CANCEL.y + 30);
      expect(shotsIn(60).shots).toBe(0);
      expect(sim.cart.charge).toBe(0);
      // CANCEL tapped by another finger while FIRE is still held: the gauge drops and stays empty
      // until FIRE lifts, and that lift fires nothing.
      pad.down(4, FIRE.x, FIRE.y, "fire");
      tick(10);
      pad.down(5, CANCEL.x + 10, CANCEL.y + 10, "cancel");
      pad.up(5, CANCEL.x + 10, CANCEL.y + 10);
      tick();
      expect(sim.cart.charge).toBe(0);
      expect(shotsIn(20).shots).toBe(0);
      expect(sim.cart.charge).toBe(0);
      pad.up(4, FIRE.x, FIRE.y);
      expect(shotsIn(30).shots).toBe(0);
      // The trigger is not stuck: a tap fires.
      pad.down(6, FIRE.x, FIRE.y, "fire");
      pad.up(6, FIRE.x, FIRE.y);
      expect(shotsIn(30).shots).toBe(1);
    } finally {
      sim.dispose();
    }
  });
});
