import { describe, expect, it } from "vitest";
import { createHudStateScratch, deriveHudState } from "./hudState";
import { ClubType } from "../physics/Ballistics";
import type { HudSource, HudState } from "./hudState";

/** deriveHudState writes into a caller-owned scratch object rather than allocating (see its
 *  docstring); tests want a fresh return value each call, so this wraps that with a fresh
 *  scratch object per invocation. */
function derive(source: HudSource): HudState {
  const out = createHudStateScratch();
  deriveHudState(source, out);
  return out;
}

function source(overrides: Partial<HudSource> = {}): HudSource {
  return {
    matchTimeRemaining: 180,
    cart: {
      equippedClub: ClubType.Driver,
      charge: 0,
      canFire: true,
      reloadRemaining: 0,
      ammo: 10,
      dead: false,
      respawnTimer: 0,
      health: { hp: 100, max: 100 },
    },
    match: {
      teamStrokes: (team: number) => (team === 0 ? 4 : 7),
      pointsFor: (index: number) => (index === 0 ? 3 : 0),
    },
    ...overrides,
  };
}

describe("health", () => {
  it("reports the fraction and the rounded value", () => {
    const state = derive(source({ cart: { ...source().cart, health: { hp: 45, max: 100 } } }));
    expect(state.healthFraction).toBeCloseTo(0.45, 5);
    expect(state.healthText).toBe("45");
  });

  it("shows zero rather than hiding when the cart is dead", () => {
    // Section 5's rule is about elements with nothing behind them, not about a real value of zero.
    const state = derive(
      source({ cart: { ...source().cart, dead: true, respawnTimer: 2.4, health: { hp: 0, max: 100 } } }),
    );
    expect(state.healthFraction).toBe(0);
    expect(state.healthText).toBe("0");
  });

  it("clamps a fraction that would otherwise go negative or past one", () => {
    const over = derive(source({ cart: { ...source().cart, health: { hp: 140, max: 100 } } }));
    const under = derive(source({ cart: { ...source().cart, health: { hp: -5, max: 100 } } }));
    expect(over.healthFraction).toBe(1);
    expect(under.healthFraction).toBe(0);
  });

  it("does not divide by zero on a zero-max health", () => {
    const state = derive(source({ cart: { ...source().cart, health: { hp: 0, max: 0 } } }));
    expect(state.healthFraction).toBe(0);
  });
});

describe("ammo", () => {
  it("reports the count", () => {
    expect(derive(source({ cart: { ...source().cart, ammo: 7 } })).ammoText).toBe("7");
  });
});

describe("status precedence", () => {
  it("puts death above reloading, because a dead cart's reload is frozen too", () => {
    const state = derive(
      source({ cart: { ...source().cart, dead: true, respawnTimer: 2.44, canFire: false, reloadRemaining: 1.2 } }),
    );
    expect(state.status).toBe("DESTROYED — RESPAWNING 2.4s");
  });

  it("reports reloading when alive and not yet able to fire", () => {
    const state = derive(source({ cart: { ...source().cart, canFire: false, reloadRemaining: 1.25 } }));
    expect(state.status).toBe("RELOADING 1.2s");
  });

  it("tells a player with no ammo that firing still boosts", () => {
    expect(derive(source({ cart: { ...source().cart, ammo: 0 } })).status).toBe(
      "NO AMMO — fire a blank to boost",
    );
  });
});

describe("the rest of the readout", () => {
  it("labels the club", () => {
    const state = derive(source({ cart: { ...source().cart, equippedClub: ClubType.Putter } }));
    expect(state.clubText).toBe("PUTTER");
  });

  it("renders the clock as minutes and seconds", () => {
    expect(derive(source({ matchTimeRemaining: 180 })).timerText).toBe("3:00");
    expect(derive(source({ matchTimeRemaining: 65.9 })).timerText).toBe("1:05");
    expect(derive(source({ matchTimeRemaining: 9 })).timerText).toBe("0:09");
    expect(derive(source({ matchTimeRemaining: 0 })).timerText).toBe("0:00");
  });
});

describe("the arena readout", () => {
  it("names both sides' stroke totals, the player's first", () => {
    // 4 and 7, and they differ: a format string that read the same team twice, or that swapped
    // them, is invisible against a tied scoreboard.
    expect(derive(source()).teamScoreText).toBe("US 4 — THEM 7");
  });

  it("reports the player's own kills, not the roster's", () => {
    expect(derive(source()).pointsText).toBe("KILLS 3");
  });

  it("renders zeroes rather than blanks at the start of a match", () => {
    const state = derive(
      source({ match: { teamStrokes: () => 0, pointsFor: () => 0 } }),
    );
    expect(state.teamScoreText).toBe("US 0 — THEM 0");
    expect(state.pointsText).toBe("KILLS 0");
  });
});

describe("the club selector", () => {
  it("indexes the equipped club in 1-2-3 order and drains the reload from the shot's own length", () => {
    const out = createHudStateScratch();
    const cart = { ...source().cart, equippedClub: ClubType.Iron };
    deriveHudState(source({ cart }), out);
    expect(out.clubIndex).toBe(1);
    expect(out.reload01).toBe(0);

    // A 2.2 s driver reload, then swapped to the putter mid-reload: the gauge keeps the driver's.
    deriveHudState(source({ cart: { ...cart, canFire: false, reloadRemaining: 2.2 } }), out);
    expect(out.reload01).toBe(1);
    deriveHudState(source({ cart: { ...cart, equippedClub: ClubType.Putter, canFire: false, reloadRemaining: 1.1 } }), out);
    expect(out.clubIndex).toBe(0);
    expect(out.reload01).toBeCloseTo(0.5, 5);

    // The next shot starts a fresh reload.
    deriveHudState(source({ cart: { ...cart, canFire: false, reloadRemaining: 0.25 } }), out);
    deriveHudState(source({ cart: { ...cart, canFire: false, reloadRemaining: 1.1 } }), out);
    expect(out.reload01).toBe(1);
  });
});

describe("Target Range's scoreboard", () => {
  it("counts the player's gophers and their place, sharing a tie", () => {
    const points = [5, 7, 5, 2];
    const state = derive(
      source({
        mode: "range",
        match: { teamStrokes: () => 0, pointsFor: (i: number) => points[i] ?? 0, playerCount: 4 },
      }),
    );
    expect(state.teamScoreText).toBe("GOPHERS 5");
    expect(state.pointsText).toBe("2ND OF 4");
  });
});
