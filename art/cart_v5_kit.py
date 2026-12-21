"""Cart v5: cart v4 with a detail pass, for review.

Opens art/cart-v4.blend, adds the parts below as children of the existing nodes, and exports
art/exports/cart_v5.json. Approved 19 Dec 2026: that file is copied to src/entities/graphs/cart.json,
the cart in every mode (Turrets, Target Range, Chill, Joyride). docs/art/specs/cart-v5.md.

    REPO = '/path/to/TeeTimeTurrets'
    bpy.ops.wm.open_mainfile(filepath=REPO + '/art/cart-v4.blend')
    exec(open(REPO + '/art/ttt_authoring.py').read(), globals())
    exec(open(REPO + '/art/cart_v5_kit.py').read(), globals())
    add_detail(); export_cart_v5(REPO)
    # then: cp art/exports/cart_v5.json src/entities/graphs/cart.json

**Contract kept.** Nothing in v4 moves or is renamed: the wheel nodes and their centres, the
`turret_pivot` the cannon hangs from, the `canopy` slot the team paint writes, and the outside
size (mirrors stay inside the tyres' outer faces). So the physics mounts, free drive's wheel
matching and the cannon mount need no change.

**Wheels.** Hubs and lug nuts are in the `rims` slot and children of each wheel, because Turrets
draws all four wheels from the first wheel's merged `tires` and `rims` (GolfClub.buildWheels).

**Slots.** v4's seven plus two: `lamp` (warm cream lenses) and `tail` (red). No windshield glass:
an opaque pane hides the rider from the chase camera, and a transparent one is a sorted draw per
cart; the frame already reads as a windshield.

Positions are Three space (Y up, +Z forward), converted with kit_common's B() and R().
"""
import math

exec(open(REPO + '/art/kit_common.py').read(), globals())


def _add(name, kind, params, slot, parent, pos, rot=(0, 0, 0)):
    """A child of `parent`, placed in the parent's own frame (Three axes, degrees)."""
    import bpy
    par = bpy.data.objects[parent]
    obj = make(name, kind, params, slot, par.users_collection[0], parent=par, loc=B(pos), rot=R(*rot))
    return obj


def add_detail():
    import bpy
    material('lamp', hexrgb(0xFFF1C4), 0.3, 0.0)
    material('tail', hexrgb(0xC8322B), 0.35, 0.0)
    root = 'chassis_pan'
    # Every position below is in chassis_pan's own frame, the frame cart.json's child positions are
    # written in (the pan itself stands at y 0.4).
    def at(x, y, z):
        return (x, y, z)

    # --- chrome and lights -----------------------------------------------------------------------
    for n, z, y in (('f', 1.275, 0.06), ('r', -1.215, 0.10)):
        _add('trim_bumper_' + n, 'rbox', [1.2, 0.035, 0.03, 0.012], 'rims', root, at(0, y, z))
    for n, x in (('l', 0.38), ('r', -0.38)):
        _add('head_lens_' + n, 'cylinder', [0.045, 0.045, 0.02, 12], 'lamp', root, at(x, 0.3, 1.19), rot=(90, 0, 0))
        _add('head_bezel_' + n, 'torus', [0.05, 0.01, 5, 12], 'rims', root, at(x, 0.3, 1.195))
        _add('tail_light_' + n, 'rbox', [0.14, 0.07, 0.03, 0.012], 'tail', root, at(x * 1.1, 0.4, -1.215))
        _add('tail_bezel_' + n, 'rbox', [0.16, 0.09, 0.02, 0.008], 'rims', root, at(x * 1.1, 0.4, -1.205))
    _add('hood_badge', 'torus', [0.045, 0.012, 5, 12], 'rims', root, at(0, 0.36, 1.165))
    _add('hood_badge_core', 'cylinder', [0.04, 0.04, 0.015, 12], 'canopy', root, at(0, 0.36, 1.166), rot=(90, 0, 0))
    _add('plate', 'rbox', [0.28, 0.13, 0.02, 0.008], 'chassis', root, at(0, 0.21, -1.215))
    _add('plate_frame', 'rbox', [0.31, 0.16, 0.015, 0.007], 'rims', root, at(0, 0.21, -1.21))

    # --- seats -----------------------------------------------------------------------------------
    _add('seat_piping_front', 'box', [1.13, 0.026, 0.026], 'chassis', root, at(0, 0.65, -0.05))
    for n, x in (('l', -0.29), ('r', 0.29)):
        _add('seat_piping_top_' + n, 'box', [0.5, 0.026, 0.026], 'chassis', root, at(x, 1.11, -0.6))
        for j, y in enumerate((0.78, 0.93)):
            _add('seat_tuck_%s%d' % (n, j), 'box', [0.46, 0.012, 0.01], 'frame', root, at(x, y, -0.526))
    # Grab handles: a chrome hoop on the outside of each rear post.
    for n, x in (('l', -0.6), ('r', 0.6)):
        s = 1 if x > 0 else -1
        _add('grab_bar_' + n, 'cylinder', [0.016, 0.016, 0.32, 6], 'rims', root, at(x + s * 0.08, 1.0, -0.66))
        for j, y in enumerate((0.85, 1.15)):
            _add('grab_stub_%s%d' % (n, j), 'cylinder', [0.014, 0.014, 0.08, 6], 'rims', root,
                 at(x + s * 0.04, y, -0.66), rot=(0, 0, 90))

    # --- dash and wheel --------------------------------------------------------------------------
    for k, x in enumerate((-0.32, -0.12)):
        _add('cup_holder%d' % k, 'cylinder', [0.045, 0.04, 0.03, 10], 'frame', root, at(x, 0.685, 0.3))
    _add('steer_hub', 'sphere', [0.045, 10, 8], 'canopy', 'steer_wheel', (0, 0, 0))
    _add('scorecard', 'rbox', [0.22, 0.012, 0.15, 0.005], 'chassis', root, at(0.05, 0.69, 0.33), rot=(-25, 0, 0))

    # --- body and roof ---------------------------------------------------------------------------
    for n, x in (('l', -0.6), ('r', 0.6)):
        _add('kick_plate_' + n, 'rbox', [0.1, 0.025, 0.9, 0.01], 'rims', root, at(x, 0.145, 0.02))
    for n, z in (('f', 1.2), ('r', -0.72)):
        _add('gutter_' + n, 'rbox', [1.5, 0.035, 0.04, 0.012], 'frame', root, at(0, 1.655, z))
    # Mirrors on the front posts, inside the tyres' outer faces (|x| <= 0.8).
    for n, x in (('l', -0.6), ('r', 0.6)):
        s = 1 if x > 0 else -1
        _add('mirror_arm_' + n, 'cylinder', [0.012, 0.012, 0.14, 6], 'frame', root,
             at(x + s * 0.07, 1.22, 0.84), rot=(0, 0, 90))
        _add('mirror_' + n, 'rbox', [0.05, 0.1, 0.14, 0.02], 'frame', root, at(x + s * 0.15, 1.22, 0.84))
        _add('mirror_glass_' + n, 'box', [0.012, 0.08, 0.11], 'rims', root, at(x + s * 0.125, 1.22, 0.84))

    # --- bag: straps, a head cover, a sand bottle on the deck ------------------------------------
    for j, y in enumerate((-0.18, 0.14)):
        _add('bag_strap%d' % j, 'torus', [0.19 + 0.005 * j, 0.014, 5, 16], 'seats', 'bag', (0, y, 0), rot=(90, 0, 0))
    _add('bag_pocket', 'rbox', [0.12, 0.3, 0.06, 0.02], 'seats', 'bag', (0, -0.05, -0.19))
    _add('bag_cover', 'capsule', [0.04, 0.07, 4, 8], 'canopy', 'bag_club_a', (0, 0.2, 0))
    _add('bag_cover_pom', 'sphere', [0.03, 8, 6], 'chassis', 'bag_club_a', (0, 0.3, 0))
    _add('sand_bottle', 'cylinder', [0.05, 0.05, 0.2, 10], 'seats', root, at(-0.42, 0.61, -1.05))
    _add('sand_cap', 'cylinder', [0.035, 0.035, 0.05, 10], 'club_bag', root, at(-0.42, 0.735, -1.05))

    # --- wheels: a hub and four lug nuts each, in `rims` ------------------------------------------
    # A tyre's axle is its local Y; hub and nuts span both faces so every wheel shares one shape.
    for w in ('wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'):
        _add(w + '_hub', 'cylinder', [0.075, 0.075, 0.27, 12], 'rims', w, (0, 0, 0))
        for k in range(4):
            a = math.radians(45 + 90 * k)
            _add('%s_lug%d' % (w, k), 'cylinder', [0.014, 0.014, 0.275, 6], 'rims', w,
                 (0.115 * math.cos(a), 0, 0.115 * math.sin(a)))
    bpy.context.view_layer.update()


def export_cart_v5(repo):
    import os
    os.makedirs(repo + '/art/exports', exist_ok=True)
    export('chassis_pan', repo + '/art/exports/cart_v5.json', graph_name='cart')
