# Stage 9: the refactor

Written 2026-11-28. The spec for `docs/REVAMP-PLAN.md`, "Stage 9: refactor". As with Stages 5, 6
and 8, every question in §7 is built to its default; the user asked for the whole stage in one
larger PR.

A refactor changes no behaviour. **The golden fingerprint must not move in any slice**
(`2703140360`, Linux x64), `tools/simAllocation.test.mjs` must still find no allocation in the
tick, and `npm test` must stay green after every commit. That is the stage's acceptance; there is
no play-test beyond a short smoke match.

One change in this PR is not a refactor and does move the golden: the hole 14 slope fix, folded in
at the user's request (§8). It is its own commit, and the golden is re-recorded there and nowhere
else.

What the plan asked for, and where each item lands:

| Plan item | Here |
|---|---|
| Delete the generator: `courseRelaxation.ts`, `solveCourseLayout` and its lobe/circle helpers, `generate*`, `draftHole`, `derivePar` | §2, slice 1 |
| `validateHole` to `sim/holeValidation.ts` | §3, slice 2 |
| `feelProbe` becomes `turretProbe` | §3, slice 2 |
| Split `world.ts` into physicsWorld, rigs, hazardRules, respawn, shots, botDriver, pickups and snapshot, leaving about 300 lines | §4, slice 3 |
| `sim/vec.ts`, an import-direction test, dead members removed | §5, slice 4 |

---

## 1. What exists today

Read from `main` at `737f196`.

- **The course is authored** (`authoredCourse.ts`, `authoredLayout.ts`). The procedural generator
  that came before it is still in the tree:
  - `courseRelaxation.ts` (392 lines): `relaxNine` and `polishCourse`.
  - `courseLayout.ts`: `solveCourseLayout`, `loopRadius`, the lobe constants and their helpers.
    The same file also holds what the authored path uses: `toHoleFrame`, `boundsOf`, `Bounds`,
    `PlacedField`, `inspectLayout` (read by `tools/coursePlan.ts`) and the `courseGeometry.ts`
    re-exports.
  - `course.ts`: `generateCourse`, `generateHole`, `draftHole` and its routing helpers,
    `derivePar`, `DRAFT_BAND`, `FIELD_FOR_PAR`, `corridorBox`, `DOGLEG_MAX_TURN`, `MAX_ATTEMPTS`
    and `PAR_MIX`/`parForIndex`. The authored course reads `CORRIDOR_BAND`, `fieldSizeFor`,
    `biomeForIndex`, `defaultGreen` and `stripeAngleFor` from the same file.
- **Nothing shipped calls the generator.** Its callers are its own tests, the tests that build a
  generated course as a specimen (`courseDressing`, `courseGround`, `courseSurfaces`,
  `courseTerrain`, `routing`, `briefs`), and `tools/feelProbe.ts`.
- **`world.ts` is 1621 lines**: the `Sim` class with its construction, physics world, rigs, the
  fixed step, shots, combat callbacks, mortars, pickups, hazards (water and the zone), respawn,
  bot intent and routing, the render snapshot and the trajectory preview.
- **Import rules are tested in parts.** `tools/simIsolation.test.mjs` keeps `src/sim/**` and
  `src/physics/**` off `render`, `ui` and `app`. `tools/importCycles.test.mjs` forbids value-import
  cycles. Nothing checks the Apache-to-AGPL direction (`src/**` must never import `server/**`) or
  that the sim stays off `three`, `entities`, `input` and `audio`.

## 2. Delete the generator (slice 1)

- **Delete** `courseRelaxation.ts` and its test.
- **From `courseLayout.ts`:** `solveCourseLayout`, `loopRadius`, `COURSE_LOBES`,
  `COURSE_LOBE_DEPTH` and every helper only they reach. Kept: frames, `boundsOf`, `Bounds`,
  `PlacedField`, `HolePlacement`, `CourseLayout`, `inspectLayout` and the re-exports.
- **From `course.ts`:** `generateCourse`, `generateHole`, `GenerateOptions`, `draftHole` and its
  helpers, `derivePar`, `DRAFT_BAND`, `FIELD_FOR_PAR`, `corridorBox`, `DOGLEG_MAX_TURN`,
  `MAX_ATTEMPTS`, `PAR_MIX` and `parForIndex`, and anything else only they reach.
- **Tests** (Q1):
  - Tests of the generator itself go with it.
  - Tests that used a generated course only as a specimen move to the authored course
    (`authoredCourse(2026)` and `buildCourseWorld`), or to `fixedHoleSpec()` where one hole is
    enough. Each keeps its assertion; only the specimen changes.
  - `validateHole`'s own cases are kept (slice 2 moves them).
- **Docs:** comments that point at deleted functions are reworded to point at what exists.

## 3. Moves and renames (slice 2)

- **`sim/holeValidation.ts`** takes `validateHole`, `HoleRejection` and the constants only it
  reads (the grade limits, `MIN_HOLE_LENGTH`, `EDGE_MARGIN` and the centreline sample). Importers
  are updated; `course.ts` does not re-export it (Q2).
- **`tools/feelProbe.ts` becomes `tools/turretProbe.ts`**, and `npm run probe` runs it. With the
  generator gone, it probes the authored course's holes (Q3).

## 4. Split `world.ts` (slice 3)

`Sim` stays the one public class, with the same constructor, `create`, `step`, `reset`,
`dispose` and every public member. The work moves into modules beside it, as functions that take
the `Sim` (or the parts they need) and allocate nothing per tick:

| Module | Takes |
|---|---|
| `sim/physicsWorld.ts` | building and freeing the Rapier world: ground collider, carts' bodies and controllers, the ball pool, the obstacles |
| `sim/rigs.ts` | `CartRig`, building a rig, placing it on a spawn point, the cart transforms |
| `sim/hazardRules.ts` | water (the stroke, the drop) and the zone (warning and drain) |
| `sim/respawn.ts` | death (`killCart`), the respawn timer and the spawn draw |
| `sim/shots.ts` | firing, crediting hits, the mortar call and barrages, the trajectory preview |
| `sim/botDriver.ts` | each bot's intent: targets, ammo and heal seeking, routing over the nav graph |
| `sim/simPickups.ts` | pickup sites and loose balls (`sim/pickups.ts` already holds the site rules, so the per-tick driver gets its own name, Q4) |
| `sim/snapshot.ts` | the render snapshot: cart and pool transforms, interpolation buffers |

- **`world.ts` keeps** the class, its fields, `create`, the fixed step that calls the modules in
  the same order as today, `reset` and `dispose`. Target: about 300 lines; the class's field
  declarations and their doc comments may take it past that (Q5).
- **Order is behaviour.** Every call keeps its place in the tick, every RNG draw its order, and
  every event its push order. The golden is the check.
- **Private members** the modules need become package-internal: readable by the modules, marked
  `/** @internal */`, and not used outside `src/sim/**`. Tests that cast into `Sim` for `rigs`
  keep working.

## 5. Cleanup (slice 4)

- **`sim/vec.ts`** holds the plain `Vec2` and `Vec3` interfaces and the small 2D helpers the sim
  repeats in several files (distance, length, a dot product). The existing types become
  re-exports or imports of it, so no shape is declared twice. Hot-path code keeps its inlined
  arithmetic: a helper is used only where the code already called one.
- **The import-direction test** (`tools/importDirection.test.mjs`) replaces
  `simIsolation.test.mjs` and states the whole layering in one table:
  - `src/sim/**` and `src/physics/**` import nothing from `render`, `ui`, `app`, `entities`,
    `input`, `audio`, `three` or `server`, type-only imports included.
  - Nothing under `src/**` or `tools/**` imports `server/**` (Apache-2.0 must not depend on
    AGPL-3.0).
  - It is seen to fail on a planted import, and it reads the real tree (a premise on the file
    count).
- **Dead members.** A scan for exports that nothing imports outside their own file (tests
  included as importers). Each one is deleted, or kept with a reason in this spec's §8 when it is
  a public tool or a documented seam.

## 6. Checks

Per `docs/TEST-AND-SPEC-PITFALLS.md`, each slice's check is one the change could break:

- **Every slice:** `npx tsc --noEmit`, `npm test` green, the golden unchanged.
- **Slice 3:** the golden and `simAllocation.test.mjs` are the checks: a reordered draw moves
  the golden, and a closure built per tick fails the allocation test.
- **Slice 4:** `importDirection.test.mjs`, seen to fail on a planted `three` import in
  `src/sim/`.
- **The end:** a short smoke match in the browser where this container allows it (a headless
  match crashes here; `docs/HANDOFF.md`), else the play-test.

## 7. Questions (built to the default)

| # | Question | Default built |
|---|---|---|
| Q1 | Generator tests that used a generated course as a specimen | Move to the authored course or `fixedHoleSpec()`; keep the assertion. |
| Q2 | Keep a re-export of `validateHole` from `course.ts`? | No. Importers are updated. |
| Q3 | What does `turretProbe` probe once the generator is gone? | The authored course's holes. |
| Q4 | `pickups.ts` already exists | The per-tick driver is `simPickups.ts`. |
| Q5 | `world.ts` at "about 300 lines" | The logic is out; field declarations with their doc comments may run past 300. |
| Q6 | One PR or one per slice? | One larger PR, at the user's request, with a commit per slice. |

## 8. Built

One PR, one commit per slice, `npm test` green and `npx tsc --noEmit` clean after each.

- **Slice 1 (0809864), the generator is deleted.** Gone: `courseRelaxation.ts` and its test,
  `routing.test.ts`, and the generator's half of `course.ts`, `courseLayout.ts` and
  `courseGeometry.ts`. The tests that used a generated course as a specimen moved to the
  authored course (Q1) and kept their assertions. Moving them found two slope problems on the
  authored course (BACKLOG #28c). The first is a notch on hole 14 above the slide limit, pinned
  there as a known exception and fixed below. The second is the camber on holes 5 and 16.
  Golden unchanged.
- **Slice 2 (8907309), moves and renames.** `validateHole` and its constants move to
  `sim/holeValidation.ts`, with no re-export from `course.ts` (Q2). The authored holes are
  validated with `draftingLimits: false`, which skips the field-box and three-driver checks
  that were written for the generator's draft. `tools/feelProbe.ts` is now
  `tools/turretProbe.ts`, and `npm run probe` checks the authored course's holes (Q3). Golden
  unchanged.
- **Slice 3 (2b28faf), `world.ts` is split.** The module is about 550 lines (Q5). The logic
  moves to the following modules:
  - `physicsWorld.ts`: building the world, the ground, and the cart rig's bodies.
  - `rigs.ts`: the rig type, transforms, and bot seeds and skill.
  - `respawn.ts`: kills and respawns.
  - `hazardRules.ts`: water and the zone.
  - `shots.ts`: shots, the mortar, splash, hit credit and the trajectory preview.
  - `botDriver.ts`: bot intent and routing.
  - `simPickups.ts`: the per-tick pickup driver (Q4).
  - `snapshot.ts`: the previous and current snapshots.

  Each module function takes the `Sim`. Fields the modules need are public and marked
  `/** @internal */`. The constructor, `stepCarts`, `holdIntent` and `stepRig` stay private.
  `world.ts` re-exports what importers already used. The golden is unchanged and
  `simAllocation.test.mjs` passes.
- **The hole 14 fix, at the user's request.** Hole 18's side pond ran out to its field's edge,
  about 150 m off the hole and under hole 14's fairway. The course blend dug a notch there at a
  grade of 0.64, against the 0.625 at which a cart slides.
  - **First try, 4d0ae11: cap side ponds at 80 m.** This took the notch out, and the golden was
    re-recorded as 273097205. **The play-test found it emptied two ponds.** Capped, the ponds on
    holes 15 and 18 face each other, each on ground the other hole owns. The course reads a
    point's material from the owning hole only, so the ponds read as rough: 5% and 6% water,
    against 66% and 48% before.
  - **Built: hole 18's pond moves to its left** (`briefs.ts`), and the cap is gone. The pond no
    longer reaches hole 14 or sits on hole 15's ground. Measured as the area of each pond outline
    that reads as water: hole 12 13,700 m² (73%), hole 15 11,200 m² (66%), hole 16 13,600 m²
    (59%), and hole 18 23,700 m² (91%).
  - **Rejected: flipping hole 15's pond instead.** It came back to only 9%, because hole 15 has
    neighbours on both sides, and it dug a 0.78 notch.
  - **The new check.** `courseWorld.test.ts` holds every pond to at least half water. It fails
    under the 80 m cap (hole 15 at 4%) and on the original layout (hole 18 at 48%).
  - **The golden stays 273097205.** The golden match plays near the clubhouse, where only hole
    18's far-reaching pond touched it, and both fixes remove that pond from there. Measured:
    the original layout gives 2703140360, and both the cap and the flip give 273097205.
  - The camber on holes 5 and 16 is left open, as asked.
- **Slice 4 (26590da), cleanup.**
  - **`sim/vec.ts`** declares `Vec2` and `Vec3` once. `course.ts`, `mapGeometry.ts` and
    `physics/Ballistics.ts` re-export them.
  - **No helpers in `vec.ts`.** The scan found no repeated distance, length or dot helper to
    share: the sim does that arithmetic inline, mostly on hot paths.
  - **`tools/importDirection.test.mjs`** replaces `simIsolation.test.mjs` and holds both rules
    from §5. It was seen to fail on a planted `three` import in `src/sim/vec.ts`.
    - **It reads no test files.** The sim's integration tests drive a real `Sim` through
      `src/input/ScriptedInputSource`, and `loadout.test.ts` checks its tables against the
      render side's. That is their purpose, and they ship in no build.
    - **Tests still catch `three`.** A stray `three` import in a test fails it, because Vitest
      runs tests in the node environment.
  - **Dead members:**
    - **Deleted, because nothing calls them:** `cartGrip`, `obstacleCorner`, and
      `firstBlocking` with its two clip helpers (the mortar spec's "round a building" idea,
      which `navGraph` replaced), plus `DEPOT_CLEAR_M` and `CLUBHOUSE_GAP_M` (the generator's).
    - **No longer exported:** values used only in their own file, mainly tuning constants, plus
      `convexHull`, `signedArea`, `pathLegs`, `blendWeight` and `upgradeValue`.
    - **Still exported:** types used only in their own file, because they name the shapes in
      exported signatures.
  - Golden unchanged.
- **Timing.** `npm test` measured back to back on this container took 74.6 s on `main` and
  77.7 s on this branch, with an earlier run of the branch at 74.4 s. The two are level within
  noise. Both are over the 60 s cap here, as `main` already was before this stage.
