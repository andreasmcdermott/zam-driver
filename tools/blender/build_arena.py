import bpy
import math
import os
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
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
        v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
             (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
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


def ring_pts():
    pts = []

    def arc(cx, cy, a0):
        for i in range(ARC_N + 1):
            t = math.radians(a0 + 90 * i / ARC_N)
            n = (math.cos(t), math.sin(t))
            pts.append(dict(p=(cx + R * n[0], cy + R * n[1]), n=n, arc=i))

    def line(vals, fn, n):
        for s in vals:
            pts.append(dict(p=fn(s), n=n, arc=None))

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
    return (a["arc"] is None and b["arc"] is None and abs(a["p"][0] + HX) < 1e-6
            and abs(b["p"][0] + HX) < 1e-6 and abs(a["p"][1]) <= 1.5 + 1e-6 and abs(b["p"][1]) <= 1.5 + 1e-6)


def build_boards_glass(M, pts):
    B = MB("Boards")
    G = MB("Glass")
    n = len(pts)
    for i in range(n):
        a, b = pts[i], pts[(i + 1) % n]
        gate = is_gate(a, b)
        bands = [(FLOOR_Z, 1.0, M["Gate"])] if gate else [(FLOOR_Z, 0.2, M["Kick"]), (0.2, 1.0, M["BoardWhite"])]
        for z0, z1, m in bands:
            B.quad(at(b, 0, z0), at(a, 0, z0), at(a, 0, z1), at(b, 0, z1), m)
        B.quad(at(a, BOARD_T, FLOOR_Z), at(b, BOARD_T, FLOOR_Z), at(b, BOARD_T, 1.0), at(a, BOARD_T, 1.0), M["BoardWhite"])
        cap = M["GateCap"] if gate else M["Cap"]
        B.quad(at(b, 0, 1.0), at(a, 0, 1.0), at(a, 0, CAP_H), at(b, 0, CAP_H), cap)
        B.quad(at(a, CAP_T, 1.0), at(b, CAP_T, 1.0), at(b, CAP_T, CAP_H), at(a, CAP_T, CAP_H), cap)
        B.quad(at(a, CAP_T, CAP_H), at(b, CAP_T, CAP_H), at(b, 0, CAP_H), at(a, 0, CAP_H), cap)
        B.quad(at(a, BOARD_T, 1.0), at(b, BOARD_T, 1.0), at(b, CAP_T, 1.0), at(a, CAP_T, 1.0), cap)
        if not gate:
            ha, hb = pt_height(a), pt_height(b)
            g = 0.06
            G.quad(at(a, g, CAP_H), at(b, g, CAP_H), at(b, g, hb), at(a, g, ha), M["Glass"])
            G.quad(at(b, g, CAP_H), at(a, g, CAP_H), at(a, g, ha), at(b, g, hb), M["Glass"])
        pa = a
        if (pa["arc"] is None) or pa["arc"] % 3 == 0:
            c = at(pa, 0.12, 0)
            B.boxs(c[0] - 0.04, c[0] + 0.04, c[1] - 0.04, c[1] + 0.04, CAP_H, pt_height(pa), M["Stanchion"])
    return B.build(), G.build()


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

    booth(Bn, -10.5, -2.0, -1, M["PartitionGrey"], M["BenchFloor"], M["BenchSeat"])
    booth(Bn, 2.0, 10.5, -1, M["PartitionGrey"], M["BenchFloor"], M["BenchSeat"])
    booth(Pn, -7.5, -2.0, 1, M["PenaltyRed"], M["BenchFloor"], M["BenchSeat"], wall_h=1.1)
    booth(Pn, 2.0, 7.5, 1, M["PenaltyRed"], M["BenchFloor"], M["BenchSeat"], wall_h=1.1)
    booth(Pn, -1.5, 1.5, 1, M["PartitionGrey"], M["BenchFloor"], M["Desk"], wall_h=1.1, desk=True)
    return Bn.build(), Pn.build()


def sections(r0, r1, n, aisle=1.6):
    sw = (r1 - r0 - (n - 1) * aisle) / n
    return [(r0 + k * (sw + aisle), r0 + k * (sw + aisle) + sw) for k in range(n)]


def build_bleachers(M):
    B = MB("Bleachers")
    seat_cycle = [M["SeatNavy"], M["SeatTeal"], M["SeatRed"], M["SeatTeal"]]
    ENDU = HY + 10.15

    def stand(axis, sg, front, wall, regions):
        def bx(u0, u1, d0, d1, z0, z1, m):
            if axis == "y":
                B.boxs(u0, u1, sg * (front + d0), sg * (front + d1), z0, z1, m)
            else:
                B.boxs(sg * (front + d0), sg * (front + d1), u0, u1, z0, z1, m)

        si = 0
        for (r0, r1, n) in regions:
            for k in range(ROWS):
                bx(r0, r1, k * RUN, (k + 1) * RUN, FLOOR_Z, (k + 1) * RISE, M["StandConcrete"])
            bx(r0, r1, STAND_BACK, wall - front, FLOOR_Z, ROWS * RISE, M["StandConcrete"])
            for s0, s1 in sections(r0, r1, n):
                sm = seat_cycle[si % len(seat_cycle)]
                si += 1
                for k in range(ROWS):
                    zt = (k + 1) * RISE
                    bx(s0, s1, k * RUN + 0.45, k * RUN + 0.8, zt, zt + 0.4, sm)
                bx(s0, s1, -0.2, -0.14, 0.98, 1.04, M["Rail"])
                bx(s0, s1, -0.2, -0.14, 0.5, 0.54, M["Rail"])
                cnt = max(1, int((s1 - s0) / 3.0))
                for j in range(cnt + 1):
                    u = s0 + (s1 - s0) * j / cnt
                    bx(u - 0.03, u + 0.03, -0.2, -0.14, FLOOR_Z, 1.04, M["Rail"])

    stand("y", 1, LONG_FRONT, ROOM_Y, [(-33.0, 33.0, 6)])
    stand("y", -1, LONG_FRONT, ROOM_Y, [(-33.0, 33.0, 6)])
    stand("x", 1, END_FRONT, ROOM_X, [(-ENDU, ENDU, 4)])
    stand("x", -1, END_FRONT, ROOM_X, [(-ENDU, -TUNNEL_HALF, 2), (TUNNEL_HALF, ENDU, 2)])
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
            poly.append((math.copysign(X, qa[0] if xa else qb[0]), math.copysign(Y, qa[1] if not xa else qb[1]), FLOOR_Z))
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

    for xi in range(-7, 8, 2):
        for yi in (-18.0, -9.0, 0.0, 9.0, 18.0):
            x = 5.0 * xi
            if abs(x) < 4 and abs(yi) < 4:
                continue
            B.boxs(x - 0.9, x + 0.9, yi - 0.3, yi + 0.3, 14.5, 14.95, M["LightFixture"])
    return B.build()


def build_scoreboard(M):
    B = MB("Scoreboard")
    z0, z1, h = 9.6, 12.0, 2.1
    B.boxs(-h, h, -h, h, z0, z1, M["ScoreDark"])
    B.boxs(-0.1, 0.1, -h, h, z1, z1 + 0.2, M["ScoreDark"])
    for sy in (-1.6, 1.6):
        B.boxs(-0.04, 0.04, sy - 0.04, sy + 0.04, z1 + 0.2, 13.4, M["ScoreDark"])
    for nx, ny in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        tx, ty = -ny, nx
        for u, zc, w, hh, key in ((-1.0, 11.0, 1.4, 1.0, "ScoreHome"), (1.0, 11.0, 1.4, 1.0, "ScoreAway"),
                                  (0.0, 10.2, 1.2, 0.5, "ScoreClock")):
            cx, cy = nx * (h + 0.03) + tx * u, ny * (h + 0.03) + ty * u
            hx = 0.03 if nx else w / 2
            hy = 0.03 if ny else w / 2
            B.boxs(cx - hx, cx + hx, cy - hy, cy + hy, zc - hh / 2, zc + hh / 2, M[key])
    return B.build()


def build_decor(M):
    B = MB("Banners")
    cols = [M["BannerNavy"], M["BannerTeal"], M["BannerRed"]]
    for sy in (-1, 1):
        for k, x in enumerate(range(-32, 33, 8)):
            y = sy * (ROOM_Y - 0.03)
            B.facing([(x - 1.2, y, 8.5), (x + 1.2, y, 8.5), (x + 1.2, y, 12.5), (x - 1.2, y, 12.5)],
                     cols[(k + (sy > 0)) % 3], (0, -sy, 0))
        for x in (-36.0, 36.0):
            B.boxs(x - 0.5, x + 0.5, sy * (ROOM_Y - 0.1), sy * (ROOM_Y - 0.03), 5.6, 5.95, M["ExitSign"])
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
        "Glass": make_mat("Glass", 0xBFE2F5, 0.05, alpha=0.2),
        "PartitionGrey": make_mat("Partition", 0xA9B4BD),
        "PenaltyRed": make_mat("PenaltyWall", 0xB7343F),
        "BenchFloor": make_mat("BoothFloor", 0x4C5B68),
        "BenchSeat": make_mat("BenchSeat", 0x1F7A80),
        "Desk": make_mat("Desk", 0x2B3F58),
        "StandConcrete": make_mat("StandConcrete", 0x9AA4AD),
        "SeatNavy": make_mat("SeatNavy", 0x1D3D78),
        "SeatTeal": make_mat("SeatTeal", 0x1C8C92),
        "SeatRed": make_mat("SeatRed", 0xB23440),
        "Rail": make_mat("Rail", 0x6F7A84, 0.4, 0.7),
        "GateFrame": make_mat("GateFrame", 0x2E3842),
        "TunnelWall": make_mat("TunnelWall", 0x56616B),
        "GarageDoor": make_mat("GarageDoor", 0xE2A92B),
        "FloorUnderIce": make_mat("FloorUnderIce", 0x8A939B),
        "Concrete": make_mat("Concrete", 0xBCC2C8),
        "Roof": make_mat("Roof", 0x59646F),
        "WallLow": make_mat("WallLow", 0x28425F),
        "WallHigh": make_mat("WallHigh", 0xCFD6DC),
        "Steel": make_mat("Steel", 0x45515C, 0.5, 0.6),
        "LightFixture": make_mat("LightFixture", 0xFFFFFF, 0.5, emit=0xFFF7E6, strength=3.0),
        "ScoreDark": make_mat("ScoreboardDark", 0x12161B),
        "ScoreHome": make_mat("ScoreHome", 0xFF5A3C, emit=0xFF5A3C, strength=2.0),
        "ScoreAway": make_mat("ScoreAway", 0x3CD2FF, emit=0x3CD2FF, strength=2.0),
        "ScoreClock": make_mat("ScoreClock", 0xFFC23C, emit=0xFFC23C, strength=2.0),
        "BannerNavy": make_mat("BannerNavy", 0x1D3D78),
        "BannerTeal": make_mat("BannerTeal", 0x1C8C92),
        "BannerRed": make_mat("BannerRed", 0xB23440),
        "ExitSign": make_mat("ExitSign", 0x1FBF5A, emit=0x1FBF5A, strength=2.0),
    }
    pts = ring_pts()
    build_boards_glass(M, pts)
    build_booths(M)
    build_bleachers(M)
    build_garage(M)
    build_shell(M, pts)
    build_scoreboard(M)
    build_decor(M)


def export():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_apply=True,
                              export_cameras=False, export_lights=False)


def check_intrusion():
    bad = []
    for o in bpy.data.objects:
        for v in o.data.vertices:
            p = o.matrix_world @ v.co
            if 0.001 < p.z < 3.0 and inside_outline(p.x, p.y):
                bad.append((o.name, tuple(round(c, 3) for c in p)))
                break
    return bad


if __name__ == "__main__":
    build()
    bad = check_intrusion()
    print("INTRUSIONS:", bad)
    export()
    tris = sum(len(p.vertices) - 2 for o in bpy.data.objects for p in o.data.polygons)
    print("TRIS:", tris)
