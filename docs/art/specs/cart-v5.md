# Cart v5: detail pass on cart v4

**Status:** approved 19 December 2026 from a review page of Blender renders and a live viewer.
**Route:** primitive graph → `src/entities/graphs/cart.json`, the cart in every mode: Turrets, the
title screen, Target Range, and free drive's Chill and Joyride.
**Source:** `art/cart_v5_kit.py` opens `art/cart-v4.blend`, adds the parts below and saves
`art/cart-v5.blend`. The export goes to `art/exports/cart_v5.json`, which is copied to `cart.json`.

## What must not change (kept)

- Every v4 node, unmoved and unrenamed: 36 nodes.
- `wheel_fl/fr/rl/rr` and their centres. Free drive matches its physics wheels to these, and
  `src/render/cartSuspension.ts` reads the same positions.
- `turret_pivot`, the yaw ring the Range Cannon (`cannon.json`) hangs from.
- The `canopy` slot (team paint) and the seven loadout slots.
- The outside size: mirrors stay inside the tyres' outer faces.

The cart's speed and handling don't change; no physics number reads the graph.

## Added (68 nodes, 104 in all)

| Area | Parts | Slot |
|---|---|---|
| Front | bumper chrome trim, two headlight lenses with bezels, hood badge, number plate with frame | `frame`, `lamp`, `chassis` |
| Rear | tail lights with bezels, rear bumper trim | `tail`, `frame` |
| Cabin | seat piping and tucks, grab bars with stubs, cup holders, steering hub, scorecard on the dash | `seats`, `frame`, `chassis` |
| Body | kick plates on the sills, canopy gutters, two mirrors | `frame`, `canopy` |
| Bag | two straps, a pocket, a head cover with a pom-pom | `club_bag`, `seats` |
| Extras | sand bottle with a cap | `chassis`, `frame` |
| Wheels | a hub and four lug nuts per wheel | `rims` |

**Wheels.** The hubs and lugs are identical under every wheel and centred on its axle, because Turrets
draws all four wheels as instances of the first wheel's merged `tires` and `rims`
(`GolfClub.buildWheels`).

## Slots

The seven v4 slots plus two fixed colours that are in no loadout cosmetic, so they stay out of
`CART_SLOTS`:
- `lamp`, the warm cream lenses;
- `tail`, red.

**No windshield glass.** An opaque pane would hide the rider from the chase camera, and a transparent
one would add a sorted draw per cart. The frame already reads as a windshield.

## Budget, as counted by the game's builder

| | v4 | v5 |
|---|---|---|
| Draws, cart alone | 8 | 10 |
| Draws, riding with cannon and rider | 34 | 36 (`GolfClub.test.ts`) |
| Triangles, cart alone | 2.6k | 6.5k |
