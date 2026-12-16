"""Cart v4: cart v3 with the club-as-barrel turret taken off, for the Range Cannon.

The shooting redesign (docs/superpowers/specs/2026-12-14-shooting-rigs-design.md) went with the
Range Cannon on 2026-12-15. The cannon is its own primitive graph, `src/entities/graphs/cannon.json`,
which `shooting_rigs_kit.py` exports from `shooting-rigs.blend`, and the renderer hangs it under
this cart's `turret_pivot` -- the way the rider is his own graph seated in the cart. Keeping it
separate is what lets the clubhouse grow cannon attachments later without re-exporting the cart.

This kit takes the old turret off: the pedestal, the cheeks, the housing that tipped with the swing
and the club itself. It keeps `turret_pivot`, the yaw ring on the roof the cannon turns on, and
re-exports `cart.json`.

Run headless (bpy 5.2 as a module, or `blender -b`):

    REPO = '/path/to/TeeTimeTurrets'
    bpy.ops.wm.open_mainfile(filepath=REPO + '/art/cart-v3.blend')
    exec(open(REPO + '/art/ttt_authoring.py').read(), globals())
    exec(open(REPO + '/art/cart_v4_kit.py').read(), globals())
    strip_turret()
    export('chassis_pan', REPO + '/src/entities/graphs/cart.json', graph_name='cart')
    bpy.ops.wm.save_as_mainfile(filepath=REPO + '/art/cart-v4.blend')

Opening `cart-v4.blend` and running only the export line reproduces `cart.json` byte for byte.
"""
import bpy

# Every direct child of `turret_pivot` in cart v3. Each goes with everything under it.
OLD_TURRET = ('barrel_pitch', 'housing_pitch', 'turret_cheek_l', 'turret_cheek_r', 'turret_pedestal')


def strip_turret():
    pivot = bpy.data.objects['turret_pivot']
    doomed = []

    def collect(obj):
        doomed.append(obj)
        for child in obj.children:
            collect(child)

    for name in OLD_TURRET:
        collect(bpy.data.objects[name])
    for obj in doomed:
        mesh = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        if mesh is not None and mesh.users == 0:
            bpy.data.meshes.remove(mesh)
    # `turret_housing` and `turret_barrel` are now used by nothing on the cart. `export()` writes
    # only the slots its tree uses, so they leave `cart.json`; the cannon declares them instead.
    for name in ('turret_housing', 'turret_barrel'):
        mat = bpy.data.materials.get(name)
        if mat is not None and mat.users == 0:
            bpy.data.materials.remove(mat)
    assert not pivot.children, [c.name for c in pivot.children]
