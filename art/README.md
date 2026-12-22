# Blender sources

The authoring end of `docs/ASSET_PIPELINE.md`. **This is the source; the files it produces under
`src/entities/graphs/` and `public/models/` are build output.** Re-author here and re-export — do
not hand-edit a `cart.json` or a `.glb`, because the next export silently reverts it.

| File | Contains |
|---|---|
| `clubhouse-and-cart.blend` | **Frozen since Stage 7; append from it, never save it.** Four collections: `Collection` — the 52-object cart (§4 primitive graph → `src/entities/graphs/cart.json`); `driver` — the 26-object seated rider (§4 primitive graph → `src/entities/graphs/driver.json`); `backdrop` — the 29-object clubhouse interior (§6 decorative GLB → `public/models/clubhouse.glb`); `props` — the course props (§4 primitive graph **set** → `src/entities/graphs/props.json`). |
| `cart-v2.blend` | The Stage 7 cart: `Collection`, appended from the frozen file, plus the team `canopy` slot and the shot-03 turret → `src/entities/graphs/cart.json`. The rider was not appended; `driver.json` still comes from the frozen file. |
| `cart-v3.blend` | The v2 cart reshaped in place by `cart_v3_kit.py` (`docs/art/specs/cart-v3.md`): the soft-bevelled body on a slate frame, still carrying the club turret. Superseded by `cart-v4.blend`. |
| `cart-v4.blend` | Superseded by `cart-v5.blend`. `cart-v3.blend` with the club turret taken off by `cart_v4_kit.py`, for the Range Cannon. It keeps `turret_pivot`, the yaw ring the cannon (its own graph, `cannon.json`) hangs from. |
| `cart-v5.blend` | **The cart today → `src/entities/graphs/cart.json`** (`docs/art/specs/cart-v5.md`). `cart-v4.blend` with the detail pass of `cart_v5_kit.py`: lights, chrome, seat piping, grab bars, mirrors, bag straps, hubs and lug nuts. Every v4 node is unchanged. |
| `cart_v5_kit.py` | `add_detail()` and `export_cart_v5()`: opens `cart-v4.blend`, adds the parts and exports `art/exports/cart_v5.json`, which is copied to `cart.json`. Its docstring has the run. |
| `clubhouse-v2.blend` | **The clubhouse today**, built by `clubhouse_v2_kit.py`: two storeys, terrace, porch with steps and ramp, cupola, flagpole. Exported to `art/exports/clubhouse_v2.json` and spliced into `clubhouse.json` as its `clubhouse` piece. Free drive draws the same piece on Tee Time Links. |
| `clubhouse_v2_kit.py` | `build_clubhouse_v2()`, `export_clubhouse_v2()` and `splice_into_set()`. The splice is plain JSON and **must be re-run after any `stage7_kit.export_all`**, which still writes v1's clubhouse into the set. |
| `cart_v4_kit.py` | `strip_turret()`: removes the club turret's subtrees from v3 and the two materials only they used. Its docstring has the run; re-exporting `cart-v4.blend` reproduces `cart.json` byte for byte. |
| `clubhouse-exterior.blend` | **Build output of `stage7_kit.py`.** Collections: clubhouse, team barn, lot, lamp post and head, food cart (→ `clubhouse.json`, a set); pickups (→ `pickups.json`, a set); tee sign (→ `tee_sign.json`). |
| `stage7_kit.py` | The source for `clubhouse-exterior.blend`. Every part is written in Three coordinates. Running it from an empty file reproduces all three exports byte for byte. |
| `environment.blend` | **Build output of `stage5_kit.py`.** Collections: trees (→ `trees.json`), dressing (→ `dressing.json`), horizon (→ `horizon.json`), course kit (→ `course_kit.json`); each export is a set. |
| `stage5_kit.py` | The source for `environment.blend` (specs in `docs/art/specs/stage5/`). Running it from an empty file reproduces all four exports byte for byte. |
| `shooting-rigs.blend` | **Build output of `shooting_rigs_kit.py`.** The two candidate turrets for the shooting redesign (`docs/superpowers/specs/2026-12-14-shooting-rigs-design.md`): Swing-O-Matic (`sw_ring` and below) and Range Cannon (`cn_ring` and below), with all three clubs and barrel kits → `art/exports/turret_swing.json`, `art/exports/turret_cannon.json`. The Range Cannon is in the game (chosen 15 Dec 2026): `export_game` writes it to `src/entities/graphs/cannon.json`, which the renderer hangs under the cart's `turret_pivot`. The Swing-O-Matic is not. |
| `shooting_rigs_kit.py` | The source for `shooting-rigs.blend`, written in Three coordinates on `ttt_authoring.py`. Its docstring holds the pose contract. Running it from an empty file reproduces both exports, and the game's `cannon.json`, byte for byte. |
| `kit_common.py` | `B()`, `R()`, `Graph`, `hexrgb()` and `triangles()`, shared by both kit scripts. Each kit `exec`s it, so the caller only needs `REPO` defined. |
| `ttt_authoring.py` | The exporter (see below). |

`.blend1` is Blender's own rollback of the previous save. It is ignored, not tracked.

## Opening it

Open the `.blend` normally. Everything is plain primitives with no modifiers, no armatures and no
textures, so nothing needs to be resolved on load.

**Custom properties are the export contract**, on the rider exactly as on the cart. Select any
object and look at Object Properties → Custom Properties:

- `ttt_kind` — one of `box` `cylinder` `cone` `sphere` `capsule` `torus` `prism`
- `ttt_params` — the arguments for the *matching THREE geometry constructor*, in that
  constructor's order (§4.2). For a box this is `[width, height, depth]` in **Three's** axes, so
  it is the Blender dimensions with Y and Z swapped.
- `ttt_slot` — a material slot: one of the cart's eight (§2.1), one of the rider's four
  (`skin` `shirt` `trousers` `cap`), or one of the props' five (`prop_timber` `prop_timber_dark`
  `prop_paint` `prop_metal` `prop_green`). The three sets share no names, deliberately — see below.

An object without all three fails the export loudly rather than silently dropping out.

## `ttt_authoring.py`

**The exporter is the repo file `art/ttt_authoring.py`.** It holds the helpers a session uses to build and export: `make()` (creates a primitive whose Blender mesh matches what the THREE constructor would produce, and stamps the three custom properties as it goes), `material()`, `node()`, `export()` and `export_set()`. Load it at the top of any `execute_blender_code` call, or any headless `blender -b … --python-expr` run:

```python
exec(open(REPO + '/art/ttt_authoring.py').read(), globals())
```

It was extracted from the Text datablock inside `clubhouse-and-cart.blend` in Stage 7. The copy inside that `.blend` is now stale; don't edit it. On Blender 5.2 the extracted exporter re-exports `cart.json` and `driver.json` byte-identical to the committed files. Stage 7 added the `prism` kind (`docs/art/specs/00-pipeline.md`).

## Re-exporting

**Stage 7 kit** (headless or over the MCP; the `.blend` is rebuilt from the script):

```python
exec(open(REPO + '/art/ttt_authoring.py').read(), globals())
exec(open(REPO + '/art/stage7_kit.py').read(), globals())
build_all(); export_all(REPO)   # clubhouse.json, pickups.json, tee_sign.json
exec(open(REPO + '/art/clubhouse_v2_kit.py').read(), globals())
splice_into_set(REPO)           # put clubhouse v2 back into clubhouse.json
```

**Stage 5a kit**, the same way; `save_blend` writes `environment.blend`:

```python
exec(open(REPO + '/art/ttt_authoring.py').read(), globals())
exec(open(REPO + '/art/stage5_kit.py').read(), globals())
built = build_all(); export_all(REPO, built); save_blend(REPO)   # trees, dressing, horizon, course_kit .json
```

Both kits `exec` `art/kit_common.py` themselves, so `REPO` must be defined before either runs.

**Cart** from `cart-v5.blend`: `export('chassis_pan', REPO + '/src/entities/graphs/cart.json', graph_name='cart')`, or rebuild it from `cart-v4.blend` with `cart_v5_kit.py`.
**Cannon** from `shooting-rigs.blend`: `export_game(REPO)`, after `exec`ing `shooting_rigs_kit.py`.

The rider and the course props still export from the frozen file (read it, never save it):

```python
export('chassis_pan',   '.../src/entities/graphs/cart.json',   graph_name='cart')
export('driver_pelvis', '.../src/entities/graphs/driver.json', graph_name='driver')

export_set({
    'tee_marker':     'tee_marker_block',
    'bunker_rake':    'rake_handle',
    'ball_washer':    'washer_post',
    'distance_post':  'post_body',
    'cart_path_sign': 'sign_post',
    'footbridge':     'bridge_deck_c',
    'boardwalk_section': 'boardwalk_deck',
}, '.../src/entities/graphs/props.json', 'props')
```

The boardwalk is the one prop with **length**, and two of its numbers are load-bearing outside the
`.blend`. Its deck is 2.0 m along Three +Z and 6.0 m across, and `src/render/props.ts` tiles it at
`BOARDWALK_SECTION_M` over a deck `2 * DECK_HALF_WIDTH` wide. Re-author either dimension and every
crossing in the game gets gaps or turf shoulders down its middle, with nothing else failing —
`props.test.ts` measures the shipped graph against both constants for exactly that reason. Its root
also sits at `y = -0.05` so the deck's **top** is at zero: a section is placed at terrain height and
has to be flush with the surface the cart drives on, not floating over it.

The clubhouse GLB is a different path — the step list in `ASSET_PIPELINE.md` §6. Things that bite:

- `bpy.context.view_layer.update()` before reading `matrix_local`, or the export records
  pre-parenting transforms that look plausible and are wrong. This bites *during authoring* too:
  a child positioned relative to a parent created earlier in the same script reads that parent at
  the origin and lands at double its intended offset.
- The GLB must be optimised with `--compress quantize`, never the default `meshopt`, which a plain
  `GLTFLoader` cannot decode.

## Conventions

- 1 Blender unit = 1 metre. Cart ~2.4 m long.
- Cart space: origin at ground-contact centre, **−Y is forward**, +Z is up. That maps to Three's
  +Z forward and +Y up under `(x, y, z) → (x, z, −y)`.
- **The vehicle's left is +X**, in both spaces: forward × left = up. The cart is US left-hand
  drive, so `steer_wheel`, `steer_column` and the rider are all at +X.
  *Known wart:* the `_l`/`_r` suffixes on `seat_back_*`, `wheel_*`, `rim_*`, `arch_*` and `post_*`
  label −X as "l", which is the vehicle's **right**. They are wrong and are left alone on purpose —
  `cartGraph.test.ts` addresses `wheel_fl`/`rim_fl` by name, so renaming costs a test edit and a
  gate re-baseline for nothing a player can see.
- Object scale stays `(1,1,1)` on anything with children; size lives in the mesh data.
- **Rotations: any rotation now exports exactly (Stage 7).** Three's Euler `XYZ` is the product
  `Rx·Ry·Rz`, while Blender's is `Rz·Ry·Rx`. Verified numerically. So the old component swap
  `(x, y, z) → (x, z, −y)` was exact **only for a rotation about a single axis**; the earlier
  note here, which said "X plus one other" was safe, was wrong. `node()` now keeps the swap for
  single-axis rotations (so every existing export stays byte-identical) and converts anything
  else through the rotation matrix (`_three_euler`, max error 7e-7 over random rotations).
  *The rider:* four limbs in `driver.json` (X plus one other) were first exported by the old
  swap, so the game's pose and the frozen `clubhouse-and-cart.blend` disagreed (up to 0.30 rad on
  one joint). The game's pose was kept: `art/rider_kit.py` now builds the rider from the shipped
  numbers (output `art/rider.blend`), and its export matches the old `driver.json` in every value.
  Only five signed zeros changed. Edit the script, not the frozen file.
- **A graph root carries its own world offset.** `chassis_pan` sits at Three `(0, 0.4, −0.02)`, so
  a coordinate read out of `cart.json` is *local to it* and 0.4 m below where the part actually
  sits. The rider was first authored against those local numbers and came out sitting on the floor.
  Measure off `matrix_world`, and in the tests off `getWorldPosition`.

## The two contracts a re-export can break

**The turret, which the sim owns.** `barrel_pitch` sits at exactly `TURRET_GEOMETRY.pivotHeight`
and `pivotForward`, and `head_slot` at exactly `barrelLength` from it. Those numbers live in
`src/sim/entities/Cart.ts` — the model matches them, never the other way round, because
`computeMuzzle` decides where a shot actually originates. `src/entities/cartGraph.test.ts` fails if
a re-export breaks any of them.

> **`pivotHeight` names `barrel_pitch`, not `turret_pivot`.** It used to name the yaw ring, which
> is the node the turret *rotates* on and not the node the club *pivots* about — and the two were
> 0.26 m apart, so every ball left that far below the club head on screen. Both of the old
> assertions were individually true, which is why two green tests missed it for a whole release.
> The check that catches it now compares `computeMuzzle` against `head_slot` in world space and
> lives in `GolfClub.test.ts`; nothing between the two ends is asserted, on purpose.

**The pedestal is load-bearing, not decoration.** A club swinging in a near-vertical plane crosses
the roof plane at `pivotForward + (pivotHeight − 2.05) · cot(φ)` for a club φ below horizontal, and
clears the canopy's front edge at z = 1.18 only while that is larger. **The club's length does not
appear** — no shorter club buys clearance, only a higher and more forward pivot. 0.55 m of pedestal
and 0.45 m of forward offset is what pays for a 35° follow-through; on the chassis axis the same
follow-through would want a 3.2 m cart.

**The swing rig, which the renderer poses.** `swing_yoke` and `swing_arm` must stay **below**
`barrel_pitch`:

```
turret_pivot          yaw ring on the roof at y 2.05, set from the sim's turretYaw
 ├ turret_pedestal    the 0.55 m post that makes a golf plane possible at all
 ├ housing_pitch      rotation.x = SWING.housingShare x the swing. A SIBLING: see below
 │  └ turret_mantlet
 └ barrel_pitch       THE PIVOT: y 2.60, z 0.45. Loft elevation, set from the club's loftDeg
    └ swing_yoke      rotation.z = the swing-plane tilt, 0.25 rad, authored here and never animated
       └ swing_arm    rotation.x = the swing, driven by GolfClub.setSwing; 0 is address
          ├ shaft
          └ head_slot   THE MUZZLE. Counter-rolls the yoke's tilt so the face is upright at address
             ├ hosel                                   the shaft's bend into the heel
             └ head_driver / head_iron / head_putter   hung off the hosel, not centred on the shaft
```

A yoke rotation about the barrel axis leaves +Z fixed, so **swing angle 0 is a no-op on the
muzzle** — which is the only reason an animation is safe to hang here at all. Bolt the swing above
`barrel_pitch` instead and the loft is applied inside a tilted frame: the barrel elevates sideways,
still measures 1.75 m, and the ball leaves at an angle to where the club points.
`src/entities/GolfClub.test.ts` fails on that.

**`housing_pitch` is a sibling of `barrel_pitch`, and that is the whole of its safety.** The
housing tips back on its trunnion as the club goes up — `swing-sequence-01.jpg` draws it that way
and it is what makes the mechanism legible — but being a sibling means no value of
`SWING.housingShare`, and no bug in it, can reach the muzzle. `cartGraph.test.ts` asserts the
parentage and `GolfClub.test.ts` asserts the consequence by rotating the housing to something
absurd and checking the club head does not move.

**The 0.25 tilt and the 0.65 follow-through are forced by the cart, not chosen.** A perfectly
vertical plane has no room for the shaft's own radius or for the rider, and a longer
follow-through puts the club through the roof. The binding club is the **putter**, not the driver:
it addresses at 3° of loft rather than 13°, so at the same `swing_arm` angle its head is 10°
further below horizontal and it reaches the canopy first. The shaft touches at 0.71 rad; 0.65
leaves 4.7 cm at the closest point of the whole swing. Change any of the four numbers — pivot
height, pivot forward, tilt, follow-through — and re-run `GolfClub.test.ts`, which samples every
charge and every reload value of all three clubs against the canopy and the rider's boxes and is
what measured these. A three-quarter render cannot settle it: the camera looks from the rider's own
side, so a club a metre clear of him still lands on top of him in the picture.

**The heads hang off a hosel at the heel.** From `club-heads-01.jpg`, whose most useful content is
the thing its prompt never asked for: on all three clubs the shaft bends into the head at the heel
rather than meeting it dead centre. Centre-mounted heads with no hosel are most of why the shipped
clubs read as blocks on sticks. `head_slot` is still the muzzle — the head is what moved.

## The rider

`driver_pelvis` is the graph root and every other part is its direct child — a flat hierarchy,
because the rider is a fixed pose rather than something that articulates. He is a **separate
graph** rather than more nodes in `cart.json` for three reasons: `cartGraph.test.ts` asserts the
cart declares *exactly* the eight §2.1 slots; the clubhouse loadout paints in that eight-slot
vocabulary and a rider is not a cart cosmetic; and a separate graph is what lets
`new GolfClub(club, {}, { rider: false })` build a cart without one.

He is posed against the cart's own measurements — seat top, wheel rim, footwell floor, canopy
underside — and none of those are in his file. `src/entities/driverGraph.test.ts` is what keeps the
two agreeing: it reads the cart's boxes and checks he is on the seat, on the floor, under the roof
and holding the wheel. Re-export either graph and run it.

**His joints are derived, not eyeballed.** `driver-mannequin-01.jpg` shows the visible ball joints
§2.2 has always described, and the first rider did without: his limbs were plain capsules butted
end to end. The eleven parts added for them — `driver_neck`, and shoulder / elbow / hand / hip /
knee on both sides — are placed in Blender by reading each limb capsule's own axis endpoints, so a
re-posed arm carries its joints with it instead of leaving them behind. `driverGraph.test.ts`
checks each ball still touches *both* limbs it joins, which is the failure a three-quarter render
will not show you.

**His blue polo stays**, and that is a deviation on purpose: the sheet's wood-toned torso
disappears against the cart's near-white bodywork.

## The props

`export_set` rather than `export`, and that is the whole difference. §4.1 describes one asset with
one root, which is what a cart is; the props are six independent objects that share five material
slots and one authoring session. Forcing them under a common root would mean either a fake container
primitive in the shipped graph or five props inheriting a sixth's transform, so the file carries
`props: { name -> root node }` in place of `root` and `src/entities/propGraphs.ts` slices a §4.1
`PrimitiveGraph` back out per name.

**Each prop's origin is its ground contact.** `src/render/props.ts` places one with
`position.set(x, terrain.heightAt(x, z), z)` and nothing else, so a root authored at its own centre
would bury or float that prop on every hole — the same trap that had the rider sitting on the floor.
`propGraphs.test.ts` asserts it: every prop's world bounding box touches y = 0 from above, and only
the tee marker's spike and the footbridge's abutments are allowed below it.

**They are drawn merged, not built.** `mergeGraph` flattens each into one geometry with baked vertex
colours — one draw call per prop instance instead of one per node, which is the whole of the
`ASSET_PIPELINE.md` §9 argument. It costs per-slot recolouring, so **the cart must keep using
`buildGraph`**: a merged cart would lose the clubhouse loadout. That is a rule, not a preference.

**The flagstick is not here.** It owns a collider and a sim-side felled state, so §2.2's route rule
puts it in procedural TypeScript (`src/entities/Flagstick.ts`) with `PIN_SHAPE` in
`src/sim/entities/Pin.ts` as the one set of numbers the physics and the drawing both read.
