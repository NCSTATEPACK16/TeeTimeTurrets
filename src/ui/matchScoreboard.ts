import { teamOf } from "../sim/matchConfig";
import { TEAM_DRAW, TEAM_PENDING } from "../sim/match";
import type { Match } from "../sim/match";
import { ordinal } from "./hudState";

/**
 * The DOM-free half of the arena results scoreboard: a finished `Match` in, the strings and rows
 * the results screen prints out. Same split as `hudState.ts`/`hud.ts` and
 * `matchResultsState.ts`/`matchResults.ts` -- the rules live here and get asserted in Vitest's
 * node environment, and the writing half only puts strings into elements.
 *
 * Reads only. Per AGENTS.md, `src/ui/**` is a pure consumer of sim state.
 *
 * ## Why this takes a real `Match` and not a structural source
 *
 * Its neighbours in this directory take a structural slice of `Sim` so a test needs no Rapier
 * world. `Match` is already DOM-free, Rapier-free and cheap to construct, so there is nothing
 * here to escape -- and a structural source would let a fixture and the sim disagree about what
 * a draw is, which is the one thing this file exists to render.
 *
 * ## Why this allocates, when the rest of `src/ui/**` writes into a scratch
 *
 * The no-per-frame-allocation rule covers the render callback. This runs when a match ends: once
 * per match, behind an overlay that was just toggled visible. `rows` is a fresh array of a fresh
 * object each anyway -- a scratch would have to grow with the roster, which is the allocation it
 * was meant to avoid.
 */

/** The player is always rig 0 and always team 0; see `matchConfig.teamOf`. */
const PLAYER = 0;
const PLAYER_TEAM = 0;
const ENEMY_TEAM = 1;

/** One player's line. `points` are kills scored, `strokes` deaths suffered -- see `match.ts` on
 *  why a stroke here is a death and not the ball hits `Cart.strokesTaken` counts. */
export interface ScoreboardRow {
  readonly name: string;
  readonly team: number;
  readonly points: number;
  readonly strokes: number;
}

export interface ScoreboardState {
  /** Empty while the match is still running: `TEAM_PENDING` is not a result to render. */
  readonly headline: string;
  /** The player's side, on its own: `"US 1"`. */
  readonly usText: string;
  /** The other side, on its own: `"THEM 2"`. */
  readonly themText: string;
  /** `"MVP  BOT 1 — 2 KILLS"`. */
  readonly mvpText: string;
  /** One row per player in the roster, in rig order. */
  readonly rows: readonly ScoreboardRow[];
  /**
   * One line per side that bled strokes to the other side's capture flags (Stage 3.5c), and none
   * for a side that bled nothing. A bleed stroke is no player's death, so without this line a
   * side's rows would not add up to the `usText`/`themText` total printed above them.
   */
  readonly flagRows: readonly FlagRow[];
}

/** `strokes` a side bled to flags, which `Match.teamStrokes` counts and no player's row does. */
export interface FlagRow {
  readonly team: number;
  readonly strokes: number;
  readonly text: string;
}

export function deriveScoreboard(match: Match): ScoreboardState {
  const rows: ScoreboardRow[] = [];
  // `match.playerCount`, never the array length: `Match` allocates for `MAX_PLAYERS` and scores
  // over the roster, so the arrays behind it are twenty-odd zeroes wide in this build.
  for (let i = 0; i < match.playerCount; i++) {
    rows.push({
      name: nameOf(i),
      team: teamOf(i),
      points: match.pointsFor(i),
      strokes: match.strokesFor(i),
    });
  }

  const flagRows: FlagRow[] = [];
  for (const team of [PLAYER_TEAM, ENEMY_TEAM]) {
    const strokes = match.bleedFor(team);
    if (strokes > 0) flagRows.push({ team, strokes, text: `FLAGS +${strokes} ${strokes === 1 ? "STROKE" : "STROKES"}` });
  }

  const mvp = match.mvp();

  return {
    headline: headlineFor(match.winningTeam()),
    // Split into two strings rather than the HUD's single `"US 4 — THEM 7"`, so the results
    // screen can lay them out either side of the headline.
    usText: `US ${match.teamStrokes(PLAYER_TEAM)}`,
    themText: `THEM ${match.teamStrokes(ENEMY_TEAM)}`,
    mvpText: `MVP  ${nameOf(mvp)} — ${killsText(match.pointsFor(mvp))}`,
    rows,
    flagRows,
  };
}

/**
 * The team wins by dying least, so the badge can and does cross sides -- the MVP is whoever
 * killed most, on either team. Intended, and asserted, so a later reader does not "fix" it.
 */
function headlineFor(winner: number): string {
  if (winner === TEAM_PENDING) return "";
  if (winner === TEAM_DRAW) return "DRAW";
  return winner === PLAYER_TEAM ? "YOUR TEAM WINS" : "ENEMY TEAM WINS";
}

/** Rig 0 is the human; rig `n` is the `n`th bot, which is what `RoundScreen` labels its plates. */
export function nameOf(index: number): string {
  return index === PLAYER ? "YOU" : `BOT ${index}`;
}

function killsText(points: number): string {
  return points === 1 ? "1 KILL" : `${points} KILLS`;
}

/** Target Range's results (spec 2026-11-30 §4): the player's place, and everyone by gophers. */
export interface RangeScoreboardState {
  readonly headline: string;
  readonly outcome: "win" | "draw" | "lose";
  /** `"YOU 5"` and `"TOP 7"`, either side of the headline. */
  readonly youText: string;
  readonly topText: string;
  /** `"TOP BONKER  BOT 6 — 7 GOPHERS"`, or the player on a win. */
  readonly bestText: string;
  /** Every cart, most gophers first; ties keep rig order, so the player leads a tie it is in. */
  readonly rows: readonly { readonly name: string; readonly place: string; readonly points: number; readonly you: boolean }[];
}

export function deriveRangeScoreboard(match: Match): RangeScoreboardState {
  const order: number[] = [];
  for (let i = 0; i < match.playerCount; i++) order.push(i);
  order.sort((a, b) => match.pointsFor(b) - match.pointsFor(a) || a - b);
  const mine = match.pointsFor(PLAYER);
  let ahead = 0;
  let tied = 0;
  for (let i = 0; i < match.playerCount; i++) {
    if (i === PLAYER) continue;
    if (match.pointsFor(i) > mine) ahead++;
    else if (match.pointsFor(i) === mine) tied++;
  }
  const place = ahead + 1;
  const outcome = place === 1 && tied === 0 ? "win" : place === 1 ? "draw" : "lose";
  const top = order[0] ?? PLAYER;
  const placeOf = (i: number): number => {
    let n = 1;
    for (let j = 0; j < match.playerCount; j++) if (match.pointsFor(j) > match.pointsFor(i)) n++;
    return n;
  };
  return {
    headline: outcome === "win" ? "YOU WIN!" : outcome === "draw" ? "TIED FOR 1ST" : `${ordinal(place)} PLACE`,
    outcome,
    youText: `YOU ${mine}`,
    topText: `TOP ${match.pointsFor(top)}`,
    bestText: `TOP BONKER  ${nameOf(top)} — ${gophersText(match.pointsFor(top))}`,
    rows: order.map((i) => ({ name: nameOf(i), place: ordinal(placeOf(i)), points: match.pointsFor(i), you: i === PLAYER })),
  };
}

function gophersText(points: number): string {
  return points === 1 ? "1 GOPHER" : `${points} GOPHERS`;
}

