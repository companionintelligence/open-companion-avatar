"""Run blender -b --factory-startup -t 4 --python-exit-code 1 -P scripts/story-artifacts.py.

Original field props, measured in metres. Front is -Y. Each prop exports a
single rigid mesh split by finish. Three.js adds the shared timber and relief
maps using the metre-based UVs, so each GLB can travel without a texture copy.
"""

import random
from math import cos, pi, sin, tau
from pathlib import Path

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

OUT = Path(__file__).resolve().parents[1] / "assets/environments/artifacts"
OUT.mkdir(exist_ok=True)
X = (pi / 2, 0, 0)
Y = (0, pi / 2, 0)
Z = (0, 0, 0)


def finish(name, color, metal=0.04, rough=0.48):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    sockets = m.node_tree.nodes["Principled BSDF"].inputs
    sockets["Base Color"].default_value = [
        ((c / 255 + 0.055) / 1.055) ** 2.4 for c in bytes.fromhex(color)
    ] + [1]
    sockets["Metallic"].default_value = metal
    sockets["Roughness"].default_value = rough
    return m


iron = finish("Cast", "28343b", 0.45)
steel = finish("Brushed", "b8c2c6", 0.72, 0.34)
brass = finish("Brass", "e5aa54", 0.65, 0.29)
copper = finish("Copper", "d6693d", 0.61, 0.28)
ink = finish("Rubber", "17191f", 0.01, 0.67)
oak = finish("Oak", "f9ba84")
cedar = finish("Cedar", "c07548")
leather = finish("Saddle", "904631")
cream = finish("Ivory", "ebd9af")
paper = finish("Paper", "fff4d6", 0.01, 0.76)
red = finish("Lacquer", "b62c21", 0.14, 0.33)
indigo = finish("Indigo", "315877")
jade = finish("Jade", "277260")
amber = finish("Ochre", "e79b28")
rescue = finish("Safety", "ff6126")
glass = finish("Lens", "174053", 0.55, 0.17)
light = finish("Focus", "81ddd9", 0.18, 0.23)
wheat = finish("Fibre", "d1a271", 0.01, 0.76)


def begin():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    random.seed(7)


def shape(at, mat, rot=Z):
    o = bpy.context.object
    o.location = at
    o.rotation_euler = rot
    o.data.materials.append(mat)
    return o


def slab(at, size, mat, bevel=0.008, rot=Z):
    bpy.ops.mesh.primitive_cube_add(size=1)
    o = shape(at, mat, rot)
    o.data.transform(Matrix.Diagonal((*size, 1)))
    if bevel:
        mod = o.modifiers.new("Edge wear", "BEVEL")
        mod.width = min(min(size) * 0.44, bevel)
        mod.segments = 3 if bevel > 0.03 else 2
        mod.harden_normals = True
    return o


def drum(at, r, h, mat, rot=Z, n=24, taper=1):
    bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r, radius2=r * taper, depth=h)
    o = shape(at, mat, rot)
    for f in o.data.polygons:
        f.use_smooth = len(f.vertices) == 4
    return o


def bar(a, b, r, mat, n=12):
    delta = Vector(b) - Vector(a)
    return drum(
        (Vector(a) + Vector(b)) * 0.5,
        r,
        delta.length,
        mat,
        delta.to_track_quat("Z", "Y").to_euler(),
        n,
    )


def ring(at, r, tube, mat, rot=Z, n=36):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=r, minor_radius=tube, major_segments=n, minor_segments=7
    )
    o = shape(at, mat, rot)
    for f in o.data.polygons:
        f.use_smooth = True


def oval(at, size, mat, rot=Z):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=8)
    o = shape(at, mat, rot)
    o.scale = size
    for f in o.data.polygons:
        f.use_smooth = True


def text(at, label, size, mat=paper, rot=X):
    bpy.ops.object.text_add()
    o = shape(at, mat, rot)
    o.data.body = label
    o.data.align_x = "CENTER"
    o.data.align_y = "CENTER"
    o.data.size = size
    o.data.resolution_u = 2


def bolts(cx, y, cz, radius, count, r=0.012, mat=steel):
    for i in range(count):
        a = tau * i / count
        drum((cx + radius * cos(a), y, cz + radius * sin(a)), r, 0.018, mat, X, 6)


def bake_cavities(mesh):
    """Bake short-range ambient occlusion only. The real sun and room lights
    still move independently in the browser. Keep the 24 rays deterministic.
    """
    bvh = BVHTree.FromPolygons(
        [v.co for v in mesh.vertices], [f.vertices for f in mesh.polygons]
    )
    colors = mesh.color_attributes.new(
        name="Occlusion", type="BYTE_COLOR", domain="POINT"
    )
    rays = []
    for i in range(24):
        z = (i + 0.5) / 12 - 1
        r = (1 - z * z) ** 0.5
        rays.append(Vector((r * cos(2.4 * i), r * sin(2.4 * i), z)))
    for vertex in mesh.vertices:
        normal = vertex.normal
        start = vertex.co + normal * 0.001
        visible = total = 0.001
        for ray in rays:
            weight = normal.dot(ray)
            if weight <= 0:
                continue
            hit = bvh.ray_cast(start, ray, 0.31)[3]
            total += weight
            visible += weight * (1 if hit is None else hit / 0.31)
        gain = 0.31 + 0.69 * (visible / total)
        colors.data[vertex.index].color = (gain, gain, gain, 1)


def save(name):
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.join()
    obj = bpy.context.object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    obj.name = name
    mesh = obj.data
    mesh.name = name
    uv = mesh.uv_layers.active or mesh.uv_layers.new()
    for poly in mesh.polygons:
        axis = max(range(3), key=lambda i: abs(poly.normal[i]))
        for idx in poly.loop_indices:
            v = mesh.vertices[mesh.loops[idx].vertex_index].co
            uv.data[idx].uv = (v[1 if axis == 0 else 0], v[1 if axis == 2 else 2])
    bake_cavities(mesh)
    bpy.ops.export_scene.gltf(
        filepath=str(OUT / (name + ".glb")),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_tangents=False,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=False,
    )


def easel(h, radius, mat):
    for i in range(3):
        a = (i + 0.75) * tau / 3
        c, s = cos(a), sin(a)
        bar((radius * c, radius * s, 0.02), (0.07 * c, 0.07 * s, h), 0.035, mat)
        bar(
            (radius * c, radius * s, 0),
            (0.9 * radius * c, 0.9 * radius * s, 0.19),
            0.039,
            iron,
        )
        bar(
            (0, 0, h * 0.34),
            (radius * 0.68 * c, radius * 0.68 * s, h * 0.4),
            0.015,
            steel,
        )
    drum((0, 0, h), 0.164, 0.09, iron)
    drum((0, 0, h + 0.048), 0.134, 0.02, brass)


def trolley(w, d, h, wheel=False, mat=iron):
    z = 0.13 if wheel else 0
    for x in (-w / 2 + 0.045, w / 2 - 0.045):
        for y in (-d / 2 + 0.045, d / 2 - 0.045):
            if wheel:
                drum((x, y, 0.073), 0.073, 0.05, ink, X)
                drum((x, y, 0.073), 0.049, 0.06, steel, X)
            slab((x, y, (h + z) * 0.5), (0.061, 0.061, h - z), mat)
    slab((0, 0, h - 0.034), (w, d, 0.068), mat)
    slab((0, 0, z + 0.14), (w - 0.02, d - 0.02, 0.03), mat)


def wheel(x, z, r, y=0):
    ring((x, y, z), r, 0.029, ink, X, 52)
    ring((x, y, z), r - 0.033, 0.012, steel, X, 52)
    drum((x, y, z), 0.038, 0.133, iron, X)
    for j in range(18):
        a = tau * j / 18
        bar(
            (x, y + 0.035 * (-1) ** j, z),
            (x + cos(a) * (r - 0.04), y, z + sin(a) * (r - 0.04)),
            0.003,
            steel,
            5,
        )


def reel(x, y, z, r, mat):
    drum((x, y, z), r * 0.83, 0.086, ink, X)
    for side in [-1, 1]:
        drum((x, y + side * 0.046, z), r, 0.012, mat, X, 48)
    drum((x, y - 0.064, z), r * 0.19, 0.04, steel, X)
    bolts(x, y - 0.057, z, r * 0.65, 6, r * 0.193, iron)


def drawer(x, y, z, w, h, mat):
    slab((x, y, z), (w, 0.045, h), mat)
    slab((x, y - 0.029, z), (0.2, 0.028, 0.072), brass)
    slab((x, y - 0.046, z), (0.158, 0.012, 0.049), cream)
    bar(
        (x - 0.078, y - 0.067, z - 0.061),
        (x + 0.078, y - 0.067, z - 0.061),
        0.014,
        brass,
    )


# Lantern market. A handcart with wicker bushels and late pears.
begin()
for y in [-0.38, 0.38]:
    wheel(0, 0.319, 0.29, y)
bar((0, -0.46, 0.319), (0, 0.46, 0.319), 0.029, iron)
for y in [-0.27, 0.27]:
    slab((0.08, y, 0.394), (1.29, 0.063, 0.068), cedar)
    slab((0.31, y, 0.225), (0.056, 0.056, 0.45), cedar)
for i in range(8):
    slab((-0.458 + i * 0.131, 0, 0.445), (0.125, 0.72, 0.052), oak)
for x in [-0.255, 0.24]:
    drum((x, 0, 0.635), 0.17, 0.34, wheat, n=26, taper=1.32)
    for i in range(13):
        ring((x, 0, 0.486 + i * 0.026), 0.172 + i * 0.0045, 0.013, oak, n=22)
    for i in range(12):
        a = i * tau / 12
        bar(
            (x + 0.173 * cos(a), 0.173 * sin(a), 0.48),
            (x + 0.231 * cos(a), 0.231 * sin(a), 0.81),
            0.009,
            cedar,
            6,
        )
    for i in range(15):
        a = 2.4 * i
        r = 0.047 * i**0.5
        u, v, z = x + r * cos(a), r * sin(a), 0.908 - 0.61 * r
        oval(
            (u, v, z),
            (0.057, 0.057, 0.066),
            random.choice([rescue, red, amber] if x > 0 else [jade, amber, wheat]),
        )
        bar((u, v, z + 0.045), (u + 0.01, v, z + 0.085), 0.005, cedar, 5)
        oval((u + 0.021, v, z + 0.077), (0.031, 0.014, 0.008), jade, (0, 0.5, a))
slab((0, 0.184, 1.05), (0.396, 0.033, 0.217), iron)
bar((0, 0.21, 0.413), (0, 0.21, 1.14), 0.017, oak)
text((0, 0.164, 1.05), "LATE PEARS", 0.062)
save("kitchen")

# Relay depot. Small-wheeled step-through postal cycle and paired saddlebags.
begin()
for x in [-0.443, 0.443]:
    wheel(x, 0.266, 0.237)
bar((-0.443, 0, 0.266), (-0.265, 0, 0.757), 0.024, steel)
bar((-0.393, 0, 0.386), (0.08, 0, 0.269), 0.043, jade)
bar((-0.322, 0, 0.625), (0.113, 0, 0.411), 0.03, jade)
bar((0.081, 0, 0.269), (0.16, 0, 0.75), 0.03, jade)
bar((0.081, 0, 0.269), (0.443, 0, 0.266), 0.022, steel)
bar((0.138, 0, 0.606), (0.443, 0, 0.266), 0.022, jade)
drum((0.081, -0.038, 0.269), 0.107, 0.024, steel, X)
ring((0.081, -0.055, 0.269), 0.082, 0.012, iron, X)
bar((0.081, -0.064, 0.269), (0.014, -0.064, 0.141), 0.012, steel)
slab((0.014, -0.101, 0.141), (0.051, 0.121, 0.027), ink)
for z in [0.183, 0.357]:
    bar((0.081, -0.044, z), (0.443, -0.044, 0.266 + (z - 0.269) * 0.29), 0.009, ink)
oval((0.14, 0, 0.751), (0.119, 0.108, 0.034), leather)
bar((-0.265, 0, 0.757), (-0.257, 0, 0.899), 0.023, steel)
bar((-0.257, -0.238, 0.899), (-0.257, 0.238, 0.899), 0.015, steel)
for side in [-1, 1]:
    bar((-0.257, side * 0.238, 0.899), (-0.133, side * 0.238, 0.923), 0.023, leather)
    bar((0.443, side * 0.06, 0.266), (0.451, side * 0.06, 0.579), 0.014, steel)
    bar((0.081, side * 0.038, 0.269), (0.178, side * 0.302, 0.018), 0.013, iron)
    slab((0.414, side * 0.165, 0.407), (0.419, 0.169, 0.425), leather, 0.056)
    slab((0.414, side * 0.249, 0.529), (0.417, 0.045, 0.17), amber, 0.019)
    for x in [0.286, 0.548]:
        slab((x, 0.277 * side, 0.442), (0.039, 0.024, 0.336), ink)
        slab((x, 0.296 * side, 0.437), (0.052, 0.02, 0.065), brass)
        slab((x, 0.309 * side, 0.437), (0.031, 0.016, 0.043), leather)
slab((0.428, 0, 0.591), (0.421, 0.154, 0.027), steel)
slab((-0.32, 0, 0.756), (0.02, 0.25, 0.26), iron)
slab((0.419, -0.255, 0.338), (0.205, 0.018, 0.115), cream)
text((0.419, -0.268, 0.339), "217", 0.119, iron)
drum((-0.346, 0, 0.757), 0.069, 0.082, brass, Y)
drum((-0.392, 0, 0.757), 0.05, 0.02, light, Y)
save("workshop")

# Lake exposure station. Walnut plate camera with leather bellows.
begin()
easel(0.96, 0.538, cedar)
slab((0, 0, 1.034), (0.508, 0.741, 0.05), oak)
for y in [0.281, -0.268]:
    slab((0, y, 1.332), (0.542, 0.078, 0.556), cedar, 0.022)
    for x in [-0.236, 0.236]:
        slab((x, y - 0.041, 1.332), (0.026, 0.016, 0.51), brass)
        for z in [1.117, 1.559]:
            drum((x, y - 0.056, z), 0.011, 0.014, steel, X)
for i in range(11):
    w = 0.446 + 0.023 * cos(i * pi)
    slab((0, i * 0.044 - 0.216, 1.332), (w, 0.047, w), ink, 0.018)
slab((0, -0.315, 1.332), (0.392, 0.02, 0.384), iron)
for i, (r, finish_) in enumerate(
    [
        (0.16, brass),
        (0.127, ink),
        (0.124, brass),
        (0.135, iron),
        (0.138, brass),
        (0.107, glass),
    ]
):
    drum((0, -0.334 - i * 0.038, 1.332), r, 0.042, finish_, X, 40)
ring((0, -0.548, 1.332), 0.077, 0.005, light, X)
bolts(0, -0.35, 1.332, 0.143, 8, 0.009)
slab((0.304, 0, 1.137), (0.17, 0.401, 0.196), leather)
for i in range(4):
    slab((0.304, 0.119 - i * 0.075, 1.321 + i * 0.024), (0.163, 0.022, 0.217), glass)
    slab((0.304, 0.119 - i * 0.075, 1.43 + i * 0.024), (0.169, 0.028, 0.011), steel)
text((0.304, -0.203, 1.16), "14 IV", 0.057)
save("observatory")

# Harbour studio. Reel-to-reel tape machine with a tension arm and VU meters.
begin()
for x in [-0.369, 0.369]:
    bar((x, -0.268, 0.012), (x, 0.227, 1.25), 0.032, steel)
    bar((x, 0.288, 0.012), (x, -0.151, 0.845), 0.032, steel)
bar((-0.369, 0, 0.352), (0.369, 0, 0.352), 0.027, steel)
slab((0, 0, 1.097), (0.966, 0.359, 0.974), cedar, 0.045)
slab((0, -0.192, 1.097), (0.913, 0.045, 0.946), iron)
for x in [-0.215, 0.215]:
    reel(x, -0.267, 1.333, 0.198, steel)
    drum((x, -0.251, 1.091), 0.042, 0.07, brass, X)
    bar((x * 1.74, -0.263, 1.287), (x, -0.263, 1.065), 0.006, ink)
    slab((x, -0.233, 0.837), (0.228, 0.035, 0.138), cream)
    for i in range(9):
        a = (i - 4) * 0.217
        bar(
            (x + sin(a) * 0.108, -0.256, 0.762 + cos(a) * 0.108),
            (x + sin(a) * 0.124, -0.256, 0.762 + cos(a) * 0.124),
            0.002,
            ink,
        )
    bar((x, -0.262, 0.77), (x + 0.042, -0.262, 0.873), 0.004, red)
bar((-0.215, -0.253, 1.065), (0.215, -0.253, 1.065), 0.006, ink)
slab((0, -0.257, 1.051), (0.279, 0.119, 0.139), iron)
text((0, -0.318, 1.052), "LIVE", 0.067, light)
for i in range(8):
    slab(
        ((i - 3.5) * 0.079, -0.241, 0.682),
        (0.066, 0.066, 0.055),
        [red, ink, jade, ink, cream, cream, ink, ink][i],
    )
save("record-shop")

# Night dispatch. A cast-enamel time clock and punched-card pigeonholes.
begin()
slab((0, 0, 0.058), (0.586, 0.584, 0.116), iron, 0.039)
drum((0, 0, 0.423), 0.157, 0.658, indigo, n=28, taper=0.7)
for z in [0.124, 0.727]:
    drum((0, 0, z), 0.171, 0.038, brass)
slab((0, 0, 1.068), (0.608, 0.313, 0.72), indigo, 0.075)
slab((0, 0, 1.456), (0.336, 0.142, 0.128), paper)
slab((0, -0.179, 0.897), (0.421, 0.071, 0.147), iron)
slab((0, -0.218, 0.919), (0.355, 0.011, 0.031), ink)
slab((0, -0.25, 0.937), (0.196, 0.14, 0.015), cream, rot=(0.34, 0, 0))
drum((0, -0.153, 1.186), 0.192, 0.071, brass, X, 48)
drum((0, -0.191, 1.186), 0.174, 0.017, paper, X, 48)
for i in range(12):
    a = tau * i / 12
    slab(
        (0.149 * sin(a), -0.203, 1.186 + 0.149 * cos(a)),
        (0.012, 0.009, 0.031),
        iron,
        0,
        (0, a, 0),
    )
for x, z in [(0.119, 1.226), (-0.041, 1.26)]:
    bar((0, -0.212, 1.186), (x, -0.212, z), 0.008, ink)
drum((0, -0.22, 1.186), 0.016, 0.019, red, X)
slab((0.427, 0, 1.023), (0.264, 0.106, 0.688), oak)
for i in range(6):
    z = 0.776 + i * 0.095
    slab((0.427, -0.064, z + 0.056), (0.19, 0.014, 0.101), cream if i != 4 else light)
    slab((0.427, -0.081, z), (0.236, 0.044, 0.062), cedar)
    text((0.427, -0.105, z), f"0{i + 1}", 0.053)
text((0, -0.218, 0.862), "NIGHT  /  07", 0.045)
save("retrofutura")

# Mountain records depot. Line printer with sprocket-fed payroll forms.
begin()
trolley(1.109, 0.788, 0.692, True, iron)
slab((0, 0, 0.908), (1.088, 0.745, 0.431), cream, 0.056)
slab((0, 0, 1.157), (1.016, 0.607, 0.129), indigo, 0.029)
slab((0, 0, 1.225), (0.776, 0.185, 0.036), ink)
for i in range(11):
    slab((-0.344, -0.377, 0.759 + 0.021 * i), (0.213, 0.022, 0.009), iron, 0)
for i in range(5):
    drum(
        (0.17 + i * 0.066, -0.381, 0.965),
        0.022,
        0.028,
        [jade, ink, light, amber, red][i],
        X,
    )
slab((0, 0.057, 1.418), (0.652, 0.013, 0.362), paper, rot=(-0.31, 0, 0))
for side in [-1, 1]:
    for i in range(13):
        slab(
            (side * 0.304, 0.002 + i * 0.008, 1.252 + 0.026 * i),
            (0.012, 0.016, 0.012),
            ink,
            0,
        )
for i in range(7):
    slab(
        (-0.067 + i % 3 * 0.024, 0.002 + i * 0.016, 1.273 + 0.051 * i),
        (0.336 + 0.069 * (i % 4), 0.012, 0.009),
        iron,
        0,
    )
text((0, 0.093, 1.553), "NET PAY", 0.042, iron, (1.26, 0, 0))
for i in range(9):
    slab(
        (0, -0.067, 0.314 + 0.021 * i), (0.661, 0.473, 0.019), paper if i % 2 else cream
    )
save("datacenter-1970s")


# River archive. Banker's lamp and an opened ledger on a bailiff's writing desk.
begin()
for x in [-0.532, 0.532]:
    for y in [-0.31, 0.31]:
        drum((x, y, 0.38), 0.026, 0.76, cedar, taper=1.7)
        drum((x, y, 0.039), 0.029, 0.076, brass)
    bar((x, -0.311, 0.248), (x, 0.311, 0.248), 0.025, cedar)
bar((-0.532, 0.23, 0.248), (0.532, 0.23, 0.248), 0.022, cedar)
slab((0, 0, 0.73), (1.116, 0.65, 0.172), cedar)
slab((0, 0, 0.843), (1.234, 0.799, 0.064), oak, 0.023)
for sign in [-1, 1]:
    drawer(sign * 0.263, -0.339, 0.717, 0.485, 0.144, cedar)
    slab((sign * 0.205, -0.096, 0.886), (0.419, 0.479, 0.02), leather)
    slab(
        (sign * 0.202, -0.096, 0.924),
        (0.388, 0.452, 0.058),
        cream,
        rot=(0, -0.042 * sign, 0),
    )
    for i in range(9):
        slab(
            (sign * 0.207, -0.275 + i * 0.044, 0.956),
            (0.29, 0.002, 0.002),
            ink,
            0,
            (0, -0.042 * sign, 0),
        )
    for i in range(4):
        u = sign * (0.055 + i * 0.091)
        slab((u, -0.096, 0.957 + 0.042 * (abs(u) - 0.2)), (0.002, 0.37, 0.002), red, 0)
drum((0.32, 0.244, 0.904), 0.124, 0.058, brass)
bar((0.32, 0.242, 0.916), (0.32, 0.242, 1.323), 0.024, brass)
bar((0.32, 0.242, 1.323), (0.157, 0.07, 1.323), 0.022, brass)
oval((0.157, 0.05, 1.311), (0.216, 0.097, 0.104), jade)
oval((0.157, 0.05, 1.251), (0.17, 0.074, 0.061), light)
bar((-0.188, -0.103, 0.975), (-0.079, 0.084, 0.975), 0.009, indigo)
save("museum-1960s")

# Assembly court. Bent-tube desk, matching chair and a class set of workbooks.
begin()
for side in [-1, 1]:
    x = side * 0.435
    for y in [-0.306, 0.142]:
        drum((x, y, 0.357), 0.026, 0.707, jade)
        drum((x, y, 0.022), 0.03, 0.044, ink)
    bar((x, -0.306, 0.09), (x, 0.142, 0.09), 0.02, jade)
    x = side * 0.212
    for y in [0.223, 0.606]:
        drum((x, y, 0.225), 0.021, 0.45, iron)
    bar((x, 0.606, 0.425), (x, 0.682, 1.124), 0.018, jade)
slab((0, 0.418, 0.464), (0.516, 0.465, 0.052), oak, 0.021)
slab((0, 0.638, 0.989), (0.546, 0.051, 0.243), cedar, 0.022, (-0.105, 0, 0))
slab((0, -0.08, 0.635), (0.936, 0.518, 0.128), jade)
slab((0, -0.084, 0.739), (1.016, 0.574, 0.076), oak, 0.032)
text((0, -0.343, 0.635), "ROOM  12", 0.085)
for i in range(9):
    slab(
        (-0.168, -0.114, 0.791 + i * 0.032),
        (0.304, 0.393, 0.031),
        [indigo, cream, red][i % 3],
        0.003,
        (0, 0, 0.039 * sin(i)),
    )
slab((0.235, -0.141, 0.821), (0.337, 0.19, 0.083), leather, 0.032)
for j in range(9):
    a = 0.345 * sin(j)
    drum(
        (0.287 + 0.027 * sin(j * 11), 0.028 + 0.009 * j, 0.962),
        0.011,
        0.342,
        [red, jade, amber][j % 3],
        (0, a, 0),
        6,
    )
drum((0.285, 0.069, 0.873), 0.07, 0.186, indigo)
ring((0.285, 0.069, 0.966), 0.07, 0.006, cream)
slab((0, -0.267, 1.056), (0.481, 0.045, 0.018), amber, 0.003, (0, 0, -0.057))
save("museum-1970s")

# Open-air cinema. Cel registration stand, red focus knob and movable film head.
begin()
trolley(0.958, 0.692, 0.711, True, iron)
slab((0, 0.189, 1.191), (0.084, 0.089, 0.968), steel)
for i in range(13):
    slab((0.034, 0.147, 1.016 + i * 0.046), (0.017, 0.016, 0.006), ink, 0)
slab((0, 0.028, 1.532), (0.102, 0.377, 0.117), iron)
slab((0, -0.105, 1.442), (0.294, 0.23, 0.247), indigo, 0.028)
for side in [-1, 1]:
    reel(0.142 * side, -0.109, 1.67, 0.126, steel)
    drum((0.172 * side, -0.096, 1.442), 0.06, 0.06, red, Y)
drum((0, -0.145, 1.286), 0.082, 0.142, iron)
ring((0, -0.145, 1.238), 0.083, 0.008, brass)
slab((0, -0.087, 0.776), (0.799, 0.476, 0.129), cedar, 0.023)
slab((0, -0.087, 0.845), (0.698, 0.406, 0.018), light)
for j in range(4):
    x = (j - 1.5) * 0.163
    slab((x, -0.113, 0.861), (0.142, 0.23, 0.015), paper)
    ring((x, -0.113, 0.872), 0.048, 0.006, ink)
    bar(
        (x, -0.113, 0.874),
        (x + 0.039 * cos(j), -0.113 + 0.039 * sin(j), 0.874),
        0.004,
        red,
    )
for i in range(3):
    drum((-0.093 * i, 0.006, 0.294 + 0.05 * i), 0.188, 0.042, steel)
text((0, -0.337, 0.777), "FRAME   024", 0.062, paper)
save("museum-1980s")

# Coastal relay. School CRT terminal with a stack of 3.5-inch floppies.
begin()
trolley(1.08, 0.811, 0.624, True, indigo)
slab((0, 0.045, 0.719), (0.722, 0.564, 0.191), cream, 0.027)
slab((0, -0.244, 0.741), (0.477, 0.016, 0.018), iron)
slab((0.295, -0.244, 0.741), (0.041, 0.017, 0.041), jade)
drum((0, 0.057, 0.846), 0.169, 0.07, iron)
slab((0, 0.061, 1.155), (0.66, 0.55, 0.581), cream, 0.057)
slab((0, -0.217, 1.19), (0.578, 0.068, 0.449), iron, 0.033)
slab((0, -0.249, 1.19), (0.535, 0.057, 0.396), glass, 0.028)
text((-0.072, -0.281, 1.286), "MAIL  /  SEND", 0.053, light)
for j in range(4):
    slab(
        (-0.091, -0.279, 1.236 - j * 0.043), (0.276 - j * 0.014, 0.006, 0.008), light, 0
    )
for j in range(5):
    slab((-0.206 + j * 0.055, -0.219, 0.937), (0.034, 0.015, 0.016), ink)
drum((0.226, -0.225, 0.934), 0.021, 0.019, jade, X)
slab((0, -0.319, 0.645), (0.656, 0.166, 0.042), cream)
for i in range(16):
    for j in range(4):
        slab(
            ((i - 7.5) * 0.038, -0.37 + j * 0.036, 0.669),
            (0.031, 0.027, 0.021),
            indigo if i > 13 else paper,
            0,
        )
for i in range(11):
    slab(
        (0.446, 0.105, 0.644 + i * 0.014),
        (0.163, 0.168, 0.011),
        [red, indigo, cream][i % 3],
        0.003,
    )
slab((0.446, 0.133, 0.796), (0.141, 0.089, 0.004), paper, 0.001)
slab((0.446, 0.038, 0.796), (0.09, 0.032, 0.004), steel, 0.001)
save("museum-1990s")

# Daylight capture court. Windsor chair with checkerboards and reference rulers.
begin()
oval((0, 0, 0.519), (0.343, 0.301, 0.058), oak)
for x in [-1, 1]:
    for y in [-1, 1]:
        bar((x * 0.303, y * 0.268, 0.019), (x * 0.199, y * 0.149, 0.531), 0.026, cedar)
        oval((x * 0.303, y * 0.268, 0.024), (0.032, 0.032, 0.023), cedar)
    bar((x * 0.251, -0.217, 0.228), (x * 0.251, 0.217, 0.228), 0.021, cedar)
bar((-0.251, 0, 0.228), (0.251, 0, 0.228), 0.02, cedar)
previous = None
for i in range(9):
    t = (i - 4) / 4
    z = 1.107 + 0.145 * cos(t * pi / 2)
    bar(
        (t * 0.287, 0.09 + 0.136 * cos(t * pi / 2), 0.495),
        (t * 0.37, 0.179 + 0.122 * cos(t * pi / 2), z),
        0.021 if abs(t) == 1 else 0.014,
        cedar,
    )
    if i:
        bar(previous, (t * 0.37, 0.179 + 0.122 * cos(t * pi / 2), z), 0.041, oak)
    previous = (t * 0.37, 0.179 + 0.122 * cos(t * pi / 2), z)
for x in [-0.49, 0.49]:
    drum((x, 0, 0.039), 0.096, 0.078, iron)
    for i in range(12):
        slab(
            (x, 0, 0.121 + i * 0.084),
            (0.049, 0.042, 0.084),
            ink if i % 2 else paper,
            0.001,
        )
    slab((x, 0, 1.138), (0.221, 0.024, 0.221), paper)
    for i in [-1, 1]:
        slab((x + i * 0.052, -0.013, 1.138 + i * 0.052), (0.104, 0.008, 0.104), ink, 0)
for i in range(3):
    slab((0.04, 0, 0.589 + i * 0.021), (0.267, 0.29, 0.019), indigo if i % 2 else iron)
save("gaussian-workshop")

# Woodland screening court. Hand-cranked 35 mm projector on a folding tripod.
begin()
easel(0.868, 0.532, steel)
slab((0, 0, 1.167), (0.453, 0.361, 0.491), iron, 0.031)
slab((0, -0.185, 1.167), (0.404, 0.019, 0.438), indigo, 0.008)
for sign in [-1, 1]:
    bar((0, 0, 1.182), (sign * 0.244, 0, 1.593), 0.036, iron)
    reel(sign * 0.244, -0.078, 1.593, 0.237, brass)
    bar((sign * 0.267, -0.085, 1.394), (sign * 0.155, -0.085, 1.337), 0.007, ink)
for j in range(4):
    drum(
        (0.261 + j * 0.059, 0, 1.215),
        0.109 + j * 0.009,
        0.059,
        brass if j % 2 else iron,
        Y,
    )
drum((0.471, 0, 1.215), 0.105, 0.022, glass, Y)
drum((0, -0.245, 1.141), 0.061, 0.107, steel, X)
bar((0, -0.297, 1.141), (0.105, -0.297, 1.052), 0.018, brass)
drum((0.105, -0.344, 1.052), 0.023, 0.104, cedar, X)
for i in range(3):
    drum((-0.395, -0.177, 0.052 + 0.097 * i), 0.202, 0.095, steel, n=40)
    ring((-0.395, -0.177, 0.083 + 0.097 * i), 0.203, 0.006, iron)
text((0, -0.201, 1.31), "F  /  35", 0.064, cream)
save("none")


# Far bank. Cast postal pillar and a satchel of wax-sealed envelopes.
begin()
for z, r, h, mat in [
    (0.063, 0.366, 0.126, iron),
    (0.16, 0.31, 0.12, iron),
    (0.256, 0.282, 0.118, iron),
    (0.743, 0.267, 0.88, red),
    (1.204, 0.301, 0.074, iron),
    (1.273, 0.311, 0.08, red),
]:
    drum((0, 0, z), r, h, mat, n=48)
for z, r in [(0.177, 0.318), (0.29, 0.282), (1.154, 0.272), (1.225, 0.313)]:
    ring((0, 0, z), r, 0.021, brass)
oval((0, 0, 1.306), (0.324, 0.324, 0.154), red)
oval((0, 0, 1.465), (0.052, 0.052, 0.068), brass)
slab((0, -0.249, 0.991), (0.427, 0.12, 0.123), iron, 0.023)
slab((0, -0.316, 0.992), (0.377, 0.026, 0.061), ink)
slab((0, -0.262, 0.723), (0.32, 0.065, 0.301), brass)
slab((0, -0.304, 0.721), (0.283, 0.023, 0.254), cream)
text((0, -0.319, 0.787), "POST", 0.083, ink)
text((0, -0.319, 0.691), "LAST  17:00", 0.033, ink)
for j in range(2):
    slab((0, -0.316, 0.622 + 0.025 * j), (0.227, 0.012, 0.006), iron, 0)
slab((0.458, -0.097, 0.207), (0.363, 0.301, 0.402), leather, 0.073)
for i in range(6):
    slab(
        (0.45, -0.186 + 0.039 * i, 0.41 + 0.021 * (i % 3)),
        (0.292, 0.016, 0.178),
        paper if i % 2 else wheat,
        rot=(0.08, 0.024 * i, 0),
    )
    slab(
        (0.551, -0.198 + 0.039 * i, 0.473 + 0.019 * (i % 3)), (0.054, 0.006, 0.036), red
    )
ring((0.458, -0.097, 0.415), 0.131, 0.018, leather, X)
slab((0.458, -0.254, 0.169), (0.051, 0.029, 0.267), cedar)
slab((0.458, -0.277, 0.217), (0.068, 0.027, 0.058), brass)
save("cinder-gate")

# Outer breakwater. Rescue winch with geared brake and a ring buoy.
begin()
slab((0, 0, 0.065), (1.049, 0.76, 0.13), iron, 0.031)
for s in [-1, 1]:
    slab((s * 0.382, 0, 0.417), (0.102, 0.379, 0.751), rescue, 0.049)
    drum((s * 0.382, 0, 0.808), 0.183, 0.114, rescue, Y)
    drum((s * 0.382, 0, 0.808), 0.119, 0.129, steel, Y)
    drum((s * 0.302, 0, 0.808), 0.331, 0.041, iron, Y, 44)
    for y in [-0.257, 0.257]:
        bar((s * 0.382, y, 0.134), (s * 0.382, 0, 0.674), 0.052, iron)
        drum((s * 0.423, y, 0.15), 0.04, 0.046, steel, n=6)
drum((0, 0, 0.808), 0.249, 0.517, wheat, Y, 40)
for j in range(15):
    ring(((j - 7) * 0.037, 0, 0.808), 0.252, 0.023, wheat, Y)
drum((0.477, 0, 0.808), 0.166, 0.077, iron, Y)
for j in range(14):
    a = tau * j / 14
    slab(
        (0.477, 0.175 * cos(a), 0.808 + 0.175 * sin(a)),
        (0.077, 0.056, 0.044),
        brass,
        rot=(a, 0, 0),
    )
bar((0.538, 0, 0.808), (0.538, -0.173, 0.558), 0.022, steel)
drum((0.593, -0.173, 0.558), 0.039, 0.154, ink, Y)
for x in [-0.232, 0.232]:
    bar((x, 0.276, 0.1), (x, 0.276, 1.575), 0.018, steel)
bar((-0.232, 0.276, 1.575), (0.232, 0.276, 1.575), 0.019, steel)
ring((0, 0.252, 1.296), 0.29, 0.068, rescue, X, 56)
for j in range(4):
    a = tau * j / 4 + 0.45
    drum((0.29 * cos(a), 0.252, 1.296 + 0.29 * sin(a)), 0.072, 0.104, paper, (0, -a, 0))
save("tidewatch")

# Upper glacier. Surveyor's corner reflector bank and a telescoping tribrach.
begin()
easel(1.011, 0.592, amber)
for i in [-1, 0, 1]:
    a = (i + 0.75) * tau / 3
    bar(
        (0.595 * cos(a), 0.595 * sin(a), 0.048),
        (0.359 * cos(a), 0.359 * sin(a), 0.473),
        0.024,
        steel,
    )
drum((0, 0, 1.116), 0.109, 0.129, jade)
drum((0, 0, 1.173), 0.119, 0.047, steel)
for s in [-1, 1]:
    slab((0.303 * s, 0, 1.401), (0.039, 0.093, 0.573), amber)
    drum((0.334 * s, 0, 1.423), 0.046, 0.084, iron, Y)
for z in [1.173, 1.677]:
    slab((0, 0, z), (0.634, 0.13, 0.044), amber)
slab((0, 0, 1.425), (0.541, 0.16, 0.401), indigo)
for i in range(6):
    x, z = 0.166 * (i % 3 - 1), 1.348 + 0.155 * (i // 3)
    drum((x, -0.094, z), 0.074, 0.052, steel, X)
    drum((x, -0.124, z), 0.06, 0.027, glass, X, 6)
    for j in range(3):
        a = tau * j / 3
        bar(
            (x, -0.141, z),
            (x + 0.051 * cos(a), -0.141, z + 0.051 * sin(a)),
            0.005,
            light,
        )
text((0, -0.071, 1.67), "N   +   07", 0.038, ink)
save("aurora-post")

# Orchard. Enamelled copper spare windings on an oak reel with insulators.
begin()
for sign in [-1, 1]:
    drum((sign * 0.364, 0, 0.467), 0.468, 0.063, oak, Y, 48)
    drum((sign * 0.364, 0, 0.467), 0.111, 0.087, iron, Y)
    drum((sign * 0.364, 0, 0.467), 0.052, 0.098, brass, Y)
    ring((sign * 0.364, 0, 0.467), 0.467, 0.018, iron, Y, 48)
    for i in range(9):
        a = tau * i / 9
        drum(
            (0.404 * sign, 0.378 * cos(a), 0.467 + 0.378 * sin(a)),
            0.019,
            0.017,
            iron,
            Y,
            6,
        )
drum((0, 0, 0.467), 0.348, 0.679, leather, Y, 40)
for j in range(24):
    ring(((j - 11.5) * 0.028, 0, 0.467), 0.348, 0.016, copper, Y)
slab((0, 0, 0.98), (0.824, 0.338, 0.094), cedar)
for x in [-0.226, 0, 0.226]:
    drum((x, 0, 1.17), 0.051, 0.297, brass)
    for j in range(4):
        drum((x, 0, 1.1 + 0.059 * j), 0.087, 0.036, jade, taper=0.71)
    oval((x, 0, 1.317), (0.047, 0.047, 0.047), brass)
bar((-0.226, -0.005, 1.327), (-0.226, -0.346, 0.615), 0.012, copper)
bar((0.226, -0.005, 1.327), (0.226, -0.346, 0.615), 0.012, copper)
text((0, -0.173, 0.98), "FIELD    12V", 0.058, paper)
save("storm-orchard")

# Orbital transfer ring. Two reinforced flight recorders in a charging yoke.
begin()
slab((0, 0, 0.064), (0.95, 0.834, 0.127), iron, 0.049)
for side in [-1, 1]:
    for y in [-0.26, 0.26]:
        bar((side * 0.41, y, 0.119), (side * 0.219, y * 0.73, 0.861), 0.049, steel)
    slab((side * 0.461, 0, 0.929), (0.054, 0.681, 0.267), iron)
    bar((side * 0.461, -0.18, 1.044), (side * 0.461, -0.18, 1.524), 0.022, iron)
    drum((side * 0.461, -0.18, 1.563), 0.025, 0.076, light)
slab((0, 0, 0.836), (0.942, 0.691, 0.089), iron, 0.021)
for i in range(2):
    x = (i - 0.5) * 0.414
    slab((x, 0, 1.094), (0.377, 0.584, 0.404), rescue, 0.061)
    for y in [-0.18, 0.18]:
        slab((x, y, 1.094), (0.389, 0.069, 0.429), steel, 0.031)
        slab((x, y, 1.295), (0.311, 0.078, 0.033), iron)
    slab((x, -0.296, 1.094), (0.31, 0.048, 0.252), iron, 0.029)
    bolts(x, -0.329, 1.094, 0.089, 8, 0.01)
    drum((x, -0.329, 1.094), 0.063, 0.033, steel, X)
    drum((x, -0.352, 1.094), 0.047, 0.033, glass, X)
    bolts(x, -0.371, 1.094, 0.028, 5, 0.007, brass)
    bar((x - 0.087, 0, 1.289), (x - 0.087, 0, 1.386), 0.018, iron)
    bar((x + 0.087, 0, 1.289), (x + 0.087, 0, 1.386), 0.018, iron)
    bar((x - 0.087, 0, 1.386), (x + 0.087, 0, 1.386), 0.018, iron)
    text((x, -0.298, 1.25), "FDR  " + ("A" if i == 0 else "B"), 0.048, ink)
for i in range(10):
    slab(
        ((i - 4.5) * 0.067, -0.349, 0.835),
        (0.051, 0.024, 0.018),
        light if i % 3 else rescue,
    )
save("star-ferry")

# Rubbings clipped to a mason's board. Each half of the mark is on a
# separate leaf, aligned at the torn edge by the two brass registration pins.
begin()
easel(0.62, 0.45, cedar)
slab((0, 0.05, 1.05), (0.94, 0.075, 0.82), oak, 0.023)
for s in (-1, 1):
    x = s * 0.2
    slab((x, 0, 1.05), (0.394, 0.025, 0.7), paper, 0.002)
    slab((x, -0.027, 1.38), (0.19, 0.025, 0.062), brass)
    drum((s * 0.032, -0.024, 0.744), 0.012, 0.03, brass, X)
    for i in range(4):
        j = i * 0.009
        bar((s * (0.33-j), -0.015, 0.91), (s * 0.011, -0.015, 1.25-j), 0.004, iron)
        bar((s * (0.33-j), -0.015, 0.91), (s * (0.33-j), -0.015, 1.14), 0.004, iron)
    text((x, -0.018, 0.8), "VI" if s > 0 else "IV", 0.07, ink)
ring((0, -0.016, 1.047), 0.129, 0.012, iron, X)
slab((0, -0.041, 0.67), (0.94, 0.115, 0.034), cedar)
drum((0.16, -0.056, 0.704), 0.016, 0.21, ink, Y)
save("old-gate")

# Plate holders in a photographer's winter case with a brass-latched lid.
begin()
trolley(1.03, 0.58, 0.74, mat=indigo)
slab((0, 0, 0.845), (0.84, 0.46, 0.21), leather, 0.026)
slab((0, 0.205, 1.15), (0.84, 0.05, 0.46), leather, 0.024)
slab((0, 0.173, 1.15), (0.77, 0.016, 0.386), ink)
for s in (-1, 1):
    slab((0.27*s, -0.237, 0.89), (0.065, 0.026, 0.108), brass)
    slab((0.27*s, -0.257, 0.89), (0.044, 0.02, 0.052), iron)
    bar((0.407*s, -0.12, 0.93), (0.407*s, 0.17, 1.27), 0.013, steel)
for i in range(4):
    x = (i-1.5) * 0.186
    slab((x, 0.06, 1.07), (0.17, 0.027, 0.274), iron)
    slab((x, 0.045, 1.07), (0.15, 0.012, 0.232), glass)
    for j in range(7):
        slab((x+0.018*(j-3), 0.035, 1.08+0.026*sin(i+j)), (0.011, 0.004, 0.09), light, 0.001)
    text((x, 0.035, 0.993), f"{12+i}", 0.029)
text((0, -0.233, 0.846), "POLAR  /  4 x 5", 0.048)
save("northern-lights")

# Hydroponic plug tray. Roots start below the collar of each insert.
begin()
trolley(1.03, 0.65, 0.78, True, steel)
slab((0, 0, 0.833), (0.96, 0.584, 0.106), cream, 0.022)
slab((0, 0, 0.886), (0.912, 0.544, 0.023), iron)
for x in (-0.35, -0.175, 0, 0.175, 0.35):
    for y in (-0.174, 0, 0.174):
        drum((x, y, 0.903), 0.072, 0.017, steel)
        drum((x, y, 0.912), 0.057, 0.008, leather)
        h = 0.96 + random.random() * 0.092
        bar((x, y, 0.912), (x, y, h), 0.004, jade)
        for s in (-1, 1):
            oval((x+s*0.026, y, h+0.015), (0.04, 0.021, 0.007), jade, (0, -s*0.57, 0))
for s in (-1, 1):
    bar((s*0.47, 0.206, 0.874), (s*0.47, 0.206, 1.31), 0.018, iron)
slab((0, 0.206, 1.31), (0.985, 0.157, 0.071), steel)
slab((0, 0.153, 1.271), (0.921, 0.061, 0.013), light)
text((0, -0.295, 0.832), "PROPAGATION  /  A", 0.052, ink)
save("star-deck")

# Concert call sheets on a folding music stand with clip-on gooseneck light.
begin()
easel(0.81, 0.392, iron)
slab((0, 0.018, 1.103), (0.82, 0.042, 0.586), iron, 0.019)
slab((0, -0.046, 0.83), (0.82, 0.127, 0.031), ink)
for s in (-1, 1):
    x = s*0.186
    slab((x, -0.013, 1.11), (0.346, 0.014, 0.503), paper, 0.001)
    slab((x, -0.028, 1.347), (0.08, 0.019, 0.047), steel)
    text((x, -0.022, 1.269), "LX  /  01" if s < 0 else "LX  /  02", 0.052, ink)
    for i in range(8):
        slab((x, -0.022, 1.208-i*0.042), (0.29, 0.002, 0.006), iron, 0)
        slab((x-0.107, -0.024, 1.208-i*0.042), (0.068, 0.002, 0.019), rescue if i==3 else indigo, 0)
bar((0, 0.035, 1.341), (0, 0.035, 1.498), 0.012, iron)
bar((0, 0.035, 1.498), (0, -0.154, 1.498), 0.012, iron)
drum((0, -0.154, 1.488), 0.032, 0.311, ink, Y)
slab((0, -0.154, 1.458), (0.292, 0.024, 0.012), light)
save("concert-stage")
