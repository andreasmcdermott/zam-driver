import itertools
import math
import sys
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from lettering import lettering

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
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    return m


# Linear paint values. Keep the slot names shared across moving parts.
MATS = [
    material("Blue", (0.018, 0.145, 0.41), 0.26, 0.22),
    material("Navy", (0.009, 0.036, 0.095), 0.32, 0.18),
    material("White", (0.88, 0.945, 0.98), 0.29, 0.12),
    material("Aqua", (0.015, 0.70, 0.72), 0.3, 0.14),
    material("Rubber", (0.012, 0.018, 0.026), 0.88),
    material("Vinyl", (0.044, 0.064, 0.092), 0.56),
    material("Steel", (0.28, 0.36, 0.44), 0.32, 0.65),
    material("Chrome", (0.73, 0.83, 0.91), 0.22, 0.72),
    material("Towel", (0.37, 0.47, 0.55), 0.95),
    material("Gold", (1, 0.41, 0.015), 0.45),
    material("BeaconOrange", (1, 0.145, 0.002), 0.24, 0, (1, 0.125, 0.003), 1.6),
    material("Headlight", (0.95, 0.99, 1), 0.2, 0, (0.82, 0.94, 1), 3),
    material("TailLight", (0.84, 0.008, 0.01), 0.28, 0, (1, 0.006, 0.002), 1.2),
    material("Instrument", (0.06, 0.93, 0.85), 0.3, 0, (0.05, 0.92, 0.82), 1.3),
]
I = {m.name: i for i, m in enumerate(MATS)}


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
    edges = list(dict.fromkeys(e for v in verts for e in v.link_edges))
    for face in {f for edge in edges for f in edge.link_faces}:
        face.normal_update()
    for v in verts:
        v.normal_update()
    res = bmesh.ops.bevel(bm, geom=edges + list(verts), offset=offset, profile=0.5, segments=2, affect="EDGES")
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
    rot = {
        "Z": Matrix.Identity(4),
        "X": Matrix.Rotation(math.radians(90), 4, "Y"),
        "Y": Matrix.Rotation(math.radians(90), 4, "X"),
    }[axis]
    verts = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        segments=seg,
        radius1=radius,
        radius2=radius if radius2 is None else radius2,
        depth=depth,
        matrix=Matrix.Translation(center) @ rot,
    )["verts"]
    paint(verts, I[mat])
    bevel(bm, verts, bv, I[mat])


def rod(bm, mat, a, b, r, seg=10):
    d = Vector(b) - Vector(a)
    q = d.to_track_quat("Z", "Y")
    verts = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        segments=seg,
        radius1=r,
        radius2=r,
        depth=d.length,
        matrix=Matrix.Translation(Vector(a) + d / 2) @ q.to_matrix().to_4x4(),
    )["verts"]
    paint(verts, I[mat])


def label(bm, mat, *args):
    for tri in lettering(*args):
        bm.faces.new([bm.verts.new(v) for v in tri]).material_index = I[mat]


def ring(bm, mat, center, radius, tube, axis="Z", segments=48, sides=8):
    rows = []
    for i in range(segments):
        a = math.tau * i / segments
        row = []
        for j in range(sides):
            b = math.tau * j / sides
            rr = radius + tube * math.cos(b)
            x, y, z = rr * math.cos(a), rr * math.sin(a), tube * math.sin(b)
            row.append(bm.verts.new(Vector(center) + Vector((z, x, y) if axis == "X" else (x, y, z))))
        rows.append(row)
    for i in range(segments):
        for j in range(sides):
            f = bm.faces.new((rows[i - 1][j - 1], rows[i][j - 1], rows[i][j], rows[i - 1][j]))
            f.material_index = I[mat]
            f.smooth = True


body = bmesh.new()


def panel(mat, x0, x1, y0, y1, z0, z1, bv=0.015):
    box(body, mat, min(x0, x1), max(x0, x1), y0, y1, z0, z1, bv)


# Chassis and separate tipping snow tank with an overhanging, sloped lid.
panel("Rubber", -0.71, 0.71, -1.63, 1.92, 0.28, 0.55, 0.05)
panel("Navy", -0.695, 0.695, -1.64, 1.94, 0.49, 0.97, 0.065)
panel("Blue", -0.92, 0.92, -0.415, 1.95, 0.945, 1.05, 0.04)
prism(body, "White", [(-0.39, 1.048), (1.94, 1.048), (1.94, 1.23), (1.34, 1.59), (-0.39, 1.59)], -0.87, 0.87, 0.065)
panel("Navy", -0.884, 0.884, -0.41, 1.365, 1.555, 1.603, 0.018)
panel("Blue", -0.895, 0.895, -0.425, 1.38, 1.595, 1.675, 0.035)
for s in (-1, 1):
    # Enamel tank graphics, guard rails, hinge pins and fenders.
    for mat, lo, hi, length in (("Blue", 1.10, 1.19, 1.85), ("Aqua", 1.21, 1.24, 1.79)):
        prism(
            body, mat, [(-0.3, lo), (length, lo), (length - 0.055, hi), (-0.3, hi)], *sorted((s * 0.866, s * 0.872)), 0
        )
    label(body, "Navy", "NORTHSTAR", (s * 0.875, 0.48, 1.4), 1.28, 0.165, (0, s, 0))
    for y in (-0.29, 1.245):
        rod(body, "Steel", (0.793 * s, y, 1.65), (0.793 * s, y, 1.735), 0.021)
        panel("Navy", s * 0.745, s * 0.84, y - 0.055, y + 0.055, 1.664, 1.69)
    rod(body, "Chrome", (0.793 * s, -0.315, 1.734), (0.793 * s, 1.27, 1.734), 0.021)
    for y in (WHEEL_Y_REAR, WHEEL_Y_FRONT):
        prism(
            body,
            "Blue",
            [
                (y - 0.58, 0.76),
                (y - 0.46, 0.929),
                (y + 0.46, 0.929),
                (y + 0.58, 0.76),
                (y + 0.58, 0.86),
                (y + 0.47, 1.008),
                (y - 0.47, 1.008),
                (y - 0.58, 0.86),
            ],
            *sorted((s * 0.66, s * 1.048)),
            0.019,
        )
        panel("Aqua", s * 1.047, s * 1.053, y - 0.43, y + 0.43, 0.953, 0.973, 0)
    panel("Blue", 0.66 * s, 0.883 * s, -0.33, 0.63, 0.37, 0.96, 0.04)
    panel("Navy", s * 0.88, s * 0.89, -0.23, 0.52, 0.48, 0.84)
    for i in range(6):
        z = 0.505 + i * 0.054
        panel("Steel", 0.889 * s, 0.91 * s, -0.18, 0.47, z, z + 0.018, 0.005)
    cyl(body, "Chrome", (0.883 * s, 1.67, 1.125), 0.064, 0.062, "X", 16, 0.009)
    panel("Rubber", 0.43 * s, 0.86 * s, 1.92, 1.981, 0.678, 0.906, 0.03)
    for x in (0.54, 0.735):
        cyl(body, "Chrome", (s * x, 1.986, 0.795), 0.091, 0.034, "Y", 20, 0.007)
        cyl(body, "Headlight", (s * x, 2.004, 0.795), 0.073, 0.012, "Y", 20)
# Compass rose on the sloping front face.
center = Vector((0, 1.645, 1.414))
slope = Vector((0, -1, 0.6)).normalized()
for k in range(8):
    a = math.tau * k / 8
    size = 0.278 if k % 2 == 0 else 0.173
    tip = center + size * (math.cos(a) * Vector((1, 0, 0)) + math.sin(a) * slope)
    for sign, mat in ((-1, "Aqua"), (1, "Navy")):
        b = a + sign * math.pi / 8
        p = center + 0.082 * (math.cos(b) * Vector((1, 0, 0)) + math.sin(b) * slope)
        body.faces.new([body.verts.new(v) for v in (center, p, tip)]).material_index = I[mat]

panel("Rubber", -0.985, 0.985, 1.876, 2.028, 0.325, 0.55, 0.055)
panel("Steel", -0.405, 0.405, 1.927, 1.97, 0.604, 0.917)
for i in range(5):
    panel("Rubber", -0.365, 0.365, 1.967, 1.983, 0.63 + 0.057 * i, 0.66 + 0.057 * i, 0.005)

# Recessed service cover, ribs, toggle latches and lifting handle.
panel("Navy", -0.408, 0.408, 0.045, 0.972, 1.672, 1.696)
panel("White", -0.385, 0.385, 0.07, 0.95, 1.692, 1.723)
for x in (-0.29, -0.195, 0.195, 0.29):
    panel("Chrome", x - 0.019, x + 0.019, 0.195, 0.815, 1.72, 1.745, 0.012)
for x in (-0.11, 0.11):
    panel("Steel", x - 0.018, x + 0.018, 0.41, 0.458, 1.72, 1.79)
    panel("Steel", x - 0.036, x + 0.036, -0.007, 0.143, 1.698, 1.74)
rod(body, "Rubber", (-0.13, 0.434, 1.787), (0.13, 0.434, 1.787), 0.02)
label(body, "White", "07", (-0.605, -0.088, 1.677), 0.195, 0.24, (1, 0, 0), (0, 1, 0))

# Operator platform, upholstered bucket seat and water tank on the right.
panel("Steel", -0.81, 0.81, -1.673, -0.42, 0.91, 1.014)
panel("Rubber", -0.765, 0.75, -1.625, -0.44, 1.01, 1.035)
panel("Blue", -0.73, -0.13, -1.58, -0.966, 1.02, 1.175, 0.048)
panel("Vinyl", -0.745, -0.115, -1.59, -0.935, 1.165, 1.32, 0.07)
prism(body, "Rubber", [(-1.65, 1.26), (-1.50, 1.26), (-1.515, 1.88), (-1.69, 1.88)], -0.728, -0.132, 0.069)
panel("Vinyl", -0.649, -0.211, -1.539, -1.445, 1.338, 1.83, 0.04)
for z in (1.44, 1.55, 1.66, 1.77):
    panel("Vinyl", -0.647, -0.213, -1.49, -1.433, z, z + 0.085, 0.027)
panel("Vinyl", -0.65, -0.21, -1.695, -1.638, 1.34, 1.79, 0.027)
label(body, "White", "07", (-0.43, -1.698, 1.566), 0.285, 0.262)
panel("White", 0.067, 0.82, -1.618, -0.417, 1.018, 1.345, 0.065)
panel("Blue", 0.054, 0.838, -1.637, -0.415, 1.315, 1.397, 0.033)
cyl(body, "Chrome", (0.49, -1.281, 1.403), 0.135, 0.044, "Z", 24, 0.009)
cyl(body, "Rubber", (0.49, -1.281, 1.446), 0.107, 0.065, "Z", 24, 0.01)
panel("Steel", 0.404, 0.576, -1.298, -1.264, 1.47, 1.505)
for y in (-1.46, -0.587):
    rod(body, "Chrome", (0.766, y, 1.38), (0.766, y, 1.594), 0.026)
rod(body, "Chrome", (0.766, -1.486, 1.594), (0.766, -0.561, 1.594), 0.026)

for z, x in ((0.43, -0.998), (0.702, -0.955)):
    panel("Steel", -x, 0.86, -0.306, 0.245, z, z + 0.046)
    for j in range(6):
        y = -0.269 + 0.088 * j
        panel("Rubber", -x - 0.01, 0.88, y, y + 0.044, z + 0.045, z + 0.055, 0)

# Instrument binnacle. The dial faces tilt towards the driver's eye.
TILT = math.radians(49)
normal = Vector((0, -math.sin(TILT), math.cos(TILT)))
up = Vector((0, math.cos(TILT), math.sin(TILT)))
right = Vector((1, 0, 0))
column = Vector((-0.43, -0.547, 1.462))
hub = column + normal * 0.355
prism(body, "Vinyl", [(-0.76, 1.145), (-0.387, 1.145), (-0.387, 1.717), (-0.688, 1.371)], -0.766, 0.105, 0.023)
rod(body, "Rubber", column - normal * 0.04, hub, 0.041, 16)
rod(body, "Steel", column + normal * 0.237, hub, 0.047, 16)
NEEDLES = []
for (x, r), gauge in zip(((-0.627, 0.084), (-0.43, 0.105), (-0.232, 0.084)), ("Water", "Speed", "Snow")):
    c = Vector((x, -0.487, 1.602))
    rod(body, "Chrome", c - normal * 0.035, c + normal * 0.012, r, 28)
    rod(body, "Rubber", c + normal * 0.01, c + normal * 0.016, r * 0.86, 28)
    for i in range(11):
        a = math.radians(-128 + 25.6 * i)
        d = (up * math.cos(a) + right * math.sin(a)) * r
        p = c + normal * 0.018
        warn = i < 2 if gauge == "Water" else i >= 9
        rod(body, "TailLight" if warn else "Instrument", p + d * 0.58, p + d * 0.76, 0.003, 5)
    label(body, "Instrument", {"Water": "WATER", "Speed": "KM/H", "Snow": "SNOW"}[gauge], c + normal * 0.0175 - up * r * 0.42, r * 0.62, r * 0.17, right, up)
    needle = bmesh.new()
    rod(needle, "Gold", (0, -r * 0.12, 0), (0, r * 0.72, 0), 0.004, 6)
    cyl(needle, "Chrome", (0, 0, 0), r * 0.1, 0.008, "Z", 12)
    NEEDLES.append((needle, f"Gauge_{gauge}", p + Vector((0, SHIFT_Y, 0))))
for i, mat in enumerate(("Instrument", "Gold", "TailLight")):
    p = Vector((-0.051, -0.56, 1.52)) + up * 0.071 * i
    rod(body, "Rubber", p - normal * 0.04, p + normal * 0.02, 0.031)
    rod(body, mat, p + normal * 0.02, p + normal * 0.027, 0.021)
LEVERS = []
panel("Navy", 0.122, 0.367, -0.986, -0.458, 1.394, 1.449)
for i in range(3):
    x = 0.17 + 0.073 * i
    panel("Rubber", x - 0.024, x + 0.024, -0.936, -0.52, 1.444, 1.46)
    lever = bmesh.new()
    rod(lever, "Chrome", (0, 0, 0), (0, 0, 0.22), 0.012)
    cyl(lever, ("TailLight", "Gold", "Rubber")[i], (0, 0, 0.22), 0.032, 0.079, "Z", 12, 0.012)
    LEVERS.append((lever, ("Lever_Conditioner", "Lever_Brush", "Lever_Aux")[i], (x, -0.726 + SHIFT_Y, 1.45)))

# Rear lamps, lift cylinders, feed hoses, conditioner housing and dragging towel.
panel("Blue", -0.873, 0.873, -1.7, -1.566, 0.5, 0.947, 0.045)
panel("Navy", -0.456, 0.456, -1.726, -1.69, 0.698, 0.895)
label(body, "White", "NORTHSTAR", (0, -1.729, 0.797), 0.745, 0.104)
for s in (-1, 1):
    panel("Rubber", s * 0.526, s * 0.804, -1.736, -1.684, 0.687, 0.907)
    for x, mat in ((0.605, "TailLight"), (0.733, "BeaconOrange")):
        cyl(body, mat, (s * x, -1.742, 0.795), 0.054, 0.03, "Y", 16, 0.007)
    rod(body, "Chrome", (s * 0.69, -1.93, 0.294), (s * 0.47, -1.705, 0.705), 0.039)
    rod(body, "Steel", (s * 0.69, -1.93, 0.294), (s * 0.56, -1.805, 0.538), 0.067)
    path = [
        (s * 0.26, -1.687, 0.591),
        (s * 0.26, -1.88, 0.60),
        (s * 0.29, -1.991, 0.528),
        (s * 0.33, -2.002, 0.406),
        (s * 0.36, -1.905, 0.29),
    ]
    for a, b in itertools.pairwise(path):
        rod(body, "Rubber", a, b, 0.029)
    panel("Steel", s * 0.814, s * 0.974, -1.968, -1.637, 0.254, 0.361)
panel("Navy", -1, 1, -1.995, -1.534, 0.05, 0.302, 0.045)
panel("Steel", -0.968, 0.968, -2.011, -1.933, 0.112, 0.246)
panel("Towel", -0.995, 0.995, -2.073, -1.932, 0.002, 0.119, 0.025)
for i in range(-6, 7):
    x = i * 0.146
    cyl(body, "Chrome", (x, -2.02, 0.188), 0.019, 0.036, "Y", 6)
    panel("Gold", x - 0.047, x + 0.047, -1.966, -1.844, 0.301, 0.31, 0)

# Mast and stacked warning lens.
BX, BY = 0.663, -0.045
for mat, r, z, h in (
    ("Navy", 0.099, 1.694, 0.067),
    ("Steel", 0.057, 1.756, 0.108),
    ("Rubber", 0.022, 1.926, 0.326),
    ("Rubber", 0.11, 2.074, 0.057),
    ("Chrome", 0.098, 2.107, 0.014),
    ("Rubber", 0.088, 2.271, 0.024),
):
    cyl(body, mat, (BX, BY, z), r, h, "Z", 24, 0.005)
beacon = bmesh.new()
cyl(beacon, "BeaconOrange", (0, 0, 0), 0.095, 0.15, "Z", 32, 0.009, 0.084)
for z in (-0.045, 0, 0.045):
    ring(beacon, "Gold", (0, 0, z), 0.091 - z * 0.074, 0.003, segments=24, sides=4)
lens = finish(beacon, "Beacon", MATS)
lens.location = (BX, BY + SHIFT_Y, 2.187)

sw = bmesh.new()
ring(sw, "Rubber", (0, 0, 0), 0.19, 0.019)
ring(sw, "Steel", (0, 0, -0.011), 0.19, 0.01)
for angle in (14, 166, 270):
    a = math.radians(angle)
    d = Vector((math.cos(a), math.sin(a), 0))
    rod(sw, "Vinyl", (0, 0, -0.016), d * 0.186, 0.021)
    rod(sw, "Chrome", d * 0.035, d * 0.156 + Vector((0, 0, 0.014)), 0.007)
for mat, r, z in (("Rubber", 0.061, 0), ("Chrome", 0.049, 0.023), ("Blue", 0.043, 0.03)):
    cyl(sw, mat, (0, 0, z), r, 0.036 if z == 0 else 0.012, "Z", 28, 0.004)
label(sw, "White", "N", (0, 0, 0.037), 0.035, 0.042, (1, 0, 0), (0, 1, 0))
cyl(sw, "Gold", (0, 0.19, 0), 0.02, 0.022, "X", 16)
swo = finish(sw, "SteeringWheel", MATS)
swo.location = hub + Vector((0, SHIFT_Y, 0))
swo.rotation_euler = (TILT, 0, 0)
# Diagonal crease lines across the tank, lid, trim and handles. Cutting the
# assembled mesh keeps all these parts aligned as the hood folds on impact.
folds = [(0.30, 0), (0.76, 0.21), (0.95, 0.01), (1.24, 0.32), (1.46, -0.08), (1.69, 0.05), (2.15, -0.2)]
for y, _ in folds[:-1]:
    bmesh.ops.bisect_plane(
        body,
        geom=[*body.verts, *body.edges, *body.faces],
        plane_co=(0, y, 0),
        plane_no=(0.13, 1, 0),
        dist=0.00001,
    )

body_obj = finish(body, "Body", MATS)
body_obj.shape_key_add(name="Basis")
wreck = body_obj.shape_key_add(name="Crumple")
wreck.value = 0.0
for v in wreck.data:
    x, y, z = v.co
    d = y + 0.13 * x
    if d <= folds[0][0]:
        continue
    for (a, lo), (b, hi) in itertools.pairwise(folds):
        if d <= b:
            break
    lift = lo + (hi - lo) * (d - a) / (b - a)
    hood = min(1, max(0, (z - 1.02) / 0.46))
    # Buckle the top, crush the grille and twist the bumper down at one end.
    nose = max(0, (y - 1.55) / 0.48)
    v.co.y -= 0.27 * (d - 0.30) * hood + nose * (0.17 + 0.08 * x) * (1 - hood)
    v.co.z += lift * hood * (1 - 0.23 * x) - nose * (0.08 + 0.13 * x) * (1 - hood)
    v.co.x += 0.10 * lift * hood + 0.04 * nose

body_obj.data.transform(Matrix.Translation((0, SHIFT_Y, 0)), shape_keys=True)
# Keep controls and lamp aligned with the chassis during braking and cornering.
swo.parent = body_obj
lens.parent = body_obj
for lever, name, pivot in LEVERS:
    lever_obj = finish(lever, name, MATS)
    lever_obj.location = pivot
    lever_obj.parent = body_obj
for needle, name, center in NEEDLES:
    needle_obj = finish(needle, name, MATS)
    needle_obj.location = center
    needle_obj.rotation_euler = (TILT, 0, 0)
    needle_obj.parent = body_obj


def wheel(name, side, y):
    bm = bmesh.new()
    cyl(bm, "Rubber", (0, 0, 0), WHEEL_R - 0.01, WHEEL_W, "X", 36, 0.05)
    for i in range(32):
        a = math.tau * i / 32
        vs = bmesh.ops.create_cube(bm, size=1)["verts"]
        for v in vs:
            # Keep the tread on the tire radius used to compute spin in-game.
            t = a + (v.co.y + 0.5) * 0.126 + (v.co.x + 0.5) * 0.041
            r = WHEEL_R - 0.013 + v.co.z * 0.026
            v.co = (v.co.x * 0.266, r * math.sin(t), r * math.cos(t))
        paint(vs, I["Rubber"])
    ring(bm, "Vinyl", (side * 0.167, 0, 0), 0.333, 0.009, "X", 36, 5)
    for mat, r, x in (
        ("Steel", 0.262, 0.171),
        ("Navy", 0.207, 0.186),
        ("Chrome", 0.129, 0.205),
        ("Blue", 0.073, 0.225),
    ):
        cyl(bm, mat, (side * x, 0, 0), r, 0.034, "X", 24, 0.007)
    for i in range(8):
        a = math.tau * i / 8
        cyl(bm, "Steel", (side * 0.227, 0.099 * math.sin(a), 0.099 * math.cos(a)), 0.015, 0.025, "X", 6)
    obj = finish(bm, name, MATS)
    obj.location = (side * WHEEL_X, y + SHIFT_Y, WHEEL_R)
    return obj


for side, suffix in ((-1, "L"), (1, "R")):
    front = wheel("Wheel_F" + suffix, side, WHEEL_Y_FRONT)
    rear = link(bpy.data.objects.new("Wheel_R" + suffix, front.data))
    rear.location = (side * WHEEL_X, WHEEL_Y_REAR + SHIFT_Y, WHEEL_R)

BRUSH_AT = (-0.75, -0.05, 0)
brush = bmesh.new()
for i in range(24):
    a = math.tau * i / 24
    d = Vector((math.cos(a), math.sin(a), 0))
    rod(brush, "Gold", d * 0.24 + Vector((0, 0, 0.015)), d * 0.175 + Vector((0, 0, 0.164)), 0.032, 6)
cyl(brush, "Rubber", (0, 0, 0.172), 0.217, 0.049, "Z", 24, 0.009)
cyl(brush, "Steel", (0, 0, 0.227), 0.084, 0.081)
finish(brush, "BoardBrush", MATS).location = BRUSH_AT
arm = bmesh.new()
box(arm, "Steel", -0.049, 0.7, -0.047, 0.047, 0.238, 0.314, 0.01)
finish(arm, "BoardBrushArm", MATS).location = BRUSH_AT

for name, loc in (("CameraMount", (-0.43, -1.36 + SHIFT_Y, 2.12)), ("Conditioner", (0, -1.75 + SHIFT_Y, 0))):
    link(bpy.data.objects.new(name, None)).location = loc

OUT.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=str(OUT),
    export_format="GLB",
    export_yup=True,
    export_apply=False,
    export_try_sparse_sk=True,
    export_cameras=False,
    export_lights=False,
)
