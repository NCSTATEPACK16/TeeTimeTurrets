# Architecture decisions

Records the small set of choices that constrain future work. Add an entry only when a
later phase must preserve a non-obvious decision or deliberately reverse it. Current
behavior lives in `ARCHITECTURE.md`, `ROADMAP.md`, and the source.

## Settled by the research pass

Revised 31 Aug 2026 against `docs/RESEARCH-FINDINGS.md`. Four rows changed: **ragdolls**
(the previous decision specified API that does not work), **ball mass** (new), and both
**hosting** rows. Superseded text is kept below the table where the reasoning is worth
preserving; where it was simply wrong it is gone.

| Question | Decision |
|---|---|
| Cart movement | Rapier `KinematicCharacterController`. Hover/slide arcade feel over dynamic-vehicle realism. |
| Netcode | Colyseus, server-authoritative, room-based. `@colyseus/schema` binary delta-sync. |
| Determinism | **Not pursued.** Snapshot interpolation + client-side prediction for the local cart, instead of replicate-from-seed. |
| Ragdolls | Pose is held by **body type, not joints**: parts sit `Fixed`/`KinematicPositionBased` at rest and flip to `Dynamic` on impact. Joints only shape the collapse. See "Ragdolls" below — the previous decision was built on inert API. |
| Ball ↔ ragdoll impact | Ball mass is raised to keep the mass ratio ≤ 1:20, with a scripted-impulse fallback. Realistic 46 g is the thing that breaks this. See "Ball mass" below. |
| Client hosting | Served by the game server as one process (Colyseus's Vite plugin builds both halves). Static-only hosting stays possible but is now a deliberate split, not the default. |
| Server hosting | **Bare VPS + `docker compose up` is the documented path.** `fly.toml` / `railway.json` ship alongside as optional conveniences, never as the primary path. |
| Licensing | Split by directory: Apache-2.0 for `src/**` and `tools/**`, AGPL-3.0-or-later for `server/**`. **Materialized** — see `LICENSES.md`. DCO sign-off required from the first commit. |
| Hit markers | Ease-out, 0.8–1.5 s. Cluster manager stacks vertically with randomised X drift. ⚠️ Under-specified — see "Still open" at the bottom of this file. |

The determinism decision is the load-bearing one: it is what makes the cart choice work,
and it retires `RESEARCH-NEEDED.md` question 5 rather than answering it. The second research
pass strengthened it rather than changing it: even granting perfect cross-platform determinism
(which is itself unresolved — Rapier's JS user guide and the `rapier3d-compat` npm README
contradict each other outright), replicate-from-seed additionally requires bodies to be
created and destroyed in identical order on every client. A player joining mid-flight breaks
that silently. Snapshot interpolation has no such failure mode.

## Ragdolls

**The previous decision here was wrong and would have failed silently.** It specified
`SphericalImpulseJoint`/`RevoluteImpulseJoint` with "high stiffness and moderate damping to
hold a pose," then `setMotorMaxForce(axis, 0)` on a contact threshold. Three of those pieces
do not work in the JS bindings:

- **`JointData.stiffness` and `JointData.damping` are inert.** The fields exist and accept
  values; setting them has no effect (dimforge/rapier.js#287). Every hour spent tuning them
  would have been spent tuning nothing.
- **Spherical joints have no angular limits** in the JS bindings (dimforge/rapier.js#290), so
  shoulders and hips rotate infinitely in the twist direction.
- **Spherical joint motors were removed at 0.12-alpha** and the changelog never clearly
  restores them. Treat as absent until verified at runtime against the installed build.

Also worth knowing before writing any of this: revolute limits must be set on the **created
joint object**, not on the `JointData` (dimforge/rapier.js#260) — a silent no-op otherwise.

### What to build instead

**Hold the pose without physics.** Ragdoll parts are `Fixed` or `KinematicPositionBased` while
undisturbed and flip to `Dynamic` with `RigidBody.setBodyType` on the frame of impact. This is
the standard animation-driven → ragdoll switch, and it gives a perfectly rigid pose for free:
no solver work, no drift, no jitter, nothing to tune. Any attempt to hold an upright pose with
joint motors costs frame time and still sags.

The joints therefore have exactly one job — shaping the collapse — which is a job they can
actually do.

- 7–11 **capsules** (pelvis, torso, head, upper/lower arm ×2, upper/lower leg ×2). Capsules
  over boxes: fewer contact points, no corner snagging, no tunneling at joint seams.
- Knees and elbows: **revolute**, limits set on the joint object after creation. These are
  1-DOF anyway, so the missing spherical limits cost nothing here.
- Shoulders, hips, neck: **spherical**, accepting free twist and suppressing it with high
  angular damping on the body. `JointData.generic` with one angular axis locked
  (`JointAxesMask`, 3D only) approximates a universal joint if the free twist reads badly.
- Angular damping higher on distal limbs (forearms, shins) than proximal ones.
- **Disable self-collision between adjacent capsules via collision groups.** Neighbouring
  bodies always interpenetrate slightly at the joint anchor; letting them collide produces
  permanent jitter. This is the most common cause of a ragdoll that doesn't explode but
  still buzzes.
- **No CCD on ragdoll parts.** It only engages for fast relative motion, which limbs at rest
  don't have, and it isn't free. CCD stays on the ball only.
- Raise `world.numSolverIterations` only if validation fails, not preemptively.

**Validate against fixed criteria, not by eye.** Define pass conditions up front — a ragdoll
dropped from 2 m settles with no joint separation inside 5 s; a fixed-impulse side shove
produces no head interpenetration — and record and diff poses across runs so it becomes a
regression check rather than a re-eyeballing exercise. `npm run probe` is already the right
harness for this; see `ROADMAP.md` Phase 1.

Closest working reference: `mattvb91/rapierjs-ragdoll` (Three.js + `rapier3d-compat`, dynamic
bodies per limb, spherical joints, toggleable debug renderer). Take the physics setup; the
GLTF bone-sync half is irrelevant to an asset-free project.

## Ball mass

> **Corrected 2 Sep 2026, when the ragdoll was actually built.** The arithmetic below assumed a
> regulation golf ball. This project's ball is not one: `BALL_RADIUS = 0.15` m (arcade scale,
> seven times a real ball), so `BALL_DENSITY = 1130` gives a **~16 kg** ball, not 46 g. Against
> the shipped ragdoll's heaviest part — a torso capsule at `TARGET_DENSITY = 400`, ~21 kg — the
> ratio is about **1:1.3**, already far inside the ≤ 1:20 bound this entry demands. So the
> density was **not** raised: doing so would only push the ball past the ragdoll's own mass.
> The ratio is asserted against the real bodies in `src/sim/entities/Target.test.ts` rather than
> recomputed by hand, and the velocity clamp below **is** implemented
> (`MAX_PART_LINVEL`/`MAX_PART_ANGVEL`). The reasoning that follows is otherwise intact and is
> what made the ragdoll design safe; only the numbers were wrong.

`BALL_DENSITY = 1130` in `src/sim/world.ts` is real golf-ball density, giving a ~46 g ball.
Its comment claims this "matters from Phase 3 on, when the ball has to move a ragdoll." That
is true and backwards: realism is what breaks the ragdoll.

A 46 g ball against a torso capsule of a few kg is a **1:100+ mass ratio struck at driver
velocity** — the single worst case for any impulse-based solver, and no joint configuration
rescues it. The previous plan had this failure mode sitting directly behind a ragdoll design
that was itself non-functional.

**Decision: raise the ball's collider density until the ratio against the heaviest ragdoll
part is roughly ≤ 1:20, and clamp post-impact linear and angular velocity on ragdoll parts.**

This is nearly free here, which is why it wins over the alternative. `ARCHITECTURE.md` §2b
establishes that against a fixed collider, gravity, damping, and restitution/friction impulse
resolution are all mass-independent — the same property the existing comment relies on. So
**every validated Phase 0 and Phase 1.5 carry, roll, and settle number survives a density
change unchanged.** Re-run `npm run probe` to confirm rather than assume, but expect no drift.

**Fallback if it still misbehaves:** don't resolve the hit physically at all. Detect the
impact (collision event or shapecast), then apply a scripted impulse to the struck limb and a
scripted bounce to the ball. *(As built, the knockdown takes exactly this path, and not as a
fallback: the contact that raises the event was resolved against a `Fixed` body on that tick,
because the flip to `Dynamic` can only happen after it. `combat.ts` scripts the impulse from the
ball's impact speed — `KNOCKDOWN_IMPULSE_PER_MPS` — and `Target` clamps the result.)* Arcade games do this because it is controllable and cannot
explode, and for a comedy physics game "feels right" beats "is correct." Prefer the density
fix first because it keeps one code path; switch if tuning fights back.

Note the interaction with the CTF flag-ball, which is deliberately high-mass and must be
struck rather than carried — it is on the *other* side of this problem and wants its own
density, not the play ball's.

## Hosting

Both hosting rows changed. The self-host-first criterion — a contributor can run a fork
without an account on any one company's platform — is what ranks them, not developer
experience in the abstract.

**Bare VPS + Docker Compose is the canonical path and the docs are written against it.**
Hetzner or DigitalOcean, `docker compose up`, Caddy in front for TLS and WebSocket proxying.
Zero lock-in by construction. Everything else is a convenience wrapper over this, never a
replacement: one `Dockerfile` and one `docker-compose.yml` at the repo root, `docker compose
up` as the README's documented path, and `fly.toml` / `railway.json` committed alongside as
optional.

**Railway is demoted from the previous "VPS or Railway".** It has the smoothest indie DX and
a genuinely persistent always-on process with no cold starts, but its reliability record is
the weak spot: five published postmortems since Nov 2025 including an ~8-hour full blackout
in May 2026, and the free tier is gone. It can also be IPv6-only on private networking —
Colyseus shipped `@colyseus/traefik` specifically for this. Fine as an optional target,
wrong as a documented default.

Fly.io is the best *technical* fit of the managed options (Firecracker micro-VMs, explicitly
strong for long-lived WebSocket connections, connection-aware routing, per-second billing)
with the highest company risk. Render is the wrong shape outright: it is described as less
suited to persistent-connection backends, and its free tier spins down after 15 minutes with
a 30–50 s wake, which is useless for a game server.

**The client hosting row changed as a consequence, not on its own merits.** Colyseus now
ships a first-class Vite plugin (`colyseus/vite`, in `colyseus@0.17.9`): client and game
server on one port, one config, HMR that preserves running room state, `/matchmake/*` injected
as middleware so there is no proxy or CORS. Production is `npx vite build --app` →
`dist/client/` + `dist/server/server.mjs`, deployed as a single process. That removes most of
the integration work that was the historical argument against Colyseus, and it makes "static
client on Netlify, server elsewhere" a deliberate split to opt into rather than the default
shape. Also note the SDK moved: the standalone `colyseus.js` client repo was archived
15 Mar 2026 and the client is now `@colyseus/sdk`.

## Still open

Recorded here so they aren't mistaken for settled:

- **Hit markers are under-specified.** The row above describes one channel; the research
  describes three that shouldn't be conflated — a ~100–150 ms screen-space confirm at the
  crosshair, a world-anchored floating number at 800–1000 ms (pinned to the impact point for
  ~200 ms, then released to screen space so it doesn't slide off when the camera swings), and
  a queued centre-screen banner for "HOLE IN ONE!". The 0.8–1.5 s figure is the middle
  channel only.
- **There is no audio anywhere in this project**, and no hit stop. An NLP study of ~5,000
  Steam comments on action games isolated hit stop, sound coherence, and camera control as the
  three features that dominate perceived impact, with a weakness in any one ruining the
  impression — and none of the three is floating text. Phase 4 is currently all text and HUD.
  This is a missing pillar, not a polish item.
- **Ball prediction in Phase 5.** The roadmap says the ball is server-authoritative with no
  client prediction. For a ~3 s, 129 m flight that adds a full round-trip of visual lag to the
  thing the player is watching most closely. The research recommends clients simulating
  locally for smoothness with server snapshots as truth and a snap to the authoritative
  resting position on settle. Worth revisiting before Phase 5 starts; cheap to keep open,
  since `src/sim/**` already runs in both places.
- **Cart movement model.** Still a build-and-feel spike, as previously agreed. One addition:
  Rapier ships a `DynamicRayCastVehicleController` if the dynamic route is ever revisited,
  which shortens that spike considerably. Whether Colyseus's built-in client prediction fits
  the cart or needs custom reconciliation depends entirely on how the chosen model behaves
  under rollback, so it cannot be settled before the spike.
- **Reserved-Content diff** against the reference repo. Human-only, and unchanged.
- **Trademark clearance**, now materially smaller. The project was **renamed from "CallofGolf"
  to "TeeTimeTurrets" on 31 Aug 2026**, which retires the acute version of this concern: the
  old name was a close phonetic play on a heavily-enforced entertainment mark, and the new one
  is not a play on any mark this project is aware of. What remains is the ordinary check any
  name deserves — a jurisdiction-specific search before there are users — not the urgent one.
  Note the parent working directory is still `GolfofDuty/`, which is not published and not part
  of the repo, but is worth not reintroducing as a name anywhere.

## Physics ownership after the research

Three bodies, three different treatments. Getting this wrong is the expensive mistake.

| Thing | Rapier representation | Why |
|---|---|---|
| Ball | Dynamic rigid body, CCD on | Needs real contact solving at 40 m/s |
| Cart | Kinematic character controller | Feel is designed, not simulated |
| Flag-ball (CTF) | Dynamic rigid body, high mass | Must be struck, not carried — so it has to be a real physics object |
| Ragdolls | Dynamic bodies + impulse joints | Joints do the animation |

**A kinematic character controller does not receive impulses.** The driver-fired-backward
recoil boost therefore cannot come from `applyImpulse` — it has to be a velocity term the
cart controller owns and decays itself. Same for being shunted by another cart. This is the
detail most likely to be lost between the design and the implementation; it is recorded here
and in `BACKLOG.md` #10 for that reason.

For the cart to shove the flag-ball, the controller needs
`setApplyImpulsesToDynamicBodies(true)` and a real `setCharacterMass`.

## What is reusable from Claude of Tanks, and what is not

> Superseded in detail by `REUSE-MAP.md`, which is the maintained version. Summary kept here.

Claude of Tanks is MIT **with a Reserved Content carve-out** (`LICENSE-POLICY.md` in that
repo). The boundary lands almost exactly on the line that matters here:

| Path | License | Relevance |
|---|---|---|
| `src/sim/**` | MIT | movement, ballistics, terrain mobility, damage, spotting |
| `src/engine/**` | MIT | frame scheduling, renderer, lighting, quality tiers |
| `src/net/**`, `server/**` | MIT | protocol, snapshots, authority, transport |
| `src/vehicles/**` | **Reserved** | procedural vehicle geometry — not licensed to us |
| `src/world/**` | **Reserved** | terrain, maps, props, vegetation — not licensed to us |
| `docs/research/**`, `docs/references/**` | **Reserved** | including `movement-physics.md` |

Consequences we are bound by:

- **Terrain generation and vehicle geometry must be ours.** They already are
  (`src/sim/terrain.ts`, `src/entities/GolfClub.ts`). Do not port anything from that
  project's `src/world/**` or `src/vehicles/**`, and do not use its research docs as a
  source for tuning constants — `docs/research/movement-physics.md` is Reserved even
  though the `movement.ts` that implements it is MIT.
- **MIT still requires attribution.** Any file we copy or derive closely from must retain
  the copyright and permission notice (© 2026 Kevin B. Liu) and be recorded in an
  attribution file. Same-shape reimplementation from the public interface is not a
  derivative work; a close port is.

Ranked reuse targets, highest value first:

1. `src/sim/terrainMobility.ts` — 159 lines, MIT, **zero imports**. Pure functions mapping
   (spec, ground type, slope) → drive acceleration, grip coefficient, slope margin, travel
   cost. Maps directly onto a golf cart on fairway/rough/sand, and its
   `groundResistanceFor(spec, groundType)` shape is the lookup our Phase 3
   `SURFACE_TUNING` work already needs.
2. The **interface decomposition** in `src/sim/movement.ts` — `MovementSpec` (static tuning)
   / `TankState` (mutable pose) / `MovementInput` (intent) / `MovementHeightField`
   (injected terrain sampler) / `MovementCollisionResolver` (injected push-out). That
   four-way split is the shape `Cart.ts` should take regardless of what integrates it.
3. `src/engine/frameLoopScheduler.ts` — idle cadence, input wakeups, backgrounded-tab
   rescue. A strict upgrade over our `GameLoop.ts`, but not needed until there is
   something to idle.
4. Its `AGENTS.md` invariant set. Already adopted here; this was always the highest-value
   thing to copy and it is not code.

## Physics: hybrid, not one engine

**Claude of Tanks uses no physics engine.** Its dependencies are `three` and `ws`. All of
`src/sim/movement.ts` (2320 lines) is a hand-rolled deterministic integrator that samples
a heightfield, owns the vehicle pose, and resolves slope/grip/rollover itself. Its shells
(`stepShell`) are a plain ballistic integrator with no ground interaction — nothing in that
game rolls.

We use Rapier, and we keep it for everything. See the ownership table above.

**Withdrawn:** an earlier revision of this file argued the cart should be hand-rolled over
the heightfield rather than being a Rapier body, on the grounds that Phase 5 determinism
demanded it. That argument was entirely downstream of assuming replicate-from-seed netcode.
The research chose snapshot interpolation instead, which removes the determinism requirement
that was the whole basis for the recommendation. With it gone, the character controller is
less code for the same feel, and the recommendation is withdrawn rather than defended.

`RESEARCH-NEEDED.md` question 5 (Rapier cross-platform determinism) is retired for the same
reason — the netcode no longer depends on the answer.

## Deceleration is not the physics engine's job

`Sim.step()` applies rolling resistance directly rather than leaving all deceleration to
Rapier. This is deliberate and load-bearing — Rapier models no rolling friction, and
velocity-proportional damping cannot bring a ball to rest on a slope. Full reasoning and
the measurements behind it are in `ARCHITECTURE.md` §2b. Do not "clean this up" by moving
it back into collider properties.

## Self-tests over a test framework

`tools/feelProbe.ts` is built with a Vite SSR pass and run under plain Node. Claude of
Tanks uses the same pattern at scale — `*.selftest.mjs` files run by
`node tools/run-selftests.mjs`, with no test framework in its dependency tree.

`ROADMAP.md` Phase 1 lists Vitest. Either works, but the selftest pattern is already
proven here, adds no dependency, and matches the project we are deliberately mirroring.
Prefer it unless something specifically needs a framework's fixtures or mocking.

## Arena mode, and a course that is one place

Decided 9 Sep 2026, in the session that built the course map. This is the largest scope
change since Phase 0 and it deliberately reverses a statement in the source.

**There is a second mode, and it is not golf.** `Arena` is a timed, team-based cart
deathmatch played across all eighteen holes joined into one drivable course. Kills score
**points**, which decide the individual MVP; deaths score **strokes**, which are
team-aggregated, and the team with the **fewest** strokes wins. There is no played ball,
no scorecard, no par and no holing out — the cart's golf balls are ammunition and that is
the only ball in the mode. Carts start spread across the eighteen holes and respawn at a
random tee.

The scoring holds a deliberate tension: the team wins by *not dying* while the MVP badge
goes to whoever kills most. That is the design, not an oversight — do not "fix" it by
making both awards agree.

**This reverses `ROADMAP.md`'s mode-scoping rule.** That rule reads "STROKE runs with
damage and ammo disabled," justified because finite ammo in stroke play can strand a
player mid-hole with no legal way to finish. Arena keeps damage and ammo on, and the match
timer is what retires the stranding problem: a match ends on the clock whatever state a
cart is in. The rule still stands for stroke play if stroke play keeps running.

**Stroke play is not decided.** It is untouched — its per-hole isolated fields, 1 m cells
and ball physics all still ship. Whether the two modes ever share a world is explicitly
deferred rather than answered. Do not delete the golf code on the strength of this entry,
and do not assume it is being maintained either.

**`course.ts`'s header is qualified, not overturned.** It says "a course is nine holes,
not one nine-hole map. Each HoleSpec owns its own field, terrain and surfaces, and playing
a round loads one at a time." That remains true of **stroke play**, which is what it was
written about. Arena adds a course frame — `src/sim/courseLayout.ts` — that places all
eighteen fields relative to each other and to a clubhouse. `HoleSpec` is unchanged and
still origin-centred; the frame is a separate layer over it, not a rewrite of it.

**Fields are expected to overlap; corridors are not.** Nine fields are 47 ha of ground and
the loop they sit on is 36 ha, so they cannot all fit — but the playable corridors are
ribbons about 40 m wide using 7.5 ha of that 36. Every clearance rule belongs on the
corridor, never the field, and the contiguous heightfield is base noise with every hole's
corridor carved into it. A future check that reports overlapping *fields* as a defect is
the check being wrong.

**Holes may converge on the clubhouse apron, and nowhere else.** Returning nines means 1,
9, 10 and 18 all start or finish on the same ground. `inspectLayout` exempts corridors
whose closest approach falls within `CLUBHOUSE_APRON_M` for exactly this reason.

**2 m heightfield cells are legal where no ball is simulated.** `course.ts` requires cells
"near 1.0 m" because "a coarser cell makes triangle seams big enough for the 0.15 m ball to
trip over." That constraint is about the *ball*, and Arena has none — a cart capsule is an
order of magnitude larger. Arena's contiguous course runs 2 m cells, which takes a 1,300 m
course from ~3.4M ground triangles to ~845k and its collider from ~1.69M cells to ~422k,
resident in one Rapier heightfield with no streaming. **Stroke play keeps 1 m.** If golf
ever moves onto this world, the cell size moves back or the ball trips.

**Measured 9 Sep 2026, and the reasoned numbers above were never checked before that.**
`tools/terrainProbe.ts` (`npm run probe:terrain`) builds the real thing — the eighteen
generated holes placed by `courseLayout.ts` and assembled by `createCourseTerrain` — as one
Rapier heightfield, and drives 24 KCC carts across it for 600 ticks. The course is
**1056 × 1613 m** including its rough margin, not the square 1,300 m the paragraph above
assumed, so 2 m cells are **426k** cells and ~852k triangles rather than 422k and 845k. Cost
at 2 m: heights sampled in **951 ms**, collider built in **4 ms**, **1.19 ms mean** per tick
(p95 1.52, max 2.67) for `world.step()` plus 24 character-controller moves, **1.6 MB** of
heights and no measurable resident growth. The budgets it is judged against are a quarter of a
16.67 ms frame as a mean and half as a p95, since the frame holds a render too.

**So the 4 m fallback is not needed, and neither is tiled streaming.** The probe sweeps cell
sizes to prove it is measuring cell size at all — 1/2/4 m give 2.36 / 1.19 / 0.83 ms mean and
3909 / 951 / 250 ms to sample. **1 m is the one that fails**, and on the build rather than the
step: four seconds of sampling is a loading screen, and it buys ground detail no cart can feel.
That is the fallback the reasoning above expected to need at 2 m, landing one step finer.
Two guards decide whether a run is evidence at all: carts must be grounded ≥ 90% of ticks and
must travel ≥ 40% of free speed. They are not decoration — the first run of the probe reported
a cheerful 0.81 ms on a control whose carts had been fanned off the edge of the field and were
in free fall, touching nothing. An idle world is cheap for reasons that have nothing to do
with cell size.

**The roadmap was jumped deliberately.** The map is `UI-SPEC.md` H8, listed under Phase 4;
the clubhouse is Phase 3.5; the contiguous course was in no phase at all. Phase 3's two
open items — mode-scoping and the pickup trio — are untouched by the map and nameplate
work, so there was no technical reason to wait. Recorded here so a reader of `ROADMAP.md`
does not find shipped Phase 4 work with no explanation.

## Arena's scoreboard: two strokes that must never touch, and a flat health number

Decided 9 Sep 2026 in the session that built `src/sim/match.ts` (against
`docs/superpowers/specs/2026-09-09-arena-match-and-scoring-design.md`, cited below as D1–D13);
`MatchResultsScreen` (D12) landed 12 Sep 2026, closing out Stage C5.

**"Stroke" means two different things in this codebase, and they must never touch (D1).**
`Cart.strokesTaken` counts ball hits absorbed, one per hit — the score of the timed cart-combat
sub-mode stroke play itself already runs (shipped 3 September). Arena's stroke is a **death**,
counted on `Match` and incremented once per kill regardless of how many hits it took to cause
it — at `ARENA_MAX_HEALTH` (8), that is a factor-of-eight difference for the same cart. Nothing
derives one from the other. The failure this guards against is a scoreboard that folds them
together and looks plausible at every value it displays, which is why `src/sim/match.ts`'s
header states it first, and why `MatchResultsScreen` reads only `Sim.match` — never
`Cart.strokesTaken` or `Sim.matchOutcome()`. Those stay stroke play's own combat-timer ending
(`src/ui/matchResults.ts`, untouched); reusing them for arena would have shown hits-absorbed as
though it were the team score, and `RoundScreen` now skips drawing that overlay outright
whenever `arena` is set so the two endings can never both be on screen.

**A kill is attributed, an environmental death is not, and a team kill scores no point (D5).**
Ball kill by an enemy: killer +1 point, victim's team +1 stroke. Team-mate kill: no point, but
the team still loses the life — that is the punishment. Ram kills (`cartsShunt`) score
identically, attributed to the other cart; both carts dying in one contact scores both, each
blaming the other. Any death with no other cart involved (drowning) is `NO_KILLER`: +1 stroke,
no point, and the sentinel is negative so it can never be mistaken for a real roster index.

**Arena health is a flat number, chosen here rather than left open (D9).** `docs/HANDOFF.md`
carried "cart health is `2 × par` and `loadHole` re-sizes it" unanswered for several sessions —
arena has no par, so it cannot inherit the rule. `ARENA_MAX_HEALTH = 8`: inside the 6–10 band
`2 × par` produces across the par mix, so the combat feel already tuned for stroke play carries
over, and flat because the thing that varied it does not exist in this mode. Set once, by
`loadCourse`, and never resized afterwards — the actual defect the open question pointed at was
never the number, it was `setMaxHealth` refilling the bar as a side effect of a mode event.

**`MatchResultsScreen` is a real `Screen`, not the existing overlay (D12).** The easy path when
the match clock runs out in arena would have been the overlay already sitting in `RoundScreen`
for stroke play's ending — same `sim.matchOver` flag, same "time's up" moment, no new screen to
write. It was left exactly where it is, unchanged, and arena got its own screen
(`src/ui/screens/MatchResultsScreen.ts`, registered as `"arenaResults"`) for the reason directly
above: the two endings do not share a scoreboard. `MatchResultsScreen` is built fresh in
`enter()` like `ResultsScreen`/`ClubhouseScreen`/`TitleScreen` — not static markup toggled by a
flag like `#match-results` — so there was no placeholder text to ship empty and no `index.html`
markup change at all, only new CSS for the layout.

The DOM-free half of this, `src/ui/matchScoreboard.ts`'s `deriveScoreboard(match): ScoreboardState`
— headline, both teams' strokes, the MVP, and one row per player — is **not** new. It shipped
with C1–C4, committed at `8170e52`, before `MatchResultsScreen` existed to call it. Worth stating
because it was nearly lost: an early pass of this session's own work wrote a second, narrower
scoreboard module under the same filename without reading the one already there first, and briefly
overwrote it. Restored from `git show HEAD:src/ui/matchScoreboard.ts` before anything shipped. The
lesson is procedural, not architectural — read a file before writing one with the same name and
purpose, even when a search for it under a different name turned up nothing — and is recorded here
rather than dropped because the failure mode (destroying an already-correct module while believing
it did not exist) is exactly what `search_symbols`-first navigation is supposed to prevent, and did
not, because the search terms were the ones missing, not the module.

## Assembling the course: influence, not a mosaic

Decided 9 Sep 2026, building Stage B of arena mode. The entry above says the contiguous
heightfield is "base noise with every hole's corridor carved into it"; this is what that turned
into when it was built, and the parts a later change has to preserve.

**A point does not belong to a field.** Nine fields cover 47 ha of a 36 ha loop, so "which field
is this in" has no single answer, and any rule that picks one leaves a cliff along the line where
the pick changes. What has an answer is how much a hole's *corridor* claims a point.
`courseTerrain.ts` gives each hole an influence that is 1 out to the edge of its own blend band —
where `Terrain.heightAt` has stopped carving and is returning plain noise — and falls to 0 over
`COURSE_BLEND_M` (40 m). Inside a corridor the ground is therefore *exactly* what stroke play
builds, to the last decimal. Nothing is re-derived.

**Weights are cubed before blending.** Corridors clear each other by 35 m and influence reaches
about 65 m, so most fairways sit inside a neighbour's band; at raw weights the neighbour's rough
drags a third of a metre of camber onto ground `validateHole` proved was flat. Cubing leaves a
neighbour at half influence contributing an eighth. It is one function, `blendWeight`, and
`courseSurfaces.ts` blends materials over the same weights so ground that drives like fairway
looks like fairway.

**Hazards hold their ground where the corridor has let go of it.** A pond faded into rough is
ground standing above the water plane — a pond a cart drives across.

**The invariant to test against is the grade, not the height.** The blend does move a corridor:
a green 30 m from the next tee is inside that hole's ground too, and the two average, by up to
2 m. What it must not do is steepen one, and it does not — the steepest ground on the assembled
course is the same causeway shoulder on hole 2 that stroke play has, to 3e-6 of grade.

**`Sim` stands on a `Playfield`, not on a hole.** Height, material, boundary and heightfield are
the four questions `Sim` asked `Terrain` that are not about holes; they moved behind an interface
with two implementations. That is what makes `isPastFieldEdge` mean something in a mode with no
field edges, and it deliberately carries nothing about tees, cups or par — a mode with no par
should not be handed one through the ground it drives on.

**The renderer's limit is build time, not draw calls.** `weightsAt` costs 3.0 us (the spline
nearest-point scan, eighteen of them), so stroke play's 0.5 m surface mask over the course would
be ten minutes of baking. `courseGround.ts` tiles instead: every tile gets an 8 m build at
construction and a 2 m one on approach, a few rows per frame. 2 m is the physics cell, so what
you see resolves what you can drive on. Re-measure with `npm run probe:terrain` before assuming
any of this is still true.

## Hole ownership near the apron: a defined tie-break, not a blend fix

Decided 12 Sep 2026, closing the silence the entry above leaves around the discrete channel — it
explains the continuous weight vector and says nothing about how ownership is decided when two
holes' weights agree. Against
`docs/superpowers/specs/2026-09-12-hole-ownership-near-the-apron-design.md`, itself built on
grilling recorded in `.scratch/cup-ownership-near-the-apron/prd.md`.

**Influence saturates at 1, and two corridors can both hit it.** `weightsInto` picks an owner by
taking the corridor with the greatest `influenceLocal`, but influence is clamped to 1 at the edge
of a hole's own blend band. Where two corridors overlap deep enough that both report exactly 1,
the strictly-greater comparison never fires and the loop falls through to iteration order — the
owner becomes whichever hole happens to come first, not whichever corridor the point actually
sits inside. Three of eighteen cups, all inside the clubhouse apron where the returning nines
converge, read a neighbour's material this way: hole 9 `fairway`, hole 18 `rough`, hole 17
`water`. Nothing about the blend is wrong — the continuous weight vector, the cubing, and the
normalisation above 1 are all behaving as designed. This is a comparison with an undefined case,
not a bad blend.

**The rule: ties go to the hole the point is most centred in.** Centredness is distance to the
hole's spline divided by that corridor's half-width at the nearest point — the same quantity the
influence smoothstep is already built from, so no new geometry enters the comparison. The rule is
general, not a cup special case: it decides any tie between two influences, cup or otherwise.

**"A point does not belong to a field" is about height, and does not conflict.** The entry above
records that assembled heights discard which hole a point belongs to, because nine overlapping
fields have no single answer for "which field is this." That argument is about the continuous
channel — `heightAt` calls `weightsInto` and discards the index it returns. Ownership is a
different question, asked by the material lookup, the hazard channel's sand/water/bridge
selection, and the renderer's mow-stripe direction — all of which need one answer, and none of
which touch height.

**What was rejected.** Raw metric distance to the spline, unscaled by half-width, hands contested
ground to whichever corridor happens to be wider, which has nothing to do with which hole a
player is standing on. A cup-specific special case is indistinguishable from a coincidence — it
would fix the three known cups and leave the same defect live at a tee, a bunker or a landing
area anywhere else in the apron. An explicit apron precedence order was rejected for the same
reason: a fixed ranking of holes has no justification beyond fitting the three cups observed
today. Changing the continuous weights would move geometry and require re-deriving the grade
invariant, for a discrete-channel problem the weights don't cause. Splitting mow-stripe direction
from material ownership would leave the stripes pointing at a neighbouring hole in exactly the
spot the material was just fixed. Teaching the course assembly about the clubhouse was rejected
because the tie-break is geometry-local and needs nothing the assembly does not already have —
the apron radius stays a layout-side concept.

**The evidence, settled by measurement rather than argument.** `courseWorld.test.ts` asserts,
through the same `buildCourseWorld` call the game and the gate both use, that every one of the
eighteen cups reports `SurfaceId.Green`; the assertion is unchanged, only the `it.fails` marker
that held it open came off. The gate's course subject went from three holes to eighteen, so the
one automated picture of assembled ground finally contains a returning nine and the apron this
bug lived in — a fresh baseline, reviewed and approved, not a diff against the old one. That
widened subject buys geometry coverage of the apron; it does not itself prove ownership is
right — a render check is never evidence about simulation, and the eighteen-cup assertion is
what carries that weight. The extension's cost was measured twice: the design's own run put it at
1.16× wall time (25.5 s → 29.5 s), the figure the "keep it in the build under roughly 2×" rule
was agreed against; a later, independent run on this machine measured 28.673 s, a ratio of 1.12×
against the same 25.5 s baseline. Both are well inside the budget. The bake loop was checked and
left alone: running the eighteen-hole subject with its tiling bound (5000 in `gateScene.ts`)
raised eightfold to 40,000 produced identical geometry — 251,328 vertices, 490,056 triangles,
matching the run at the unraised 5000 bound exactly — so the bake converges well inside the
existing bound, and the bound stays as it is. `npm run
probe:terrain` stayed an unchanged control throughout, confirming the change stayed inside the
discrete channel.

**The tie-break also reaches hazards, and it shrinks them.** `influenceLocal` can saturate not
only from a hole's corridor but from its water polygon or its bunker ellipse — see the loops
over `spec.water` and `spec.bunkers` after the corridor weight is computed. But `lastCentredness`
is written once, near the top of the function, always as distance to the spline over the
corridor half-width, before either hazard loop runs. So when a point deep inside a pond ties
with a neighbouring hole whose corridor the point sits nearer the middle of, the comparison is
between the pond hole's corridor-centredness and the neighbour's — not between the pond and
anything — and the pond can lose.

**Measured directly, the real code both ways, seed 2026, 2 m grid (the physics cell) over the
full course bounds, counting cells where `world.surfaces.surfaceAt(x, z) === SurfaceId.Water`.**
Before the tie-break: 9,993 cells, 39,972 m², reported as water. After: 7,787 cells, 31,148 m².
The difference is 2,206 cells, 8,824 m² — a 22% reduction in the course's reported water.

**The consequence isn't cosmetic.** `courseSurfaces.ts`'s `weightsAt` takes `out.water` (and
sand and bridge) from the owning hole alone — after blending green and corridor across every
hole with nonzero weight, it re-reads the single owner's own `weightsAt` for the hazard channel,
so the renderer paints the lost ground dry. `world.ts`'s `checkCartWater` gates cart drowning on
that same `this.surfaces.surfaceAt(p.x, p.z) === SurfaceId.Water` call, so a cart driving onto
the lost ground neither drowns, nor pays the stroke, nor gets returned to dry land — and arena
drives this course for up to three minutes a match. `world.course.test.ts`'s water test finds its
point by scanning the whole course for *any* cell that still reports water (`wetPoint`), so it
self-adapts to a shrinking pond and cannot see this.

**This was accepted deliberately, not overlooked.** The consequence above was found in review,
measured against the real code, and put to the repository owner, who chose to accept it and
record it here rather than change the rule. The pre-tie-break state was not correct either:
before this change, a tie between two saturated influences fell to whichever hole's index came
first in the loop, which was deciding those same ponds too, just silently and by an accident of
iteration order rather than by a rule. A hazard-aware tie-break — one that hands a tied point to
whichever hole's own placed hazard it falls inside — is the obvious alternative and remains open
to whoever wants to build and test it; it was not rejected on its merits. Recorded here so the
next person who finds a pond driving like fairway finds the reason, not a surprise.

## County Home Road is a barrier, and the bounds box is never it

`moveCartBody` has clamped the cart inside `playfield.bounds` since the arena landed. That clamp
is a statement about the *heightfield*: past its edge there are no heights, so there is nothing to
stand on. It is not a statement about the course's southern boundary, and it cannot be made into
one, because the bounds are axis-aligned and County Home Road is not.

The road runs east and south across the bottom of the plat. The box's flat `minZ` therefore sits
south of it by as much as **332 m** at the western end, and lies south of the diagonal across 84%
of the course's width. Everything in that wedge is inside the bounds, on the heightfield, and on
the wrong side of a public road. `courseBarrier.ts` adds the line the box cannot express.

**The correction is pushed along the road's own normal, not straight up in `z`.** A z-only push
lands the cart at the wrong distance from a slanted line and slides it east along the kerb rather
than off it. `clampNorthOf`'s test uses a 45-degree line for exactly this reason: on it a normal
push moves x and z by equal amounts, so a z-only implementation is caught by `x` never changing.

**A clamp, not a Rapier collider ring.** A wall on a course this size is four long thin boxes that
have to be rebuilt whenever the bounds move, and the bounds are already the authority. Clamping the
*result* of the controller's movement is also what makes a cart driven into the edge slide along it
instead of stopping dead. Rejected: the collider ring, for the rebuild cost; a teleport-back, which
reads as a glitch.

**The boundary travels on `CourseWorld`, not on `Sim`.** `loadCourse` takes it as an argument that
defaults to null, so a generated course or a test rig has no road rather than borrowing this one's.
A fictional boundary silently applied to a course that does not have it is worse than no boundary.

**Order is not load-bearing here, and that is measured rather than assumed.** Box-then-road
guarantees the road; road-then-box guarantees the box; they differ only where the road's inset
locus falls outside the bounds, and on this course it never does — asserted along the whole of
County Home Road in `courseBarrier.test.ts`, so a later course that *does* make them conflict fails
instead of quietly picking one. The road is applied last so that if that day comes, the fictional
boundary is the one that survives.

**The multi-point sweep is asserted at the function, not through the physics.** A wall with a gap
passes a single-point test, and the driven test can only cross the line in one place per run.
Steering three carts to three different x values means either three sims or writing
`sim.cart.position` directly — and `moveCartBody` fights a direct write on the very next tick, so
that test would measure the fight rather than the barrier. The driven test proves the clamp is wired
into the cart; the sweep proves it has no gap.

### Files Road is not modelled, and here is the distance that decides it

The plat shows a second boundary road at the south-east corner, at plat pixels (915,1120)→(960,1245).
It is not represented, and the reason is a measurement rather than a preference: **the nearest
corridor point of any of the eighteen holes is 244 m from it.** No hole is routed against it the way
every hole along the southern edge is routed against County Home Road, so a barrier there would be
a bound with no consumer — which `AGENTS.md` calls a comment rather than a check.

That distance is asserted in `courseBarrier.test.ts` rather than left as prose, and the corner is
deliberately noted as *reachable* ground: it is on the playable side of County Home Road, simply
ground nothing is routed near. `SouthBoundary` is one line for the same reason — one subtraction in
the fixed loop. If a later mode sends carts into that corner, `clampToPlayable` takes a second line
without a redesign, and that assertion is what will fail first.

### A treeline stands beyond it, and it is scenery only

Without one the course ends at a mown edge with sky behind it, and the barrier stops the cart at a
line the player cannot see a reason for. Trees are the reason. It has no collider, is never
replicated, and is never read by `src/sim/**`, which is what puts it on the decorative side of the
`AGENTS.md` rule. It grows `Trees.ts`'s tree by importing that module's builder rather than
describing a second one: the wood inside the boundary and the band beyond it must not read as a
change of continent.

**No gate subject covers it.** The scene gate's subjects are all single objects against a fixed
camera, and a horizon band is neither. It is asserted in `treeline.test.ts` instead — every tree on
the road side of the line, the band running past both ends of the road, seeded placement stable per
seed, and nothing planted at all when `heightAt` returns NaN rather than a wood floating where the
heightfield stops.

## The half-disc apron was deferred, and the measurement is why

`inspectLayout` forgives corridor pairs that both lie within `CLUBHOUSE_APRON_M` of the clubhouse,
using a full disc. A half-disc — forgiving only the side the holes are actually on — was specced
and not built, and the reason it can wait is a count: **all 11 pairs the apron forgives on this
routing lie north of the clubhouse**, which sits on the southern boundary. A half-disc is therefore
a no-op on this course, and would be added for its own sake.

It also cannot be added cheaply where it stands: `inspectLayout` is shared with `solveCourseLayout`,
whose two returning nines genuinely need the full disc on both sides. Narrowing it there to suit a
course that does not need it narrows it for one that does.

## Bots close on their target, because standing still stopped being a design

`computeBotIntent` used to return a zero intent beyond `BOT_ENGAGE_RANGE` (40 m), documented as
"idles outside its engagement range rather than pathfinding across the course". That was right for
the arena it was written against: one generated hole, every cart tens of metres from the next.

The authored routing deals carts one to a hole across roughly 1,590 × 1,290 m. The nearest pair a
six-cart roster gets is **75 m**, and the closest two tees anywhere on the course are **74 m** —
both outside the range. **Every bot in every arena match stood on its own tee from the opening tick
to the end.** No tee pair on the course is within engagement range of another, so respawns could not
rescue it either. The premise died and the rule outlived it.

So the bot drives at its target at any distance and holds fire until 40 m. Measured with the player
idle at hole 1's tee: five bots close from 388, 708, 980, 808 and 634 m to the standoff and hold
there.

**Closing is still not pathfinding**, and the distinction is kept rather than blurred: it is the
same straight-line drive the bot already did inside the range, with no navigation, no obstacle
avoidance and no memory. A bot can still be stopped by water or a wood between it and its target.
That gap is deferred and said so in `bot.ts`, rather than quietly widened into a claim the code
does not support.

**Two green tests were asserting the bug** — see `TEST-AND-SPEC-PITFALLS.md` §1 instance 12, which
is the more useful record of this than the fix is.

### Known and not fixed: a bot at the standoff lands nothing

`BOT_STANDOFF` is 12 m and the bot's club is a driver, which is a lofted weapon. Five bots at ~10 m
for eighty seconds took the player from 8 HP to 8 HP across **10,321 fire ticks**. The shots go over.

This is not a regression from the authored routing — `bot.ts`'s ballistics, `Ballistics.ts` and
`health.ts` are untouched by that work — and it was invisible before, because no bot ever got close
enough to demonstrate it. Now that bots arrive, it is the next thing between the arena and a match
that can be won or lost. Recorded rather than fixed: the fix is a standoff-versus-loft question,
possibly a club choice for bots, and it wants its own measurement pass.

## The 2026-09-27 revamp: a smaller arena, a feel layer, and what may come from Claude of Tanks

Set by the user on 2026-09-27. `docs/REVAMP-PLAN.md` has the stages that carry these out.

### The match is played on six holes, not eighteen

The arena is **holes 1, 9, 10, 14, 15 and 18** (indices 0, 8, 9, 13, 14, 17). Their centres are all within about 340 m of `AUTHORED_CLUBHOUSE`. The other twelve holes stay in the world as dressed backdrop.

At 20 m/s a cart takes about 80 s to cross the full 1,590 × 1,290 m course. That is nearly half of a 3-minute match spent driving, and it is why bots had to close from 700–1,000 m (see "Bots close on their target" above). The six-hole zone is about 600 × 350 m, which is 25–30 s end to end.

The edge is marked by white stakes and a rope. Crossing it shows an OUT OF BOUNDS warning, then drains 1 HP every 2 s. A hard clamp sits 30 m past the stakes, alongside the road clamp, which does not change. Bot navigation never leaves the zone.

### Handling: the character controller stays, and a feel layer goes on top

The cart remains a KCC-driven kinematic body, as "Physics: hybrid" above decides. The feel comes from four things:
- **A mobility table.** Per-surface resistance and grip come from the vendored `terrainMobility.ts`, and the maximum climbable grade is derived from them rather than fixed. Bot navigation queries the same table, so bots only plan routes a cart can actually drive.
- **Throttle spool.**
- **Turn speed-bleed.**
- **Render-only spring suspension.** Pitch, roll and heave are fitted from four wheel samples and drawn on the cart. The sim transform is not changed, so none of this reaches the sim or the golden fingerprint.

A dynamic raycast vehicle was considered and rejected. It would reverse this file's physics decision and force a rewrite of recoil and the ram.

### Quality presets, desktop first

Rendering cost is controlled by Low, Medium and High presets, and each is plain data. Medium on a desktop is the design target. Low is kept working for a later iPhone build. Gameplay is never different between presets.

### iOS and gamepad (user, 2026-11-07)

The iOS build is a Capacitor wrapper around the same Vite build, aimed at Pro iPhones and M-series iPads. v1 needs a controller (no longer, since 21 Dec 2026: a touch screen plays with the touch controls; see "Touch controls" below), and the test pad is an 8BitDo SN30 Pro. Aim on the pad is twin-stick rate aim with aim assist. The assist lives in the input layer and only scales `aimDelta`, so the sim, the bots and the golden never see it. Rendering is uncapped at 120 Hz on ProMotion, and a governor drops to 60 when frames run long. This refines "Quality presets, desktop first" above: the phone target is no longer "later". It is Stage 4b. Of the user's cross-game asset-pipeline note, this repo adopts KTX2 textures, a CI size budget, a headless Blender CLI and one menu HDRI, and does not adopt GIS terrain or PBR-realism props. Detail: `docs/superpowers/specs/2026-11-07-ios-gamepad-and-asset-adoption-design.md`.

### Claude of Tanks: what came in, and the rule for anything more

- **Code.** `src/vendor/cot/` holds three MIT files: `terrainMobility.ts`, `botRoutePlanner.ts` and `shadowStability.ts`.
- **Reading material.** `reference/claude-of-tanks/` holds five MIT engine files, stored as `.ts.txt` so they are never compiled.
- **Textures.** `public/textures/terrain/` holds CC0 texture sets.
- **Attribution.** Every entry is recorded in `NOTICE` or `LICENSES.md`.

Nothing from CoT's Reserved Content is in this repository, and nothing may be added. Where the revamp borrows a technique from CoT's world code (for example anti-tiling, a grass carpet, or dithering trees out of the sight line), `REVAMP-PLAN.md` names it and it is written from scratch. This extends "What is reusable from Claude of Tanks" above; it does not replace it.

### Stage boundaries in cloud sessions

A cloud session works through one stage on its own. At the end it runs the checkpoint, pushes, updates that stage's draft PR, and **stops**. The user then play-tests locally before anything merges or the next stage starts. Gate re-baselines still need the user's approval. Stage 7 (Blender) runs only in a local session.

## The golden fingerprint is Linux x64's

Settled 2026-09-27, when CI first ran the golden on PR #28 and got `1424064728` where the user's Mac had recorded `1107444919`.

### Why the two machines disagree

**The CPU architecture, not the OS and not the Node version.** V8's `Math.sin`, `Math.cos` and `Math.atan2` return a different double for a small number of inputs on arm64 than on x64, by one unit in the last place, from the same V8 build. Everything else the match computes -- JS arithmetic, `Math.sqrt`, `Math.hypot`, and Rapier's WASM -- came out identical.

Measured in a Linux x64 cloud session, with a standalone bundle of the golden's scripted match:

| Run | Result |
|---|---|
| Linux x64, Node 22.22.2 (V8 12.4) | `1424064728` |
| Linux x64, Node 26.4.0 (V8 14.6) | `1424064728` |
| CI: Linux x64, Node 22.23 | `1424064728` |
| Linux **arm64**, Node 26.4.0, under qemu user emulation | **`1107444919`**, the Mac's number |
| Linux arm64, the same, with 361 `Math` results swapped for x64's | `1424064728`, and all 2,400 per-tick hashes equal x64's |

How the 361 were found: the x64 run logged every transcendental `Math` call (17.4 million calls, 647,940 distinct inputs), and arm64 recomputed each one. 361 inputs disagreed, all by one ulp: 191 `sin`, 100 `cos`, 70 `atan2`. `hypot`, `pow`, `tan`, `asin` and `exp` never did. Per tick, the arm64 match leaves x64's at tick 46.

Two notes on the method:
- **The arm64 runs are emulated.** Under qemu, Rapier's WASM traps (`unreachable`) around tick 70 when V8's optimizing WASM tier is on, with or without the swap. With `--liftoff-only` it runs to the end. The match itself is not at fault: the user's Mac finishes it natively.
- **The mechanism is inferred, not confirmed.** V8 implements these three in C++ (a port of fdlibm). The likely cause is the C++ compiler fusing a multiply and an add into one FMA instruction on arm64, which rounds once where x64 rounds twice. JIT-compiled JS arithmetic is never fused, which fits only the library calls differing. The table above is the evidence; this paragraph is not.

It is not iteration order. Object, `Map` and array iteration order is fixed by the language, and the swap experiment leaves no room for a second cause.

### Decision: Linux x64 is canonical

- **The golden constant is whatever Linux x64 computes.** That is what CI runs (`ubuntu-latest`), and what every cloud session runs, so it is the one platform every contributor shares.
- **On an Apple Silicon Mac, `matches the recorded fingerprint` fails.** That is expected. Do not re-record the golden from a Mac. To check a golden change locally, run the test in a `linux/amd64` container, or push and read CI.
- **The self-comparing checks hold everywhere:** `replays identically from the same seed`, and any check that compares a run with another run on the same machine.
- **Re-record in the same commit as the change that moves it, from Linux x64,** and say why in the message, as the test's header already requires.

### Open: a sim that computes the same bits everywhere

The golden is only the first thing to notice. The same one-ulp drift splits any two machines that run the sim side by side: an x64 server and an arm64 client would disagree about a match by tick 46. `ARCHITECTURE.md` §1 plans for the server to run `src/sim/**` unmodified, so this has to be settled before lockstep, replays or server reconciliation.

The fix is known in outline: route the sim's `sin`, `cos` and `atan2` through a pure-JS implementation, since JS arithmetic is IEEE-exact on every platform. That is 61 call sites across 13 files in `src/sim/**` and `src/physics/**`. A faithful fdlibm port should reproduce x64's current results bit for bit, so the golden might not move at all, but that is a claim to test, not to assume. It is not scheduled in `REVAMP-PLAN.md`.

## Stage 3.5: a countdown, and arena rules that grow capture flags and a mortar

Settled 2026-10-30, by the user. The game played rigid next to the concept art, and the user asked for
a start timer and "more Battlefield-like warfare, but still goofy".

- **The countdown is a sim phase, not a UI overlay.** `Match.phase` spends `countdownS` before the
  clock moves.
  - Carts keep only their aim and club; a charge is cancelled; bots idle without drawing on their
    RNG streams.
  - `Sim.create` defaults it to 0, so every test and the golden still start live on tick one.
    `main.ts` passes `MATCH_COUNTDOWN_S`.
  - A UI-only overlay would have let a player drive during "3, 2, 1".
- **Hitstop delays ticks; it does not skip them.** `MatchScreen` holds `sim.step` for 2-4 ticks. It
  does not sample input during the hold, so a press made then lands on the next real tick. The sim
  is unchanged; it simply plays out the same a beat later.
- **The arena's "do not relitigate" rules change in 3.5c, at the user's direction.** Two additions:
  - capture flags that bleed strokes from the side holding fewer of them;
  - a Mortar pickup.

  "Fewest strokes wins" stays, so the flags feed the existing score rather than replacing it.
- **CC0 sprite packs were the plan, but this environment's network policy blocks kenney.nl,
  opengameart.org and ambientcg.com.** The effects atlas is painted on a canvas at load
  (`spriteAtlas.ts`), in a fixed 4 × 2 layout. A CC0 atlas can replace the painters without touching
  any consumer.

### Follow-up answers, 2026-11-07

Asked of the user after 3.5a, before it was play-tested.
- **The course stays toy-styled, made richer.** "More realistic" means real textures, moving water,
  dense swaying woods and grass inside the approved P1–P6 look. It does not mean photoreal ground
  under toy carts, which would split the art direction in two.
- **The mortar is a killstreak reward at 3 kills, not a course pickup.** It turns the streak callouts
  into a payoff and keeps the pickup economy as it is.
- **Capture flags stay as planned** (2 of 3 bleeds 1 stroke every 20 s). In a 3-minute match kills
  still count for more than flags.
- **Merge each sub-stage before the next starts.** #87 is play-tested and merged first, so each slice
  is reviewed on its own.
- **The user will allow kenney.nl, opengameart.org and ambientcg.com,** so the painted atlas can give
  way to the CC0 packs. Each one gets a `LICENSES.md` row and a `NOTICE` line in the same commit.

## Ground textures are detail, not colour; and the course is one place

Decided 15 Nov 2026 in `docs/superpowers/specs/2026-11-15-caswell-look-and-grass-detail-design.md`,
after the user asked for much more detailed grass and for the course to look like Caswell Pines.

- **A texture never supplies the ground's colour.** Each packed layer is its colour map's luminance
  over its own mean, a number near 1, and the shader multiplies the palette colour by it. Sampled as
  colour, a photographed lawn would replace the toy palette and every contrast value the palettes
  were tuned for (fairway against rough, green against fairway). As detail, it adds grain and leaves
  them alone. Measured on the first build: the same Med frame with detail on and off differs by at
  most 2 in 255 in mean ground colour.
- **The ground was wired before the KTX2 conversion,** reversing the order the Stage 4b spec set.
  `toktx` is not installed in the cloud environment and the user wanted the grass now. The format is
  hidden behind `loadGroundTextures`, so 4b swaps the files without touching the shader.
- **The three biomes become three variations of one Piedmont pine course** (slice B of the plan, not
  built yet). The "course bible" that made holes 6–11 a links and 12–15 a marsh predates the
  routing being traced from a real Carolina course.
- **Water takes the pond shader from the user's GolfCartSimulator project** (slice B). Its GIS
  survey covers hole 1 only, so this game's terrain stays generated.

## Ponds are drawn at their basin's own level (22 Nov 2026)

The play-test said the water floated. One shared level (`spec.waterLevel`) cannot meet banks whose basins are carved to different depths. Each pond is now drawn at `min(nominal, spill level - 4 cm)`, where the spill level is the lowest point the basin's water could escape over, and only ground connected to its deepest point is wet. This is render only. The sim still labels water from the owning hole's polygon, so drawn water and ruled water differ by a few thousand square metres in the arena zone (`SPEC-QUEUE.md`, "Water drawn versus water ruled"). Chosen over relabelling because relabelling moves the golden and floods fairways on holes 12 to 15 and 18.

## Grass tufts follow the drawn ground, and fill under a frame budget (23 Nov 2026)

Tufts take their colour from the same palette blend the ground shader draws (`groundPalette.ts`, a transcription of `courseBlend`), and their edge test reads the corridor weight through the same warp. A tuft is the colour of the grass it stands in and never stands on what is drawn as fairway. The cost is that the blend exists twice, so the two must change together.

A cell's tufts are generated on the CPU when the camera nears it, not in a shader. Filling a cell costs milliseconds (6.5 ms on Med in node) because each candidate asks the sim's surface queries. So the ring fills a slice at a time under 2 ms a frame, resuming the cell's seeded stream, rather than a whole cell or two a frame (which was a 37 ms hitch at every cell crossing). A GPU-placed carpet would be cheaper but could not ask the sim where the rough is.

## Free drive lives in drive/, and the title is Clubhouse Sunset (user, 2026-11-25)

**The free-driving golf cart sim (formerly the GolfCartSimulator repo) is this game's free-drive
mode, and new work on both happens here.** It moved in as its own app under `drive/`: its own pnpm
workspace, Python course pipeline, docs and the committed lidar-built course packet. It is
not merged into `src/`, deliberately:

- **It keeps its own dependencies.** It runs three 0.186's WebGPU build and Rapier 0.21 against the
  arena's three 0.185 WebGL and Rapier 0.20. Folding it into `src/` would mean moving one side's
  versions and re-verifying it, which is a project, not a move. Porting free drive onto the arena's
  sim and render is a later, separate decision.
- **One site, two apps.** `npm run build` ends with `tools/buildDrive.mjs`, which builds `drive/`
  with `DRIVE_BASE=/drive/` and copies it to `dist/drive/`, so Netlify's one build command ships
  both. A link between them is a URL, not an import.
- **The GolfCartSimulator repo is frozen**: it keeps the history; `drive/` was imported as a
  snapshot of its m2-close-out branch.

**S1 changed look.** The front door is the illustrated Clubhouse Sunset title that free drive's
menus already used, not image 10's panel over a live 3D backdrop. TEE OFF opens Choose Your Ride:
Turrets (the arena match, what PLAY was), Chill and Joyride (free drive, which opens
`drive/?level=tee-time-links&mode=<ride>&menu=0&home=/`; its pause menu's Main menu comes back). The
title is DOM only, so it no longer shares the renderer with a scene; `ScreenManager` still owns its
lifecycle. `UI-SPEC.md` S1 is updated to match. **The turret belongs to Turrets:** the title cart and
the Turrets card carry it, and free drive's carts do not (free drive has no turret).

**No real club's name or logo (user, 2026-11-25).** Free drive's course ships as **Tee Time Links**,
a fictional name, so the game is for anyone and not tied to an NC golf course. The club's logo is
deleted from the repo and the packet, the course id and every path are `tee-time-links`, and the
arena's internal course name changed to match. Permission had been confirmed; this is a choice, not a
takedown. The real place stays named only where provenance has to be honest: `drive/ATTRIBUTION.md`,
`LICENSES.md` and the dated history in `drive/docs/`.

## One look for every screen, and a Family difficulty (29 Nov 2026)

The user asked for the game to look and feel better and to be fun for the whole family. Two calls follow.

- **The Clubhouse Sunset style is the game's style, not just the title's.** The HUD, results,
  settings, controls and pause now use its cream stickers, ink outlines and Shrikhand. UI-SPEC §6's
  old "dark translucent rectangles" is superseded. Concept 08's layout is kept; only the skin
  changed. The clubhouse followed the same day.
- **Difficulty changes how bots aim, not the rules.** `sim/difficulty.ts` scales the bots' slew and
  spread, and for Family the player's health. `standard` must stay an exact identity (scales of 1,
  the same kit object), because the golden is recorded at it. A new lever goes in `BOT_HANDICAP`,
  with its standard value 1.

## Target Range: no damage, gophers, and pops dealt round the carts (user, 30 Nov 2026)

The user picked the first no-combat mode and its shape: Target Range, bots racing for targets,
pop-up gophers, and a fourth ride card. The calls made in building it:

- **Harmless, not a separate combat path.** `CombatContext.harmless` stops a ball or a ram doing
  damage. Water and the zone's drain still apply, because they are the course, not an opponent.
- **Pops are dealt round the carts in turn**, each to one of the three rested burrows nearest that
  cart, so a slow or young player always has gophers nearby. A random scatter over a 600 m zone left
  most pops out of anyone's reach.
- **`battle` stays an exact identity.** The range builds its gopher field only in `range`, on its own
  channel (`GOPHER_CHANNEL` 7), so the golden is untouched.


## The Range Cannon, and markers that count health (user, 15 Dec 2026)

The user chose the Range Cannon from the two shooting rigs (`docs/superpowers/specs/2026-12-14-shooting-rigs-design.md`
§12 has the build), asked for the points a hit shows to be the health it knocks off, and asked for
cannon and cart refinement, with clubhouse specs and attachments, to be noted for later
(`BACKLOG.md` #16i). The calls made in building it:

- **A hit marker shows health, not score:** `PUTT! -1`, `DART! -2`, `BOMB! -3`, `DIVOT! -1`,
  `MORTAR! -N`, `RAM! -N`, and `FLUSH! +1` at the muzzle for the bonus. A cart's bar is what a hit
  changes, so it is what the marker counts. A minus, because a plus beside the scoreboard reads as
  points. An ASCII hyphen, because the display face may not draw U+2212. A kill keeps
  `ENEMY DOWN +100`: that one is what the scoreboard gains.
- **Aim is a landing distance; power is picked from it.** The cannon looks up the speed that lands
  the shot at the ring (`sim/cannon.ts`), so the held charge no longer sets the distance. Holding
  fills a gauge for a FLUSH. The range table's flat-ground simplification is deliberate: the aim
  arc reads the real ground and is what the ring is drawn from.
- **Distance keys are R (farther) and V (closer).** The spec's R/F could not stand: F already
  fires. Mouse Y under pointer lock, the wheel and the right stick's Y set distance too.
- **Flight predictions fly Rapier's substeps.** Rapier 0.20 integrates each world step in
  `numSolverIterations` (4) substeps of gravity and motion, with drag once per step. Measured
  against the installed build: one step per tick, as the aim arc used to fly, falls faster than
  the real ball and lands 0.5% short (0.52 m at 100 m). `SOLVER_SUBSTEPS` is set on the world from
  one constant, and `flightTick` is the one integration the table, the arc and the mortar use.
- **The cannon is its own graph on the cart's ring**, the way the rider is, so cannon attachments
  can come later without a cart re-export. The cart lost its club turret (`art/cart_v4_kit.py`).
- **Bots stream the putter from 25 m, not 35.** The old putter was a flat pistol good for 40 m.
  The worm burner rolls below `ROLL_LIVE_MPS` 27–38 m out depending on the ground, and off the tee
  it is down to 4 m/s by 30 m, so a bot firing from farther wasted its ammo.
- **The golden fingerprint was re-recorded** for all of the above: the match is meant to change.


## The aim help: Scratch, Bogey and Beginner (19 Dec 2026)

The user's goal for step 3 of the shooting redesign (`superpowers/specs/2026-12-14-shooting-rigs-design.md`
§6, §9; the build is in §12) set the numbers. The prototype measured cart hits at 1–3% of shots
with no lead, 21–27% with it, and 32–36% with the lead and the draw. The calls made in building it:

- **The lead solves by secant, five steps.** The prototype replaces its guess of the flight time
  with the time it computes, five times. For a cart driving at or away from the shooter that leaves
  more than half a metre unsettled. A secant step through the same five evaluations settles to
  millimetres (`lead.test.ts`).
- **The putter's flight times are measured, not computed.** The putter is not aimed by distance and
  it skips and rolls on Rapier contacts, so the range table cannot give its time to a point. A
  table of times from a real pooled ball over fairway can. Rough is 0.07 s slower at 30 m, which
  the lead accepts.
- **The ring holds its spot at every handicap, and the golden did not move.** The hold is in §5,
  not a help. The golden's scripted player only streams the putter, which fires on the press and
  never holds. So the slice the goal allowed to move the golden did not move it, and it was not
  re-recorded.
- **Beginner's spread is a fraction of the club's own cone.** The club's `spreadDeg` is the wobble
  bots already shoot with, so "0.35 × the club's wobble" needs no new number. It comes from its own
  seeded stream (`ASSIST_CHANNEL` 8), rebuilt by `reset`, so a rematch replays it.
- **The caddie reads leads only.** The prototype's Bogey caddie also picked from the ring's
  distance with no target near. The putter has no ring distance, and the spec says the caddie reads
  the lead.
- **Mid-shot, every lead is for the club in hand.** The prototype solved for the caddie's club
  mid-swing, and its turret lined up on a lead for a club it was not holding.
- **Tab goes round, to the right.** The prototype's next target was the best one other than the
  lock, so with three in view it flipped between two. Here it goes to the next by bearing and
  wraps round.
- **Pad: the caddie is on d-pad down and the next target on R3.** The spec's X and Y are the horn
  and the mortar here. D-pad down sits beside the d-pad's club picks. R3 is the click of the stick
  that aims, where twin-stick games put a lock-on.
- **Tab is swallowed only while nothing on the page has focus**, so it still moves through the
  pause menu's buttons.
- **One help per handicap, never two.** Bogey's slowdown replaces the old pad slowdown rather than
  multiplying it: stacked, the pad turned at 18%. Scratch keeps the old slowdown exactly.
- **No help in Target Range.** Nobody can be hurt there, and the gophers are not the help's targets.
- **The HUD came forward from step 4.** Without the lead ring, the lock box and the toast the help
  could not be play-tested with a mouse or a pad. Touch stays step 4.
- **Open, built to these defaults for the user to judge:**
  - Beginner is allowed everywhere, because there is no PvP yet.
  - Damage stays 1/2/3 against 8 health.
  - Bots do not lead. The first play-test question is whether Bogey makes Standard bots too easy.


## Target Range ends at 8 gophers (user, 19 Dec 2026)

The user asked for Target Range to end when the gopher count reaches 8 instead of running the full
three minutes, so it plays faster. Spec: `superpowers/specs/2026-11-30-target-range-design.md` §6.

- **First to 8, by any cart.** Bots count. Otherwise a match the player is losing would still run
  three minutes, which is the wait the user wanted gone. Measured, the first bot gets there in
  33–67 s depending on difficulty.
- **The rule is the match's.** It lives in `Match.pointsToWin`, not in the gopher field, so the
  scoreboard owns every way a match can end. A battle passes 0 and plays to the clock. The golden is
  a battle match and does not move.
- **It ends on that tick.** `scorePoints` sets `over`, and `Sim.step` already freezes a match at the
  end of the tick that ended it. A second bonk later in the same tick still scores, so two carts
  reaching the top together is a draw (`topScorer`), not a race decided by array order.
- **The clock stops; it is not zeroed.** `Match.finish()` zeroes it, the buzzer. This end leaves
  the time showing, so a finish at 1:52 reads as a finish and not as time running out.
- **Said on screen**: `GOPHERS n/8` in the HUD, and `FIRST TO 8` on the banner at FORE!.


## Touch controls: shooting step 4 (21 Dec 2026)

The user's goal for step 4 (`superpowers/specs/2026-12-14-shooting-rigs-design.md` §5, §9; the
build is §12 "Step 4") set the numbers: 0.0055 rad a pixel, range/300 a pixel, a 124 px FIRE in
sunset orange, targets of at least 44 pt and about 2 cm for drive, FIRE and brake. The calls made
in building it:

- **"Range/300" is the club's aimable span over 300.** The prototype adds −dy/300 to a distance
  counted in fractions of the range, then multiplies by `hi - lo`. Here that span is
  `clubRange(club).max - min`: 0.153 m a pixel for the iron and 0.228 m for the driver.
- **Cancel is a place to let go, not a drag off the button.** §5 says drag off. But FIRE held and
  dragged nudges the ring, so a drag off would back off every nudged shot. CANCEL sits about 210 px
  from FIRE's centre, a slide worth 66° of turn that no nudge reaches, shows only while a gauge
  fills, and turns red under the finger. A second finger's tap on it backs off too.
- **Only FIRE fires.** A tap on either half picks a cart on Beginner and does nothing else. The
  prototype's question, whether a tap on the right half fires, is open below with this default.
- **The stick floats and trails.** It is centred where the thumb lands, so there is no ring to find
  by feel. It is full at 56 px and exactly 0 within 8 px: a resting thumb rolls, and the cart's
  throttle spool restarts whenever the throttle touches 0. A thumb past the rim drags the centre
  along, so turning back answers within one rim.
- **Scratch touch is the finger's own**, as Scratch's mouse is. Bogey's touch feel is the step-3
  numbers already defined for it (50% on the lead, a 0.12 pull) through `aimFeel`. Beginner's touch
  cone and turret speed (28°, 3.5 rad/s) were defined in step 3 and now take effect. No handicap
  number changed.
- **The sim decides a tap's lock.** The UI names the cart under the finger: a capsule from the cart
  up to its nameplate, 1.4 m round and never under 28 px, so the cart and its plate are both the
  target. The sim accepts it only for an enemy, alive, in sight, within the 60° a lock is held,
  with a lead. The index is checked, not trusted, so a server can run the same rule.
- **Hidden when unusable, except the locked driver.** The stick, BRAKE and FIRE hide in the
  countdown and while the cart is out; CADDIE on Scratch and in Target Range; MORTAR unless one is
  held in a live match. The driver chip stays, greyed with a lock, below level 2, so the player
  knows it is coming. The cart refuses it, as it refuses the 3 key.
- **Pause, the horn and the map are the screen's, not the cart's.** They act dead or alive, so
  they are menu edges, like the pad's Start, Y and Select, not intent fields.
- **A touch screen is enough to play.** The "Connect a controller" card shows only in the app on
  a device without one, or with `?pad=required`. A pad that speaks takes over; the next touch
  takes back.
- **The card lists the input used last.** It shows as a first match starts, before the match's own
  input has heard anything, so the page's record decides (`body[data-input]`, now "touch" after a
  finger's pointerdown). Only when the page has heard nothing does the device's guess count: an
  iPad driven by a pad on the menus gets the pad's card.
- **The HUD moves for the thumbs rather than shrinking under them.** Health and balls go top-left,
  the feed under them, the status line to the bottom centre; the club row, the gauge and the
  mortar card go, since the chips and FIRE carry them. A layout smoke (`npm run smoke:touch`)
  holds it: no two controls overlap and none sits under the HUD, at 844×390 and 1180×820, with
  the HUD at its fullest. Red on the old layout with 20 collisions.
- **Overlays scroll.** On a landscape phone the first match's controls card was taller than the
  screen, centred off both ends with GOT IT out of reach, and the pause menu the same. Auto
  margins now centre a panel that fits and let one that does not start at the top.
- **Safari's pinch is cancelled through its gesture events**, since iOS ignores `user-scalable`
  for access. With `touch-action: none` on the canvas and the controls, `user-select` and
  `-webkit-touch-callout` off in a match, and no overscroll, nothing zooms, scrolls, selects or
  pops a callout during play. The menus outside a match keep pinch zoom.
- **The course build's nearest-point scan prunes, with identical results.** Measured, it was 8 of
  the 17 s a headless match took to start, the biggest single cost in the slowest tests, and the
  reason the layout smoke ran 22 s against a 15 s budget. It now skips the parts of a hole that
  cannot be nearest and scans the rest in the old order with the old arithmetic: 2.4 million
  values matched the old code to the bit, and the golden did not move. `npm test` went from about
  68 s to about 50 s in the same container. Not touch, but it is what a phone waits on at PLAY.
- **Open, built to these defaults for the user to judge:**
  - The cancel gesture: let go on CANCEL.
  - A tap on the right half: picks a cart on Beginner, never fires.
  - Sizes and placement on small phones: FIRE 124 pt (2.1 cm on an iPhone), BRAKE 104 pt
    (1.7 cm), chips 48 pt, the edge buttons 44 pt, laid out for 844×390 and up.
  - Beginner as the touch default for older players.
  - Haptics are next (`BACKLOG.md` #34f).
