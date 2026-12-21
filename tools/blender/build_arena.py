import math
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from lettering import lettering

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "public", "models", "arena.glb")

L, W, R = 61.0, 26.0, 8.5
HX, HY = L / 2, W / 2
CX, CY = HX - R, HY - R
ARC_N = 15
ROOM_X, ROOM_Y, ROOF_Z = 42.0, 25.0, 15.0
BOARD_T, CAP_T = 0.15, 0.2
BOARD_H, CAP_H = 1.0, 1.07
FLOOR_Z = -0.02
ROWS, RISE, RUN = 9, 0.45, 0.85
STAND_BACK = ROWS * RUN
LONG_FRONT, END_FRONT = 15.5, 33.0
TUNNEL_HALF = 2.0


def lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexcol(h, a=1.0):
    return (lin(((h >> 16) & 255) / 255), lin(((h >> 8) & 255) / 255), lin((h & 255) / 255), a)


def make_mat(name, h, rough=0.85, metal=0.0, emit=None, strength=2.0, alpha=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = hexcol(h)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit is not None:
        b.inputs["Emission Color"].default_value = hexcol(emit)
        b.inputs["Emission Strength"].default_value = strength
    if alpha is not None:
        b.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
        m.use_backface_culling = False
    else:
        m.use_backface_culling = True
    m.diffuse_color = hexcol(h, alpha if alpha is not None else 1.0)
    return m


class MB:
    def __init__(self, name):
        self.name = name
        self.v, self.f, self.fm, self.mats = [], [], [], []

    def _mi(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def poly(self, pts, m):
        base = len(self.v)
        self.v.extend(tuple(p) for p in pts)
        self.f.append(list(range(base, base + len(pts))))
        self.fm.append(self._mi(m))

    def quad(self, a, b, c, d, m):
        self.poly([a, b, c, d], m)

    def facing(self, pts, m, direction):
        p = [Vector(x) for x in pts]
        n = (p[1] - p[0]).cross(p[2] - p[0])
        if n.dot(Vector(direction)) < 0:
            pts = list(reversed(pts))
        self.poly(pts, m)

    def box(self, lo, hi, m):
        x0, y0, z0 = lo
        x1, y1, z1 = hi
        v = [
            (x0, y0, z0),
            (x1, y0, z0),
            (x1, y1, z0),
            (x0, y1, z0),
            (x0, y0, z1),
            (x1, y0, z1),
            (x1, y1, z1),
            (x0, y1, z1),
        ]
        for f in [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]:
            self.poly([v[i] for i in f], m)

    def boxs(self, x0, x1, y0, y1, z0, z1, m):
        self.box((min(x0, x1), min(y0, y1), min(z0, z1)), (max(x0, x1), max(y0, y1), max(z0, z1)), m)

    def tube(self, p0, p1, r, m, n=6):
        p0, p1 = Vector(p0), Vector(p1)
        a = (p1 - p0).normalized()
        h = Vector((0, 0, 1)) if abs(a.z) < 0.9 else Vector((1, 0, 0))
        u = a.cross(h).normalized()
        v = a.cross(u)
        ring = [(math.cos(2 * math.pi * i / n) * u + math.sin(2 * math.pi * i / n) * v) * r for i in range(n)]
        for i in range(n):
            j = (i + 1) % n
            self.quad(p0 + ring[i], p0 + ring[j], p1 + ring[j], p1 + ring[i], m)
        self.poly([p1 + q for q in ring], m)
        self.poly([p0 + q for q in reversed(ring)], m)

    def build(self, loc=(0, 0, 0)):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.v, [], self.f)
        for m in self.mats:
            mesh.materials.append(m)
        for p, mi in zip(mesh.polygons, self.fm):
            p.material_index = mi
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        obj.location = loc
        bpy.context.scene.collection.objects.link(obj)
        return obj


class Facade:
    """Local horizontal and vertical coordinates on a wall facing the viewer."""

    def __init__(self, mesh, normal, distance):
        self.mesh = mesh
        self.normal = Vector((*normal, 0))
        self.right = Vector((-normal[1], normal[0], 0))
        self.origin = -distance * self.normal

    def at(self, u, z, depth=0):
        return self.origin + u * self.right + depth * self.normal + Vector((0, 0, z))

    def box(self, u, z, w, h, depth, thickness, mat):
        a = self.at(u - w / 2, z - h / 2, depth - thickness)
        b = self.at(u + w / 2, z + h / 2, depth)
        self.mesh.boxs(a.x, b.x, a.y, b.y, a.z, b.z, mat)

    def panel(self, u, z, w, h, depth, mat):
        self.shape(
            [(u - w / 2, z - h / 2), (u + w / 2, z - h / 2), (u + w / 2, z + h / 2), (u - w / 2, z + h / 2)], depth, mat
        )

    def shape(self, pts, depth, mat):
        self.mesh.facing([self.at(u, z, depth) for u, z in pts], mat, self.normal)

    def sign(self, text, u, z, w, h, depth, mat):
        for tri in lettering(text, self.at(u, z, depth), w, h, self.right):
            self.mesh.poly(tri, mat)

    def star(self, u, z, r, depth, a, b):
        for k in range(8):
            angle = k * math.pi / 4
            reach = r if k % 2 == 0 else 0.62 * r
            tip = (u + reach * math.cos(angle), z + reach * math.sin(angle))
            for side, mat in ((-1, a), (1, b)):
                t = angle + side * math.pi / 8
                corner = (u + 0.28 * r * math.cos(t), z + 0.28 * r * math.sin(t))
                self.shape([(u, z), corner, tip], depth, mat)


def board_art(B, M):
    for s in (-1, 1):
        f = Facade(B, (0, s), HY)
        for x in (-16, 0, 16):
            f.star(x - 2.1, 0.6, 0.35, 0.004, M["BannerNavy"], M["BannerTeal"])
            f.sign("NORTHSTAR" if x else "FRESH SHEET", x + 0.42, 0.60, 3.95, 0.405, 0.004, M["BannerNavy"])
        for x in (-7.62, 7.62):
            f.panel(x, 0.6, 0.305, 0.8, 0.005, M["Cap"])
            for d in (-1, 1):
                for k, mat in enumerate(("BannerNavy", "BannerTeal", "Kick")):
                    u = x + d * (1.2 + 0.55 * k)
                    f.shape([(u - 0.3, 0.365), (u + 0.055, 0.365), (u + 0.3, 0.835), (u - 0.055, 0.835)], 0.004, M[mat])
        for k in range(1, 19):
            f.panel(CX - 2 * CX * k / 19, 0.6, 0.017, 0.8, 0.002, M["PartitionGrey"])
    f = Facade(B, (-1, 0), HX)
    f.sign("NORTHSTAR", 0, 0.6, 3.72, 0.41, 0.004, M["BannerNavy"])
    for x in (-2.7, 2.7):
        f.star(x, 0.6, 0.34, 0.004, M["BannerNavy"], M["BannerTeal"])


def ring_pts():
    pts = []

    def arc(cx, cy, a0):
        for i in range(ARC_N + 1):
            t = math.radians(a0 + 90 * i / ARC_N)
            n = (math.cos(t), math.sin(t))
            pts.append({"p": (cx + R * n[0], cy + R * n[1]), "n": n, "arc": i})

    def line(vals, fn, n):
        for s in vals:
            pts.append({"p": fn(s), "n": n, "arc": None})

    arc(CX, CY, 0)
    line([CX - 2 * CX * j / 19 for j in range(1, 19)], lambda x: (x, HY), (0, 1))
    arc(-CX, CY, 90)
    line([1.5, -1.5], lambda y: (-HX, y), (-1, 0))
    arc(-CX, -CY, 180)
    line([-CX + 2 * CX * j / 19 for j in range(1, 19)], lambda x: (x, -HY), (0, -1))
    arc(CX, -CY, 270)
    line([-2.25, 0.0, 2.25], lambda y: (HX, y), (1, 0))
    return pts


def at(pt, d, z):
    return (pt["p"][0] + pt["n"][0] * d, pt["p"][1] + pt["n"][1] * d, z)


def inside_outline(x, y, tol=1e-4):
    dx, dy = max(abs(x) - CX, 0), max(abs(y) - CY, 0)
    return abs(x) < HX - tol and abs(y) < HY - tol and math.hypot(dx, dy) < R - tol


def pt_height(pt):
    return 3.5 if abs(abs(pt["p"][0]) - HX) < 1e-6 else 2.9


def is_gate(a, b):
    return (
        a["arc"] is None
        and b["arc"] is None
        and abs(a["p"][0] + HX) < 1e-6
        and abs(b["p"][0] + HX) < 1e-6
        and abs(a["p"][1]) <= 1.5 + 1e-6
        and abs(b["p"][1]) <= 1.5 + 1e-6
    )


def build_boards_glass(M, pts):
    B = MB("Boards")
    G = MB("Glass")
    n = len(pts)
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        if is_gate(a, b):
            c = at(a, 0.12, 0)
            B.boxs(c[0] - 0.04, c[0] + 0.04, c[1] - 0.04, c[1] + 0.04, CAP_H, pt_height(a), M["Stanchion"])
            continue
        bands = [(FLOOR_Z, 0.2, M["Kick"]), (0.2, 1.0, M["BoardWhite"])]
        for z0, z1, m in bands:
            B.quad(at(b, 0, z0), at(a, 0, z0), at(a, 0, z1), at(b, 0, z1), m)
        B.quad(
            at(a, BOARD_T, FLOOR_Z), at(b, BOARD_T, FLOOR_Z), at(b, BOARD_T, 1.0), at(a, BOARD_T, 1.0), M["BoardWhite"]
        )
        cap = M["Cap"]
        B.quad(at(b, 0, 1.0), at(a, 0, 1.0), at(a, 0, CAP_H), at(b, 0, CAP_H), cap)
        B.quad(at(a, CAP_T, 1.0), at(b, CAP_T, 1.0), at(b, CAP_T, CAP_H), at(a, CAP_T, CAP_H), cap)
        B.quad(at(a, CAP_T, CAP_H), at(b, CAP_T, CAP_H), at(b, 0, CAP_H), at(a, 0, CAP_H), cap)
        B.quad(at(a, BOARD_T, 1.0), at(b, BOARD_T, 1.0), at(b, CAP_T, 1.0), at(a, CAP_T, 1.0), cap)
        ha, hb = pt_height(a), pt_height(b)
        g = 0.06
        G.quad(at(a, g, CAP_H), at(b, g, CAP_H), at(b, g, hb), at(a, g, ha), M["Glass"])
        # The glass is already double-sided. A second face doubles its tint.
        B.tube(at(a, g, ha), at(b, g, hb), 0.018, M["Rail"], 4)
        if a["arc"] is None or a["arc"] % 3 == 0:
            c = at(a, 0.12, 0)
            B.boxs(c[0] - 0.04, c[0] + 0.04, c[1] - 0.04, c[1] + 0.04, CAP_H, pt_height(a), M["Stanchion"])
    for s in (-1, 1):
        B.boxs(-HX - CAP_T, -HX, s * 1.5, s * 1.56, FLOOR_Z, CAP_H, M["GateFrame"])
    art = MB("BoardDecals")
    board_art(art, M)
    art.build()
    return B.build(), G.build()


def build_gate_doors(M):
    for name, s in (("GateDoor_N", 1), ("GateDoor_S", -1)):
        D = MB(name)
        half = BOARD_T / 2
        D.boxs(-half, half, 0, -s * 1.49, 0.03, 1.0, M["Gate"])
        D.boxs(-half - 0.04, half, 0, -s * 1.49, 1.0, CAP_H, M["GateCap"])
        D.boxs(-half - 0.02, -half, -s * 0.2, -s * 1.3, 0.45, 0.55, M["GateCap"])
        hinge = Vector((-HX - half - 0.006, s * 1.5, 0))
        for tri in lettering("ICE CREW", (-HX - 0.001, 0, 0.58), 2.18, 0.315, (0, 1, 0)):
            if s * sum(q.y for q in tri) > 0:
                D.poly([q - hinge for q in tri], M["BoardWhite"])
        D.build(loc=hinge)


def build_booths(M):
    Bn = MB("PlayerBenches")
    Pn = MB("PenaltyBoxes")
    y0, y1 = CAP_T + HY + 0.05, 15.2

    def booth(B, x0, x1, sy, wall_m, floor_m, seat_m, wall_h=1.0, desk=False):
        yy0, yy1 = sy * y0, sy * y1
        B.boxs(x0, x1, yy0, yy1, FLOOR_Z, 0.1, floor_m)
        B.boxs(x0, x1, sy * (y1 - 0.1), yy1, 0.1, wall_h, wall_m)
        B.boxs(x0, x0 + 0.1, yy0, yy1, 0.1, wall_h, wall_m)
        B.boxs(x1 - 0.1, x1, yy0, yy1, 0.1, wall_h, wall_m)
        if desk:
            B.boxs(x0 + 0.3, x1 - 0.3, sy * 14.3, sy * 14.9, 0.1, 0.95, seat_m)
        else:
            B.boxs(x0 + 0.3, x1 - 0.3, sy * 14.4, sy * 14.95, 0.1, 0.5, seat_m)

        # Glazed dividers and a capped rail along the bench backs.
        B.boxs(x0, x1, sy * (y1 - 0.13), yy1, wall_h, wall_h + 0.066, M["Cap"])
        for x in (x0 + 0.05, x1 - 0.05):
            for y in (yy0, yy1):
                B.boxs(x - 0.03, x + 0.03, y - 0.03, y + 0.03, wall_h, 2.47, M["Rail"])
            B.boxs(x - 0.024, x + 0.024, yy0, yy1, 2.434, 2.47, M["Rail"])
            B.quad((x, yy0, wall_h), (x, yy1, wall_h), (x, yy1, 2.43), (x, yy0, 2.43), M["Glass"])
        if desk:
            for x in (-0.73, 0.73):
                B.boxs(x - 0.04, x + 0.04, 14.47, 14.56, 0.945, 1.33, M["Rail"])
                B.boxs(x - 0.355, x + 0.355, 14.46, 14.571, 1.205, 1.63, M["ScoreDark"])
                B.boxs(x - 0.32, x + 0.32, 14.45, 14.462, 1.242, 1.592, M["SuiteGlass"])
        elif sy < 0:
            for i in range(5):
                x = x0 + 0.38 + i * 0.179
                B.tube((x, -14.93, 1.063), (x, -14.93, 1.319), 0.054, M["BannerRed"], 10)
                B.tube((x, -14.93, 1.319), (x, -14.93, 1.38), 0.033, M["BoardWhite"], 10)

    booth(Bn, -10.5, -2.0, -1, M["PartitionGrey"], M["BenchFloor"], M["BenchSeat"])
    booth(Bn, 2.0, 10.5, -1, M["PartitionGrey"], M["BenchFloor"], M["BenchSeat"])
    booth(Pn, -7.5, -2.0, 1, M["PenaltyRed"], M["BenchFloor"], M["BenchSeat"], wall_h=1.1)
    booth(Pn, 2.0, 7.5, 1, M["PenaltyRed"], M["BenchFloor"], M["BenchSeat"], wall_h=1.1)
    booth(Pn, -1.5, 1.5, 1, M["PartitionGrey"], M["BenchFloor"], M["Desk"], wall_h=1.1, desk=True)
    return Bn.build(), Pn.build()


def sections(r0, r1, n, aisle=1.6):
    sw = (r1 - r0 - (n - 1) * aisle) / n
    return [(r0 + k * (sw + aisle), r0 + k * (sw + aisle) + sw) for k in range(n)]


def seat_mesh(M, color):
    # Folded bucket, with a raked back, clipped corners and a lighter lip.
    b = MB(color)
    m = M[color]
    b.boxs(-0.24, 0.24, -0.19, 0.17, 0.255, 0.328, m)
    back = [(-0.24, 0.303), (0.24, 0.303), (0.24, 0.695), (0.19, 0.76), (-0.19, 0.76), (-0.24, 0.695)]
    a = [(x, 0.065 + 0.16 * z, z) for x, z in back]
    c = [(x, y + 0.055, z) for x, y, z in a]
    b.poly(a, m)
    b.poly(c[::-1], m)
    for i in range(len(a)):
        b.quad(a[i - 1], c[i - 1], c[i], a[i], m)
    chair = b.build()
    mesh = chair.data
    colors = mesh.color_attributes.new(name="Shade", type="BYTE_COLOR", domain="POINT")
    for v in mesh.vertices:
        # Darken the crevice between seat and backrest, with a highlight at the lip.
        value = 0.44 + 0.56 * max(0, (v.co.z - 0.33) / 0.43) if v.co.y > 0.08 else 0.94
        colors.data[v.index].color = (value, value, value, 1)
    return chair


def build_bleachers(M):
    B = MB("Bleachers")
    # Linked chairs export as EXT_mesh_gpu_instancing, grouped by fabric color.
    seats = {}
    for color in ("SeatNavy", "SeatTeal", "SeatBlue"):
        parent = bpy.data.objects.new(color + "Rows", None)
        bpy.context.scene.collection.objects.link(parent)
        template = seat_mesh(M, color)
        seats[color] = (parent, template.data)
        bpy.data.objects.remove(template, do_unlink=True)

    def stand(axis, sg, front, wall, regions):
        def pt(u, d, z):
            a = sg * (front + d)
            return (u, a, z) if axis == "y" else (a, u, z)

        def bx(u0, u1, d0, d1, z0, z1, m):
            a, b, _ = pt(u0, d0, z0)
            c, d, _ = pt(u1, d1, z1)
            B.boxs(a, c, b, d, z0, z1, m)

        for r0, r1, n in regions:
            for k in range(ROWS):
                bx(r0, r1, k * RUN, (k + 1) * RUN, FLOOR_Z, (k + 1) * RISE, M["StandConcrete"])
            bx(r0, r1, STAND_BACK, wall - front, FLOOR_Z, ROWS * RISE, M["StandConcrete"])
            for section, (s0, s1) in enumerate(sections(r0, r1, n)):
                count = int((s1 - s0) / 0.55)
                for k in range(ROWS):
                    z = (k + 1) * RISE
                    d = (k + 0.62) * RUN
                    bx(s0, s1, d - 0.08, d + 0.08, z, z + 0.27, M["WallLow"])
                    for j in range(count):
                        color = "SeatNavy" if k < 3 or k > 6 else "SeatBlue"
                        if (j + 2 * section) % 14 in (k, k + 1):
                            color = "SeatTeal"
                        parent, data = seats[color]
                        seat = bpy.data.objects.new("Chair", data)
                        bpy.context.scene.collection.objects.link(seat)
                        seat.parent = parent
                        seat.location = pt(s0 + (s1 - s0) * (j + 0.5) / count, d, z)
                        seat.rotation_euler.z = (0 if sg > 0 else math.pi) if axis == "y" else -sg * math.pi / 2

                for z in (0.62, 1.23):
                    bx(s0, s1, -0.18, -0.12, z, z + 0.055, M["Rail"])
                for j in range(5):
                    u = s0 + (s1 - s0) * j / 4
                    bx(u - 0.03, u + 0.03, -0.18, -0.12, FLOOR_Z, 1.28, M["Rail"])

                if section:
                    # Intermediate stair treads and continuous centre handrail.
                    u = s0 - 0.8
                    for k in range(ROWS):
                        z = RISE * (k + 1)
                        d = RUN * (k + 0.5)
                        bx(u - 0.72, u + 0.72, d, d + RUN / 2, z, z + RISE / 2, M["PartitionGrey"])
                        bx(u - 0.72, u + 0.72, d, d + 0.055, z + RISE / 2, z + RISE / 2 + 0.015, M["Kick"])
                        if k % 2 == 0:
                            B.tube(pt(u, d, z), pt(u, d, z + 1), 0.036, M["Rail"])
                    B.tube(pt(u, 0.5 * RUN, RISE + 1), pt(u, (ROWS - 0.5) * RUN, ROWS * RISE + 1), 0.042, M["Rail"])

    for sg in (-1, 1):
        stand("y", sg, LONG_FRONT, ROOM_Y, [(-33, 33, 6)])
    end = HY + 10.15
    stand("x", 1, END_FRONT, ROOM_X, [(-end, end, 4)])
    stand("x", -1, END_FRONT, ROOM_X, [(-end, -TUNNEL_HALF, 2), (TUNNEL_HALF, end, 2)])
    return B.build()


def build_garage(M):
    B = MB("Garage")
    xo, xb = -(HX + CAP_T), -40.9
    for sy in (-1, 1):
        B.boxs(xo - 0.25, xo, sy * 1.5, sy * 1.8, FLOOR_Z, 3.4, M["GateFrame"])
        B.boxs(xb, xo - 0.25, sy * 1.8, sy * TUNNEL_HALF, FLOOR_Z, 3.9, M["TunnelWall"])
    B.boxs(xo - 0.25, xo, -1.8, 1.8, 3.0, 3.4, M["GateFrame"])
    B.boxs(xb, xo - 0.25, -TUNNEL_HALF, TUNNEL_HALF, 3.6, 3.9, M["TunnelWall"])
    B.boxs(xb, xb + 0.2, -TUNNEL_HALF, TUNNEL_HALF, FLOOR_Z, 3.9, M["TunnelWall"])
    B.boxs(xb + 0.2, xb + 0.26, -1.5, 1.5, FLOOR_Z, 3.2, M["GarageDoor"])
    entrance = Facade(B, (1, 0), -xo)
    entrance.sign("SERVICE", 0, 3.205, 1.72, 0.212, 0.025, M["LightFixture"])
    for s in (-1, 1):
        entrance.panel(s * 1.236, 3.2, 0.323, 0.116, 0.028, M["ScoreHome"])
        for i in range(6):
            z = 1.12 + 0.314 * i
            u = s * 1.65
            entrance.shape(
                [(u - 0.112, z), (u + 0.112, z + 0.103), (u + 0.112, z + 0.248), (u - 0.112, z + 0.145)],
                0.021,
                M["GarageDoor"],
            )
    for x in (-32, -35, -38):
        B.boxs(x - 0.12, x + 0.12, -1.35, 1.35, 3.54, 3.614, M["LightFixture"])
    door = Facade(B, (1, 0), -xb - 0.26)
    for i in range(1, 10):
        door.panel(0, i * 0.318, 2.98, 0.018, 0.01, M["TunnelWall"])
    for u in (-0.92, 0, 0.92):
        door.panel(u, 2.064, 0.79, 0.268, 0.024, M["GateFrame"])
        door.panel(u, 2.064, 0.68, 0.19, 0.032, M["SuiteGlass"])
    return B.build()


def build_shell(M, pts):
    B = MB("Shell")
    X, Y, Z = ROOM_X, ROOM_Y, ROOF_Z
    up, dn = (0, 0, 1), (0, 0, -1)
    B.facing([(-X, -Y, -0.05), (X, -Y, -0.05), (X, Y, -0.05), (-X, Y, -0.05)], M["FloorUnderIce"], up)
    B.facing([(-X, -Y, Z), (X, -Y, Z), (X, Y, Z), (-X, Y, Z)], M["Roof"], dn)
    for z0, z1, m in ((-0.05, 3.0, M["WallLow"]), (3.0, Z, M["WallHigh"])):
        B.facing([(-X, Y, z0), (X, Y, z0), (X, Y, z1), (-X, Y, z1)], m, (0, -1, 0))
        B.facing([(-X, -Y, z0), (X, -Y, z0), (X, -Y, z1), (-X, -Y, z1)], m, (0, 1, 0))
        B.facing([(X, -Y, z0), (X, Y, z0), (X, Y, z1), (X, -Y, z1)], m, (-1, 0, 0))
        B.facing([(-X, -Y, z0), (-X, Y, z0), (-X, Y, z1), (-X, -Y, z1)], m, (1, 0, 0))

    n = len(pts)
    outer = []
    for pt in pts:
        x, y = pt["p"]
        s = min(X / abs(x) if x else 1e9, Y / abs(y) if y else 1e9)
        outer.append((x * s, y * s))
    for i in range(n):
        j = (i + 1) % n
        a, b = pts[i]["p"], pts[j]["p"]
        qa, qb = outer[i], outer[j]
        poly = [(a[0], a[1], FLOOR_Z), (b[0], b[1], FLOOR_Z), (qb[0], qb[1], FLOOR_Z)]
        xa = abs(qa[0]) * Y > abs(qa[1]) * X
        xb = abs(qb[0]) * Y > abs(qb[1]) * X
        if xa != xb:
            poly.append(
                (math.copysign(X, qa[0] if xa else qb[0]), math.copysign(Y, qa[1] if not xa else qb[1]), FLOOR_Z)
            )
        poly.append((qa[0], qa[1], FLOOR_Z))
        B.facing(poly, M["Concrete"], up)

    for k in range(-3, 4):
        x = k * 10.0
        B.boxs(x - 0.15, x + 0.15, -Y, Y, 14.45, 14.75, M["Steel"])
        B.boxs(x - 0.15, x + 0.15, -Y, Y, 13.3, 13.6, M["Steel"])
        panels = 20
        step = 2 * Y / panels
        for j in range(panels):
            y0, y1 = -Y + j * step, -Y + (j + 1) * step
            za, zb = (13.45, 14.6) if j % 2 == 0 else (14.6, 13.45)
            B.tube((x, y0, za), (x, y1, zb), 0.06, M["Steel"])

    # Roof purlins, suspended lighting banks and twin ventilation runs.
    for i in range(-10, 11):
        y = i * 2.35
        B.boxs(-X, X, y - 0.062, y + 0.062, 14.74, 14.99, M["Steel"])
    for y in (-15, 15):
        B.tube((-X, y, 12.74), (X, y, 12.74), 0.415, M["Duct"], 12)
        for x in range(-40, 41, 5):
            B.tube((x - 0.056, y, 12.74), (x + 0.056, y, 12.74), 0.448, M["Steel"], 12)
    for x in range(-35, 36, 10):
        for y in (-19, -9, 0, 9, 19):
            for dx in (-1, 1):
                B.boxs(x + dx - 0.028, x + dx + 0.028, y - 0.028, y + 0.028, 13.02, 14.99, M["Steel"])
            B.boxs(x - 1.55, x + 1.55, y - 0.528, y + 0.528, 12.77, 13.05, M["Duct"])
            for dy in (-0.224, 0.224):
                B.boxs(x - 1.43, x + 1.43, y + dy - 0.165, y + dy + 0.165, 12.712, 12.78, M["LightFixture"])
    return B.build()


def build_scoreboard(M):
    B = MB("Scoreboard")
    h = 3.05
    for z0, z1, w, mat in (
        (8.1, 8.3, 2.63, "Steel"),
        (8.3, 8.46, 2.92, "Ribbon"),
        (8.46, 11.95, h, "ScoreDark"),
        (11.95, 12.1, 3.16, "Duct"),
    ):
        B.boxs(-w, w, -w, w, z0, z1, M[mat])
    for s in (-1, 1):
        for t in (-1, 1):
            B.tube((s * 2.6, t * 2.6, 12.08), (s * 1.7, t * 1.7, 14.95), 0.05, M["Rail"])
    for normal in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        f = Facade(B, normal, -h)
        f.box(0, 11.47, 6.1, 0.91, 0.087, 0.09, M["BannerNavy"])
        f.sign("NORTHSTAR", 0, 11.48, 3.92, 0.475, 0.105, M["LightFixture"])
        f.sign("20:00", 0, 9.85, 2.46, 0.85, 0.025, M["ScoreClock"])
        f.sign("INTERMISSION", 0, 8.895, 2.41, 0.232, 0.025, M["Ribbon"])
        for s, name, key in ((-1, "HOME", "ScoreAway"), (1, "AWAY", "ScoreHome")):
            f.star(2.53 * s, 11.48, 0.375, 0.105, M["Ribbon"], M["LightFixture"])
            f.box(s * 2.16, 10.9, 1.34, 0.068, 0.044, 0.05, M[key])
            f.sign(name, s * 2.16, 10.53, 1.16, 0.303, 0.025, M["LightFixture"])
            f.sign("0", s * 2.16, 9.49, 0.76, 1.13, 0.025, M[key])
            f.box(s * 2.966, 9.74, 0.094, 2.56, 0.076, 0.09, M["Duct"])
    return B.build()


def build_decor(M):
    B = MB("Concourse")
    for normal in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        end = normal[0] != 0
        length, distance, bays = (ROOM_Y, ROOM_X, 6) if end else (ROOM_X, ROOM_Y, 10)
        f = Facade(B, normal, distance)
        # Dark recessed concourse below a continuous, cantilevered ribbon fascia.
        f.panel(0, 5.73, length * 2, 3.47, 0.015, M["WallLow"])
        f.box(0, 7.395, length * 2, 0.965, 1.19, 1.2, M["BannerNavy"])
        f.box(0, 7.89, length * 2, 0.095, 1.24, 1.26, M["Duct"])
        for z, mat in ((7.08, "Ribbon"), (7.73, "BannerTeal")):
            f.panel(0, z, length * 2, 0.075, 1.208, M[mat])
        width = 2 * length / bays
        for i in range(bays):
            u = -length + width * (i + 0.5)
            f.box(u - width / 2, 10.74, 0.33, 8.4, 0.45, 0.47, M["Steel"])
            f.box(u, 5.39, 3.94, 2.64, 0.16, 0.17, M["Steel"])
            f.panel(u, 5.34, 3.72, 2.55, 0.182, M["ScoreDark"])
            for dx in (-0.89, 0.89):
                f.panel(u + dx, 5.61, 1.56, 1.34, 0.194, M["SuiteGlass"])
                f.panel(u + dx, 4.8, 1.39, 0.06, 0.201, M["Duct"])
            f.panel(u, 6.509, 1.045, 0.205, 0.215, M["ExitSign"])
            f.sign(
                str(101 + i + (0 if normal[0] + normal[1] > 0 else 20) + (10 if end else 0)),
                u,
                7.407,
                1.035,
                0.369,
                1.222,
                M["LightFixture"],
            )
            for s in (-1, 1):
                f.panel(u + s * 2.57, 7.4, 2.85, 0.06, 1.215, M["BannerTeal"])
            # Clerestory windows, deep sills and mullions.
            f.box(u, 12.67, width - 0.27, 2.69, 0.168, 0.175, M["Steel"])
            for j in range(6):
                x = u + (j - 2.5) * (width - 0.48) / 6
                f.panel(x, 12.45, (width - 0.48) / 6 - 0.095, 1.91, 0.194, M["Skylight"])
                f.panel(x, 13.67, (width - 0.48) / 6 - 0.095, 0.366, 0.194, M["SuiteGlass"])
            f.box(u, 11.31, width - 0.18, 0.138, 0.495, 0.48, M["Duct"])

        if end:
            f.box(0, 9.62, 24.5, 3.08, 0.63, 0.55, M["BannerNavy"])
            f.sign("NORTHSTAR", 0.97, 9.92, 16.02, 1.344, 0.66, M["LightFixture"])
            f.sign("ICE ARENA", 0.97, 8.745, 6.176, 0.496, 0.66, M["Ribbon"])
            f.star(-9.09, 9.62, 1.365, 0.66, M["Ribbon"], M["LightFixture"])
            for s in (-1, 1):
                for j in range(5):
                    u = s * (13.5 + 1.83 * j)
                    f.shape(
                        [(u - 1, 8.18), (u + 0.18, 8.18), (u + 1, 11.04), (u - 0.18, 11.04)],
                        0.146,
                        M["BannerTeal" if j % 2 else "BannerNavy"],
                    )
        else:
            # Retired-number pennants hung clear of the walls.
            for i, number in enumerate(("04", "12", "19", "23", "31", "44", "52", "66", "71", "88")):
                u = (i - 4.5) * width
                mat = M[("BannerNavy", "BannerRed", "BannerNavy", "BannerTeal")[i % 4]]
                f.box(u, 12.14, 3.46, 0.088, 2.08, 0.16, M["Rail"])
                for s in (-1, 1):
                    f.box(u + s * 1.21, 13.55, 0.052, 2.83, 2.024, 0.052, M["Steel"])
                f.shape(
                    [(u - 1.52, 12.121), (u - 1.52, 8.913), (u, 8.143), (u + 1.52, 8.913), (u + 1.52, 12.121)],
                    2.018,
                    mat,
                )
                f.star(u, 11.504, 0.439, 2.043, M["BoardWhite"], M["Kick"])
                f.sign(number, u, 10.115, 1.917, 1.51, 2.046, M["BoardWhite"])
                for z, height in ((9.083, 0.092), (8.925, 0.049)):
                    f.panel(u, z, 3.031, height, 2.04, M["Kick"])
    return B.build()


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    M = {
        "BoardWhite": make_mat("BoardWhite", 0xF1F4F6, 0.5),
        "Kick": make_mat("KickPlate", 0xE8BE1A, 0.6),
        "Cap": make_mat("CapRail", 0x1E4FA3, 0.5),
        "Gate": make_mat("GatePanel", 0xD2562B, 0.6),
        "GateCap": make_mat("GateCap", 0x333D46, 0.6),
        "Stanchion": make_mat("Stanchion", 0x8D979F, 0.4, 0.8),
        "Glass": make_mat("Glass", 0xADDFFB, 0.12, alpha=0.12),
        "PartitionGrey": make_mat("Partition", 0xA9B4BD),
        "PenaltyRed": make_mat("PenaltyWall", 0xB7343F),
        "BenchFloor": make_mat("BoothFloor", 0x4C5B68),
        "BenchSeat": make_mat("BenchSeat", 0x1F7A80),
        "Desk": make_mat("Desk", 0x2B3F58),
        "StandConcrete": make_mat("StandConcrete", 0x54637B),
        "SeatNavy": make_mat("SeatNavy", 0x163263),
        "SeatTeal": make_mat("SeatTeal", 0x1BB8BC),
        "SeatBlue": make_mat("SeatBlue", 0x295897),
        "Rail": make_mat("Rail", 0xB5CBD8, 0.4, 0.32),
        "GateFrame": make_mat("GateFrame", 0x2E3842),
        "TunnelWall": make_mat("TunnelWall", 0x56616B),
        "GarageDoor": make_mat("GarageDoor", 0xE2A92B),
        "FloorUnderIce": make_mat("FloorUnderIce", 0x8A939B),
        "Concrete": make_mat("Concrete", 0xBCC2C8),
        "Roof": make_mat("Roof", 0x435671),
        "WallLow": make_mat("WallLow", 0x28425F),
        "WallHigh": make_mat("WallHigh", 0x90A8C1),
        "Steel": make_mat("Steel", 0x556D83, 0.5, 0.33),
        "LightFixture": make_mat("LightFixture", 0xFFFFFF, 0.5, emit=0xFFF7E6, strength=3.0),
        "ScoreDark": make_mat("ScoreboardDark", 0x12161B),
        "ScoreHome": make_mat("ScoreHome", 0xFF5A3C, emit=0xFF5A3C, strength=2.0),
        "ScoreAway": make_mat("ScoreAway", 0x3CD2FF, emit=0x3CD2FF, strength=2.0),
        "ScoreClock": make_mat("ScoreClock", 0xFFC23C, emit=0xFFC23C, strength=2.0),
        "BannerNavy": make_mat("BannerNavy", 0x163263),
        "BannerTeal": make_mat("BannerTeal", 0x1BB8BC),
        "BannerRed": make_mat("BannerRed", 0xD33D46),
        "Skylight": make_mat("Skylight", 0xBFE4FF, emit=0xA3D8FF, strength=1.37),
        "SuiteGlass": make_mat("SuiteGlass", 0x385A79, 0.25, emit=0x315175, strength=0.6),
        "Ribbon": make_mat("Ribbon", 0x17B9C7, emit=0x21D2E0, strength=1.55),
        "Duct": make_mat("Duct", 0x8FA9BF, 0.44, 0.32),
        "ExitSign": make_mat("ExitSign", 0x1FBF5A, emit=0x1FBF5A, strength=2.0),
    }
    pts = ring_pts()
    build_boards_glass(M, pts)
    build_gate_doors(M)
    build_booths(M)
    build_bleachers(M)
    build_garage(M)
    build_shell(M, pts)
    build_scoreboard(M)
    build_decor(M)


def export():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_gpu_instances=True,
        export_vertex_color="ACTIVE",
        export_cameras=False,
        export_lights=False,
    )


def check_intrusion():
    bad = []
    bpy.context.view_layer.update()
    for o in bpy.data.objects:
        if o.type != "MESH":
            continue
        # Printed graphics sit up to 5 mm off the boards to prevent depth flicker.
        tol = 0.006 if o.name == "BoardDecals" else 1e-4
        for v in o.data.vertices:
            p = o.matrix_world @ v.co
            if 0.001 < p.z < 3.0 and inside_outline(p.x, p.y, tol=tol):
                bad.append((o.name, tuple(round(c, 3) for c in p)))
                break
    return bad


if __name__ == "__main__":
    build()
    bad = check_intrusion()
    if bad:
        raise ValueError(f"Arena geometry inside the rink: {bad}")
    print("Rink clearance check passed")
    export()
    tris = sum(len(p.vertices) - 2 for o in bpy.data.objects if o.type == "MESH" for p in o.data.polygons)
    print("TRIS:", tris)
