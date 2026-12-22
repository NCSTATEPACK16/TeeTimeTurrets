/**
 * The nine-hole run's numbers, all in one place for tuning (the prototype plays three holes).
 *
 * A run is a string of short arcade fights, each on the last stretch of a real course hole: clear the
 * waves, sink a shot in the cup for a bonus, pick an upgrade, go on. It is scored against par.
 * Starting values for play-testing, not measured constants.
 */

/** The `hashChannel` channel everything random in a run draws on, so no other stream moves. */
export const RUN_CHANNEL = 9;

export interface RunWave {
  readonly runners: number;
  readonly diggers: number;
  readonly throwers: number;
  /** The rival cart joins this wave. */
  readonly rival?: boolean;
  /** The giant gopher is this wave. */
  readonly boss?: boolean;
}

export interface RunHoleSpec {
  /** The course hole whose green this is, counted from 1 as the card does. */
  readonly courseHole: number;
  /** Seconds to clear every wave in for par. */
  readonly parS: number;
  readonly waves: readonly RunWave[];
}

/** All three greens are inside the arena zone, so the stakes and the bots' routes already fit. */
export const RUN_HOLES: readonly RunHoleSpec[] = [
  {
    courseHole: 10,
    parS: 60,
    waves: [
      { runners: 5, diggers: 0, throwers: 0 },
      { runners: 4, diggers: 0, throwers: 2 },
      { runners: 4, diggers: 2, throwers: 1 },
    ],
  },
  {
    courseHole: 15,
    parS: 70,
    waves: [
      { runners: 5, diggers: 2, throwers: 0 },
      { runners: 3, diggers: 0, throwers: 2, rival: true },
      { runners: 5, diggers: 2, throwers: 2 },
    ],
  },
  {
    courseHole: 14,
    parS: 95,
    waves: [
      { runners: 6, diggers: 0, throwers: 2 },
      { runners: 4, diggers: 3, throwers: 1 },
      { runners: 0, diggers: 0, throwers: 0, boss: true },
    ],
  },
];

/** Metres from a hole's cup to where the player starts, longest first: the first that is playable. */
export const START_DISTANCES_M = [120, 110, 100, 90] as const;
/** How far along the route, 0 at the start and 1 at the cup, each wave comes up. */
export const WAVE_ALONG = [0.42, 0.72, 0.95] as const;
/** Metres round a wave's spot its gophers come up in, and the least distance from the player. */
export const WAVE_SPREAD_M = 15;
export const SPAWN_CLEAR_M = 20;
/** The next wave comes once this few are left, so the fight has no dead air. */
export const WAVE_OVERLAP = 1;

export const MULLIGANS = 3;
export const INTRO_S = 2;
export const CUP_S = 12;
/** A beat on the bonus before the cards come up. */
export const CUP_SUNK_HOLD_S = 1.2;
/** Metres: a ball that comes this close to the pin, near the ground, is in. */
export const CUP_RADIUS_M = 1.8;
/** The cup shot has to be a shot: from outside this far. */
export const CUP_SHOT_MIN_M = 12;
/** Past par by this much is a stroke over. */
export const BOGEY_TIME_SCALE = 1.5;

/** Seconds after a hit from the gophers before another counts, so a pack cannot melt a cart. */
export const HURT_GAP_S = 0.9;
/** Balls back for a bonk, and to start a hole with at least. */
export const AMMO_PER_BONK = 3;
export const HOLE_AMMO = 60;
/** Below this many balls they come back one at a time, this often: nobody faces the boss empty. */
export const LOW_AMMO = 12;
export const LOW_AMMO_EVERY_S = 0.6;
/** Health back between holes, before any repair upgrade. */
export const HOLE_HEAL = 3;
export const RIVAL_HEALTH = 6;
/** Metres back along the route from where the cart was knocked out. */
export const RESPAWN_BACK_M = 35;

export const CRITTER = {
  runner: { hp: 1, speed: 7.5, damage: 1 },
  digger: { hp: 2, speed: 10, damage: 1, reachM: 5 },
  thrower: { hp: 2, speed: 4.5, damage: 1, nearM: 24, farM: 42 },
} as const;
/** Metres: a ball this close to a gopher's middle bonks it. */
export const CRITTER_HIT_M = 1.35;
/** Metres: cart to gopher, touching. */
export const TOUCH_M = 1.9;
/** A cart going this fast into a gopher bowls it over instead of being bumped, m/s. */
export const BOWL_SPEED = 8;

/** Thrown balls: how wide they hurt, and how fast they cross the ground. */
export const LOB_RADIUS_M = 2.3;
export const LOB_SPEED = 17;

export const BOSS = {
  hp: 100,
  speed: 3.4,
  /** The slam's ring. */
  slamRadiusM: 9,
  slamDamage: 3,
  crouchS: 0.7,
  airS: 1.1,
  dazedS: 3.2,
  barrageBalls: 9,
  barrageS: 2,
  callS: 1.1,
  callRunners: 4,
  walkS: 2.2,
  /** Metres: its body for a ball, and how high its middle is. */
  hitM: 3.4,
  centreM: 3.2,
  /** A dazed boss takes this many times the damage. */
  dazedScale: 3,
} as const;
