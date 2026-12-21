import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "zamboni.glb"
SHIFT_Y = -0.15
WHEEL_R = 0.45
WHEEL_W = 0.34
WHEEL_X = 0.88
WHEEL_Y_FRONT = 1.2
WHEEL_Y_REAR = -0.9

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name, color, rough=0.55, metal=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    return m


BLUE = material("Blue", (0.05, 0.22, 0.62))
WHITE = material("White", (0.92, 0.94, 0.96))
DARK = material("DarkGrey", (0.12, 0.13, 0.14), 0.7)
BLACK = material("Black", (0.02, 0.02, 0.02), 0.9)
GREY = material("Grey", (0.55, 0.57, 0.6), 0.4, 0.6)
TOWEL = material("Towel", (0.35, 0.35, 0.33), 0.95)
ORANGE = material("BeaconOrange", (1.0, 0.35, 0.02), 0.3, 0, (1.0, 0.35, 0.02), 4.0)
LAMP = material("Headlight", (1.0, 0.95, 0.75), 0.2, 0, (1.0, 0.92, 0.7), 3.0)
RED = material("TailLight", (0.8, 0.02, 0.02), 0.3, 0, (0.8, 0.02, 0.02), 1.5)
MATS = [BLUE, WHITE, DARK, BLACK, GREY, TOWEL, LAMP, RED, ORANGE]
I = dict(zip(["Blue", "White", "DarkGrey", "Black", "Grey", "Towel", "Headlight", "Red"], range(8)))
I["BeaconOrange"] = 8
MATS.append(material("Bristle", (0.9, 0.62, 0.08), 0.95))
I["Bristle"] = 9


def link(obj):
    scene.collection.objects.link(obj)
    return obj


def finish(bm, name, mats):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for m in mats:
        mesh.materials.append(m)
    return link(bpy.data.objects.new(name, mesh))


def bevel(bm, verts, offset, mi):
    if offset <= 0:
        return
    edges = list({e for v in verts for e in v.link_edges})
    res = bmesh.ops.bevel(bm, geom=edges, offset=offset, segments=2, affect="EDGES")
    for f in res["faces"]:
        f.material_index = mi


def paint(verts, mi):
    for f in {f for v in verts for f in v.link_faces}:
        f.material_index = mi


def box(bm, mat, x0, x1, y0, y1, z0, z1, bv=0.03):
    verts = bmesh.ops.create_cube(bm, size=1.0)["verts"]
    c = Vector(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    s = Vector((x1 - x0, y1 - y0, z1 - z0))
    for v in verts:
        v.co = Vector((v.co.x * s.x, v.co.y * s.y, v.co.z * s.z)) + c
    paint(verts, I[mat])
    bevel(bm, verts, min(bv, min(s) * 0.45), I[mat])


def prism(bm, mat, profile, x0, x1, bv=0.05):
    a = [bm.verts.new((x0, y, z)) for y, z in profile]
    b = [bm.verts.new((x1, y, z)) for y, z in profile]
    faces = [bm.faces.new(a[::-1]), bm.faces.new(b)]
    n = len(profile)
    for i in range(n):
        j = (i + 1) % n
        faces.append(bm.faces.new((a[i], a[j], b[j], b[i])))
    for f in faces:
        f.material_index = I[mat]
    bevel(bm, a + b, bv, I[mat])


def cyl(bm, mat, center, radius, depth, axis="Z", seg=16, bv=0.0, radius2=None):
    rot = {"Z": Matrix.Identity(4),
           "X": Matrix.Rotation(math.radians(90), 4, "Y"),
           "Y": Matrix.Rotation(math.radians(90), 4, "X")}[axis]
    verts = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=seg, radius1=radius,
        radius2=radius if radius2 is None else radius2, depth=depth,
        matrix=Matrix.Translation(center) @ rot)["verts"]
    paint(verts, I[mat])
    bevel(bm, verts, bv, I[mat])


body = bmesh.new()
HW = 0.82

prism(body, "Blue", [(-0.4, 0.5), (1.95, 0.5), (1.95, 1.1), (1.2, 1.5), (-0.4, 1.5)], -HW, HW, 0.06)
for sx in (-1, 1):
    x0, x1 = (HW - 0.005, HW + 0.012) if sx > 0 else (-HW - 0.012, -HW + 0.005)
    prism(body, "White", [(-0.35, 0.88), (1.93, 0.88), (1.93, 1.03), (1.4, 1.03), (-0.35, 1.03)], x0, x1, 0.0)
box(body, "DarkGrey", -0.4, 0.4, 0.2, 0.7, 1.5, 1.56, 0.02)
box(body, "Grey", -0.35, 0.35, 0.3, 0.6, 1.56, 1.6, 0.02)
box(body, "Black", -0.85, 0.85, 1.9, 2.0, 0.38, 0.58, 0.04)
box(body, "DarkGrey", -0.8, 0.8, -1.65, 1.9, 0.32, 0.5, 0.03)

box(body, "Blue", -0.7, 0.05, -1.65, -0.4, 0.5, 0.95, 0.05)
box(body, "Blue", 0.05, 0.95, -1.65, -0.4, 0.5, 0.7, 0.04)
box(body, "White", -0.7, 0.05, -1.66, -0.41, 0.72, 0.84, 0.0)
for sx in (-1, 1):
    xa, xb = sorted((sx * 0.71, sx * 1.05))
    box(body, "Blue", xa, xb, -1.37, -0.43, 0.93, 0.99, 0.02)
    box(body, "Blue", xa, xb, 0.73, 1.67, 0.93, 0.99, 0.02)
    box(body, "Blue", xa, xb, 0.73, 1.67, 0.93, 0.99, 0.02)

box(body, "DarkGrey", -0.72, -0.18, -1.45, -0.95, 0.95, 1.3, 0.06)
box(body, "DarkGrey", -0.72, -0.18, -1.52, -1.4, 1.3, 1.95, 0.06)
box(body, "Black", -0.52, -0.38, -1.5, -1.38, 1.9, 2.05, 0.03)
box(body, "DarkGrey", -0.72, 0.05, -1.65, -1.62, 0.95, 1.6, 0.0)

box(body, "DarkGrey", -0.75, -0.15, -0.62, -0.4, 1.0, 1.4, 0.05)
box(body, "Black", -0.7, -0.2, -0.62, -0.58, 1.4, 1.45, 0.01)
box(body, "Grey", -0.2, -0.12, -0.7, -0.62, 1.15, 1.42, 0.02)
cyl(body, "Red", Vector((-0.17, -0.7, 1.45)), 0.03, 0.06, "Z", 8)
cyl(body, "Grey", Vector((-0.45, -0.57, 1.34)), 0.04, 0.12, "Y", 8)

cyl(body, "Black", Vector((0.55, 0.0, 1.76)), 0.025, 0.5, "Z", 8)
cyl(body, "DarkGrey", Vector((0.55, 0.0, 1.53)), 0.1, 0.06, "Z", 12)

for sx in (-1, 1):
    cyl(body, "Headlight", Vector((sx * 0.5, 1.97, 0.85)), 0.13, 0.08, "Y", 12, 0.0)
    box(body, "Red", sx * 0.7 - 0.07, sx * 0.7 + 0.07, -1.66, -1.62, 0.65, 0.75, 0.0)

box(body, "DarkGrey", -1.0, 1.0, -1.95, -1.55, 0.0, 0.35, 0.04)
box(body, "Black", -0.9, 0.9, -1.85, -1.6, 0.35, 0.62, 0.04)
box(body, "Grey", -0.95, 0.95, -1.84, -1.68, 0.35, 0.4, 0.0)
for sx in (-1, 1):
    box(body, "Grey", sx * 0.55 - 0.04, sx * 0.55 + 0.04, -1.9, -1.5, 0.44, 0.52, 0.02)
    box(body, "DarkGrey", sx * 0.55 - 0.05, sx * 0.55 + 0.05, -1.62, -1.55, 0.35, 0.6, 0.02)
box(body, "Towel", -1.0, 1.0, -2.0, -1.95, 0.0, 0.18, 0.012)

body_obj = finish(body, "Body", MATS)
body_obj.data.transform(Matrix.Translation((0, SHIFT_Y, 0)))


def wheel(name, x, y):
    bm = bmesh.new()
    cyl(bm, "Black", Vector((0, 0, 0)), WHEEL_R, WHEEL_W, "X", 16, 0.05)
    cyl(bm, "Grey", Vector((0, 0, 0)), 0.2, WHEEL_W + 0.03, "X", 10)
    o = finish(bm, name, MATS)
    o.location = (x, y + SHIFT_Y, WHEEL_R)
    return o


wheel("Wheel_FL", -WHEEL_X, WHEEL_Y_FRONT)
wheel("Wheel_FR", WHEEL_X, WHEEL_Y_FRONT)
wheel("Wheel_RL", -WHEEL_X, WHEEL_Y_REAR)
wheel("Wheel_RR", WHEEL_X, WHEEL_Y_REAR)

TILT = math.radians(35)
column_dir = Vector((0, -math.sin(TILT), math.cos(TILT)))
column_base = Vector((-0.45, -0.57, 1.34))
hub = column_base + column_dir * 0.4

col = bmesh.new()
cyl(col, "Grey", column_base + column_dir * 0.2, 0.025, 0.4, "Z", 8)
colm = bpy.data.meshes.new("SteeringColumn")
sw = bmesh.new()
R, r, M, N = 0.19, 0.02, 20, 6
ring = []
for i in range(M):
    a = 2 * math.pi * i / M
    row = []
    for j in range(N):
        b = 2 * math.pi * j / N
        rr = R + r * math.cos(b)
        row.append(sw.verts.new((rr * math.cos(a), rr * math.sin(a), r * math.sin(b))))
    ring.append(row)
for i in range(M):
    for j in range(N):
        f = sw.faces.new((ring[i][j], ring[(i + 1) % M][j], ring[(i + 1) % M][(j + 1) % N], ring[i][(j + 1) % N]))
        f.material_index = I["Black"]
for ang in (0, 120, 240):
    q = Matrix.Rotation(math.radians(ang), 4, "Z")
    vs = bmesh.ops.create_cube(sw, size=1.0)["verts"]
    for v in vs:
        v.co = q @ Vector((v.co.x * 0.17 + 0.09, v.co.y * 0.03, v.co.z * 0.025))
    paint(vs, I["Black"])
cyl(sw, "Grey", Vector((0, 0, 0)), 0.045, 0.05, "Z", 10)
swo = finish(sw, "SteeringWheel", MATS)
swo.location = hub + Vector((0, SHIFT_Y, 0))
swo.rotation_euler = (TILT, 0, 0)

colo = finish(col, "SteeringColumn", MATS)
colo.data.transform(Matrix.Translation((0, SHIFT_Y, 0)))
body_obj.select_set(True)
bpy.context.view_layer.objects.active = body_obj
colo.select_set(True)
bpy.ops.object.join()
body_obj.name = "Body"

bm = bmesh.new()
cyl(bm, "BeaconOrange", Vector((0, 0, 0)), 0.11, 0.26, "Z", 12, 0.02)
bcn = finish(bm, "Beacon", MATS)
bcn.location = (0.55, 0.0 + SHIFT_Y, 2.15)

BRUSH_AT = (-0.78, -0.3, 0.0)
bm = bmesh.new()
cyl(bm, "Bristle", Vector((0, 0, 0.09)), 0.3, 0.16, "Z", 10)
for ang in range(0, 180, 45):
    q = Matrix.Rotation(math.radians(ang), 4, "Z")
    vs = bmesh.ops.create_cube(bm, size=1.0)["verts"]
    for v in vs:
        v.co = q @ Vector((v.co.x * 0.68, v.co.y * 0.05, v.co.z * 0.1 + 0.07))
    paint(vs, I["Bristle"])
cyl(bm, "Grey", Vector((0, 0, 0.21)), 0.1, 0.1, "Z", 10)
finish(bm, "BoardBrush", MATS).location = BRUSH_AT

bm = bmesh.new()
box(bm, "DarkGrey", 0.0, 0.7, -0.04, 0.04, 0.24, 0.32, 0.01)
box(bm, "DarkGrey", -0.05, 0.05, -0.05, 0.05, 0.2, 0.36, 0.01)
finish(bm, "BoardBrushArm", MATS).location = BRUSH_AT


def empty(name, loc):
    e = bpy.data.objects.new(name, None)
    e.location = loc
    return link(e)


empty("CameraMount", (-0.45, -1.2 + SHIFT_Y, 2.1))
empty("Conditioner", (0.0, -1.75 + SHIFT_Y, 0.0))

for o in scene.objects:
    if o.type == "MESH":
        for p in o.data.polygons:
            p.use_smooth = False

OUT.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=str(OUT), export_format="GLB", export_yup=True,
    export_apply=True, export_cameras=False, export_lights=False)
print("exported", OUT)
