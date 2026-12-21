# TeeTimeTurrets — UI specification

Derived from `docs/concept/` by reading the images, not from a prior written spec. Its job is
to be the one place Phase 4 checks itself against, so nobody has to re-derive the HUD from
sixteen pictures a second time.

**This document is descriptive of intent, not of pixels.** The concept art is AI-generated
reference (see `docs/concept/README.md` on provenance and why none of it ships). Where a
number here is load-bearing it comes from the sim, not from measuring a JPEG.

Three rules that follow from `AGENTS.md` and constrain everything below:

- UI is a **DOM overlay** over the WebGL canvas, never geometry in the scene. The one
  exception is world-anchored decoration that is genuinely 3D (the pickup glow cylinders in
  image 06).
- UI **reads sim state and never mutates it.** Input becomes an explicit intent call
  (`sim.launch(yaw, power)`), per `ARCHITECTURE.md` §1.
- Anything positioned from a world point uses the projection in `ARCHITECTURE.md` §2c and is
  `transform: translate3d(...)`-positioned, never `left`/`top`.

---

## 1. Two HUDs, one game

The art shows two distinct HUD configurations, and reading them as one HUD is the mistake this
section exists to prevent. They correspond to the two modes `ROADMAP.md` Phase 2 says will
coexist:

| | **Swing HUD** (stationary shot) | **Cart HUD** (driving/combat) |
|---|---|---|
| Reference | 02, 08 | 03, 07, 09, 14 |
| Stroke + par chip | ✅ | ✅ (08 only, when both are live) |
| Power meter | ✅ | ✗ — charge is replaced by fire-and-reload |
| Reload gauge | ✗ | ✅ |
| Health | ✗ | ✅ |
| Club selector | ✅ full labels | ✅ icons only (03) |
| Minimap | ✅ | ✅ |

**Image 08 is the maximal case** — it carries stroke, par, surface, power meter, health,
reload, club selector, minimap, *and* an event banner simultaneously. Build Phase 4's layout
so 08 fits without overlap; every other shot is then a subset that composes by hiding
elements, not by relayout.

**Dormant since cart-only mode.** The two-HUD split above is not live: the cart is the only way
to play, `PlayerIntent.toggleMode` is gone, and `Sim.mode` is fixed at `Cart` for a sim's
lifetime. `hudState.combatVisible` is unconditionally true and there is no `STANDING` label. The
Swing HUD column is kept as the specification for the "true golf" mode `Sim.ball`, `Sim.launch()`
and `SwingMode.Stationary` are being kept in the tree for — see
`docs/superpowers/specs/2026-09-03-cart-combat-mode-design.md` §1 and §3.

Image 14's two mode buttons (`DRIVER`, an icon of a figure at a wheel; `CLUBSWAP`, a figure
with a club) read as a **mode toggle**, not a club choice — further support for the two-mode
split, and the clearest statement in the art of how a player moves between them.

---

## 2. HUD element inventory

`Phase` is the phase that owns first delivery. Where two are listed, the first owns the state
and the second owns the presentation.

| # | Element | Art | Phase | Fed by | Notes |
|---|---|---|---|---|---|
| H1 | Stroke + par chip | 02, 08 | 1.75 / 4 | `Sim.strokes`, `Hole.par` | Top-left stack. `par` does not exist yet — Phase 1.75 adds it. |
| H2 | Surface chip | 08 | 4 | `Sim.surfaceUnderBall` | Icon + label under H1. Already populated every tick; currently invisible. |
| H3 | Power meter | 02, 08, 00 | 4 | `Cart.charge`, `Cart.flushReady` | Extends the existing `#power-fill`. Art is inconsistent on orientation (02/08 vertical, 00 horizontal) — **vertical**, it reads better beside a portrait phone layout. **Built (29 Nov):** a vertical meter beside the club selector, `#power-track` in `src/ui/hud.css`. **Since the Range Cannon (15 Dec)** it is the cannon's pressure gauge, not the shot's power: distance comes from the aim, the gauge fills over 0.3 s while the trigger is held, and it turns green while letting go would FLUSH (+1 damage). |
| H4 | Club selector | 02, 03, 08, 00 | 2 / 4 | equipped `ClubType`, `CLUB_STATS` | Three buttons, active one outlined. Labels on desktop (02/08), icons only when cramped (03). 00 adds per-club POWER/RANGE/RELOAD bars — that variant belongs to the clubhouse (S3), not the HUD. **Built (29 Nov):** three cards bottom-right with drawn heads (`hudIcons.ts`) and their keys; the equipped one is raised. |
| H5 | Reload gauge | 03, 07, 08, 09, 14 | 2 / 4 | `Cart.reloadRemaining` ÷ `CLUB_STATS[club].reloadSeconds` | Must actually block re-fire, per Phase 2's gate. **Built (29 Nov):** a shade draining off the equipped club card, its length read off the timer (`hudState.reload01`). |
| H6 | Health bar | 03, 07, 08, 09, 14 | 3 / 4 | `Cart.health` | **Built.** Heart icon + bar, presented by `src/ui/hud.ts`. |
| H7 | Ammo counter | 06 | 3 / 4 | `Cart.ammo` | **Built.** Bottom-left card, presented by `src/ui/hud.ts`. **Hidden entirely in stroke-play** — see §5. |
| H8 | Minimap | 02, 03, 08, 09, 14 | 4 | `surfaceAt`, entity positions | **Built.** `M` cycles closed -> this hole -> the whole course -> closed, `Escape` closes from anywhere; `src/ui/courseMap.ts` draws it and `src/ui/mapCamera.ts` frames it, both from `src/sim/mapGeometry.ts` -- the same functions the committed hole plans are drawn from. In *every* in-game shot; the single most under-planned element in the old roadmap. Top-right, rounded. Renders from `surfaceAt` alone — no authored map data, so nothing to keep in sync (same argument as `surfaces.ts`). Shows hole shape, own heading arrow, and in multiplayer a dot per cart (09). Since 3.5c it also shows each capture flag as a lettered disc in its owner's colour (`MapMarker` kind `"flag"`). **Corner minimap built (29 Nov):** `src/ui/miniMap.ts`, always on top right, heading-up, far flags and allies pinned to the rim; hidden while `M` is open. |
| H9 | Trajectory preview arc | 02 | 4 | new `Sim.previewTrajectory()` | Solid arc through the air + dashed line on the ground. Needs a **non-mutating** integration of `computeLaunchVelocity` — it must not touch the Rapier world or advance `Sim`. **Since 15 Dec** it ends in the Range Cannon's landing ring (`AimArc.ts`), with the iron's divot drawn round it. The arc flies the shot at the aimed distance's power, and a real shot lands within 0.2 m of the ring. |
| H10 | Ball-flight tracer | 00, 04, 15 | 4 (optional) | ball position history | Fading trail behind a struck ball. BACKLOG #32. **Built in Stage 3.5a** as additive sprite dots (`render/trails.ts`), from frame-to-frame ball motion. |
| H11 | Hit markers | 00, 05 | 4 | ball/target collision events | `+100`, `DIRECT HIT!`, `HOLE IN ONE!`, `CRITICAL HIT!`, `SAND TRAP!`. Ease-out 0.8–1.5 s rise-and-fade (`DECISIONS.md`). One-shot DOM nodes; cluster manager stacks them. **Since 15 Dec** a hit shows the health it knocked off, with the shot's word: `PUTT! -1`, `DART! -2`, `BOMB! -3`, `DIVOT! -1`, `MORTAR! -N`, `RAM! -N` (`ui/hitFeedback.ts`). A flushed shot pops `FLUSH! +1` at the muzzle, and a kill still reads `ENEMY DOWN +100`. |
| H12 | Event banner | 08 | 4 | rule events | Full-width centred two-line card — headline + consequence (`WATER HAZARD` / `PLUS ONE STROKE`). **Distinct component from H11**: screen-anchored not world-anchored, one at a time, longer dwell. Fires on water, out-of-bounds, hole-out. |
| H13 | Cart nameplates | 07, 09 | 4 | remote cart positions | **Built**, less the health bar. Rules in `src/ui/plateState.ts`: distance exact under 100 m, rounded to 25 and marked approximate to 300 m, no number past it; allies render through terrain, enemies only in line of sight and fade over a second once it breaks. Floating pill above each cart: team-coloured name, plus a health bar in 09. Reuses H11's projection but persists per-frame rather than being one-shot — budget for that difference. |
| H12a | Pre-match countdown | none (Stage 3.5a) | 3.5 | `Match.countdownRemaining` | `#countdown`: one huge centred word, TEE TIME · 3 · 2 · 1 · FORE!, punching in per beat, with beeps and an air horn. Carts can aim but not drive or fire until FORE!. |
| H12c | Flag callouts | none (Stage 3.5c) | 3.5 | `flagCaptured`, `flagNeutral` | Through H12's banner, worded by `ui/flagBanners.ts`: `FLAG A TAKEN / THEY BLEED A STROKE EVERY 20 S` (or `HOLD TWO TO MAKE THEM BLEED`), `THEY TOOK FLAG B / WE BLEED…` (or `DON'T LET THEM HOLD TWO`), and `WE LOST FLAG C / TAKE IT BACK`. A bleed stroke is not a banner: it is H14's timer and a clap. |
| H12b | Streak and stretch callouts | none (Stage 3.5a) | 3.5 | `kill` events, clock | Through H12's banner (`BannerFeed.push`): BIRDIE/EAGLE/ALBATROSS for 2/3/4 kills within 4 s; ON THE GREEN/CLUB CHAMPION/GREEN JACKET for 3/5/8 without dying; FINAL 30 at 30 s left, when the clock also pulses orange. |
| H14 | Team score strip | 07, 09 | 3.5 / 5 | mode scoring, `Sim.captures` | Top-centre. **Built (3.5c):** `US n — THEM m` (deaths plus strokes bled to flags), then a row of three capture-flag chips A B C (`#hud-flags`, built by `hud.ts`, empty in markup). A chip is filled in its owner's colour, grey when neutral; a fill rising from the bottom shows how far a capture leans and toward whom; it pulses while contested. Under it, `WE BLEED −1 IN 12s` / `THEY BLEED −1 IN 12s` while a side holds two. Rules in `hudState.ts`. Four dots with counts for free-for-all (09) is still Phase 5's. |
| H18 | Capture flags on the greens | none (3.5c) | 3.5 | `captureSites`, `CaptureField.owner` | **Built.** `render/captureFlags.ts`: a `Flagstick` at three times true scale on holes 14, 10 and 9's cups, its cloth in the owner's team colour (white when neutral), a lettered card above it, and a ring on the grass at the 12 m capture radius in the same colour. |
| H15 | Touch controls | 14 | step 4 | `InputSource` (`TouchSource`) | **Built** (shooting step 4, 21 Dec 2026): `ui/touchControls.ts` and `.css`, a layer over the HUD and under the pause menu, drawn from `TouchPad`'s state while touch is the input. A floating stick on the left half (a faint 136 px ring at rest); in the bottom-right corner FIRE (124 px, sunset orange, the gauge round its rim and the reload as a shade), BRAKE (104 px) left of it, and CANCEL (72 px, up and left) while a gauge fills; a row of 48 px chips above FIRE (MORTAR while held, CADDIE, putter, iron, driver with its lock); ❚❚ and the horn top-left and MAP by the minimap, 44 px. Every control shows a pressed state, and a control that cannot be used now is hidden. While touch is the input the HUD moves out of the thumbs' way (`body.touch-play`). See §4. |
| H16 | Coin balance | 11 | 3.5 | player wallet | Clubhouse only, not on-course. |
| H19 | Mortar chip | none (3.5c) | 3.5 | `Cart.mortars` | **Built.** `#hud-mortar`, under the ammo card: `MORTAR [G]` on a pulsing red card while one is held. Ships `hidden`, so only `hud.ts` can show it; hidden again when it is spent or the cart is dead. |
| H20 | Mortar telegraph | none (3.5c) | 3.5 | `mortarCalled` | **Built.** `render/mortarRings.ts`: a red ring of the 8 m spread where the barrage lands, with a disc that fills it over the 2 s before the first ball, seen by everyone. A falling whistle, heard from the ring (centred for the caller). A red ring on the M map for the 3 s. `INCOMING! / MOVE` through H12, once, when the player's cart is inside a ring. When the kill that earns a mortar also earns a streak callout, its second line reads `MORTAR READY [G]`. |
| H17 | Pin marker | prop sheet | 4 | `terrain.cupPosition`, ball position | **Built.** A chip over the flagstick labelled with whole **yards** from the **ball** to the cup — the number a club choice is made against, and the game's only distance readout. Reuses H13's projection and persists per frame rather than being one-shot. **Edge-clamped, not hidden**, when the pin is off camera, which is the one way it differs from H13: the flagstick is modelled at true scale (~2.1 m), so from the tee it is a few pixels of white and this is what makes it findable. Derived in `src/ui/hudState.ts`, presented by `src/ui/pinMarker.ts`. |
| H21 | Lead ring and path dots | none (shooting spec §6) | step 3 | `Sim.assist.lead`, `assist.onTarget` | **Built.** `entities/LeadMarks.ts`: on Bogey and Beginner, a gold ring on the course where the shot should land to meet the focus (Bogey: the enemy whose lead is nearest the landing ring, within 9 m; Beginner: the lock), breathing slightly, and six dots along that cart's predicted path to it (none for a cart standing still). Both turn green when a shot fired now would hit. Nothing on Scratch. Filled each frame by `ui/assistHud.ts` into `FrameView.lead`. |
| H22 | Flight time | none (shooting spec §6) | step 3 | `Sim.assist.lead.time` | **Built.** `.lead-tag`, a gold pill over the lead ring: how long the shot takes to get there, `1.2 s`, green when it would hit. |
| H23 | Lock marker | none (shooting spec §6) | step 3 | `Sim.assist.lock`, `.aligned` | **Built.** `.lock-marker`, Beginner only: four gold corner brackets round the locked cart, sized by distance, closing in over 0.25 s as it locks, with a pill below: `BOT 3 · 45 m · IRON` (the lead's range and the club). Green when the turret has the shot lined up. Tab or R3 moves it to the next target to the right. |
| H24 | Caddie toast | none (shooting spec §6) | step 3 | `caddie` event | **Built.** `.caddie-toast`, low in the middle for 1.4 s: the club the caddie handed and its shot (`Caddie: iron, pitch`), or `Caddie on` / `Caddie off · C brings it back` (`D-pad ↓` on a pad, `The CADDIE chip` on touch). On a phone with touch it wraps onto two lines, clear of the chips. |

## 3. Screen inventory

| # | Screen | Art | Phase | Contents |
|---|---|---|---|---|
| S1 | Title | Clubhouse Sunset (2026-11-25; was 10) | 1.75 | The illustrated Clubhouse Sunset title (`src/ui/title/`): the Tee Time Links logo (`art/brand/tee-time-links.svg`) over a `TURRETS` banner, the turret cart driving across firing balls, `TEE OFF` in orange, then `CLUBHOUSE` / `SETTINGS` / `MULTIPLAYER` (disabled until built); version string bottom-left. `TEE OFF` opens **Choose Your Ride**: `Turrets` (the arena match), `Chill` and `Joyride` (free drive, the separate app at `/drive/`). DOM only, no live 3D backdrop since 2026-11-25; see `DECISIONS.md` "Free drive lives in drive/". |
| S2 | Results | 13 | 1.75 | `RESULTS` + `FINAL SCORE`; a 9-column grid with `PAR` and `STROKES` rows and a `TOTAL` column; under-par cells ringed green, over-par boxed red; four stat tiles — `DIRECT HITS`, `LONGEST DRIVE`, `TARGETS DOWN`, `ACCURACY`; `MAIN MENU` / `NEXT HOLE`. Those four tiles are the natural input to the Phase 3.5 economy, so record them from Phase 1.75 even while three of the four read zero. |
| S3 | Clubhouse loadout | 11 | 3.5 | Cart on a lit turntable; left category list `TURRET SKIN` / `CHASSIS PAINT` / `TIRE TYPE` with swatch columns; right column of per-club `POWER` / `RANGE` / `RELOAD` stat cards; coin balance; `BACK` / `CONFIRM`. |
| S4 | Match lobby | 12 | 5 | `LOBBY`; mode tabs `STROKE` / `CTF` / `TARGETS`; two team columns with per-slot cart icon, name, and ready tick; empty slots shown as dashes; `LEAVE` / `READY`; region + ping. First place the three mode names appear together — see §5. |
| S5 | Settings | 10 (button only) | 1.75 (stub) | Not drawn. Ship as a stub in 1.75 so the title screen has no dead button. |

## 4. Input inventory

Image 14 was the requirement list for Phase 2's `InputSource` interface, and it held: the touch
layer (shooting step 4, `BACKLOG.md` #34d) is one new class, `TouchSource`, with no change to the
interface. Its one addition is an action, Beginner's tap on a cart (`PlayerIntent.pickTarget`).
The control surface as built, with the shooting spec's §5 in place of image 14's mode toggle and
CLUBSWAP (there is no swing HUD to toggle to, and the clubs are three chips):

| Intent | Keyboard and mouse | Touch | Pad (SN30 Pro) |
|---|---|---|---|
| Drive | W A S D | floating stick, anywhere on the left half | left stick |
| Brake | Shift | `BRAKE`, held | L2 |
| Turn the cannon | mouse x (pointer lock) | drag on the right half, 0.0055 rad/px | right stick x |
| Landing distance | mouse y, wheel, R / V | drag up and down on the right half, span/300 per px | right stick y |
| Fire, hold, flush | left click, Space or F | `FIRE` (124 px): tap, or hold and let go; drag while held to nudge | R2 |
| Back off a shot | right click | let go of `FIRE` on `✕ CANCEL`, or tap it | B |
| Clubs | 1 2 3 | putter, iron, driver chips | d-pad ← ↑ →, L1 / R1 |
| Caddie | C | `CADDIE` chip | d-pad ↓ |
| Next target (Beginner) | Tab | tap the cart; Tab and R3 still cycle | R3 |
| Mortar | G | `MORTAR` chip, while one is held | X |
| Horn, map, pause | H, M, Esc | the horn and ❚❚ top-left, `MAP` by the minimap | Y, Select, Start |

- **Which input is in use** is the one that last spoke. A touch-first device starts on touch;
  a pad that speaks takes over, and the next touch takes back. The controls card lists the input
  used last (`body[data-input]`).
- **While touch is the input** (`body.touch-play`) health and balls go top-left under ❚❚ and the
  horn, the kill feed under them, and the status line to the bottom centre; the club row, the
  gauge and the mortar card go, since the chips and FIRE carry them. On a phone (≤ 480 px tall or
  ≤ 760 px wide) the cards are 80%, the feed keeps two lines, and the status line and the caddie's
  toast wrap. `npm run smoke:touch` checks that no two controls overlap and none sits under the HUD,
  at 844×390 and 1180×820.
- **The screen**: `viewport-fit=cover`, with the HUD, the controls and the screens inside
  `env(safe-area-inset-*)`. During a match no pinch zoom, scroll, text selection or long-press
  callout. Overlays taller than the screen scroll.

## 5. Modes

The lobby (12) names three, which is the first time the mode set is stated anywhere:

- **STROKE** — the golf loop. Non-combat, first to hole out. BACKLOG #20 called this the good
  low-risk mode to ship first, and it is the one already playable.
- **CTF** — the flag-ball. Phase 3.5.
  Not built by Stage 3.5c: the arena's capture flags A/B/C on three greens are the game's flags
  (user, 27 Nov 2026; `superpowers/specs/2026-11-27-mortar-and-capture-flags-design.md`), and the
  flag-ball stays unscheduled.
- **TARGETS** — scoring on struck ragdolls (05, and image 13's `TARGETS DOWN` tile). Named
  here for the first time; previously implied by Phase 3 without being a mode.
  **Built as Target Range (30 Nov 2026)** with pop-up gophers instead of ragdolls, and no damage:
  `docs/superpowers/specs/2026-11-30-target-range-design.md`. Picked from its own ride card.

**Ammo and health are mode-scoped, and this is a rule, not a preference.** Finite ammo in
stroke play can strand a player mid-hole with no way to finish, which breaks golf. So:
`STROKE` runs with damage and ammo disabled; `CTF` and `TARGETS` enforce both. The HUD hides
H6/H7 rather than showing them full — an inert full bar reads as a bug.

The hiding rule no longer keys off `SwingMode`: cart-only mode made `combatVisible`
unconditionally true, because damage and ammo are always live when the cart is the only way to
play. When `CTF` and `TARGETS` land, the mode-scoped ruleset becomes that flag's first real
condition rather than a second one alongside `SwingMode`.

## 6. Visual language

From 01 (the form-language sheet) and consistent across 02–14:

- **Low-poly, flat-shaded, saturated.** Untextured coloured materials, one strong sun with a
  soft ambient fill, long soft shadows. No normal maps, no PBR, no texture budget — which is
  what makes the zero-external-asset rule survivable.
- **Silhouette first.** Every object in 01 is readable as a black shape: cart, caddie, tree,
  pin flag, ball bucket, flag-ball. Hold that line when building procedural geometry — a shape
  that needs colour to be identifiable is wrong.
- **Fairway mow stripes** appear in every course shot (02, 03, 06, 09, 14). Cheap and
  high-value: alternating light/dark bands along the fairway axis, drivable from `surfaceAt`
  per mesh vertex in the same pass as the sand tinting (Phase 4).
- **Turret barrel terminates in a club head** (01, 03). Image 09 simplifies it to a plain box
  at distance — that is an LOD, not a redesign. Follow 01/03.
- **HUD chrome** (29 Nov 2026, superseding the dark panels): the title's Clubhouse Sunset — cream
  stickers with a thick ink outline and a hard drop shadow, Shrikhand for big moments and Rubik for
  reading, sunset orange as the single accent for the primary action. `src/ui/hud.css` holds it.

## 7. Where the art and the spec disagree

Recorded so none of it is mistaken for a requirement. The first two also appear in
`docs/concept/README.md`; the rest are new.

- **00 is 2D vector illustration.** Tonal north star and source of the HUD design language.
  The 3D scene cannot and should not look like it.
- **01 renders the flag-ball at ~⅓ cart height** and golf dimples as carved indentations.
  The capture mechanic needs the ball too big to carry, so build it at roof height; dimples
  become a flat dot pattern or nothing.
- ~~**04's recoil direction is ambiguous.**~~ **Settled in code, Phase 2.** Recoil opposes the
  shot: a forward-firing driver shoves the cart backward, and image 04 is a nose-up rear-end
  squat rather than a forward boost. Asserted by `Cart.test.ts` ("pushes the cart opposite the
  direction the turret is aiming"), so it cannot drift back. The image is now read as
  *confirming* this — the barrel points right, the muzzle flash is right, and the cart is thrown
  up and to the left.
- **05 shows a caddie as the ragdoll target.** Fine, and it means targets are humanoid
  capsule assemblies — but note the ball-to-limb mass ratio decision (`DECISIONS.md`
  "Ball mass") before expecting the pictured launch height.
- **06's pickups float and rotate inside translucent glow cylinders**, with a food cart prop
  nearby. The cylinders are the one piece of UI that is legitimately scene geometry.
- **08's splash** is a ring of white angular shards, not a particle system. Build it that way;
  it is cheaper and matches the form language.
- **09's carts have no visible club head on the turret** — see §6, treat as LOD.
- **15 is store key art.** 2D, marketing only. If it ever ships it goes in `public/`, not
  `docs/`, per `docs/concept/README.md`.

## 8. Shot → phase traceability

| # | Shot | Primary phase | What it pins down |
|---|---|---|---|
| 00 | Original concept sheet | — | Tone, HUD language, hit-marker copy, club stat-bar idea |
| 01 | Form language sheet | 2, 3, 3.5 | Object scale relationships; silhouette rule |
| 02 | The tee shot | 1.75, 4 | Swing HUD; H1, H3, H4, H8, H9 |
| 03 | Cart turret chase cam | 2, 4 | Chase camera framing; Cart HUD; H4 icon variant, H5, H6, H8 |
| 04 | Recoil launch | 2 | Recoil as self-propulsion (direction per §7) |
| 05 | Ragdoll hit | 3, 4 | Ragdoll targets are humanoid; H11 |
| 06 | Pickups on course | 3, 4 | Pickup taxonomy and presentation; H7 |
| 07 | Flag-ball struck | 3.5 | Flag-ball scale, base zone rings, H13, H14 |
| 08 | Water hazard, full HUD | 4 | **The maximal HUD.** H1, H2, H3, H4, H5, H6, H8, H12; splash |
| 09 | Four-cart multiplayer | 4, 5 | H13 with health, H14 four-team variant, cart bogged in sand |
| 10 | Title screen | 1.75 | S1 |
| 11 | Clubhouse loadout | 3.5 | S3; cosmetics taxonomy; tire type as a stat |
| 12 | Match lobby | 5 | S4; the three mode names |
| 13 | Round scorecard | 1.75 | S2; the four stat tiles that feed the economy |
| 14 | iOS touch layout | 2, 4 | §4 input inventory; mode-toggle reading |
| 15 | Store key art | — | Marketing only |
