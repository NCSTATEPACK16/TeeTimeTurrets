/**
 * The course bible as data -- eighteen authored `HoleBrief`s.
 *
 * This is the authoring unit described in docs/COURSE_PIPELINE.md sections 3 and 4: you author
 * intent, the generator produces coordinates. It is what keeps the properties that make the
 * current system good -- a hole is reconstructible from a uint32, so multiplayer ships a seed
 * rather than a level file, and rejection sampling still guarantees playability -- while giving
 * real design control over what each hole *is*.
 *
 `authoredCourse.ts` reads it for each hole's corridor widths and hazard placements (it was
 * written for the procedural generator, deleted in Stage 9), so design intent stays reviewable as
 * data rather than as code.
 *
 * Plain data: DOM-free, no Rapier, no Three, same as the rest of src/sim.
 */

import type { BiomeId } from "./course";

/**
 * The shape of a hole, as a golf architect would name it rather than as coordinates.
 *
 * `drivable` and `cape` are the two that carry a distance claim rather than only a shape:
 * a drivable par 4 is short enough to reach from the tee, and a cape asks you to choose how much
 * of a hazard to carry on the diagonal.
 */
export type Archetype =
  | "straightaway"
  | "dogleg"
  | "cape"
  | "double-dogleg"
  | "island-green"
  | "forced-carry"
  | "drivable";

/**
 * Tree density in the rough. **This is the combat axis, not a golf one.**
 *
 * A 300 m dead-straight par 5 at 19 m half-width is a shooting gallery; a tight dogleg with dense
 * cover is a knife fight. That axis exists in this game and in no real course, and it was entirely
 * absent from the superseded shot list, which described eighteen climates and no arenas.
 */
export type Cover = "open" | "moderate" | "dense";

/** Where a bunker sits, relative to the routing -- never a coordinate. See the `HoleBrief` note. */
export type BunkerPlacement =
  | "greenside-left"
  | "greenside-right"
  | "fairway-elbow"
  | "landing-zone"
  | "carry";

/** How water relates to the corridor. `island` means the green, not a pond in the rough. */
export type WaterForm =
  | "crossing"
  | "lateral-left"
  | "lateral-right"
  | "inside-elbow"
  | "island";

export interface HazardSchema {
  readonly bunkers: {
    readonly count: number;
    readonly placement: readonly BunkerPlacement[];
  };
  readonly water: null | { readonly form: WaterForm };
}

export type DoglegDir = "none" | "left" | "right" | "s-curve";

export interface HoleBrief {
  /** 1..18. One-based, because this is the scorecard's numbering, not an array index. */
  readonly number: number;
  readonly parTarget: 3 | 4 | 5;
  readonly archetype: Archetype;
  /** `severity` is 0..1, and is 0 exactly when `dir` is `none`. */
  readonly dogleg: { readonly dir: DoglegDir; readonly severity: number };
  readonly biome: BiomeId;
  /** Corridor half-widths in metres, at the tee, the middle and the green. See `COVER_CORRIDOR`. */
  readonly corridor: {
    readonly start: number;
    readonly mid: number;
    readonly end: number;
  };
  readonly cover: Cover;
  readonly hazards: HazardSchema;
  readonly signature: boolean;
  /** Strategic intent, for humans. Never read by code. */
  readonly note: string;
}

/**
 * Corridor half-widths, in metres, derived from `cover` rather than authored per hole.
 *
 * The section 4 table has a `cover` column and no width column, so these are the missing link
 * between them, and they are anchored rather than invented:
 *
 * **`moderate` is exactly today's `HALF_WIDTH` (15, terrain.ts).** That is deliberate and it is
 * the reviewable property. When Tier 2 lands and the generator finally varies corridor width, the
 * eleven moderate holes must render byte-identically to today or something is wrong -- which makes
 * a change that touches every hole in the course reviewable one hole at a time.
 *
 * The mid value pinches slightly on every setting: a corridor that narrows through the landing
 * zone and reopens at the green is the shape that makes a drive a decision. A constant width is a
 * hallway.
 */
export const COVER_CORRIDOR: Readonly<
  Record<Cover, { start: number; mid: number; end: number }>
> = {
  dense: { start: 11, mid: 10, end: 12 },
  moderate: { start: 15, mid: 14, end: 15 },
  open: { start: 19, mid: 18, end: 19 },
};

/** No bunkers. Spelled once so eleven holes do not each repeat the empty literal. */
const NO_BUNKERS = { count: 0, placement: [] as readonly BunkerPlacement[] } as const;

function bunkers(...placement: BunkerPlacement[]): HazardSchema["bunkers"] {
  return { count: placement.length, placement };
}

/**
 * The eighteen briefs, hole 1 to hole 18.
 *
 * Transcribed from the table in docs/COURSE_PIPELINE.md section 4. Four properties of that table
 * are asserted in briefs.test.ts against independent sources rather than trusted here: par against
 * the authored course's card, biome against `BIOME_ROUTING`, the adjacent-dogleg rule, and that
 * corridor widths come from the cover setting.
 *
 * **Declarative, never geometric.** A brief says `placement: 'fairway-elbow'` and the generator
 * resolves that to coordinates from the seed. A brief that named a coordinate would have defeated
 * the whole point -- the system exists so a hole is reconstructible from a uint32.
 *
 * Where the section 4 table says "3 pot bunkers, greenside" and the vocabulary only offers
 * `greenside-left` and `greenside-right`, the left/right split is arbitrary and stays arbitrary
 * until the generator resolves placements against the routing it drew. Do not read intent into it.
 */
export const COURSE_BRIEFS: readonly HoleBrief[] = [
  {
    number: 1,
    parTarget: 5,
    archetype: "dogleg",
    dogleg: { dir: "left", severity: 0.48 },
    biome: "parkland",
    corridor: COVER_CORRIDOR.open,
    cover: "open",
    hazards: { bunkers: bunkers("landing-zone", "greenside-right"), water: null },
    signature: false,
    note: "Par 5, 508 yards, teed beside the clubhouse and bending gently left along County Home Road. Wide and unpunitive: the opener is where a player learns the swing HUD, not where they are tested.",
  },
  {
    number: 2,
    parTarget: 4,
    archetype: "dogleg",
    dogleg: { dir: "right", severity: 0.24 },
    biome: "parkland",
    corridor: COVER_CORRIDOR.moderate,
    cover: "moderate",
    hazards: { bunkers: bunkers("fairway-elbow", "greenside-left"), water: null },
    signature: false,
    note: "Par 4 turning back north off the road. The elbow bunker prices the inside line; the wide side is always available and always longer.",
  },
  {
    number: 3,
    parTarget: 4,
    archetype: "straightaway",
    dogleg: { dir: "none", severity: 0 },
    biome: "parkland",
    corridor: COVER_CORRIDOR.moderate,
    cover: "moderate",
    hazards: { bunkers: bunkers("landing-zone", "greenside-right"), water: null },
    signature: false,
    note: "The same yardage as 2 and none of its shape. Dead straight up the eastern boundary, which in cart combat means no cover for 350 m.",
  },
  {
    number: 4,
    parTarget: 3,
    archetype: "forced-carry",
    dogleg: { dir: "none", severity: 0 },
    biome: "parkland",
    corridor: COVER_CORRIDOR.open,
    cover: "open",
    hazards: { bunkers: bunkers("greenside-left", "greenside-right"), water: { form: "crossing" } },
    signature: true,
    note: "SIGNATURE. The short hole over the north-east pond, and the one a stranger remembers. 180 yards, all of it carry, the green ringed in sand rather than bail-out.",
  },
  {
    number: 5,
    parTarget: 4,
    archetype: "dogleg",
    dogleg: { dir: "right", severity: 0.4 },
    biome: "parkland",
    corridor: COVER_CORRIDOR.dense,
    cover: "dense",
    hazards: { bunkers: bunkers("greenside-left"), water: null },
    signature: false,
    note: "Back south through the trees. Narrow enough to be a knife fight, short enough that the driver is a question rather than an answer.",
  },
  {
    number: 6,
    parTarget: 3,
    archetype: "straightaway",
    dogleg: { dir: "none", severity: 0 },
    biome: "links",
    corridor: COVER_CORRIDOR.open,
    cover: "open",
    hazards: { bunkers: bunkers("greenside-left", "greenside-left", "greenside-right"), water: null },
    signature: false,
    note: "The short connector west across the top of the block, exposed where parkland gives way to links. Wind and a small target ringed by pot bunkers.",
  },
  {
    number: 7,
    parTarget: 4,
    archetype: "dogleg",
    dogleg: { dir: "left", severity: 0.32 },
    biome: "links",
    corridor: COVER_CORRIDOR.open,
    cover: "open",
    hazards: { bunkers: bunkers("landing-zone", "greenside-right"), water: null },
    signature: false,
    note: "Par 4 north, one of five corridors running side by side up the eastern boundary, finishing beside the 4th green. Open and overlooked from both sides -- the most exposed driving hole on the course.",
  },
  {
    number: 8,
    parTarget: 5,
    archetype: "dogleg",
    dogleg: { dir: "right", severity: 0.56 },
    biome: "links",
    corridor: COVER_CORRIDOR.moderate,
    cover: "moderate",
    hazards: { bunkers: bunkers("carry", "greenside-left"), water: null },
    signature: false,
    note: "The long way back south, teed from the junction by the 4th green. Three shots for most, two for anyone who takes the carry bunker on.",
  },
  {
    number: 9,
    parTarget: 4,
    archetype: "dogleg",
    dogleg: { dir: "left", severity: 0.48 },
    biome: "links",
    corridor: COVER_CORRIDOR.open,
    cover: "open",
    hazards: { bunkers: bunkers("landing-zone"), water: null },
    signature: false,
    note: "Par 4 west, returning to the clubhouse. Benign as golf; in cart combat a shooting gallery with no cover for 300 m.",
  },
  {
    number: 10,
    parTarget: 3,
    archetype: "straightaway",
    dogleg: { dir: "none", severity: 0 },
    biome: "links",
    corridor: COVER_CORRIDOR.open,
    cover: "open",
    hazards: { bunkers: bunkers("greenside-left", "greenside-right"), water: null },
    signature: false,
    note: "The tenth tee sits beside the first. A short par 3 out to the north-west, and the gentlest hole on the back nine -- the difficulty starts at 11.",
  },
  {
    number: 11,
    parTarget: 4,
    archetype: "drivable",
    dogleg: { dir: "right", severity: 0.32 },
    biome: "links",
    corridor: COVER_CORRIDOR.moderate,
    cover: "moderate",
    hazards: { bunkers: bunkers("landing-zone", "greenside-left"), water: null },
    signature: false,
    note: "320 yards up the western boundary. Drivable, and the fairway bunkers exist to make that a decision rather than a formality.",
  },
  {
    number: 12,
    parTarget: 4,
    archetype: "dogleg",
    dogleg: { dir: "right", severity: 0.72 },
    biome: "marsh",
    corridor: COVER_CORRIDOR.dense,
    cover: "dense",
    hazards: { bunkers: NO_BUNKERS, water: { form: "lateral-right" } },
    signature: false,
    note: "Par 4 north-east around the top of the large pond, water down the right through the turn. Dense cover on the other side and nowhere to break contact.",
  },
  {
    number: 13,
    parTarget: 4,
    archetype: "cape",
    dogleg: { dir: "left", severity: 0.8 },
    biome: "marsh",
    corridor: COVER_CORRIDOR.open,
    cover: "open",
    hazards: { bunkers: bunkers("greenside-right"), water: { form: "inside-elbow" } },
    signature: true,
    note: "SIGNATURE. The cape hole. The pond sits inside the turn and the fairway bends around it -- carry as much as you dare, because every metre of it is a shorter approach.",
  },
  {
    number: 14,
    parTarget: 5,
    archetype: "dogleg",
    dogleg: { dir: "left", severity: 0.56 },
    biome: "marsh",
    corridor: COVER_CORRIDOR.moderate,
    cover: "moderate",
    hazards: { bunkers: bunkers("carry", "greenside-right"), water: null },
    signature: false,
    note: "Par 5 south, the longest on the back nine. Dry, which after 12 and 13 reads as relief.",
  },
  {
    number: 15,
    parTarget: 4,
    archetype: "dogleg",
    dogleg: { dir: "right", severity: 0.4 },
    biome: "marsh",
    corridor: COVER_CORRIDOR.moderate,
    cover: "moderate",
    hazards: { bunkers: bunkers("greenside-left"), water: { form: "lateral-right" } },
    signature: false,
    note: "Par 4 north with the smaller pond down the right. The last of the marsh, and the last water in play until the finish.",
  },
  {
    number: 16,
    parTarget: 4,
    archetype: "dogleg",
    dogleg: { dir: "right", severity: 0.8 },
    biome: "parkland",
    corridor: COVER_CORRIDOR.moderate,
    cover: "moderate",
    hazards: { bunkers: bunkers("greenside-right"), water: { form: "lateral-left" } },
    signature: false,
    note: "Par 4 north up the eastern shore of the large pond, water all down the left through a hard right bend. Parkland returns here, but the hole does not let up.",
  },
  {
    number: 17,
    parTarget: 3,
    archetype: "straightaway",
    dogleg: { dir: "none", severity: 0 },
    biome: "parkland",
    corridor: COVER_CORRIDOR.dense,
    cover: "dense",
    hazards: { bunkers: bunkers("greenside-left", "greenside-right"), water: null },
    signature: false,
    note: "The shortest hole on the card at 147 yards, reached by cart path across a public road and sitting on its own ground. Tight and tree-lined, placed where a match is usually decided.",
  },
  {
    number: 18,
    parTarget: 5,
    archetype: "dogleg",
    dogleg: { dir: "right", severity: 0.48 },
    biome: "parkland",
    corridor: COVER_CORRIDOR.open,
    cover: "open",
    // Left, not right: on the right the pond reached under hole 14's fairway and dug a notch
    // steeper than a cart slides on, and sat on hole 15's ground, where it read as rough (Stage 9).
    hazards: { bunkers: bunkers("carry", "greenside-left"), water: { form: "lateral-left" } },
    signature: true,
    note: "SIGNATURE. Reachable par 5 finishing past the clubhouse, the smaller pond down the left off the second shot. A hole that can be won, which is what a closing hole is for.",
  },
];

/** By scorecard number, 1..18. Throws rather than returning undefined on a number off the card. */
export function briefForHole(number: number): HoleBrief {
  const brief = COURSE_BRIEFS[number - 1];
  if (brief === undefined) {
    throw new RangeError(
      `no brief for hole ${number}: the course bible covers 1..${COURSE_BRIEFS.length}`,
    );
  }
  return brief;
}
