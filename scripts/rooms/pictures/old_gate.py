"""Draws the other world behind the old gate: dunes, rock arches and table mountains on a warm afternoon.

    blender -b --factory-startup -P scripts/rooms/pictures/old_gate.py -- show-world.webp   minutes on a graphics card
    blender -b --factory-startup -P scripts/rooms/pictures/old_gate.py -- --look out.png    all in one picture, faster

--yaw --pitch --fov --size   with --look: where it looks, in degrees, and how large the picture is.
--samples                    128.
--keep DIR                   keeps the four drawings there, and does not draw again those that it finds there.

It is drawn from where the visitor first stands, (0, 1.6, 2.9) in the app's metres, once for each distance: `near` is
the brow of the dune that the gate stands on, `dunes` the dunes below it, `rocks` the great arches, `far` what lies
behind. Each has all of its own distance in it, also what a nearer one hides, because the app moves them against each
other. Sky, planet, clouds and blown sand are the app's own. `shows/oldGate/otherWorld.ts` reads the picture, and has
the numbers of BANDS as well.
"""

import argparse
import math
import os
import random
import subprocess
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

args = argparse.ArgumentParser(prog='old_gate.py')
args.add_argument('webp', nargs='?')
args.add_argument('--look')
args.add_argument('--yaw', type=float, default=0)
args.add_argument('--pitch', type=float, default=2)
args.add_argument('--fov', type=float, default=26)
args.add_argument('--size', default='640x900')
args.add_argument('--samples', type=int, default=128)
args.add_argument('--keep')
opts = args.parse_args(sys.argv[sys.argv.index('--') + 1 :])

for thing in list(bpy.data.objects):
    bpy.data.objects.remove(thing)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
cycles = bpy.context.preferences.addons['cycles'].preferences
for kind in ('METAL', 'OPTIX', 'CUDA', 'HIP'):
    try:
        cycles.compute_device_type = kind
    except TypeError:
        continue
    cycles.get_devices()
    for device in cycles.devices:
        device.use = device.type == kind
    if any(device.use for device in cycles.devices):
        scene.cycles.device = 'GPU'
        break
scene.view_settings.view_transform = 'Raw'

# The visitor's eye over the ground. Here x goes to the right, y ahead and z up.
EYE = 1.6
SUN_AZ, SUN_EL = math.radians(-68), math.radians(26)
SUN = np.array([math.sin(SUN_AZ) * math.cos(SUN_EL), math.cos(SUN_AZ) * math.cos(SUN_EL), math.sin(SUN_EL)])

# --- noise ------------------------------------------------------------------------------------------------------------

seats = np.random.default_rng(20261225).random((8, 256, 256))


def soft(x, y, kind=0):
    """Smooth noise from 0 to 1, with lumps one unit apart."""
    i, j = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    u, v = x - i, y - j
    u, v = u * u * u * (u * (u * 6 - 15) + 10), v * v * v * (v * (v * 6 - 15) + 10)
    t = seats[kind % 8]
    a, b = t[j & 255, i & 255], t[j & 255, (i + 1) & 255]
    c, d = t[(j + 1) & 255, i & 255], t[(j + 1) & 255, (i + 1) & 255]
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v


def clouds(x, y, kind=0, sizes=4, fall=0.5):
    total, weight, most = 0, 1.0, 0
    for k in range(sizes):
        total = total + weight * soft(x * 2**k + 17.3 * k, y * 2**k + 9.1 * k, kind + k)
        most += weight
        weight *= fall
    return total / most


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def smax(a, b, k):
    h = np.clip(0.5 + 0.5 * (a - b) / k, 0, 1)
    return b * (1 - h) + a * h + k * h * (1 - h)


# --- the land ---------------------------------------------------------------------------------------------------------


# After VFX Forge, "effects/portal.js" (MIT, © 2026 Kevin Ngo).
def section(f, crest=0.76):
    """A dune cut across: a long rise with the wind, a sharp crest, a steep fall."""
    up = f / crest
    down = np.clip((f - crest) / (1 - crest), 0, 1)
    return np.where(f < crest, 0.35 * up + 0.65 * up * up * (3 - 2 * up) * (0.86 + 0.14 * up), (1 - down) ** 1.25)


WIND = np.array([0.93, 0.37])
WIND /= np.linalg.norm(WIND)


# After VFX Forge, "effects/portal.js" (MIT, © 2026 Kevin Ngo).
def dunes(x, y):
    """Dunes about 34 metres apart, up to 6 high, with smaller ones on their backs."""
    along, across = x * WIND[0] + y * WIND[1], -x * WIND[1] + y * WIND[0]
    bend = (clouds(x / 58 + 3.1, y / 58 + 1.3, 0, 3) - 0.5) * 3.1 + (soft(x / 15, y / 15, 1) - 0.5) * 0.42
    phase = along / 34 + bend
    row = np.floor(phase)
    f = phase - row
    high = 1.2 + 5.2 * step(0.25, 0.75, soft(across / 46 + row * 5.7, row * 3.3 + 0.5, 2))
    high *= 0.8 + 0.4 * soft(across / 15 + row * 9.1, row * 1.7, 3)
    big = section(f) * high
    phase = (x * 0.88 + y * 0.47) / 8.5 + (clouds(x / 14, y / 14, 4, 2) - 0.5) * 1.9
    small = section(phase - np.floor(phase), 0.7) * 0.62
    small *= step(0.4, 0.7, soft(x / 24 + 9, y / 24, 5)) * (1 - step(0.6, 0.76, f))
    return big + small


def brow(x):
    """How far ahead the top of the gate's own dune ends."""
    return 12.2 + 1.5 * np.sin(x * 0.42 + 0.6) + 0.7 * np.sin(x * 0.93 + 2.2) - 0.10 * x


def land(x, y):
    """Height over the app's floor. `y` is counted from the visitor's eye, and the gate is 7.1 metres ahead."""
    edge = brow(x)
    top = 0.24 + 0.05 * (soft(x / 2.3, y / 2.3, 6) - 0.5) + 0.012 * np.clip(x, -8, 14) * np.clip((y - 7) / 5, 0, 1)
    top = top + 0.22 * np.exp(-(((y - edge) / 1.7) ** 2)) * step(-5, 3.5, x)
    lee = np.clip(y - edge, 0, None)
    top = top - np.where(lee < 7, lee * 0.62, 4.34 + (lee - 7) * 0.25)
    floor = -8.2 + 2.2 * clouds(x / 130, y / 130, 7, 2) + dunes(x, y) * (0.5 + 0.5 * step(24, 60, y))
    # Far off it swells once more, so that the eye has somewhere to go.
    away = np.hypot(x, y)
    floor = floor + step(260, 900, away) * 9 * clouds(x / 420 + 1.7, y / 420, 3, 3)
    return smax(top, floor, 0.6)


# After VFX Forge, "effects/portal.js" (MIT, © 2026 Kevin Ngo).
def mesas(x, y):
    """Table mountains, 700 metres and more away."""
    away, turn = np.hypot(x, y), np.arctan2(x, y)
    spot = clouds(x / 760 + 5.3, y / 760 + 2.1, 1, 5, 0.52)
    keep = step(620, 900, away)
    flat = step(0.505, 0.53, spot) * 0.55 + step(0.54, 0.556, spot) * 0.45
    skirt = step(0.44, 0.53, spot) * 0.28
    high = 58 + 46 * soft(turn * 2.4 + 3, away / 900, 2) + away * 0.012
    return keep * high * (skirt + flat * 0.9)


ARCHES = (
    # Middle (x, y), how wide and high outside, how deep, turned, how thick its legs and its back are.
    dict(at=(-10.9, 132), wide=14.2, high=26.5, deep=5.2, turn=-22, legs=(4.4, 2.9), back=3.7, seed=3),
    dict(at=(21.5, 236), wide=17.5, high=19, deep=6, turn=14, legs=(4.6, 3.4), back=3.6, seed=11),
    dict(at=(62, 214), wide=42, high=33, deep=9, turn=18, legs=(9.0, 7.0), back=6.4, seed=8),
    dict(at=(-88, 176), wide=30, high=33, deep=8, turn=30, legs=(8.5, 5.0), back=6.4, seed=5),
)
TOWERS = (
    # Middle (x, y), radius and height.
    (-21.8, 121, 2.3, 10.5, 11), (37.5, 205, 3.2, 24, 13), (43.0, 214, 4.0, 14, 14), (96, 206, 5.0, 26, 15),
    (-51, 150, 3.6, 25, 16), (-57, 156, 4.6, 18, 17), (-64, 148, 2.8, 13, 18), (118, 170, 6.0, 30, 19),
    (-128, 150, 7.0, 32, 20), (150, 120, 6, 28, 21), (-150, 84, 6, 26, 22), (128, 60, 5, 20, 23),
    (-4.6, 122.5, 1.6, 3.4, 24), (7.8, 262, 2.6, 13, 25),
)


def mounds(x, y):
    """Sand that the wind has heaped against the rocks."""
    high = 0
    for a in ARCHES:
        turn = math.radians(a['turn'])
        for side, leg in ((-1, a['legs'][0]), (1, a['legs'][1])):
            off = side * (a['wide'] - leg) / 2
            cx, cy = a['at'][0] + off * math.cos(turn), a['at'][1] - off * math.sin(turn)
            high = high + 0.42 * leg * np.exp(-(((x - cx - 1.5) / (leg * 1.35)) ** 2) - ((y - cy) / (leg * 1.6)) ** 2)
    for cx, cy, r, h, _ in TOWERS:
        high = high + 0.5 * r * np.exp(-(((x - cx - r * 0.5) / (r * 1.7)) ** 2) - ((y - cy) / (r * 1.9)) ** 2)
    return high


def whole(x, y):
    return land(x, y) + mesas(x, y) + mounds(x, y)


def grid(near, far, rows, columns, name):
    """The land between two distances, finer straight ahead and close by."""
    s = np.linspace(-1, 1, columns)
    turn = np.arctan(np.tan(1.16) * (0.42 * s + 0.58 * s**3) / 1.0) * (np.radians(88) / 1.16)
    away = np.geomspace(near, far, rows)
    x, y = away[:, None] * np.sin(turn)[None], away[:, None] * np.cos(turn)[None]
    z = whole(x, y)
    points = np.stack([x, y, z], -1).reshape(-1, 3).astype(np.float32)
    index = np.arange(rows * columns).reshape(rows, columns)
    faces = np.stack([index[:-1, :-1], index[:-1, 1:], index[1:, 1:], index[1:, :-1]], -1).reshape(-1, 4)
    return build(points, faces, name)


def build(points, faces, name, smooth=True):
    mesh = bpy.data.meshes.new(name)
    mesh.vertices.add(len(points))
    mesh.vertices.foreach_set('co', np.asarray(points, np.float32).ravel())
    corners = faces.shape[1]
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set('vertex_index', faces.astype(np.int32).ravel())
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set('loop_start', np.arange(0, faces.size, corners, dtype=np.int32))
    mesh.polygons.foreach_set('loop_total', np.full(len(faces), corners, np.int32))
    if smooth:
        mesh.polygons.foreach_set('use_smooth', np.ones(len(faces), bool))
    mesh.update(calc_edges=True)
    thing = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(thing)
    return thing


# --- rocks ------------------------------------------------------------------------------------------------------------


def weathered(thing, seed, tall, beds=1.0, rough=1.0):
    """Cuts beds, ledges and gullies into a rock. `tall` is its height."""
    mesh = thing.data
    count = len(mesh.vertices)
    co, normal = np.empty(count * 3, np.float32), np.empty(count * 3, np.float32)
    mesh.vertices.foreach_get('co', co)
    mesh.vertex_normals.foreach_get('vector', normal)
    co, normal = co.reshape(-1, 3).astype(float), normal.reshape(-1, 3).astype(float)
    x, y, z = co.T
    s = seed * 13.7
    tilt = z + 0.05 * x + 0.8 * (clouds(x / 9 + s, y / 9, 1, 2) - 0.5)
    ledge = clouds(tilt / 3.1 + s, tilt * 0 + s, 2, 4, 0.62) - 0.5
    ledge = np.sign(ledge) * np.abs(ledge) ** 0.75
    out = beds * 2.1 * ledge * np.hypot(normal[:, 0], normal[:, 1])
    lumps = (clouds(x / 5.2 + s, z / 6.3 + y / 5.2, 3, 4) - 0.5) * 2.0 * rough
    turn = np.arctan2(y, x)
    gully = np.abs(clouds((x + y * 0.7) / 2.3 + s, tilt / 11, 4, 3) - 0.5)
    lumps -= 0.8 * rough * np.exp(-((gully / 0.05) ** 2)) * np.hypot(normal[:, 0], normal[:, 1])
    fine = (clouds(x * 1.1 + z * 0.6 + s, y * 1.1 + z * 0.8, 5, 3) - 0.5) * 0.5 * rough
    co += normal * (out + lumps + fine)[:, None]
    mesh.vertices.foreach_set('co', co.astype(np.float32).ravel())
    mesh.update()


def fused(pieces, voxel, name):
    """Balls at (place, radius), melted into one skin."""
    shape = bmesh.new()
    for at, r in pieces:
        for vert in bmesh.ops.create_icosphere(shape, subdivisions=2, radius=r)['verts']:
            vert.co.x += at[0]
            vert.co.y += at[1]
            vert.co.z += at[2]
    mesh = bpy.data.meshes.new(name)
    shape.to_mesh(mesh)
    shape.free()
    thing = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(thing)
    remesh = thing.modifiers.new('skin', 'REMESH')
    remesh.mode, remesh.voxel_size = 'VOXEL', voxel
    smooth = thing.modifiers.new('soft', 'SMOOTH')
    smooth.iterations = 3
    bpy.context.view_layer.update()
    done = bpy.data.meshes.new_from_object(thing.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    thing.modifiers.clear()
    thing.data = done
    done.polygons.foreach_set('use_smooth', np.ones(len(done.polygons), bool))
    return thing


def arch(at, wide, high, deep, turn, legs, back, seed):
    pick = random.Random(seed)
    left, right = -(wide - legs[0]) / 2, (wide - legs[1]) / 2
    middle, half = (left + right) / 2, (right - left) / 2
    pieces = []
    for k in range(121):
        t = k / 120
        a = math.pi * (1 - t)
        # Upright legs, a round back that leans a little to one side.
        x = middle + half * math.copysign(abs(math.cos(a)) ** 0.8, math.cos(a)) + 0.06 * wide * math.sin(a) ** 2
        z = (high - back / 2) * math.sin(a) ** 0.72
        widths = [legs[0] * 1.15, legs[0] * 0.9, back, legs[1] * 0.92, legs[1] * 1.2]
        thick = np.interp(t, [0, 0.2, 0.5, 0.78, 1], widths) / 2
        thick *= 1 + 0.12 * math.sin(k * 0.21 + seed) + 0.08 * math.sin(k * 0.47 + seed * 2)
        layers = max(1, round(deep / thick))
        for d in np.linspace(-deep / 2 + thick * 0.7, deep / 2 - thick * 0.7, layers):
            pieces.append(((x + pick.uniform(-0.2, 0.2), d, z), thick))
    # A shoulder on the heavy leg, and boulders at the feet.
    for k in range(5):
        at_foot = (left - legs[0] * 0.45 - k * 0.6, pick.uniform(-1, 1), high * 0.18 * (1 - k / 6))
        pieces.append((at_foot, legs[0] * 0.42))
    thing = fused(pieces, max(0.16, high / 130), 'arch')
    weathered(thing, seed, high, beds=high / 26, rough=high / 26)
    ground = float(land(np.array([at[0]]), np.array([at[1]]))[0])
    thing.location = (at[0], at[1], ground - 1.4)
    thing.rotation_euler.z = -math.radians(turn)
    return thing


def tower(x, y, r, high, seed):
    pick = random.Random(seed)
    pieces = []
    for k in range(40):
        t = k / 39
        wide = r * (1.0 - 0.35 * t + 0.16 * math.sin(t * 9 + seed) + (0.22 if t > 0.86 else 0))
        lean = pick.uniform(-0.12, 0.12) * r + 0.25 * r * math.sin(t * 3 + seed)
        pieces.append(((lean, pick.uniform(-0.2, 0.2) * r, high * t), wide))
        if k % 3 == 0:
            pieces.append(((r * 0.6 * math.sin(seed), r * 0.6, high * t * 0.7), wide * 0.8))
    thing = fused(pieces, max(0.15, high / 100), 'tower')
    weathered(thing, seed, high, beds=r / 3.2, rough=r / 3.4)
    thing.location = (x, y, float(land(np.array([x]), np.array([y]))[0]) - 1)
    return thing


# --- surfaces ---------------------------------------------------------------------------------------------------------

def lin(color):
    """'#rrggbb' as light."""
    parts = (int(color[i : i + 2], 16) / 255 for i in (1, 3, 5))
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in parts)


class Surface:
    def __init__(self, name):
        self.material = bpy.data.materials.new(name)
        self.material.use_nodes = True
        self.tree = self.material.node_tree
        self.tree.nodes.clear()

    def add(self, kind, **settings):
        node = self.tree.nodes.new(kind)
        for key, value in settings.items():
            if key in node.inputs:
                node.inputs[key].default_value = value
            else:
                setattr(node, key, value)
        return node

    def link(self, a, b, socket):
        self.tree.links.new(a if isinstance(a, bpy.types.NodeSocket) else a.outputs[0], b.inputs[socket])

    def math(self, operation, a, b=0.0, c=0.0):
        node = self.add('ShaderNodeMath', operation=operation)
        for i, value in enumerate((a, b, c)):
            if isinstance(value, (bpy.types.Node, bpy.types.NodeSocket)):
                self.link(value, node, i)
            else:
                node.inputs[i].default_value = value
        return node.outputs[0]

    def range(self, value, a, b, low=0.0, high=1.0):
        node = self.add('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP')
        self.link(value, node, 0)
        for i, v in enumerate((a, b, low, high)):
            node.inputs[i + 1].default_value = v
        return node.outputs[0]

    def mix(self, a, b, amount):
        node = self.add('ShaderNodeMix', data_type='RGBA')
        self.put(amount, node.inputs[0])
        self.put(a, node.inputs[6])
        self.put(b, node.inputs[7])
        return node.outputs[2]

    def put(self, value, socket):
        if isinstance(value, (bpy.types.Node, bpy.types.NodeSocket)):
            self.tree.links.new(value if isinstance(value, bpy.types.NodeSocket) else value.outputs[0], socket)
        elif isinstance(value, str):
            socket.default_value = (*lin(value), 1)
        else:
            socket.default_value = value

    def noise(self, scale, at=None, detail=4.0, rough=0.55, stretch=None):
        node = self.add('ShaderNodeTexNoise', Scale=scale, Detail=detail, Roughness=rough)
        self.link(self.place(stretch) if at is None else at, node, 'Vector')
        return node.outputs[0]

    def place(self, stretch=None):
        spot = self.add('ShaderNodeNewGeometry').outputs['Position']
        if stretch is None:
            return spot
        node = self.add('ShaderNodeVectorMath', operation='MULTIPLY')
        self.link(spot, node, 0)
        node.inputs[1].default_value = stretch
        return node.outputs[0]

    def finish(self, color, rough, bump=None, strength=1.0, distance=0.02):
        shader = self.add('ShaderNodeBsdfDiffuse')
        self.put(color, shader.inputs['Color'])
        shader.inputs['Roughness'].default_value = rough
        if bump is not None:
            relief = self.add('ShaderNodeBump', Strength=strength, Distance=distance)
            self.link(bump, relief, 'Height')
            self.link(relief, shader, 'Normal')
        # The air between: farther off, everything goes toward the colour of the sky low over the land.
        far = self.add('ShaderNodeCameraData').outputs['View Distance']
        spot = self.add('ShaderNodeSeparateXYZ')
        self.link(self.add('ShaderNodeNewGeometry').outputs['Position'], spot, 0)
        height = self.math('MAXIMUM', self.math('ADD', spot.outputs[2], 8.0), 0.0)
        dense = self.math('MULTIPLY', self.math('EXPONENT', self.math('MULTIPLY', height, -1 / 70)), 0.7)
        thick = self.math('MULTIPLY', far, self.math('MULTIPLY', self.math('ADD', dense, 0.3), 1 / 980))
        haze = self.math('SUBTRACT', 1.0, self.math('EXPONENT', self.math('MULTIPLY', thick, -1.0)))
        haze = self.math('MULTIPLY', haze, 0.93)
        glow = self.add('ShaderNodeEmission')
        # Warmer toward the sun.
        side = self.add('ShaderNodeVectorMath', operation='DOT_PRODUCT')
        self.link(self.add('ShaderNodeNewGeometry').outputs['Incoming'], side, 0)
        side.inputs[1].default_value = tuple(-SUN)
        warm = self.range(side.outputs['Value'], -0.1, 0.95)
        self.put(self.mix(HAZE[0], HAZE[1], warm), glow.inputs['Color'])
        blend = self.add('ShaderNodeMixShader')
        eye = self.add('ShaderNodeLightPath').outputs['Is Camera Ray']
        self.link(self.math('MULTIPLY', haze, eye), blend, 0)
        self.link(shader, blend, 1)
        self.link(glow, blend, 2)
        self.link(blend, self.add('ShaderNodeOutputMaterial'), 'Surface')
        return self.material


HAZE = ('#eab08c', '#ffd49c')


def sand():
    s = Surface('sand')
    broad = s.noise(0.05, detail=3)
    tone = s.mix('#d3a06a', '#ecc48c', s.range(broad, 0.35, 0.65))
    dark = s.noise(1.0, stretch=(0.35, 0.12, 0.35), detail=5)
    tone = s.mix(tone, '#bd8451', s.math('MULTIPLY', s.range(dark, 0.52, 0.75), 0.45))
    grain = s.noise(60, detail=2)
    tone = s.mix(tone, '#fbdcae', s.math('MULTIPLY', s.range(grain, 0.56, 0.7), 0.22))
    # Ripples across the wind, near by about a hand apart. Farther off only broad ones are left, or they would flicker.
    far = s.add('ShaderNodeCameraData').outputs['View Distance']
    bent = s.add('ShaderNodeVectorMath', operation='ADD')
    s.link(s.place(), bent, 0)
    wobble = s.add('ShaderNodeTexNoise', Scale=0.55, Detail=3)
    s.link(s.place(), wobble, 'Vector')
    shift = s.add('ShaderNodeVectorMath', operation='SCALE')
    s.link(wobble.outputs['Color'], shift, 0)
    shift.inputs['Scale'].default_value = 0.9
    s.link(shift, bent, 1)

    def ripples(scale, near, gone):
        wave = s.add('ShaderNodeTexWave', wave_type='BANDS', bands_direction='X', wave_profile='SIN')
        wave.inputs['Scale'].default_value, wave.inputs['Distortion'].default_value = scale, 1.6
        wave.inputs['Detail'].default_value = 2
        wave.inputs['Detail Scale'].default_value = 0.7
        turned = s.add('ShaderNodeMapping', vector_type='POINT')
        turned.inputs['Rotation'].default_value = (0, 0, -0.42)
        s.link(bent, turned, 0)
        s.link(turned, wave, 'Vector')
        return s.math('MULTIPLY', wave.outputs[1], s.range(far, near, gone, 1, 0))

    patchy = s.range(s.noise(0.33, detail=2), 0.32, 0.6, 0.35, 1)
    bump = s.math('MULTIPLY', ripples(2.3, 16, 40), 0.011)
    bump = s.math('ADD', bump, s.math('MULTIPLY', ripples(0.42, 40, 170), 0.055))
    bump = s.math('MULTIPLY', bump, patchy)
    bump = s.math('ADD', bump, s.math('MULTIPLY', grain, 0.0016))
    return s.finish(tone, 0.9, bump, 1.0, 1.0)


def stone():
    s = Surface('stone')
    spot = s.add('ShaderNodeSeparateXYZ')
    s.link(s.place(), spot, 0)
    warp = s.noise(0.09, detail=3)
    bed = s.math('ADD', s.math('MULTIPLY', spot.outputs[2], 0.36), s.math('MULTIPLY', warp, 2.6))
    line = s.add('ShaderNodeCombineXYZ')
    s.link(bed, line, 2)
    beds = s.noise(1.0, at=line.outputs[0], detail=7, rough=0.7)
    color = s.mix('#8c4226', '#c4713f', s.range(beds, 0.36, 0.62))
    color = s.mix(color, '#e0a068', s.math('MULTIPLY', s.range(beds, 0.6, 0.7), 0.6))
    streaks = s.noise(1.0, stretch=(0.9, 0.9, 0.07), detail=6, rough=0.65)
    color = s.mix(color, '#5e2f22', s.math('MULTIPLY', s.range(streaks, 0.52, 0.7), 0.6))
    grit = s.noise(2.2, detail=8, rough=0.7)
    color = s.mix(color, '#d8935c', s.math('MULTIPLY', s.range(grit, 0.5, 0.75), 0.35))
    bump = s.math('ADD', s.math('MULTIPLY', grit, 0.5), s.math('MULTIPLY', beds, 0.5))
    return s.finish(color, 0.8, bump, 0.8, 0.5)


def table():
    """The mesas: beds and gullies, seen from very far."""
    s = Surface('table')
    spot = s.add('ShaderNodeSeparateXYZ')
    s.link(s.place(), spot, 0)
    slope = s.add('ShaderNodeSeparateXYZ')
    s.link(s.add('ShaderNodeNewGeometry').outputs['Normal'], slope, 0)
    line = s.add('ShaderNodeCombineXYZ')
    warp = s.math('MULTIPLY', s.noise(0.006, detail=2), 0.8)
    s.link(s.math('ADD', s.math('MULTIPLY', spot.outputs[2], 0.045), warp), line, 2)
    beds = s.noise(1.0, at=line.outputs[0], detail=5, rough=0.7)
    rock = s.mix('#8a4028', '#c06c40', s.range(beds, 0.35, 0.65))
    streaks = s.noise(0.05, stretch=(1, 1, 0.1), detail=5)
    rock = s.mix(rock, '#5f3026', s.math('MULTIPLY', s.range(streaks, 0.5, 0.7), 0.5))
    broad = s.noise(0.02, detail=3)
    dust = s.mix('#d3a06a', '#e8bd85', s.range(broad, 0.35, 0.65))
    return s.finish(s.mix(rock, dust, s.range(slope.outputs[2], 0.72, 0.9)), 0.9)


# --- put together -----------------------------------------------------------------------------------------------------

sand_, stone_ = sand(), stone()
layers = {'near': [], 'dunes': [], 'rocks': [], 'far': []}


def lay(name, thing, material):
    thing.data.materials.clear()
    thing.data.materials.append(material)
    layers[name].append(thing)
    return thing


lay('near', grid(3.0, 27, 700, 2000, 'brow'), sand_)
lay('dunes', grid(26, 104, 620, 2400, 'dunes'), sand_)
lay('rocks', grid(102, 330, 520, 2400, 'plain'), sand_)
lay('far', grid(326, 5200, 620, 2600, 'far'), table())
for a in ARCHES:
    lay('rocks', arch(**a), stone_)
for t in TOWERS:
    lay('rocks', tower(*t), stone_)

sun = bpy.data.lights.new('sun', 'SUN')
sun.energy, sun.angle, sun.color = 8.6, math.radians(0.9), lin('#ffdcae')
lamp = bpy.data.objects.new('sun', sun)
scene.collection.objects.link(lamp)
lamp.rotation_euler = Vector(tuple(SUN)).to_track_quat('Z', 'Y').to_euler()

world = bpy.data.worlds.new('sky')
scene.world = world
world.use_nodes = True
tree = world.node_tree
tree.nodes.clear()
way = tree.nodes.new('ShaderNodeTexCoord')
apart = tree.nodes.new('ShaderNodeSeparateXYZ')
tree.links.new(way.outputs['Generated'], apart.inputs[0])
ramp = tree.nodes.new('ShaderNodeValToRGB')
tree.links.new(apart.outputs[2], ramp.inputs[0])
stops = ramp.color_ramp.elements
stops[0].position, stops[0].color = 0.0, (*lin('#e8b69a'), 1)
stops[1].position, stops[1].color = 1.0, (*lin('#7d86d8'), 1)
for at, color in ((0.16, '#c99aa0'), (0.42, '#9a8cc0')):
    stop = stops.new(at)
    stop.color = (*lin(color), 1)
back = tree.nodes.new('ShaderNodeBackground')
back.inputs['Strength'].default_value = 1.0
tree.links.new(ramp.outputs[0], back.inputs[0])
tree.links.new(back.outputs[0], tree.nodes.new('ShaderNodeOutputWorld').inputs[0])

camera = bpy.data.cameras.new('eye')
eye = bpy.data.objects.new('eye', camera)
scene.collection.objects.link(eye)
scene.camera = eye
eye.location = (0, 0, EYE)
camera.clip_start, camera.clip_end = 0.1, 9000
render = scene.render
scene.cycles.samples = opts.samples
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 4
render.image_settings.file_format = 'OPEN_EXR'
render.image_settings.color_mode = 'RGBA'
render.image_settings.color_depth = '16'


def picture(path):
    render.filepath = path
    bpy.ops.render.render(write_still=True)


if opts.look:
    render.resolution_x, render.resolution_y = (int(n) for n in opts.size.split('x'))
    camera.sensor_fit = 'VERTICAL'
    camera.angle = math.radians(opts.fov)
    eye.rotation_euler = (math.radians(90 + opts.pitch), 0, -math.radians(opts.yaw))
    render.image_settings.file_format, render.image_settings.color_depth = 'PNG', '8'
    scene.view_settings.view_transform = 'Standard'
    picture(os.path.abspath(opts.look))
    sys.exit()

# --- one picture of all four ------------------------------------------------------------------------------------------

# A column stands for an angle to the side `turn`, at 0.5 + atan(SQUEEZE * tan(turn)) / pi, so straight ahead is finest.
# A row stands for the tangent of the angle up.
WIDE, TALL, SQUEEZE = 2048, 1504, 3.2
# Of each distance: dots for a degree and the degrees that are drawn, its first row and rows here, and the degrees kept.
BANDS = {
    'near': (44, (-62, -2), 0, 344, (-11.6, -2.05)),
    'dunes': (44, (-14, 2), 352, 320, (-9.6, -0.5)),
    'rocks': (48, (-7, 14), 680, 552, (-5.6, 9.75)),
    'far': (44, (-4, 11), 1240, 256, (-2.6, 7.4)),
}


def drawn(name, dots, low, high):
    """What stands at one distance, half way round, as light and cover, the highest row first."""
    path = os.path.join(os.path.abspath(opts.keep or bpy.app.tempdir), name + '.exr')
    if not (opts.keep and os.path.exists(path)):
        camera.type, camera.panorama_type = 'PANO', 'EQUIRECTANGULAR'
        camera.longitude_min, camera.longitude_max = math.radians(-90), math.radians(90)
        camera.latitude_min, camera.latitude_max = math.radians(low), math.radians(high)
        render.film_transparent = True
        render.resolution_x, render.resolution_y = 180 * dots, round((high - low) * dots)
        eye.rotation_euler = (math.radians(90), 0, 0)
        for other, things in layers.items():
            for thing in things:
                thing.visible_camera = other == name
        picture(path)
    image = bpy.data.images.load(path, check_existing=False)
    flat = np.empty(image.size[0] * image.size[1] * 4, np.float32)
    image.pixels.foreach_get(flat)
    flat = flat.reshape(image.size[1], image.size[0], 4)[::-1].astype(np.float64)
    bpy.data.images.remove(image)
    return flat


def shrunk(picture, edges, axis):
    """Averages all that lies between each two edges."""
    picture = np.moveaxis(picture, axis, 0)
    total = np.concatenate([np.zeros((1, *picture.shape[1:])), np.cumsum(picture, 0)])
    low = np.clip(np.floor(edges).astype(int), 0, len(picture) - 1)
    lengthwise = lambda v: v.reshape(-1, *([1] * (picture.ndim - 1)))
    at = total[low] + (total[low + 1] - total[low]) * lengthwise(edges - low)
    return np.moveaxis(np.diff(at, axis=0) / lengthwise(np.maximum(np.diff(edges), 1e-6)), 0, axis)


def blurred(picture, size):
    """The mean of a square round each dot. Beyond the picture its edge goes on."""
    for axis in (0, 1):
        line = np.moveaxis(picture, axis, 0)
        line = np.concatenate([line[:1]] * (size // 2 + 1) + [line] + [line[-1:]] * (size // 2))
        total = np.cumsum(line, 0)
        picture = np.moveaxis((total[size:] - total[:-size]) / size, 0, axis)
    return picture


def across_only(line, wide):
    """The mean of so many dots to each side in one row. Beyond its ends they go on."""
    line = np.concatenate([line[:, :1]] * (wide // 2 + 1) + [line] + [line[:, -1:]] * (wide // 2), 1)
    total = np.cumsum(line, 1)
    return (total[:, wide:] - total[:, :-wide]) / wide


def filled(color, cover):
    """Carries the colour on to where there is nothing, so that no edge has a dark line."""
    known = (cover > 0.02).astype(np.float64)
    result = color * known[..., None]
    for size in (3, 7, 15, 31, 63, 127):
        weight = blurred(known, size)
        spread = blurred(result * known[..., None], size) / np.maximum(weight, 1e-6)[..., None]
        empty = (known == 0) & (weight > 1e-4)
        result[empty] = spread[empty]
        known[empty] = 1
    return result


def grade(c):
    """Light as the lens saw it, to what a screen shows: a soft shoulder, warm lights and cooler shade."""
    c = np.maximum(c, 0)
    brightness = lambda c: (c * [0.2126, 0.7152, 0.0722]).sum(-1, keepdims=True)
    light = brightness(c)
    # Orange that is brighter than red can be on a screen goes toward yellow and cream, as film does it.
    c = c + np.clip(light - 0.30, 0, None) * np.array([0.0, 0.30, 0.34])
    # More between light and shade than haze and sky have left.
    c = c * 1.22 * np.clip(light / 0.36, 0.05, 3) ** 0.34
    c = np.where(c < 0.5, c, 0.5 + 0.5 * (1 - np.exp(-(c - 0.5) / 0.5)))
    light = brightness(c)
    c = light + (c - light) * 0.96
    c = c * (1 + np.clip(1 - light / 0.22, 0, 1) * (np.array([0.96, 1.0, 1.22]) - 1))
    return np.clip(c, 0, 1)


encoded = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - 0.055)
turn = np.degrees(np.arctan(np.tan(np.clip(np.linspace(-0.5, 0.5, WIDE + 1) * math.pi, -1.5707, 1.5707)) / SQUEEZE))
sheet = np.zeros((TALL, WIDE, 4))
for name, (dots, (low, high), first, rows, (bottom, top)) in BANDS.items():
    part = drawn(name, dots, low, high)
    across = np.clip((turn + 90) / 180, 0, 1) * part.shape[1]
    up = np.degrees(np.arctan(np.linspace(math.tan(math.radians(top)), math.tan(math.radians(bottom)), rows + 1)))
    part = shrunk(shrunk(part, across, 1), np.clip((high - up) / (high - low), 0, 1) * part.shape[0], 0)
    cover = np.clip(part[..., 3], 0, 1)
    color = filled(part[..., :3] / np.maximum(cover, 1e-3)[..., None], cover)
    # Land goes on downward behind what stands before it. Whoever comes close to the gate, or looks down on it, sees
    # that: as smooth sand, because the last row by itself would be a curtain of stripes.
    last = rows - 1 - np.argmax(cover[::-1] > 0.99, 0)
    row = np.arange(rows)[:, None]
    below = row > last[None]
    edge = color[last, np.arange(WIDE)][None]
    deep = np.maximum(row - last[None], 0)[..., None]
    on = edge
    for wide, first_, full in ((15, 0, 5), (81, 3, 16), (401, 10, 60)):
        on = on + (across_only(edge, wide) - on) * np.clip((deep - first_) / (full - first_), 0, 1)
    color = np.where(below[..., None], on, color)
    part = np.concatenate([encoded(grade(color)), np.where(below, 1, cover)[..., None]], -1)
    # The rows between two strips repeat their edges.
    sheet[max(first - 4, 0) : first] = part[0]
    sheet[first : first + rows] = part
    sheet[first + rows : first + rows + 4] = part[-1]

image = bpy.data.images.new('world', WIDE, TALL, alpha=True)
image.alpha_mode = 'CHANNEL_PACKED'
image.pixels.foreach_set(np.clip(sheet[::-1], 0, 1).astype(np.float32).ravel())
png = os.path.join(bpy.app.tempdir, 'world.png')
image.filepath_raw, image.file_format = png, 'PNG'
image.save()
webp = os.path.abspath(opts.webp)
how = ['-quiet', '-exact', '-q', '82', '-alpha_q', '70', '-m', '6', '-sharp_yuv']
subprocess.run(['cwebp', *how, png, '-o', webp], check=True)
print(f'{webp}: {os.path.getsize(webp) // 1000} kB', flush=True)
