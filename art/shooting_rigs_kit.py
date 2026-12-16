"""Shooting rigs: the two candidate turrets for the shooting redesign, as primitive graphs.

Spec: docs/superpowers/specs/2026-12-14-shooting-rigs-design.md. Both rigs were built to replace
the club-as-barrel turret that hung off `turret_pivot`. The user picked the **Range Cannon** on
2026-12-15: `export_game` writes it to `src/entities/graphs/cannon.json`, and `cart_v4_kit.py` took
the old turret off the cart. The Swing-O-Matic stays here, exported to `art/exports/`, unused.

- **Swing-O-Matic** (`sw_*`): a one-armed swing robot, after the mechanical swing testers golf labs
  use, standing beside an auto-tee. It hits a teed ball off the roof with a real swing: the club
  head travels an inclined circle and meets the ball at the bottom of it, moving at the target.
- **Range Cannon** (`cn_*`): concept 04 and 14's chunky cannon. A pneumatic launcher fed from a
  range bucket, with drum ears, a pressure gauge for the charge and one barrel kit per club.

Run headless (bpy 5.2 as a module, or `blender -b`), from an empty file:

    REPO = '/path/to/TeeTimeTurrets'
    exec(open(REPO + '/art/ttt_authoring.py').read(), globals())
    exec(open(REPO + '/art/shooting_rigs_kit.py').read(), globals())
    build_all()
    export_all(REPO + '/art/exports')
    export_game(REPO)
    bpy.ops.wm.save_as_mainfile(filepath=REPO + '/art/shooting-rigs.blend')

Every position and rotation below is in **Three space** (Y up, +Z forward along the aim, +X the
vehicle's left), local to the parent node. Rig space has its origin on the roof at the yaw axis,
which on the cart is `turret_pivot`'s top face: cart (0, 2.05, 0.47).

The pose contract (what the renderer animates; every animated node has an identity rest rotation,
so writing one Euler component is the whole pose):

    sw_hub      fixed frame: X is the swing axis, Y points up the swing plane, Z is the aim
      sw_arm    rotation.x = hub angle. + winds the club back, - follows through, 0 is address
        sw_wrist  rotation.x = wrist cock, same sign convention
          club_putter / club_iron / club_driver   one visible at a time
    sw_tee, sw_ball   the auto-tee: both rise out of the mat after a strike
    cn_pitch    rotation.x = -launch angle
      cn_drum_l / cn_drum_r   rotation.x = feed spin
      cn_recoil   position.z = recoil travel (negative)
        cn_needle               rotation.z = gauge needle
        bar_putter / bar_iron / bar_driver   one visible at a time; bar_putter rotation.z spins
"""
import math

D = math.radians

# ---- the swing geometry: one source for the kit, the spec and the renderer ----
PLANE_DEG = 62.0      # swing plane above horizontal, about a real shaft plane
ARM_LEN = 0.42        # hub to wrist
SHAFT_LEN = 0.80      # wrist to the head's root at the top of the hosel
FACE = (-0.16, -0.10, 0.0)   # face centre in the head frame (X toward the heel, Y up, Z out of the face)
BALL_R = 0.15         # src/sim/entities/ballShape.ts
BALL = (-0.30, 0.31, 0.05)   # teed ball centre in rig space
ROOF_Y = 0.0
RING_TOP = 0.08


def _b(p):
    x, y, z = p
    return (x, -z, y)


def _r(rx=0.0, ry=0.0, rz=0.0):
    """Three Euler 'XYZ' degrees -> Blender Euler (same rotation). Same as kit_common.R."""
    import mathutils
    m_t = (mathutils.Matrix.Rotation(D(rx), 3, 'X') @ mathutils.Matrix.Rotation(D(ry), 3, 'Y')
           @ mathutils.Matrix.Rotation(D(rz), 3, 'Z'))
    idx = (0, 2, 1)
    sgn = (1, -1, 1)
    m_b = mathutils.Matrix([[sgn[i] * sgn[j] * m_t[idx[i]][idx[j]] for j in range(3)] for i in range(3)])
    return tuple(m_b.to_euler('XYZ'))


def _euler_from_y_to(d):
    """Three Euler XYZ (degrees) that turns +Y onto direction d (Three space)."""
    import mathutils
    v = mathutils.Vector(d).normalized()
    q = mathutils.Vector((0, 1, 0)).rotation_difference(v)
    t = q.to_matrix()
    m13 = max(-1.0, min(1.0, t[0][2]))
    y = math.asin(m13)
    if abs(m13) < 0.9999999:
        x = math.atan2(-t[1][2], t[2][2])
        z = math.atan2(-t[0][1], t[0][0])
    else:
        x = math.atan2(t[2][1], t[1][1])
        z = 0.0
    return (math.degrees(x), math.degrees(y), math.degrees(z))


def _hexrgb(h):
    return ((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255)


SLOTS = {
    # The cart's own slots keep the cart's values, so the rigs drop into cart.json unchanged.
    'frame': (0x5E6C7C, 0.6, 0.1),
    'turret_housing': (0xC4392F, 0.58, 0.08),
    'turret_barrel': (0xCCCDD0, 0.3, 0.7),
    # New slots, all from the Clubhouse Sunset palette.
    'rig_cream': (0xF3EBD8, 0.6, 0.05),
    'club_grip': (0x2B2B2E, 0.85, 0.0),
    'club_crown': (0x1F2A44, 0.35, 0.3),
    'turf': (0x5FAE44, 0.9, 0.0),
    'tee': (0xF07A1A, 0.6, 0.0),
    'ball': (0xF7F7F2, 0.45, 0.0),
    'ball_stripe': (0xD9412B, 0.5, 0.0),
    'bucket': (0xF2A93B, 0.6, 0.02),
    'gauge': (0xFFFDF5, 0.4, 0.0),
    'gauge_ink': (0x1D1D1D, 0.6, 0.0),
    'chute': (0xBFE6FF, 0.25, 0.05),
    'club_bag': (0x2E4A78, 0.7, 0.03),
    'rig_brass': (0xD4A84B, 0.35, 0.8),
}


def make_slots():
    for name, (hexv, rough, metal) in SLOTS.items():
        material(name, _hexrgb(hexv), rough, metal)


def P(name, kind, params, slot, parent=None, pos=(0, 0, 0), rot=(0, 0, 0)):
    """One primitive, positioned in its parent's Three-space frame."""
    return make(name, kind, params, slot, coll(COLL), parent=parent, loc=_b(pos), rot=_r(*rot))


COLL = 'shooting_rigs'


def swing_points():
    """Address-pose joint positions in rig space, derived from BALL back up the plane."""
    phi = D(PLANE_DEG)
    u = (math.cos(phi), math.sin(phi), 0.0)            # up the plane, away from the ball
    contact = (BALL[0], BALL[1], BALL[2] - BALL_R)     # where the face meets the ball
    # At address the head frame is world-aligned (X toward the heel = rig +X, Y up, Z forward),
    # so the head root sits at contact - FACE.
    tip = (contact[0] - FACE[0], contact[1] - FACE[1], contact[2] - FACE[2])
    wrist = tuple(tip[i] + SHAFT_LEN * u[i] for i in range(3))
    hub = tuple(wrist[i] + ARM_LEN * u[i] for i in range(3))
    n = (math.sin(phi), -math.cos(phi), 0.0)           # the swing axis, toward the robot's side
    return {'u': u, 'n': n, 'contact': contact, 'tip': tip, 'wrist': wrist, 'hub': hub}


def build_swing():
    sp = swing_points()
    hub, n = sp['hub'], sp['n']

    root = P('sw_ring', 'cylinder', [0.58, 0.6, 0.08, 28], 'frame', pos=(0, 0.04, 0))
    # Children of the root are placed relative to it; it sits 0.04 up, so subtract that.
    def R0(p):
        return (p[0], p[1] - 0.04, p[2])

    P('sw_ring_band', 'cylinder', [0.605, 0.605, 0.03, 28], 'turret_housing', root, R0((0, 0.05, 0)))

    # The tee box: turf mat, the auto-tee and the ball on it.
    P('sw_mat', 'box', [0.46, 0.03, 0.66], 'turf', root, R0((BALL[0], 0.095, 0.0)))
    tee_h = BALL[1] - BALL_R - (RING_TOP + 0.03)
    P('sw_tee', 'cylinder', [0.036, 0.016, tee_h, 10], 'tee', root, R0((BALL[0], RING_TOP + 0.03 + tee_h / 2, BALL[2])))
    ball = P('sw_ball', 'sphere', [BALL_R, 18, 12], 'ball', root, R0(BALL))
    P('sw_ball_stripe', 'torus', [BALL_R * 1.004, 0.014, 6, 28], 'ball_stripe', ball, (0, 0, 0), (90, 0, 0))

    # The range bucket that feeds the tee, behind the robot and under the swing plane.
    bk = (0.26, RING_TOP + 0.16, -0.47)
    bucket = P('sw_bucket', 'cylinder', [0.26, 0.2, 0.32, 18], 'bucket', root, R0(bk))
    P('sw_bucket_rim', 'torus', [0.262, 0.024, 6, 28], 'bucket', bucket, (0, 0.16, 0), (90, 0, 0))
    for i, (dx, dy, dz) in enumerate([(-0.09, 0.15, 0.06), (0.10, 0.15, -0.05), (0.0, 0.26, 0.02)]):
        P('sw_bucket_ball_%d' % i, 'sphere', [BALL_R, 12, 8], 'ball', bucket, (dx, dy, dz))
    # Chute: from the bucket's foot to the back of the tee, low on the ring.
    a = (bk[0] - 0.2, RING_TOP + 0.06, bk[2] + 0.14)
    b = (BALL[0] + 0.06, RING_TOP + 0.05, BALL[2] - 0.2)
    mid = tuple((a[i] + b[i]) / 2 for i in range(3))
    d = tuple(b[i] - a[i] for i in range(3))
    length = math.sqrt(sum(c * c for c in d))
    P('sw_chute', 'cylinder', [0.05, 0.05, length, 12], 'chute', root, R0(mid), _euler_from_y_to(d))

    # The robot stands on a golf bag: base, bag, neck, shoulder, then the hub frame the swing
    # hangs from. Everything here stays at least 4 cm off the swing plane, which the arm and the
    # club sweep; `bag_top` and the bag's inner edge are what bind.
    post_x, post_z = hub[0] + 0.09, hub[2]
    post_top = hub[1] - 0.19
    P('sw_base', 'rbox', [0.30, 0.08, 0.32, 0.03], 'frame', root, R0((post_x - 0.04, RING_TOP + 0.04, post_z)))
    bag_x, bag_bot, bag_top = post_x - 0.035, RING_TOP + 0.08, 1.05
    bag = P('sw_bag', 'cylinder', [0.15, 0.13, bag_top - bag_bot, 18], 'club_bag', root,
            R0((bag_x, (bag_bot + bag_top) / 2, post_z)))
    bag_mid = (bag_bot + bag_top) / 2
    P('sw_bag_collar', 'cylinder', [0.165, 0.155, 0.08, 18], 'turret_housing', bag, (0, bag_top - 0.03 - bag_mid, 0))
    P('sw_bag_band', 'cylinder', [0.152, 0.148, 0.06, 18], 'rig_cream', bag, (0, 0.55 - bag_mid, 0))
    P('sw_bag_pocket', 'rbox', [0.07, 0.3, 0.16, 0.03], 'club_bag', bag, (0.14, 0.42 - bag_mid, 0))
    P('sw_bag_foot', 'cylinder', [0.135, 0.14, 0.05, 18], 'frame', bag, (0, bag_bot + 0.025 - bag_mid, 0))
    # Pom-pom headcovers poking out of the bag, on the side away from the swing.
    for i, (dx, dz, tilt, slot) in enumerate([(0.07, -0.07, 14, 'turret_housing'), (0.08, 0.07, 10, 'rig_cream')]):
        cov = P('sw_cover_%d' % i, 'cylinder', [0.06, 0.068, 0.2, 12], slot, bag,
                (dx, bag_top + 0.07 - bag_mid, dz), (0, 0, -tilt))
        P('sw_pom_%d' % i, 'sphere', [0.055, 10, 8], 'rig_cream' if slot == 'turret_housing' else 'turret_housing', cov, (0, 0.13, 0))
    neck_bot, neck_top = bag_top, post_top - 0.08
    P('sw_neck', 'cylinder', [0.06, 0.07, neck_top - neck_bot, 12], 'frame', root,
      R0((post_x, (neck_bot + neck_top) / 2, post_z)))
    P('sw_shoulder', 'rbox', [0.22, 0.16, 0.24, 0.05], 'turret_housing', root, R0((post_x + 0.05, post_top - 0.01, post_z)))

    hubn = P('sw_hub', 'sphere', [0.06, 10, 8], 'frame', root, R0(hub), (0, 0, PLANE_DEG - 90))
    # In the hub frame X is the swing axis (toward the robot), Y up the plane, Z the aim.
    P('sw_motor', 'cylinder', [0.16, 0.16, 0.15, 22], 'turret_housing', hubn, (0.155, 0, 0), (0, 0, -90))
    P('sw_motor_badge', 'cylinder', [0.105, 0.105, 0.02, 22], 'rig_cream', hubn, (0.24, 0, 0), (0, 0, -90))
    P('sw_motor_dot', 'cylinder', [0.035, 0.035, 0.02, 12], 'gauge_ink', hubn, (0.252, 0.03, 0.0), (0, 0, -90))

    arm = P('sw_arm', 'sphere', [0.085, 14, 10], 'frame', hubn, (0, 0, 0))
    P('sw_arm_tube', 'cylinder', [0.066, 0.072, ARM_LEN, 14], 'rig_cream', arm, (0, -ARM_LEN / 2, 0))
    P('sw_arm_band', 'cylinder', [0.078, 0.078, 0.07, 14], 'turret_housing', arm, (0, -ARM_LEN * 0.62, 0))
    wrist = P('sw_wrist', 'sphere', [0.088, 14, 10], 'turret_housing', arm, (0, -ARM_LEN, 0))
    P('sw_wrist_pin', 'cylinder', [0.04, 0.04, 0.24, 12], 'frame', wrist, (0, 0, 0), (0, 0, -90))
    P('sw_clamp', 'rbox', [0.13, 0.14, 0.13, 0.035], 'frame', wrist, (0, -0.09, 0))

    lie = 90 - PLANE_DEG   # turns the head frame upright at address
    grip_c = -0.14
    for k in ('putter', 'iron', 'driver'):
        club = P('club_' + k, 'cylinder', [0.054, 0.046, 0.24, 12], 'club_grip', wrist, (0, grip_c, 0))
        shaft_top, shaft_bot = -0.26, -SHAFT_LEN
        P(k + '_shaft', 'cylinder', [0.03, 0.024, shaft_top - shaft_bot, 10], 'turret_barrel', club,
          (0, (shaft_top + shaft_bot) / 2 - grip_c, 0))
        head = P(k + '_head', 'sphere', [0.032, 8, 6], 'turret_barrel', club, (0, -SHAFT_LEN - grip_c, 0), (0, 0, lie))
        fx, fy, fz = FACE
        if k == 'driver':
            P('drv_body', 'rbox', [0.34, 0.16, 0.30, 0.065], 'club_crown', head, (fx, fy, fz - 0.15))
            P('drv_face', 'rbox', [0.30, 0.13, 0.03, 0.012], 'turret_barrel', head, (fx, fy, fz + 0.002))
            P('drv_neck', 'cylinder', [0.026, 0.03, 0.07, 10], 'club_crown', head, (-0.012, -0.035, -0.03))
            P('drv_stripe', 'box', [0.03, 0.006, 0.16], 'rig_cream', head, (fx, fy + 0.081, fz - 0.12))
        elif k == 'iron':
            P('irn_blade', 'rbox', [0.29, 0.15, 0.055, 0.018], 'turret_barrel', head, (fx, fy, fz - 0.028), (-28, 0, 0))
            P('irn_cavity', 'rbox', [0.22, 0.07, 0.03, 0.01], 'club_crown', head, (fx - 0.01, fy - 0.02, fz - 0.07), (-28, 0, 0))
            P('irn_neck', 'cylinder', [0.022, 0.03, 0.08, 10], 'turret_barrel', head, (-0.008, -0.04, -0.02))
        else:
            P('ptr_mallet', 'rbox', [0.30, 0.09, 0.17, 0.035], 'club_crown', head, (fx, fy, fz - 0.087))
            P('ptr_face', 'box', [0.27, 0.07, 0.012], 'turret_barrel', head, (fx, fy, fz + 0.001))
            P('ptr_line', 'box', [0.018, 0.006, 0.12], 'ball', head, (fx, fy + 0.047, fz - 0.09))
            P('ptr_neck', 'cylinder', [0.02, 0.022, 0.085, 8], 'turret_barrel', head, (-0.02, -0.043, -0.04))
    return root


# ---- the cannon ----
CANNON_PIVOT = (0.0, 0.50, 0.0)
BARREL_FRONT = 0.30   # the body's front face, in the recoil frame
# Muzzle points in the recoil frame (pitch pivot at the origin): where a ball leaves each kit.
MUZZLE = {'putter': (0.0, 0.13, 0.86), 'iron': (0.0, 0.04, 0.86), 'driver': (0.0, 0.04, 1.40)}


def build_cannon():
    root = P('cn_ring', 'cylinder', [0.44, 0.48, 0.08, 28], 'frame', pos=(0, 0.04, 0))

    def R0(p):
        return (p[0], p[1] - 0.04, p[2])

    P('cn_ring_band', 'cylinder', [0.485, 0.485, 0.03, 28], 'turret_housing', root, R0((0, 0.05, 0)))
    P('cn_yoke', 'rbox', [0.66, 0.10, 0.46, 0.03], 'frame', root, R0((0, 0.13, 0)))
    for side, x in (('l', 0.33), ('r', -0.33)):
        P('cn_cheek_' + side, 'rbox', [0.07, 0.42, 0.34, 0.025], 'frame', root, R0((x, 0.38, 0)))

    pitch = P('cn_pitch', 'sphere', [0.06, 10, 8], 'frame', root, R0(CANNON_PIVOT))
    P('cn_axle', 'cylinder', [0.05, 0.05, 0.74, 12], 'frame', pitch, (0, 0, 0), (0, 0, 90))
    recoil = P('cn_recoil', 'sphere', [0.04, 8, 6], 'frame', pitch, (0, 0, 0))

    P('cn_body', 'rbox', [0.48, 0.38, 0.62, 0.09], 'turret_housing', recoil, (0, 0.04, -0.02))
    P('cn_body_band', 'rbox', [0.5, 0.4, 0.09, 0.03], 'rig_cream', recoil, (0, 0.04, 0.2))
    P('cn_breech', 'cylinder', [0.15, 0.17, 0.08, 20], 'frame', recoil, (0, 0.04, BARREL_FRONT - 0.02), (90, 0, 0))

    # Drum ears (concept 14): feed drums on the trunnions, outside the cheeks, that spin as a
    # ball is chambered. On the pitch frame, not the recoil one, so recoil never slides them
    # through the cheeks.
    for side, x in (('l', 0.41), ('r', -0.41)):
        drum = P('cn_drum_' + side, 'sphere', [0.04, 8, 6], 'frame', pitch, (x, 0, 0))
        s = 1 if x > 0 else -1
        P('cn_drum_%s_disc' % side, 'cylinder', [0.19, 0.19, 0.12, 24], 'rig_cream', drum, (s * 0.02, 0, 0), (0, 0, 90))
        P('cn_drum_%s_cap' % side, 'cylinder', [0.09, 0.09, 0.03, 18], 'turret_housing', drum, (s * 0.095, 0, 0), (0, 0, 90))
        for i in range(4):
            a = i * math.pi / 2 + math.pi / 4
            P('cn_drum_%s_hole%d' % (side, i), 'cylinder', [0.028, 0.028, 0.02, 10], 'gauge_ink', drum,
              (s * 0.086, 0.125 * math.cos(a), 0.125 * math.sin(a)), (0, 0, 90))

    # The range bucket hopper, heaped with balls.
    hop = P('cn_hopper', 'cylinder', [0.27, 0.2, 0.3, 18], 'bucket', recoil, (0, 0.38, -0.10))
    P('cn_hopper_rim', 'torus', [0.272, 0.024, 6, 28], 'bucket', hop, (0, 0.15, 0), (90, 0, 0))
    for i, (dx, dy, dz) in enumerate([(-0.1, 0.15, 0.07), (0.11, 0.15, -0.04), (0.0, 0.27, 0.0), (0.04, 0.14, 0.13)]):
        P('cn_hopper_ball_%d' % i, 'sphere', [BALL_R, 12, 8], 'ball', hop, (dx, dy, dz))

    # Pressure gauge on the back face: the charge, read from the chase camera.
    gz = -0.33 - 0.02
    P('cn_gauge', 'cylinder', [0.12, 0.12, 0.04, 24], 'gauge', recoil, (0.1, 0.08, gz), (90, 0, 0))
    P('cn_gauge_rim', 'torus', [0.12, 0.018, 6, 28], 'rig_brass', recoil, (0.1, 0.08, gz - 0.02))
    P('cn_gauge_zone', 'box', [0.06, 0.02, 0.005], 'turf', recoil, (0.1 - 0.065, 0.08 + 0.05, gz - 0.022), (0, 0, 40))
    needle = P('cn_needle', 'sphere', [0.016, 8, 6], 'gauge_ink', recoil, (0.1, 0.08, gz - 0.024))
    P('cn_needle_arm', 'box', [0.014, 0.09, 0.006], 'gauge_ink', needle, (0, 0.045, 0))
    P('cn_valve', 'cylinder', [0.03, 0.03, 0.1, 10], 'rig_brass', recoil, (-0.16, 0.26, -0.24))
    P('cn_valve_wheel', 'torus', [0.05, 0.012, 6, 16], 'turret_housing', recoil, (-0.16, 0.32, -0.24), (90, 0, 0))

    # Barrel kits. Each root sits on the body's front face.
    pp = P('bar_putter', 'sphere', [0.04, 8, 6], 'frame', recoil, (0, 0.04, BARREL_FRONT))
    P('pp_back', 'cylinder', [0.155, 0.155, 0.05, 22], 'frame', pp, (0, 0, 0.03), (90, 0, 0))
    for i in range(3):
        a = math.pi / 2 + i * 2 * math.pi / 3
        x, y = 0.09 * math.cos(a), 0.09 * math.sin(a)
        P('pp_tube_%d' % i, 'cylinder', [0.056, 0.056, 0.52, 12], 'rig_cream', pp, (x, y, 0.30), (90, 0, 0))
        P('pp_lip_%d' % i, 'torus', [0.056, 0.014, 6, 16], 'turret_housing', pp, (x, y, 0.56))
    P('pp_plate', 'cylinder', [0.15, 0.15, 0.04, 22], 'turret_housing', pp, (0, 0, 0.46), (90, 0, 0))
    P('pp_band', 'cylinder', [0.15, 0.15, 0.04, 22], 'turret_housing', pp, (0, 0, 0.16), (90, 0, 0))

    lm = P('bar_iron', 'cylinder', [0.13, 0.135, 0.42, 20], 'rig_cream', recoil, (0, 0.04, BARREL_FRONT + 0.21), (90, 0, 0))
    P('lm_bell', 'cylinder', [0.19, 0.135, 0.14, 20], 'turret_housing', lm, (0, 0.28, 0))
    P('lm_band', 'cylinder', [0.145, 0.145, 0.06, 20], 'turret_housing', lm, (0, -0.08, 0))
    P('lm_lip', 'torus', [0.19, 0.02, 6, 24], 'rig_cream', lm, (0, 0.35, 0), (90, 0, 0))

    bd = P('bar_driver', 'cylinder', [0.072, 0.085, 0.9, 16], 'turret_barrel', recoil, (0, 0.04, BARREL_FRONT + 0.45), (90, 0, 0))
    P('bd_band_0', 'cylinder', [0.095, 0.095, 0.06, 16], 'turret_housing', bd, (0, -0.32, 0))
    P('bd_band_1', 'cylinder', [0.09, 0.09, 0.05, 16], 'turret_housing', bd, (0, 0.05, 0))
    P('bd_head', 'rbox', [0.32, 0.24, 0.22, 0.09], 'club_crown', bd, (0, 0.53, 0))
    P('bd_face', 'cylinder', [0.09, 0.09, 0.02, 18], 'turret_barrel', bd, (0, 0.645, 0))
    P('bd_bore', 'cylinder', [0.06, 0.06, 0.022, 16], 'gauge_ink', bd, (0, 0.648, 0))
    P('bd_stripe', 'box', [0.03, 0.16, 0.005], 'rig_cream', bd, (0, 0.53, -0.111))
    return root


def build_all():
    make_slots()
    sw = build_swing()
    cn = build_cannon()
    import bpy
    bpy.context.view_layer.update()
    return sw, cn


def export_all(out_dir):
    import os
    os.makedirs(out_dir, exist_ok=True)
    export('sw_ring', os.path.join(out_dir, 'turret_swing.json'), graph_name='turret_swing')
    export('cn_ring', os.path.join(out_dir, 'turret_cannon.json'), graph_name='turret_cannon')


def export_game(repo):
    """The chosen rig, the Range Cannon, as the game loads it: `src/entities/graphs/cannon.json`,
    hung under the cart's `turret_pivot` by `GolfClub.ts` (see `cart_v4_kit.py`)."""
    export('cn_ring', repo + '/src/entities/graphs/cannon.json', graph_name='cannon')


def show_club(rig, club):
    """Visibility for renders: one club (swing) or one barrel kit (cannon)."""
    import bpy
    names = ('club_%s' if rig == 'swing' else 'bar_%s')
    for k in ('putter', 'iron', 'driver'):
        root = bpy.data.objects[names % k]
        for o in [root] + list(root.children_recursive):
            o.hide_render = o.hide_viewport = (k != club)


def pose_swing(hub_deg, wrist_deg):
    """Swing pose in degrees. Animated nodes rotate about their local X in Three space, which is
    Blender local X too (the basis change keeps X)."""
    import bpy
    bpy.data.objects['sw_arm'].rotation_euler = (D(hub_deg), 0, 0)
    bpy.data.objects['sw_wrist'].rotation_euler = (D(wrist_deg), 0, 0)


def pose_cannon(launch_deg, recoil=0.0, needle_deg=0.0, spin_deg=0.0):
    import bpy
    # Three rotation.x = -launch tips +Z up. Three X is Blender X, so the sign carries over.
    bpy.data.objects['cn_pitch'].rotation_euler = (D(-launch_deg), 0, 0)
    bpy.data.objects['cn_recoil'].location = _b((0, 0, recoil))
    # Three rotation.z is about Three Z = Blender -Y.
    bpy.data.objects['cn_needle'].rotation_euler = (0, D(-needle_deg), 0)
    for s in ('l', 'r'):
        bpy.data.objects['cn_drum_' + s].rotation_euler = (D(spin_deg), 0, 0)
    bpy.data.objects['bar_putter'].rotation_euler = (0, D(-spin_deg * 0.5), 0)
