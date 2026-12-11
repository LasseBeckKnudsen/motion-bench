# Rigs a generated A-pose human (one mesh, feet at z=0) with the built-in humanoid's joint names, automatic weights.
# blender -b --python rig.py -- in.glb out.glb
import sys, bpy, mathutils
from mathutils import Vector

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in list(bpy.data.objects):
    if o != body:
        bpy.data.objects.remove(o)
body.name = 'Body'
# Generated meshes come split along UV seams; bone-heat weighting fails on those islands.
import bmesh
bm = bmesh.new(); bm.from_mesh(body.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
bm.to_mesh(body.data); bm.free()
vs = [v.co.copy() for v in body.data.vertices]
zmin = min(v.z for v in vs)
for v in body.data.vertices:
    v.co.z -= zmin
vs = [v.co.copy() for v in body.data.vertices]
H = max(v.z for v in vs)
cx = sum(v.x for v in vs) / len(vs)
front = -1 if sum(v.y for v in vs if v.z < 0.04 * H) / max(1, len([v for v in vs if v.z < 0.04 * H])) < sum(v.y for v in vs) / len(vs) else 1


def band(z0, z1, f=lambda v: True):
    return [v for v in vs if z0 * H <= v.z <= z1 * H and f(v)]


def mean(ps):
    return sum(ps, Vector()) / len(ps)


# The trunk's centre line from a narrow band around the middle; arms hang away from it in the A-pose.
mid = mean(band(0.5, 0.6, lambda v: abs(v.x - cx) < 0.08 * H))
ax = mid.x
ay = mid.y
def C(z, dy=0.0):
    return Vector((ax, ay + dy, z * H))

hips, spine, chest, neck, head, top = C(0.53), C(0.62), C(0.72), C(0.84), C(0.885), C(1.0)
names = {}
for side, s in (('L', 1), ('R', -1)):
    # Glb front faces -Y in Blender; the body's own left is +X.
    arm = [v for v in vs if (v.x - ax) * s > 0.12 * H and v.z > 0.35 * H]
    tip = max(arm, key=lambda v: (v.x - ax) * s)
    shoulder = Vector((ax + s * 0.105 * H, ay, 0.815 * H))
    clav = Vector((ax + s * 0.03 * H, ay, 0.80 * H))
    d = tip - shoulder
    elbow = shoulder + d * 0.40
    wrist = shoulder + d * 0.80
    hand_end = shoulder + d * 0.95
    leg = band(0.25, 0.30, lambda v: (v.x - ax) * s > 0.01 * H)
    knee_c = mean(leg)
    hip = Vector((knee_c.x, ay, 0.50 * H))
    knee = Vector((knee_c.x, knee_c.y, 0.28 * H))
    foot = band(0.0, 0.06, lambda v: (v.x - ax) * s > 0.0)
    ankle = Vector((mean(band(0.05, 0.08, lambda v: (v.x - ax) * s > 0.0)).x, mean(band(0.05, 0.08, lambda v: (v.x - ax) * s > 0.0)).y, 0.05 * H))
    toe_far = min(foot, key=lambda v: v.y * -front) if front else foot[0]
    toes = Vector((ankle.x, ankle.y + (toe_far.y - ankle.y) * 0.65, 0.015 * H))
    toe_end = Vector((ankle.x, toe_far.y, 0.015 * H))
    names[side] = dict(clav=clav, shoulder=shoulder, elbow=elbow, wrist=wrist, hand_end=hand_end, hip=hip, knee=knee, ankle=ankle, toes=toes, toe_end=toe_end)

arm_data = bpy.data.armatures.new('Armature')
rig = bpy.data.objects.new('Armature', arm_data)
bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_data.edit_bones


def bone(name, a, b, parent=None, connect=False):
    e = eb.new(name)
    e.head, e.tail = a, b
    if parent:
        e.parent = eb[parent]
        e.use_connect = connect
    return e


bone('Hips', hips, spine)
bone('Spine', spine, chest, 'Hips', True)
bone('Chest', chest, neck, 'Spine', True)
bone('Neck', neck, head, 'Chest', True)
bone('Head', head, top, 'Neck', True)
for s, n in names.items():
    bone(f'Shoulder.{s}', n['clav'], n['shoulder'], 'Chest')
    bone(f'UpperArm.{s}', n['shoulder'], n['elbow'], f'Shoulder.{s}', True)
    bone(f'LowerArm.{s}', n['elbow'], n['wrist'], f'UpperArm.{s}', True)
    bone(f'Hand.{s}', n['wrist'], n['hand_end'], f'LowerArm.{s}', True)
    bone(f'UpperLeg.{s}', n['hip'], n['knee'], 'Hips')
    bone(f'LowerLeg.{s}', n['knee'], n['ankle'], f'UpperLeg.{s}', True)
    bone(f'Foot.{s}', n['ankle'], n['toes'], f'LowerLeg.{s}', True)
    bone(f'Toes.{s}', n['toes'], n['toe_end'], f'Foot.{s}', True)
# Knees and elbows bend the right way: roll every bone so its Z points forward.
for e in eb:
    e.align_roll(Vector((0, -front, 0)) if front else Vector((0, -1, 0)))
bpy.ops.object.mode_set(mode='OBJECT')

bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
rig.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
groups = {g.index: g.name for g in body.vertex_groups}
segs = [(b.name, rig.matrix_world @ b.head_local, rig.matrix_world @ b.tail_local) for b in rig.data.bones]


def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return (a + ab * t - p).length


unweighted = [v for v in body.data.vertices if not any(g.weight > 0 for g in v.groups)]
for v in unweighted:
    p = body.matrix_world @ v.co
    near = min(segs, key=lambda s: seg_dist(p, s[1], s[2]))[0]
    (body.vertex_groups.get(near) or body.vertex_groups.new(name=near)).add([v.index], 1.0, 'REPLACE')
unweighted = len(unweighted)
print('RIG', src, 'height', round(H, 3), 'front', front, 'verts', len(vs), 'tris', sum(len(p.vertices) - 2 for p in body.data.polygons), 'nearest-bone fallback', unweighted, 'groups', len(groups))
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=False, export_animations=False, export_skins=True)
