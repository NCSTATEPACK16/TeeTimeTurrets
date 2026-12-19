# Target Range: a family mode with no enemy fire

Written 2026-11-30. Every match so far is combat, so a young player gets shot at from the first
whistle. UI-SPEC §5 names a `TARGETS` mode that was never built. This is that mode, as the user
chose it on 30 Nov (questions asked in session, answers final):

| Question | Answer |
|---|---|
| Which mode first | **Target Range** (Stroke race later) |
| What bots do | **They race the player for targets.** Nobody can hurt anybody. |
| What the targets are | **Pop-up gophers**: they pop out of burrows, duck back down, tumble when hit |
| How it is picked | **A fourth ride card**, "Target Range", beside Turrets, Chill and Joyride |

Everything else below is a default, built as written; the play-test overturns what it needs to.

## 1. What exists today

- `Sim` plays one mode, the arena: two teams, damage, strokes, capture flags A–C, the Mulligan Mortar.
- `Match` keeps per-rig `points` (kills) and `strokes` (deaths); `winningTeam` reads strokes.
- Bots pick an enemy (`pickTarget`) and drive and shoot at it through one `BotTarget` scratch.
  A dead target with `holdAtDrive` makes a bot drive to the drive point and wait there.
- The ragdoll targets of Phase 3 are gone from the sim. Nothing to reuse but the idea.

## 2. Rules (slice 1, sim)

- **`SimOptions.mode`**: `"battle"` (default, today's game, exactly) or `"range"`.
  `Sim.mode` holds it. The golden is recorded at `battle` and must not move.
- In `range`:
  - **Nobody is hurt.** A ball passes off a cart without damage, and a ram shoves but does not
    hurt (`CombatContext.harmless`). Water and the zone's drain still apply: they are the course,
    not an opponent.
  - **No capture flags** (the field is built with no sites) and therefore no bleed. No kills means
    no mortar is ever earned.
  - **Score is gophers.** `Match.scorePoints(rig, n)` adds to the same per-rig points the
    scoreboard already reads. Most points wins; the player wins outright only by beating every bot.
  - **First to 8 ends it** (added 19 Dec 2026, §6): the match ends on the tick any cart reaches
    `RANGE_POINTS_TO_WIN` (8) points, with the clock stopped where it stood. The clock still ends a
    match that nobody finishes first.

### 2.1 Burrows and gophers (`sim/gophers.ts`)

- **40 burrows**, placed once per course by seeded rejection sampling (`GOPHER_CHANNEL` = 7): inside
  the arena zone, on fairway, rough, green or tee, at least 14 m apart, at least 28 m from the
  clubhouse (the spawn pads). Without a zone (a test ground), inside the playfield's bounds.
- A gopher is **hidden**, **up** or **bonked**.
  - Pops come one every 0.45–1.05 s (seeded), while fewer than 10 are up.
  - **Pops are dealt round the carts in turn**, so every driver, the player included, gets gophers
    near them: the next pop goes to one of the 3 eligible burrows nearest that cart, at random.
    A burrow rests 2 s after its gopher goes down before it can pop again.
  - Up for 4.5–7 s, then it ducks.
  - **1 in 8 is golden**, worth 3 points; the rest are worth 1.
- **A hit** is any flying, unspent ball within 1.2 m of an up gopher's centre (0.7 m above its
  burrow), checked each tick after the physics step. The ball is spent, the gopher is bonked for
  1.2 s (the tumble) and then hidden, and the shooter scores. One ball, one gopher.
- Event `gopher`: actor the shooter, target the burrow, amount the points, at the gopher.
  Event `gopherUp` when one pops, for the pop sound.
- Allocation-free in the tick: fixed typed arrays, one seeded stream, no closures.

### 2.2 Bots

In `range`, a bot's target is the **up gopher nearest it** (`gopherTarget`). It drives at it and
shoots when it is in range and aimed, as it would at a cart. With none up, it drives to the nearest
burrow and waits there (`dead` with `holdAtDrive`). Family, Standard and Tough apply unchanged, so
Family bots miss far more and a child can win.

### 2.3 The golden

Recorded at `battle`, untouched. A second test plays a seeded `range` match and asserts gophers pop,
get hit and score, and that no cart loses health to another.

## 3. Look and feel (slice 2)

- **Gophers** (`render/gophers.ts`): first-party primitives, toy style. A brown body, a cream belly
  and muzzle, round ears, black eyes, two buck teeth; golden ones in gold. A dirt mound with a dark
  hole at every burrow, always drawn (one instanced draw).
- **Motion, render only, from sim state:** a pop springs up with overshoot and a wiggle; ducking
  sinks; a bonk flips it backwards and spins it with a puff, and stars circle a golden one's head.
- **Hit markers:** `BONK! +1`, `GOLDEN! +3` for the player's hits.
- **HUD:** the scoreboard reads `GOPHERS n/8` against the finish line (§6), with the player's place
  (`1ST OF 8`). No flag chips, no team score, no mortar card. A banner at FORE! says `FIRST TO 8`.
- **Audio:** a pop on `gopherUp` near the camera, and the existing hit sound on a bonk.

## 4. Menus and results (slice 3)

- **A fourth ride card**, "Target Range": `match` kind with `mode: "range"`. Four cards fit the
  1280 px stage by narrowing them.
- **Results:** a ranked list by gophers, the player's row highlighted; headline `YOU WIN!`, `2ND
  PLACE` and so on, or `TIED FOR 1ST`. Confetti on a win, as in battle. Earnings use the same
  formula, with gophers standing in for kills.
- **Rematch** replays the range (`Sim.reset` resets the field and its stream).

## 5. Out of scope

Stroke race; a solo range without bots; per-gopher difficulty; leaderboards.

## 6. First to 8 (user, 19 Dec 2026)

The user asked for the range to end when a cart reaches 8 rather than run the full three minutes,
for a faster game. As built:

- `Match` takes a finish line, `pointsToWin` (0 is none, and a battle has none). `Sim` gives a
  range match `RANGE_POINTS_TO_WIN` = 8 (`sim/matchConfig.ts`). `scorePoints` ends the match on
  the tick a cart reaches it, not the next one. The tick still finishes, so a second cart's bonk
  later in that tick also counts: two carts at the top is a draw, as before. A golden gopher is 3,
  so a winner finishes on 8, 9 or 10.
- The clock is left where it stopped, not zeroed, so the HUD under the results shows how early the
  match ended.
- Measured on the shipped course, seed 2026, seven bots and an idle player, the first bot reached 8
  at 33 s on Standard, 42 s on Tough and 67 s on Family. After three minutes they had about 20 each.
  In one browser match at `?match=60` the leaders were on 7 when the clock ran out. A one-minute
  play-test therefore does not always reach the finish line.
- Earnings are unchanged (40 a point, 250 for the win). A shorter match pays the losers less per
  match and everyone more per minute. That is a play-test question, not a change.
- Smoke check: `sim/rangeFinish.test.ts`.
