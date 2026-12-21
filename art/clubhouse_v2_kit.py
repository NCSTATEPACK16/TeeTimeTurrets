"""Clubhouse v2: a two-storey clubhouse for free drive and the Turrets arena, for review.

Builds art/clubhouse-v2.blend and exports art/exports/clubhouse_v2.json. Nothing in the game reads
that file directly: `splice_into_set` puts it in place of the `clubhouse` piece of
src/entities/graphs/clubhouse.json (approved 19 Dec 2026), and free drive builds the same piece.

Run headless (bpy 5.2 as a module, or `blender -b`):

    REPO = '/path/to/TeeTimeTurrets'
    exec(open(REPO + '/art/ttt_authoring.py').read(), globals())
    exec(open(REPO + '/art/clubhouse_v2_kit.py').read(), globals())
    build_clubhouse_v2(); export_clubhouse_v2(REPO)
    splice_into_set(REPO)   # into the arena's set; needs no Blender, so it can run on its own

Every position and rotation is in **Three space** (Y up, +Z out of the front door), as in
stage7_kit.py, whose clubhouse this replaces and whose roof maths this reuses.

**Footprint contract.** Everything within 0.5 m of the ground stays inside v1's footprint, x -12..12
and z -7..7.9 (src/sim/clubhouse.ts KIT_FOOTPRINTS), so the arena's colliders, nav graph, pickups
and sight lines still hold. The ramp and the flagpole are the two new things at ground level; both
sit inside that box and get their own colliders when the piece goes in.

**Slots.** v1's six (cb_wall, cb_roof, cb_brick, cb_trim, cb_glass, cb_door), the lamp kit's two
(lamp_metal, lamp_glow), and two new: cb_shutter (pine: shutters, shrubs, the sign) and cb_awning
(sunset orange: the pro shop awnings, the flag). Ten slots, so ten draws for the whole building.
"""
import math

exec(open(REPO + '/art/kit_common.py').read(), globals())


def materials_v2():
    for name, colour, rough, metal in [
        ('cb_wall', 0xE9DDB0, 0.85, 0.0), ('cb_roof', 0x7F9A88, 0.7, 0.05),
        ('cb_brick', 0xA8583A, 0.9, 0.0), ('cb_trim', 0xF3EEDC, 0.7, 0.0),
        ('cb_glass', 0x2E3F52, 0.25, 0.1), ('cb_door', 0x6B4A2E, 0.8, 0.0),
        ('lamp_metal', 0x2F3336, 0.5, 0.6), ('lamp_glow', 0xFFE3A0, 0.4, 0.0),
        ('cb_shutter', 0x2F5D3A, 0.75, 0.0), ('cb_awning', 0xE9772E, 0.7, 0.0),
    ]:
        material(name, hexrgb(colour), rough, metal)


DECK_Y = 0.6            # top of the brick plinth
G_TOP = 4.2             # ground floor wall top
U_BASE = 4.45           # upper storey floor (above the terrace slab)
U_TOP = 7.45            # upper storey eave
# Upper block: x -8..8, z -6.5..2.5 (centre -2.0); the front 1.5 m of the ground floor roof is a terrace.
U_X, U_Z0, U_Z1 = 8.0, -6.5, 2.5
OVER = 0.4
ROOF_X = U_X + OVER
ROOF_Z0, ROOF_Z1 = U_Z0 - OVER, U_Z1 + OVER
ROOF_ZC = (ROOF_Z0 + ROOF_Z1) / 2
RUN = (ROOF_Z1 - ROOF_Z0) / 2
PITCH = 30.0
RISE = RUN * math.tan(math.radians(PITCH))
RIDGE_Y = U_TOP + RISE
SLOPE = math.hypot(RUN, RISE)
RIDGE_HALF = ROOF_X - RUN


def roof_height(z):
    """Height of the main roof's front or back slope over z (inside the eaves)."""
    return U_TOP + (RUN - abs(z - ROOF_ZC)) * math.tan(math.radians(PITCH))


def build_clubhouse_v2():
    materials_v2()
    g = Graph('clubhouse_v2', 'cb_plinth', 'rbox', [24, 1.6, 14, 0.10], 'cb_brick', (0, -0.2, 0))

    # --- ground floor --------------------------------------------------------------------------
    g.add('cb_walls', 'rbox', [20, G_TOP - DECK_Y, 11, 0.08], 'cb_wall', (0, (G_TOP + DECK_Y) / 2, -1.5))
    # Brick wainscot to sill height, just proud of the wall, on all four faces.
    g.add('cb_wains_f', 'box', [20.04, 0.9, 0.06], 'cb_brick', (0, DECK_Y + 0.45, 4.02))
    g.add('cb_wains_b', 'box', [20.04, 0.9, 0.06], 'cb_brick', (0, DECK_Y + 0.45, -7.02))
    g.add('cb_wains_e', 'box', [0.06, 0.9, 11.0], 'cb_brick', (10.02, DECK_Y + 0.45, -1.5))
    g.add('cb_wains_w', 'box', [0.06, 0.9, 11.0], 'cb_brick', (-10.02, DECK_Y + 0.45, -1.5))
    # Terrace slab over the ground floor, a cream band at its edge.
    g.add('cb_slab', 'rbox', [20.5, 0.28, 11.5, 0.06], 'cb_trim', (0, G_TOP + 0.12, -1.5))

    def window(name, x, y, z, face, w=1.5, h=1.7, shutters=True):
        """A cream frame, a dark pane, a cross mullion, a sill and a pair of pine shutters."""
        if face in ('f', 'b'):
            s = 1 if face == 'f' else -1
            g.add(name + '_trim', 'box', [w + 0.2, h + 0.2, 0.06], 'cb_trim', (x, y, z + s * 0.03))
            g.add(name, 'box', [w, h, 0.06], 'cb_glass', (x, y, z + s * 0.05))
            g.add(name + '_mv', 'box', [0.07, h, 0.04], 'cb_trim', (x, y, z + s * 0.09))
            g.add(name + '_mh', 'box', [w, 0.07, 0.04], 'cb_trim', (x, y + h * 0.12, z + s * 0.09))
            g.add(name + '_sill', 'box', [w + 0.4, 0.08, 0.2], 'cb_trim', (x, y - h / 2 - 0.12, z + s * 0.1))
            if shutters:
                for k in (-1, 1):
                    g.add('%s_sh%d' % (name, (k + 1) // 2), 'box', [w * 0.5, h + 0.1, 0.05], 'cb_shutter',
                          (x + k * (w * 0.75 + 0.16), y, z + s * 0.05))
        else:
            s = 1 if face == 'e' else -1
            g.add(name + '_trim', 'box', [0.06, h + 0.2, w + 0.2], 'cb_trim', (x + s * 0.03, y, z))
            g.add(name, 'box', [0.06, h, w], 'cb_glass', (x + s * 0.05, y, z))
            g.add(name + '_mv', 'box', [0.04, h, 0.07], 'cb_trim', (x + s * 0.09, y, z))
            g.add(name + '_mh', 'box', [0.04, 0.07, w], 'cb_trim', (x + s * 0.09, y + h * 0.12, z))
            g.add(name + '_sill', 'box', [0.2, 0.08, w + 0.4], 'cb_trim', (x + s * 0.1, y - h / 2 - 0.12, z))
            if shutters:
                for k in (-1, 1):
                    g.add('%s_sh%d' % (name, (k + 1) // 2), 'box', [0.05, h + 0.1, w * 0.5], 'cb_shutter',
                          (x + s * 0.05, y, z + k * (w * 0.75 + 0.16)))

    gy = DECK_Y + 1.75
    # Front: the dining room's two windows left of the door, the pro shop's two under awnings right.
    for i, x in enumerate((-7.4, -4.2)):
        window('cb_win_f%d' % i, x, gy, 4.0, 'f')
    for i, x in enumerate((4.2, 7.4)):
        window('cb_win_p%d' % i, x, gy, 4.0, 'f', shutters=False)
    for i, x in enumerate((-6.5, -2.2, 2.2, 6.5)):
        window('cb_win_b%d' % i, x, gy, -7.0, 'b')
    for i, z in enumerate((-4.6, 0.8)):
        window('cb_win_e%d' % i, 10.0, gy, z, 'e')
        window('cb_win_w%d' % i, -10.0, gy, z, 'w')

    # Pro shop awnings: a sloped orange canopy over each window with a scalloped valance, under the
    # porch roof (whose underside is about 3.5 m at the wall).
    for i, x in enumerate((4.2, 7.4)):
        g.add('cb_awn%d' % i, 'box', [2.3, 0.05, 0.8], 'cb_awning', (x, 3.12, 4.4), rot=(28, 0, 0))
        for j in range(5):
            g.add('cb_awn%d_sc%d' % (i, j), 'cylinder', [0.22, 0.22, 0.04, 10], 'cb_awning',
                  (x - 0.92 + j * 0.46, 2.88, 4.76), rot=(90, 0, 0))

    # Double doors under the gable portico.
    g.add('cb_door_trim', 'box', [2.2, 2.85, 0.06], 'cb_trim', (0, DECK_Y + 1.45, 4.03))
    g.add('cb_door', 'box', [2.0, 2.65, 0.06], 'cb_door', (0, DECK_Y + 1.35, 4.05))
    g.add('cb_door_split', 'box', [0.06, 2.65, 0.04], 'cb_trim', (0, DECK_Y + 1.35, 4.09))
    for s, n in ((1, 'r'), (-1, 'l')):
        g.add('cb_door_pane_' + n, 'box', [0.6, 1.1, 0.03], 'cb_glass', (s * 0.5, DECK_Y + 1.85, 4.09))
        g.add('cb_door_knob_' + n, 'sphere', [0.045, 8, 6], 'lamp_glow', (s * 0.14, DECK_Y + 1.2, 4.12))

    # --- wraparound porch (v1's verandah, turned columns and railings) -------------------------
    vp = 8.88
    g.add('cb_ver_roof_f', 'box', [24.4, 0.1, 3.24], 'cb_roof', (0, 3.35, 5.6), rot=(vp, 0, 0))
    g.add('cb_ver_roof_e', 'box', [2.24, 0.1, 11.2], 'cb_roof', (11.1, 3.35, -1.6), rot=(0, 0, -vp))
    g.add('cb_ver_roof_w', 'box', [2.24, 0.1, 11.2], 'cb_roof', (-11.1, 3.35, -1.6), rot=(0, 0, vp))
    fall = math.sin(D(vp))
    front_edge_y = 3.35 - 1.62 * fall
    front_edge_z = 5.6 + 1.62 * math.cos(D(vp))
    g.add('cb_fascia_vf', 'rbox', [24.4, 0.24, 0.08, 0.03], 'cb_trim', (0, front_edge_y - 0.08, front_edge_z - 0.04))
    for n, s in (('ve', 1), ('vw', -1)):
        g.add('cb_fascia_' + n, 'rbox', [0.08, 0.24, 11.2, 0.03], 'cb_trim',
              (s * (11.1 + 1.12 * math.cos(D(vp)) - 0.04), 3.35 - 1.12 * fall - 0.08, -1.6))
    # The portico: a cream gable over the steps, standing proud of the porch roof.
    gab = [0.3, -2.2, 0, 2.2, 0, 0, 1.25]
    g.add('cb_gable', 'prism', gab, 'cb_trim', (0, front_edge_y - 0.05, front_edge_z - 0.1))
    g.add('cb_gable_roof_l', 'box', [2.6, 0.08, 0.7], 'cb_roof', (-1.05, front_edge_y + 0.62, front_edge_z - 0.2),
          rot=(0, 0, 29.6))
    g.add('cb_gable_roof_r', 'box', [2.6, 0.08, 0.7], 'cb_roof', (1.05, front_edge_y + 0.62, front_edge_z - 0.2),
          rot=(0, 0, -29.6))
    # The club's sign in the gable: a pine board in a cream frame with an orange pennant.
    g.add('cb_sign_frame', 'rbox', [2.3, 0.62, 0.06, 0.02], 'cb_trim', (0, front_edge_y + 0.4, front_edge_z + 0.07))
    g.add('cb_sign', 'box', [2.1, 0.46, 0.05], 'cb_shutter', (0, front_edge_y + 0.4, front_edge_z + 0.1))
    g.add('cb_sign_flag', 'prism', [0.03, 0, 0, 0.32, 0.1, 0, 0.2], 'cb_awning', (0.5, front_edge_y + 0.3, front_edge_z + 0.14))
    g.add('cb_sign_pin', 'box', [0.025, 0.3, 0.02], 'lamp_glow', (0.5, front_edge_y + 0.36, front_edge_z + 0.14))
    for k, x in enumerate((-0.75, -0.45, -0.15, 0.15)):
        # Gold "lettering": a row of bars that reads as a name at game distance.
        g.add('cb_sign_txt%d' % k, 'box', [0.24, 0.12, 0.02], 'lamp_glow', (x, front_edge_y + 0.42, front_edge_z + 0.14))

    posts = [(x, 6.85) for x in (-11.85, -7.2, -2.4, 2.4, 7.2, 11.85)]
    posts += [(x, z) for x in (-11.85, 11.85) for z in (-6.85, -3.3, 0.3, 3.6)]
    for i, (x, z) in enumerate(posts):
        # A turned column: plinth block, a tapered shaft, a collar and a square capital.
        g.add('cb_post%02d_base' % i, 'box', [0.34, 0.3, 0.34], 'cb_trim', (x, DECK_Y + 0.15, z))
        g.add('cb_post%02d' % i, 'cylinder', [0.1, 0.13, 2.2, 10], 'cb_trim', (x, DECK_Y + 1.4, z))
        g.add('cb_post%02d_ring' % i, 'torus', [0.12, 0.03, 5, 10], 'cb_trim', (x, DECK_Y + 0.55, z), rot=(90, 0, 0))
        g.add('cb_post%02d_cap' % i, 'box', [0.3, 0.14, 0.3], 'cb_trim', (x, DECK_Y + 2.55, z))

    def railing(name, x0, z0, x1, z1):
        """A top rail, a bottom rail and balusters every 0.42 m between two points on the deck."""
        length = math.hypot(x1 - x0, z1 - z0)
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
        along_x = abs(x1 - x0) >= abs(z1 - z0)
        dims = [length, 0.07, 0.09] if along_x else [0.09, 0.07, length]
        g.add(name + '_top', 'box', dims, 'cb_trim', (cx, DECK_Y + 0.92, cz))
        g.add(name + '_bot', 'box', dims, 'cb_trim', (cx, DECK_Y + 0.12, cz))
        n = max(1, int(length / 0.42))
        for j in range(1, n):
            t = j / n
            g.add('%s_b%02d' % (name, j), 'box', [0.05, 0.76, 0.05], 'cb_trim',
                  (x0 + (x1 - x0) * t, DECK_Y + 0.52, z0 + (z1 - z0) * t))

    # Front railing in three runs: left of the steps, between steps and ramp, and none over the ramp.
    railing('cb_rail_fl', -11.85, 6.85, -1.65, 6.85)
    railing('cb_rail_fm', 1.65, 6.85, 3.6, 6.85)
    for side, s in (('e', 1), ('w', -1)):
        railing('cb_rail_' + side, s * 11.85, -6.85, s * 11.85, 6.85)

    # Steps (v1's) and a ramp down the front right at 1:12, with a handrail.
    for i in range(3):
        g.add('cb_step%d' % i, 'rbox', [3.0, 0.2 * (3 - i), 0.3, 0.04], 'cb_trim', (0, 0.1 * (3 - i), 7.15 + 0.3 * i))
    ramp_len = 7.2
    ramp_deg = math.degrees(math.atan2(DECK_Y, ramp_len))
    g.add('cb_ramp', 'box', [ramp_len, 0.12, 0.85], 'cb_trim', (3.8 + ramp_len / 2, DECK_Y / 2 - 0.04, 7.45),
          rot=(0, 0, -ramp_deg))
    g.add('cb_ramp_rail', 'cylinder', [0.03, 0.03, ramp_len, 6], 'lamp_metal',
          (3.8 + ramp_len / 2, DECK_Y / 2 + 0.85, 7.82), rot=(0, 0, 90 - ramp_deg))
    for j in range(4):
        t = (j + 0.5) / 4
        g.add('cb_ramp_post%d' % j, 'cylinder', [0.025, 0.025, 0.85, 6], 'lamp_metal',
              (3.8 + ramp_len * t, DECK_Y * (1 - t) + 0.42, 7.82))

    # Porch benches, slatted, either side of the door.
    for n, x in (('l', -2.9), ('r', 2.9)):
        for k in range(3):
            g.add('cb_bench_%s_seat%d' % (n, k), 'box', [1.6, 0.04, 0.1], 'cb_door', (x, DECK_Y + 0.45, 4.55 + k * 0.13))
        for k in range(2):
            g.add('cb_bench_%s_back%d' % (n, k), 'box', [1.6, 0.1, 0.04], 'cb_door', (x, DECK_Y + 0.65 + k * 0.17, 4.42),
                  rot=(-10, 0, 0))
        for k in (-1, 1):
            g.add('cb_bench_%s_leg%d' % (n, (k + 1) // 2), 'box', [0.06, 0.45, 0.42], 'lamp_metal',
                  (x + k * 0.7, DECK_Y + 0.22, 4.65))

    # Planters by the steps: brick boxes on the deck, pine shrubs, gold flowers.
    for n, x in (('l', -2.1), ('r', 2.1)):
        g.add('cb_planter_' + n, 'rbox', [0.7, 0.55, 0.7, 0.05], 'cb_brick', (x, DECK_Y + 0.27, 6.35))
        g.add('cb_shrub_' + n, 'sphere', [0.42, 10, 8], 'cb_shutter', (x, DECK_Y + 0.82, 6.35))
        for k, (dx, dz) in enumerate(((0.22, 0.25), (-0.25, 0.18), (0.05, -0.3), (-0.12, 0.32))):
            g.add('cb_flower_%s%d' % (n, k), 'sphere', [0.07, 6, 4], 'lamp_glow', (x + dx, DECK_Y + 1.0, 6.35 + dz))

    # String lights along the porch's front fascia: bulbs sagging between the posts.
    fx = [-11.85, -7.2, -2.4, 2.4, 7.2, 11.85]
    for a in range(len(fx) - 1):
        x0, x1 = fx[a], fx[a + 1]
        for j in range(1, 7):
            t = j / 7
            sag = 0.32 * 4 * t * (1 - t)
            g.add('cb_bulb%d_%d' % (a, j), 'sphere', [0.07, 6, 4], 'lamp_glow',
                  (x0 + (x1 - x0) * t, front_edge_y - 0.32 - sag, front_edge_z - 0.12))

    # --- upper storey ---------------------------------------------------------------------------
    uzc = (U_Z0 + U_Z1) / 2
    g.add('cb_upper', 'rbox', [2 * U_X, U_TOP - U_BASE, U_Z1 - U_Z0, 0.08], 'cb_wall', (0, (U_TOP + U_BASE) / 2, uzc))
    g.add('cb_upper_band', 'box', [2 * U_X + 0.08, 0.18, U_Z1 - U_Z0 + 0.08], 'cb_trim', (0, U_BASE + 0.1, uzc))
    uy = U_BASE + 1.6
    for i, x in enumerate((-5.6, -2.0, 2.0, 5.6)):
        window('cb_uwin_f%d' % i, x, uy, U_Z1, 'f', w=1.3, h=1.5)
    for i, x in enumerate((-4.0, 0.0, 4.0)):
        window('cb_uwin_b%d' % i, x, uy, U_Z0, 'b', w=1.3, h=1.5)
    for i, z in enumerate((-4.4, 0.4)):
        window('cb_uwin_e%d' % i, U_X, uy, z, 'e', w=1.3, h=1.5)
        window('cb_uwin_w%d' % i, -U_X, uy, z, 'w', w=1.3, h=1.5)
    # French doors onto the terrace, centre front.
    g.add('cb_udoor_trim', 'box', [1.9, 2.5, 0.06], 'cb_trim', (0, U_BASE + 1.35, U_Z1 + 0.03))
    g.add('cb_udoor', 'box', [1.7, 2.3, 0.06], 'cb_glass', (0, U_BASE + 1.25, U_Z1 + 0.05))
    g.add('cb_udoor_split', 'box', [0.06, 2.3, 0.04], 'cb_trim', (0, U_BASE + 1.25, U_Z1 + 0.09))

    # Terrace balustrade round the ground floor's roof, posts at the corners.
    ty = G_TOP + 0.26

    def balustrade(name, x0, z0, x1, z1):
        length = math.hypot(x1 - x0, z1 - z0)
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
        along_x = abs(x1 - x0) >= abs(z1 - z0)
        dims = [length, 0.08, 0.12] if along_x else [0.12, 0.08, length]
        g.add(name + '_top', 'box', dims, 'cb_trim', (cx, ty + 0.9, cz))
        n = max(1, int(length / 0.38))
        for j in range(1, n):
            t = j / n
            g.add('%s_b%02d' % (name, j), 'cylinder', [0.035, 0.05, 0.86, 6], 'cb_trim',
                  (x0 + (x1 - x0) * t, ty + 0.45, z0 + (z1 - z0) * t))

    edge = 0.15
    balustrade('cb_bal_f', -10 + edge, 4 - edge, 10 - edge, 4 - edge)
    for side, s in (('e', 1), ('w', -1)):
        balustrade('cb_bal_' + side, s * (10 - edge), -7 + edge, s * (10 - edge), 4 - edge)
    for i, (x, z) in enumerate(((-10 + edge, 4 - edge), (10 - edge, 4 - edge), (-10 + edge, -7 + edge), (10 - edge, -7 + edge))):
        g.add('cb_bal_post%d' % i, 'box', [0.24, 1.05, 0.24], 'cb_trim', (x, ty + 0.5, z))
        g.add('cb_bal_lamp%d' % i, 'sphere', [0.12, 8, 6], 'lamp_glow', (x, ty + 1.15, z))

    # --- main hip roof (stage7's construction on the upper block) -------------------------------
    t = 0.12
    trap = [t, -ROOF_X, 0, ROOF_X, 0, RIDGE_HALF, SLOPE, -RIDGE_HALF, SLOPE]
    g.add('cb_roof_f', 'prism', trap, 'cb_roof', (0, U_TOP, ROOF_Z1), rot=(-(90 - PITCH), 0, 0))
    g.add('cb_roof_b', 'prism', trap, 'cb_roof', (0, U_TOP, ROOF_Z0), rot=(90 - PITCH, 0, 0))
    hip = [t, 0, -RUN, 0, RUN, SLOPE, 0]
    g.add('cb_roof_e', 'prism', hip, 'cb_roof', (ROOF_X, U_TOP, ROOF_ZC), rot=(90, 180 - PITCH, 0))
    g.add('cb_roof_w', 'prism', hip, 'cb_roof', (-ROOF_X, U_TOP, ROOF_ZC), rot=(90, PITCH, 0))
    g.add('cb_soffit', 'box', [2 * ROOF_X, 0.05, ROOF_Z1 - ROOF_Z0], 'cb_trim', (0, U_TOP, ROOF_ZC))
    fy = U_TOP - 0.08
    for n, z in (('f', ROOF_Z1 - 0.04), ('b', ROOF_Z0 + 0.04)):
        g.add('cb_fascia_' + n, 'rbox', [2 * ROOF_X, 0.24, 0.08, 0.03], 'cb_trim', (0, fy, z))
    for n, s in (('e', 1), ('w', -1)):
        g.add('cb_fascia_' + n, 'rbox', [0.08, 0.24, ROOF_Z1 - ROOF_Z0 - 0.16, 0.03], 'cb_trim',
              (s * (ROOF_X - 0.04), fy, ROOF_ZC))
    g.add('cb_ridge_cap', 'rbox', [2 * RIDGE_HALF + 0.3, 0.18, 0.3, 0.06], 'cb_roof', (0, RIDGE_Y + 0.06, ROOF_ZC))
    hip_len = math.sqrt(2 * RUN * RUN + RISE * RISE)
    beta = math.degrees(math.asin(RUN / hip_len))
    alpha = math.degrees(math.asin(RISE / hip_len / math.cos(D(beta))))
    for n, sx, sz in (('fe', 1, 1), ('fw', -1, 1), ('be', 1, -1), ('bw', -1, -1)):
        k = 0.2 / hip_len
        cx = sx * (ROOF_X + RIDGE_HALF) / 2 - sx * RUN * k
        cy = (U_TOP + RIDGE_Y) / 2 + 0.08 + RISE * k
        cz = ((ROOF_Z1 if sz > 0 else ROOF_Z0) + ROOF_ZC) / 2 - sz * RUN * k
        g.add('cb_hip_cap_' + n, 'rbox', [0.3, 0.18, hip_len - 0.4, 0.06], 'cb_roof', (cx, cy, cz),
              rot=(sz * alpha, sx * sz * beta, 0))

    # Two dormers on the front slope: a wall box, a window, and a little gable roof.
    for i, x in enumerate((-4.2, 4.2)):
        z_face = ROOF_Z1 - 1.5
        base = roof_height(z_face) - 0.35
        g.add('cb_dormer%d' % i, 'box', [1.6, 1.4, 1.8], 'cb_wall', (x, base + 0.7, z_face - 0.9))
        g.add('cb_dormer%d_win' % i, 'box', [0.9, 0.85, 0.06], 'cb_glass', (x, base + 0.75, z_face + 0.02))
        g.add('cb_dormer%d_trim' % i, 'box', [1.1, 1.05, 0.04], 'cb_trim', (x, base + 0.75, z_face - 0.0))
        g.add('cb_dormer%d_mull' % i, 'box', [0.06, 0.85, 0.04], 'cb_trim', (x, base + 0.75, z_face + 0.06))
        g.add('cb_dormer%d_gable' % i, 'prism', [0.08, -0.95, 0, 0.95, 0, 0, 0.6], 'cb_trim', (x, base + 1.4, z_face + 0.04))
        for s in (-1, 1):
            g.add('cb_dormer%d_roof%d' % (i, (s + 1) // 2), 'box', [1.15, 0.07, 2.2], 'cb_roof',
                  (x + s * 0.47, base + 1.72, z_face - 0.95), rot=(0, 0, -s * 32))

    # Chimney, rear right, through the back slope; a cupola with louvres and a weather vane.
    g.add('cb_chimney', 'rbox', [1.1, 3.8, 1.1, 0.05], 'cb_brick', (5.2, U_TOP + 1.6, -4.3))
    g.add('cb_chimney_cap', 'rbox', [1.35, 0.16, 1.35, 0.05], 'cb_brick', (5.2, U_TOP + 3.58, -4.3))
    g.add('cb_chimney_pot', 'cylinder', [0.16, 0.18, 0.4, 8], 'cb_brick', (5.2, U_TOP + 3.86, -4.3))
    g.add('cb_cupola', 'rbox', [1.7, 1.2, 1.7, 0.06], 'cb_trim', (0, RIDGE_Y + 0.4, ROOF_ZC))
    for n, sgn, along_z in (('f', 1, True), ('b', -1, True), ('e', 1, False), ('w', -1, False)):
        if along_z:
            g.add('cb_louvre_back_' + n, 'box', [1.2, 0.6, 0.02], 'cb_glass', (0, RIDGE_Y + 0.45, ROOF_ZC + sgn * 0.86))
        else:
            g.add('cb_louvre_back_' + n, 'box', [0.02, 0.6, 1.2], 'cb_glass', (sgn * 0.86, RIDGE_Y + 0.45, ROOF_ZC))
        for j, dy in enumerate((0.25, 0.4, 0.55, 0.7)):
            if along_z:
                g.add('cb_louvre_%s%d' % (n, j), 'box', [1.2, 0.05, 0.08], 'cb_trim', (0, RIDGE_Y + dy, ROOF_ZC + sgn * 0.88))
            else:
                g.add('cb_louvre_%s%d' % (n, j), 'box', [0.08, 0.05, 1.2], 'cb_trim', (sgn * 0.88, RIDGE_Y + dy, ROOF_ZC))
    g.add('cb_cupola_roof', 'cone', [1.3, 0.9, 4], 'cb_roof', (0, RIDGE_Y + 1.45, ROOF_ZC), rot=(0, 45, 0))
    g.add('cb_vane_rod', 'cylinder', [0.025, 0.025, 1.3, 6], 'lamp_metal', (0, RIDGE_Y + 2.4, ROOF_ZC))
    g.add('cb_vane_ball', 'sphere', [0.08, 8, 6], 'lamp_glow', (0, RIDGE_Y + 1.98, ROOF_ZC))
    g.add('cb_vane_arrow', 'box', [0.9, 0.04, 0.04], 'lamp_metal', (0, RIDGE_Y + 2.75, ROOF_ZC))
    g.add('cb_vane_tail', 'prism', [0.03, 0, -0.14, 0.26, 0, 0, 0.14], 'lamp_metal', (-0.52, RIDGE_Y + 2.75, ROOF_ZC))
    g.add('cb_vane_head', 'cone', [0.07, 0.2, 4], 'lamp_metal', (0.52, RIDGE_Y + 2.75, ROOF_ZC), rot=(0, 0, -90))
    # Golfer-on-the-vane: a little iron and ball at the arrow's centre.
    g.add('cb_vane_club', 'box', [0.03, 0.35, 0.03], 'lamp_metal', (0.1, RIDGE_Y + 2.95, ROOF_ZC), rot=(0, 0, 25))
    g.add('cb_vane_golfball', 'sphere', [0.05, 8, 6], 'cb_trim', (0.3, RIDGE_Y + 2.82, ROOF_ZC))

    # --- the yard: bag drop rack and flagpole, inside the footprint ------------------------------
    for k in (-1, 1):
        g.add('cb_rack_post%d' % ((k + 1) // 2), 'cylinder', [0.035, 0.035, 1.0, 6], 'lamp_metal',
              (-6.0 + k * 1.1, 0.5, 7.55))
    g.add('cb_rack_rail', 'cylinder', [0.03, 0.03, 2.4, 6], 'lamp_metal', (-6.0, 0.95, 7.55), rot=(0, 0, 90))
    g.add('cb_rack_rail_lo', 'cylinder', [0.03, 0.03, 2.4, 6], 'lamp_metal', (-6.0, 0.25, 7.55), rot=(0, 0, 90))
    for k, (x, slot) in enumerate(((-6.75, 'cb_shutter'), (-6.0, 'cb_awning'), (-5.25, 'cb_door'))):
        g.add('cb_bag%d' % k, 'cylinder', [0.15, 0.17, 0.85, 10], slot, (x, 0.5, 7.4), rot=(-12, 0, 0))
        g.add('cb_bag%d_top' % k, 'torus', [0.15, 0.03, 5, 12], 'cb_trim', (x, 0.93, 7.31), rot=(78, 0, 0))
        for j, dx in enumerate((-0.05, 0.05)):
            g.add('cb_bag%d_club%d' % (k, j), 'cylinder', [0.03, 0.04, 0.22, 6], 'lamp_metal',
                  (x + dx, 1.05, 7.29), rot=(-12, 0, 0))
    g.add('cb_flagpole_base', 'cylinder', [0.18, 0.22, 0.3, 10], 'cb_trim', (-11.55, 0.15, 7.6))
    g.add('cb_flagpole', 'cylinder', [0.05, 0.07, 9.0, 8], 'lamp_metal', (-11.55, 4.65, 7.6))
    g.add('cb_flagpole_ball', 'sphere', [0.11, 8, 6], 'lamp_glow', (-11.55, 9.2, 7.6))
    g.add('cb_flag', 'box', [1.6, 1.0, 0.03], 'cb_awning', (-10.7, 8.5, 7.6))
    g.add('cb_flag_stripe', 'box', [1.6, 0.18, 0.035], 'cb_trim', (-10.7, 8.5, 7.6))
    return g


def export_clubhouse_v2(repo):
    import bpy
    import os
    bpy.context.view_layer.update()
    os.makedirs(repo + '/art/exports', exist_ok=True)
    export('cb_plinth', repo + '/art/exports/clubhouse_v2.json', graph_name='clubhouse')


def splice_into_set(repo):
    """Puts v2 into the arena's clubhouse set, `src/entities/graphs/clubhouse.json`, in place of v1.

    The set is written by `stage7_kit.export_all` from `clubhouse-exterior.blend`, which still holds
    v1; v2 lives in its own file (`clubhouse-v2.blend`). This replaces the `clubhouse` prop with v2's
    root and adds v2's slots, leaving the other props as they are. Pure JSON, no Blender: run it
    after any re-export of the set, or the arena goes back to v1.
    """
    import json
    set_path = repo + '/src/entities/graphs/clubhouse.json'
    with open(set_path) as f:
        kit = json.load(f)
    with open(repo + '/art/exports/clubhouse_v2.json') as f:
        v2 = json.load(f)
    kit['props']['clubhouse'] = v2['root']
    for name, spec in v2['slots'].items():
        if name in kit['slots'] and kit['slots'][name] != spec:
            raise ValueError('slot %s differs between the set and v2' % name)
        kit['slots'][name] = spec
    kit['slots'] = dict(sorted(kit['slots'].items()))
    with open(set_path, 'w') as f:
        json.dump(kit, f, indent=2)
        f.write('\n')

