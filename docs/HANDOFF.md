# Handoff — next session

## Pick up here (22 Dec 2026): the nine-hole run, stage 1 (a three-hole prototype)

**Branch `claude/keen-bardeen-noeid7`, from `main` at `759ee4b` (#114). It waits on the user's
play-test. Stage 2 is not planned until they have played it.**

An arcade mode on the real course, behind `?run=1` (the title is unchanged without it). Each hole is
the last 120 m or so up to a green: three waves of gophers that fight back, a 12 s cup shot for a
stroke, one of three upgrades, then straight on to the next. The boss, Big Gus, is the third hole.
`?run=1&hole=3` starts at him. It pays no coins.

| Where | What |
|---|---|
| `src/sim/run/runConfig.ts` | Every number to tune: holes, waves, par times, gophers, boss. |
| `src/sim/run/runDirector.ts` | The phases, waves, hits, mulligans, cup, score. `Sim.run`, null in every other mode. |
| `src/sim/run/critters.ts`, `boss.ts` | Runner, digger, thrower and their thrown balls; the boss's cycle. No Rapier bodies. |
| `src/sim/run/perks.ts`, `cover.ts` | The eight upgrades; seeded cover, solid through `staticShapes`. |
| `src/render/runCritters.ts`, `runCover.ts` | Instanced gophers by hat, warning rings, boss; cover, mown stripes, cup beacon. |
| `src/ui/runHud.ts`, `runPick.ts`, `run.css` | The strip and boss bar; the upgrade cards (mouse, 1-2-3, pad). |

- Randomness is its own channel (9) and nothing is built in a battle: the arena golden is unchanged.
- The rival cart is rig 1, kept dead with an infinite respawn timer until its wave.
- The run keeps its own nav graph (`navGraphFor(…, "run")`), since its cover would reroute battle bots.
- Smoke check: `src/sim/run/runDirector.test.ts` (about 10 s) plays hole 1 on the shipped course.
- **Not judged yet:** fun, difficulty and frame rate on a real GPU. Aim help and the caddie only see
  carts, so they do not help against gophers.

Later stages, each with its own plan after the play-test: nine holes; the cover and stripes on the
main course; iPad touch controls; iPhone and the App Store.

**Play-test list (60 s or less each):**
- [ ] `?run=1`, hole 1: are the waves fun, and can you tell the three gophers apart?
- [ ] Sink the cup shot and pick an upgrade: does hole 2 feel different with it?
- [ ] `?run=1&hole=3`: can you read the boss's attacks before they land?

## Before that (19 Dec 2026): PR #112, merged

## Pick up here (19 Dec 2026): the aim help (shooting step 3), and first to 8 in Target Range

**Branch `claude/charming-sagan-73uk1y`, from `main` at `c3734c8` (#111). Draft PR #112 waits on
the user's play-test. Do not merge it.**

Merged on `main` since the last handoff (30 Nov):
- Target Range (#107).
- The Range Cannon, shooting steps 1–2 (#108).
- The iOS app icon and the pad notes (#109).
- The title's cart firing the cannon, and the menu sounds (#110).
- iOS free drive on the iPad (#111).

**This branch adds three things:**

1. **The aim help**, step 3 of the shooting redesign. The design is in
   `docs/superpowers/specs/2026-12-14-shooting-rigs-design.md` §5–§6. What was built, and where it
   differs from the design, is in §12, "Step 3". The reasons for the calls are in `DECISIONS.md`,
   "The aim help".
2. **Target Range ends when a cart reaches 8 gophers**, at the user's request on 19 Dec. See the
   Target Range spec §6 and `DECISIONS.md`, "Target Range ends at 8 gophers".
3. **The opt-in browser smoke (`npm run smoke`) brought up to date** (15 Dec, `29f2f94`). It
   covers the clubhouse's texture leak, swatch to CONFIRM, the tyre purchase, the 3 key and the
   turret camera.

| Commit | What | Smoke check (red before green) |
|---|---|---|
| `29f2f94` | The browser smoke's five stale checks; the clubhouse's leak fixed. | `npm run smoke` (opt-in) |
| `bf20fd4` | **The lead** (`sim/lead.ts`): speed and rate of turn from sim state, five secant steps against the range table's flight times, solved from where the muzzle will be at launch. The putter's times are a measured table. Nothing calls it yet for bots. | `sim/lead.test.ts`: straight misses 0.7–2.0 mm, turning 0.9–1.1 mm |
| `1dc7a6c` | **The ring holds its spot** on the ground from the tick the gauge fills until the shot leaves; a nudge moves the spot. Every handicap. | `sim/ringHold.test.ts`: 12.2 m of driving, the ring stays within 8e-15 m |
| `12b04fc` | **AIM HELP** in Settings and the pause menu, settings schema 4. Bogey for mouse and pad, Beginner on touch; the sim defaults to Scratch. | `app/settings.test.ts` |
| `157b556` | **Bogey**: the focus (the enemy whose lead is nearest the ring, within 9 m), and **the draw** (`sim/draw.ts`), a = 2e/T², capped at 2.0 m/s² (Beginner 4.5). | `sim/draw.test.ts`: the hardest push is 2.0002 against a cap of 2 |
| `ac813d3` | **Beginner**: lock-on (mouse 18°, pad 24°), next target to the right, a turret that lines up during a shot, a shot that waits up to 0.4 s for it, and spread of 0.35 × the club's wobble from a seeded stream (channel 8). | `sim/beginner.test.ts`: the same seed gives the same spread |
| `6529067` | **The caddie**: putter under 24 m, iron under 54, driver beyond, 2 m of hysteresis, read from the lead; never a locked driver; a toast. | `sim/caddie.test.ts` |
| `50dfda4` | **Feel, keys, pad and HUD**: Bogey slows the mouse to 70% and the pad to 45% near the lead, with a 0.07 pad pull, in place of the old pad slowdown. C or d-pad down for the caddie; Tab or R3 for the next target. HUD: the lead ring and path dots, the flight time, the lock box and the caddie toast (UI-SPEC H21–H24). | `input/aimAssist.test.ts` |
| `d45d523` | **First to 8** in Target Range: `Match.pointsToWin` ends the match on the tick a cart gets there, with the clock left showing. `GOPHERS n/8` in the HUD, and `FIRST TO 8` at FORE!. | `sim/rangeFinish.test.ts`: over at 66.6 s of 180 |
| docs | Spec §12, BACKLOG #16h and #20a, DECISIONS, this file. | — |

**The golden is unchanged at `1406090233`** (Linux x64). The sim defaults to Scratch, the golden's
scripted player only streams the putter (which never holds a ring), and it plays a battle.

**Checks:** `tsc --noEmit` is clean. `npm test` passes: 158 files and 1202 tests, in
50.9 s and 50.3 s. Timed back to back with `main` on the same container, main took 49.6 s and
49.8 s for 152 files. Both are under the 60 s cap.

**Seen in a browser** (headless Chromium, the dev server):
- Beginner's lock box read "BOT 7 · 27 m · IRON".
- A flight time of "1.7 s" was on the page.
- Caddie toasts appeared.
- Target Range showed `FIRST TO 8`, then `GOPHERS 0/8`, and ended early, 66.9 s into a 180 s
  clock.
- No console errors.
- Nothing has been seen on a real GPU or by a person.

**Play-test list (each 60 s or less, at `?match=60`):**
- [ ] **Scratch plays as today.** Set AIM HELP to SCRATCH in Settings. There is no lead ring, no
      lock box and no caddie. With a pad, the turn still slows over an enemy.
- [ ] **Bogey.** A gold ring sits ahead of a crossing cart. Put your ring on it (the aim slows as
      you get close) and fire: shots land. The ring and its dots go green when a shot would hit.
- [ ] **Beginner.** Point roughly at an enemy and a lock box appears ("BOT 3 · 45 m · IRON"). Tab
      (or R3 on a pad) moves it to the next target to the right. Hold fire and the turret lines up
      by itself.
- [ ] **The caddie.** On Beginner, or Bogey with C pressed, let a cart drive away from you. The
      toast names each club as it switches (putter, iron, driver).
- [ ] **The draw.** On Bogey, fire at a crossing cart that then brakes or speeds up. A near miss
      bends visibly toward it.
- [ ] **The pad's slowdown still works.** On Scratch the stick slows over an enemy. On Bogey it
      slows near the lead ring instead, and is pulled gently toward it.
- [ ] **Target Range, first to 8.** `FIRST TO 8` shows at FORE!, and the HUD reads `GOPHERS n/8`.
      When any cart reaches 8, the match ends at once with time left on the clock, and the results
      come up. At `?match=60` the clock can win: in one browser run the bots reached 7, so bonk
      gophers yourself to get there first.

**Open for the user** (built to these defaults; each is in the PR):
- Beginner is allowed everywhere, because there is no PvP yet.
- Damage stays 1/2/3 against 8 health.
- Bots do not lead. **The first play-test question: does Bogey make Standard bots too easy?**
- In Target Range, is 8 the right number? Earnings are unchanged, so a shorter match pays the
  losers less per match.

**Next.**
1. The play-test, then the user's call on merging the draft PR.
2. Step 4, the touch layer (#34d). Touch's numbers already sit beside the others:
   - `BEGINNER_TUNING.touch` in `sim/handicap.ts`: 28°, 3.5 rad/s.
   - `BOGEY_FEEL.touch` in `input/aimAssist.ts`: 50%, 0.12.
   `PlayerIntent.aimDevice` already carries `"touch"`.
3. If Bogey proves too easy, Tough bots could lead with `solveLead`. It reads only sim state.
4. Range Cannon refinement (#16i).

---

## Earlier: Target Range and the headless crash fixed (30 Nov, merged as #107)

- **The headless match crash** (`efb8f23`): two overlapping `RAPIER.init()` calls instantiated
  the WASM twice. Every caller now shares one promise (`sim/physicsInit.ts`). `npm run smoke:match`
  plays a 15 s match headless to its results; it is opt-in.
- **Target Range** (`docs/superpowers/specs/2026-11-30-target-range-design.md`):
  - The rules: no damage, no flags, and gophers to bonk (`sim/gophers.ts`).
  - Bots race for the gophers.
  - The look and the sounds, and a fourth ride card.
  - Results ranked by gophers. Earnings: 40 a point, 15 a pickup, 250 for an outright win.
  - Tuning constants are at the top of `sim/gophers.ts`.

---

## Earlier state (before 29 Nov)

Rewritten 2026-11-23. Slice C of the Caswell look (pine straw and grass tufts, #92) was play-tested ("looks good") and merged. **Next is slice D, loblolly pines, which needs a local Blender session: prompt A in `docs/NEXT-SESSION-PROMPT.md`.** For a cloud session, **3.5c is ready to build** (27 Nov): the spec `docs/superpowers/specs/2026-11-27-mortar-and-capture-flags-design.md` is answered (every default stands; the mortar is on G, since F already fires), and the plan is `docs/superpowers/plans/2026-11-27-mortar-and-capture-flags-implementation.md`. **All three slices (the flags, the player's mortar, and bots with the golden) are built together in draft #100 (27-28 Nov), stacked at the user's request, and wait on the user's play-test. Do not merge before it.** The golden is now `1822785344` (Linux x64) and hashes both sides' `teamStrokes`. Slice 3 changed two of the spec's §4 rules; see its §4.1. #100 merged on 28 Nov. **Stage 4b is built as draft #101**, waiting on the play-test; see its section below.
- **Stage 9, the refactor, is built as a draft PR (28 Nov), waiting on a short smoke match.** Spec:
  `docs/superpowers/specs/2026-11-28-stage-9-refactor-design.md`, every question built to its
  default; §8 lists what each commit did. Stage 8 merged as #104.
  - The course generator is gone. `validateHole` lives in `sim/holeValidation.ts`, and
    `npm run probe` runs `tools/turretProbe.ts` over the authored holes.
  - `world.ts` is split into `physicsWorld`, `rigs`, `respawn`, `hazardRules`, `shots`,
    `botDriver`, `simPickups` and `snapshot`. Each module's functions take the `Sim`, and the
    fields they read are marked `/** @internal */`.
  - `sim/vec.ts` holds `Vec2` and `Vec3`. `tools/importDirection.test.mjs` replaces
    `simIsolation.test.mjs` and also guards the Apache-to-AGPL boundary. Dead members were
    removed.
  - **Hole 14's slope notch is fixed** (BACKLOG #28c): hole 18's pond now lies on its left. An
    80 m cap tried first emptied the ponds on holes 15 and 18, which the play-test caught; every
    pond is now held to at least half water. **The golden is now `273097205`** (Linux x64). The camber on holes 5 and 16 is
    still open, and `npm run probe` reports it.
  - `npm test` takes about 75 s here, level with `main` on this container (§8).
- **Stage 8, the economy, merged as #104 (28 Nov).** Spec:
  `docs/superpowers/specs/2026-11-28-stage-8-economy-design.md`, every open question built to its
  default (§8). Stage 7 was skipped: it needs a local Blender session.
  - `sim/scoring.ts`'s `MatchTally` counts each cart's enemy kills, assists (damage within 5 s of a
    teammate's kill), damage to enemies and site pickups; `matchEarnings` prices a match by the
    plan's formula, coins half the score, XP all of it.
  - `sim/upgrades.ts`: ARMOR, AMMO BAG and QUICK RELOAD, two tiers each, and the driver at level 2.
    `applyLoadout` (through `Cart.applyKit`) is the only writer of those stats; `SimOptions.kit`
    replaced `SimOptions.tire`. Bots keep the default kit, which is today's cart.
  - `app/profile.ts` saves coins, level, XP, owned items, the loadout and upgrade tiers (v1). A new
    profile has 0 coins; `?coins=N` grants coins on load for play-testing. The owned-items bug is
    fixed: `ClubhouseState` is built from the profile.
  - The results screen shows the match's score, coins, level and XP. Every bot wears a seeded
    paint and skin; the player wears theirs. BACKLOG #49 is done: `sunset` and `marshal` are now
    plum and slate.
  - **The golden is unchanged** (`2703140360`): the tally only counts, and the default kit is
    today's cart.
- **Stage 6, the bots' navigation graph, merged as #103 (28 Nov).** `sim/navGraph.ts` is a 4 m
  grid A* over the zone; bots steer at the next waypoint and plan at most once a second each.
  **The golden is `2703140360`** (Linux x64).
- **Stage 5's remainder (#102) merged on 28 Nov.** Spec:
  `docs/superpowers/specs/2026-11-28-stage-5-tees-cart-paths-and-woods-design.md`, every open
  question built to its default. Raised tee boxes (`sim/teeBox.ts`, `SurfaceId.Tee`); 38 cart paths
  planned over the baked grids and painted in as `SurfaceId.Path` (`sim/cartPaths.ts`, drawn by
  `render/cartPaths.ts`); far trees low-poly and a sight-line dither (`render/Trees.ts`); the dead
  title backdrop and `render/props.ts` deleted. **The golden is now `2080352983`** (Linux x64),
  re-recorded once for the tee boxes and paths (superseded by Stage 6's). `render/ground.ts` stays: the gate's `hole-ground`
  subject uses it.
- **Test time:** on a cloud container `npm test` ran 75.0 s on `main` (`d475f27`) and 69.8 s on the
  Stage 8 branch, back to back, both over the 60 s cap. Stage 8's Task 0 baked the course once in
  `tools/simAllocation.test.mjs` (27.4 s to 18.1 s alone). Timings vary by several seconds between
  runs there, so compare back to back on one machine, never across sessions. The slowest tests
  now: `poolPressure`'s 50 s full match (12.6 s), `courseGround`'s drive round the course (11.4 s),
  `botAcceptance` (11.1 s), `world.course`'s road barrier (9.5 s) and `cartPaths` (8.1 s). The
  next cut is to share one course bake between files, or shorten `poolPressure`'s match while
  its premise (more than 40 shots, the pool saturated) holds.
- **Fixed (30 Nov): the headless match crash.** Two overlapping `RAPIER.init()` calls (the title's
  prefetch and `Sim.create`) instantiated the WASM twice, and the world's first step trapped with
  "memory access out of bounds". It hit whenever a match started before the prefetch finished, which
  was every headless run. Every caller now shares one promise (`sim/physicsInit.ts`).
  `npm run smoke:match` plays a 15 s match headless to the results screen and fails on any page error
  (opt-in: about 100 to 190 s of wall time here). Rewrite this file at the end of each session: it is
  a baton, not a log.

**Also landed (2026-11-25): free drive and the shared title.** The GolfCartSimulator repo moved in as
`drive/` (served at `/drive/`), and the title is now Clubhouse Sunset with Choose Your Ride (Turrets /
Chill / Joyride), and free drive's course is Tee Time Links, with no club name or logo. Why and how: `docs/DECISIONS.md`, "Free drive lives in drive/". Free drive's own
open items (its M2 gate, John's per-hole routing review) are in `drive/docs/handoff/M2.md`, Part F.

**Done (2026-11-27; PR 1 #95, PR 2 #96 and PR 3 #98 all merged): one cart in both games, and hole flags in free drive.** Chill and Joyride get
the Turrets cart (no turret, with the rider, team paint, engine and horn, and wheels that spin and steer in both games). It keeps free drive's
vehicle physics, retuned so Joyride tops out at Turrets' 20 m/s. Free drive gets an oversized waving flag on
every pin (hole number, PAR and a new Tee Time Links logo) and tee signs. Three PRs: the logo, then the flags, then the cart.
Spec: `docs/superpowers/specs/2026-11-25-shared-cart-and-hole-flags-design.md`; prompt D in
`docs/NEXT-SESSION-PROMPT.md`. Independent of slice D and 3.5c, so it can run in any cloud session.

- **PR 1, the logo, merged as #95 (26 Nov).** The design was approved on 25 Nov
  with these choices: one file with two views, the generator committed, free drive showing the logo
  with no banner, and the full name on the compact mark.
  - `art/brand/tee-time-links.svg` is the one file. Its root viewBox is the wordmark; `<view id="mark">`
    is the 256 × 256 compact mark. `art/brand/tee_time_links.py` builds it from the `@fontsource`
    Shrikhand file (Shrikhand as outlines, so there's no `<text>`). Edit the script, not the paths.
  - The Turrets title and free drive's menu import it with `?url`. `src/ui/title/teeTimeLinksLogo.test.ts`
    checks it parses, has its viewBoxes and has no `<text>`. Renders are in `docs/art/brand/`.
- **PR 2, flags and tee signs: merged as #96 (26 Nov).** Free drive only; the root `src/` and the
  golden are untouched.
  - `drive/apps/web/src/env/holeFlags.ts`: a 4 m pole and a 1.6 × 1.1 m cloth on all 18 pins, 2 draws.
    The cloth faces its tee. The face is one canvas atlas: the logo's `#mark`, the number and PAR.
    It is painted after the fonts load and the mark decodes, and is two-sided (the back flips `u` on
    `frontFacing`). The wave is a TSL `positionNode`.
    - **Three 0.186 instances *before* `positionNode`**, so `positionLocal` and `normalLocal` are
      already placed; read the rest shape from `positionGeometry`.
    - `FlagKnocks` is the knock-over (1.5 m, over 1 m/s; falls in 0.4 s, rises from 4 s), stepped
      in `main.ts`'s fixed-step loop.
  - `drive/apps/web/src/env/teeSigns.ts`: Turrets' tee signs ported. The frame is built from
    `src/entities/graphs/tee_sign.json`, imported as data. 2 draws.
    - **Yardage is the user's call this session:** the `hNN-path` length, but never under the
      straight tee-to-pin distance. Some paths start far past their tee (hole 12's, 190 m), and
      hole 1 has no `h01-path`.
    - Each sign faces down the hole, so the spawn on hole 1's tee sees its back.
  - **No level teardown exists in free drive**, so both are disposed on `pagehide` (the user's call).
  - Tunables are in `env/envConfig.ts` (`flags`, `teeSigns`). `env/colouredGeometry.ts`
    (`mergeColoured`) merges solids of several colours into one vertex-coloured draw. PR 3 can use it.
  - Smoke check: `drive/apps/web/test/env/holeFlags.test.ts` (1.3 s), on the shipped packet.
    Screenshots are in `drive/docs/screens/m2/flags/`: WebGL2 headless, because WebGPU had no
    adapter in the container.
- **PR 3, the shared cart: merged as #98 (27 Nov), with no play-test notes left on it.**
  Built from `docs/superpowers/plans/2026-11-26-shared-cart-implementation.md`; the PR body has
  the checks, the deviations and the play-test list.
  - **Model:** `drive/apps/web/src/vehicle/cartGraph.ts` is the WebGPU twin of `buildGraph` and
    `drawBySlot`. `roundedBox.ts` ports three's `RoundedBoxGeometry` (MIT, in `NOTICE`).
    `test/vehicle/cartGraphParity.test.ts` keeps the two builders in step: it compares names, boxes,
    a per-node shape moment, and triangles per slot. Bounds alone missed a changed rbox radius.
  - **`CartView`:**
    - turns the model by π and hides `turret_pivot`;
    - maps wheels to mounts by position;
    - sits the wheel centres on the mounts at rest length;
    - draws 19 meshes.
  - **Physics (`cartTuning.ts`):**
    - Geometry is the model's: wheel radius 0.3, track 1.36, wheelbase 1.54.
    - Joyride is 20 m/s, boost 24. Its water drag doubled with the motor, to keep the M1
      water-entry gate.
    - New `feel` fields: spool, turn bleed and downhill bonus.
    - Steering aims for 2.4 rad/s of heading.
    - **Full lock at 20 m/s spins the cart round** (tilt under 7°). That is the play-test's call.
  - **Paint:** the `PAINTS` table in `src/render/teamColors.ts` (pure data, read by both apps),
    the swatch row on Choose Your Ride, and `&paint=<hex>`.
  - **Sound:** Turrets' engine and honk are in `cartAudio.ts`. The honk is on H and gamepad
    button 2.
  - **Turrets' wheels:**
    - `GolfClub.setWheels` drives one tyre and one rim `InstancedMesh` per cart;
    - `scene.ts` derives spin and steer from each cart's motion;
    - **the cart draw cap is now 21** (`GolfClub.test.ts`);
    - the golden is unchanged.
  - **Root `npm test` ran in 57.7 s**, against the 60 s cap. The next addition to `src/` tests
    should trim the slowest file first.
- **Trap:** free drive's dev server only serves files under `drive/`.
  `drive/apps/web/vite.config.ts` lists `art/brand/`, `src/entities/graphs/` and, since PR 3,
  `src/render/teamColors.ts` in `server.fs.allow`. Anything else shared from the root must be added too, or `pnpm dev` answers 403
  (the build is unaffected, so a build check won't catch it).
- **Headless drive screenshots:** `?view=x,z,height,heading,pitch&level=tee-time-links` skips the menus.
  Many 60 m lines onto a pin run through woods; hole 18 from (−40.25, −144.18), heading 310, is open.

---

**Where it stands:** branch `claude/relaxed-einstein-w3jhbf`, restarted from `main` after #91 merged. Four code commits (straw; tufts; the tuft frame budget and clubhouse clearance; cattail sway and the first-frame fill) and docs. `tsc` is clean and `npm test` passes (125 files, 1,181 tests, 41.3 s against a 60 s cap).

**The work is the Caswell look and detailed grass** (user, 15 Nov). The spec is `docs/superpowers/specs/2026-11-15-caswell-look-and-grass-detail-design.md` and the task-by-task plan is `docs/superpowers/plans/2026-11-15-caswell-look-and-grass-detail-implementation.md`. Four slices, each ending at a play-test stop:

| Slice | State |
|---|---|
| A. Detailed grass (Tasks 1, 2) | **done** (#90) |
| B. One Piedmont course (Tasks 3, 4) | **done** (#91) |
| C. Pine straw and grass tufts (Tasks 5, 6) | **done** (#92) |
| **D. Loblolly pines** (Task 7) | **next; needs a local Blender session** (`NEXT-SESSION-PROMPT.md`, A) |

The spec's §6 has the open questions, each with a default. **`docs/SPEC-QUEUE.md` lists everything else that is left and what still needs a spec.**

## Just done: slice C, pine straw and grass tufts (#92, merged 23 Nov)

Render only. The sim and the golden are untouched.

- **Woods density (`woodsPlacement.ts`: `buildWoodsDensity`, `woodsDensityAt`).** A 4 m grid over the course. Each tree adds a disc of radius `1.6 × MIN_SPACING_M + 0.25 × height`, full inside 85% of it; the sum is clamped to 1 and blurred once (1-2-1 tent). `courseDressing.ts` now places the woods once and builds both the trees and this field from that placement; `CourseDressing.woodsDensity` carries it.
  - The plan's 50% full radius and box blur left lone trees at 0.44. 85% and a tent blur put every tree above 0.70 (lowest 0.707).
- **Pine straw (`groundShader.ts`, course path, every preset).** `aWoods` is baked per tile vertex in `buildGeometry`, straight from the positions, and copied to the skirts. `straw = smoothstep(0.35, 0.7, woods + noise × 0.15) × corridor`, after the rough and before clay, sand and water. Colour `STRAW_COLOUR` 0x8a5a34. Tuning in `GROUND_EDGES.straw*`.
  - **Texture:** ambientCG's only pine-tagged floor, `Ground077` (CC0, in `LICENSES.md` and `NOTICE`). It reads as fine mulch, not needles, so the detail path also draws a needle streak: two sparse sets of short dashes at different angles (`needleStreak`, `GROUND_DETAIL_TUNING.needle*`). Dense dashes read as woven burlap; the fill is 30%.
  - On detail presets slot B switches from coarse grass to straw where straw is over half.
- **CPU palette (`groundPalette.ts`: `groundColourAt`, `strawAmount`).** `courseBlend` transcribed to TypeScript, without stripes or detail. Comments at both say the other exists. Change them together.
- **Grass tufts (`grassCells.ts` pure, `grassCarpet.ts` three).** 12 m cells, a ring of 69 cells (centres within 4.5 cells) round the camera. A cell's tufts come from `hashChannel(seed, 12, cellX, cellZ)`. A tuft stands where the sim says rough, the warped corridor weight is over 0.34, the woods density is under 0.5, with no sand or water and a slope under 35°. It is kept with probability `1 − woods`, halved in the first cut. Its colour is `groundColourAt` × 1.04, and the blades lighten from 0.88 at the root to 1.12 at the tip.
  - One `InstancedMesh` of five-blade fans (20 triangles), in slots of one cell each. A slot keeps its tufts until reused.
  - **Filling is budgeted.** A cell first cost 18 ms on Med (47 ms on High), and two a frame was a 37 ms hitch at every cell crossing. Height, slope and biome now come off a 2 m lattice per cell (6.5 ms a cell on Med). The ring fills 24 candidates at a time under 2 ms a frame (`FILL_BUDGET_MS`), resuming the cell's stream (`fillCellRange`; mulberry32's state steps by a constant, so it can skip ahead). The first update gets 50 ms behind the countdown. Driving at 15 m/s in node: 3.7 ms per update at most. On High the outer cells lag while driving; they are the faded ones.
  - **Clubhouse clearance:** no tuft within `CLUBHOUSE_CLEAR_M` (55 m), the woods' clearance. The spawn pads and the lot are rough to the sim and grew tufts before. The outer 10 m of the 48 m ring shrinks away in the vertex shader. Tufts sway on the trees' wind clock (`TREE_WIND_TIME`) in a world direction. They receive shadows and cast none.
  - `QualityPreset.grassDensity` is Low 0, Med 1.5 and High 4 tufts per m². `grassCap` is 0, 22,000 and 60,000.
  - **Measured in headless Chrome, open rough at (184, −236):** Med, about 19k tufts, 217 → 218 draws, 1.13 M → 1.51 M triangles. High, 55k tufts, 4.18 M → 6.57 M triangles (High's post chain draws the scene twice). Frame time not measured: software GL.
  - The corridor rule never fires on the shipped course: the sim's rough never reaches the drawn fairway. It is kept as a guard. The fairway check fails only with both the surface and corridor rules removed.
- **Cattails sway** (slice B's deviation, fixed): `mergeGraphInstances(..., { baseHeight: true })` writes `aAboveBase`, and `cattails.ts` bends from it on the trees' wind clock, 2.5 cm per m² of height.
- **Smoke checks:** `woodsDensity.test.ts`, `groundPalette.test.ts`, `grassCells.test.ts`, `grassCarpet.test.ts`, `cattails.test.ts`. Each was seen to fail first; `grassCarpet.test.ts` caught `standing` counting slots the ring had left.
  - **Deviation:** on greens the density check asserts "below where straw starts" (density + noise < 0.35), not 0. A few green back edges sit 4–6 m from a clump, and the 4 m grid blurs up to 0.18 onto them.
- **Headless screenshots of the tufts** must pin the tuft ring to the shot camera by replacing `render.grass.update`. Calling it from the shot as well as the scene moves the ring between two places every frame and abandons every half-filled cell. At software GL's 1 fps the ring takes minutes to fill; that says nothing about a real GPU.

## Slice B, one Piedmont course (#91, merged 22 Nov)

**Water-float fix.** The user confirmed it after a play-test: "looks good water wise". The user's play-test: "the water seems to float above the ground". Cause: every pond was drawn at one level, `spec.waterLevel` (-0.72), while the basins around them are carved to different depths and some ground beside a pond sits lower than that. 582 grid cells hung over lower ground. Render only; the golden is untouched.
- `waterMesh.ts` now gives each pond its own level: the lower of its nominal level and the **spill level** of its basin (`spillLevel`, a priority flood over the local ground) minus 4 cm. Only ground connected to the pond's deepest point is water. 2 of 1,684 shoreline points now have lower ground beyond them.
- Levels now range from -2.70 to -0.72 m. Hole 12 (index 11) is unchanged; the others sit 0.6 to 2 m lower. Hole 4's creek-like pond shrinks to a small pool; hole 13's shrinks a lot.
- Cattails stand on ground above the local pond's level (`waterLevelNear`).
- Seen in headless Chrome at holes 18, 15 and 4: water meets the bank with foam at the edge. Not seen on a real GPU.
- **Known mismatch, undecided:** the rules still label ground from the owning hole's pond polygon. About 6,500 m² in the arena zone (the holes 14, 15 and 18 pits) is drawn as water but labelled drivable ground, and about 1,900 m² is the reverse. A real fix is a sim decision (see `SPEC-QUEUE.md`, "Water drawn versus water ruled").

Render only. The sim and the golden are untouched (`sim/course.ts` gained a comment).

- **Palettes (`render/biomes.ts`).** The three biomes are now pine upland, open upland and bottomland: one course in slightly different light. `biomes.test.ts` holds the two rules (at most 6 in luminance between variations; fairway 25 over rough within one). All three grow the conifer pair at 9–10 m, the stand-in until the loblolly exists. The woods went from 1,942 trees to **2,564**; Med's `treeCap` is 2,750.
- **Edges (`GROUND_EDGES` in `groundShader.ts`, course path, every preset).** Fairway, first cut, rough at two cut lines; a collar round each green; stripes stop at the fairway's edge; a darker lip and a cut edge on bunkers; rake lines on detail presets; clay on ground steeper than about 39°. The one-hole path (title backdrop) keeps the old blend.
  - **Deviation:** clay is a colour only. It does not switch detail layer, which would need a third sampled slot.
- **Water (`render/water.ts`).** A GLSL port of afl_ext's ocean, through the user's GolfCartSimulator project, at its still-pond settings (`WATER_TUNING`). `NOTICE` carries the permission notice; it is still to be confirmed against the Shadertoy header.
  - The reflection is three's own Fresnel on `scene.environment`, and the sun's glitter is the scene sun's specular. The source's analytic atmosphere and sun disc were not ported.
  - The scatter term is emissive over a black diffuse. From above, the water is near-black navy; at the chase camera's angle it reflects the sky. That is the source's behaviour too.
  - `waterWaves` exists in TypeScript beside the GLSL as its reference; `water.test.ts` checks them against one set of constants, not against each other's output.
  - `QualityPreset.waterIterations`: 10, 18, 36. Three wave sums a pixel. Not measured on a real GPU.
  - The palettes' `water` field is now a damp-grass olive: it shows on the pond bed and on the strip of bank above the waterline.
- **Cattails (`render/cattailPlacement.ts`, `cattails.ts`).** Placed from `WaterMesh.shore`, a new list of shoreline crossings. One merged draw, 39k triangles. Scaled up and widened 2.4× to read at distance. **No sway** (the plan asked for it).
- **Smoke checks:** `biomes.test.ts`, `water.test.ts`, `cattailPlacement.test.ts`. Each was seen to fail first.
- **A trap from this session:** to see a check fail, break the code with a reversible edit and reverse it. Do not `git checkout` the file afterwards: on an uncommitted file that discards the work.

## Slice A, detailed grass (#90, merged 16 Nov)

Render only. The sim and the golden are untouched.

- **Packer (`tools/textures/packGround.mjs`, `npm run pack:ground`).** Reads the CC0 sets in `art/textures-src/` (moved out of `public/`, so 19 MB stops shipping) and writes `public/textures/ground/detail.bin`, `normal.bin` and `ground.json`: five layers at 512 px, 6.5 MB raw, 4.6 MB gzipped. Needs ImageMagick's `convert`. Deterministic. Rerun it after changing a source or a layer; commit the outputs.
- **Layers (`render/groundLayers.ts`):** mown, coarse, sand, clay, straw. **Straw is packed from clay's files** until Task 5 adds a pine-straw set. The packer has its own copy of the layer order; `tools/groundTextures.test.mjs` fails if the two disagree.
- **Shader (`render/groundShader.ts`, course path).** `QualityPreset.groundDetail`: Low `off` (the old shader, no fetch), Med `near`, High `full`.
  - Palette colour × detail. Mean colour is unchanged (measured: within 2 in 255).
  - Two slots per pixel: mown grass or sand, and coarse grass by rough weight. Plus a 27 m macro sample.
  - All fetches use `textureGrad` with gradients from the world position. Keep it that way: an implicit fetch draws a line where the layer changes.
  - Stripe sheen and layer normals are written to `gNormalTilt` in the roughness chunk and applied after `normal_fragment_maps`. The chunks share globals (`gUvA` and friends) because three compiles them in the order colour, roughness, normal.
  - Tuning is `GROUND_DETAIL_TUNING` in `groundShader.ts` and the per-layer `scaleM` and `strength` in `groundLayers.ts`.
- **Warp (`render/groundWarp.ts`):** the fairway edge wanders up to 1.2 m. The TypeScript function and the GLSL string are built from the same constants on an integer hash. The shader fades the warp out with distance and within 3 m of a tile edge; the TypeScript function does not. Task 6's tufts must allow for that margin.
- **Loading (`render/courseDressing.ts`):** `applyGroundDetail(mode)` fetches the arrays once per page and calls `ground.setDetail`. The ground draws flat until they arrive.
- **Smoke checks:** `tools/groundTextures.test.mjs`, `groundWarp.test.ts`, and one case in `courseGround.test.ts`. Each was seen to fail first.
- **Not measured:** frame time on a real GPU. In headless software GL a Med frame with detail took over 30 s to capture where Low took a second or two, which says software GL is slow at `textureGrad` with anisotropy and nothing about a real GPU. The play-test is the check. If Med drops frames, the levers in order are: `anisotropy` 4 to 1 in `groundTextures.ts`, the fade distance (70 m to 50 m), the macro sample off on Med.
- **Headless screenshots time out at Med and High now.** Give `page.screenshot` a 150 s timeout, and hide the HUD with a style tag to see the ground.

**Asset hosts (checked 8 Nov):** opengameart.org and ambientcg.com (and its download host) answer through the proxy. kenney.nl's tunnel opens but the site returns 403 to scripted requests; Kenney publishes the same CC0 packs on opengameart.org, so fetch them there.

## Read first

1. `AGENTS.md`: the rules, the Claude of Tanks licence note, and the testing policy. Each change gets one smoke check of 15 s or less, and every automated check finishes under 60 s. Smoke, gate and probe are opt-in. The user play-tests at `?match=60`, with items of 60 s or less.
2. **`docs/REVAMP-PLAN.md`:** the master stage order and each stage's contents.
3. **`docs/art/STYLE-RESEARCH.md` and `docs/art/SHEET-REVIEW-2026-10-03.md`:** the approved soft-bevelled style (P1–P6).
4. `docs/DECISIONS.md`, especially "The golden fingerprint is Linux x64's".
5. `docs/TEST-AND-SPEC-PITFALLS.md`, before writing a test or a spec.

## The direction (set by the user; do not relitigate)

- **Arena is the only mode:** 4v4 (the player plus 3 bot allies against 4 bots), 3 minutes. Reaching 0 HP costs your team a stroke; the fewest strokes wins. Friendly fire is off.
- **The arena zone is holes 1, 9, 10, 14, 15 and 18** around the clubhouse, marked with white stakes. **Built in Stage 4.**
- **Style (approved 3 Oct 2026): soft-bevelled toy.** Rounded `rbox` forms, smooth shading by default, AO and contact shade. The team canopy stays full colour.
- **Blender authors primitive-graph JSON only, never meshes.** Each asset has a kit script that is its source.
- **Workflow:** work one stage, run the checkpoint, push, open or update a draft PR, rewrite this file, then **STOP** for the user's play-test. Never merge. Never re-baseline the gate without approval. Never start the next stage without the user saying so.

## Where things stand

| # | Stage | Status |
|---|---|---|
| 1, 2 | Arena finish; juice and audio | **done** (#28, #69) |
| 3 | Foundations: performance and render (#40–#48) | **done** (#71, #83) |
| 5a | Environment art: trees, dressing, horizon, course kit | **done** (#83) |
| 7 | Clubhouse complex and pickups in Blender | **done** (#77, #78) |
| Art v2 | Style research, prompt pack, sheets, P1–P6, cart v3, clubhouse and barn v3 | **done** (#83, #85) |
| 3.5a | Life and intensity: pacing, juice, battlefield presentation | **done** (#87, play-tested 8 Nov) |
| 4 | Handling feel and arena zone (#49–#53) | **done** (#88, play-tested 8 Nov) |
| **3.5b** | **The living course: water, then trees, then sand, then ground and grass (toy style, richer)** | **water and trees done (#89).** Next: the Caswell look and detailed grass, which replaces sand, ground and grass |
| 3.5c | Mortar as a 3-kill streak reward, and capture flags (moves the golden) | after 3.5b |
| 4b | iOS + gamepad, KTX2, size budget (spec `docs/superpowers/specs/2026-11-07-ios-gamepad-and-asset-adoption-design.md`) | after 3.5c. Prompt B in `docs/NEXT-SESSION-PROMPT.md` |
| 5 | Environment, the rest (#54–#61) | after Stage 4b |
| 6 | navGraph (#62–#64) | — |
| 8, 9, 10 | Economy (#66), refactor (#67), docs (#68) | — |

## Earlier in 3.5b: water and trees (#89, merged 15 Nov)

Render only. The sim and the golden are untouched.

- **Water (`render/water.ts`, `render/waterMesh.ts`).**
  - Every pond is one transparent sheet at its hole's water level; all six are one draw of 18.5k triangles.
  - The mesh is a 2 m grid with the water depth baked per vertex. Deep blocks are merged 4 × 4.
  - **The sheet follows `surfaces.surfaceAt`, not the pond polygon.** Hole 18's polygon holds dry fairway below the water level (see `SPEC-QUEUE.md`).
  - The shader patches `MeshStandardMaterial`: wave normals (two layers on High, one elsewhere), a depth colour ramp, foam 0.8 m from the shore, and ripple rings from the last 8 splashes.
  - `EffectsLayer.onSplash` feeds the ripples, so cart and ball splashes both ring.
  - Tuning is `WATER_TUNING` at the top of `water.ts`. Sky reflection is 0.2; at 1 it washed the colour out to pale blue.
  - The biome water colour is sRGB and the shader linearises it. A new per-vertex colour attribute must do the same.
- **Trees (`render/woodsPlacement.ts`, `render/Trees.ts`).**
  - Clumps of 3–7 on a 16 m jittered grid, stands of 6–11 where two holes share the ground, and no two trunks closer than 2.6 m. 1,942 trees (was 1,515), still six instanced draws.
  - A tree stands only where `surfaceAt` is rough and `weights.corridor` is at least `WOODS_WEIGHT`.
  - `flatShading` is gone. Segment counts are raised when the geometry is built (`smoothedGraph`), so `trees.json` is untouched. The oak is now 504 triangles a tree.
  - Per-instance tint, and a wind sway from one shared uniform (`setTreeWindTime`). The treeline shares the material and sways too.
  - `quality.treeCap` is read: `Trees.setCap` drops whole clumps, spread evenly. Med's cap is now 2,000 (all of them), Low 400, High 3,000.
- **Not done from the plan's tree list:** rejection inside the zone's lanes (trees already keep off every corridor, so nothing stands in a lane today), impostors past 250 m, and the sight-line dither. They stay in Stage 5.
- **Smoke checks:** `waterMesh.test.ts`, `woodsPlacement.test.ts`. Both were seen to fail first.
- **Headless screenshots:** the Playwright script from this session is not in the repo. It overrode the camera inside `renderer.render` and called `effects.splash` for the rings. The headless page crashed at match start about one run in three, on `main` too; rerun it.

## Stage 3.5a, as merged (#87)

Countdown, final-30 ramp, streak callouts, hitstop and horn; sprite particles (painted 4 × 2 atlas in `spriteAtlas.ts`, which a CC0 atlas in the same layout can replace); music bed and ambience; distant barrages; knockable tee props. The golden did not move. Capacities are constants in `effects.ts`; wire them to `quality.ts` in 3.5b if Low struggles. Details: `REVAMP-PLAN.md` and `DECISIONS.md` § "Stage 3.5".

**3.5b must respect Stage 4:** trees and any new dressing go outside the zone's lanes (`courseArenaZone(world).contains`), and the chase camera is now 2.8 m high, 0.7 m right of the turret, so judge new ground detail from that angle.

## Stage 4, as merged (#88)

| Art v2 | Style research, prompt pack, sheets, P1–P6, cart v3, clubhouse and barn v3 | **done** (#83, #85) |
| **4** | **Handling feel and arena zone (#49–#53)** | **built; draft PR #88 (branch `claude/sweet-franklin-1vthr8`), CI green, awaiting play-test** |
| 4b | iOS + gamepad, KTX2, size budget (spec `docs/superpowers/specs/2026-11-07-ios-gamepad-and-asset-adoption-design.md`) | **next, after the play-test.** Prompt in `docs/NEXT-SESSION-PROMPT.md` |
| 5 | Environment, the rest (#54–#61) | after Stage 4b |
| 6 | navGraph (#62–#64) | — |
| 8, 9, 10 | Economy (#66), refactor (#67), docs (#68) | — |

Built on branch `claude/sweet-franklin-1vthr8` (the prompt asked for `stage-4-handling-zone`; the cloud session was bound to the other name).

Six commits, one or more per issue. Each sim commit re-recorded the golden itself, because this session ran on Linux x64 with Node 22, which is CI's platform.

- **#49, mobility (`src/sim/mobility.ts`).**
  - Each surface has one number, a resistance: fairway, green and bridge 1, rough 1.4, sand 2, water 3.3.
  - Speed scale is `1 / resistance`. `surfaces.ts` builds its `cartSpeedScale` column from this table, so rough is 0.714 (was 0.72).
  - A tyre's `offRoadPenalty` scales how much of the resistance above 1 it feels. Grip is the vendored `trackGripCoefficient`.
  - The KCC climb limit is now set **per cart per tick** from the vendored uphill margin, instead of a flat 45°.
    - Street tyres: 38.7° on fairway, 29.7° in rough, 21.8° in sand.
    - Knobby tyres: 37.2°, 33.2° and 28.4°.
  - `CART_MAX_SLOPE_CLIMB_DEG` stays exported as the street-on-fairway figure, for the terrain tests and the probe.
  - `SurfaceId` moved to the leaf module `surfaceId.ts`, to avoid an import cycle. `surfaces.ts` re-exports it.
  - Golden: 615753184 → 2980085065.
- **#50, cart feel (`Cart.ts`, all in `CART_TUNING`).**
  - Throttle spool: 25% of the drive is instant, full at 0.6 s. Throttle against the motion is braking and is not spooled.
  - Turn bleed: −15% to the forward cap at full lock and full authority.
  - Downhill bonus: grade × 1.0, capped at 1.15×. Sim samples the grade 1.2 m either side of the cart.
  - Speed over the cap now scrubs off at 8 m/s² instead of snapping to it, so leaving the fairway slows the cart over about 0.7 s.
  - 0 to 20 m/s on the fairway now takes about 1.5 s (was 1.25).
  - Golden: → 4165176536.
- **#51, render only.**
  - `render/cartSuspension.ts`: four-wheel pitch and roll fit, a critically damped 2 Hz spring and a landing dip. The models use rotation order `YXZ`.
  - Chase camera: 2.8 m high (was 3.6) at 6.3 m back (was 6.5), **0.7 m to the turret's right**, and a 19° pitch, which puts the horizon a fifth of the way down the frame.
  - `fitChaseToGround` adds look-ahead over rises, a sight-line lift of up to 3 m, and a pull-in past that.
  - The golden is unchanged.
- **#52, the zone (`src/sim/arenaZone.ts`).**
  - The corridors are padded 22 m and joined to a clubhouse hub, held 8 m north of the road, and traced with marching squares into a 106-vertex polygon (19 ha, 3.8 km of edge).
  - Out of the zone: an immediate HUD warning, then −1 HP every 2 s, and a hard clamp at 30 m.
  - Bots drive at a point 6 m inside the edge nearest a target that is outside. They hold within 8 m of it and ignore balls outside the zone. A bot with no live target now **brakes** instead of coasting.
  - Pickups are placed inside the zone (36 sites, was 56). One call, `coursePickupSites`, serves both the page and the sim.
  - The stakes are the course kit's `zone_stake` every 15 m, with a sagging rope.
  - The golden is unchanged, and that was verified: the 40 s script never leaves the zone or reaches a moved site.
- **#53, checkpoint.** The check outputs are in the PR description.
  - `tsc` is clean, and `npm test` takes 46 s (107 files, 1,120 tests).
  - `tools/simAllocation.test.mjs` passes on Node 22 in 21 s.
  - Build and probe are clean. In this container smoke has failures, and they are environmental: see the PR.

### Known edges (play-test passed; keep an eye on them)

- **The zone's south edge is close behind the barns,** about 14 m behind the team-0 pad, because the road inset clips the hub there. Reversing off the pad puts you out within seconds.
- **Rough now caps climbs at 29.7° for street tyres,** under the KCC's 32° slide angle. Slopes between the two neither climb nor slide. Watch for carts or bots wedged on rough banks.
- **The thin wedge between holes 1 and 9** east of the hub is outside the zone. Stakes run down both sides of it.

## Stage 4b, iOS and gamepad: built as draft #101 (28 Nov), waiting on the user's play-test

Built from prompt C and `docs/superpowers/specs/2026-11-07-ios-gamepad-and-asset-adoption-design.md`, all seven slices, on
`claude/modest-brahmagupta-alqfjt` (the session's branch, not the prompt's `stage-4b-ios-gamepad`). **Do not merge before the
play-test.** The golden is unchanged (`1822785344`): nothing under `src/sim/**` or `src/physics/**` changed, and `PlayerIntent`
did not change.

- **Input** (`src/input/`): `gamepadMapping.ts` (the pure binding table), `GamepadSource.ts` and `MatchInput.ts` (keys and pad
  together, plus which was used last), and `aimAssist.ts`.
  - The standard mapping names positions, so on the SN30 Pro's Nintendo letters, B is the bottom button and X the top.
  - X calls a mortar and Y honks. A is free.
- **Menus:** `src/ui/padMenuNavigator.ts` and `focusNav.ts`. They run on their own animation frame.
  - B presses a `[data-pad-back]` control or sends Esc.
  - `body[data-input]` drives the focus ring and the glyphs.
- **iOS:** `ios/` (Capacitor 8.6.3, Swift Package Manager), `capacitor.config.json`, `npm run ios:sync` / `ios:open`.
  - `docs/IOS.md` has the Mac, signing and TestFlight steps, and the spec §6 VERIFY table.
  - **Nobody has built it in Xcode.**
  - The bundle id `com.teetimeturrets.app` is a placeholder.
- **Governor:** `src/engine/frameGovernor.ts`, wired in `main.ts`, with its mode on the perf overlay. Each match starts uncapped.
- **Size budget:** `tools/sizeBudget.mjs` ends `npm run build`. The budgets are in `docs/ASSET_BUDGETS.md` (28 MB total; 5 MiB a
  data file; 6 MiB a JS chunk, because free drive's bundle is 5.3 MiB). The build is 26.86 MB.
- **Not run here** (no `toktx`, no Blender in the container):
  - `tools/textures/groundKtx2.mjs`;
  - `tools/blender/rebuild_graphs.py`, which must still show byte-identical output.
  The game still loads the ground `.bin` files.
- **HDRI:** `public/hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr` (CC0), the clubhouse turntable's environment only.
- **A match still can't run headless here** (Rapier's WASM faults in this container's Chrome 153; see the 3.5c notes above). So the
  pad in a match is the user's first look. The menus were checked headless with a stubbed pad.

## Stage 5, the rest

Built as a draft PR (28 Nov); see the top of this file. Left from `REVAMP-PLAN.md` § Stage 5:
cross-quad impostors past 250 m (they need a baked alpha texture per species; the low-poly stand-in
took most of the saving), and the spawn follow-up below.

- **Environment target:** `restyle-chase-01.jpg`. It shows raised bunker lips, a clear fairway/rough edge, clumps of 3–7 conifers in the rough, rolling hills and AO. Its greyscale (`restyle-chase-grey-01.jpg`) is the value structure to hit. **Don't copy its grey water;** keep shot 03's teal.
- **#56 trees:** `Trees.ts` still sets `flatShading: true` (line 109). Raise the segment counts and drop the flag.
- **Trees must respect the zone:** reject placements in the zone's lanes. `courseArenaZone(world).contains` is there to call.
- **Follow-up after Stage 5 (user, 29 Sep):** push the carts' spawn positions further out. Check them against the zone's south edge, which is close behind the pads (see above).

## What the style pass left in the code (bears on everything visual)

- **`rbox`:** `[w, h, d, radius]`, 108 triangles. A radius at or above half the shortest side throws when the graph loads, because three would clamp it silently. Blender previews it with an unapplied bevel.
- **Smooth by default.** `SlotSpec.flat` is the opt-in. The exporter writes `flat` only when a material sets the custom property `ttt_flat`, so older exports stay byte-identical.
- **Contact shade.** `mergeGraph` and `mergeGraphInstances` darken a graph's bottom 0.6 m (`groundContactShade`) on every preset. Pass `{ contactShade: false }` for anything whose graph space is not metres above the ground; trees (authored at unit height) and pickups (floating) already do. **Any new merged graph that floats or is scaled must opt out.**
- **AO:** `GTAOPass` on High only (`src/render/post.ts`, 1 m radius, scale 1.5), with `QualityPreset.ambientOcclusion` true on High. Med is the design target and has no AO pass, only the contact shade. Whether Med can afford AO is an open question for a later perf pass.
- **The cart's `frame` slot** (formerly `roof`) is slate and no paint touches it. `CHASSIS_PAINTS` sets only `chassis`.

## Audit findings still open (from 2026-09-26)

- **Performance:**
  - Nameplate line of sight runs up to about 3,500 `heightAt` calls per frame.
  - `CourseGround` is rebuilt every match.
  - About 78 draw calls per cart.
  - Near tiles are never evicted.
  - The sim allocates every tick.
  - The bundle is one 3.6 MB chunk.
- **Economy bug** (Stage 8): `clubhouseState.ts` rebuilds owned items from the equipped set, so an earlier purchase is lost when you switch.
- **Paint and skin** never reach the match renderer (Stage 8).
- **Cross-platform sim determinism** is unscheduled. See `DECISIONS.md`.

## Traps

- **Pre-seed the settings to skip the controls card:** `localStorage["teetimeturrets.settings"] = '{"version":2,"quality":"high","seenControls":true}'`. The field is `seenControls`; `controlsSeen` is silently ignored.
- **The desktop app's browser pane, when hidden, shows stale frames.** Before a screenshot, wait two `requestAnimationFrame`s from `javascript_tool`. Keep each script short, because timers are throttled and long awaits time out.
- **`GTAOPass.OUTPUT.Off` blanks the composer chain** (it writes nothing, then swaps). To compare AO on and off, toggle `pass.enabled`.
- **`tools/simAllocation.test.mjs` caps V8 tiering during its measured windows** (fixed 4 Oct, after a CI-only flake in `syncCurrentPool`). If it fails, read its header first: a real per-tick construction shows the same bytes a tick in both windows, as a planted `{t, u}` object did (40.0 and 40.0).
- **Losing the pointer lock mid-match pauses it.** A tool that calls `document.exitPointerLock()` must press RESUME.
- **See every new test fail before trusting it,** and read the red.
- **Vitest hides `console.log`.** To read a number, assert it against an impossible value and read the failure.
- **The golden is Linux x64's.** Re-record it only from Linux x64 (CI or cloud), in the same commit as the change that moves it.
- **Killing preview servers from Bash:** `ps | grep 'vite preview' | kill` matches the shell itself. Kill by PID.
- **Coordinates:** +z is north. `AUTHORED_CLUBHOUSE` is `{x:-241.2, z:-477.3}`. Rough scales cart speed by 0.72.
- **Blender exports read zeros from hidden collections.** `hide_viewport` on a collection drops its objects from the depsgraph, so `matrix_local` stays at identity, and `export_all` silently writes every node at the origin (seen 4 Oct with the tee sign and pickups). Unhide everything before you export, and check `git diff --stat src/entities/graphs/` after each export.
- **`execute_blender_code` after `read_homefile`:** run the build in a *separate* call, because the context is stale in the same call (`'Context' object has no attribute 'active_object'`).
- **Headless hub screenshots:** a scratch Puppeteer script (`.scratch/hubshots.mjs` in the v3 worktree, untracked) overrides the camera inside the frame's render call.
  - On Med, `render.post` is null (there's no composer), so hook `render.renderer.render`.
  - Headless Chrome logs `RuntimeError: memory access out of bounds` at match start on main too. It's not from the kit; the frames still render.
  - The browser pane only returns 480×360 screenshots, and region zoom isn't supported there.
- **Blender ↔ Three:** Three (x, y, z) is Blender (x, −z, y), so the cart's front is −Y in Blender. Rotations are X plus at most one of Y or Z. Call `view_layer.update()` before reading matrices.
- **Git hygiene:**
  - Always use `git commit -s`, including on merge commits (`git commit --amend -s --no-edit`).
  - Never put AI-session metadata in git.
  - Never use `git add -A`, because the main checkout carries an untracked `.scratch/` and `tools/zzshots.mjs`.
- **Local worktrees from the art session** (`TeeTimeTurrets-artdir`, `-style`, `-cart3`) and their `style-dev` and `cart3-dev` entries in `../.claude/launch.json` are merged work and safe to remove. `TeeTimeTurrets-clubhouse3` (`clubhouse3-dev`, port 5184) is merged work too. Port 5183 belongs to another project, so don't reuse it.
- **A cloud session is Linux x64.** It can record the golden itself, in the same commit as the change that moves it. Check `uname -m` first.
- **Headless smoke in a cloud container runs about 0.8 to 1.3 s a frame** on SwiftShader, and `GameLoop` steps at most 0.25 s of sim a frame. Checks still timed in wall-clock fail there on `main` as well: the 1.6 s drive hold, the 3 s trigger and gauge windows of the fire checks, and the nameplate waits. The game does see the trigger (a reload or a full gauge right after the window closes); the window closes before the poll reports it. The turret camera and club select now wait on sim state and pass there. To show a change, compare against a `main` worktree in the same container.
- **The zone and the golden:** the golden's 40 s script never leaves the zone, so the golden does not cover zone rules. `arenaZone.test.ts` does.
- **CI runs Node 22; the Mac runs Node 26.** V8-sensitive tests can pass locally and time out on CI. Reproduce with `npx -y node@22 node_modules/vitest/vitest.mjs run <file>`.
