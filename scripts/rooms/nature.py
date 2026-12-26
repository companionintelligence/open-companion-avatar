"""Shapes for places without walls: stones and firs. They go into a Room from kit.py, in the app's metres."""

import math
import random

import bmesh
import bpy
from mathutils import Vector, noise


def rock(room, size, at, mat, seed=1, detail=3, rough=0.22, cuts=7, sink=0.12, smooth=38, **how):
    """A stone `size` (wide, high, deep) metres, standing on `at` with a little of it in the ground. `cuts` are the flat
    sides it broke off along: 0 for a pebble, 12 for something hewn. `detail` 2 has 80 sides, 3 has 320."""
    pick = random.Random(seed)
    ball = bmesh.new()
    bmesh.ops.create_icosphere(ball, subdivisions=detail, radius=0.5)
    planes = []
    for _ in range(cuts):
        way = Vector((pick.gauss(0, 1), pick.gauss(0, 0.8), pick.gauss(0, 1))).normalized()
        planes.append((way, pick.uniform(0.29, 0.42)))
    away = Vector((pick.uniform(-90, 90), pick.uniform(-90, 90), pick.uniform(-90, 90)))
    for vert in ball.verts:
        spot = vert.co.copy()
        spot += vert.normal * rough * 0.5 * noise.fractal(spot * 2.1 + away, 0.9, 2.0, 4)
        for way, reach in planes:
            over = spot.dot(way) - reach
            if over > 0:
                spot -= way * over * 0.92
        spot += vert.normal * rough * 0.12 * noise.noise(spot * 9 + away)
        vert.co = Vector((spot.x * size[0], (spot.y + 0.5 - sink) * size[1], spot.z * size[2]))
    mesh = bpy.data.meshes.new('rock')
    ball.to_mesh(mesh)
    ball.free()
    return room.add(room.outward(mesh), at, mat, smooth=smooth, **how)


def fir(height=8.0, spread=0.24, seed=1, whorls=30, bare=0.08):
    """A fir as two meshes, (branches, trunk), standing on its own origin: for `copies`, or `add` for a single one.

    `spread` is how wide it is for its height. It has every twig, about 7300 sides at 8 m, so it is for `far`.
    """
    pick = random.Random(seed)
    points, faces = [], []

    def leaf(corners):
        start = len(points)
        points.extend(corners)
        faces.append(tuple(range(start, start + len(corners))))

    for k in range(whorls):
        up = bare + (1 - bare) * (k + pick.uniform(-0.25, 0.25)) / whorls
        up = min(max(up, bare), 0.985)
        reach = height * spread * (1 - up) ** 0.85 * pick.uniform(0.82, 1.12) + 0.05
        count = 11 if up < 0.8 else 6
        turn = pick.uniform(0, 6.28)
        for i in range(count):
            way = turn + 2 * math.pi * (i + pick.uniform(-0.2, 0.2)) / count
            long = reach * pick.uniform(0.8, 1.1)
            out, side = Vector((math.sin(way), 0, math.cos(way))), Vector((math.cos(way), 0, -math.sin(way)))
            droop = pick.uniform(0.22, 0.4) * (1.15 - up)

            # Out and down, and up again at its tip, as a branch under snow hangs.
            def along(t, long=long, out=out, up=up, droop=droop):
                return out * long * t + Vector((0, up * height + long * (0.10 * t - droop * t * (1.7 - 0.7 * t)), 0))

            twigs = max(6, round(long * 11))
            thin = 0.012 * height / 8
            leaf([along(0) - side * thin, along(0) + side * thin, along(1)])
            for s in range(1, twigs + 1):
                t = s / (twigs + 0.6)
                here = along(t)
                far = long * 0.42 * (1 - t) ** 0.7 * math.sin(math.pi * min(1, t * 0.75 + 0.25)) * pick.uniform(0.75, 1.2) + 0.04
                for hand in (-1, 1):
                    # Half of them hang, or a tree seen from the side would be a stack of thin lines.
                    hang = pick.uniform(0.2, 0.5) if (s + hand) % 4 < 2 else pick.uniform(0.7, 1.3)
                    tip = here + side * hand * far * (1.3 - 0.5 * hang) + out * far * 0.75 - Vector((0, far * hang, 0))
                    wide = out * (long / twigs * 1.5)
                    corners = [here - wide * 0.5, tip, here + wide * 0.5]
                    leaf(corners if hand > 0 else corners[::-1])
    branches = bpy.data.meshes.new('fir')
    branches.from_pydata([tuple(p) for p in points], [], faces)
    branches.update()
    sides, rings = 7, [(0.018, 0), (0.012, 0.35), (0.004, 0.9), (0.0008, 1.0)]
    stem = [
        (height * r * math.sin(2 * math.pi * i / sides), height * y, height * r * math.cos(2 * math.pi * i / sides))
        for r, y in rings
        for i in range(sides)
    ]
    trunk = bpy.data.meshes.new('trunk')
    trunk.from_pydata(
        stem,
        [],
        [
            (k * sides + i, k * sides + (i + 1) % sides, (k + 1) * sides + (i + 1) % sides, (k + 1) * sides + i)
            for k in range(len(rings) - 1)
            for i in range(sides)
        ],
    )
    trunk.update()
    return branches, trunk


__all__ = ['fir', 'rock']
