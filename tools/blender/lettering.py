"""Fit Blender's bundled vector font to sign faces, without external font files."""

from functools import lru_cache

import bpy
from mathutils import Vector


@lru_cache(None)
def glyphs(text):
    curve = bpy.data.curves.new("Sign", "FONT")
    curve.body = text
    curve.resolution_u = 3
    curve.space_character = 1.12
    obj = bpy.data.objects.new("Sign", curve)
    bpy.context.scene.collection.objects.link(obj)
    evaluated = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    xs, ys = zip(*[(v.co.x, v.co.y) for v in mesh.vertices])
    x0, y0 = min(xs), min(ys)
    w, h = max(xs) - x0, max(ys) - y0
    points = [((x - x0) / w - 0.5, (y - y0) / h - 0.5) for x, y in zip(xs, ys)]
    triangles = [[points[i] for i in f.vertices] for f in mesh.loop_triangles if f.normal.z > 0]
    evaluated.to_mesh_clear()
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.curves.remove(curve)
    return triangles


def lettering(text, center, width, height, right=(1, 0, 0), up=(0, 0, 1)):
    origin = Vector(center)
    u, v = Vector(right) * width, Vector(up) * height
    for triangle in glyphs(text):
        yield [origin + u * x + v * y for x, y in triangle]
