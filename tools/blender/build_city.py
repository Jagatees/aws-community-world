"""Cloud City models. Reproducible:
    D:\\Blender\\blender.exe -b -P tools/blender/build_city.py

Authored in Blender space (Z up, front = -Y), exported as glTF (+Y up, front = +Z).
Writes public/models/city/*.glb + manifest.json and fails if the models contract is broken.
No official AWS logos: every sign is a generic pictogram.
"""
import json
import math
import random
import re
import struct
from contextlib import contextmanager
from pathlib import Path

import bpy
from mathutils import Matrix, Vector, noise
from mathutils.geometry import tessellate_polygon

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public" / "models" / "city"
TAU = math.tau

# ---------------------------------------------------------------- materials
COLORS = {
    # name: (hex, roughness, emissive strength)
    "plum": ("#3d2560", .7, 0), "purple": ("#7650c4", .6, 0), "lavender": ("#b9a0f0", .6, 0),
    "navy": ("#262b55", .6, 0), "teal": ("#1ea39d", .5, 0), "teal_dark": ("#12676f", .6, 0),
    "mint": ("#86dcc9", .6, 0), "gold": ("#f4b63f", .35, 0), "orange": ("#f08a3c", .55, 0),
    "coral": ("#ee6670", .55, 0), "pink": ("#f49ac2", .6, 0), "cream": ("#f8ead4", .7, 0),
    "white": ("#fdfbff", .35, 0), "blue": ("#4a78e0", .5, 0), "sky": ("#8ec5f5", .6, 0),
    "leaf": ("#48a777", .8, 0), "leaf_light": ("#93cf6e", .8, 0), "wood": ("#9a6248", .8, 0),
    "rock": ("#72507f", .9, 0), "rock_dark": ("#4a3264", .9, 0), "rock_light": ("#95699a", .9, 0),
    "ground": ("#675590", .85, 0), "ground_alt": ("#72609c", .85, 0), "ink": ("#17182e", .3, 0),
    "glow": ("#ffd47d", .5, .9), "glow_cyan": ("#7cf2ff", .5, .9), "glow_pink": ("#ff86cf", .5, .9),
    "glow_green": ("#93ffb0", .5, .9), "kiro": ("#ffffff", .35, 0),
}
MATS = {}


def linear(hex_color):
    out = []
    for i in (1, 3, 5):
        c = int(hex_color[i:i + 2], 16) / 255
        out.append(c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4)
    return (*out, 1.0)


def material(name):
    if name in MATS:
        return MATS[name]
    hex_color, rough, glow = COLORS[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = linear(hex_color)
    bsdf.inputs["Roughness"].default_value = rough
    if glow:
        bsdf.inputs["Emission Color"].default_value = linear(hex_color)
        bsdf.inputs["Emission Strength"].default_value = glow
    if name == "kiro":
        bsdf.inputs["Emission Color"].default_value = linear("#bda7ef")
        bsdf.inputs["Emission Strength"].default_value = .18
    mat.use_backface_culling = True
    MATS[name] = mat
    return mat


# ---------------------------------------------------------------- mesh builder
class Builder:
    """Collects primitives (with their own corner normals) into one mesh."""

    def __init__(self):
        self.verts, self.faces, self.normals, self.mats = [], [], [], []
        self.slots = []
        self.stack = [Matrix.Identity(4)]

    @contextmanager
    def at(self, x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1):
        local = (Matrix.Translation((x, y, z)) @ Matrix.Rotation(rz, 4, "Z") @ Matrix.Rotation(ry, 4, "Y")
                 @ Matrix.Rotation(rx, 4, "X") @ Matrix.Scale(s, 4))
        self.stack.append(self.stack[-1] @ local)
        try:
            yield
        finally:
            self.stack.pop()

    def add(self, verts, faces, normals, mat):
        """normals: one list of corner normals per face, or None for flat faces."""
        matrix = self.stack[-1]
        rotation = matrix.to_3x3().inverted().transposed()
        base = len(self.verts)
        world = [matrix @ Vector(v) for v in verts]
        self.verts += world
        if mat not in self.slots:
            self.slots.append(mat)
        slot = self.slots.index(mat)
        for index, face in enumerate(faces):
            points = [world[i] for i in face]
            flat = Vector()
            for i, p in enumerate(points):
                q = points[(i + 1) % len(points)]
                flat += Vector(((p.y - q.y) * (p.z + q.z), (p.z - q.z) * (p.x + q.x), (p.x - q.x) * (p.y + q.y)))
            if flat.length < 1e-10:
                continue
            flat.normalize()
            if normals is None:
                corner = [flat] * len(face)
            else:
                corner = [(rotation @ Vector(n)).normalized() for n in normals[index]]
                if sum((n.dot(flat) for n in corner)) < 0:  # keep winding facing the normals
                    face, corner = face[::-1], corner[::-1]
            self.faces.append([base + i for i in face])
            self.normals.append(corner)
            self.mats.append(slot)

    def object(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts, [], self.faces)
        for slot in self.slots:
            mesh.materials.append(material(slot))
        mesh.polygons.foreach_set("material_index", self.mats)
        mesh.polygons.foreach_set("use_smooth", [True] * len(self.faces))
        mesh.update()
        assert len(mesh.polygons) == len(self.faces)
        mesh.normals_split_custom_set([n for face in self.normals for n in face])
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        return obj

    # ---- primitives
    def box(self, mat, c, size, b=.04, **rot):
        """Chamfered box, centre c. Hardened normals make the chamfer read as a soft bevel."""
        h = [s / 2 for s in size]
        b = 0 if min(size) < .045 else min(b, min(h) * .8)  # slivers need no chamfer
        verts, index, normal = [], {}, []
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    sign = (sx, sy, sz)
                    for axis in range(3):
                        index[(sign, axis)] = len(verts)
                        verts.append([sign[k] * (h[k] if k == axis else h[k] - b) for k in range(3)])
                        normal.append([sign[k] if k == axis else 0 for k in range(3)])
        faces = []
        for axis in range(3):
            u, v = [k for k in range(3) if k != axis]
            for s in (-1, 1):
                ring = []
                for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    sign = [0, 0, 0]
                    sign[axis], sign[u], sign[v] = s, su, sv
                    ring.append(index[(tuple(sign), axis)])
                faces.append(ring)
        for along in range(3):  # 12 edge strips
            u, v = [k for k in range(3) if k != along]
            for su in (-1, 1):
                for sv in (-1, 1):
                    a, d = [0, 0, 0], [0, 0, 0]
                    a[along], d[along] = -1, 1
                    a[u] = d[u] = su
                    a[v] = d[v] = sv
                    faces.append([index[(tuple(a), u)], index[(tuple(d), u)], index[(tuple(d), v)], index[(tuple(a), v)]])
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    faces.append([index[((sx, sy, sz), k)] for k in range(3)])
        # winding: compare with the average corner normal inside add()
        with self.at(*c, **rot):
            self.add(verts, faces, [[normal[i] for i in f] for f in faces], mat)

    def lathe(self, mat, profile, n=20, c=(0, 0, 0), flat=False, closed=False, **rot):
        """profile: (r, z, nr, nz) points (normal optional -> faceted segment)."""
        angles = [TAU * i / n for i in range(n)]
        verts = []
        for point in profile:
            r, z = point[0], point[1]
            verts += [(r * math.cos(a), r * math.sin(a), z) for a in angles]
        faces, normals = [], []
        count = len(profile)
        for j in range(count if closed else count - 1):
            k = (j + 1) % count
            p, q = profile[j], profile[k]
            dr, dz = q[0] - p[0], q[1] - p[1]
            length = math.hypot(dr, dz) or 1
            seg = (dz / length, -dr / length)
            for i in range(n):
                i2 = (i + 1) % n
                ring = [j * n + i, j * n + i2, k * n + i2, k * n + i]
                corner = []
                for row, col in ((p, i), (p, i2), (q, i2), (q, i)):
                    nr, nz = (row[2], row[3]) if len(row) == 4 else seg
                    a = angles[col]
                    corner.append((nr * math.cos(a), nr * math.sin(a), nz))
                if p[0] < 1e-6:
                    ring, corner = ring[1:], corner[1:]
                elif q[0] < 1e-6:
                    ring, corner = ring[:3], corner[:3]
                faces.append(ring)
                normals.append(corner)
        with self.at(*c, **rot):
            self.add(verts, faces, None if flat else normals, mat)

    def cyl(self, mat, c, r, h, r2=None, n=16, b=.04, **rot):
        """Chamfered cylinder / cone frustum standing on c."""
        r2 = r if r2 is None else r2
        b = min(b, h * .3, max(min(r, r2), .02) * .5)
        slope = math.atan2(r - r2, h)
        if r < .13 and r2 > 0:  # thin posts: a chamfer is invisible and costs triangles
            side = (math.cos(slope), math.sin(slope))
            with self.at(*c, **rot):
                self.lathe(mat, [(r, 0, *side), (r2, h, *side)], n)
                self.lathe(mat, [(r2, h, 0, 1), (0, h, 0, 1)], n)
                if c[2] > .3:
                    self.lathe(mat, [(0, 0, 0, -1), (r, 0, 0, -1)], n)
            return
        side = (math.cos(slope), math.sin(slope))
        top = [(r2 - b, h, 0, 1), (0, h, 0, 1)] if r2 > 0 else [(0, h, *side)]
        profile = [(0, 0, 0, -1), (r - b, 0, 0, -1), (r, b, *side)]
        if r2 > 0:
            profile += [(r2, h - b, *side)]
        self.lathe(mat, profile + top, n, c, **rot)

    def ball(self, mat, c, r, n=12, rings=8, sz=1.0, dome=False, **rot):
        if r < .13 and n <= 12:
            n, rings = min(n, 6), min(rings, 4)
        start = 0 if dome else -math.pi / 2
        steps = rings // 2 if dome else rings
        profile = []
        for i in range(steps + 1):
            a = start + (math.pi / 2 - start) * i / steps
            nr, nz = math.cos(a), math.sin(a) / sz
            length = math.hypot(nr, nz)
            profile.append((max(r * math.cos(a), 0) if abs(math.cos(a)) > 1e-6 else 0,
                            r * math.sin(a) * sz, nr / length, nz / length))
        if dome:
            profile = [(0, 0, 0, -1), (r, 0, 0, -1)] + profile
        self.lathe(mat, profile, n, c, **rot)

    def torus(self, mat, c, radius, tube, n=24, sides=6, **rot):
        profile = []
        for i in range(sides):
            a = TAU * i / sides
            profile.append((radius + tube * math.cos(a), tube * math.sin(a), math.cos(a), math.sin(a)))
        self.lathe(mat, profile, n, c, closed=True, **rot)

    def tube(self, mat, points, r, sides=6):
        points = [Vector(p) for p in points]
        verts, rings = [], []
        u = None
        for i, p in enumerate(points):
            tangent = (points[min(i + 1, len(points) - 1)] - points[max(i - 1, 0)]).normalized()
            if u is None:
                u = tangent.orthogonal().normalized()
            u = (u - tangent * u.dot(tangent)).normalized()
            v = tangent.cross(u)
            ring = []
            for k in range(sides):
                d = u * math.cos(TAU * k / sides) + v * math.sin(TAU * k / sides)
                ring.append(d)
                verts.append(p + d * r)
            rings.append(ring)
        faces, normals = [], []
        for i in range(len(points) - 1):
            for k in range(sides):
                k2 = (k + 1) % sides
                faces.append([i * sides + k, i * sides + k2, (i + 1) * sides + k2, (i + 1) * sides + k])
                normals.append([rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]])
        for end, other in ((0, 1), (len(points) - 1, len(points) - 2)):
            out = (points[end] - points[other]).normalized()
            faces.append([end * sides + k for k in range(sides)])
            normals.append([out] * sides)
        self.add(verts, faces, normals, mat)

    def prism(self, mat, outline, depth, c=(0, 0, 0), b=0, **rot):
        """2D outline (x, z) extruded along Y, centred on c; front faces -Y. Flat shaded."""
        area = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(outline, outline[1:] + outline[:1]))
        pts = [Vector((x, z)) for x, z in (outline if area > 0 else outline[::-1])]
        count = len(pts)
        inset = []
        for i, p in enumerate(pts):
            e1, e2 = (p - pts[i - 1]).normalized(), (pts[(i + 1) % count] - p).normalized()
            n1, n2 = Vector((-e1.y, e1.x)), Vector((-e2.y, e2.x))
            miter = (n1 + n2) / max(1 + n1.dot(n2), .5)
            inset.append(p + miter * b)
        d = depth / 2
        if b:
            layers = [(-d, inset), (-d + b, pts), (d - b, pts), (d, inset)]
        else:
            layers = [(-d, pts), (d, pts)]
        verts = [(p.x, y, p.y) for y, ring in layers for p in ring]
        faces, normals = [], []
        for layer in range(len(layers) - 1):
            for i in range(count):
                j = (i + 1) % count
                e = (pts[j] - pts[i]).normalized()
                out = Vector((e.y, 0, -e.x))
                if b and layer == 0:
                    out = (out + Vector((0, -1, 0))).normalized()
                if b and layer == 2:
                    out = (out + Vector((0, 1, 0))).normalized()
                faces.append([layer * count + i, layer * count + j, (layer + 1) * count + j, (layer + 1) * count + i])
                normals.append([out] * 4)
        for layer, ny in ((0, -1), (len(layers) - 1, 1)):
            ring = layers[layer][1]
            for tri in tessellate_polygon([[Vector((p.x, p.y, 0)) for p in ring]]):
                faces.append([layer * count + i for i in tri])
                normals.append([(0, ny, 0)] * 3)
        with self.at(*c, **rot):
            self.add(verts, faces, normals, mat)

    def poly(self, mat, points, normal=(0, 0, 1)):
        self.add(points, [list(range(len(points)))], [[normal] * len(points)], mat)


# ---------------------------------------------------------------- shared details
def star(r, inner=.45, n=5):
    return [((r if i % 2 == 0 else r * inner) * math.sin(math.pi * i / n),
             (r if i % 2 == 0 else r * inner) * math.cos(math.pi * i / n)) for i in range(n * 2)]


def arc(cx, cz, r, a0, a1, n):
    return [(cx + r * math.cos(a0 + (a1 - a0) * i / n), cz + r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]


BOLT = [(.05, .34), (-.19, -.03), (-.02, -.03), (-.08, -.34), (.19, .07), (.02, .07), (.13, .34)]


def plinth(m, accent="gold", top="cream", size=2.52):
    m.box("plum", (0, 0, .06), (size, size, .12), .04)
    m.box(accent, (0, 0, .135), (size - .14, size - .14, .03), .012)
    m.box(top, (0, 0, .16), (size - .26, size - .26, .04), .015)
    return .18


def window(m, x, y, z, w=.26, h=.32, frame="cream", glass="glow"):
    """Window on a front (-Y) facing wall at depth y."""
    m.box(frame, (x, y, z), (w + .08, .06, h + .08), .02)
    m.box(glass, (x, y - .03, z), (w, .03, h), .008)
    m.box(frame, (x, y - .05, z), (.025, .02, h), .005)
    m.box(frame, (x, y - .05, z), (w, .02, .025), .005)
    m.box(frame, (x, y - .05, z - h / 2 - .06), (w + .14, .11, .04), .012)


def round_window(m, c, r, frame="gold", glass="glow", **rot):
    with m.at(*c, **rot):
        m.torus(frame, (0, 0, 0), r, r * .2, 14, 6, rx=math.pi / 2)
        m.cyl(glass, (0, .02, 0), r, .04, n=14, b=.005, rx=math.pi / 2)
        m.box(frame, (0, -.02, 0), (r * 2, .02, .025), .005)
        m.box(frame, (0, -.02, 0), (.025, .02, r * 2), .005)


def door(m, x, y, z0, w=.42, h=.62, mat="plum"):
    shape = [(-w / 2, 0), (w / 2, 0)] + arc(0, h - w / 2, w / 2, 0, math.pi, 8)
    frame = [(px * 1.22, pz * 1.07) for px, pz in shape]
    m.prism("gold", frame, .05, (x, y, z0))
    m.prism(mat, shape, .05, (x, y - .025, z0))
    m.ball("glow", (x + w * .28, y - .07, z0 + h * .4), .035, 8, 6)


def awning(m, x, y, z, w=.7, d=.3, a="coral", b="cream", stripes=5):
    """Striped awning sloping forward from the wall plane y, with a scalloped edge."""
    sw = w / stripes
    for i in range(stripes):
        mat = a if i % 2 == 0 else b
        cx = x - w / 2 + sw * (i + .5)
        m.box(mat, (cx, y - d / 2, z), (sw * 1.01, d * 1.12, .05), .012, rx=.42)
        half = [(-sw / 2, .02), (-sw / 2, -.04)] + arc(0, -.04, sw / 2, math.pi, TAU, 5)[1:] + [(sw / 2, .02)]
        m.prism(mat, half, .025, (cx, y - d - .01, z - d * .24))


def string_lights(m, a, b, sag=.15, count=7, wire="ink", size=.045):
    a, b = Vector(a), Vector(b)
    pts = [a.lerp(b, i / 8) - Vector((0, 0, math.sin(math.pi * i / 8) * sag)) for i in range(9)]
    m.tube(wire, pts, .012, 3)
    for i in range(count):
        t = (i + .5) / count
        p = a.lerp(b, t) - Vector((0, 0, math.sin(math.pi * t) * sag + size))
        m.ball(("glow", "glow_pink", "glow_cyan")[i % 3], p, size, 5, 4)


def flag(m, c, h=.5, mat="coral", direction=1):
    x, y, z = c
    m.cyl("cream", c, .022, h, n=6, b=.005)
    m.ball("gold", (x, y, z + h + .02), .04, 8, 6)
    m.prism(mat, [(0, 0), (.3 * direction, -.08), (0, -.18)], .03, (x, y, z + h - .02))


def bush(m, x, y, z, s=1.0):
    for dx, dy, r, mat in ((0, 0, .17, "leaf"), (.16, .02, .12, "leaf_light"), (-.14, -.03, .11, "leaf_light")):
        m.ball(mat, (x + dx * s, y + dy * s, z + r * s * .7), r * s, 7, 4)
    m.ball("pink", (x + .03 * s, y - .13 * s, z + .22 * s), .045 * s, 5, 2)


def lamp(m, x, y, z=0, h=1.0, glow="glow"):
    m.cyl("navy", (x, y, z), .09, .1, n=8)
    m.cyl("navy", (x, y, z), .035, h, n=6, b=.008)
    m.ball(glow, (x, y, z + h + .1), .11, 10, 8)
    m.cyl("gold", (x, y, z + h + .18), .12, .07, r2=.02, n=8)


# ---------------------------------------------------------------- service buildings
def s3(m):
    """A giant storage bucket used as a storehouse, objects heaped on top."""
    z = plinth(m, "teal", "mint")
    height = 1.65
    r0, r1 = .78, 1.04
    radius = lambda t: r0 + (r1 - r0) * t
    m.cyl("teal", (0, 0, z), r0, height, r2=r1, n=28, b=.07)
    for t in (.1, .62):
        m.torus("teal_dark", (0, 0, z + height * t), radius(t) + .005, .045, 28, 6)
    m.torus("gold", (0, 0, z + height), r1 + .01, .085, 28, 8)
    m.cyl("teal_dark", (0, 0, z + height - .01), r1 - .07, .03, n=28, b=.005)
    top = z + height
    m.box("orange", (-.42, -.18, top + .2), (.42, .42, .42), .05, rz=.35, ry=.16)
    m.box("pink", (.4, .16, top + .17), (.36, .36, .36), .05, rz=-.3)
    m.ball("gold", (.18, -.38, top + .2), .22, 14, 10)
    m.cyl("purple", (-.08, .33, top), .17, .5, n=14, rx=-.15)
    m.box("cream", (.02, -.02, top + .36), (.36, .05, .48), .015, ry=-.18, rz=.15)  # a file
    for k in range(3):
        m.box("blue", (.02 - k * .015, -.055, top + .5 - k * .1), (.22, .02, .035), .005, ry=-.18, rz=.15)
    handle = [(math.cos(a) * (r1 + .06), 0, top - .22 + math.sin(a) * .92) for a in [math.pi * i / 20 for i in range(21)]]
    m.tube("cream", handle, .045, 6)
    for sx in (-1, 1):
        m.cyl("gold", (sx * (r1 + .0), 0, top - .22), .1, .14, n=10, ry=sx * math.pi / 2)
    m.box("coral", (0, 0, top + .9), (.44, .13, .13), .05)
    # porch
    m.box("teal_dark", (0, -.86, z + .39), (.72, .24, .78), .05)
    door(m, 0, -.99, z + .01, .4, .66)
    awning(m, 0, -.94, z + .84, .82, .25, "gold", "cream", 5)
    for a in (-1, 1):
        ang = -math.pi / 2 + a * .82
        r = radius(.58) + .0
        round_window(m, (math.cos(ang) * r, math.sin(ang) * r, z + height * .4), .14, rz=a * .82)
        bush(m, a * .88, -.88, z, .85)
    m.box("cream", (0, -1.005, z + 1.17), (.5, .06, .26), .03)  # "object store" sign: stacked files
    for k, mat in enumerate(("coral", "gold", "blue")):
        m.box(mat, (-.13 + k * .13, -1.045, z + 1.17), (.09, .02, .15), .01)


def lambda_(m):
    """A spark-powered workshop: gable roof, big cog, lightning sign."""
    z = plinth(m, "orange")
    m.box("cream", (-.12, .08, z + .6), (1.72, 1.5, 1.2), .07)
    m.box("wood", (-.12, .08, z + .1), (1.78, 1.56, .2), .04)
    for sx in (-1, 1):
        m.box("wood", (-.12 + sx * .85, -.66, z + .62), (.11, .11, 1.18), .025)
    eave, ridge = z + 1.17, z + 2.02
    m.prism("cream", [(-.86, 0), (.86, 0), (0, .82)], 1.46, (-.12, .08, eave))
    slope = math.atan2(ridge - eave, .98)
    length = math.hypot(.98, ridge - eave) + .06
    for sx in (-1, 1):
        cx = -.12 + sx * .49
        m.box("orange", (cx, .08, (eave + ridge) / 2 + .03), (length, 1.74, .11), .035, ry=sx * slope)
        for k in range(1, 4):
            t = k / 4
            m.box("coral", (-.12 + sx * .98 * t, .08, ridge - (ridge - eave) * t + .1), (.07, 1.77, .05), .015, ry=sx * slope)
    m.cyl("gold", (-.12, .96, ridge + .08), .07, 1.76, n=10, rx=math.pi / 2)
    # lightning medallion in the gable
    m.cyl("plum", (-.12, -.65, z + 1.52), .34, .07, n=24, rx=math.pi / 2)
    m.torus("gold", (-.12, -.72, z + 1.52), .34, .04, 24, 6, rx=math.pi / 2)
    m.prism("glow", BOLT, .07, (-.12, -.75, z + 1.52), b=.012)
    door(m, -.12, -.69, z, .46, .74, "purple")
    window(m, -.66, -.68, z + .62)
    window(m, .42, -.68, z + .62)
    awning(m, -.12, -.68, z + 1.02, .8, .26, "purple", "cream", 5)
    # the cog that does the work
    with m.at(.98, -.12, z + .74, rz=math.pi / 2):
        teeth = []
        for i in range(10):
            for da, r in ((0, .42), (.1, .55), (.3, .55), (.4, .42)):
                a = TAU * i / 10 + da * TAU / 10 * 2
                teeth.append((r * math.cos(a), r * math.sin(a)))
        m.prism("gold", teeth, .14, b=.018)
        m.cyl("orange", (0, -.06, 0), .22, .06, n=18, rx=math.pi / 2)
        m.cyl("plum", (0, -.1, 0), .09, .06, n=12, rx=math.pi / 2)
    m.box("wood", (.52, .45, ridge - .05), (.26, .26, .72), .04)
    m.box("plum", (.52, .45, ridge + .33), (.34, .34, .09), .025)
    for i, r in enumerate((.13, .17, .21)):
        m.ball("white", (.52 + i * .12, .45 + i * .02, ridge + .52 + i * .24), r, 10, 8)
    # anvil and crate
    m.box("navy", (.82, -.9, z + .08), (.2, .16, .16), .03)
    m.box("navy", (.82, -.9, z + .22), (.44, .2, .12), .04)
    m.box("wood", (-.9, -.9, z + .14), (.28, .28, .28), .035, rz=.25)


def dynamodb(m):
    """Key-value vault: a stack of glowing table drums with a golden key."""
    z = plinth(m, "blue", "sky")
    level = z
    for i, (r, h) in enumerate(((1.02, .68), (.95, .64), (.88, .6))):
        m.cyl("blue", (0, 0, level), r, h, n=30, b=.08)
        m.torus("cream", (0, 0, level + h - .09), r + .005, .032, 30, 5)
        for k in range(-2, 3):
            a = -math.pi / 2 + k * .36 + (0 if i == 0 else .0)
            if i == 0 and k == 0:
                continue
            with m.at(math.cos(a) * r, math.sin(a) * r, level + h * .42, rz=k * .36):
                m.box("navy", (0, 0, 0), (.24, .09, .27), .025)
                m.box("glow_cyan" if (i + k) % 2 else "glow", (0, -.05, .03), (.17, .02, .12), .005)
                m.box("gold", (0, -.06, -.08), (.09, .03, .03), .008)
        level += h
        m.cyl("glow_cyan", (0, 0, level - .01), r - .14, .09, n=24, b=.01)
        level += .075
    m.cyl("navy", (0, 0, level), .72, .12, r2=.58, n=24)
    m.ball("sky", (0, 0, level + .11), .56, 20, 10, sz=.6, dome=True)
    door(m, 0, -1.03, z, .36, .54, "navy")
    # the key
    key = level + .68
    m.cyl("gold", (0, 0, level + .36), .06, .2, n=8)
    with m.at(0, 0, key, ry=-.12):
        m.torus("gold", (-.28, 0, 0), .17, .065, 20, 8, rx=math.pi / 2)
        m.box("gold", (.1, 0, 0), (.52, .11, .11), .035)
        m.box("gold", (.22, 0, -.13), (.09, .11, .17), .025)
        m.box("gold", (.35, 0, -.11), (.08, .11, .13), .025)
    for sx in (-1, 1):
        lamp(m, sx * 1.02, -1.02, z, .55, "glow_cyan")


def api_gateway(m):
    """A guarded entrance: two turrets, an arch and a barrier that checks requests."""
    z = plinth(m, "purple")
    for sx in (-1, 1):
        x = sx * .84
        m.cyl("purple", (x, 0, z), .4, 1.78, r2=.34, n=20, b=.06)
        m.torus("gold", (x, 0, z + .22), .395, .04, 20, 5)
        m.torus("gold", (x, 0, z + 1.74), .345, .06, 20, 6)
        m.cyl("cream", (x, 0, z + 1.78), .34, .34, n=16)
        for k in range(4):
            a = -math.pi / 2 + (k - 1.5) * .8
            m.box("glow", (x + math.cos(a) * .34, math.sin(a) * .34, z + 1.95), (.11, .05, .19), .012, rz=(k - 1.5) * .8)
        m.cyl("coral", (x, 0, z + 2.1), .455, .72, r2=0, n=20)
        flag(m, (x, 0, z + 2.76), .36, "gold", -sx)
        round_window(m, (x, -.39, z + 1.18), .11)
        window(m, x, -.4, z + .6, .17, .24)
    # arch
    outer = arc(0, 0, .74, 0, math.pi, 16)
    inner = arc(0, 0, .5, math.pi, 0, 16)
    m.prism("cream", outer + inner, .42, (0, 0, z + 1.12), b=.04)
    m.prism("gold", arc(0, 0, .55, 0, math.pi, 16) + arc(0, 0, .48, math.pi, 0, 16), .46, (0, 0, z + 1.12))
    m.box("plum", (0, -.05, z + 2.0), (1.02, .24, .4), .06)
    for x, mat, turn in ((-.24, "glow_green", 0), (.24, "glow_pink", math.pi)):  # in / out arrows
        arrow = [(-.17, .05), (.01, .05), (.01, .12), (.18, 0), (.01, -.12), (.01, -.05), (-.17, -.05)]
        m.prism(mat, arrow, .05, (x, -.2, z + 2.0), ry=turn)
    string_lights(m, (-.55, -.28, z + 1.9), (.55, -.28, z + 1.9), .16, 6)
    # barrier
    m.cyl("navy", (-.42, -.45, z), .09, .52, n=10)
    m.ball("glow_green", (-.42, -.45, z + .58), .075, 8, 6)
    for k in range(5):
        m.box("coral" if k % 2 == 0 else "cream", (-.3 + k * .17, -.5, z + .44), (.172, .07, .09), .012)
    m.box("navy", (0, .2, z + .02), (.94, 1.5, .03), .01)
    for k in range(4):
        m.box("glow", (0, -.35 + k * .34, z + .045), (.08, .17, .012), .003)
    bush(m, -.95, -.88, z, .9)
    bush(m, .95, -.88, z, .9)


def cloudfront(m):
    """Edge towers: a globe on the origin mast feeding three beacon towers."""
    z = plinth(m, "lavender", "lavender")
    m.cyl("navy", (0, 0, z), .48, .34, r2=.4, n=20)
    m.cyl("purple", (0, 0, z + .3), .25, 1.9, r2=.15, n=14)
    for h in (.75, 1.35):
        m.torus("gold", (0, 0, z + h), .24, .04, 16, 5)
        for k in range(6):
            a = TAU * k / 6
            m.ball("glow", (math.cos(a) * .27, math.sin(a) * .27, z + h), .045, 6, 4)
    globe = z + 2.62
    m.ball("blue", (0, 0, globe), .52, 22, 14)
    rng = random.Random(4)
    for _ in range(11):  # continents
        d = Vector((rng.uniform(-1, 1), rng.uniform(-1, .5), rng.uniform(-.8, .9))).normalized()
        with m.at(*(Vector((0, 0, globe)) + d * .485)):
            with m.at(ry=math.acos(max(-1, min(1, d.z))) * 0, rz=0):
                m.ball("leaf_light", (0, 0, 0), rng.uniform(.08, .16), 8, 6)
    m.torus("glow_cyan", (0, 0, globe), .76, .028, 36, 5, rx=.32, ry=.18)
    m.cyl("gold", (0, 0, z + 2.08), .2, .1, n=12)
    for i, (x, y, h) in enumerate(((-.82, -.72, 1.05), (.84, -.62, 1.35), (.1, .9, 1.6))):
        m.cyl("cream", (x, y, z), .25, h, r2=.17, n=14)
        m.torus("purple", (x, y, z + h * .45), .22, .04, 14, 5)
        m.cyl("navy", (x, y, z + h), .25, .09, n=14)
        m.ball(("glow_cyan", "glow_pink", "glow")[i], (x, y, z + h + .22), .15, 12, 8)
        m.cyl("coral", (x, y, z + h + .34), .24, .24, r2=0, n=14)
        m.box("glow", (x, y - .22, z + .25), (.11, .06, .2), .02)
        start, end = Vector((0, 0, z + 2.05)), Vector((x, y, z + h + .42))
        link = [start.lerp(end, t / 10) + Vector((0, 0, math.sin(math.pi * t / 10) * .24)) for t in range(11)]
        m.tube("glow_cyan", link, .018, 4)
        for t in (3, 7):
            m.box("gold", link[t], (.1, .1, .1), .025, rz=.7, rx=.6)
    door(m, 0, -.46, z, .24, .32, "purple")


def envelope(m, c, s=1.0, mat="cream", **rot):
    with m.at(*c, s=s, **rot):
        m.box(mat, (0, 0, 0), (.4, .09, .28), .02)
        m.prism("orange", [(-.18, .12), (.18, .12), (0, -.04)], .02, (0, -.052, 0))
        m.prism("gold", star(.045), .02, (0, -.07, .025))


def sqs(m):
    """A queue depot: parcels line up on a conveyor and wait their turn."""
    z = plinth(m, "pink")
    m.box("pink", (.62, .42, z + .68), (1.02, 1.12, 1.36), .08)
    for k in range(6):
        m.box("cream" if k % 2 == 0 else "coral", (.62 - .475 + k * .19, .42, z + 1.46), (.192, 1.3, .14), .035)
    m.box("coral", (.62, .42, z + 1.62), (.82, 1.02, .2), .07)
    window(m, .84, -.16, z + .98, .28, .24)
    m.box("plum", (.34, -.16, z + .55), (.38, .05, .48), .02)  # hatch the queue feeds
    for k in range(4):
        m.box("pink", (.34, -.2, z + .76 - k * .075), (.38, .03, .05), .008)
    # signboard: three messages in a row
    for x in (.18, 1.06):
        m.cyl("navy", (x, .42, z + 1.6), .035, .55, n=6)
    m.box("plum", (.62, .38, z + 2.2), (1.28, .12, .5), .06)
    for k in range(3):
        envelope(m, (.22 + k * .4, .29, z + 2.2), .85)
    string_lights(m, (.0, .3, z + 2.46), (1.24, .3, z + 2.46), .05, 7)
    # conveyor
    m.box("navy", (-.22, -.66, z + .24), (1.88, .58, .2), .08)
    m.box("ink", (-.22, -.66, z + .345), (1.76, .46, .03), .01)
    for k in range(7):
        x = -1.06 + k * .28
        m.cyl("gold", (x, -.93, z + .22), .07, .04, n=10, rx=math.pi / 2)
    for x in (-1.0, -.22, .56):
        m.box("purple", (x, -.66, z + .08), (.12, .44, .16), .03)
    for k, mat in enumerate(("cream", "sky", "mint", "cream")):
        envelope(m, (-.92 + k * .43, -.67, z + .53), 1.0, mat, rz=.18)
    m.box("purple", (.52, -.66, z + .62), (.2, .68, .12), .04)
    for sy in (-1, 1):
        m.box("purple", (.52, -.66 + sy * .3, z + .42), (.18, .09, .36), .025)
    m.ball("glow_green", (.52, -.66, z + .73), .075, 8, 6)
    # waiting line posts
    for x in (-1.08, -.55, -.02):
        m.cyl("gold", (x, .1, z), .04, .42, n=8)
        m.ball("gold", (x, .1, z + .45), .065, 8, 6)
    m.tube("coral", [(-1.08 + i * .0883, .1, z + .38 - abs(math.sin(math.pi * i / 6)) * .09) for i in range(13)], .025, 5)
    for x, y, s in ((-.85, .75, .42), (-.4, .82, .32), (-.82, .72, .28)):
        zz = z + s / 2 + (.42 if s == .28 else 0)
        m.box("wood", (x, y, zz), (s, s, s), .04, rz=x * .4)
        m.box("gold", (x, y, zz), (s + .01, .07, s + .01), .01, rz=x * .4)


def rekognition(m):
    """A building shaped like a camera, its big lens looking at the visitors."""
    z = plinth(m, "teal")
    for sx in (-1, 1):
        m.box("navy", (sx * .72, .1, z + .11), (.34, .8, .22), .06)
    base = z + .2
    m.box("teal", (0, .12, base + .72), (2.18, 1.04, 1.44), .17)
    m.box("navy", (0, .12, base + .5), (2.21, 1.07, .62), .08)
    m.box("cream", (0, .12, base + 1.5), (2.0, .92, .2), .08)
    m.box("teal_dark", (-.08, .12, base + 1.75), (.86, .76, .36), .11)
    window(m, -.08, -.27, base + 1.74, .34, .15, "gold", "glow_cyan")
    lens = base + .74
    front = -.4
    for mat, r, depth in (("cream", .72, .18), ("navy", .62, .36), ("gold", .52, .44)):
        m.cyl(mat, (0, front, lens), r, depth, n=30, b=.05, rx=math.pi / 2)
    m.cyl("ink", (0, front - .44, lens), .43, .04, n=30, b=.008, rx=math.pi / 2)
    with m.at(0, front - .48, lens):
        m.ball("blue", (0, .03, 0), .33, 22, 10, sz=.34, dome=True, rx=math.pi / 2)
        m.torus("glow_cyan", (0, 0, 0), .37, .022, 30, 5, rx=math.pi / 2)
        m.ball("white", (-.13, -.085, .13), .07, 10, 6)
        m.ball("white", (.1, -.1, -.08), .033, 8, 6)
    # face-detection brackets
    for sx in (-1, 1):
        for sz_ in (-1, 1):
            m.box("glow_green", (sx * .72, -.96, lens + sz_ * .64 - .01), (.28, .05, .06), .012)
            m.box("glow_green", (sx * .83, -.96, lens + sz_ * .53 - .01), (.06, .05, .28), .012)
            m.tube("navy", [(sx * .82, -.94, lens + sz_ * .62), (sx * .9, -.4, lens + sz_ * .55)], .018, 4)
    m.box("navy", (.72, -.42, base + 1.23), (.4, .07, .24), .03)
    m.box("glow", (.72, -.46, base + 1.23), (.31, .03, .15), .01)
    m.cyl("coral", (.62, .1, base + 1.58), .17, .17, n=16)
    m.cyl("glow_pink", (.62, .1, base + 1.74), .09, .06, n=12)
    m.cyl("gold", (-.76, .1, base + 1.58), .13, .11, n=14)
    door(m, -.82, -.43, z + .04, .24, .42, "purple")
    bush(m, 1.0, -.92, z, .75)
    bush(m, -1.02, -.95, z, .6)


def gear(m, mat, c, r, depth, teeth=9, hub="plum", **rot):
    pts = []
    for i in range(teeth):
        for f, rr in ((0, .78), (.18, 1), (.52, 1), (.7, .78)):
            a = TAU * (i + f) / teeth
            pts.append((r * rr * math.cos(a), r * rr * math.sin(a)))
    with m.at(*c, **rot):
        m.prism(mat, pts, depth, b=.012)
        m.cyl(hub, (0, -depth / 2 + .01, 0), r * .3, .06, n=12, rx=math.pi / 2)


def glue(m):
    """A mixing plant: raw shapes go in the funnel, tidy blocks come out."""
    z = plinth(m, "purple")
    for x, h, r, mat in ((-.62, 1.5, .48, "purple"), (.5, 1.05, .54, "lavender")):
        m.cyl("navy", (x, .25, z), r * .82, .18, n=20)
        m.cyl(mat, (x, .25, z + .16), r, h, n=22, b=.09)
        m.ball(mat, (x, .25, z + .15 + h), r * .92, 22, 8, sz=.42, dome=True)
        for t in (.25, .8):
            m.torus("gold", (x, .25, z + .16 + h * t), r + .004, .035, 22, 5)
    round_window(m, (-.62, -.24, z + 1.05), .17, glass="glow_pink")
    # funnel with incoming data shapes
    top = z + 1.62
    m.cyl("gold", (.5, .25, z + 1.38), .14, .3, n=14)
    m.cyl("gold", (.5, .25, top), .14, .62, r2=.6, n=22, b=.02)
    m.torus("orange", (.5, .25, top + .62), .6, .055, 24, 6)
    m.cyl("glow_pink", (.5, .25, top + .6), .53, .03, n=22, b=.005)
    m.box("sky", (.34, .16, top + .84), (.24, .24, .24), .04, rz=.5, rx=.4)
    m.ball("coral", (.66, .34, top + .92), .15, 12, 8)
    m.cyl("mint", (.62, .05, top + .74), .16, .27, r2=0, n=4, rx=.5)
    m.box("gold", (.36, .38, top + 1.12), (.16, .16, .16), .03, ry=.6, rx=.3)
    # pipes
    m.tube("coral", [(-.62, .25, z + 1.86), (-.62, .25, z + 2.18), (-.45, .25, z + 2.34), (-.18, .25, z + 2.34), (.04, .25, z + 2.2), (.12, .25, z + 1.98)], .085, 8)
    m.tube("coral", [(-.2, .02, z + .5), (.0, -.2, z + .5), (.08, .0, z + .5)], .08, 8)
    gear(m, "gold", (-.62, -.31, z + .5), .34, .11)
    gear(m, "orange", (-.14, -.33, z + .28), .23, .09, 8)
    # output chute and neat blocks
    m.box("navy", (.5, -.34, z + .62), (.46, .14, .4), .04)
    m.box("glow", (.5, -.42, z + .62), (.3, .03, .24), .008)
    m.box("ink", (.5, -.72, z + .14), (.54, .74, .14), .04)
    for k in range(3):
        m.box("mint", (.5, -.48 - k * .25, z + .3), (.2, .18, .18), .035)
    # a glue dollop with a drip
    m.ball("cream", (-.62, .25, z + 1.86), .24, 14, 8, sz=.5)
    for dx, h in ((-.2, .22), (.06, .34), (.25, .15)):
        m.cyl("cream", (-.62 + dx, -.19 + abs(dx) * .12, z + 1.64 - h), .05, h + .04, n=8, b=.02)
        m.ball("cream", (-.62 + dx, -.19 + abs(dx) * .12, z + 1.64 - h), .07, 8, 6)
    bush(m, -.95, -.92, z, .7)


def athena(m):
    """A query temple with a giant magnifying glass searching its columns."""
    z = plinth(m, "gold", "mint")
    for k, (w, d) in enumerate(((2.28, 1.76), (2.1, 1.58), (1.92, 1.4))):
        m.box("cream", (0, .14, z + .07 + k * .13), (w, d, .14), .03)
    floor = z + .4
    m.box("teal_dark", (0, .3, floor + .56), (1.4, .88, 1.12), .05)
    for x in (-.76, -.38, 0, .38, .76):
        for y in (-.42, .76):
            if y > 0 and abs(x) < .5:
                continue
            m.cyl("white", (x, y, floor), .11, 1.14, r2=.09, n=12, b=.02)
            m.box("gold", (x, y, floor + 1.13), (.27, .27, .09), .025)
            m.box("gold", (x, y, floor + .04), (.27, .27, .08), .025)
    beam = floor + 1.17
    m.box("cream", (0, .17, beam + .09), (1.92, 1.46, .18), .04)
    m.prism("teal", [(-1.02, 0), (1.02, 0), (0, .56)], 1.5, (0, .17, beam + .18), b=.04)
    m.prism("cream", [(-.72, .06), (.72, .06), (0, .45)], .05, (0, -.59, beam + .18))
    m.prism("gold", star(.14), .06, (0, -.63, beam + .36), b=.012)
    for x in (-.5, 0, .5):
        window(m, x * .86, -.15, floor + .6, .17, .5, "gold", "glow")
    # magnifier
    with m.at(.46, -.79, z + 1.2, ry=-.0):
        m.torus("gold", (0, 0, 0), .5, .095, 30, 8, rx=math.pi / 2)
        m.torus("glow_cyan", (0, -.04, 0), .39, .03, 30, 5, rx=math.pi / 2)
        for a, length in ((.75, .42), (2.0, .2)):  # glints
            m.tube("white", [(math.cos(a + t * length / 4) * .3, -.03, math.sin(a + t * length / 4) * .3) for t in range(5)], .025, 5)
        m.tube("coral", [(-.37, 0, -.37), (-.72, -.08, -.86)], .1, 10)
        m.tube("gold", [(-.34, 0, -.34), (-.45, -.022, -.49)], .12, 10)
    # query bars seen through the lens
    for k, h in enumerate((.16, .3, .22)):
        m.box(("coral", "gold", "sky")[k], (.28 + k * .18, -.72, z + .98 + h / 2), (.11, .06, h), .018)
    flag(m, (0, .17, beam + .72), .38, "coral")
    for sx in (-1, 1):
        bush(m, sx * 1.02, -.98, z, .65)


def cloudwatch(m):
    """A watchtower with a lantern room, a live dashboard and a warning beacon."""
    z = plinth(m, "coral")
    m.cyl("cream", (-.2, .18, z), .68, 2.05, r2=.46, n=24, b=.06)
    for t in (.34, .67):
        r = .68 - .22 * t
        m.cyl("coral", (-.2, .18, z + 2.05 * t), r + .012, .26, r2=r - .016, n=24, b=.008)
    deck = z + 2.03
    m.cyl("plum", (-.2, .18, deck), .68, .13, n=24)
    for k in range(12):
        a = TAU * k / 12
        m.cyl("gold", (-.2 + math.cos(a) * .62, .18 + math.sin(a) * .62, deck + .12), .022, .22, n=6, b=.004)
    m.torus("gold", (-.2, .18, deck + .34), .62, .028, 24, 5)
    m.cyl("glow", (-.2, .18, deck + .12), .38, .52, n=16)
    for k in range(6):
        a = TAU * k / 6
        m.cyl("navy", (-.2 + math.cos(a) * .39, .18 + math.sin(a) * .39, deck + .12), .028, .54, n=6, b=.005)
    m.cyl("coral", (-.2, .18, deck + .64), .56, .42, r2=.05, n=20)
    m.cyl("navy", (-.2, .18, deck + 1.04), .04, .14, n=8)
    m.ball("glow_pink", (-.2, .18, deck + 1.24), .11, 12, 8)
    # gauge on the tower
    with m.at(-.2, -.41, z + 1.05):
        m.cyl("navy", (0, .09, 0), .33, .12, n=24, rx=math.pi / 2)
        m.cyl("white", (0, -.02, 0), .27, .03, n=24, rx=math.pi / 2)
        for k, mat in enumerate(("leaf", "leaf", "gold", "gold", "coral")):
            a = math.pi * (1.0 - k / 4)
            m.box(mat, (math.cos(a) * .2, -.06, math.sin(a) * .2), (.065, .02, .065), .015)
        m.tube("ink", [(0, -.07, 0), (.12, -.07, .13)], .022, 5)
        m.ball("gold", (0, -.08, 0), .045, 8, 6)
    # dashboard screen with a metric line
    m.box("navy", (.55, -.66, z + .58), (1.0, .14, .72), .05)
    m.box("ink", (.55, -.74, z + .58), (.86, .03, .58), .01)
    line = [(.18, .42), (.33, .52), (.45, .45), (.6, .74), (.72, .58), (.92, .7)]
    m.tube("glow_green", [(x, -.78, z + h) for x, h in line], .022, 5)
    for k in range(6):
        m.box("glow_cyan", (.22 + k * .13, -.765, z + .33 + (k % 3) * .015), (.07, .02, .06 + (k % 3) * .04), .008)
    for x in (.18, .92):
        m.cyl("navy", (x, -.62, z), .045, .3, n=6)
    door(m, -.7, -.38, z, .25, .4, "purple")
    round_window(m, (-.2, -.34, z + 1.65), .1)
    bush(m, -.98, -.85, z, .75)


def ec2(m):
    """Rentable compute blocks: stacked server modules with vents, lights and fans."""
    z = plinth(m, "orange", "lavender")

    def module(x, y, level, w, d, mat, turn=0.0):
        h = .68
        with m.at(x, y, level, rz=turn):
            m.box(mat, (0, 0, h / 2), (w, d, h), .08)
            m.box("navy", (0, -d / 2 - .015, h / 2), (w - .22, .05, h - .22), .02)
            slots = max(2, int((w - .35) / .17))
            for k in range(slots):
                sx = -(w - .38) / 2 + k * (w - .38) / (slots - 1)
                m.box("ink", (sx, -d / 2 - .05, h / 2 - .05), (.07, .02, .28), .008)
                m.box(("glow_green", "glow_cyan", "glow_green", "glow")[k % 4], (sx, -d / 2 - .055, h / 2 + .15), (.06, .02, .05), .012)
            for k in range(4):
                for side in (-1, 1):
                    m.box("cream", (side * (w / 2 + .005), -d / 2 + .18 + k * (d - .36) / 3, h / 2), (.025, .06, h - .28), .008)
        return level + h + .03

    a = module(-.34, .1, z, 1.48, 1.42, "orange")
    module(.78, -.18, z, .68, 1.06, "gold")
    b = module(-.42, .16, a, 1.24, 1.16, "gold", .1)
    module(.72, -.12, z + .71, .7, .9, "coral", -.14)
    c = module(-.5, .22, b, .96, .92, "coral", -.08)
    for x in (-.72, -.28):
        m.cyl("navy", (x, .16, c - .02), .2, .14, n=18)
        m.torus("cream", (x, .16, c + .13), .18, .022, 18, 5)
        for k in range(3):
            m.box("lavender", (x, .16, c + .13), (.31, .07, .022), .006, rz=k * math.pi / 3)
        m.ball("gold", (x, .16, c + .14), .05, 8, 6)
    m.cyl("cream", (-.18, .5, c), .025, .55, n=6)
    m.ball("glow_pink", (-.18, .5, c + .6), .07, 8, 6)
    # a plug and cable: capacity you switch on
    m.tube("teal", [(.86, .36, z + .35), (1.02, .7, z + .18), (.7, .92, z + .1), (.2, .9, z + .12)], .055, 6)
    m.box("navy", (.72, -.16, z + 1.43), (.4, .4, .05), .015, rz=-.14)
    m.prism("glow", BOLT, .06, (.72, -.16, z + 1.78), b=.01, rz=-.14, s=1)
    door(m, .78, -.73, z, .26, .42, "navy")
    bush(m, -1.0, -.94, z, .65)


# ---------------------------------------------------------------- props and characters
def pad(m):
    m.cyl("plum", (0, 0, 0), 1.49, .09, n=32, b=.03)
    m.cyl("gold", (0, 0, .07), 1.36, .055, n=32, b=.02)
    m.cyl("navy", (0, 0, .09), 1.24, .055, n=32, b=.015)
    m.torus("lavender", (0, 0, .146), .92, .018, 40, 4)
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 4
        with m.at(math.cos(a) * 1.05, math.sin(a) * 1.05, .148, rz=a - 3 * math.pi / 4):
            m.box("glow_cyan", (.1, 0, 0), (.26, .065, .025), .006)
            m.box("glow_cyan", (0, -.1, 0), (.065, .26, .025), .006)
    for k in range(16):
        a = TAU * k / 16
        m.ball("glow", (math.cos(a) * 1.3, math.sin(a) * 1.3, .13), .045, 8, 4)
    for s in ((.5, .1), (.1, .5)):  # a plus: "build here"
        m.box("lavender", (0, 0, .15), (s[0], s[1], .025), .008)


def visitor(m):
    for sx in (-1, 1):
        m.box("navy", (sx * .07, -.02, .035), (.1, .15, .07), .025)
    m.cyl("coral", (0, 0, .05), .17, .27, r2=.11, n=14, b=.04)
    m.torus("cream", (0, 0, .2), .138, .016, 14, 4)
    for sx in (-1, 1):
        m.tube("coral", [(sx * .11, 0, .28), (sx * .19, -.02, .19)], .035, 6)
        m.ball("cream", (sx * .2, -.022, .17), .04, 8, 6)
    m.ball("cream", (0, 0, .45), .16, 16, 10)
    for sx in (-1, 1):
        m.ball("ink", (sx * .058, -.148, .455), .025, 8, 6, sz=1.35)
        m.ball("pink", (sx * .105, -.12, .405), .024, 8, 4, sz=.6)
    m.ball("teal", (0, .008, .52), .162, 16, 8, sz=.7, dome=True)
    m.box("teal", (0, -.14, .54), (.18, .14, .03), .012)
    m.ball("gold", (0, 0, .645), .035, 8, 6)
    m.box("gold", (0, .16, .22), (.19, .1, .19), .04)


def island(m):
    """Flat top at z=0 (plaza over x,y in [-11, 11]) with a faceted rock underside."""
    half, tiles = 11.0, 10
    step = 2 * half / tiles
    for i in range(tiles):
        for j in range(tiles):
            x, y = -half + i * step, -half + j * step
            m.poly("ground" if (i + j) % 2 else "ground_alt", [(x, y, 0), (x + step, y, 0), (x + step, y + step, 0), (x, y + step, 0)])
    # square border -> round edge, as concentric loops (no overlapping faces)
    border = [(-half + k * step, -half) for k in range(tiles)] + [(half, -half + k * step) for k in range(tiles)] \
        + [(half - k * step, half) for k in range(tiles)] + [(-half, half - k * step) for k in range(tiles)]
    count = len(border)

    def square(offset):
        h = half + offset
        return [(x * h / half, y * h / half) for x, y in border]

    def circle(r, wobble=0.0, seed=0):
        out = []
        for x, y in border:
            a = math.atan2(y, x)
            rr = r + wobble * noise.noise(Vector((math.cos(a) * 3 + seed, math.sin(a) * 3, seed)))
            out.append((math.cos(a) * rr, math.sin(a) * rr))
        return out

    def band(mat, inner, outer, z0=0.0, z1=0.0, flat=False):
        for i in range(count):
            j = (i + 1) % count
            quad = [(*inner[i], z0), (*outer[i], z1), (*outer[j], z1), (*inner[j], z0)]
            if flat:
                m.poly(mat, quad)
            else:
                m.add(quad, [[0, 1, 2], [0, 2, 3]], None, mat)

    edge = circle(17.9, .35, 2)
    band("gold", square(0), square(.22), flat=True)
    band("lavender", square(.22), square(.5), flat=True)
    band("teal", square(.5), circle(16.4, .2, 3), flat=True)
    band("teal_dark", circle(16.4, .2, 3), edge, flat=True)
    # lip and rock
    rings = [(edge, 0.0), (circle(18.15, .35, 2), -.22), (circle(17.85, .35, 2), -.65), (circle(17.2, .6, 5), -.8),
             (circle(15.6, 2.0, 7), -2.4), (circle(12.4, 2.6, 11), -4.0), (circle(8.6, 2.4, 13), -5.9),
             (circle(4.6, 2.0, 17), -7.8), (circle(1.6, 1.0, 19), -9.4)]
    mats = ("teal", "teal_dark", "gold", "rock_light", "rock", "rock", "rock_dark", "rock_dark")

    def outward(mat, upper, lower, z0, z1):
        for i in range(count):
            j = (i + 1) % count
            quad = [Vector((*upper[i], z0)), Vector((*upper[j], z0)), Vector((*lower[j], z1)), Vector((*lower[i], z1))]
            for tri in ((0, 1, 2), (0, 2, 3)):
                pts = [quad[k] for k in tri]
                centre = sum(pts, Vector()) / 3
                normal = (pts[1] - pts[0]).cross(pts[2] - pts[0]).normalized()
                hint = Vector((centre.x, centre.y, 0)).normalized() - Vector((0, 0, .15))
                if normal.dot(hint) < 0:
                    normal = -normal
                m.add(pts, [[0, 1, 2]], [[normal] * 3], mat)

    for k, mat in enumerate(mats):
        outward(mat, rings[k][0], rings[k + 1][0], rings[k][1], rings[k + 1][1])
    tip = rings[-1][0]
    for i in range(count):
        j = (i + 1) % count
        m.add([(*tip[i], -9.4), (0, 0, -11.0), (*tip[j], -9.4)], [[0, 1, 2]], [[(0, 0, -1)] * 3], "rock_dark")
    rng = random.Random(8)
    for k in range(20):  # hanging crystals and boulders
        a = TAU * k / 20 + rng.uniform(-.1, .1)
        r = rng.uniform(9, 15.5)
        zz = -1.6 - (15.5 - r) * .58
        if k % 3 == 0:
            with m.at(math.cos(a) * r, math.sin(a) * r, zz - 1.1):
                mat = ("glow_cyan", "glow_pink", "lavender")[k % 9 // 3]
                m.lathe(mat, [(0, -1.3), (.42, 0), (.28, .9), (0, 1.1)], 6)
        else:
            m.lathe("rock_light" if k % 3 == 1 else "rock", [(0, -1.9), (.75, -.5), (.95, .45), (0, 1.0)], 6,
                    (math.cos(a) * r, math.sin(a) * r, zz - .5), flat=True, rz=a)
    # lamps' glow dots around the rim (inside the decoration ring)
    for k in range(36):
        a = TAU * (k + .5) / 36
        m.ball("glow", (math.cos(a) * 17.45, math.sin(a) * 17.45, .04), .11, 6, 4)


# ---------------------------------------------------------------- district decoration
# Everything sits at max(|x|,|y|) > 11 and radius <= 17. Tall pieces go to the back (+Y).
def tree(m, x, y, crown="leaf", s=1.0):
    m.cyl("wood", (x, y, 0), .16 * s, .9 * s, r2=.11 * s, n=7)
    m.ball(crown, (x, y, 1.35 * s), .68 * s, 9, 6)
    m.ball(crown, (x + .25 * s, y - .1 * s, 1.9 * s), .42 * s, 7, 4)


def planter(m, x, y, turn=0.0):
    with m.at(x, y, 0, rz=turn):
        m.box("purple", (0, 0, .18), (1.4, .55, .36), .07)
        m.box("gold", (0, 0, .36), (1.46, .61, .06), .02)
        for dx in (-.33, .33):
            bush(m, dx, 0, .36, 1.15)


def balloons(m, x, y, seed):
    rng = random.Random(seed)
    m.cyl("gold", (x, y, 0), .18, .22, n=8)
    for i, mat in enumerate(("coral", "gold", "sky", "pink")):
        a = TAU * i / 4
        top = (x + math.cos(a) * .42, y + math.sin(a) * .42, 2.2 + rng.uniform(0, .8))
        m.tube("cream", [(x, y, .2), top], .012, 3)
        m.ball(mat, (top[0], top[1], top[2] + .34), .34, 10, 8, sz=1.18)


def festoon(m, a, b, h=2.4):
    for x, y in (a, b):
        m.cyl("navy", (x, y, 0), .14, .16, n=8)
        m.cyl("navy", (x, y, 0), .06, h, n=6)
        m.ball("gold", (x, y, h + .06), .11, 8, 6)
    string_lights(m, (*a, h), (*b, h), .45, 11, size=.1)


def polaroid(m, x, y, turn, scene):
    with m.at(x, y, 0, rz=turn):
        for sx in (-.55, .55):
            m.cyl("wood", (sx, .15, 0), .07, 1.1, n=7)
        with m.at(0, 0, 1.85, ry=.05 * (1 if scene % 2 else -1)):
            m.box("cream", (0, 0, 0), (1.9, .16, 2.05), .05)
            m.box(("sky", "plum", "orange")[scene % 3], (0, -.1, .17), (1.65, .05, 1.45), .01)
            m.prism("leaf", [(-.8, -.55), (.35, -.55), (-.25, .2)], .05, (0, -.14, .0))
            m.prism("teal", [(-.15, -.55), (.8, -.55), (.35, .02)], .05, (0, -.16, .0))
            m.cyl("glow", (.38, -.1, .52), .2, .08, n=14, rx=math.pi / 2)
            m.prism("coral", star(.14), .05, (-.75, -.16, .93))


def district_photo(m):
    # giant camera on a tripod, back right
    with m.at(7.4, 13.4, 0, rz=.35):
        for dx, dy in ((-1, -.7), (1, -.7), (0, 1.1)):
            m.tube("wood", [(dx, dy, 0), (dx * .15, dy * .15, 2.1)], .11, 7)
        m.box("teal", (0, 0, 2.85), (2.5, 1.3, 1.6), .2)
        m.box("navy", (0, 0, 2.65), (2.54, 1.34, .7), .1)
        m.cyl("cream", (0, -.6, 2.85), .72, .3, n=24, rx=math.pi / 2)
        m.cyl("gold", (0, -.6, 2.85), .55, .55, n=24, rx=math.pi / 2)
        m.cyl("glow_cyan", (0, -1.14, 2.85), .38, .05, n=24, rx=math.pi / 2)
        m.box("coral", (.75, 0, 3.82), (.55, .6, .36), .1)
        m.box("glow", (-.7, -.68, 3.4), (.5, .06, .28), .03)
    for i, (x, y, turn) in enumerate(((-9, 13.2, .25), (-5.6, 14.4, .1), (-2.2, 14.9, -.02), (-13.4, 5.5, 1.35), (13.4, 4.2, -1.3))):
        polaroid(m, x, y, turn, i)
    festoon(m, (-7.4, 12.6), (-3.9, 12.9), 3.0)
    festoon(m, (1.2, 13.2), (4.9, 12.7), 3.0)
    # studio lights
    for x, y, turn in ((3.0, 14.6, 0), (12.7, 8.7, -1.0), (-12.8, -2.5, 1.5)):
        with m.at(x, y, 0, rz=turn):
            m.cyl("navy", (0, 0, 0), .07, 2.5, n=7)
            for a in (0, 2.1, 4.2):
                m.tube("navy", [(math.cos(a) * .6, math.sin(a) * .6, 0), (0, 0, .7)], .045, 5)
            m.box("plum", (0, 0, 2.85), (1.1, .4, .85), .12)
            m.box("glow", (0, -.22, 2.85), (.9, .05, .65), .02)
    for x, y, mat, s in ((-11.9, 10.5, "pink", 1.2), (11.8, 10.5, "leaf", 1.25), (-13.6, 1.5, "leaf", 1.0), (13.8, -1.0, "pink", 1.0),
                         (13.2, -6.5, "leaf", .9), (-13.2, -7.0, "pink", .85), (10.2, 12.2, "leaf_light", .9), (-13.5, 8.0, "leaf_light", .9)):
        tree(m, x, y, mat, s)
    balloons(m, -8.8, -13.1, 1)
    balloons(m, 8.8, -13.1, 2)
    for x in (-6.6, -3.4, 3.4, 6.6):
        planter(m, x, -12.6)
    for y in (-4.5, 1.0):
        planter(m, -12.6, y, math.pi / 2)
        planter(m, 12.6, y, math.pi / 2)
    for x in (-10.5, -1.6, 1.6, 10.5):
        lamp(m, x, -12.4, 0, 1.1, "glow_pink")


def tent(m, x, y, r, a="coral", b="cream"):
    n = 16
    wall, roof = r * .75, r * .95
    for i in range(n):
        a0, a1 = TAU * i / n, TAU * (i + 1) / n
        mat = a if i % 2 == 0 else b
        p0, p1 = (x + math.cos(a0) * r, y + math.sin(a0) * r), (x + math.cos(a1) * r, y + math.sin(a1) * r)
        out = (math.cos((a0 + a1) / 2), math.sin((a0 + a1) / 2), 0)
        m.poly(mat, [(*p0, 0), (*p1, 0), (*p1, wall), (*p0, wall)], out)
        e0 = (x + math.cos(a0) * r * 1.14, y + math.sin(a0) * r * 1.14, wall)
        e1 = (x + math.cos(a1) * r * 1.14, y + math.sin(a1) * r * 1.14, wall)
        peak = (x, y, wall + roof)
        mid0 = (x + math.cos(a0) * r * .45, y + math.sin(a0) * r * .45, wall + roof * .42)
        mid1 = (x + math.cos(a1) * r * .45, y + math.sin(a1) * r * .45, wall + roof * .42)
        up = (out[0] * .7, out[1] * .7, .7)
        m.poly(mat, [e0, e1, mid1, mid0], up)
        m.poly(mat, [mid0, mid1, peak], up)
        low = (x + math.cos((a0 + a1) / 2) * r * 1.14, y + math.sin((a0 + a1) / 2) * r * 1.14, wall - r * .14)
        m.poly("gold", [e0, low, e1], out)
    m.torus("gold", (x, y, wall), r * 1.14, .06, 16, 4)
    flag(m, (x, y, wall + roof - .05), .8, "gold")
    shape = [(-r * .24, 0), (r * .24, 0)] + arc(0, wall * .62, r * .24, 0, math.pi, 8)
    m.prism("plum", shape, .12, (x, y - r * .99, 0))


def ticket(m, c, s=1.0, mat="gold", **rot):
    pts = [(-1, -.55), (1, -.55)] + arc(1, 0, .2, -math.pi / 2, -3 * math.pi / 2, 6) + [(1, .55), (-1, .55)] \
        + arc(-1, 0, .2, math.pi / 2, -math.pi / 2, 6)
    with m.at(*c, s=s, **rot):
        m.prism(mat, pts, .14, b=.025)
        m.prism("cream", star(.3), .06, (0, -.09, 0))
        for k in range(5):
            m.box("plum", (.55, -.08, -.36 + k * .18), (.06, .03, .09), .008)
            m.box("plum", (-.55, -.08, -.36 + k * .18), (.06, .03, .09), .008)


def wheel(m, x, y, r=2.6):
    hub = r + .75
    for sx in (-1, 1):
        for sy in (-.55, .55):
            m.tube("cream", [(x + sx * 1.25, y + sy * 1.4, 0), (x, y + sy, hub)], .11, 7)
    with m.at(x, y, hub):
        for sy in (-.32, .32):
            m.torus("gold", (0, sy, 0), r, .08, 28, 4, rx=math.pi / 2)
            for k in range(12):
                a = TAU * k / 12
                m.tube("lavender", [(0, sy, 0), (math.cos(a) * r, sy, math.sin(a) * r)], .03, 4)
        m.cyl("coral", (0, .5, 0), .35, 1.0, n=14, rx=math.pi / 2)
        for k in range(12):
            a = TAU * k / 12
            px, pz = math.cos(a) * r, math.sin(a) * r
            mat = ("coral", "teal", "gold", "pink")[k % 4]
            m.box(mat, (px, 0, pz - .36), (.5, .5, .36), .1)
            m.cyl(mat, (px, 0, pz - .1), .34, .18, r2=.04, n=8)
            m.ball("glow", (math.cos(a + math.pi / 12) * r, -.42, math.sin(a + math.pi / 12) * r), .09, 6, 4)


def booth(m, x, y, turn=0.0, mat="teal"):
    with m.at(x, y, 0, rz=turn):
        m.box(mat, (0, 0, .75), (1.5, 1.1, 1.5), .1)
        window(m, 0, -.56, 1.02, .8, .5)
        awning(m, 0, -.56, 1.62, 1.7, .5)
        m.box("plum", (0, 0, 1.85), (1.6, 1.2, .22), .08)
        ticket(m, (0, -.1, 2.45), .58)


def district_tickets(m):
    tent(m, -6.6, 13.0, 1.6)
    tent(m, -2.6, 14.6, 1.3, "purple", "cream")
    tent(m, 13.5, 6.4, 1.55, "teal", "cream")
    wheel(m, 5.6, 14.0, 2.5)
    booth(m, -13.2, 3.8, 1.45)
    booth(m, 13.0, -3.4, -1.5, "purple")
    booth(m, 1.1, 13.6, 0, "coral")
    for x, y, turn, mat in ((-11.6, 10.8, .6, "gold"), (11.4, 11.0, -.7, "pink"), (-13.4, -5.4, 1.3, "coral")):
        with m.at(x, y, 0, rz=turn):
            for sx in (-.6, .6):
                m.cyl("navy", (sx, 0, 0), .07, 1.2, n=6)
            ticket(m, (0, 0, 1.75), 1.05, mat, ry=-.16)
    festoon(m, (-13.2, 7.8), (-12.4, -1.0), 2.6)
    festoon(m, (12.0, 2.0), (13.2, -1.4), 2.6)
    for x, y, mat in ((-11.3, 11.6, "leaf"), (9.8, 13.0, "leaf_light"), (-14.2, -1.5, "leaf"), (14.4, 1.8, "leaf_light"), (13.0, -8.4, "leaf"), (-12.8, -9.0, "leaf_light")):
        tree(m, x, y, mat, .95)
    for x in (-9.5, -6.5, -3.5, 3.5, 6.5, 9.5):  # queue posts
        m.cyl("gold", (x, -12.5, 0), .09, .85, n=8)
        m.ball("gold", (x, -12.5, .92), .15, 8, 6)
    for a, b in ((-9.5, -6.5), (-6.5, -3.5), (3.5, 6.5), (6.5, 9.5)):
        m.tube("coral", [(a + (b - a) * i / 10, -12.5, .8 - math.sin(math.pi * i / 10) * .25) for i in range(11)], .06, 5)
    balloons(m, -8.0, -13.6, 3)
    balloons(m, 8.0, -13.6, 4)
    for x in (-1.6, 1.6):
        lamp(m, x, -12.4, 0, 1.2)


def coaster(m):
    def point(t):
        x = -9.7 + 19.4 * t
        y = 13.3 + .75 * math.sin(t * TAU * 1.5)
        z = 1.4 + 2.1 * math.sin(t * math.pi * 2.5) ** 2 + .25 * math.sin(t * 17)
        return Vector((x, y, z))
    path = [point(i / 48) for i in range(49)]
    for off in (-.32, .32):
        m.tube("coral", [p + Vector((0, off, 0)) for p in path], .09, 5)
    for i in range(1, 48, 2):
        m.box("gold", path[i], (.14, .82, .08), .02)
    for i in range(3, 48, 5):
        p = path[i]
        m.cyl("cream", (p.x, p.y, 0), .11, p.z - .05, n=7)
        m.cyl("plum", (p.x, p.y, 0), .24, .18, n=8)
    for k, i in enumerate((16, 19, 22)):
        p, q = path[i], path[i + 1]
        angle = -math.atan2(q.z - p.z, q.x - p.x)
        with m.at(*p, ry=angle):
            m.box(("teal", "purple", "gold")[k], (0, 0, .34), (.9, .8, .46), .16)
            for dx in (-.18, .18):
                m.ball("cream", (dx, 0, .72), .17, 8, 6)


def district_crowd(m):
    coaster(m)
    # stage with spotlights on the right
    with m.at(13.4, 3.4, 0, rz=-1.0):
        m.box("plum", (0, 0, .3), (4.4, 2.2, .6), .1)
        m.box("gold", (0, -1.12, .5), (4.4, .08, .12), .02)
        for sx in (-2.0, 2.0):
            m.cyl("navy", (sx, .6, .6), .12, 2.8, n=8)
        m.box("navy", (0, .6, 3.4), (4.4, .3, .3), .06)
        m.box("purple", (0, .95, 1.9), (3.8, .12, 2.6), .03)
        m.prism("glow", star(.75), .1, (0, .84, 2.15), b=.02)
        for k, mat in enumerate(("glow_pink", "glow_cyan", "glow", "glow_cyan", "glow_pink")):
            x = -1.5 + k * .75
            m.cyl("ink", (x, .45, 3.0), .22, .3, r2=.12, n=8)
            m.cyl(mat, (x, .45, 2.96), .18, .05, n=8)
        for sx in (-1.7, 1.7):
            m.box("ink", (sx, -.3, 1.15), (.7, .6, 1.1), .08)
            for z_ in (.9, 1.4):
                m.cyl("lavender", (sx, -.62, z_), .19, .06, n=12, rx=math.pi / 2)
    # food carts on the left
    for y, turn, mat, roof in ((5.4, 1.45, "coral", "gold"), (-.2, 1.65, "teal", "pink")):
        with m.at(-13.6, y, 0, rz=turn):
            m.box(mat, (0, 0, .78), (2.0, 1.0, .8), .12)
            for sx in (-.65, .65):
                m.cyl("ink", (sx, -.55, .38), .38, .14, n=14, rx=math.pi / 2)
                m.cyl("cream", (sx, -.69, .38), .13, .05, n=8, rx=math.pi / 2)
            for sx in (-.9, .9):
                m.cyl("cream", (sx, 0, 1.1), .05, 1.1, n=6)
            m.cyl("cream", (0, 0, 2.15), 1.4, .6, r2=.08, n=12)
            m.torus(roof, (0, 0, 2.17), 1.36, .1, 12, 5)
            m.ball(roof, (0, 0, 2.8), .18, 8, 6)
            for sx, c in ((-.5, "gold"), (0, "pink"), (.5, "mint")):
                m.ball(c, (sx, 0, 1.33), .22, 8, 6)
    # hot-air balloons at the back corners
    for x, y, z, mat in ((-8.8, 12.6, 4.6, "coral"), (8.6, 12.6, 5.2, "teal")):
        m.ball(mat, (x, y, z), 1.25, 16, 12, sz=1.12)
        for k in range(4):
            with m.at(x, y, z, rz=k * math.pi / 4):
                m.torus("gold", (0, 0, 0), 1.25, .05, 16, 3, rx=math.pi / 2, s=1)
        m.box("wood", (x, y, z - 2.15), (.65, .65, .5), .1)
        for dx, dy in ((-.28, -.28), (.28, -.28), (-.28, .28), (.28, .28)):
            m.tube("cream", [(x + dx, y + dy, z - 1.95), (x + dx * 2.4, y + dy * 2.4, z - 1.0)], .02, 3)
        m.tube("cream", [(x, y, z - 2.4), (x, y, 0)], .018, 3)
        m.cyl("gold", (x, y, 0), .22, .18, n=8)
    # fireworks
    for x, y, z, mat in ((-3.6, 14.8, 6.0, "glow_pink"), (4.8, 14.6, 6.4, "glow_cyan"), (.4, 15.2, 5.2, "glow")):
        for k in range(12):
            a = TAU * k / 12
            d = Vector((math.cos(a), math.sin(k * 2.4) * .3, math.sin(a)))
            c = Vector((x, y, z))
            m.tube(mat, [c + d * .35, c + d * (.85 + .2 * (k % 2))], .035, 3)
            m.ball(mat, c + d * (1.08 + .2 * (k % 2)), .09, 6, 4)
        m.cyl("navy", (x, y, 0), .18, .7, r2=.14, n=8)
        m.torus("gold", (x, y, .7), .15, .04, 8, 4)
    festoon(m, (-12.2, 11.6), (-13.8, 8.0), 2.8)
    festoon(m, (13.6, -2.2), (12.4, -7.0), 2.6)
    festoon(m, (-13.8, -3.0), (-12.4, -8.0), 2.6)
    for x, y, mat in ((-14.4, 2.6, "leaf"), (-12.3, 10.4, "leaf_light"), (14.4, -.8, "leaf"), (13.2, 8.6, "leaf_light")):
        tree(m, x, y, mat, .9)
    for x in (-9, -5.4, -1.8, 1.8, 5.4, 9):  # crowd barriers
        with m.at(x * .86, -12.5, 0):
            for sx in (-1.1, 1.1):
                m.box("navy", (sx, 0, .35), (.14, .14, .7), .03)
            for z_, mat in ((.3, "gold"), (.62, "coral")):
                m.box(mat, (0, 0, z_), (2.2, .08, .12), .025)
    balloons(m, -8.6, -13.3, 5)
    balloons(m, 8.6, -13.3, 6)


# ---------------------------------------------------------------- Kiro
def svg_paths():
    """Outlines of the ghost body and eyes from the repo's kiro.svg (M/C/L/H/V/Z only)."""
    text = (ROOT / "public" / "aws-service-icons" / "kiro.svg").read_text(encoding="utf-8")
    body_group = text[text.index("<g mask"):]
    shapes = []
    for d, fill in re.findall(r'<path d="([^"]+)" fill="(\w+)"', body_group):
        tokens = re.findall(r"[MCLHVZ]|-?\d*\.?\d+", d)
        i, cmd, pos, pts = 0, "", (0, 0), []
        while i < len(tokens):
            if tokens[i].isalpha():
                cmd = tokens[i]
                i += 1
                if cmd == "Z":
                    continue
            take = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6}[cmd]
            v = [float(t) for t in tokens[i:i + take]]
            i += take
            if cmd == "C":
                p = [pos, v[0:2], v[2:4], v[4:6]]
                for s in range(1, 7):
                    t = s / 6
                    pts.append(tuple((1 - t) ** 3 * p[0][k] + 3 * (1 - t) ** 2 * t * p[1][k]
                                     + 3 * (1 - t) * t * t * p[2][k] + t ** 3 * p[3][k] for k in range(2)))
                pos = tuple(v[4:6])
            else:
                pos = (v[0], pos[1]) if cmd == "H" else (pos[0], v[0]) if cmd == "V" else tuple(v)
                pts.append(pos)
        clean = [pts[0]]
        for p in pts[1:]:
            if math.dist(p, clean[-1]) > 1.5:
                clean.append(p)
        if math.dist(clean[0], clean[-1]) < 1.5:
            clean.pop()
        shapes.append((fill, clean))
    return shapes


def kiro_object():
    shapes = svg_paths()
    body = next(points for fill, points in shapes if fill == "white")
    xs, ys = [p[0] for p in body], [p[1] for p in body]
    scale = 1.44 / (max(ys) - min(ys))
    cx, bottom = (min(xs) + max(xs)) / 2, max(ys)
    convert = lambda p: ((p[0] - cx) * scale, (bottom - p[1]) * scale)
    # extrude, then voxel remesh + smooth + decimate for a soft, puffy ghost
    m = Builder()
    m.prism("kiro", [convert(p) for p in body], .46, b=.015)
    soft = m.object("kiro_soft")
    bpy.context.view_layer.objects.active = soft
    soft.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=.001)
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.mesh.customdata_custom_splitnormals_clear()
    remesh = soft.modifiers.new("remesh", "REMESH")
    remesh.mode, remesh.voxel_size = "VOXEL", .028
    bpy.ops.object.modifier_apply(modifier=remesh.name)
    smooth = soft.modifiers.new("smooth", "SMOOTH")
    smooth.factor, smooth.iterations = .6, 40
    bpy.ops.object.modifier_apply(modifier=smooth.name)
    decimate = soft.modifiers.new("decimate", "DECIMATE")
    decimate.ratio = min(1, 3600 / (len(soft.data.polygons) * 2))
    bpy.ops.object.modifier_apply(modifier=decimate.name)
    # inflate by distance from the outline: thin rounded rim, full round belly
    outline = [Vector(convert(p)) for p in body]
    edges = list(zip(outline, outline[1:] + outline[:1]))

    def rim_distance(p):
        best = 9.0
        for s, e in edges:
            d = e - s
            f = max(0, min(1, (p - s).dot(d) / d.length_squared))
            best = min(best, (p - s - d * f).length)
        return best

    for v in soft.data.vertices:
        f = min(1, rim_distance(Vector((v.co.x, v.co.z))) / .42)
        v.co.y *= (.1 + .24 * math.sqrt(f * (2 - f))) / .23
    soft.data.polygons.foreach_set("use_smooth", [True] * len(soft.data.polygons))
    soft.data.update()
    # eyes sit on the surface
    eyes = Builder()
    for fill, points in shapes:
        if fill != "black":
            continue
        pts = [convert(p) for p in points]
        ex = (min(p[0] for p in pts) + max(p[0] for p in pts)) / 2
        ez = (min(p[1] for p in pts) + max(p[1] for p in pts)) / 2
        rx = (max(p[0] for p in pts) - min(p[0] for p in pts)) / 2
        rz = (max(p[1] for p in pts) - min(p[1] for p in pts)) / 2
        hit, location, *_ = soft.ray_cast(Vector((ex, -3, ez)), Vector((0, 1, 0)))
        assert hit, "eye ray missed"
        eyes.ball("ink", (ex, location.y + .012, ez), rx * 1.08, 14, 10, sz=rz / rx)
        eyes.ball("white", (ex + rx * .25, location.y + .012 - rx * 1.08, ez + rz * .38), rx * .28, 8, 6)
    eye_object = eyes.object("kiro_eyes")
    bpy.ops.object.select_all(action="DESELECT")
    soft.select_set(True)
    eye_object.select_set(True)
    bpy.context.view_layer.objects.active = soft
    bpy.ops.object.join()
    soft.name = soft.data.name = "kiro"
    low = [min(v.co[k] for v in soft.data.vertices) for k in range(3)]
    high = [max(v.co[k] for v in soft.data.vertices) for k in range(3)]
    soft.data.transform(Matrix.Translation((-(low[0] + high[0]) / 2, -(low[1] + high[1]) / 2, -low[2])))
    return soft


# ---------------------------------------------------------------- export + contract check
SERVICES = {
    "amazon-s3": s3, "aws-lambda": lambda_, "amazon-dynamodb": dynamodb, "amazon-api-gateway": api_gateway,
    "amazon-cloudfront": cloudfront, "amazon-simple-queue-service-sqs": sqs, "amazon-rekognition": rekognition,
    "aws-glue": glue, "amazon-athena": athena, "amazon-cloudwatch": cloudwatch, "amazon-ec2": ec2,
}
OTHERS = {
    "island": island, "district-photo": district_photo, "district-tickets": district_tickets,
    "district-crowd": district_crowd, "kiro": None, "visitor": visitor, "pad": pad,
}


def read_glb(path):
    data = path.read_bytes()
    assert data[:4] == b"glTF"
    length = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20:20 + length])
    binary = data[20 + length + 8:]
    assert not doc.get("images") and not doc.get("textures"), f"{path.name}: textures"
    assert "KHR_draco_mesh_compression" not in doc.get("extensionsUsed", []), f"{path.name}: draco"
    assert all(not any(k in n for k in ("translation", "rotation", "scale", "matrix")) for n in doc["nodes"]), f"{path.name}: node transform"

    def values(index):
        acc = doc["accessors"][index]
        view = doc["bufferViews"][acc["bufferView"]]
        fmt = {5126: "f", 5123: "H", 5125: "I"}[acc["componentType"]]
        width = {"SCALAR": 1, "VEC3": 3}[acc["type"]]
        start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
        stride = view.get("byteStride", struct.calcsize(fmt) * width)
        return [struct.unpack_from("<" + fmt * width, binary, start + i * stride) for i in range(acc["count"])]

    triangles, points, tris = 0, [], []
    for mesh in doc["meshes"]:
        for prim in mesh["primitives"]:
            pos = values(prim["attributes"]["POSITION"])
            idx = [i[0] for i in values(prim["indices"])]
            triangles += len(idx) // 3
            points += pos
            tris += [(pos[idx[i]], pos[idx[i + 1]], pos[idx[i + 2]]) for i in range(0, len(idx), 3)]
    low = [min(p[k] for p in points) for k in range(3)]
    high = [max(p[k] for p in points) for k in range(3)]
    return triangles, low, high, points, tris


def check(stem, path):
    triangles, low, high, points, tris = read_glb(path)
    size = [high[k] - low[k] for k in range(3)]  # glTF: x, y(up), z
    centre = [(low[k] + high[k]) / 2 for k in range(3)]
    errors = []
    need = lambda ok, text: None if ok else errors.append(text)
    centred = lambda tol: abs(centre[0]) <= tol and abs(centre[2]) <= tol
    if stem in SERVICES:
        need(max(abs(low[0]), high[0], abs(low[2]), high[2]) <= 1.3 + 1e-4, "footprint exceeds 2.6 x 2.6")
        need(1.5 <= size[1] <= 4, f"height {size[1]:.2f}")
        need(triangles <= 6000, f"triangles {triangles}")
        need(abs(low[1]) < 1e-4 and centred(.06), f"origin {low[1]:.3f} {centre}")
    elif stem == "pad":
        need(size[0] <= 3 and size[2] <= 3 and size[1] < .3, f"size {size}")
        need(abs(low[1]) < 1e-4 and centred(.01), "origin")
    elif stem == "visitor":
        need(size[1] < .8, f"height {size[1]}")
        need(abs(low[1]) < 1e-4 and centred(.06), f"origin {centre}")
    elif stem == "kiro":
        need(1.4 <= size[1] <= 1.6, f"height {size[1]}")
        need(abs(low[1]) < 1e-4 and centred(.02), f"origin {centre}")
    elif stem == "island":
        need(triangles <= 20000, f"triangles {triangles}")
        need(high[1] <= .2, "top too high")
        inside = [p for p in points if abs(p[0]) <= 11 and abs(p[2]) <= 11 and p[1] > -1]
        need(all(abs(p[1]) < 1e-4 for p in inside), "playable area not flat")
    else:  # districts
        need(abs(low[1]) < 1e-4, f"base {low[1]}")
        radius = max(math.hypot(p[0], p[2]) for p in points)
        need(radius <= 17.0 + 1e-3, f"outer radius {radius:.2f}")
        bad = 0
        for tri in tris:  # sample triangle interiors too, so long spans cannot cross the plaza
            for a, b, c in ((1, 0, 0), (0, 1, 0), (0, 0, 1), (.5, .5, 0), (0, .5, .5), (.5, 0, .5), (1 / 3, 1 / 3, 1 / 3)):
                x = a * tri[0][0] + b * tri[1][0] + c * tri[2][0]
                z = a * tri[0][2] + b * tri[1][2] + c * tri[2][2]
                bad += max(abs(x), abs(z)) <= 11 or math.hypot(x, z) < 12 - 1e-3
        need(not bad, f"{bad} samples inside the play area / radius 12")
        offenders = {(round(p[0]), round(-p[2])) for p in points
                     if max(abs(p[0]), abs(p[2])) <= 11 or not 12 - 1e-3 <= math.hypot(p[0], p[2]) <= 17 + 1e-3}
        if offenders:
            print("CITY offenders (x, blender y)", stem, sorted(offenders))
    info = {"triangles": triangles, "bytes": path.stat().st_size,
            "min": [round(v, 2) for v in low], "max": [round(v, 2) for v in high]}
    return info, errors


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    manifest, failures = {}, []
    for stem, build in {**SERVICES, **OTHERS}.items():
        bpy.ops.wm.read_factory_settings(use_empty=True)
        MATS.clear()
        if stem == "kiro":
            obj = kiro_object()
        else:
            builder = Builder()
            build(builder)
            if stem.startswith("district"):  # slanted legs would dip just under the ground
                for v in builder.verts:
                    v.z = max(v.z, 0)
            obj = builder.object(stem)
        bpy.ops.object.select_all(action="DESELECT")
        obj.select_set(True)
        path = OUT / f"{stem}.glb"
        bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_selection=True, export_yup=True,
                                  export_texcoords=False, export_normals=True, export_animations=False,
                                  export_draco_mesh_compression_enable=False)
        info, errors = check(stem, path)
        print(f"CITY {stem:34} tris={info['triangles']:6} bytes={info['bytes']:7} min={info['min']} max={info['max']}")
        failures += [f"{stem}: {e}" for e in errors]
        manifest[stem] = {"file": path.name, "triangles": info["triangles"], "bytes": info["bytes"]}
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    total = sum(v["bytes"] for v in manifest.values())
    print(f"CITY total bytes={total}")
    if total >= 2_500_000:
        failures.append(f"total bytes {total}")
    for failure in failures:
        print("CITY FAIL", failure)
    if failures:
        raise SystemExit(1)
    print("CITY contract OK")


if __name__ == "__main__":
    main()
