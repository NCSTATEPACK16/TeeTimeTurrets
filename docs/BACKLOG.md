# Backlog

Running list of features and improvements, kept deliberately separate from `ROADMAP.md`.
The roadmap is the committed critical path with pass/fail gates; this is everything else.
Nothing here is scheduled. Add freely; promote to the roadmap only when it is next.

Status key: `IDEA` not designed · `READY` designed, unblocked · `BLOCKED` waiting on
something named · `PARKED` deliberately deferred · **`→ Phase N`** promoted, now owned by that
phase in `ROADMAP.md` — the row stays for its notes, but the roadmap is authoritative.

Revised 31 Aug 2026 against `docs/concept/`. Reading the concept art promoted eight rows and
added twelve, most of them UI the art had always shown and no document had ever claimed. The
element-level detail lives in `docs/UI-SPEC.md`; this file keeps the one-line notes.

---

## Core loop and rules

| # | Item | Status | Notes |
|---|---|---|---|
| 1 | Par per hole + scorecard | **→ Phase 1.75** | `Sim.strokes` and `holedOut` exist. Needs `par` on the hole and a per-round tally. Pulled forward: image 13's results screen has nothing to display without it. |
| 2 | Multi-hole course (front 9) | DONE | Delivered by Phase 2.5. `generateCourse(seed, 9)` returns nine independently-specified holes; `main.ts` plays hole 0. Advancing between them needs Phase 1.75's screen transition, because the renderer's ground mesh is built once at construction — `Sim.loadHole` is the sim-side half and already exists. See `docs/superpowers/specs/2026-09-01-procedural-course-design.md`. |
| 3 | Club selection wired to the swing | **DONE** | Phase 2. `Sim.launch` takes a `club` param; the cart owns the equipped club and 1/2/3 select it. |
| 4 | Reload timers gating re-fire | **DONE** | Phase 2. Owned by `Cart`. Club-swap deliberately does *not* cancel a reload, or swapping away and back would be the game's fastest fire rate. |
| 5 | Aim spread wired with a seeded RNG | READY | `applyAimSpread` takes an injected `random` and nothing injects one. The port is done — `mulberry32` and `hashChannel` are in `src/sim/rng.ts` as of Phase 2.5 — so this is now just wiring a per-shot channel into the call. Still true after Phase 2: the cart fires with no spread at all. |
| 6 | Lie affects the shot, not just the roll | IDEA | Ball in rough/sand should lose launch power. Natural extension of `surfaces.ts`. |
| 7 | Backspin / descent-angle model | IDEA | Would fix the driver's 0.86 roll/carry ratio at the source rather than via loft. |
| 8 | Mulligan / undo last stroke | IDEA | Cheap with `lastSafePosition` already tracked. |

## Cart and combat

| # | Item | Status | Notes |
|---|---|---|---|
| 9 | Kinematic cart controller | **DONE** | Phase 2. KCC in `world.ts`; `Cart.ts` stays Rapier-free and emits a desired translation. Gravity and ground-follow are the controller's, not the cart's. |
| 10 | **Recoil as self-propulsion** | **DONE** | Phase 2, and it grew a rule: a shot only counts as a stroke inside `STRIKE_RANGE` of the ball, so firing away from it is free propulsion. Same button, two uses. |
| 11 | `cartSpeedScale` per surface | **DONE** | Phase 2. Tire type scales how much of the penalty reaches the cart, which is what makes tire choice a trade. |
| 12 | Turret yaw independent of chassis heading | **DONE** | Phase 2. Chase camera tracks the turret, not the chassis. |
| 13 | Ragdoll targets | READY | Unblocked, and the previous shape was **wrong** — joint stiffness/damping are inert in this binding. Pose is held by body type (`Fixed`→`Dynamic` via `setBodyType`), joints only shape the collapse. Read `DECISIONS.md` "Ragdolls" first. |
| 13a | Raise `BALL_DENSITY` for the ragdoll mass ratio | READY | Blocks #13 landing well. 46 g vs a multi-kg limb is ~1:100 and unfixable by joint tuning; target ≤ 1:20. Free in ball flight (mass-independent) — confirm with `npm run probe`. See `DECISIONS.md` "Ball mass". |
| 14 | Cart rollover + auto-right | READY | Port `src/sim/rollover.ts` (65 lines, MIT). |
| 15 | Cart-vs-cart collision and shunting | IDEA | `setApplyImpulsesToDynamicBodies` makes the KCC push dynamic bodies. |
| 16 | Damage / health model | **DONE (sim)** | Phase 3. `src/sim/health.ts` (pure HP), `src/sim/combat.ts` (contact dispatch, damage tuning), cart death → stroke penalty → respawn. Shape only was taken from the reference `damage.ts`; no code. See `docs/superpowers/specs/2026-09-02-targets-health-combat-design.md` and `docs/superpowers/plans/2026-09-02-targets-health-combat-implementation.md`. The HUD health bar those concept shots show now has a model — see `docs/superpowers/specs/2026-09-02-combat-rendering-hud-design.md` and `docs/superpowers/plans/2026-09-02-combat-rendering-hud-implementation.md`. |
| 16a | Ammo per club | **→ Phase 3** | **Superseded in scope**: implemented as one shared pool per cart, not per-club, per explicit user simplification. See `docs/superpowers/specs/2026-09-02-cart-ammo-design.md` §1. |
| 16b | Input abstraction (`InputSource`) | **DONE** | Phase 2. Binding table is a pure function (`input/mapping.ts`); `ScriptedInputSource` is the second implementation and drives the whole Phase 2 gate headlessly, which is what proves the interface is not keyboard-shaped. |
| 16c | Cart cosmetics: turret skin, chassis paint, tire type | **PART DONE** / **3.5** (UI) | Phase 2 landed `TIRE_TUNING` as a real trade (turf fastest on fairway, worst in sand; knobby the reverse). Turret skin and chassis paint are still unbuilt — no reader and no UI until 3.5. The rider is deliberately **not** paintable through this: his four slots (`skin`/`shirt`/`trousers`/`cap`) share no names with the cart's eight, so a chassis repaint cannot reach him. A rider cosmetic would be its own category. |
| 16e | Cart rider | **DONE** | Blender primitive graph, `src/entities/graphs/driver.json`. 15 parts, seated at the wheel, four own slots. Amends `ASSET_PIPELINE.md` §2.2, which rules the *ragdoll target* mannequin procedural because its physics rig is its character rig — the rider has no rigid bodies, so none of that reasoning reaches him. **Invisible from the default chase camera**: the canopy is at y 2.005 and the camera sits 3.6 m up, so he only reads on bot carts, in the clubhouse turntable and at oblique angles. Lowering `CHASE_HEIGHT` toward concept 03's framing is the fix, and is a camera-feel decision, not an art one. |
| 16f | The swing animation | **DONE**, then **removed** with the club turret (15 Dec 2026, #16h) | `GolfClub.setSwing(charge01, reload01)` over `swing_yoke`/`swing_arm`, both authored *below* `barrel_pitch` so swing angle 0 is a no-op on the muzzle. No new sim state: both inputs already existed. One thing is recorded rather than solved: the ball leaves at the top of the backswing rather than at impact (the sim fires on the release edge; closing it means input latency). The flat swing plane it shipped with is **fixed** — see 16g. See `art/README.md`. |
| 16g | Turret geometry and the swing plane | **DONE**; the swing half is gone with the club turret (#16h) | `docs/superpowers/specs/2026-09-08-turret-geometry-and-swing-plane-design.md`, implemented whole. Since 15 Dec, `TURRET_GEOMETRY` lives in `src/sim/cannon.ts` and `pivotHeight` (2.55) names the cannon's trunnions, `cn_pitch`, 0.50 m over the ring. `TURRET_GEOMETRY.pivotHeight` moved 2.05 → 2.60 and now names `barrel_pitch` rather than the yaw ring, which closes the 0.26 m muzzle defect **by construction**; `pivotForward` 0.45 is new and is why `computeMuzzle` reads `heading` as well as `turretYaw`. A 0.55 m pedestal buys a near-vertical swing plane (0.25 rad, was 1.15), the housing pitches back on its trunnion, the club heads gained hosels and heel mounting, and the rider gained ball joints, a neck and fists. The binding constraint turned out to be the **putter**, not the driver — 3° of loft reaches the roof first. |
| 16h | Shooting redesign: a proper swing or a ball cannon, golf shots, handicap aim help | **BUILT** (21 Dec 2026): the Range Cannon, the aim help and touch, §9 steps 1–4 | `docs/superpowers/specs/2026-12-14-shooting-rigs-design.md`. The user chose the **Range Cannon**. Built: the clubs (putter worm burner that streams while held, iron pitch that bites with a divot, driver stinger that knocks a cart off its line), aim as a landing distance with power picked from a range table (`src/sim/cannon.ts`, which flies Rapier's own substeps), the gauge with FLUSH (+1 damage), the cannon graph on the cart's ring (`src/entities/graphs/cannon.json`, posed by `GolfClub.ts`), and hit markers that show the health knocked off (`PUTT! -1`, `DART! -2`, `BOMB! -3`, `DIVOT! -1`). Step 3 (19 Dec): AIM HELP, set to Scratch, Bogey or Beginner in Settings and the pause menu. It covers the lead, solved in the sim (`src/sim/lead.ts`); the ring holding its spot during a shot; Bogey's lead ring, its slowdown near the lead and its draw; and Beginner's lock-on, with Tab or R3 to the next target, a turret that lines up and seeded spread. It also adds the caddie, on C or d-pad down, and the HUD for mouse and pad (UI-SPEC H21–H24). See spec §12. Step 4 (21 Dec): the touch layer (#34d), so an iPhone or iPad plays with no controller: a floating drive stick, the right half as a touchpad, FIRE with hold, flush and CANCEL, the club, caddie and mortar chips, a tap on a cart to lock it on Beginner, and the HUD laid out round the thumbs. Bots do not lead yet. Refinement is #16i; touch haptics are #34f. |
| 16i | Range Cannon refinement, and clubhouse specs and attachments for the cannon and cart | IDEA | The user's ask on 15 Dec 2026, for later. **Clubhouse:** the club cards show POWER, RANGE (the cannon's aimable span) and RELOAD; add the cannon's own specs (flush window, divot radius, knockback, stream rate) and sell **attachments** that change them: barrel kits beyond the three (a longer Big Dog, a wider bell, a four-tube Putt-Putt), a bigger hopper, a quicker gauge, and cart parts (a ram plate, a roll cage, a bucket rack). Each a stat with a real trade in `CLUB_STATS` or `CART_TUNING`, never a second copy of one. **Refine from play-tests:** an iron bites to 15% of its pace but still trickles down a slope (4–10 m off the tee box, measured); bots fire the putter from 25 m (`BOT_FIRE_RANGE`, where every putt is still live) and never flush; the flush window (0.25 s) and the gauge (0.3 s) are first guesses. **Cost:** a cart draws 31–34 meshes with the cannon, up from 21 (`GolfClub.test.ts`). Folding the cannon's fixed colours (cream, brass, gauge, turf) into fewer slots, or spinning the drum ears, are the levers either way. **Still the old turret:** the title screen's drawn cart (`ui/title/titleArt.ts`) swings a club, and the Scene Gate's cart baselines predate the cannon (`npm run gate -- --update-baseline` once a person has looked). |
| 16d | Cart-mode `sim.ballLoaded`/`view.ballLoaded` reads are stale | **DONE** | Fixed by deleting rather than rewiring: `ballLoaded` and `ballInReach` are gone from the codebase entirely, not patched to read the new mechanic. `FrameView.turretLoaded` replaces them, derived straight from `cart.ammo` (`sim.mode === SwingMode.Cart && sim.cart.ammo > 0`) — the stale flag wasn't just outdated, it was actively harmful, since it kept describing a "drive over the ball to load it" mechanic the ammo fork had already replaced. See `src/main.ts`'s `turretLoaded()` and `src/render/scene.ts`'s `FrameView.turretLoaded`. |

## CTF and modes

| # | Item | Status | Notes |
|---|---|---|---|
| 17 | Heavy flag-ball as a dynamic body | READY | Giant golf ball, high mass, own rolling resistance. Cannot be picked up — must be struck. |
| 18 | Base zones + capture scoring | READY | Sensor colliders. |
| 19 | Flag-ball reset on stalemate | IDEA | If it ends up somewhere unreachable. |
| 20 | Stroke-play race mode | READY | Non-combat: first to hole out wins. Good low-risk mode to ship first, and the one already playable. Named `STROKE` in image 12. |
| 20a | `TARGETS` mode | **DONE** (30 Nov, as Target Range: pop-up gophers, no damage, its own ride card; first to 8 gophers ends it, 19 Dec) | The third tab in image 12's lobby — Phase 3's ragdoll work promoted to a mode with its own scoring. Image 13's `TARGETS DOWN` tile is its round stat. Named for the first time in `UI-SPEC.md` §5. |
| 20b | Mode-scoped rulesets | **→ Phase 3.5** | One switch deciding whether damage and ammo are live. Cart-only mode settled the near term by removing the other side of the switch: damage and ammo are always on, and `hudState.combatVisible` is unconditionally true. `STROKE` returns as a mode when the dormant stationary swing does, and that is when this switch becomes real. |

## Course features

| # | Item | Status | Notes |
|---|---|---|---|
| 21 | Water surface rendering | READY | Sim side done (`WATER_LEVEL`, hazard rule). Needs one translucent plane + a splash effect. |
| 22 | Sand visual distinction | READY | Sim side done. `surfaceAt` can drive per-vertex mesh colour. |
| 23 | **Clubhouse / HQ hub** | IDEA | Main screen, upgrades, loadout (image 11). Registers into the Phase 1.75 screen manager rather than inventing a lifecycle; build all geometry fresh — the reference garage contributes its *phase pattern* only (see REUSE-MAP). |
| 24 | **Food & drink carts (pickups)** | **→ Phase 3** | The ammo bucket half is **in progress**, see `docs/superpowers/specs/2026-09-02-cart-ammo-design.md`. Drink/hotdog pickups remain unbuilt and out of this spec's scope. |
| 24a | **Knockable targets / ragdolls** | **DONE** | Phase 3. `src/sim/entities/Target.ts`: eleven capsules held rigid by body type, whole rig flipped to Dynamic on a ball contact, revolute limits on the created joint, self-collision off via groups, post-impact velocity clamped. Three are hardcoded along the tee→cup corridor, the same interim placement the ammo bucket uses. No auto-recovery: a target stays down until the next hole. Ragdolls now render — the sim-only gap is closed, see `docs/superpowers/specs/2026-09-02-combat-rendering-hud-design.md` and `docs/superpowers/plans/2026-09-02-combat-rendering-hud-implementation.md`. |
| 25 | Trees / obstacles | **→ Phase 3** | Procedural cone-stack + cylinder trunk per image 01. Promoted because they are **collision geometry** in every environment shot, not decoration — a ball passing through a tree is a first-minute bug. Seeded scatter, off the fairway corridor. Reference `src/world/**` is Reserved — do not look at it. |
| 26 | Dog-leg holes | IDEA | `surfaces.ts` fairway corridor is currently a straight tee→cup segment; make it a polyline. |
| 27 | Wind | IDEA | Cheap and very golf. A constant force in the ball integrator. |
| 28 | Elevated tees / greens | IDEA | Pads already support arbitrary height; currently they inherit local terrain. |
| 28a | Blend-band gradient cap | IDEA | The corridor's 10 m blend band (between `HALF_WIDTH` and `HALF_WIDTH + BLEND_WIDTH`) — the carving lerp in `terrain.ts`'s `heightAt`, between centreline height and free noise — can locally exceed 40° of gradient where macro-noise relief is large. Measured on a shipped nine-hole course, roughly 6–7% of fairway-classified ground in that band is steeper than its own blended `crr` (surfaces.ts) can arrest, so a ball landing there never settles there. Found in the final whole-branch review of Phase 2.5; not an explicit design target of the Task 9 slope-budget system, which only bounds the green and corridor interior — the blend band was never budgeted or tested. Accepted as-is for now (arguably desirable "fairway edges roll you toward the rough" flavor), not a bug to fix. Needs its own design decision later: either a dedicated blend-band gradient cap, or formally accepting the current behaviour. |
| 28b | Bucket placement validity checks for the full course map | BLOCKED | Analogous to `holeValidation.ts`'s `validateHole` playability checks. Blocked on the multi-hole map (`docs/RESEARCH-TERRAIN.md` / the procedural course generator). See `docs/superpowers/specs/2026-09-02-cart-ammo-design.md` §7. |
| 28c | Two slope findings on the authored course | PARTLY DONE | Found in Stage 9, when tests that had used the deleted generator's course moved to the authored one. (1) **Fixed in Stage 9:** a blended notch on hole 14 (grade 0.64 against the 0.625 a cart starts sliding at), dug by hole 18's side pond reaching some 150 m off its own hole under hole 14's fairway. Hole 18's pond now lies on its left (`briefs.ts`). A first fix capped side ponds at 80 m; the play-test found that it left holes 15 and 18's ponds facing each other on each other's ground, where the course reads rough, at 5% and 6% water, so it was replaced. `courseTerrain.test.ts` holds every hole to the limit with no exception, and `courseWorld.test.ts` holds every pond to at least half water. (2) **Open:** holes 5 and 16 are a hair over the 4° camber limit (0.0704 and 0.0700 against 0.0699, about 4.03°); `npm run probe` reports them. |

## Presentation

| # | Item | Status | Notes |
|---|---|---|---|
| 29 | Hit markers / floating text | **→ Phase 4** | Ease-out, 0.8–1.5 s, rise-and-fade. Projection formula in `ARCHITECTURE.md` §2c. Copy from image 00: `+100`, `DIRECT HIT!`, `HOLE IN ONE!`, `CRITICAL HIT!`, `SAND TRAP!`. |
| 30 | Marker cluster manager | **→ Phase 4** | Vertical stacking + randomised X drift when several land together. |
| 31 | Chase camera behind the cart | **DONE** | Phase 2. Tracks the **chassis**, not the turret: behind the turret the club-barrel is permanently foreshortened to a stub, and the club is the read. Clamps the eye above terrain so reversing into a slope does not put the camera inside the heightfield. Stationary mode keeps Phase 0's ball-follow framing. |
| 32 | Ball-flight tracer | **DONE** | Stage 3.5a: additive sprite dots behind any ball over 9 m/s (`render/trails.ts`). A fading line behind the ball reads well on a long drive (images 00, 04, 15). Optional inside Phase 4; first thing to cut if it runs long. |
| 33 | Shot-power HUD showing the club | **→ Phase 4** | `#power-fill` exists; needs club identity and reload state. Vertical orientation per images 02/08, not 00's horizontal. |
| 34 | Minimap / hole overview | **DONE** (29 Nov: the corner minimap, `ui/miniMap.ts`, beside the `M` map) | `surfaceAt` renders a top-down course map for free — no authored data, nothing to sync or replicate. Promoted from `IDEA` because it is in **every** in-game concept shot (02, 03, 08, 09, 14) while sitting unscheduled here. |
| 34a | Event banners | **→ Phase 4** | Image 08's `WATER HAZARD` / `PLUS ONE STROKE`. A separate component from #29 — screen-anchored, one at a time, longer dwell. Fires on water, out-of-bounds, hole-out. |
| 34b | Cart nameplates | **→ Phase 4** | Images 07, 09. Team-coloured name pill + health bar over each cart. Same projection as #29 but persistent per-frame, not one-shot. |
| 34c | Trajectory preview arc | **→ Phase 4** | Image 02. Needs a non-mutating `Sim.previewTrajectory()` that never touches the Rapier world. A preview that lies is worse than no preview. |
| 34d | Touch control layer | **DONE** (21 Dec 2026, shooting step 4, #16h) | Image 14, as the shooting spec's §5 revised it; what was built is spec §12 "Step 4" and UI-SPEC §4. `InputSource` did not change: touch is one new class (`input/TouchSource.ts`, over the DOM-free `input/touchPad.ts`), folded with the keyboard and the pad by `mergeIntents`. The one addition is an action, not an interface change: `PlayerIntent.pickTarget`, Beginner's tap on a cart, which the sim checks. Drive on a floating left stick, aim by dragging the right half, FIRE 124 px with hold to fill and flush and a CANCEL target, chips for the clubs, the caddie and the mortar, pause, horn and map at the edges, safe areas, no zoom, scroll or callout. A touch screen needs no controller; a pad that speaks takes over. Smoke: `npm run smoke:touch` (no overlaps at 844×390 and 1180×820) and the touch tests in `src/input` and `src/ui`. |
| 34e | Fairway mow stripes | **→ Phase 4** | In every course shot. Alternating bands along the fairway axis, per-vertex from `surfaceAt` in the same pass as sand tinting. Cheap, and it is most of what makes the art read as golf. |
| 34f | Touch haptics | **NEXT** | Out of step 4's scope by the user's goal. A tick on a shot, a thump on a flush and on a hit taken, a buzz when the lock takes. Safari on iOS has no Vibration API (caniuse), so it is the app only, through Capacitor Haptics (spec §Sources); the web build stays silent. Off with a setting. |

## Screens and shell

New section. The concept art has always shown a title screen, a lobby, a results screen and a
clubhouse; until now no document contained the idea that the game has screens at all.

| # | Item | Status | Notes |
|---|---|---|---|
| 42 | `ScreenManager` | **→ Phase 1.75** | One active screen, explicit enter/exit, each disposing its own geometry and materials. The reason the phase exists — a screen manager retrofitted onto a single always-live scene is a rewrite. |
| 43 | Title screen | **→ Phase 1.75** | Image 10. Logo, `PLAY`/`CLUBHOUSE`/`MULTIPLAYER`/`SETTINGS`, version string, **live course backdrop**. The live backdrop is deliberate: it forces the renderer-sharing requirement out into the open in the cheapest phase. |
| 44 | Results screen | **→ Phase 1.75** | Image 13. Nine columns + `TOTAL`, par/strokes rows, under-par ringed green and over-par boxed red, four stat tiles, `MAIN MENU`/`NEXT HOLE`. |
| 45 | Round stats | **→ Phase 1.75** | Direct hits, longest drive, targets down, accuracy. Recorded from the start even while three read zero — Phase 3 fills them, Phase 3.5 spends them. |
| 46 | Settings screen | IDEA | Not drawn anywhere. Ships as a stub in 1.75 so the title screen has no dead button. |
| 47 | Match lobby | **→ Phase 5** | Image 12. Mode tabs, two team columns of ready-slots, region/ping. Novel only if the screen manager and mode set don't already exist — which is the point of building both earlier. |
| 48 | Coin economy | **→ Phase 3.5** | Earnings from #45's four tiles, spent on #16c. Price tire type as a stat, not a skin. |

## Platform

| # | Item | Status | Notes |
|---|---|---|---|
| 35 | Colyseus room + schema | PARKED | Phase 5. Do not start early. |
| 36 | ~~Dual licence~~ | **DONE** | Enacted 31 Aug 2026: Apache-2.0 `src/**`+`tools/**`, AGPL-3.0-or-later `server/**`, DCO in `CONTRIBUTING.md`. See `LICENSES.md`. Apache over MIT for the patent grant. |
| 37 | Self-test runner | **PART DONE** | Vitest landed in Phase 2 (`npm test`, node environment, colocated `*.test.ts`) and Rapier runs inside it, so `Sim`-level integration tests are cheap. Still open: recorded, diffable **pose baselines** for Phase 3's ragdoll gate — a runner exists now, the baseline format does not. |
| 38 | ~~`docs/ATTRIBUTION.md`~~ | **DONE** | Superseded by root `NOTICE`, which is the Apache-2.0 convention and already has the entry template. Fill it in on the first port; do not create a second attribution file. |
| 41 | `Dockerfile` + `docker-compose.yml` | READY | The documented self-host path, per `DECISIONS.md` "Hosting". Caddy for TLS/WS proxy. `fly.toml`/`railway.json` optional alongside, never primary. |
| 39 | Trademark search for "TeeTimeTurrets" | IDEA | Flagged in `RESEARCH-NEEDED.md`; needs a real search, not a guess. **Downgraded** by the 31 Aug 2026 rename from "CallofGolf" — the ordinary pre-users check now, not an urgent one. |
| 40 | Bundle size | IDEA | Currently 3.4 MB (1.2 MB gzip), dominated by the Rapier WASM. Code-split the clubhouse from the course. |
| 49 | Stage 8: no chassis paints in team hues | DONE (Stage 8, 28 Nov: `sunset` is now plum and `marshal` slate, ids and prices kept; `loadout.test.ts` holds every paint 120 RGB units from both canopies) | Team colour now lives on the canopy (blue `0x2F7BE0`, orange `0xF07A1A`, `src/render/teamColors.ts`, Stage 7). The `sunset` (orange) and `marshal` (blue) chassis paints come close enough to blur which side a cart is on. Retune them, or keep them showroom-only. See `docs/art/specs/cart-v2.md`. |
