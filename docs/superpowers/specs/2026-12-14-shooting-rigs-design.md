# Shooting rigs: a proper swing or a ball cannon, golf shots, and a handicap for aim

**Status:** designed and prototyped 14–15 Dec 2026. On 15 Dec the user chose the **Range Cannon**,
and §9 steps 1 and 2 are built: the clubs and the range table in the sim, and the cannon on the cart.
Steps 3 (the assist) and 4 (the touch layer, #34d) are not. §12 records where the build differs
from the design below. The Swing-O-Matic stays in the kit and the prototype, unbuilt.

| Piece | Where |
|---|---|
| Rig kit (source) | `art/shooting_rigs_kit.py` → `art/shooting-rigs.blend` |
| Rig graphs | `art/exports/turret_swing.json`, `art/exports/turret_cannon.json` (the kit reproduces both byte for byte) |
| Renders | `docs/art/shooting-rigs/*.jpg` |
| Playable prototype | `docs/prototypes/shooting-lab/` (open `index.html`; `measure.cjs` re-runs §7) |

What was asked for: research into how players on a Mac, and above all on iPhone and iPad, want help
aiming golf-ball shots. Then a turret that either swings like golf or is an openly goofy ball gun.
Each needs putter, iron and driver distances and damage, simpler handling, and golf names for the
shots and swings. Both get built with open-source tools, with golf balls as the projectiles.

## 1. What exists today

- **The turret is the club-as-barrel** (`2026-09-08-turret-geometry-and-swing-plane-design.md`,
  BACKLOG #16g). `turret_pivot` yaws. `barrel_pitch` (2.60 m) pitches a yoke, and `swing_arm` windmills
  a club in a near-vertical plane. **The ball spawns at the club head at the top of the backswing**
  (`GolfClub.ts` SWING, `Ballistics.CLUB_STATS`). That is why it reads as a catapult and not golf:
  in golf the ball leaves from the bottom of the arc, at impact.
- `CLUB_STATS` today: putter 1° loft, 30–38 m/s, 0.25 s reload, 1 damage; iron 22°, 8–24 m/s,
  1.1 s, 1; driver 13°, 14–40 m/s, 2.2 s, 2. Power is a held charge. Arena health is 8.
- No aim help, and no touch layer yet (#34d, Phase 4).
- The targets are agile: `CART_TUNING` top speed 20 m/s, accel 16, brake 24, steer 2.4 rad/s. A
  ball in the air for 2 s can be dodged. That matters for §6 and §7.

## 2. Research: what players want

**iPhone and iPad.**

- Apple's WWDC26 session 358, *Make your game great with touch*: keep controls in the thumb
  regions and nothing mid-screen; split the screen into a movement half and an aim half; make aim a
  relative touchpad; let **one action button be held and dragged to aim, firing on release**; show
  a pressed state; remove controls that can't be used right now. The HIG asks for 44×44 pt targets
  at least. NN/g's work on children asks for about 2 cm and forgiving gestures.
- Brawl Stars is the pattern players cite most: **tap** fires at the nearest enemy with auto-aim
  that leads where they're heading; **drag** aims by hand for skill shots. COD Mobile does the same
  split with Simple (auto-fire) and Advanced. Archero goes all the way: stop moving and it shoots.
- Golf games show the landing. Golf Clash is drag to aim, pull back for power, release on timing.
  Its own FAQ, "why did my shot not land where I expected", shows what hidden modifiers cost. Mario
  Golf Super Rush shows distance on its meter, and Tank Stars draws the arc. Artillery on a phone
  works when you can see where it will land.
- Gyro fine-aim (PUBG Mobile) has fans but is a minority taste. On iOS the web needs
  `DeviceMotionEvent.requestPermission()` from a tap, and Capacitor has a Motion plugin. Optional and
  off by default, later.
- Haptics: `navigator.vibrate` does not exist in iOS Safari. Capacitor Haptics in the app does.

**Mac.** A mouse is precise, and pointer lock is the right default. Sandboxed pages can refuse it,
so the fallback is to point at the ground: the cursor's ground distance sets the ring, and the
screen edges turn. Trackpad players get the same fallback.

**Controllers.** Standard aim assist is slowdown (friction) plus magnetism (pull). The good examples
split it: LEGO Star Wars has separate lock-on and slowdown toggles, and PvZ Battle for Neighborville
has Off/Light/Heavy set per PvP and PvE. The Xbox Accessibility Guidelines (107 input, 108
difficulty) and the Game Accessibility Guidelines say to offer assist as a named option and explain
it.

**Lead markers.** War Thunder's lead marker assumes a straight line, and World of Tanks Blitz
autoaim does not lead at all. Players notice both. Ours predicts with speed **and rate of turn**.

**Real machines to model the rigs on.** The USGA's swing robot ("Iron Byron") is one arm swinging a
club in an inclined plane, meeting the ball at the bottom of the arc. Robogolfer (US 2005/0115548)
and RoboGolfPro are later versions. Golf-ball air cannons exist too: the 42 mm "Thumper" launcher
and the air-cannon patents US 6,644,294, US 8,613,275 and US 6,416,428. Range buckets and pickers
are the ammunition supply.

**Golf words we can use** (fictional clubs only, per DECISIONS): worm burner, stinger, frozen rope,
pitch, bite, pured, flush, dart, bomb, fore, duck hook, big dog, flat stick, and the **clock system**
(a wedge player sets distance by how far back they swing).

**What it adds up to.**

1. **Aim where the ball lands, not how hard.** One ring on the ground, and power is computed from
   its distance. The power meter goes.
2. **A tap is enough; a hold is the skill.** A tap swings on its own. Holding winds up, and letting
   go at the top earns a pure strike.
3. **Help is a choice with a golf name**, set per device, shown, and capped in PvP if wanted.
4. **Show the lead.** A lead ring, the ball's path and the flight time are all on screen.
5. **Touch layout per Apple.** The left half drives, the right half aims, and one big SWING button
   also works as a hold-and-drag aim.

## 3. The two rigs

Both replace the subtree under `turret_pivot` and sit on its top face, cart (0, 2.05, 0.47). Both
are first-party primitives (`rbox`, `cylinder`, `sphere`, `torus`, ...) built by the kit and
exported in the existing graph format. They use the cart's own slots (`frame`, `turret_housing`,
`turret_barrel`) plus thirteen new ones (`rig_cream`, `turf`, `tee`, `ball`, `bucket`, `gauge`, ...).

### 3.1 Swing-O-Matic (`sw_*`, 4,360 triangles with all three clubs, 54 objects)

![Swing-O-Matic](../../art/shooting-rigs/swing-o-matic.jpg)

A one-armed swing robot built from a golf bag: a navy bag body with pom-pom headcovers, a red
shoulder and a motor drum on an inclined hub. It stands beside a turf mat and an **auto-tee** that
raises the next ball out of a range bucket after each strike. It swings a real club in a **62°
inclined plane** (arm 0.42 m, shaft 0.80 m, wrist cock), and the face meets the teed ball at the
bottom of the arc, moving at the target. The kit checks this: all three faces land on the ball,
(−0.30, 0.31, −0.10) in rig space.

![The driver swing: address, top, impact, finish](../../art/shooting-rigs/swing-driver-sequence.jpg)

Keyframes (degrees; hub, wrist): putter top (24, 0), finish (−26, 0); iron (105, 60) and
(−110, −45); driver (135, 70) and (−150, −60). Wind-up and downswing: putter 0.16 + 0.13 s, iron
0.32 + 0.10 s, driver 0.45 + 0.10 s. **Swing length follows distance**, as in the clock system:
0.55 + 0.45 × (d − min) / (max − min) of the full wind-up. A short pitch stops at "9 o'clock".

![The clock system: putter, half iron, full driver](../../art/shooting-rigs/swing-clock.jpg)

### 3.2 Range Cannon (`cn_*`, 5,108 triangles, 59 objects)

![Range Cannon](../../art/shooting-rigs/range-cannon.jpg)

The goofy gun, after concepts 04 and 14: a red pneumatic body on a yoke with drum "ears" on the
trunnions. It is fed from a range bucket on top and has a pressure gauge on the back, a valve wheel
and recoil. It swaps one **barrel kit per club**:

![Barrel kits: Putt-Putt, lob mortar, Big Dog](../../art/shooting-rigs/cannon-barrel-kits.jpg)

The kits are **Putt-Putt** (a three-tube gatling that spins, for the putter), a **lob mortar** with
a bell mouth (iron) and **Big Dog** (a long barrel ending in a navy driver head, for the driver).
The pitch pivot is at rig y 0.50, and the muzzles sit at (0, 0.13, 0.86), (0, 0.04, 0.86) and
(0, 0.04, 1.40) in the recoil frame.

### 3.3 Pose contract

Every animated node has an identity rest rotation, so one Euler component is the whole pose. The
kit's docstring is canonical: `sw_arm.rotation.x` is the hub angle (+ winds back) and
`sw_wrist.rotation.x` is the wrist cock. `sw_tee` and `sw_ball` rise for the auto-tee.
`cn_pitch.rotation.x = −launch`, `cn_recoil.position.z` is recoil, `cn_drum_l/r.rotation.x` is feed
spin, `cn_needle.rotation.z` is the gauge, and `bar_putter.rotation.z` spins the gatling. One club or
barrel kit is visible at a time.

## 4. Clubs and shots

Same three clubs on both rigs, with damage raised so each club has a job. Ranges and flight times
are measured off the prototype's ball flight (60 Hz, the game's ball radius):

| Club | Shot | Launch | Speed (m/s) | Gravity × | Range | Flight time | Damage | Reload | After it lands |
|---|---|---|---|---|---|---|---|---|---|
| Putter | **Worm burner** | −4° | 26 | 1 | 6–38 m | 0.39 s at 10 m, 1.35 s at 30 m | 1 | 0.35 s | skips and rolls; hurts above 5 m/s; **hold for a stream** |
| Iron | **Pitch** | 30° | 9–30 | 1.4 | 10–56 m | 1.43 s at 20 m, 2.17 s at 50 m | 2, **divot** 1 within 3.5 m | 1.0 s | **bites** (stops) |
| Driver | **Stinger** | 7° | 22–54 | 0.6 | 31–100 m | 1.72 s at 50 m, 2.21 s at 95 m | 3, **knocks the cart off its line** (speed × 0.4) | 1.8 s | dead |

- Roll slows by surface: bunker 32 m/s², green 6, fairway 9, rough 13.
- **Pure strike: +1 damage.** On the swing, let go within 0.25 s of reaching the top: "PURED IT!".
  On the cannon, let go within 0.25 s of a full gauge (0.3 s to fill): "FLUSH!".
- The swing's reload subtracts its wind-up and downswing, max(0.15, reload − wind-up − down), so
  both rigs fire at the same rate.
- The ball leaves the tee or muzzle and flies **to the ring**, so the ring is exactly where it
  lands, whatever the tee's offset or the turret's angle.
- Damage against 8 health is a first guess for play-testing: 8 putts, 4 pitches or 3 stingers.

## 5. Controls

The aim is a **landing ring**: yaw plus distance. Power follows from distance. A tap swings or
fires; a hold winds up (or fills the gauge) and letting go fires. During a shot the ring **holds its
spot on the ground** while the cart moves, so the spot you marked is the spot you hit, and you can
still nudge it. Cancel backs off ("BACKED OFF").

| | Mac | iPhone / iPad | Controller |
|---|---|---|---|
| Drive | WASD | left floating stick | left stick |
| Turn and distance | pointer lock: mouse x turns, y sets distance; else edges turn and the cursor sets distance; wheel, Q/E, R/F | drag the right half (0.0055 rad/px; range/300 per px) | right stick |
| Swing / fire | click or Space | **SWING** (124 px) by the right thumb; hold and drag to aim | RT or A |
| Cancel | right-click | drag off the button | LT |
| Clubs | 1 2 3, Tab | chips stacked by SWING | LB / RB |
| Caddie | C | chip | X |
| Next target | Tab (Beginner) | tap the target | Y |
| Handicap | H | settings | View |

## 6. Handicap: the aim help, by golf name

| | Scratch | Bogey | Beginner |
|---|---|---|---|
| Lead ring, path dots, flight time | – | on the target nearest the ring (lead within 9 m) | on the lock |
| Aim slows near the lead | – | mouse 70%, touch 50%, pad 45% | – |
| Pull toward the lead | – | touch 0.12, pad 0.07 | – |
| Lock-on | – | – | cone: mouse 18°, touch 28°, pad 24°; turret turns 2.4 / 3.5 / 3.0 rad/s; tap a target to pick it |
| **Draw** (shot shaping) | – | up to 2.0 m/s² | up to 4.5 m/s² |
| Caddie picks the club | off | optional | on |
| Default for | – | Mac, controller | touch |

- **The lead** predicts each target with its speed and rate of turn (constant turn, constant speed)
  and iterates five times against the flight-time tables. It includes the swing's remaining wind-up
  and solves from where the cart will be when the ball leaves.
- **The caddie reads the lead, not the cart.** A cart racing away from 40 m will be past iron range
  by the time a pitch arrives, so the caddie hands you the driver. Bands: putter under 24 m, iron
  under 54, driver beyond, with 2 m of hysteresis. It names its pick in a toast ("Caddie: iron,
  pitch").
- **The draw** is the new golf-named assist. With help on, a ball curves toward where its target
  will be when it gets there: it draws, fades, or on a putt *breaks*. The curve is
  a = 2e / T², where e is the predicted miss and T the time left, capped at the handicap's value.
  It only follows the lock (Beginner), or the target whose lead the ring sits on (Bogey, within
  3 m). It rescues a near miss after a cart speeds up or brakes. It cannot chase one that has turned
  away.
- Beginner's turret waits up to 0.4 s for alignment before the cannon fires, and its spread is
  0.35 × the club's wobble.
- **PvP:** handicaps are visible, and golf already has a word for evening out players. Proposal:
  show each player's handicap by their name. Allow Beginner in Target Range and against bots, and
  cap PvP at Bogey's draw. This is open (§10).

## 7. Measured

`docs/prototypes/shooting-lab/measure.cjs` runs accelerated 60 s rounds against three bot carts on
loops (7–19 m/s, changing speed at ±5 m/s² every 2.5–5 s, gentler than a real player). The scripted
player:

- **No lead:** aims at the cart.
- **Lead:** puts the ring exactly on the lead and keeps it there through a wind-up.
- **Bogey:** the same with the draw.
- **Beginner:** points within ±8° of the nearest cart now and then, and swings at whatever lock-on
  takes. Its rate is direct cart hits over shots at carts.

Eight rounds per row, about 220–350 shots a row (Beginner: 70–120 of them at carts):

| Cart hits per shot | Swing, parked | Cannon, parked | Swing, driving | Cannon, driving |
|---|---|---|---|---|
| No lead (Scratch) | 1% | 2% | 2% | 3% |
| Lead only | 24% | 27% | 21% | 21% |
| Lead + draw (Bogey) | **32%** | **32%** | **32%** | **36%** |
| Beginner (rough pointing) | **31%** | **39%** | **27%** | **40%** |
| Score per round, Bogey | 27.4 | 26.5 | 23.5 | 27.8 |

- **Without the lead, a moving cart is nearly unhittable.** The lead turns 1–3% into 21–27%, and
  the draw adds 5–11 points more.
- **Beginner lets a rough pointer match a precise Bogey player**, which is the point of it on a
  phone.
- **The two rigs come out even**, *if* the ring stays on the lead through the swing's wind-up. Tap
  and forget on the swing measured 10–13%, because the wind-up adds 0.3–0.55 s to the prediction.
  Beginner re-aims during the wind-up by itself. The swing's price for looking like golf is that its
  shot leaves later, and its reward is PURED IT.
- **By club, with lead + draw:** the putter hits 32–40% up close and the driver 39–45%. The
  stinger's low line stays under the cart's 2.8 m for its last ~13 m, so it forgives distance. The
  **iron hits directly only 4–13%**: it drops steeply and has to land on the cart. The iron is for
  gophers, parked carts, lobbing over the pond, and the divot (8–12 extra hits per eight rounds).
- **Why misses remain:** carts change speed. The bots do it at 5 m/s², and a player can brake at 24.
  Over a 2 s flight that is metres, and that is the dodge. Keep it.

What these numbers are not: human play. Three scripted strategies against three bots. Feel, tuning
and fairness are for play-testers (AGENTS.md testing policy).

## 8. Feedback words

PURED IT! / FLUSH! (+1), PUTT! / DART! / BOMB! with damage, DIVOT! +1, FORE! (a miss within 4 m of
a cart), HOLE IN ONE! (a gopher), GOLDEN GOPHER!, RUNNER!, DUCK HOOK! (ducks), WET! (pond), MISS,
SHORT (a putt that died), BACKED OFF, OUT OF RANGE.

## 9. Building it, once a rig is chosen

Order, with one smoke check of 15 s or less each:

1. **Sim clubs and launch** (`src/sim`, `src/physics`: Node-runnable, seeded, no per-tick
   allocation). Retune `Ballistics.CLUB_STATS`, which stays the single source of truth: add the
   gravity multiplier, roll / bite / dead, divot radius and knockback. Launch from the rig's tee or
   muzzle point toward the ring point. Build the range tables once at startup. Aim becomes
   (yaw, distance) and the held power charge goes. *Smoke:* the range table lands within 0.5 m of
   the requested distance across speeds.
2. **Rig graph and pose.** Append the chosen rig under `turret_pivot` in the cart's Blender file and
   re-export `cart.json`. Replace `GolfClub.ts`'s pose code with the §3.3 contract. Dispose per
   AGENTS.md. *Smoke:* the graph loads and every contract node exists.
3. **Assist in the sim:** lead, caddie and draw. The draw changes the ball's path, so it must be
   authoritative. Target speed and turn rate come from sim state, not from smoothed render
   positions, so bots can use the same solve. Beginner's spread uses the injected PRNG. *Smoke:* a
   straight-driving target is led with zero miss, and the draw never exceeds its cap.
4. **Touch layer** (#34d) per §5 and the HUD per UI-SPEC: ring, lead ring, lock, flight time, club
   chips, caddie toast and handicap setting.

## 10. Open for the user

1. **Which rig?** Swing-O-Matic shows golf and has a wind-up; Range Cannon is instant and goofy.
   They balance to the same numbers, so both could ship as a feel choice.
2. **Beginner in PvP**: allowed, capped, or PvE only?
3. **Damage against 8 health**: 8 putts, 4 pitches or 3 stingers to kill. Is that right?

## 11. Out of scope

New club types (wedge, hybrid), wind, player-set spin, gyro aim (optional, later), and real club
names or logos (DECISIONS: fictional only).

## 12. As built (15 Dec 2026)

The Range Cannon, §9 steps 1 and 2. Where the build differs from the design above, the build is
what the game does:

- **Range.** The iron aims 10–56 m and the driver 31.6–100 m, measured from the muzzle over flat
  ground; the driver reaches its 100 m cap at 47 of its 54 m/s. The putter is not aimed: it skips
  about 14 m out and rolls on, still a shot (above 5 m/s) to 27–38 m depending on the ground.
  `src/sim/cannon.ts` builds the table at load.
- **Flight.** Rapier 0.20 moves a body in four substeps per step, with drag once per step. The range
  table, the aim arc and the mortar's drop all fly that same integration (`flightTick`). With one
  step per tick they had landed 0.5% short. A real ball on flat ground now comes down within 3 mm
  of where it was aimed (`cannon.test.ts`). On the course it lands within 0.2 m of the ring, which
  stops at the ground crossing rather than a tick past it (`previewTrajectory.test.ts`).
- **Touchdown** is caught on the bounce as well as by proximity: a fast ball can bounce clear of
  the ground check inside the step it lands in. The iron's bite and divot then happen where it
  came down, not a bounce later.
- **Controls.** Mouse Y under pointer lock sets the distance (0.1 m a pixel, up is farther), and so
  do the wheel, **R** (farther) and **V** (closer) at 30 m/s, and the right stick's Y. F was
  already a fire key, so V replaces it. A tap fires; the putter streams while held; the iron and
  driver fill the gauge and fire on release. A press inside one tick still fires.
- **Feedback.** Hit markers show the health a hit knocks off: `PUTT! -1`, `DART! -2`, `BOMB! -3`
  (one more when flushed), `DIVOT! -1`, `MORTAR! -N` and `RAM! -N`, with an ASCII hyphen.
  `FLUSH! +1` pops at the muzzle on a flushed shot. A kill still reads `ENEMY DOWN +100`, its
  scoreboard worth. The other words in §8 are not built.
- **Bots** wind their ring onto the target, stream the putter from 25 m in (`BOT_FIRE_RANGE`, where
  every putt is still live), and let go of a gauge at half, so they never flush.
- **The ring** follows the turret and the aimed distance. Since step 3 (below) it holds its spot
  on the ground during a shot (§5).
- **The mortar** lands on the ring, so it comes down where the player aims.

Refinement, and clubhouse specs and attachments for the cannon and the cart, are `BACKLOG.md` #16i.

### Step 3, the aim help (19 Dec 2026)

§9 step 3, with the HUD that step 4 lists brought forward for mouse and pad. The touch layer is
still step 4. `docs/DECISIONS.md` "The aim help" has the reasons for the calls below.

- **The setting.** AIM HELP is Scratch, Bogey or Beginner. It is in Settings and the pause menu and
  saved as settings schema 4. The pause menu's copy changes the match being played. It is not on
  **H**, which is the horn, and not on the pad's View, which is the map. A new player starts on
  Bogey with a mouse or a pad, and on Beginner where touch is the main input (`(pointer: coarse)`).
  `SimOptions.handicap` defaults to Scratch, so tests and the golden play unassisted.
- **Scratch** aims as before. The pad's turn still slows on a visible enemy, and there is no lead,
  draw or caddie. The ring hold applies to Scratch as well.
- **The lead** (`src/sim/lead.ts`) reads sim state only, so a bot or a server can run it:
  - A cart is predicted to keep its speed and its rate of turn (`Cart.turnRate`), on the arc from
    half a tick's turn on.
  - The arrival time is corrected five times against the range table's flight times, from where
    the muzzle will be when the ball leaves. Each correction is a secant step. The prototype's
    straight replacement does not settle for a cart driving at or away from the shooter.
  - The putter is not aimed by distance, so its times come from a measured table, out to 38 m.
  - Bots do not call it yet.
- **The ring holds its spot** from the tick the gauge starts filling until the shot leaves or is
  backed off. An aim input moves the spot. The shot re-aims at the spot as it leaves. The putter
  fires on the press, so it never holds. A club change, a cancel, a death or a rematch drops the
  hold.
- **Bogey:**
  - **The focus** is the enemy whose lead lies nearest the ring, within 9 m, among those within 45°
    of the turret and in sight. For the putter it is the one nearest its line of fire.
  - **Feel** (`src/input/aimAssist.ts`): on the lead the mouse turns at 70% and the pad at 45%,
    easing back to full speed 2.5 m away. Within 8 m, a moving pad aim is pulled 0.07 of the way
    to the lead each tick.
    Touch's 50% and 0.12 are defined for step 4. This replaces Scratch's pad slowdown on Bogey; the
    two are not multiplied.
- **Beginner:**
  - **The lock** takes the best target whose lead is in the device's cone of the turret (mouse
    18°, pad 24°): least turn, plus 0.003 rad per metre of range. It is dropped when the target
    dies, falls 60° off the turret, or has had no lead for 0.35 s.
  - **Tab or R3** moves the lock to the next target to the right with a lead within 60°, wrapping
    round to the leftmost. This is not the prototype's best-other target, which never reaches a
    third.
  - **During a shot** the turret turns onto the lead at 2.4 rad/s (mouse) or 3.0 (pad), and the
    distance winds on at 70 m/s. A shot let go before it is lined up waits for it: within 0.8° and
    1.5 m, for at most 0.4 s. It keeps its flush. The putter's stream waits the same way.
  - **Spread** is up to 0.35 of the club's own aim cone (`spreadDeg`, the cone bots shoot with).
    It comes from `Sim.assistRandom`, on its own channel (8), so it is seeded per match.
- **The draw** (`src/sim/draw.ts`):
  - a = 2e/T² toward where the target will be when the ball comes down to its ground, or for a putt
    when it reaches it.
  - It is capped at Bogey 2.0 m/s², Beginner 4.5 and Scratch 0. It follows the lock on Beginner, or
    on Bogey the focus whose lead the ring is within 3 m of.
  - It stops once the ball hurts someone, once an iron or driver lands, once a putt rolls below
    live speed, or once the target is dead.
- **The caddie:**
  - It reads the lead: putter under 24 m, iron under 54, driver beyond. Each line moves 2 m away
    from the club in hand, so a lead on a line keeps that club.
  - It never hands a locked driver; the iron covers its band.
  - Between shots, leads are solved for the club the caddie would hand, so a target at 80 m can be
    locked with the iron in hand. Mid-shot they are for the club in hand.
  - It picks only for a lead. The prototype's Bogey caddie also picked from the ring's distance,
    which the putter does not have.
  - **C** or **d-pad down** turns it on or off, and picking a club by hand turns it off. It starts
    on for Beginner and off for Bogey; Scratch has none. Its toast reads "Caddie: iron, pitch".
- **Buttons.** The spec's X and Y are the horn and the mortar here, so the caddie is on d-pad down
  and the next target on R3. Tab is swallowed only while nothing on the page has focus, so it
  still moves through the pause menu.
- **HUD** (UI-SPEC H21–H24):
  - A gold ring on the focus's lead, with six dots along the target's path to it. Both turn green
    when a shot fired now would hit.
  - The flight time over the lead ("1.7 s").
  - Beginner's lock box ("BOT 3 · 45 m · IRON").
  - The caddie's toast.
- **No help in Target Range**, where nobody can be hurt. The gophers are not targets.
- **The golden** did not move. The sim defaults to Scratch, and the golden's scripted player only
  streams the putter, which never holds a ring. It was re-run on Linux x64 at every slice.
- **Not built:** the touch layer and touch's numbers, which are step 4 (built since: below). Bots
  do not lead. Handicaps are not shown by players' names, because there is no PvP yet.
- **Smoke checks:** `lead.test.ts`, `ringHold.test.ts`, `app/settings.test.ts`, `draw.test.ts`,
  `beginner.test.ts`, `caddie.test.ts` and `input/aimAssist.test.ts`.

### Step 4, touch (21 Dec 2026)

§9 step 4: an iPhone or iPad plays with no controller, in Safari and in the app. Touch is input
and UI only: the sim gained one intent field, for Beginner's tap on a cart. `docs/DECISIONS.md`
"Touch controls" has the reasons for the calls below, and UI-SPEC §4 the control surface.

- **The source.** `TouchSource` (`src/input/TouchSource.ts`) is a third `InputSource`, beside the
  keyboard and mouse and the pad, with `aimDevice` "touch". It forwards pointer events to
  `TouchPad` (`src/input/touchPad.ts`), which holds the state and is DOM-free, so node tests drive
  it. `MatchInput` folds the three with `mergeIntents`, a pure function. With touch idle, keys and
  the pad come out exactly as before. A touch-first device (`(pointer: coarse)`) starts on touch,
  and a pad that speaks takes over, as the pad already did from the keyboard.
- **Drive** is a floating stick on the left half. It is centred where the thumb lands: full at
  56 px, and exactly 0 within 8 px, since a resting thumb rolls and the cart's throttle spool
  restarts whenever the throttle touches 0. A thumb pushed past the rim drags the centre behind it.
  **BRAKE** (104 px) is held, left of FIRE.
- **Aim** is the right half, a relative touchpad: 0.0055 rad a pixel sideways, and up farther by
  the club's aimable span / 300 a pixel. The span is `clubRange(club).max - min`, which is the
  prototype's `hi - lo`: 46 m for the iron (0.153 m a pixel) and 68.4 m for the driver (0.228 m).
  On Bogey a finger slows to 50% on the lead and is pulled 0.12 toward it (`aimFeel`). Scratch is
  the finger's own, as the mouse is.
- **FIRE** is 124 px, sunset orange, in the bottom-right corner. A tap fires, even a press and
  lift inside one tick. Held, the putter streams, and the iron and driver fill the gauge and fire
  on release, with FLUSH. A ring round FIRE's rim carries the gauge (green while letting go would
  flush), and a shade drains off it with the reload. A drag while holding nudges the held ring at
  the aim half's rates.
- **CANCEL** is not §5's drag off the button: that would back off every shot whose ring was nudged.
  It is a 72 px target up and left of FIRE, shown while a gauge fills: let the FIRE finger go on
  it, or tap it with another finger. The browser taking the finger back, or the window losing
  focus, backs a held shot off rather than firing it.
- **Chips**, in a row above FIRE: putter, iron and driver (the driver shown with a lock below level
  2, which the cart refuses, as it refuses the 3 key); CADDIE on Bogey and Beginner, outside Target
  Range; MORTAR only while one is held in a live match. Pause and the horn sit top-left and MAP
  beside the minimap, at 44 px. Every control shows a pressed state, from the pad's state rather
  than `:active`. A control that cannot be used now is hidden: the stick, BRAKE and FIRE in the
  countdown and while the cart is out.
- **Tap a cart to lock it**, on Beginner (§5's "tap the target"). `PlayerIntent.pickTarget` names
  the rig a tap landed on, or `NO_PICK`; it goes through `copyIntent` and the countdown's
  `holdIntent`. The sim decides: an enemy, alive, in sight, within the 60° a lock is held, with a
  lead. The UI only names the cart (`src/ui/tapTargets.ts`: a capsule from the cart up to its
  nameplate, 1.4 m round and never under 28 px). A tap counts on either half; only FIRE fires.
  Tab and R3 still cycle.
- **Layout.** The HUD steps out of the thumbs' way while touch is the input (`body.touch-play`):
  health and balls go top-left under pause and the horn, the kill feed under them, and the club
  dock's status line to the bottom centre. The chips and FIRE carry the club row, the gauge and the
  mortar card, which go. On a phone the cards are 80%, the feed keeps two lines, and the longest
  status line and caddie toast wrap. `viewport-fit=cover`, and the HUD, the controls and the
  screens keep to `env(safe-area-inset-*)`. During a match nothing zooms (Safari's gesture events
  are cancelled, since iOS ignores `user-scalable`), scrolls, selects or pops a long-press callout.
  The overlays scroll when taller than the screen, which a landscape phone made the controls card
  and the pause menu.
- **The controller card** shows only in the app on a device without a touch screen, or with
  `?pad=required`. The controls card lists the touch controls when touch was used last; the
  page's last input (`body[data-input]`, now "touch" after a finger) decides.
- **Sizes**, as built: FIRE 124 pt (2.1 cm on an iPhone, 2.4 cm on an iPad), the stick's ring
  136 pt (2.3 cm) and the whole left half to drive on, BRAKE 104 pt (1.7 cm; 2.0 cm on an iPad),
  chips 48 pt, the screen buttons 44 pt.
- **Also in this step:** the course build's nearest-point scan (`src/sim/spline.ts`) skips the
  parts of a hole that cannot be nearest, with results identical to the bit. It was 8 of the 17 s a
  headless match took to start; a match now starts in about 13 s headless, and `npm test` fell
  from about 68 s to about 50 s in the same container.
- **Not built:** haptics (next), gyro aim (§11). The handicap numbers did not change.
- **Smoke checks:** `input/touchAim.test.ts`, `input/touchStick.test.ts`, `input/touchFire.test.ts`,
  `ui/touchChips.test.ts`, `ui/tapTargets.test.ts`, `ui/pauseState.test.ts`, `sim/spline.test.ts`,
  and `npm run smoke:touch` (`tools/touchLayout.mjs`, opt-in): a headless load at 844×390 and
  1180×820 with no two controls overlapping and none under the HUD.

### Sources

Apple, *Make your game great with touch* (WWDC26 session 358) and HIG *Game controls*; NN/g,
*Children's UX: physical development*; Xbox Accessibility Guidelines 107 and 108; Game
Accessibility Guidelines; LEGO Star Wars: The Skywalker Saga accessibility options; Activision,
*Getting a grip on the Call of Duty Mobile controls*; Playdemic, Golf Clash FAQ; Game Developer,
*How to create a fair auto-aiming system in a robot shooter*, *The absolute basics of good gyro
controls* and *UX deep dive: FPS on mobile*; MDN, `DeviceMotionEvent.requestPermission()`; caniuse,
Vibration API; Capacitor Motion and Haptics; War Thunder forum threads on lead indicators; USGA,
*Iron Byron*; patents US 2005/0115548, US 6,644,294, US 8,613,275, US 6,416,428; MyGolfSpy and
GolfLink on golf shot names; EA Sports PGA Tour shot types.
