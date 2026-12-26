"""The frozen lake: a snowy jetty at night, a cabin across the ice, and the northern lights over all of it.

The sky, the ice, the crystals that grow on it and the falling snow are drawn by the app, in `shows/NorthernLights.tsx`.
The numbers below are where it draws them, so one changes only together with the other.

It is baked in two steps. `--bake --samples 512 --layer-size 1536 --quality 72` is for the room: noise would only make
its files larger. `--bake --far --samples 128 --far-size 5120 --quality 80` then draws the far land by itself, so that
it is sharp on a large screen. All files together stay below 4 MB.
"""

import math
import random
from contextlib import contextmanager
from types import SimpleNamespace

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

from kit import linear
from nature import rock

# The ice lies this far under the boards, which end at END. The lake is an ellipse: its middle and its two half widths.
ICE, END = -0.35, -2.45
LAKE = (0, -22, 30, 25)
BELL, FROSTED = (-2.15, -2.05), (2.15, -2.05)
# Where the largest crystals come up.
CRYSTALS = (1.9, ICE, -3.7)
# The lanterns of ice: where each stands, and how tall it is. Its flame burns at 0.45 of that. The first three are on
# the crate, then come those that the opening view sees, and then those that lead ashore.
LANTERNS = (
    (-2.26, 0.42, 0.24, 0.25), (-1.98, 0.42, 0.33, 0.19), (-2.17, 0.42, 0.57, 0.21),
    (-0.86, 0.02, -2.31, 0.24), (0.84, 0.02, -2.32, 0.20), (1.08, 0.02, -2.30, 0.26),
    (-2.52, 0.08, -1.42, 0.25), (2.53, 0.08, -1.30, 0.22),
    (-2.53, 0.08, 1.75, 0.24), (2.53, 0.08, 1.35, 0.25), (-2.50, 0.09, 3.35, 0.22), (2.50, 0.09, 3.25, 0.24),
    # Along the path to the hut.
    (-0.86, 0.06, 5.25, 0.24), (0.98, 0.07, 5.70, 0.22), (0.02, 0.10, 7.45, 0.25), (1.96, 0.12, 6.85, 0.23),
    (1.40, 0.14, 8.75, 0.24),
)
# The cabin across the lake: the middle of its floor, and how far it is turned. Its two windows and the top of its
# chimney are at WINDOWS and CHIMNEY from there.
CABIN, CABIN_TURN = (-7.4, 0.3, -50.6), 14
WINDOWS, CHIMNEY = ((-1.35, 1.25, 2.06), (0.55, 1.25, 2.06)), (1.5, 4.9, -0.7)

# Half the width of the jetty, and where it meets the land.
DECK, LAND = 2.7, 4.6
HUT, HUT_TURN = (3.5, 0.32, 10.4), 204

cos = lambda a: math.cos(math.radians(a))
sin = lambda a: math.sin(math.radians(a))


# --- noise and land, as tables ---------------------------------------------------------------------------------------

SHUFFLE = np.random.default_rng(5).permutation(4096)
AROUND = 2 * np.pi * np.arange(4096) / 4096
AROUND = np.cos(AROUND), np.sin(AROUND)


def ripple(x, y, seed=0):
    """Perlin's noise at every place of two tables, from about -0.7 to 0.7."""
    i, j = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    u, v = x - i, y - j

    def corner(a, b):
        way = SHUFFLE[(SHUFFLE[(i + a + 131 * seed) & 4095] + j + b) & 4095]
        return AROUND[0][way] * (u - a) + AROUND[1][way] * (v - b)

    s, t = (w * w * w * (w * (w * 6 - 15) + 10) for w in (u, v))
    return (corner(0, 0) * (1 - s) + corner(1, 0) * s) * (1 - t) + (corner(0, 1) * (1 - s) + corner(1, 1) * s) * t


def rough(x, y, size, seed=0, steps=5, gain=0.5, sharp=False):
    """Noise with ever finer noise on it, `size` metres across at its largest: from -1 to 1, or with `sharp` ridges from
    0 up to 1."""
    x, y = np.asarray(x, float) / size, np.asarray(y, float) / size
    total, share, most = 0, 1.0, 0
    for k in range(steps):
        wave = ripple(x, y, seed + k)
        total = total + share * (np.maximum(1 - 1.9 * np.abs(wave), 0) ** 2 if sharp else 1.5 * wave)
        most += share
        x, y, share = 1.6 * x + 1.2 * y + 5.3, 1.6 * y - 1.2 * x + 1.7, share * gain
    return total / (most if sharp else 1.35)


def ramp(value, a, b):
    """From 0 at `a` to 1 at `b`, softly."""
    t = np.clip((value - a) / np.where(b == a, 1e-9, np.subtract(b, a)), 0, 1)
    return t * t * (3 - 2 * t)


def shore(x, z):
    """How far (x, z) is from the middle of the lake: 1 is the edge of the ice."""
    cx, cz, w, d = LAKE
    return np.hypot((x - cx) / w, (z - cz) / d)


def land(x, z):
    """How high the snow lies. It comes up out of the ice at its edge, and is level where people walk."""
    x, z = np.asarray(x, float), np.asarray(z, float)
    out = (shore(x, z) - 0.985 + 0.045 * bays(x, z)) * 27
    bank = np.where(out > 0, 0.35 * (1 - np.exp(-np.maximum(out, 0) / 0.8)), 0.35 * out)
    trodden = ramp(np.hypot((x - 1.2) / 3.4, (z - 7) / 5), 0.7, 1.5)
    small = trodden * ramp(out, 0.3, 3) * (0.12 * rough(x, z, 3.1, 3, 4) + 0.22 * rough(x, z, 9, 8, 3))
    hills = ramp(out, 8, 90) * (1.2 + 2.4 * rough(x, z, 70, 12, 4))
    hills = hills + ramp(out, 60, 520) * (13 + 15 * rough(x, z, 260, 21, 5))
    return ICE + bank + 0.02 * np.maximum(out - 1, 0) + small + np.maximum(hills, 0)


def bays(x, z):
    """How far the snow of the shore has drifted out over the ice, from 0 to 1. No shore is as round as an ellipse."""
    return np.clip(0.42 + 0.75 * rough(x, z, 9, 141, 3) + 0.30 * rough(x, z, 2.3, 145, 2), 0, 1)


def worn(high, drops=2500, rounds=70, steps=44, seed=4):
    """Lets water run over a table of heights, given in widths of its own cells. It cuts gullies and leaves ridges."""
    pick = np.random.default_rng(seed)
    rows, cols = high.shape
    flat = high.astype(np.float64).ravel()
    most = np.array([[rows - 3.0], [cols - 3.0]])

    def look(at):
        cell = at.astype(np.int64)
        f, g = at - cell
        first = cell[0] * cols + cell[1]
        corners = first, first + 1, first + cols, first + cols + 1
        return corners, f, g, [flat[k] for k in corners]

    for _ in range(rounds):
        at = pick.random((2, drops)) * (most - 1) + 1
        way, speed, water, load = np.zeros((2, drops)), np.ones(drops), np.ones(drops), np.zeros(drops)
        for _ in range(steps):
            corners, f, g, (a, b, c, d) = look(at)
            slope = np.stack([(c - a) * (1 - g) + (d - b) * g, (b - a) * (1 - f) + (d - c) * f])
            here = (a * (1 - g) + b * g) * (1 - f) + (c * (1 - g) + d * g) * f
            way = way * 0.15 - slope * 0.85
            way /= np.maximum(np.hypot(*way), 1e-9)
            at = np.clip(at + way, 1, most)
            _, f2, g2, (a, b, c, d) = look(at)
            fall = here - (a * (1 - g2) + b * g2) * (1 - f2) - (c * (1 - g2) + d * g2) * f2
            bears = np.maximum(fall, 0.01) * speed * water * 6
            # What it leaves behind, or takes along where that is less than nothing. It fills no hollow beyond its rim.
            left = np.where(fall < 0, np.minimum(-fall, load), 0.3 * (load - bears))
            left = np.where(fall >= 0, np.maximum(left, -fall), left)
            load -= left
            # Many drops may meet in one cell, and together they must not dig deeper than one of them would.
            shares = np.concatenate([left * k for k in ((1 - f) * (1 - g), (1 - f) * g, f * (1 - g), f * g)])
            flat += np.clip(np.bincount(np.concatenate(corners), shares, flat.size), -0.3, 0.3)
            speed = np.sqrt(np.clip(speed * speed + fall * 4, 0.01, 9))
            water *= 0.97
    return flat.reshape(rows, cols)


# --- shapes ----------------------------------------------------------------------------------------------------------


def spread(a, b, n):
    return [a + (b - a) * i / n for i in range(n + 1)]


def woven(points, quads, smooth=True):
    """A mesh from tables, which is quick for the many points of a landscape."""
    mesh = bpy.data.meshes.new('land')
    mesh.vertices.add(len(points))
    mesh.vertices.foreach_set('co', np.asarray(points, np.float32).ravel())
    mesh.loops.add(quads.size)
    mesh.loops.foreach_set('vertex_index', quads.astype(np.int32).ravel())
    mesh.polygons.add(len(quads))
    mesh.polygons.foreach_set('loop_start', np.arange(0, quads.size, quads.shape[1], dtype=np.int32))
    mesh.update(calc_edges=True)
    mesh.polygons.foreach_set('use_smooth', np.full(len(quads), smooth))
    return mesh


def terrain(room, xs, zs, high, mat, keep=None, trim=None, **how):
    """Land through the heights `high`, a row of them for each of `zs`. `keep` says of each cell whether it is there,
    and `trim` may change the mesh before it is placed."""
    rows, cols = high.shape
    x, z = np.meshgrid(xs, zs) if xs.ndim == 1 else (xs, zs)
    points = np.stack([x, high, z], -1).reshape(-1, 3)
    index = np.arange(rows * cols).reshape(rows, cols)
    quads = np.stack([index[:-1, :-1], index[1:, :-1], index[1:, 1:], index[:-1, 1:]], -1)
    quads = quads[keep] if keep is not None else quads.reshape(-1, 4)
    used, quads = np.unique(quads, return_inverse=True)
    mesh = woven(points[used], quads.reshape(-1, 4))
    if trim:
        trim(mesh)
    return room.add(mesh, (0, 0, 0), mat, **how)


def round_edge(x, z, inside, far):
    """Moves the corners on the border of the cells that are `inside` onto the circle `far` from the middle of the room,
    so that two lands with different cells meet in one clean line."""
    cells = np.zeros(x.shape)
    for corner in (np.s_[:-1, :-1], np.s_[1:, :-1], np.s_[:-1, 1:], np.s_[1:, 1:]):
        cells[corner] += inside
    size = np.where((cells > 0) & (cells < 4), far / np.maximum(np.hypot(x, z), 1), 1)
    return x * size, z * size


def cut_off(mesh, low, inside=lambda at: True):
    """Takes away what lies lower than `low`, of the faces whose corners are all `inside`. Snow that goes on under the
    boards is black there, and in the texture that would run out into a dark line round it."""
    work = bmesh.new()
    work.from_mesh(mesh)
    faces = [face for face in work.faces if all(inside(corner.co) for corner in face.verts)]
    parts = list({*faces, *(e for face in faces for e in face.edges), *(v for face in faces for v in face.verts)})
    bmesh.ops.bisect_plane(work, geom=parts, plane_co=(0, low, 0), plane_no=(0, 1, 0), clear_inner=True)
    work.to_mesh(mesh)
    work.free()


@contextmanager
def along(room, at, toward, turn=0):
    """Places what is inside it relative to `at`, with its own +Y pointing `toward`."""
    outer = room.frame
    way = Vector(toward).to_track_quat('Y', 'Z').to_matrix().to_4x4()
    room.frame = outer @ Matrix.Translation(at) @ way @ Matrix.Rotation(math.radians(turn), 4, 'Y')
    yield
    room.frame = outer


@contextmanager
def leaning(room, at, turn=0, tilt=0, roll=0):
    """Like `room.at`, for what stands or lies askew."""
    outer = room.frame
    room.frame = outer @ Matrix.Translation(at)
    for angle, axis in ((turn, 'Y'), (tilt, 'X'), (roll, 'Z')):
        room.frame = room.frame @ Matrix.Rotation(math.radians(angle), 4, axis)
    yield
    room.frame = outer


def bar(room, a, b, w, h, mat, up=(0, 1, 0), **how):
    """A squared timber from one place to another, `w` wide and `h` high. Its own Y runs along it, for the grain."""
    a, b = Vector(a), Vector(b)
    way = (b - a).normalized()
    side = way.cross(Vector(up)).normalized()
    turn = Matrix((side, way, side.cross(way))).transposed().to_4x4()
    outer = room.frame
    room.frame = outer @ Matrix.Translation(a) @ turn
    thing = room.box(w, (b - a).length, h, (0, 0, 0), mat, **how)
    room.frame = outer
    return thing


def upward(mesh):
    """Turns the open skin of something that lies there so that it is seen from above."""
    if sum(face.normal.y * face.area for face in mesh.polygons) < 0:
        mesh.flip_normals()
    return mesh


def pillow(room, outline, y, h, mat, seed=1, lap=0.02, step=0.06, uneven=0.12, on=None, **how):
    """Snow on something flat, given its outline as (x, z) places: over the edge a little, steep there, and round on
    top. With `on` it lies on something wider than itself, which is that high."""
    corners, rim = [Vector((x, 0, z)) for x, z in outline], []
    for a, b in zip(corners, corners[1:] + corners[:1]):
        n = max(1, round((b - a).length / step))
        rim += [a.lerp(b, k / n) for k in range(n)]
    middle = sum(rim, Vector()) / len(rim)
    size = sum((p - middle).length for p in rim) / len(rim)
    slope = max(0.12, min(0.84, 1.15 * h / size))
    rings = [(1 + lap / size, -0.10), (1 + 1.3 * lap / size, 0.22)]
    rings += [(1 - slope * s, (1 - (1 - s) ** 2.6) ** 0.45) for s in (0.10, 0.34, 0.68)] + [(1 - slope, 1.0)]
    points, faces, n, away = [], [], len(rim), 17.3 * seed
    for share, up in rings:
        spots = [middle + (p - middle) * share for p in rim]
        waves = ripple(np.array([p.x * 9 + away for p in spots]), np.array([p.z * 9 - away for p in spots]))
        for p, here, wave in zip(rim, spots, waves):
            out = (p - middle).normalized() * float(wave) * uneven * h
            points.append(here + out + Vector((0, y + h * up * (1 + 1.6 * uneven * float(wave)), 0)))
    points.append(middle + Vector((0, y + h * 1.02, 0)))
    for k in range(len(rings)):
        for i in range(n):
            a, b = k * n + i, k * n + (i + 1) % n
            faces.append((a, a + n, b + n, b) if k < len(rings) - 1 else (a, len(points) - 1, b))
    mesh = upward(room.mesh(points, faces))
    if on is not None:
        cut_off(mesh, on + 0.001)
    return room.add(mesh, (0, 0, 0), mat, smooth=80, **how)


def roof_snow(room, half, deep, slope, h, mat, seed=1, lap=0.05, soft=0.20, uneven=0.13, **how):
    """Snow over both sides of a roof in one piece, round over the ridge and thick to its edges. The ridge runs along Z
    through the origin. `half` is how far the roof goes down from there to either side, by `slope` degrees, `deep` half
    how long it is, and `soft` how much the ridge is rounded off."""

    def across(size, inner):
        """Places from one edge to the other, each with how much of the height it has."""
        edge = [(size + lap, -0.10), (size + 1.4 * lap, 0.28), (size + 0.4 * lap, 0.64)]
        edge += [(size - 0.42 * h, 0.90), (size - 1.25 * h, 1.0)]
        return [(-p, up) for p, up in edge] + [(share * edge[-1][0], 1) for share in inner] + edge[::-1]

    rows, columns, points = across(deep, (-0.4, 0.1, 0.55)), across(half, (-0.52, -0.16, 0, 0.16, 0.52)), []
    for z, along_ridge in rows:
        for a, down in columns:
            wave = float(ripple(np.array([1.7 * a / half + 13.7 * seed]), np.array([2.3 * z / deep - 5.1 * seed]))[0])
            fine = float(ripple(np.array([6.1 * a / half - 7.3 * seed]), np.array([7.7 * z / deep + seed]))[0])
            up = min(down, along_ridge) * h * (1 + uneven * (2.2 * wave + 1.2 * fine))
            points.append(
                (
                    a * cos(slope) + uneven * h * fine * (abs(a) > half),
                    up / cos(slope) - math.hypot(a * sin(slope), soft),
                    z + uneven * h * wave * (abs(z) > deep),
                )
            )
    n = len(columns)
    faces = [
        (r * n + k, r * n + k + 1, (r + 1) * n + k + 1, (r + 1) * n + k)
        for r in range(len(rows) - 1)
        for k in range(n - 1)
    ]
    return room.add(upward(room.mesh(points, faces)), (0, 0, 0), mat, smooth=80, **how)


def circle(r, sides=12, at=(0, 0)):
    return [(at[0] + r * sin(360 * k / sides), at[1] + r * cos(360 * k / sides)) for k in range(sides)]


def snowdrift(
    room, m, loop, reach, high, seed, rows=5, wind=(0.8, 0.6), low=0.0, lee=0.5, fill=False, soft=0.10, **how
):
    """Snow that the wind has laid round something: thin at its rim, and longest on the lee side, by so much more as
    `lee` says. `loop` is the outline of that thing as (x, z), and with a third number, how much of the height is left
    there. It lies on `low`, a height or what gives one for (x, z). With `fill` it covers the middle, too. `soft` is how
    far, as a share of its length, the rim is rounded off."""
    n = len(loop)
    spots = np.array([(*p, 1.0)[:3] for p in loop])
    # Four times as many places as it will have corners, so that its rim can run smoothly round those of the thing.
    here = np.arange(4 * n) / 4
    closed = np.vstack([spots, spots[:1]])
    spots = np.stack([np.interp(here, np.arange(n + 1), column) for column in closed.T], 1)
    place = spots[:, :2]
    ahead = np.roll(place, -4, 0) - np.roll(place, 4, 0)
    out = np.stack([ahead[:, 1], -ahead[:, 0]], 1) / np.maximum(np.hypot(*ahead.T), 1e-6)[:, None]
    if np.sum(out * (place - place.mean(0))) < 0:
        out = -out
    away = place + out * reach
    far = reach * np.maximum(0.12, 1 + lee * (out @ np.array(wind)))
    rim = place + out * (far * np.maximum(0.35, 1 + 0.8 * rough(away[:, 0] + seed, away[:, 1], 0.5, seed, 3)))[:, None]
    for _ in range(round((soft * 4 * n) ** 2)):
        rim = (np.roll(rim, 1, 0) + 2 * rim + np.roll(rim, -1, 0)) / 4
    # And then as many as it has, evenly along that rim.
    once_more = np.vstack([rim, rim[:1]])
    run = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(once_more, axis=0).T))])
    spots = np.stack(
        [
            np.interp(np.arange(n) * run[-1] / n, run, np.append(column, column[0]))
            for column in np.hstack([rim, spots]).T
        ],
        1,
    )
    rim, place, share = spots[:, :2], spots[:, 2:4], spots[:, 4]
    points, faces = [], []
    # On the ice its rim goes under the picture of the ice. On land that would leave a dark line round it, so there it
    # also takes no light from the snow below.
    sunk = 0.004 if callable(low) else 0.03
    for row in range(rows):
        t = row / (rows - 1)
        here = rim + (place - rim) * t
        up = high * share * np.minimum(1, 0.35 + 0.65 * np.hypot(*(rim - place).T) / reach) * ramp(t, 0, 1.0)
        up = up * (1 + 0.55 * rough(here[:, 0], here[:, 1] + seed, 0.5, seed + 1, 3)) - sunk * (row == 0)
        up = up + (low(here[:, 0], here[:, 1]) if callable(low) else low)
        points += [(x, y, z) for (x, z), y in zip(here, up)]
    for row in range(rows - 1):
        faces += [
            (row * n + k, row * n + (k + 1) % n, (row + 1) * n + (k + 1) % n, (row + 1) * n + k) for k in range(n)
        ]
    if fill:
        last = (rows - 1) * n
        points.append(tuple(np.mean(points[last:], 0) + (0, 0.1 * high, 0)))
        faces += [(last + k, last + (k + 1) % n, rows * n) for k in range(n)]
    how = {'detail': 0.5, **how}
    mat = m.drifted if callable(low) else m.snow
    return room.add(upward(room.mesh(points, faces)), (0, 0, 0), mat, smooth=75, **how)


def wreath(room, path, w, h, mat, seed=1, step=0.07, uneven=0.35, **how):
    """Snow along the top of something thin: a rope, a rail, a branch. It is `w` wide and `h` high, and ends in
    points."""
    pick, path, line = random.Random(seed), [Vector(p) for p in path], []
    for a, b in zip(path, path[1:]):
        n = max(1, round((b - a).length / step))
        line += [a.lerp(b, k / n) for k in range(n)]
    line.append(path[-1])
    points, faces = [], []
    for i, here in enumerate(line):
        way = line[min(len(line) - 1, i + 1)] - line[max(0, i - 1)]
        side = Vector((way.z, 0, -way.x))
        side = side.normalized() if side.length > 1e-6 else Vector((1, 0, 0))
        full = 0.15 if i in (0, len(line) - 1) else pick.uniform(1 - uneven, 1)
        for across, up in ((-0.5, 0), (-0.42, 0.55), (0, 1), (0.42, 0.55), (0.5, 0)):
            points.append(here + side * across * w * (0.6 + 0.4 * full) + Vector((0, up * h * full - 0.05 * h, 0)))
    for i in range(len(line) - 1):
        faces += [(5 * i + k, 5 * i + k + 1, 5 * i + k + 6, 5 * i + k + 5) for k in range(4)]
    return room.add(upward(room.mesh(points, faces)), (0, 0, 0), mat, smooth=80, **how)


def pointed(room, places, sides=4, belly=None):
    """The mesh of many thin points: icicles, needles of frost, reeds. `places` are (foot, tip, radius), and `belly`
    is how thick each still is half way, as a share of that."""
    points, faces = [], []
    ring = [(cos(360 * k / sides), sin(360 * k / sides)) for k in range(sides)]
    rows = ((0, 1), (0.45, belly)) if belly else ((0, 1),)
    for foot, tip, r in places:
        foot, way, first = Vector(foot), Vector(tip) - Vector(foot), len(points)
        side = way.orthogonal().normalized()
        up = way.cross(side).normalized()
        for share, wide in rows:
            points += [foot + way * share + r * wide * (a * side + b * up) for a, b in ring]
        points.append(foot + way)
        for k in range(sides):
            a, b = first + k, first + (k + 1) % sides
            if belly:
                faces.append((a, b, b + sides, a + sides))
                a, b = a + sides, b + sides
            faces.append((a, b, len(points) - 1))
    return room.mesh(points, faces)


def flat_blades(room, places, facing):
    """The mesh of many thin points that are seen from one side only, so each is one flat blade. `facing` is where
    they are looked at from, or gives for a foot the way that its blade looks."""
    points, faces = [], []
    for foot, tip, r in places:
        foot, tip = Vector(foot), Vector(tip)
        toward = facing(foot) if callable(facing) else Vector(facing) - foot
        side = (tip - foot).cross(toward).normalized() * r
        faces.append((len(points), len(points) + 1, len(points) + 2))
        points += [foot - side, foot + side, tip]
    return room.mesh(points, faces)


def barbed(room, places, pick):
    """The mesh of many feathers of hoarfrost: flat, narrow at the foot, with barbs along both sides. `places` are
    (foot, tip, half the width, the way it looks)."""
    upper, lower = ((0.85, 0.36), (0.46, 0.46), (0.80, 0.68)), ((1.0, 0.50), (0.42, 0.60))
    points, faces = [], []
    for foot, tip, wide, toward in places:
        way, first = tip - foot, len(points)
        side = way.cross(toward).normalized() * wide
        halves = [
            [foot + way * t * pick.uniform(0.88, 1.12) + sign * side * s * pick.uniform(0.7, 1.3) for s, t in outline]
            for sign, outline in ((1, upper), (-1, lower))
        ]
        points += [foot, *halves[0], tip, *reversed(halves[1])]
        faces.append(tuple(range(first, len(points))))
    return room.mesh(points, faces)


def spikes(room, places, mat, sides=4, belly=None, smooth=50, **how):
    return room.add(pointed(room, places, sides, belly), (0, 0, 0), mat, smooth=smooth, **how)


def shared_light(room, at, toward, mat, size=0.018):
    """The small leaf whose light all things of one paint take, if `alike` has made it: see `tufts`. It has to be the
    first of them."""
    with along(room, at, toward):
        a, b = size, size / 2
        leaf = room.mesh([(0, 0, -a), (-b, 0, 0), (0, 0, a), (b, 0, 0)], [(0, 1, 2, 3)])
        room.add(leaf, (0, 0, 0), mat, detail=5)


def tufts(room, places, mat, at, toward, facing=None, leaf=0.018, **how):
    """Points so thin that each needs no light of its own: all of them take the light of one small leaf, which lies at
    `at` among them and looks `toward`. `mat` has to be one that `alike` has made. With `facing` they are flat
    blades."""
    shared_light(room, at, toward, mat, leaf)
    if facing:
        return room.add(flat_blades(room, places, facing), (0, 0, 0), mat, **how)
    return spikes(room, places, mat, **how)


def tapered(room, path, radii, mat, sides=6, **how):
    """A stem or a trunk that grows thinner: a radius for each place of its path."""
    path, points = [Vector(p) for p in path], []
    for k, (here, r) in enumerate(zip(path, radii)):
        way = (path[min(len(path) - 1, k + 1)] - path[max(0, k - 1)]).normalized()
        side = way.cross(Vector((0.3, 0.1, 1))).normalized()
        up = way.cross(side)
        points += [here + r * (cos(360 * i / sides) * side + sin(360 * i / sides) * up) for i in range(sides)]
    faces = [
        (k * sides + i, k * sides + (i + 1) % sides, (k + 1) * sides + (i + 1) % sides, (k + 1) * sides + i)
        for k in range(len(path) - 1)
        for i in range(sides)
    ]
    return room.add(room.outward(room.mesh(points, faces)), (0, 0, 0), mat, smooth=60, **how)


def ribbon(room, path, w, across, mat, **how):
    """A strap, seen from both sides: `across` is the way its width runs."""
    side, points, faces = Vector(across).normalized() * w / 2, [], []
    path = [Vector(p) for p in path]
    for p in path:
        points += [p - side, p + side]
    n = len(points)
    points += [p + Vector((0, 0.0006, 0.0006)) for p in points]
    for i in range(0, n - 2, 2):
        faces += [(i, i + 1, i + 3, i + 2), (n + i + 2, n + i + 3, n + i + 1, n + i)]
    return room.add(room.mesh(points, faces), (0, 0, 0), mat, smooth=60, **how)


def sagging(a, b, by, n=14):
    """A rope between two places, hanging `by` metres lower in its middle."""
    a, b = Vector(a), Vector(b)
    return [a.lerp(b, k / n) - Vector((0, 4 * by * (k / n) * (1 - k / n), 0)) for k in range(n + 1)]


# --- surfaces --------------------------------------------------------------------------------------------------------


class Painting:
    """What lies on a floor, drawn from above: how much snow covers it, how high that is, and what is dark on it."""

    def __init__(self, left, back, right, front, fine=280):
        self.area, self.fine = (left, back, right, front), fine
        across, down = round((right - left) * fine), round((front - back) * fine)
        self.x, self.z = np.meshgrid(left + (np.arange(across) + 0.5) / fine, back + (np.arange(down) + 0.5) / fine)
        self.snow, self.high, self.dark = (np.zeros((down, across)) for _ in range(3))

    def near(self, at, reach):
        """The part of the tables round a place, so that a small mark does not touch all of them."""
        left, back, *_ = self.area
        x, z = round((at[0] - left) * self.fine), round((at[1] - back) * self.fine)
        r, (down, across) = round(reach * self.fine), self.snow.shape
        return slice(max(0, z - r), max(0, min(down, z + r))), slice(max(0, x - r), max(0, min(across, x + r)))

    def step(self, at, turn, left=False, deep=1.0, bare=0.9):
        """The print of a boot that walks along `turn`, a way as `room.at` counts it. On bare wood it leaves none."""
        part = self.near(at, 0.22)
        dx, dz = self.x[part] - at[0], self.z[part] - at[1]
        ahead, side = dx * sin(turn) + dz * cos(turn), dx * cos(turn) - dz * sin(turn)
        side = side * (1 if left else -1)
        sole = np.hypot((side - 0.004 * np.sin(ahead * 20)) / 0.050, (ahead - 0.055) / 0.088)
        heel = np.hypot(side / 0.037, (ahead + 0.095) / 0.046)
        waist = np.maximum(np.abs(side + 0.004) / 0.030, np.abs(ahead + 0.03) / 0.06)
        off = np.minimum(np.minimum(sole, heel), waist)
        inside, rim = ramp(off, 1.08, 0.92), ramp(off, 1.0, 1.12) * ramp(off, 1.6, 1.15)
        tread = 0.5 + 0.5 * np.sin(ahead * 2 * np.pi / 0.021 + 2.4 * np.abs(side) / 0.05)
        self.high[part] += deep * ramp(self.snow[part], 0.12, 0.60) * (rim * 0.25 - inside * (0.8 + 0.2 * tread))
        self.snow[part] *= 1 - inside * bare * (0.55 + 0.45 * tread)

    def picture(self):
        """The three of them as red, green and blue. Where nothing lies the height is a half."""
        down, across = self.snow.shape
        image = bpy.data.images.new('painting', across, down, alpha=False, float_buffer=True)
        image.colorspace_settings.name = 'Non-Color'
        flat = np.ones((down, across, 4), np.float32)
        flat[..., 0], flat[..., 1], flat[..., 2] = np.clip(self.snow, 0, 1), 0.5 + 0.5 * self.high, self.dark
        image.pixels.foreach_set(flat.ravel())
        image.update()
        return image

    def look_up(self, n, image):
        """The painting where the face is: its three numbers as sockets."""
        left, back, right, front = self.area
        apart, place = n.add('ShaderNodeSeparateXYZ'), n.add('ShaderNodeCombineXYZ')
        n.link(n.add('ShaderNodeNewGeometry').outputs['Position'], apart, 0)
        n.link(n.range(apart.outputs['X'], left, right), place, 0)
        n.link(n.range(apart.outputs['Y'], -back, -front), place, 1)
        look = n.add('ShaderNodeTexImage', image=image, extension='EXTEND')
        n.link(place.outputs[0], look, 'Vector')
        shares = n.add('ShaderNodeSeparateColor')
        n.link(look.outputs['Color'], shares, 0)
        return shares.outputs


def between(a, b, share):
    return tuple(p + (q - p) * share for p, q in zip(linear(a), linear(b)))


def grains(n, where, scale, detail=5, roughness=0.6, bent=0.0):
    node = n.add('ShaderNodeTexNoise', Scale=scale, Detail=detail, Roughness=roughness, Distortion=bent)
    n.link(where, node, 'Vector')
    return node.outputs[0]


def stretched(n, where, by, shift=0.0):
    node = n.add('ShaderNodeVectorMath', operation='MULTIPLY_ADD')
    n.link(where, node, 0)
    node.inputs[1].default_value = by
    node.inputs[2].default_value = (shift, 1.7 * shift, 0.6 * shift)
    return node.outputs[0]


def bumped(n, height, deep, strength=1.0):
    bump = n.add('ShaderNodeBump', Strength=strength, Distance=deep)
    n.link(height, bump, 'Height')
    n.link(bump.outputs[0], n.shader, 'Normal')


def thin_edge(n, here):
    """Snow lets light through where it is thinner than a finger on the boards. Without that they are black up to its
    very edge, and in the texture this would run out from under it as a dark line."""
    apart = n.add('ShaderNodeSeparateXYZ')
    n.link(here, apart, 0)
    thin = n.range(n.math('ABSOLUTE', n.math('SUBTRACT', apart.outputs['Z'], 0.003)), 0.013, 0.017, 1, 0)
    let_light_by(n, thin)


def lit_rim(n, here):
    """The same for the snow of the land where it lies on the rim of the jetty's."""
    apart = n.add('ShaderNodeSeparateXYZ')
    n.link(here, apart, 0)
    beside = n.math('SUBTRACT', n.math('ABSOLUTE', apart.outputs['X']), DECK)
    behind = n.math('SUBTRACT', n.math('MULTIPLY', apart.outputs['Y'], -1), LAND)
    out = n.math('ABSOLUTE', n.math('SUBTRACT', n.math('MAXIMUM', beside, behind), 0.06))
    let_light_by(n, n.range(out, 0.16, 0.22, 1, 0))


def let_light_by(n, share=1):
    """It lets that share of the light pass to what lies behind it."""
    paths = n.add('ShaderNodeLightPath')
    passing = n.math('MAXIMUM', paths.outputs['Is Shadow Ray'], paths.outputs['Is Diffuse Ray'])
    n.link(n.math('SUBTRACT', 1, n.math('MULTIPLY', share, passing)), n.shader, 'Alpha')


def snowy(room, key='snow', trodden=None, deep=0.035):
    """Snow: white, a breath of blue in it, and grainy. `trodden` is a Painting with the prints that people left in
    it."""

    def build(n):
        here = n.add('ShaderNodeNewGeometry').outputs['Position']
        lumps, fine = grains(n, here, 7, 6), grains(n, here, 70, 3, 0.7)
        color = n.blend('#d6e5f0', '#eef6fa', n.range(lumps, 0.35, 0.65))
        height = n.math('ADD', n.math('MULTIPLY', lumps, 0.022), n.math('MULTIPLY', fine, 0.0020))
        if trodden:
            _, high, packed = trodden[0].look_up(n, trodden[1])
            height = n.math('ADD', height, n.math('MULTIPLY', high, 2 * deep))
            color = n.scale(n.scale(color, n.range(high, 0.05, 0.5, 0.72, 1)), n.range(packed, 0, 1, 1, 0.68))
        bumped(n, height, 1.0)
        n.color(color)
        if key in ('snow', 'snow ashore'):
            thin_edge(n, here)
        if key == 'drifted snow':
            let_light_by(n)
        if key == 'trodden snow':
            lit_rim(n, here)

    return room.nodes(key, build, '#eaf0f8', 0.75)


def boards(room, number, painting):
    """Old grey planks that run along x, with the frost, the snow and the dirt of the painting on them."""
    tone, warm = ((1.0, 0.2), (0.82, 0.5), (1.12, 0.0), (0.9, 0.9), (0.72, 0.35), (1.02, 0.65))[number]

    def build(n):
        here = n.add('ShaderNodeNewGeometry').outputs['Position']
        figure = grains(n, stretched(n, here, (0.8, 13, 13), 7.7 * number), 2.2, 7, 0.68, 0.7)
        crack = grains(n, stretched(n, here, (0.5, 46, 46), 3.1 * number), 1.5, 4, 0.6, 0.3)
        light, dark = n.rgb(between('#9b8b7c', '#a07b5a', warm)), n.rgb(between('#4a3e36', '#503423', warm))
        split = n.range(crack, 0.60, 0.68)
        wood = n.scale(n.mix(dark, light, n.range(figure, 0.30, 0.70)), n.math('ADD', tone, 0))
        wood = n.scale(wood, n.range(split, 0, 1, 1, 0.34))
        snow, high, stain = painting[0].look_up(n, painting[1])
        wood = n.scale(wood, n.range(stain, 0, 1, 1, 0.22))
        # Frost sits on the grain first, and in the cracks last.
        lies = n.math('ADD', snow, n.math('MULTIPLY', n.math('SUBTRACT', figure, 0.5), n.range(snow, 0, 0.6, 0.5, 0.0)))
        lies = n.math('SUBTRACT', lies, n.math('MULTIPLY', split, 0.25))
        cover = n.range(lies, 0.10, 0.85)
        n.color(n.mix(wood, n.rgb('#e3eaf5'), cover))
        n.link(n.range(cover, 0, 0.7, 0.47, 0.85), n.shader, 'Roughness')
        height = n.math('ADD', n.math('MULTIPLY', figure, 0.0015), n.math('MULTIPLY', high, 0.03))
        bumped(n, n.math('SUBTRACT', height, n.math('MULTIPLY', split, 0.0012)), 1.0)

    return room.nodes(('boards', number), build, '#6d6257', 0.45)


def timber(room, key, light, dark, frost=0.35, line='y'):
    """Rough wood out of doors, its grain along one of the part's own axes, with rime on what looks up."""
    by = {'x': (0.8, 12, 12), 'y': (12, 0.8, 12), 'z': (12, 12, 0.8)}[line]

    def build(n):
        figure = grains(n, stretched(n, n.where(), by), 2.2, 7, 0.68, 0.6)
        wood = n.blend(dark, light, n.range(figure, 0.30, 0.70))
        here = n.add('ShaderNodeNewGeometry')
        apart = n.add('ShaderNodeSeparateXYZ')
        n.link(here.outputs['Normal'], apart, 0)
        rime = grains(n, here.outputs['Position'], 8, 5, 0.6)
        lies = n.math('ADD', n.math('MULTIPLY', apart.outputs['Z'], 0.32), rime)
        lies = n.range(lies, 0.76 - 0.35 * frost, 1.02 - 0.35 * frost)
        n.color(n.mix(wood, n.rgb('#dfe8f4'), lies))
        n.link(n.range(lies, 0, 1, 0.55, 0.85), n.shader, 'Roughness')
        bumped(n, figure, 0.003)

    return room.nodes(('timber', key), build, light, 0.6)


def seen_only(n):
    """Light goes through it: the lamp inside a lantern shines out, and what we see of the wall does not shine twice."""
    path = n.add('ShaderNodeLightPath')
    clear, mixed = n.add('ShaderNodeBsdfTransparent'), n.add('ShaderNodeMixShader')
    n.link(path.outputs['Is Camera Ray'], mixed, 0)
    n.tree.links.new(clear.outputs[0], mixed.inputs[1])
    n.tree.links.new(n.shader.outputs[0], mixed.inputs[2])
    n.tree.links.new(mixed.outputs[0], n.tree.nodes['Material Output'].inputs['Surface'])


def lantern_wall(room, inner=False):
    """Clear ice with a candle behind it: a bright heart where the flame is, cracks that catch it, and a cold rim."""

    def build(n):
        apart = n.add('ShaderNodeSeparateXYZ')
        n.link(n.where('Generated'), apart, 0)
        up = apart.outputs['Y']
        here = n.add('ShaderNodeNewGeometry').outputs['Position']
        heart = n.range(n.math('ABSOLUTE', n.math('SUBTRACT', up, 0.42)), 0.56, 0.0)
        heart = n.math('MULTIPLY', heart, n.math('ADD', 0.35, n.math('MULTIPLY', heart, 0.65)))
        cells = n.add('ShaderNodeTexVoronoi', feature='DISTANCE_TO_EDGE', Scale=17)
        n.link(stretched(n, here, (1, 1, 0.45)), cells, 'Vector')
        crack = n.range(cells.outputs[0], 0.0, 0.045, 1, 0)
        cloud = grains(n, here, 26, 4, 0.65)
        light = n.math('MULTIPLY', heart, n.range(cloud, 0.3, 0.7, 0.72, 1.18))
        light = n.math('ADD', light, n.math('MULTIPLY', crack, n.math('MULTIPLY', heart, 0.30)))
        color = n.mix(n.rgb((1.0, 0.24, 0.045)), n.rgb((1.0, 0.50, 0.17)), n.range(light, 0.05, 0.55))
        color = n.mix(color, n.rgb((1.0, 0.76, 0.42)), n.range(light, 0.6, 1.25))
        n.link(color, n.shader, 'Emission Color')
        n.link(n.range(light, 0, 1.3, 0.10, 1.75 if inner else 1.45), n.shader, 'Emission Strength')
        seen_only(n)

    return room.nodes(('lantern wall', inner), build, '#7d93a8', 0.15)


def shining(room, color, strength):
    """Something lit whose light is a lamp of its own."""

    def build(n):
        n.shader.inputs['Emission Color'].default_value = linear(color)
        n.shader.inputs['Emission Strength'].default_value = strength
        seen_only(n)

    return room.nodes(('shining', color, strength), build, '#000000', 1)


def frosty_ice(room):
    """Ice that is thick or full of air: collars round the piles, and icicles."""

    def build(n):
        here = n.add('ShaderNodeNewGeometry').outputs['Position']
        cloud = grains(n, here, 14, 5)
        n.color(n.blend('#86a9c6', '#dbe9f5', n.range(cloud, 0.35, 0.65)))
        n.shader.inputs['Coat Weight'].default_value = 0.6
        n.shader.inputs['Coat Roughness'].default_value = 0.08

    return room.nodes('ice', build, '#b4cfe4', 0.28)


def combed(x, s):
    """Which way the hair of the hide lies at a place, `s` metres from its back down to one side: along the back, and
    farther out more and more down to that side."""
    turn = np.radians(66 * np.tanh(s / 0.11) + 20 * rough(x, s, 0.35, 71, 3))
    return np.cos(turn), np.sin(turn)


def hair_picture():
    """The coat of the hide seen from above and laid flat, 1.24 metres square: tufts of short hair, each a little darker
    at its root than at its tip, which lies over the roots of the next. They are no finer than the texture of the room
    can show. Red is how bright it is there, and green how high."""
    pick, half, fine = np.random.default_rng(3), 0.62, 560
    side = round(2 * half * fine)
    n = 10000
    x, s = pick.uniform(-half - 0.05, half, n), pick.uniform(-half, half, n)
    long, tone, over = pick.uniform(0.038, 0.066, n), pick.uniform(0.86, 1.12, n), pick.uniform(0, 0.45, n)
    hairs = np.linspace(-1, 1, 19)
    wide = pick.uniform(0.0055, 0.0105, n)
    single = pick.uniform(0.88, 1.10, (n, len(hairs)))
    where, first, bright, up = [], [], [], []
    steps = np.linspace(0, 1, 42)
    for t, ahead in zip(steps, np.diff(steps, append=1)):
        cx, cs = combed(x, s)
        # The hairs of one tuft start side by side and end in one point.
        aside = hairs[None] * (wide * (1 - t ** 1.8))[:, None]
        col = ((x[:, None] - cs[:, None] * aside + half) * fine).astype(np.int64)
        row = ((s[:, None] + cx[:, None] * aside + half) * fine).astype(np.int64)
        inside = (col >= 0) & (col < side) & (row >= 0) & (row < side)
        round_ = np.broadcast_to(1 - hairs[None] ** 2 * (1 - 0.6 * t), inside.shape)
        where.append((row * side + col)[inside])
        first.append((np.broadcast_to((t + over)[:, None], inside.shape) + 0.10 * single)[inside])
        bright.append(((0.56 + 0.46 * t ** 0.7) * tone[:, None] * single * (0.78 + 0.22 * round_))[inside])
        up.append((0.65 * t + 0.35 * round_)[inside])
        x, s = x + cx * long * ahead, s + cs * long * ahead
    where, first, bright, up = (np.concatenate(k) for k in (where, first, bright, up))
    order = np.argsort(first, kind='stable')
    tones, high = np.full(side * side, 0.6), np.zeros(side * side)
    tones[where[order]], high[where[order]] = bright[order], up[order]
    flat = np.ones((side, side, 4), np.float32)
    for k, table in enumerate((tones, high)):
        # A little softer, as hair is.
        table = np.pad(table.reshape(side, side), 1, 'edge')
        table = (table[:-2] + 2 * table[1:-1] + table[2:]) / 4
        flat[..., k] = (table[:, :-2] + 2 * table[:, 1:-1] + table[:, 2:]) / 4
    flat[..., 0] /= 1.5
    image = bpy.data.images.new('coat', side, side, alpha=False, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(flat.ravel())
    image.update()
    return image


def fur(room, w, reach, thin=False):
    """A reindeer's winter coat: dark grey brown along the back, and paler and paler to its edges, `w` long and `reach`
    from the back to the end of a leg. By the blue light of the night only a strong brown looks like a brown at all.
    `thin` is for the single hairs at its edge."""
    coat = hair_picture()

    def build(n):
        apart = n.add('ShaderNodeSeparateXYZ')
        n.link(n.where(), apart, 0)
        x, y, z = (apart.outputs[k] for k in 'XYZ')
        # Where it hangs over the edge of the seat, the way goes on downward.
        below = n.math('MAXIMUM', 0, n.math('MULTIPLY', n.math('SUBTRACT', 0.36, y), 0.9))
        s = n.math('ADD', n.math('ABSOLUTE', z), below)
        spot = n.add('ShaderNodeCombineXYZ')
        n.link(n.range(x, -0.62, 0.62), spot, 0)
        n.link(n.range(n.math('MULTIPLY', s, n.math('SIGN', z)), -0.62, 0.62), spot, 1)
        look = n.add('ShaderNodeTexImage', image=coat, extension='EXTEND', interpolation='Cubic')
        n.link(spot.outputs[0], look, 'Vector')
        shares = n.add('ShaderNodeSeparateColor')
        n.link(look.outputs['Color'], shares, 0)
        tone, high = shares.outputs[0], shares.outputs[1]
        patch, large = grains(n, n.where(), 9, 4), grains(n, n.where(), 3.1, 3)
        out = n.math('MAXIMUM', n.math('ABSOLUTE', n.math('DIVIDE', x, w / 2)), n.math('DIVIDE', s, reach))
        out = n.math('ADD', out, n.math('MULTIPLY', n.math('SUBTRACT', patch, 0.5), 0.45))
        out = n.math('ADD', out, n.math('MULTIPLY', n.math('SUBTRACT', large, 0.5), 0.70))
        color = n.mix(n.rgb((0.40, 0.125, 0.068)), n.rgb((0.61, 0.225, 0.130)), n.range(out, 0.05, 0.40))
        color = n.mix(color, n.rgb((0.82, 0.43, 0.29)), n.range(out, 0.42, 0.68))
        color = n.mix(color, n.rgb((0.95, 0.81, 0.70)), n.range(out, 0.66, 0.98))
        # A single hair has one tone from its root to its tip, so between one and the next there may be less.
        n.color(n.scale(color, n.range(tone, 0.30, 0.75, 0.70 if thin else 0.44, 1.02 if thin else 1.10)))
        bumped(n, high, 0.007)
        if thin:
            # What lies under such a hair would be dark, and would show as a line along its root.
            let_light_by(n)

    return room.nodes(('fur', w, reach, thin), build, '#b3a08c', 0.95)


def knitted(room, along_x=0.0125):
    """A blanket in bands: white wool with rows of red diamonds, and the stitches of the knitting. White, because red
    alone is black by the light of the night."""

    def build(n):
        apart = n.add('ShaderNodeSeparateXYZ')
        n.link(n.where(), apart, 0)
        # Round a fold it goes on downward.
        x, z = n.math('ADD', apart.outputs['X'], apart.outputs['Y']), apart.outputs['Z']
        u = n.math('DIVIDE', n.math('PINGPONG', x, 0.03), 0.03)
        v = n.math('DIVIDE', n.math('PINGPONG', z, 0.03), 0.03)
        rhomb = n.range(n.math('ADD', u, v), 0.98, 1.04)
        core = n.range(n.math('ADD', u, v), 0.42, 0.36)
        wide = n.math('PINGPONG', z, 0.09)
        band = n.range(wide, 0.044, 0.046)
        line = n.math('MULTIPLY', n.range(wide, 0.032, 0.033), n.range(wide, 0.042, 0.041))
        red = n.math('MAXIMUM', line, n.math('MULTIPLY', band, n.math('SUBTRACT', 1, n.math('MAXIMUM', rhomb, core))))
        red = n.math('MULTIPLY', red, n.range(n.math('ABSOLUTE', z), 0.186, 0.184))
        color = n.mix(n.rgb('#ece2cf'), n.rgb('#b0322a'), red)
        stitch = n.math(
            'MULTIPLY',
            n.range(n.math('PINGPONG', x, along_x / 2), 0, along_x / 2),
            n.range(n.math('PINGPONG', z, 0.005), 0, 0.005),
        )
        n.color(n.scale(color, n.range(stitch, 0, 0.8, 0.6, 1.1)))
        bumped(n, stitch, 0.004)

    return room.nodes('knitted', build, '#ece2cf', 0.95)


def live_view(room):
    """What the camera has in its frame, on its little screen: green curtains over a dark ridge, and a lit window."""
    across, up = 96, 64
    x, y = np.meshgrid((np.arange(across) + 0.5) / across, (np.arange(up) + 0.5) / up)
    ridge = 0.26 + 0.10 * rough(x, 0 * x, 0.35, 2, 4)
    picture = np.zeros((up, across, 3)) + np.array(
        [0.010, 0.030, 0.085]
    ) + 0.05 * (1 - y[..., None]) * np.array([0.2, 0.7, 1])
    for shift, lift, bright in ((0.0, 0.42, 1.0), (2.1, 0.60, 0.7), (4.0, 0.52, 0.45)):
        hem = lift + 0.10 * np.sin(5.2 * x + shift) + 0.03 * np.sin(17 * x + 2 * shift)
        rays = 0.65 + 0.35 * np.sin(90 * x + 9 * np.sin(6 * x + shift))
        glow = np.where(y > hem, np.exp(-(y - hem) / 0.17), np.exp((y - hem) / 0.02)) * bright * rays
        picture += glow[..., None] * np.array([0.10, 0.85, 0.36]) + (
            glow * ramp(y - hem, 0.1, 0.4)
        )[..., None] * np.array([0.35, 0, 0.4])
    picture[y < ridge] = (0.012, 0.020, 0.035)
    picture[(np.abs(x - 0.3) < 0.02) & (np.abs(y - 0.17) < 0.03)] = (1.0, 0.55, 0.15)

    def build(n):
        image = bpy.data.images.new('live view', across, up, alpha=False, float_buffer=True)
        image.colorspace_settings.name = 'Linear Rec.709'
        flat = np.ones((up, across, 4), np.float32)
        flat[..., :3] = picture
        image.pixels.foreach_set(flat.ravel())
        image.update()
        look = n.add('ShaderNodeTexImage', image=image, extension='EXTEND')
        n.link(n.where('Generated'), look, 'Vector')
        n.link(look.outputs['Color'], n.shader, 'Emission Color')
        n.shader.inputs['Emission Strength'].default_value = 1.1

    return room.nodes('live view', build, '#000000', 0.3)


def alike(room, key, color, rough=0.8, thin=False):
    """A paint for hundreds of small things that share one place on the texture. See `tufts`. What is `thin` takes no
    light from what lies behind it."""
    mat = room.nodes(('alike', key), let_light_by if thin else lambda n: None, color, rough)
    mat['plain'] = True
    return mat


def golden(room):
    """The brass of the bell. In a blue night brass mirrors green, so it is redder than brass, and has a little of the
    lanterns' glow of its own."""

    def build(n):
        n.shader.inputs['Metallic'].default_value = 1
        n.shader.inputs['Emission Color'].default_value = linear('#ffb054')
        n.shader.inputs['Emission Strength'].default_value = 0.022

    return room.nodes('brass', build, '#eda052', 0.27)


def palette(room):
    return SimpleNamespace(
        snow=snowy(room),
        drifted=snowy(room, 'drifted snow'),
        pile=timber(room, 'pile', '#6f6154', '#2f2823', 0.45),
        post=timber(room, 'post', '#7d6650', '#372a20', 0.30),
        beam=timber(room, 'beam', '#5f5349', '#2a2420', 0.35),
        slat=timber(room, 'slat', '#a48562', '#5a432e', 0.12),
        ash=timber(room, 'ash', '#c79f6a', '#80592f', 0.10),
        stone=timber(room, 'stone', '#737a83', '#343a43', 0.55),
        red=timber(room, 'red', '#8c3b2c', '#4f1f19', 0.18),
        ice=frosty_ice(room),
        rope=room.mottled('#b7a27d', '#8d7856', scale=60, amount=0.8, rough=0.95),
        cord=room.mottled('#a83a2c', '#d9cdb8', scale=70, amount=0.25, rough=0.9),
        brass=golden(room),
        iron=room.mottled('#3a3d42', '#23262a', scale=30, amount=0.7, rough=0.55),
        steel=room.metal('#aeb4bb', 0.3),
        tin=room.mottled('#9aa3ad', '#6d757f', scale=12, amount=0.7, rough=0.45),
        black=room.paint('#1b1d20', 0.42),
        rubber=room.paint('#101113', 0.8),
        lens=room.paint('#101a30', 0.06, coat=1),
        leather=room.mottled('#7a4a2b', '#5b341d', scale=30, amount=0.7, rough=0.55),
        canvas=room.mottled('#93a7b1', '#6b8190', scale=60, amount=0.6, rough=0.9),
        lining=room.mottled('#c86a2a', '#a9521d', scale=50, amount=0.6, rough=0.9),
        enamel=room.paint('#dfe6e6', 0.25, coat=0.6),
        blue=room.paint('#2c4f7c', 0.3, coat=0.5),
        flask=room.paint('#3f6b57', 0.3, coat=0.6),
        wax=shining(room, '#ffcf8a', 1.2),
        flame=shining(room, '#ffe9bd', 2.6),
        wall=lantern_wall(room),
        inside=lantern_wall(room, True),
        screen=live_view(room),
        bark=room.mottled('#d9dde2', '#8f949b', scale=11, amount=0.55, rough=0.8),
        # The woods of the hut are paler than they look: a dark one would have no colour left by so little light.
        log=timber(room, 'log', '#c28c5a', '#754b2c', 0.10, 'z'),
        door=timber(room, 'door', '#cc5c40', '#963b29', 0.10),
        trim=room.paint('#d9d3c7', 0.6),
        cut=room.mottled('#c79f6c', '#8a6440', scale=14, amount=0.8, rough=0.9),
        lit=shining(room, (1.0, 0.53, 0.17), 1.2),
    )


# --- the jetty -------------------------------------------------------------------------------------------------------

BOARD = (LAND - END) / 43
# The piles that carry it, and stand a little higher than its boards.
PILES = tuple(
    (side * (DECK + 0.09), z, h)
    for side in (-1, 1)
    for z, h in ((END + 0.12, 0.46), (-0.55, 0.36), (1.25, 0.42), (2.95, 0.34))
)


def drift(x, z):
    """How deep the snow lies on the boards: swept in the middle, and heaped along the edges and toward the land."""
    x, z = np.asarray(x, float), np.asarray(z, float)
    wave = rough(x, z, 0.9, 31, 3)
    side = DECK - np.abs(x) + 0.03 * wave
    bank = ramp(side, -0.09, 0.09) * ramp(side, 0.56 + 0.16 * wave, 0.10) * (0.155 + 0.09 * rough(x, z, 0.85, 35, 3))
    front = z - END + 0.03 * wave
    ledge = ramp(front, -0.08, 0.07) * ramp(front, 0.44 + 0.14 * wave, 0.09) * (0.125 + 0.10 * rough(x, z, 0.7, 38, 3))
    ledge = ledge * (0.18 + 0.82 * ramp(np.abs(x - 0.05) + 0.15 * wave, 0.35, 0.85))
    ragged = z + 0.55 * rough(x, z, 0.7, 45, 4)
    ashore = ramp(ragged, 2.95, 4.0) * (0.12 + 0.05 * wave)
    ashore = ashore * (0.22 + 0.78 * ramp(np.abs(x + 0.05) + 0.1 * wave, 0.32, 0.85))
    ashore = ashore * ramp(side, -0.09, 0.09) * ramp(LAND + 0.1 - z, -0.05, 0.1)
    # At the end of the boards it is as deep as on the land, and runs on into it.
    onto_land = 0.22 + 0.78 * ramp(LAND + 0.05 - z, 0, 1.0)
    deep = np.maximum(np.maximum(bank * onto_land, ledge), ashore * onto_land)
    # Nobody can sweep round the feet of the bell post and of the rucksack.
    for (x0, z0), far, high in ((BELL, 0.36, 0.090), (RUCKSACK, 0.38, 0.105)):
        deep = np.maximum(deep, high * ramp(np.hypot(x - x0, z - z0) + 0.06 * wave, far, 0.10))
    # The last boards nobody has cleared at all.
    deep = np.maximum(deep, 0.022 * ramp(z, 3.5, 4.15) * ramp(side, -0.09, 0.09))
    # Each lantern has melted itself a hollow.
    for lx, ly, lz, h in LANTERNS:
        if lz < LAND and ly < 0.3:
            deep = np.minimum(deep, ly + 0.02 + 0.8 * np.maximum(np.hypot(x - lx, z - lz) - 0.36 * h - 0.04, 0))
    # Where the host walks it may cover the soles, and no more.
    walked = ramp(np.abs(x), 2.40, 2.32) * ramp(z, -2.17, -2.11) * ramp(z, 2.76, 2.66)
    deep = deep * (1 - walked) + np.minimum(deep, 0.048) * walked
    return deep - 0.013 + 0.010 * rough(x, z, 0.16, 41, 3) * ramp(deep, 0.02, 0.06)


def steps_on_deck():
    """The prints of boots on the jetty: where each is, which way it goes, and whether it is a left one."""
    pick, steps = random.Random(12), []
    walks = (
        ((0.3, 4.4), (-0.5, -0.6)),
        ((-0.2, 0.7), (-1.45, -0.85)),
        ((-0.6, 1.2), (-1.45, 0.25)),
        ((0.7, 4.3), (1.25, 0.2)),
        ((0.5, -0.4), (1.5, -1.5)),
    )
    for (x0, z0), (x1, z1) in walks:
        way, turn = math.hypot(x1 - x0, z1 - z0), math.degrees(math.atan2(x1 - x0, z1 - z0))
        for k in range(int(way / 0.33)):
            t, side = (k + 0.5) * 0.33 / way, 0.095 * (-1) ** k
            at = (
                x0 + (x1 - x0) * t + side * cos(turn) + pick.uniform(-0.02, 0.02), z0 + (z1 - z0) * t - side * sin(turn)
            )
            steps.append((at, turn + pick.uniform(-9, 9), k % 2 == 0))
    return steps


def deck_painting():
    """Where frost and snow lie on the boards, the strokes of the broom, the prints of boots, and the heads of the
    nails."""
    p = Painting(-2.75, END - 0.02, 2.75, LAND + 0.02)
    x, z = p.x, p.z
    deep = drift(x, z)
    patch, grit = rough(x, z, 0.8, 51, 5, 0.55), rough(x, z, 0.09, 57, 3)
    edge = np.maximum(np.abs(x) - 0.75 * DECK, 0) / 0.6 + np.maximum(-1.75 - z, 0) / 0.8 + np.maximum(z - 1.9, 0) / 1.0
    dust = 0.20 + 0.62 * patch + 0.55 * edge + 0.16 * grit
    # Someone swept toward the lake, in arcs.
    bend = np.hypot(x + 1.4, z - 3.6)
    stroke = rough(bend * 1.0, np.arctan2(x + 1.4, 3.6 - z) * 0.35, 0.055, 63, 3)
    dust += 0.26 * stroke * ramp(edge, 0.75, 0.1)
    p.snow += np.clip(dust, 0, 1)
    # It has stayed in the joints between the boards, here more and there less.
    joint = np.abs(((z - END) / BOARD + 0.5) % 1 - 0.5) * BOARD
    left = ramp(rough(x, np.round((z - END) / BOARD) * 3.7, 0.55, 59, 3), -0.35, 0.25)
    p.snow = np.maximum(p.snow, left * ramp(joint, 0.030 + 0.012 * grit, 0.006))
    p.snow = np.maximum(p.snow, ramp(deep, -0.016, 0.004))
    p.high += 0.35 * p.snow * (0.6 + 0.8 * grit)
    # Round the frosted post they are white with rime, which stops in tongues.
    around = np.hypot(x - FROSTED[0], z - FROSTED[1]) + 0.34 * rough(x, z, 0.30, 83, 5)
    p.snow = np.maximum(p.snow, 0.80 * ramp(around, 0.66, 0.16))
    # A little has gathered round the feet of the tripod.
    for k in range(3):
        out = tripod_leg(k) * 0.315
        near = np.hypot(x - TRIPOD[0] - out.x, z - TRIPOD[1] - out.z) + 0.07 * rough(x, z, 0.10, 85, 4)
        p.snow = np.maximum(p.snow, 0.92 * ramp(near, 0.105, 0.03))
    for at, turn, left in steps_on_deck():
        p.step(at, turn, left, 0.7, 0.85)
    # Two nails wherever a board lies on a beam.
    across = np.min([np.abs(x - beam) for beam in (-2.45, -0.9, 0, 0.9, 2.45)], 0)
    run = np.abs((z - END) % BOARD - BOARD / 2)
    nail = np.hypot(across, run - 0.045)
    p.dark += np.maximum(ramp(nail, 0.0055, 0.0035), 0.35 * ramp(nail, 0.022, 0.005))
    p.snow *= 1 - 0.8 * ramp(nail, 0.007, 0.005)
    return p


def jetty(room, m, painting):
    planks = [boards(room, k, painting) for k in range(6)]
    pick = random.Random(3)
    for k in range(43):
        z = END + (k + 0.5) * BOARD
        joints = [(-0.9,), (0.9,), (0,), (-0.9, 0.9)][pick.randrange(4)]
        ends = [-DECK - pick.uniform(-0.02, 0.025), *joints, DECK + pick.uniform(-0.02, 0.025)]
        for a, b in zip(ends, ends[1:]):
            high = pick.uniform(-0.049, -0.045)
            room.box(
                b - a - 0.004, 0.045, BOARD - pick.uniform(0.008, 0.013),
                ((a + b) / 2, high, z + pick.uniform(-0.001, 0.001)),
                pick.choice(planks), turn=pick.uniform(-0.08, 0.08), bevel=0.004, detail=1.6 if z < 1.4 else 0.8,
            )
    points = []
    for k in range(1, 43):
        # Toward the land, where hardly anybody sweeps, they are filled up.
        z = END + k * BOARD
        full = float(ramp(z, 1.0, 2.4))
        wide, y = 0.011 - 0.004 * full, -0.007 + 0.0035 * full
        points += [(-DECK, y, z - wide), (-DECK, y, z + wide), (DECK, y, z + wide), (DECK, y, z - wide)]
    strips = room.mesh(points, [tuple(range(4 * k, 4 * k + 4)) for k in range(42)])
    room.add(upward(strips), (0, 0, 0), joint_snow(room, painting), detail=0.6)
    # What one sees between their ends: dark.
    room.floor(
        [(-DECK, END + 0.02), (DECK, END + 0.02), (DECK, LAND), (-DECK, LAND)], (0, -0.050, 0), m.beam, detail=0.15
    )
    for x in (-2.45, -0.9, 0, 0.9, 2.45):
        bar(room, (x, -0.15, END + 0.03), (x, -0.15, LAND - 0.3), 0.12, 0.2, m.beam, detail=0.5)
    for z in (END + 0.12, -0.55, 1.25):
        bar(room, (-DECK + 0.02, -0.28, z), (DECK - 0.02, -0.28, z), 0.14, 0.14, m.beam, detail=0.5)
    # A board across the ends of the beams.
    bar(room, (-DECK, -0.135, END - 0.012), (DECK, -0.135, END - 0.012), 0.022, 0.17, m.pile, detail=0.6)
    for i, (x, z, h) in enumerate(PILES):
        room.lathe(
            [(0.105, -0.7), (0.102, -0.3), (0.098, h - 0.02), (0.085, h)], (x, 0, z), m.pile, sides=12,
            tilt=pick.uniform(-1.5, 1.5),
            roll=pick.uniform(-1.5, 1.5), detail=0.8,
        )
        pillow(
            room,
            circle(0.098, 14, (x, z)),
            h - 0.01,
            pick.uniform(0.10, 0.15),
            m.snow,
            seed=i + 3,
            lap=0.03,
            step=0.045,
        )
        if z < 2:
            collar(room, m, x, z, 0.10, i)


def joint_snow(room, painting):
    """What one sees between two boards: snow, wherever the painting has some at their edges, and else the dark."""

    def build(n):
        snow, _, _ = painting[0].look_up(n, painting[1])
        fine = grains(n, stretched(n, n.add('ShaderNodeNewGeometry').outputs['Position'], (22, 60, 1)), 1.0, 3)
        cover = n.math('ADD', snow, n.math('MULTIPLY', n.math('SUBTRACT', fine, 0.5), 0.5))
        n.color(n.mix(n.rgb('#15110e'), n.rgb('#dde8f2'), n.range(cover, 0.35, 0.80)))

    return room.nodes('joint', build, '#8d939b', 0.8)


def collar(room, m, x, z, r, seed):
    """The ice that has crept up round something that stands in it."""
    pick, points, faces, n = random.Random(seed), [], [], 14
    for wide, up in ((2.1, -0.06), (1.75, 0.012), (1.3, 0.045), (1.02, 0.11)):
        for k in range(n):
            far = r * (1 + (wide - 1) * pick.uniform(0.7, 1.25))
            points.append((x + far * sin(360 * k / n), ICE + up * pick.uniform(0.75, 1.3), z + far * cos(360 * k / n)))
    for row in range(3):
        faces += [
            (row * n + k, row * n + (k + 1) % n, (row + 1) * n + (k + 1) % n, (row + 1) * n + k) for k in range(n)
        ]
    room.add(upward(room.mesh(points, faces)), (0, 0, 0), m.ice, smooth=40, detail=0.6)


# From here on the snow on the jetty is trodden, as on the path that it leads to.
ASHORE = 2.75


def deck_snow(room, m, ashore):
    # Finer where the visitor looks at it from near, before the end of the jetty and along its edges.
    xs = np.unique(
        np.round(
            np.concatenate([np.arange(-2.80, -1.9, 0.07), np.arange(-1.9, 1.9, 0.105), np.arange(1.9, 2.81, 0.07)]), 4
        )
    )
    zs = np.unique(
        np.round(
            np.concatenate(
                [np.arange(END - 0.08, -1.7, 0.065), np.arange(-1.7, 0.7, 0.095), np.arange(0.7, LAND + 0.14, 0.13)]
            ),
            4,
        )
    )
    x, z = np.meshgrid(xs, zs)
    deep = drift(x, z)
    # Beyond the edge it hangs down over the ends of the boards.
    over = np.maximum(np.abs(x) - DECK - 0.012, END - 0.012 - z)
    deep = np.where(over > 0, np.minimum(deep, 0) - 1.4 * over, deep)
    # Behind its end it goes under the snow of the land.
    deep = deep - 0.10 * ramp(z, LAND - 0.02, LAND + 0.14)
    there = np.maximum.reduce([deep[:-1, :-1], deep[1:, :-1], deep[:-1, 1:], deep[1:, 1:]]) > 0.0005
    on_boards = lambda at: abs(at.x) <= DECK and at.z >= END
    far = (zs[:-1] + zs[1:])[:, None] / 2 > ASHORE
    for part, mat in ((there & ~far, m.snow), (there & far, snowy(room, 'snow ashore', ashore))):
        terrain(room, xs, zs, deep, mat, part, lambda mesh: cut_off(mesh, 0.001, on_boards))
    # Clods that the shovel threw aside.
    pick = random.Random(8)
    for k in range(18):
        side = pick.choice((-1, 1))
        if k < 11:
            x, z = side * pick.uniform(2.38, 2.62), pick.uniform(-2.2, 2.6)
        else:
            x, z = side * pick.uniform(0.7, 2.3), pick.uniform(-2.42, -2.24)
        clod(room, m, (x, max(0.0, float(drift(x, z))) - 0.012, z), pick.uniform(0.05, 0.11), k)


def clod(room, m, at, size, seed):
    pick = random.Random(seed)
    lump = rock(
        room,
        (size * 1.3, size, size * 1.1),
        at,
        m.snow,
        seed=seed,
        detail=1,
        rough=0.28,
        cuts=0,
        sink=0.2,
        smooth=85,
        turn=pick.uniform(0, 360),
    )
    lump['detail'] = 0.7


def icicles(room):
    """They hang from the ends of the boards, longest where the snow lies deepest."""
    pick, places = random.Random(21), []
    for _ in range(46):
        x = pick.uniform(-DECK, DECK)
        long = 0.03 + 0.19 * pick.random() ** 2.0
        places.append(
            (
                (x, -0.045, END - 0.026),
                (x + pick.uniform(-0.004, 0.004), -0.045 - long, END - 0.026),
                0.005 + 0.055 * long,
            )
        )
    tufts(room, places, alike(room, 'icicle ahead', '#c3dcf0', 0.3), (1.3, -0.07, END - 0.03), (0.2, 0.2, -1), sides=3)
    for side in (-1, 1):
        places = []
        for _ in range(22):
            z = pick.uniform(END, 2.6)
            long, x = 0.03 + 0.17 * pick.random() ** 2.2, side * (DECK + 0.012)
            places.append(((x, -0.04, z), (x, -0.04 - long, z + pick.uniform(-0.004, 0.004)), 0.005 + 0.055 * long))
        tufts(
            room,
            places,
            alike(room, f'icicle {side}', '#c3dcf0', 0.3),
            (side * (DECK + 0.02), -0.07, -0.4),
            (side, 0.2, 0.1),
            sides=3,
        )


# --- the two posts ---------------------------------------------------------------------------------------------------


def bell_post(room, m):
    """A bell under a little roof of its own, and a cord to ring it by. It hangs just above where the hand comes to."""
    x, z = BELL
    ridge = 1.605
    room.lathe([(0.092, -0.02), (0.088, 0.5), (0.082, ridge - 0.13), (0.06, ridge - 0.10)], (x, 0, z), m.post, sides=12)
    for y in (0.18, 1.12):
        room.lathe([(0.093, 0), (0.093, 0.035)], (x, y, z), m.iron, sides=16)
    # The roof: two boards that meet over the post, with their snow.
    slope, deep, wide, middle = 33, 0.33, 0.205, z + 0.012
    for side in (-1, 1):
        with leaning(room, (x, ridge, middle), roll=-side * slope):
            room.box(wide, 0.018, deep, (side * wide / 2, 0, 0), m.slat, bevel=0.003)
            for end in (-1, 1):
                room.box(wide - 0.01, 0.014, 0.03, (side * wide / 2, -0.014, end * (deep / 2 - 0.03)), m.post)
    with room.at((x, ridge + 0.021, middle)):
        roof_snow(room, wide + 0.002, deep / 2, slope, 0.080, m.snow, seed=5, lap=0.008, soft=0.035)
    for side in (-1, 1):
        bar(room, (x, ridge - 0.30, z), (x + side * 0.115, ridge - 0.095, z), 0.022, 0.022, m.post, up=(0, 0, 1))
    ice, eaves = random.Random(9), []
    for side in (-1, 1):
        for _ in range(9):
            at = (
                x + side * (wide * cos(slope) - 0.004), ridge - wide * sin(slope), middle + ice.uniform(-0.155, 0.155)
            )
            long = 0.02 + 0.075 * ice.random() ** 2
            # None hangs where the bell swings.
            if side < 0 or at[2] < z:
                eaves.append((at, (at[0], at[1] - long, at[2]), 0.004 + 0.03 * long))
    spikes(room, eaves, m.ice, sides=5)

    # An iron arm with a scroll, toward whoever stands before it. It is so long that the bell hangs clear of the post.
    turn, far = 50, 0.195
    way = Vector((sin(turn), 0, cos(turn)))
    reach = lambda out, up: Vector((x, up, z)) + way * out
    hook = ridge - 0.143
    room.tube(
        [
            reach(0.07, hook - 0.007),
            reach(far + 0.004, hook),
            reach(far + 0.049, hook - 0.017),
            reach(far + 0.042, hook - 0.047),
            reach(far + 0.024, hook - 0.040),
        ],
        0.0065,
        m.iron,
        bend=0.03,
        sides=6,
    )
    room.tube(
        [reach(0.082, hook - 0.12), reach(0.105, hook - 0.055), reach(far - 0.030, hook - 0.007)],
        0.005,
        m.iron,
        bend=0.04,
        sides=6,
    )
    ring = reach(far, hook - 0.012)
    room.ring(0.010, 0.0032, ring, m.iron, sides=12, thick=5, tilt=90, turn=turn)
    # All that hangs from that ring swings sideways about the arm when somebody pulls the cord.
    with room.moving(ring, turn=turn, swing=(0, 0, 0.30), thing='aurora'):
        mouth, big = 1.280 - ring.y, 1.18
        bell = (
            (0.066, 0.0), (0.071, 0.003), (0.0665, 0.012), (0.056, 0.030), (0.049, 0.055), (0.044, 0.080),
            (0.034, 0.100), (0.016, 0.110), (0.013, 0.122), (0.016, 0.130), (0.0, 0.136),
        )
        room.lathe([(big * r, big * up) for r, up in bell], (0, mouth, 0), m.brass, sides=26, detail=1.8)
        room.lathe([(0.0635 * big, 0.001), (0.050 * big, 0.045), (0.0, 0.085)], (0, mouth, 0), m.iron, sides=20)
        for up in (0.022, 0.026, 0.075):
            room.ring(
                big * (0.0595 if up < 0.03 else 0.0465), 0.0020, (0, mouth + big * up, 0), m.brass, sides=24, thick=4
            )
        # The clapper, and the cord. It hangs toward the post, where the hand that takes it comes to.
        inner, end, low = -0.052, 0.1222 - far, 1.03 - ring.y
        room.tube([(0, mouth + 0.05, 0), (0, mouth + 0.004, inner)], 0.004, m.iron, sides=5)
        room.ball(0.014, (0, mouth + 0.002, inner), m.iron, sides=10)
        room.tube(
            [(0, mouth - 0.01, inner), (0.003, low + 0.13, 0.45 * inner + 0.55 * end), (0, low, end)],
            0.0065,
            m.cord,
            sides=6,
            bend=0.05,
        )
        room.ball(0.014, (0, low, end), m.cord, sides=8, squash=1.2)
        tassel = [
            (
                (0.006 * cos(60 * k), low - 0.008, end + 0.006 * sin(60 * k)),
                (0.013 * cos(60 * k), low - 0.068, end + 0.013 * sin(60 * k)),
                0.004,
            )
            for k in range(6)
        ]
        spikes(room, tassel, m.cord, sides=3, belly=0.9)


# Where the wind came from over the ice, while the frost grew on the post: rime grows toward it.
WINDWARD = Vector((0.93, 0, 0.36)).normalized()


def from_post(n, here):
    """How far a place is from the middle of the frosted post, and how far to the side that the wind came from."""
    apart = n.add('ShaderNodeSeparateXYZ')
    n.link(here, apart, 0)
    x, y = (n.math('SUBTRACT', apart.outputs[axis], at) for axis, at in (('X', FROSTED[0]), ('Y', -FROSTED[1])))
    away = n.math('SQRT', n.math('ADD', n.math('MULTIPLY', x, x), n.math('MULTIPLY', y, y)))
    return away, n.math('ADD', n.math('MULTIPLY', x, WINDWARD.x), n.math('MULTIPLY', y, -WINDWARD.z))


def rimed_wood(room):
    """The crust of rime on the post: white all round, and lumpy. Only on the side away from the wind a little of the
    dark wood shows in its cracks."""

    def build(n):
        here = n.add('ShaderNodeNewGeometry').outputs['Position']
        figure = grains(n, stretched(n, here, (13, 13, 0.8)), 2.2, 7, 0.68, 0.6)
        lumps, grit = grains(n, stretched(n, here, (1, 1, 0.6)), 24, 5, 0.65), grains(n, here, 110, 3, 0.7)
        _, windward = from_post(n, here)
        lies = n.math('ADD', n.range(windward, -0.075, 0.02, 0.42, 0.75), n.math('MULTIPLY', lumps, 0.45))
        lies = n.math('ADD', lies, n.math('MULTIPLY', n.math('SUBTRACT', figure, 0.5), 0.75))
        cover = n.range(lies, 0.40, 0.56)
        thick = n.math('ADD', lumps, n.math('MULTIPLY', grit, 0.35))
        n.color(n.mix(n.rgb('#3b332e'), n.blend('#7fbbe0', '#d3efff', n.range(thick, 0.48, 0.82)), cover))
        n.shader.inputs['Emission Color'].default_value = linear('#86d2ff')
        n.link(n.range(cover, 0, 1, 0.0, 0.016), n.shader, 'Emission Strength')
        bumped(n, n.math('ADD', n.math('MULTIPLY', lumps, 0.022), n.math('MULTIPLY', grit, 0.004)), 1.0)

    return room.nodes('rimed wood', build, '#8fa3b0', 0.8)


def rime(room):
    """The feathers of the frost: blue at their feet, where the light comes through the ice, and white beyond."""

    def build(n):
        here = n.add('ShaderNodeNewGeometry').outputs['Position']
        away, windward = from_post(n, here)
        fine = grains(n, stretched(n, here, (60, 60, 170)), 1.0, 4, 0.65, 0.6)
        # The crust is thicker on the side of the wind, so there the feet are farther out.
        away = n.math('SUBTRACT', away, n.range(windward, -0.02, 0.09, 0, 0.026))
        out = n.math('ADD', n.range(away, 0.070, 0.108), n.math('MULTIPLY', n.math('SUBTRACT', fine, 0.5), 0.8))
        # Not quite white, or the lanterns beside it would make it brown.
        n.color(n.mix(n.rgb('#74b8e0'), n.rgb('#d3efff'), n.range(out, -0.05, 0.45)))
        n.shader.inputs['Emission Color'].default_value = linear('#86d2ff')
        n.link(n.range(out, 0.0, 0.7, 0.030, 0.022), n.shader, 'Emission Strength')
        bumped(n, fine, 0.010)

    return room.nodes('rime', build, '#d5e8f5', 0.7)


def frosted_post(room):
    """The place where the crystals begin. Rime covers all of it. Toward the wind it has grown thick, and into feathers
    as long as a finger. Everywhere else it stands off in sprigs of short needles."""
    x, z = FROSTED
    pick, n, white, up = random.Random(17), 16, rime(room), Vector((0, 1, 0))
    side_of_wind = math.degrees(math.atan2(WINDWARD.x, WINDWARD.z))

    def hand(y, out):
        """How near a place is to where a hand will lie, from 0 to 1."""
        return max(0, 1 - abs(y - 1.05) / 0.16) * max(0, out.dot(Vector((-0.7, 0, 0.7))))

    def crust(a, y):
        """How far out the rime reaches at an angle and a height."""
        wind = 0.5 + 0.5 * cos(a - side_of_wind)
        wave = float(ripple(np.array([2.1 * sin(a) + 9 * y]), np.array([2.1 * cos(a) - 5 * y]))[0])
        fine = float(ripple(np.array([5.3 * sin(a) + 23 * y]), np.array([5.3 * cos(a) + 17 * y]))[0])
        thick = (0.003 + 0.032 * wind ** 1.6) * (1 + 1.1 * wave + 0.9 * fine)
        return 0.071 + max(0.001, thick) * (1 - 0.9 * hand(y, Vector((sin(a), 0, cos(a)))))

    ups = (-0.02, 0.03, 0.10, 0.19, 0.28, 0.37, 0.46, 0.55, 0.64, 0.73, 0.82, 0.91, 0.99, 1.06, 1.105, 1.125)
    points = []
    for y in ups:
        for k in range(n):
            a = 360 * k / n
            r = crust(a, y) * (0.88 if y > 1.10 else 1) * (0.62 if y > 1.12 else 1)
            points.append((x + r * sin(a), y, z + r * cos(a)))
    top = (len(ups) - 1) * n
    faces = [
        (row + k, row + (k + 1) % n, row + n + (k + 1) % n, row + n + k) for row in range(0, top, n) for k in range(n)
    ]
    faces.append(tuple(top + k for k in range(n)))
    room.add(room.outward(room.mesh(points, faces)), (0, 0, 0), rimed_wood(room), smooth=75, detail=1.6)

    # What is flat is seen from one side only: on the side of the land from there, and on the other from the ice.
    feathers, sprigs = [], [[] for _ in range(6)]
    landward = (Vector((0, 1.6, 2.9)) - Vector((x, 1.0, z))).normalized()

    def clump(foot, way, long, looks, count, fan=58):
        """Feathers that spread from one foot like fingers."""
        way = way.normalized()
        for k in range(count):
            turn = fan * (2 * (k + pick.uniform(0.2, 0.8)) / count - 1)
            tilted = (looks + 0.35 * Vector([pick.uniform(-1, 1) for _ in range(3)])).normalized()
            one = Matrix.Rotation(math.radians(turn), 3, tilted) @ way
            grown = long * (1 - 0.45 * abs(turn) / fan) * pick.uniform(0.7, 1.2)
            feathers.append((foot, foot + one * grown, pick.uniform(0.12, 0.19) * grown, tilted))

    for k in range(64):
        y, a = 1.10 * (k + pick.random()) / 64, side_of_wind + pick.uniform(-68, 68)
        out = Vector((sin(a), 0, cos(a)))
        wind, side = 0.5 + 0.5 * out.dot(WINDWARD), out.dot(landward) + pick.uniform(-0.15, 0.55)
        way = WINDWARD * 1.4 * wind + out * 0.35 + up * pick.uniform(-0.05, 0.60)
        foot = Vector((x, y, z)) + out * (crust(a, y) - 0.006)
        long = 0.028 + 0.100 * wind ** 1.5 * pick.uniform(0.35, 1.15)
        clump(foot, way, long, landward if side > 0 else -landward, 3)
    # The sprigs lie round the post toward the wind, so that they look outward and are as light as the crust. Most
    # people see them from the land.
    for k in range(270):
        y = 1.115 * (k + pick.random()) / 270
        a = side_of_wind + (pick.uniform(-205, -20) if k % 4 else pick.uniform(-20, 155))
        out, aside = Vector((sin(a), 0, cos(a))), Vector((cos(a), 0, -sin(a)))
        toward = 1 if aside.dot(WINDWARD) > 0 else -1
        way = aside * toward * pick.uniform(0.5, 1.2) + out * pick.uniform(0.20, 0.60) + up * pick.uniform(-0.5, 0.5)
        long = pick.uniform(0.022, 0.048) * (1 - 0.6 * hand(y, out))
        foot = Vector((x, y, z)) + out * (crust(a, y) - 0.003)
        for t in (-1, 0, 1):
            one = Matrix.Rotation(math.radians(38 * t + pick.uniform(-14, 14)), 3, out) @ way.normalized()
            sprigs[int(a % 360 // 60)].append(
                (foot, foot + one * long * (1 - 0.3 * abs(t)) * pick.uniform(0.75, 1.25), 0.11 * long)
            )
    # On its top they stand up.
    for k in range(11):
        a, r = 137.5 * k, 0.060 * math.sqrt((k + 0.5) / 11)
        way = Vector((sin(a) * r * 7, 1, cos(a) * r * 7)) + WINDWARD * 0.5
        foot = Vector((x + r * sin(a), 1.11, z + r * cos(a)))
        clump(foot, way, pick.uniform(0.04, 0.08), landward if k % 3 else -landward, 4, 40)
    # About its foot it lies on the boards and on the snow, lower than the sole of a boot.
    for k in range(15):
        a, r = 24 * k + pick.uniform(-9, 9), pick.uniform(0.080, 0.15)
        out = Vector((sin(a), 0, cos(a)))
        foot = Vector((x, 0, z)) + out * r
        foot.y = max(0.006, float(drift(np.array([foot.x]), np.array([foot.z]))[0]) + 0.004)
        clump(foot, out + up * pick.uniform(0.15, 0.40), pick.uniform(0.05, 0.10), (up + 0.8 * landward) / 1.6, 4, 70)
    room.add(barbed(room, feathers, pick), (0, 0, 0), white, detail=1.6)
    # They are so thin that those on one side of the post can share their light.
    for k, places in enumerate(sprigs):
        a, paint = 60 * k + 30, alike(room, f'sprigs of rime {k}', '#e2f5ff', thin=True)
        out = Vector((sin(a), 0, cos(a)))
        at = Vector((x, 0.62, z)) + out * (crust(a, 0.62) + 0.012)
        tufts(room, places, paint, at, out, lambda foot: Vector((foot.x - x, 0, foot.z - z)), leaf=0.006)


# --- what Ruby brought along -----------------------------------------------------------------------------------------

TRIPOD = (-2.00, -0.70)
RUCKSACK = (-1.56, -2.32)


def tripod_leg(k):
    """The way that one of its legs goes out from the middle."""
    return Vector((sin(120 * k + 24), 0, cos(120 * k + 24)))


def tripod(room, m):
    """Her camera, set up to look over the lake. What it sees is on the little screen at its back."""
    x, z = TRIPOD
    head = Vector((x, 1.13, z))
    for k in range(3):
        out = tripod_leg(k)
        top, foot = head + out * 0.045 - Vector((0, 0.03, 0)), Vector((x, 0.0, z)) + out * 0.315
        knee = top.lerp(foot, 0.52)
        side = out.cross(Vector((0, 1, 0))) * 0.012
        for part in (side, -side):
            room.tube([top + part, knee + part], 0.0085, m.black, sides=6)
        room.tube([top.lerp(foot, 0.40), foot + Vector((0, 0.02, 0))], 0.0095, m.steel, sides=8)
        with along(room, knee, foot - top):
            room.box(0.044, 0.045, 0.030, (0, -0.03, 0), m.black, bevel=0.004)
            room.box(0.014, 0.030, 0.012, (0, -0.024, 0.020), m.lining, bevel=0.002)
        room.tube([knee.lerp(head, 0.35), Vector((x, 0.72, z))], 0.004, m.black, sides=5)
        room.lathe([(0.013, 0), (0.015, 0.012), (0.012, 0.03)], foot, m.rubber, sides=10)
        with along(room, top, foot - top):
            room.cylinder(0.016, 0.14, (0, 0.05, 0), m.rubber, sides=10)
    room.cylinder(0.0125, 0.50, (x, 0.70, z), m.steel, sides=10)
    room.lathe(
        [(0.022, 0), (0.042, 0.012), (0.046, 0.045), (0.024, 0.06), (0.020, 0.085)], (x, 1.075, z), m.black, sides=18
    )
    # It looks at the cabin and the sky over it.
    with leaning(room, (x, 1.185, z), turn=186, tilt=-13):
        # The head and its handle, then the camera on its plate.
        room.lathe([(0.026, -0.03), (0.030, -0.01), (0.030, 0.01), (0.022, 0.024)], (0, 0, 0), m.black, sides=16)
        room.tube([(0.02, -0.008, -0.02), (0.05, -0.05, -0.10), (0.055, -0.10, -0.19)], 0.0055, m.steel, sides=6)
        with along(room, (0.053, -0.075, -0.15), (0.005, -0.05, -0.09)):
            room.cylinder(0.012, 0.09, (0, 0, 0), m.rubber, top=0.010, sides=10)
        room.box(0.058, 0.010, 0.050, (0, 0.026, 0), m.steel, bevel=0.002)
        camera(room, m)


def camera(room, m):
    """It looks along its own +Z, and stands on y 0.036. No maker would know it."""
    low = 0.036
    room.box(0.138, 0.088, 0.046, (0, low, 0), m.black, bevel=0.007, detail=1.5)
    room.box(0.036, 0.084, 0.034, (-0.053, low + 0.001, 0.028), m.rubber, bevel=0.009)
    room.slab(
        [(-0.030, -0.022), (0.030, -0.022), (0.022, 0.026), (-0.022, 0.026)],
        0.026,
        (0, low + 0.085, 0),
        m.black,
        bevel=0.006,
    )
    room.cylinder(0.013, 0.010, (-0.052, low + 0.087, 0.004), m.black, sides=16)
    room.cylinder(0.006, 0.006, (-0.053, low + 0.085, 0.034), m.steel, sides=10)
    room.cylinder(0.014, 0.009, (0.050, low + 0.087, 0.0), m.black, sides=16)
    # The lens, with the rings one turns.
    room.lathe(
        [
            (0.0, 0.0), (0.034, 0.0), (0.035, 0.012), (0.0325, 0.014), (0.0325, 0.030), (0.035, 0.032), (0.035, 0.052),
            (0.033, 0.054), (0.036, 0.070), (0.043, 0.074), (0.046, 0.100), (0.043, 0.100), (0.038, 0.080),
            (0.0, 0.078),
        ],
        (0.006, low + 0.045, 0.022), m.black, tilt=90, sides=24, detail=1.3,
    )
    room.lathe([(0.0355, 0), (0.0355, 0.003)], (0.006, low + 0.045, 0.064), m.lining, tilt=90, sides=24)
    room.lathe([(0.0, 0.004), (0.022, 0.002), (0.037, 0.0)], (0.006, low + 0.045, 0.102), m.lens, tilt=90, sides=20)
    # Its back: the screen, the eyepiece and the buttons.
    with room.at((0, low, -0.0235), 180):
        room.box(0.084, 0.060, 0.005, (0.010, 0.010, 0), m.black, bevel=0.002)
        room.sheet(0.074, 0.050, (0.010, 0.015, 0.0033), m.screen, detail=5)
        room.box(0.034, 0.020, 0.012, (0, 0.084, 0), m.rubber, bevel=0.004)
        room.box(0.022, 0.011, 0.004, (0, 0.089, 0.007), m.lens)
        for y in (0.020, 0.034, 0.048):
            room.cylinder(0.0042, 0.003, (-0.050, y, 0.0), m.steel, tilt=90, sides=8)
        room.cylinder(0.011, 0.003, (-0.050, 0.066, 0), m.black, tilt=90, sides=14)
    pillow(
        room,
        [(-0.060, -0.018), (0.060, -0.018), (0.060, 0.018), (-0.060, 0.018)],
        low + 0.092,
        0.010,
        m.snow,
        seed=8,
        lap=0.0,
        step=0.02,
        uneven=0.4,
    )
    # The strap hangs down from both sides.
    strap = [
        (0.071, 0.105, 0),
        (0.092, 0.06, -0.01),
        (0.085, -0.06, -0.03),
        (0.05, -0.16, -0.045),
        (0.0, -0.19, -0.05),
        (-0.05, -0.155, -0.045),
        (-0.085, -0.05, -0.03),
        (-0.092, 0.06, -0.01),
        (-0.071, 0.105, 0),
    ]
    ribbon(room, room.rounded([Vector(p) for p in strap], 0.05, False, 3), 0.022, (0.25, 0, 1), m.lining)


def camera_bag(room, m):
    """A rucksack that leans in the snow at the end of the jetty, open, with a lens beside it."""
    with leaning(room, (RUCKSACK[0], 0.015, RUCKSACK[1] - 0.025), turn=14, tilt=-10):
        def shell(w, h, d, at, mat):
            """A soft box."""
            rows = ((0.86, 0.0), (0.97, 0.06), (1.0, 0.3), (0.98, 0.65), (0.93, 0.9), (0.80, 1.0))
            n, points, faces = 16, [], []
            for share, up in rows:
                for k in range(n):
                    a = 360 * (k + 0.5) / n
                    c, s = cos(a), sin(a)
                    p = 0.42
                    points.append(
                        (
                            at[0] + w / 2 * share * math.copysign(abs(s) ** p, s),
                            at[1] + h * up,
                            at[2] + d / 2 * share * math.copysign(abs(c) ** p, c),
                        )
                    )
            for row in range(len(rows) - 1):
                faces += [
                    (row * n + k, row * n + (k + 1) % n, (row + 1) * n + (k + 1) % n, (row + 1) * n + k)
                    for k in range(n)
                ]
            faces += [tuple(range(n - 1, -1, -1)), tuple(range((len(rows) - 1) * n, len(rows) * n))]
            return room.add(room.outward(room.mesh(points, faces)), (0, 0, 0), mat, smooth=50)

        shell(0.29, 0.36, 0.16, (0, 0, 0), m.canvas)
        shell(0.22, 0.17, 0.06, (0, 0.03, 0.095), m.canvas)
        room.box(0.17, 0.006, 0.012, (0, 0.165, 0.118), m.lining)
        # The lid is folded back, and the padding inside it shows.
        with leaning(room, (0, 0.350, -0.075), tilt=-20):
            shell(0.27, 0.19, 0.040, (0, 0, 0), m.canvas)
            shell(0.21, 0.13, 0.016, (0, 0.03, 0.020), m.lining)
        room.box(0.23, 0.010, 0.10, (0, 0.358, 0.005), m.lining)
        room.lathe([(0.034, 0), (0.034, 0.045), (0.030, 0.05), (0, 0.05)], (0.055, 0.355, 0.0), m.black, sides=16)
        room.lathe([(0.036, 0), (0.036, 0.03), (0.032, 0.034), (0, 0.034)], (-0.045, 0.355, 0.0), m.black, sides=16)
        for x in (-0.095, 0.095):
            ribbon(
                room,
                [(x, 0.05, 0.125), (x, 0.14, 0.131), (x, 0.23, 0.092), (x, 0.36, 0.083)],
                0.022,
                (1, 0, 0),
                m.leather,
            )
            room.box(0.028, 0.018, 0.006, (x, 0.20, 0.106), m.steel)
        room.tube(
            [(-0.03, 0.365, -0.075), (-0.03, 0.40, -0.09), (0.03, 0.40, -0.09), (0.03, 0.365, -0.075)],
            0.007,
            m.leather,
            bend=0.02,
            sides=6,
        )


def rope_coil(room, m):
    """A mooring line, coiled when it was wet, and frozen stiff."""
    pick, path = random.Random(6), []
    for k in range(76):
        a, lap = 360 * k / 17, k / 17
        r = 0.135 - 0.012 * (lap % 2) + pick.uniform(-0.004, 0.004)
        path.append((1.60 + r * sin(a), 0.045 + 0.017 * lap + pick.uniform(-0.003, 0.003), -2.305 + 0.88 * r * cos(a)))
    path += [(1.80, 0.06, -2.24), (1.95, 0.05, -2.36), (2.12, 0.07, -2.33), (2.45, 0.10, -2.31), (2.70, 0.22, -2.33)]
    room.tube(path, 0.0135, m.rope, sides=6, detail=0.9)
    crest = [(1.60 + 0.13 * sin(a), 0.128, -2.305 + 0.112 * cos(a)) for a in range(0, 361, 24)]
    wreath(room, crest, 0.05, 0.026, m.snow, seed=2, step=0.05, uneven=0.7)


SLED = ((2.07, -0.26), -64.7)


def sled(room, m):
    """A wooden sled with bent runners. A reindeer hide lies over it, and somebody has left a thermos and two mugs."""
    (x, z), turn = SLED
    with room.at((x, 0, z), turn):
        for side in (-1, 1):
            w = side * 0.255
            # Runners of bent ash, shod with iron, whose horns come up in front.
            runner = [
                (-0.56, 0.030, w),
                (0.34, 0.030, w),
                (0.50, 0.055, w),
                (0.585, 0.15, w),
                (0.585, 0.29, w),
                (0.53, 0.345, w),
            ]
            line = room.rounded([Vector(p) for p in runner], 0.10, False, 5)
            room.tube(line, 0.019, m.slat, sides=8)
            room.tube([p - Vector((0, 0.017, 0)) for p in line[:-7]], 0.010, m.iron, sides=6)
            room.tube([(-0.55, 0.325, w), (0.54, 0.325, w)], 0.017, m.slat, sides=8)
            for px in (-0.42, 0.0, 0.36):
                room.tube([(px - 0.03, 0.045, w), (px, 0.32, w)], 0.013, m.slat, sides=7)
                for up in (0.06, 0.31):
                    room.lathe(
                        [(0.018, 0), (0.018, 0.022)], (px - 0.03 + 0.11 * (up - 0.045), up - 0.01, w), m.rope, sides=8
                    )
        for px in (-0.42, 0.0, 0.36):
            room.tube([(px, 0.318, -0.255), (px, 0.318, 0.255)], 0.014, m.slat, sides=7)
        for k in range(6):
            room.box(1.12, 0.014, 0.075, (-0.01, 0.337, -0.228 + 0.0912 * k), m.slat, bevel=0.003)
        room.tube([(0.53, 0.345, -0.27), (0.53, 0.345, 0.27)], 0.017, m.slat, sides=8)
        room.tube(
            [(0.56, 0.10, -0.25), (0.62, 0.045, -0.12), (0.61, 0.03, 0.10), (0.50, 0.025, 0.20), (0.40, 0.02, 0.33)],
            0.008,
            m.rope,
            bend=0.08,
            sides=6,
        )
        hide(room)
        blanket(room)
        for side in (-1, 1):
            wreath(
                room,
                [(-0.50, 0.045, side * 0.275), (0.30, 0.045, side * 0.275)],
                0.05,
                0.03,
                m.snow,
                seed=3 + side,
                uneven=0.8,
            )
    flask(room, m)


def hide(room):
    """The hide lies along the sled, thick and a little crooked, and its legs hang down over the side where one sits.
    Its coat is a picture on it, and only at its edge single hairs stand out."""
    w, d = 0.98, 0.74
    seat, bend = 0.258, 0.05

    def skin(u, v, lift=0.0):
        """Its surface, from -1 to 1 along it and across, and beyond that where its hair would go on."""
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        # Drawn in at the waist and out at the four legs and the neck.
        legs = np.exp(-(((np.abs(u) - 0.80) / 0.17) ** 2))
        deep = d / 2 * (0.84 + 0.30 * legs + 0.09 * rough(u, 0 * v + np.sign(v), 0.5, 84, 3) + 0.06 * (v > 0))
        long = w / 2 * (0.93 + 0.10 * np.exp(-((v / 0.4) ** 2)) + 0.05 * rough(v, 0 * u + np.sign(u), 0.5, 88, 3))
        x, way = u * long, v * deep
        # Beyond the edge of the seat it bends over, and hangs.
        over = np.maximum(np.abs(way) - seat, 0)
        lean = np.clip(over / bend, 0, 1.42)
        rest = np.maximum(over - 1.42 * bend, 0)
        out = np.minimum(np.abs(way), seat) + bend * np.sin(lean) + rest * math.cos(1.42)
        down = bend * (1 - np.cos(lean)) + rest * math.sin(1.42)
        rim = np.maximum(np.abs(u), np.abs(v))
        thick = 0.012 + (0.070 + 0.012 * rough(u, v, 0.4, 91, 3)) * ramp(rim, 1.0, 0.66) * (1 - 0.55 * lean / 1.42)
        thick = thick + lift + 0.007 * rough(u, v, 0.22, 93, 3) * ramp(rim, 1.0, 0.8)
        out = out + thick * np.sin(lean) + 0.016 * np.sin(13 * x + 1.5 * np.sign(way)) * ramp(over, 0.01, 0.10)
        y = 0.353 - down + thick * np.cos(lean) - 0.55 * long * np.maximum(np.abs(u) - 1, 0)
        # Whoever sat there last left a hollow.
        y = y - 0.014 * np.exp(-(((u - 0.05) / 0.35) ** 2 + ((v - 0.15) / 0.5) ** 2))
        return np.stack([x, y, np.sign(way) * out], -1)

    def outward(u, v, step=0.02):
        """Which way it looks there."""
        ahead, aside = skin(u + step, v) - skin(u - step, v), skin(u, v + step) - skin(u, v - step)
        way = np.cross(aside, ahead)
        return way / np.linalg.norm(way, axis=-1, keepdims=True)

    us, vs = np.linspace(-1, 1, 25), np.linspace(-1, 1, 23)
    points, away = skin(*np.meshgrid(us, vs)), outward(*np.meshgrid(us, vs))
    # The rim turns under, so that it looks as thick as it is.
    away = np.pad(away, ((1, 1), (1, 1), (0, 0)), 'edge')
    points = np.concatenate([points[:1], points, points[-1:]], 0)
    points = np.concatenate([points[:, :1], points, points[:, -1:]], 1)
    for part, inner in (
        (np.s_[0, :], np.s_[2, :]),
        (np.s_[-1, :], np.s_[-3, :]),
        (np.s_[:, 0], np.s_[:, 2]),
        (np.s_[:, -1], np.s_[:, -3]),
    ):
        points[part] = points[part] + 0.35 * (points[inner] - points[part]) - 0.014 * away[part]
    rows, cols = points.shape[:2]
    index = np.arange(rows * cols).reshape(rows, cols)
    quads = np.stack([index[:-1, :-1], index[1:, :-1], index[1:, 1:], index[:-1, 1:]], -1).reshape(-1, 4)
    coat, single = fur(room, w, 0.47), fur(room, w, 0.47, thin=True)
    room.add(woven(points.reshape(-1, 3), quads), (0, 0, 0), coat, detail=2.6)

    pick = np.random.default_rng(5)

    def hair(u, v, way, long, lift):
        """One row of thin points. `u` and `v` are where their roots begin and end, one more than there are points, and
        `way` is where they go from there, in metres along and across."""
        n = len(u) - 1
        flow = np.stack(way) * long
        du, dv = flow[0] / (w / 2), flow[1] / (d / 2)
        grown = pick.uniform(0.62, 1.28, n)
        mid = lambda a: (a[1:] + a[:-1]) / 2
        aside = pick.uniform(-0.5, 0.5, n) * np.diff(u) + mid(du) * (grown - 1), pick.uniform(-0.5, 0.5, n) * np.diff(v)
        tips = skin(mid(u + du) + aside[0], mid(v + dv) + aside[1] + mid(dv) * (grown - 1), lift)
        points = np.concatenate([skin(u, v, 0.001), tips])
        faces = np.array([(i, i + 1, n + 1 + i) for i in range(n)])
        a, b, c = (points[faces[:, k]] for k in range(3))
        wrong = (np.cross(b - a, c - a) * outward(mid(u), mid(v))).sum(-1) < 0
        faces[wrong] = faces[wrong][:, ::-1]
        room.add(room.mesh([tuple(p) for p in points], faces.tolist()), (0, 0, 0), single, smooth=80, detail=2.2)

    def row(start, n, uneven=0.020):
        """Where the roots of a row lie: along it, and how far across."""
        ragged = 0.3 * 1.96 / n
        return np.linspace(-0.98, 0.98, n + 1) + pick.uniform(-ragged, ragged, n + 1), start + pick.uniform(
            -uneven, uneven, n + 1
        )

    # Its edge has no line of its own: finer and finer hair hangs out over it.
    for side in (-1, 1):
        for start, n, long in ((0.925, 100, 0.048), (0.96, 116, 0.044), (0.985, 130, 0.036)):
            u, v = row(start, n if side > 0 else n // 2)
            hair(u, side * v, (pick.uniform(-0.25, 0.35, len(u)), 0 * v + side), long, 0.003)
    for end in (-1, 1):
        for start, n, long in ((0.950, 120, 0.038), (0.985, 136, 0.029)):
            v, u = row(start, n)
            hair(end * u, v, (0 * v + end, 0.5 * v + pick.uniform(-0.2, 0.2, len(v))), long, 0.003)


def blanket(room):
    """A long one, folded in three like a letter, on the end of the sled that the opening view sees best."""
    wool, pick = knitted(room), random.Random(7)
    thick, gap, w = 0.0145, 0.032, 0.262
    low, middle, top = 0.016, 0.016 + gap, 0.016 + 2 * gap

    def nose(x, y, r, side, a, b, n):
        """The round of a fold, or of an edge, from `a` to `b` degrees up."""
        return [(x + side * r * cos(t), y + r * sin(t), side) for t in spread(a, b, n)]

    # Going round it as one sees it from its end: on one side the last fold and an edge below it, on the other an edge
    # and the first fold below that.
    big = gap / 2 + thick
    outline = [
        *nose(w / 2 - thick - 0.004, low, thick, 1, -80, 62, 4),
        *nose(w / 2 - big + 0.004, (middle + top) / 2, big, 1, -64, 84, 6),
        *((w / 2 * u, top + thick, 0) for u in (0.45, 0.15, -0.15, -0.45)),
        *nose(-w / 2 + thick + 0.006, top, thick, -1, 80, -62, 4),
        *nose(-w / 2 + big - 0.002, (low + middle) / 2, big, -1, 64, -80, 5),
    ]
    n, half = len(outline), 0.214
    middle_of = (sum(x for x, *_ in outline) / n, sum(y for _, y, _ in outline) / n)
    # At its ends every layer is round, too.
    ends = ((1.0, 0.0), (1.022, 0.004), (1.034, 0.011))
    stations = [(-v, inset) for v, inset in reversed(ends)] + [(v, 0) for v in spread(-0.84, 0.84, 7)] + list(ends)
    points = []
    for v, inset in stations:
        for x, y, side in outline:
            soft = float(ripple(np.array([5.1 * v + 9 * side]), np.array([y * 31 + 3.3]))[0])
            dent = float(ripple(np.array([v * 2.3 + 4.4]), np.array([x * 11 + 8.1]))[0])
            up = y - 0.006 * v * v * (y / top) - (0.011 * (0.5 + dent) if y > top else 0)
            x = x * (1 + 0.020 * math.sin(3 * v + 1)) + 0.010 * soft * abs(side)
            toward = Vector((middle_of[0] - x, middle_of[1] - y)).normalized() * inset
            points.append((x + toward.x, max(0.001, up + toward.y), v * half))
    faces = [
        (r * n + k, r * n + (k + 1) % n, (r + 1) * n + (k + 1) % n, (r + 1) * n + k)
        for r in range(len(stations) - 1)
        for k in range(n)
    ]
    faces += [tuple(range(n - 1, -1, -1)), tuple(range((len(stations) - 1) * n, len(stations) * n))]
    with leaning(room, (-0.40, 0.450, 0.02), turn=7):
        room.add(room.outward(room.mesh(points, faces)), (0, 0, 0), wool, smooth=55, detail=2.4)
        # The threads of the warp hang out at both ends, a few to a bunch, and no two alike. One end nobody sees well.
        for side in (-1, 1):
            strands = [], []
            for y in (low, middle, top) if side > 0 else (low, top):
                x = -w / 2 + 0.010
                while x < w / 2 - 0.008:
                    foot, lean = Vector((x, y - 0.002, side * half * 1.020)), pick.uniform(-0.007, 0.007)
                    long = pick.uniform(0.033, 0.045)
                    for k in range(5 if side > 0 else 2):
                        start = foot + Vector((pick.uniform(-0.0035, 0.0035), pick.uniform(-0.003, 0.005), 0))
                        way = Vector(
                            (
                                lean + pick.uniform(-0.003, 0.003),
                                -long * pick.uniform(0.7, 1.05),
                                side * pick.uniform(0.010, 0.018),
                            )
                        )
                        strands[k % 2].append((start, start + way, pick.uniform(0.0012, 0.0019)))
                    x += pick.uniform(0.0075, 0.0120)
            for places, tone, color in zip(strands, ('light', 'dark'), ('#efe4cf', '#b9ab93')):
                facing = Vector((0, 0.35, side))
                tufts(
                    room, places, alike(room, f'{tone} fringe {side}', color, 0.95), (0.05, 0.03, side * 0.234), facing,
                    lambda foot: facing, leaf=0.006,
                )


def flask(room, m):
    """The thermos and the mugs, on a trodden spot between the sled and the edge."""
    with leaning(room, (2.40, 0.015, -0.93), turn=20):
        room.lathe(
            [(0.040, 0), (0.042, 0.004), (0.042, 0.185), (0.036, 0.200), (0.034, 0.212)], (0, 0, 0), m.flask, sides=12
        )
        room.lathe([(0.043, 0), (0.043, 0.012)], (0, 0.0, 0), m.steel, sides=12)
        room.lathe([(0.0365, 0), (0.0365, 0.010)], (0, 0.200, 0), m.steel, sides=12)
        room.lathe([(0.035, 0), (0.034, 0.052), (0.030, 0.058), (0, 0.058)], (0, 0.210, 0), m.steel, sides=12)
        room.tube(
            [(0.041, 0.165, 0), (0.075, 0.155, 0), (0.075, 0.055, 0), (0.041, 0.045, 0)],
            0.006,
            m.black,
            bend=0.025,
            sides=6,
        )
    for x, z, turn in ((2.26, -1.02, 200), (2.44, -1.10, 90)):
        mug(room, m, (x, 0.012, z), turn)


def mug(room, m, at, turn):
    with room.at(at, turn):
        room.lathe(
            [(0.034, 0), (0.038, 0.004), (0.039, 0.078), (0.036, 0.078), (0.034, 0.058), (0, 0.056)],
            (0, 0, 0),
            m.enamel,
            sides=11,
        )
        room.ring(0.0378, 0.0022, (0, 0.078, 0), m.blue, sides=11, thick=4)
        room.lathe([(0.0345, 0), (0, 0.0005)], (0, 0.060, 0), room.paint('#3b2417', 0.12), sides=12)
        room.tube(
            [(0.038, 0.066, 0), (0.066, 0.060, 0), (0.064, 0.026, 0), (0.037, 0.018, 0)],
            0.0042,
            m.enamel,
            bend=0.018,
            sides=5,
        )


CRATE = (-2.12, 0.4)


def crate(room, m):
    """An old fish crate that serves as a table for three of the lanterns."""
    x, z = CRATE
    with room.at((x, 0, z), 3):
        w, d, h, pick, nails = 0.56, 0.56, 0.40, random.Random(2), []
        for sx in (-1, 1):
            for sz in (-1, 1):
                room.box(0.045, h - 0.012, 0.045, (sx * (w / 2 - 0.035), 0.004, sz * (d / 2 - 0.035)), m.post)
        for k in range(4):
            y = 0.012 + 0.098 * k
            for s in (-1, 1):
                room.box(
                    w,
                    0.082,
                    0.016,
                    (0, y + pick.uniform(-0.003, 0.003), s * (d / 2 - 0.006)),
                    m.slat,
                    bevel=0.003,
                    roll=pick.uniform(-0.5, 0.5),
                )
                room.box(
                    0.016,
                    0.082,
                    d - 0.03,
                    (s * (w / 2 - 0.006), y + pick.uniform(-0.003, 0.003), 0),
                    m.slat,
                    bevel=0.003,
                )
                for e in (-1, 1):
                    for up in (0.022, 0.060):
                        nails.append((e * (w / 2 - 0.035), y + up, s * (d / 2 + 0.0035)))
        points = [(x + 0.0045 * cos(60 * k), y + 0.0045 * sin(60 * k), z) for x, y, z in nails for k in range(6)]
        heads = [tuple(range(6 * i, 6 * i + 6))[:: 1 if nail[2] > 0 else -1] for i, nail in enumerate(nails)]
        room.add(room.mesh(points, heads), (0, 0, 0), m.iron)
        for k in range(5):
            room.box(
                0.104, 0.016, d + 0.02, (-0.226 + 0.113 * k, h, 0), m.slat, bevel=0.003, turn=pick.uniform(-0.6, 0.6)
            )
        # Handles of rope at both ends.
        for s in (-1, 1):
            room.tube(
                [
                    (-0.09, 0.315, s * (d / 2 + 0.002)),
                    (-0.075, 0.27, s * (d / 2 + 0.03)),
                    (0.075, 0.27, s * (d / 2 + 0.03)),
                    (0.09, 0.315, s * (d / 2 + 0.002)),
                ],
                0.009,
                m.rope,
                bend=0.05,
                sides=6,
            )
        for cx, cz, r, k in (
            (-0.17, 0.02, 0.10, 1), (0.02, -0.21, 0.07, 2), (0.20, 0.20, 0.085, 3), (0.13, 0.05, 0.05, 4)
        ):
            pillow(room, circle(r, 12, (cx, cz)), h + 0.014, 0.022, m.snow, seed=k, uneven=0.5, step=0.035)
    # A twig of fir with its cones lies between them.
    twig(room, m, (x + 0.16, 0.43, z - 0.03), 70, 0.24)


def twig(room, m, at, turn, long, count=70):
    """A sprig of fir that somebody broke off."""
    pick, places = random.Random(turn), []
    with room.at(at, turn):
        room.tube([(0, 0, 0), (long * 0.5, 0.012, 0.01), (long, 0.004, 0.0)], 0.003, m.post, sides=5)
        for _ in range(count):
            t = pick.uniform(0.08, 1)
            side = pick.choice((-1, 1))
            foot = Vector((long * t, 0.012 * math.sin(math.pi * t), 0))
            way = Vector((0.75, pick.uniform(-0.1, 0.5), side)).normalized() * pick.uniform(0.028, 0.045)
            places.append((foot, foot + way, 0.003))
        tufts(room, places, alike(room, 'sprig', '#3a6b47', 0.8), (long * 0.5, 0.017, 0.012), (0, 1, 0.3), sides=3)


def lantern(room, m, at, h, seed, n=18):
    """Water frozen in a bucket, its middle poured out, with a candle in it."""
    pick = random.Random(seed)
    x, y, z = at
    r = 0.36 * h + 0.022
    wall = 0.17 * r + 0.006

    def rings(rows, mat, detail=1.35, middle=None):
        points = []
        for wide, up, uneven in rows:
            for k in range(n):
                a = 360 * k / n
                shift = 1 + uneven * float(
                    ripple(np.array([2.2 * sin(a) + seed * 3.1]), np.array([2.2 * cos(a) + up * 6]))[0]
                )
                points.append(
                    (
                        wide * shift * sin(a),
                        up * (
                            1
                            + 0.35 * uneven * float(
                                ripple(np.array([3 * sin(a) + seed]), np.array([3 * cos(a) - seed]))[0]
                            )
                        ),
                        wide * shift * cos(a),
                    )
                )
        faces = [
            (row * n + k, row * n + (k + 1) % n, (row + 1) * n + (k + 1) % n, (row + 1) * n + k)
            for row in range(len(rows) - 1)
            for k in range(n)
        ]
        if middle:
            points.append((0, middle, 0))
            faces += [(len(points) - 1 - n + k, len(points) - 1 - n + (k + 1) % n, len(points) - 1) for k in range(n)]
        return room.add(room.mesh(points, faces), (x, y, z), mat, turn=pick.uniform(0, 360), smooth=60, detail=detail)

    rings(
        (
            (0.81 * r, 0.0, 0.03),
            (0.93 * r, 0.45 * h, 0.07),
            (1.0 * r, 0.95 * h, 0.09),
        ),
        m.wall,
    )
    rings(
        (
            (1.0 * r, 0.95 * h, 0.09),
            (0.97 * r, 1.0 * h, 0.10),
            (r - wall, 1.0 * h, 0.10),
            (r - 1.25 * wall, 0.95 * h, 0.09),
        ),
        m.ice,
    )
    rings(
        (
            (r - 1.25 * wall, 0.95 * h, 0.09),
            (0.72 * r - wall, 0.20 * h, 0.05),
        ),
        m.inside,
        1,
        0.17 * h,
    )
    candle = [(0.023, 0.17 * h), (0.023, 0.34 * h), (0.020, 0.355 * h), (0.0, 0.35 * h)]
    room.lathe(candle, (x, y, z), m.wax, sides=n // 2)
    room.lathe(
        [(0.0, 0.0), (0.0065, 0.008), (0.0072, 0.016), (0.0045, 0.030), (0.0, 0.046)],
        (x, y + 0.36 * h, z),
        m.flame,
        sides=n // 2,
    )
    room.lamp((x, y + 0.46 * h, z), 2.1 * (h / 0.24) ** 2, '#ff9d4d', 0.028)


def shovel(room, m):
    """It stands in the snow beside the crate, where whoever swept the jetty left it."""
    foot, top = Vector((-2.585, 0.015, 0.93)), Vector((-2.50, 1.30, 0.80))
    way = (top - foot).normalized()
    face = Vector((0.9, 0, 0.45))
    face = (face - way * face.dot(way)).normalized()
    side = way.cross(face)
    spot = lambda x, y, z=0.0: foot + side * x + way * y + face * z
    room.tube([spot(0, 0.30, -0.012), spot(0, 1.27)], 0.0155, m.ash, sides=8)
    room.tube([spot(-0.055, 1.30), spot(0.055, 1.30)], 0.0135, m.ash, sides=8)
    for s in (-1, 1):
        room.tube([spot(0, 1.20), spot(s * 0.050, 1.30)], 0.007, m.ash, sides=6)
    # The blade: a sheet of tin, hollow toward the front, with a rolled upper edge.
    n, rows = 9, 7
    hollow = lambda u, y: 0.050 * u * u + 0.060 * max(0, (y - 0.22) / 0.18) ** 2
    front = [spot(0.175 * u, y, hollow(u, y)) for y in spread(0, 0.40, rows - 1) for u in spread(-1, 1, n - 1)]
    faces = [
        (r * n + k, r * n + k + 1, (r + 1) * n + k + 1, (r + 1) * n + k) for r in range(rows - 1) for k in range(n - 1)
    ]
    back = [p - face * 0.006 for p in front]
    faces += [tuple(rows * n + v for v in reversed(corners)) for corners in faces]
    mesh = room.mesh(front + back, faces)
    if mesh.polygons[0].normal.dot(face) < 0:
        mesh.flip_normals()
    room.add(mesh, (0, 0, 0), m.tin, smooth=50)
    room.tube([spot(0.178 * u, 0.402, hollow(u, 0.40) - 0.003) for u in spread(-1, 1, 8)], 0.006, m.tin, sides=6)
    room.tube([spot(0, 0.20, -0.026), spot(0, 0.44, -0.018)], 0.021, m.iron, sides=8)
    pillow(
        room,
        [(-2.60 + 0.12 * sin(a), 0.93 + 0.22 * cos(a)) for a in range(0, 360, 26)],
        0.05,
        0.13,
        m.snow,
        seed=4,
        uneven=0.3,
        step=0.05,
    )


# --- on the ice ------------------------------------------------------------------------------------------------------

BOAT = ((-3.92, -2.45), 172)


def boat(room, m):
    """A rowing boat that nobody took ashore in time. The ice holds it, and it is full of snow."""
    long, wide, deep = 3.05, 1.24, 0.46

    def half(s):
        """How wide it is at `s`, from the stern at 0 to the stem at 1."""
        return wide / 2 * (0.76 + 0.24 * sin(min(1, s / 0.45) * 90)) * (
            1 if s < 0.45 else max(0.0, 1 - ((s - 0.45) / 0.55) ** 2.3)
        )

    rail = lambda s: deep + 0.05 * (1 - s) ** 2 + 0.17 * s ** 2.4
    keel = lambda s: 0.02 + 0.26 * max(0, (s - 0.70) / 0.30) ** 2.5
    out = lambda u: min(1.0, 0.22 + 0.78 * (u ** 0.62)) if u > 0 else 0.0

    def skin(s, u, off=0.0):
        """`u` goes from the keel at 0 up to the rail at 1."""
        return Vector(
            (
                half(s) * out(u) + off * (1 if half(s) > 0.02 else 0),
                keel(s) + (rail(s) - keel(s)) * u ** 1.25,
                long * (s - 0.5),
            )
        )

    (x, z), turn = BOAT
    stations = spread(0, 1, 13)
    with leaning(room, (x, ICE - 0.20, z), turn=turn, tilt=-1.5, roll=5):
        laps = spread(0.12, 1, 5)
        for side in (-1, 1):
            flip = lambda p: Vector((side * p.x, p.y, p.z))
            points, faces = [], []
            for low, high in zip(laps, laps[1:]):
                first = len(points)
                for s in stations:
                    # Each plank laps over the one below it.
                    points += [flip(skin(s, low, 0.004)), flip(skin(s, low, 0.018)), flip(skin(s, high, 0.006))]
                for i in range(len(stations) - 1):
                    a = first + 3 * i
                    faces += [(a, a + 1, a + 4, a + 3), (a + 1, a + 2, a + 5, a + 4)]
            mesh = room.mesh(points, [face if side < 0 else face[::-1] for face in faces])
            if sum(side * face.normal.x * face.area for face in mesh.polygons) < 0:
                mesh.flip_normals()
            room.add(mesh, (0, 0, 0), m.red, smooth=25, detail=0.6)
            points = [flip(skin(s, u, -0.012)) for s in stations for u in (0.45, 0.75, 1.0)]
            faces = [
                (3 * i + k, 3 * i + k + 1, 3 * i + k + 4, 3 * i + k + 3)
                for i in range(len(stations) - 1)
                for k in range(2)
            ]
            mesh = room.mesh(points, faces)
            if sum(side * face.normal.x * face.area for face in mesh.polygons) > 0:
                mesh.flip_normals()
            room.add(mesh, (0, 0, 0), m.slat, smooth=40, detail=0.5)
            top = [flip(skin(s, 1.0)) + Vector((0, 0.008, 0)) for s in stations]
            room.tube(top, 0.022, m.slat, sides=6, detail=0.6)
            wreath(
                room,
                [p + Vector((0, 0.012, 0)) for p in top[1:-1]],
                0.085,
                0.065,
                m.snow,
                seed=5 + side,
                step=0.12,
                uneven=0.55,
                detail=0.6,
            )
            for s in spread(0.12, 0.88, 8):
                a, b = flip(skin(s, 0.5, -0.02)), flip(skin(s, 0.99, -0.02))
                room.tube([a, b], 0.012, m.slat, sides=5, detail=0.4)
        # The stern board, the stem, and the benches.
        edge = [skin(0, u) for u in (0.12, 0.3, 0.55, 0.8, 1.0)]
        board = [*edge, *(Vector((-p.x, p.y, p.z)) for p in reversed(edge))]
        n = len(board)
        points = [p + Vector((0, 0, off)) for off in (-0.022, 0.012) for p in board]
        faces = [
            tuple(range(n)),
            tuple(range(2 * n - 1, n - 1, -1)),
            *((k, n + k, n + (k + 1) % n, (k + 1) % n) for k in range(n)),
        ]
        room.add(room.outward(room.mesh(points, faces)), (0, 0, 0), m.red, detail=0.6)
        wreath(
            room,
            [(-half(0) * 0.95, rail(0) + 0.01, -long / 2), (half(0) * 0.95, rail(0) + 0.01, -long / 2)],
            0.10,
            0.085,
            m.snow,
            seed=9,
            step=0.1,
            detail=0.6,
        )
        bar(
            room,
            skin(0.985, 0.15) * 1.0,
            Vector((0, rail(1) + 0.07, long / 2 + 0.015)),
            0.05,
            0.06,
            m.slat,
            up=(1, 0, 0),
            detail=0.6,
        )
        for s in (0.16, 0.46, 0.74):
            w, y, mid = half(s) * 0.97, rail(s) - 0.13, long * (s - 0.5)
            room.box(2 * w, 0.026, 0.19, (0, y, mid), m.slat, bevel=0.004, detail=0.6)
            w *= 0.94
            pillow(
                room,
                [(-w, mid - 0.085), (w, mid - 0.085), (w, mid + 0.085), (-w, mid + 0.085)],
                y + 0.025,
                0.12,
                m.snow,
                seed=int(40 * s),
                step=0.10,
                lap=0.012,
                uneven=0.2,
                detail=0.6,
            )
        # The snow in it.
        rows, cols, points = 19, 9, []
        for i in range(rows):
            s = 0.02 + 0.93 * i / (rows - 1)
            for k in range(cols):
                u = k / (cols - 1) * 2 - 1
                across = u * half(s) * 0.93
                heap = 0.12 * (1 - u * u) + 0.07 * float(
                    rough(np.array([across]), np.array([s * long]), 0.7, 91, 3)[0]
                ) + 0.05 * abs(u) ** 4
                points.append((across, rail(s) - 0.24 + heap, long * (s - 0.5)))
        faces = [
            (i * cols + k, i * cols + k + 1, (i + 1) * cols + k + 1, (i + 1) * cols + k)
            for i in range(rows - 1)
            for k in range(cols - 1)
        ]
        room.add(upward(room.mesh(points, faces)), (0, 0, 0), m.snow, smooth=70, detail=0.55)
        # An oar lies across the benches.
        a, b = Vector((-0.30, rail(0.3) + 0.015, -1.35)), Vector((0.26, rail(0.7) + 0.02, 0.95))
        room.tube([a, b], 0.021, m.ash, sides=7, detail=0.6)
        with along(room, b, b - a):
            room.box(0.125, 0.52, 0.016, (0, 0, 0), m.ash, bevel=0.006, detail=0.6)
        wreath(
            room,
            [a.lerp(b, 0.1) + Vector((0, 0.012, 0)), a.lerp(b, 0.97) + Vector((0, 0.012, 0))],
            0.045,
            0.036,
            m.snow,
            seed=14,
            step=0.09,
            uneven=0.8,
            detail=0.6,
        )
    # The wind has laid snow against it, up to where the ice holds it.
    with room.at((x, ICE, z), turn):
        line = lambda s: max(0.0, half(s) * out(max(0, (0.24 - keel(s)) / (rail(s) - keel(s))) ** 0.8) - 0.03)
        ways = spread(0.0, 0.99, 28)
        loop = [(line(s) - 0.012, long * (s - 0.5)) for s in ways] + [
            (-line(s) - 0.012, long * (s - 0.5)) for s in reversed(ways)
        ]
        loop += [(line(0) * u - 0.012, -long / 2) for u in (-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75)]
        snowdrift(room, m, loop, 0.38, 0.19, 3, rows=6, wind=(-0.7, -0.5), soft=0.02)
    # Its painter runs to the pile at the corner of the jetty, stiff with frost.
    line = sagging((-3.68, 0.13, -3.92), (-DECK - 0.12, 0.10, END + 0.12), 0.16, 16)
    room.tube(line, 0.012, m.rope, sides=6)
    wreath(room, [p + Vector((0, 0.006, 0)) for p in line[1:-1]], 0.034, 0.028, m.snow, seed=3, step=0.07)
    drops, places = random.Random(4), []
    for p, q in zip(line[1:-2], line[2:-1]):
        for t in (0.2, 0.55, 0.85):
            spot = p.lerp(q, t)
            places.append((spot, spot - Vector((0, drops.uniform(0.02, 0.10), 0)), 0.005))
    tufts(
        room,
        places,
        alike(room, 'icicle ahead', '#c3dcf0', 0.3),
        line[8] - Vector((0, 0.01, 0)),
        (0.5, 0.2, 1),
        sides=3,
    )


def skis(room, m):
    """A pair of old skis and their poles, stuck upright in the drift beside the jetty."""
    for k, (x, z, turn, tilt, roll) in enumerate(((3.03, -1.55, 24, -3, -5), (3.17, -1.50, 14, 1, 3.5))):
        with leaning(room, (x, ICE - 0.06, z), turn=turn, tilt=tilt, roll=roll):
            rows, points = 17, []
            for i in range(rows):
                y = 1.95 * i / (rows - 1)
                tip = max(0, (y - 1.62) / 0.33)
                w = 0.040 * (1 + 0.12 * tip) * (
                    1 if tip < 0.55 else math.sqrt(max(0.02, 1 - ((tip - 0.55) / 0.45) ** 2))
                )
                front = 0.004 + 0.17 * tip ** 2 + 0.012 * sin(180 * min(1, y / 1.6))
                points += [(-w, y, front), (w, y, front), (w, y, front - 0.012), (-w, y, front - 0.012)]
            side = lambda i: [
                (4 * i + j, 4 * i + (j + 1) % 4, 4 * i + 4 + (j + 1) % 4, 4 * i + 4 + j) for j in range(4)
            ]
            for mat, first, last in ((m.ash, 0, 13), (m.red, 13, rows - 1)):
                part = [face for i in range(first, last) for face in side(i)]
                part += [
                    (4 * first, 4 * first + 3, 4 * first + 2, 4 * first + 1), tuple(4 * last + j for j in range(4))
                ]
                used = sorted({v for face in part for v in face})
                mesh = room.mesh([points[v] for v in used], [tuple(used.index(v) for v in face) for face in part])
                room.add(room.outward(mesh), (0, 0, 0), mat, smooth=40, detail=0.8)
            room.box(0.084, 0.012, 0.016, (0, 1.485, 0.0), m.enamel)
            room.box(0.086, 0.10, 0.030, (0, 0.86, 0.020), m.leather, bevel=0.006)
            room.tube(
                [(-0.04, 0.90, 0.03), (-0.03, 0.88, 0.075), (0.03, 0.88, 0.075), (0.04, 0.90, 0.03)],
                0.008,
                m.leather,
                bend=0.02,
                sides=6,
            )
            wreath(room, [(-0.034, 0.965, 0.030), (0.034, 0.965, 0.030)], 0.03, 0.03, m.snow, seed=k, step=0.02)
    for x, z, tilt, roll in ((3.38, -1.38, 6, -7), (3.44, -1.74, -7, 4)):
        with leaning(room, (x, ICE - 0.05, z), tilt=tilt, roll=roll):
            room.tube([(0, 0, 0), (0, 1.36, 0)], 0.0095, m.ash, sides=6)
            room.cylinder(0.016, 0.12, (0, 1.24, 0), m.leather, sides=8)
            room.tube(
                [(0, 1.35, 0), (0.06, 1.30, 0), (0.05, 1.20, 0), (0.0, 1.26, 0)], 0.005, m.leather, bend=0.03, sides=5
            )
            room.ring(0.060, 0.006, (0, 0.24, 0), m.ash, sides=14, thick=5)
            for a in (0, 90):
                room.tube(
                    [(0.060 * cos(a), 0.24, 0.060 * sin(a)), (-0.060 * cos(a), 0.24, -0.060 * sin(a))],
                    0.003,
                    m.leather,
                    sides=4,
                )
    with room.at((3.20, ICE, -1.52), 15):
        snowdrift(
            room,
            m,
            [(0.12 * sin(a) + 0.02, 0.19 * cos(a)) for a in range(0, 360, 8)],
            0.42,
            0.24,
            7,
            fill=True,
            soft=0.015,
        )


def reeds(room, at, count, seed, reach=0.6, tall=0.95):
    """Dry reeds that stand in the ice, white with rime on the side the wind came from."""
    pick, stalks, heads, leaves = random.Random(seed), [], [], []
    for _ in range(count):
        a, r = pick.uniform(0, 360), reach * math.sqrt(pick.random())
        foot = Vector((at[0] + r * sin(a), ICE - 0.05, at[1] + 0.7 * r * cos(a)))
        lean = Vector((pick.gauss(0.12, 0.10), 1, pick.gauss(0, 0.10))).normalized()
        long = tall * pick.uniform(0.55, 1.1)
        if pick.random() < 0.16:
            # Broken by the wind.
            knee = foot + lean * long * 0.5
            stalks += [
                (foot, knee, 0.007),
                (
                    knee,
                    knee + Vector(
                        (pick.uniform(-1, 1), pick.uniform(-0.7, 0.1), pick.uniform(-1, 1))
                    ).normalized() * long * 0.4,
                    0.006,
                ),
            ]
            continue
        top = foot + lean * long
        # It ends in a point, so it goes on beyond the plume: what carries one is as thick as a pencil.
        stalks.append((foot, foot + lean * long * 1.3, 0.0075))
        if pick.random() < 0.65:
            # The plume is a brush of strands that the wind has combed to the lee side.
            for strand in range(5):
                start = top + lean * (0.030 * strand - 0.13)
                comb = Vector((pick.uniform(0.030, 0.060), pick.uniform(0.045, 0.085), pick.uniform(-0.02, 0.02)))
                heads.append((start, start + comb, 0.0075))
        for _ in range(2):
            t = pick.uniform(0.25, 0.75)
            side = Vector((pick.uniform(-1, 1), pick.uniform(0.1, 0.9), pick.uniform(-1, 1))).normalized()
            leaves.append((foot.lerp(top, t), foot.lerp(top, t) + side * pick.uniform(0.15, 0.32), 0.0075))
    middle = Vector((at[0], ICE + 0.5, at[1]))
    for k, (places, key, color) in enumerate(
        ((stalks, 'stalk', '#a9a08c'), (leaves, 'leaf', '#c0c8cb'), (heads, 'plume', '#dfebf3'))
    ):
        tufts(room, places, alike(room, key, color), middle + Vector((0.03 * k, 0, 0)), (-0.3, 0.6, 0.8), (0, 1.6, 0))


def boulder(room, m, at, size, seed):
    """A stone in the ice under a cap of snow: `size` is how wide, how high above the ice, and how deep it is."""
    pick, n = random.Random(seed), 20
    cuts = [
        (Vector((pick.gauss(0, 1), pick.uniform(-0.1, 0.8), pick.gauss(0, 1))).normalized(), pick.uniform(0.66, 0.92))
        for _ in range(9)
    ]

    def skin(a, down, off=0.0):
        """The stone's surface along `a` round it and `down` from straight up, and with `off` some way above that."""
        way = Vector((sin(down) * sin(a), cos(down), sin(down) * cos(a)))
        far = 1 + 0.30 * float(ripple(np.array([2.1 * way.x + seed]), np.array([2.1 * way.z + 1.3 * way.y]))[0])
        for plane, off_ in cuts:
            if way.dot(plane) > 1e-3:
                far = min(far, off_ / way.dot(plane))
        return Vector((way.x * far * size[0] / 2, way.y * far * size[1], way.z * far * size[2] / 2)) + way * off

    turns = [360 * k / n for k in range(n)]
    downs = (30, 48, 62, 74, 86, 98, 112)
    ring = lambda rows, first=0: [
        (first + r * n + k, first + r * n + (k + 1) % n, first + (r + 1) * n + (k + 1) % n, first + (r + 1) * n + k)
        for r in range(rows - 1)
        for k in range(n)
    ]
    with room.at((at[0], ICE, at[1])):
        points = [skin(a, down) for down in downs for a in turns]
        room.add(room.outward(room.mesh(points, ring(len(downs)))), (0, 0, 0), m.stone, smooth=35, detail=1.2)
        # The snow lies as far down as it is not too steep for it, more on one side than on the other.
        thick = 0.04 + 0.13 * size[1]
        rim = [
            60 + 16 * math.sin(math.radians(a + 40 * seed)) + 22 * float(
                ripple(np.array([2.4 * sin(a) + seed]), np.array([2.4 * cos(a)]))[0]
            )
            for a in turns
        ]
        points = [Vector((0, 0, 0))]
        for t, lift in (
            (0.22, 1.0), (0.45, 0.94), (0.68, 0.80), (0.86, 0.60), (0.97, 0.34), (1.01, 0.08), (0.96, -0.15)
        ):
            smooth = 34 * max(0, 0.95 - t)
            near = ((0, 0), (smooth, 0), (-smooth, 0), (0, 0.6 * smooth), (0, -0.6 * smooth))
            points += [
                sum((skin(a + da, max(4, t * r + dd), lift * thick) for da, dd in near), Vector()) / 5
                for a, r in zip(turns, rim)
            ]
        points[0] = sum(points[1 : 1 + n], Vector()) / n + Vector((0, 0.01, 0))
        faces = [(0, 1 + k, 1 + (k + 1) % n) for k in range(n)] + ring(7, 1)
        room.add(upward(room.mesh(points, faces)), (0, 0, 0), m.snow, smooth=80, detail=1.1)
        snowdrift(room, m, [tuple(skin(a, 90).xz) for a in turns], 0.20 * size[0], 0.07, seed, rows=4, lee=1.0)


# --- trees -----------------------------------------------------------------------------------------------------------


def spruce(height, spread_, seed, whorls=20, steps=5, load=1.0, bare=0.07):
    """A spruce bowed down by snow, standing on its own origin: three meshes, of its needles, the snow on them, its
    trunk."""
    pick, needles, snow = random.Random(seed), ([], []), ([], [])

    def shell(into, rows):
        points, faces = into
        first = len(points)
        for left, middle, right in rows:
            points += [left, middle, right]
        for i in range(len(rows) - 1):
            a = first + 3 * i
            faces += [(a, a + 1, a + 4, a + 3), (a + 1, a + 2, a + 5, a + 4)]

    for k in range(whorls):
        up = min(max(bare, bare + (1 - bare) * (k + pick.uniform(-0.3, 0.3)) / whorls), 0.975)
        reach = height * spread_ * (1 - up) ** 0.88 * pick.uniform(0.84, 1.14) + 0.035 * height ** 0.5
        count, turn = round(10 - 5 * up), pick.uniform(0, 360)
        for i in range(count):
            a, long = turn + 360 * (i + pick.uniform(-0.25, 0.25)) / count, reach * pick.uniform(0.75, 1.12)
            out, side = Vector((sin(a), 0, cos(a))), Vector((cos(a), 0, -sin(a)))
            droop, twist = pick.uniform(0.38, 0.66) * (1.15 - 0.55 * up), pick.uniform(-0.12, 0.12)
            along_ = lambda t: out * long * t + side * long * twist * t * t + Vector(
                (0, up * height + long * (0.10 * t - droop * t * t), 0)
            )
            half = lambda t: long * 0.27 * math.sin(math.pi * (0.10 + 0.82 * t)) + 0.01
            rows = []
            for s in range(steps + 1):
                t = s / steps
                w, here = half(t) * pick.uniform(0.75, 1.3), along_(t)
                rows.append(
                    (
                        here - side * w - Vector((0, 0.62 * w, 0)),
                        here,
                        here + side * w * pick.uniform(0.8, 1.2) - Vector((0, 0.62 * w, 0)),
                    )
                )
            shell(needles, rows)
            if pick.random() > 0.93 * load + 0.04:
                continue
            rows, thick = [], load * (0.035 + 0.075 * long ** 0.7) * pick.uniform(0.6, 1.25)
            for s in range(steps + 1):
                t = 0.14 + 0.90 * s / steps
                lump = (0.25 if s in (0, steps) else pick.uniform(0.7, 1.25)) * thick
                w, here = half(min(t, 1)) * (0.86 if 0 < s < steps else 0.35), along_(t) + Vector((0, 0.008, 0))
                lip = Vector((0, 0.42 * w - 0.12 * lump, 0))
                rows.append((here - side * w - lip, here + Vector((0, lump, 0)), here + side * w - lip))
            shell(snow, rows)
    meshes = []
    for points, faces in (needles, snow):
        mesh = bpy.data.meshes.new('spruce')
        mesh.from_pydata([tuple(p) for p in points], [], faces)
        mesh.update()
        meshes.append(mesh)
    for face in meshes[1].polygons:
        face.use_smooth = True
    n, rings = 7, ((0.016, -0.03), (0.011, 0.35), (0.004, 0.9), (0.0006, 1.02))
    stem = [
        (height * r * sin(360 * k / n), height * y, height * r * cos(360 * k / n)) for r, y in rings for k in range(n)
    ]
    faces = [
        (row * n + k, row * n + (k + 1) % n, (row + 1) * n + (k + 1) % n, (row + 1) * n + k)
        for row in range(3)
        for k in range(n)
    ]
    trunk = bpy.data.meshes.new('trunk')
    trunk.from_pydata(stem, [], faces)
    trunk.update()
    return (*meshes, trunk)


# The snow on a bough: how far along the part of it that one sees, and half how wide it is there.
PAD = ((0.22, 0.25), (0.54, 0.36), (0.86, 0.26))
PLAIN_PAD = ((0.34, 0.30), (0.78, 0.30))


def laden(room):
    """The end of a bough under snow. All of them have one shape and are as long as 1 on themselves, so their own place
    on it says where the snow lies: up to the rim of `PAD`. What comes out from under it are the needles."""

    def build(n):
        shape, own = n.add('ShaderNodeNewGeometry'), n.add('ShaderNodeSeparateXYZ')
        n.link(n.where(), own, 0)
        here, aside, out = shape.outputs['Position'], n.math('ABSOLUTE', own.outputs['X']), own.outputs['Z']
        clumps, bits = grains(n, here, 7, 2, 0.5), grains(n, here, 22, 2, 0.6)
        rim, before = n.range(out, 0, PAD[0][0], 0.04, PAD[0][1]), PAD[0]
        for t, wide in (*PAD[1:], (1.0, 0.0)):
            rim = n.math('ADD', rim, n.range(out, before[0], t, 0, wide - before[1]))
            before = t, wide
        over = n.math('ADD', n.math('SUBTRACT', rim, aside), n.math('MULTIPLY', n.math('SUBTRACT', clumps, 0.5), 0.16))
        lies = n.range(over, 0.0, 0.05)
        # Whitest where it lies thickest. It takes a little of the red out of the light: the lanterns would make it
        # violet in the shade.
        white = n.blend('#97c6e5', '#e4f6ff', n.range(n.math('ADD', over, n.math('MULTIPLY', clumps, 0.3)), 0.12, 0.38))
        # The needles have caught some of the frost.
        n.color(n.mix(n.blend('#263e38', '#86a9ae', n.range(bits, 0.42, 0.66)), white, lies))
        bumped(n, n.math('MULTIPLY', clumps, 0.045), 1.0)

    return room.nodes('laden', build, '#e3eaf4', 0.8)


def within(room):
    """What shows between the boughs of a fir: twigs that run outward in the dark, with frost on some of them."""

    def build(n):
        own, spot = n.add('ShaderNodeSeparateXYZ'), n.add('ShaderNodeCombineXYZ')
        n.link(n.where(), own, 0)
        n.link(n.math('MULTIPLY', n.math('ARCTAN2', own.outputs['X'], own.outputs['Z']), 5), spot, 0)
        n.link(own.outputs['Y'], spot, 1)
        n.color(n.blend('#2a453f', '#a4c3cd', n.range(grains(n, spot.outputs[0], 2.6, 3, 0.6), 0.47, 0.70)))

    return room.nodes('within', build, '#52666f', 0.9)


def bough(room, pick, fall, bend, thick, rows=PAD):
    """The mesh of the end of a bough, as long as 1 toward +Z: a pad of snow, `thick` in its middle, that starts down by
    `fall` and hangs over more and more by `bend`. As teeth round its rim the twigs come out from under it."""
    line = lambda t: Vector((0, -fall * t - bend * t * t, t))
    away = lambda t: Vector((0, 1, fall + 2 * bend * t)).normalized()
    points = [line(0) - 0.3 * thick * away(0)]
    for t, wide in rows:
        low, lump = line(t) - away(t) * wide * pick.uniform(0.25, 0.5), thick * pick.uniform(0.75, 1.25)
        top = line(t) + away(t) * lump + Vector((pick.uniform(-0.2, 0.2) * wide, 0, 0))
        # Thick snow on a short bough would hang out over its end, and be painted as the twigs there.
        top.z = min(top.z, t + 0.5 * (1 - t))
        points += [low - Vector((wide, 0, 0)), top, low + Vector((wide, 0, 0))]
    n = len(points)
    points.append(line(1) - 0.2 * thick * away(1))
    faces = [(0, 1, 2), (0, 2, 3), (n - 3, n, n - 2), (n - 2, n, n - 1)]
    faces += [(i + k, i + k + 3, i + k + 4, i + k + 1) for i in range(1, n - 3, 3) for k in range(2)]
    # A twig from the middle of every piece of the rim, down one side, round the end and back. They follow the bough,
    # and those at its sides hang a little.
    rim = [*range(1, n, 3), n, *range(n - 1, 0, -3)]
    for a, b in zip(rim, rim[1:]):
        foot = points[a].lerp(points[b], pick.uniform(0.35, 0.75))
        side, t = max(-1, min(1, 4 * foot.x)), foot.z
        along_ = (line(t + 0.1) - line(t)).normalized()
        way = Vector((0.55 * side, -0.45 * abs(side), 0)) + along_ * (1.1 - 0.4 * abs(side)) - 0.2 * away(t)
        faces.append((a, len(points), b))
        points.append(foot + way * pick.uniform(0.12, 0.30))
    return room.mesh(points, faces)


def snowy_fir(room, m, at, height, wide, seed, whorls=24, load=1.0, fine=True, broad=1.0):
    """A fir that one can walk up to: whorls of boughs that the snow has bent down, of which only the ends are there. In
    the dark behind them a ragged cone stands in for all the twigs, from each whorl up to the next; near the top it is
    hardly more than the stem. It has no boughs on the side that nobody comes to. One that is not `fine` has simpler
    ones, and `broad` makes them wider."""
    pick, sides = random.Random(seed), 10
    ahead = math.degrees(math.atan2(-at[0], 0.5 - at[2]))
    with room.at(at):
        ups = [0.035 + 0.925 * (1 - (1 - k / (whorls - 1)) ** 1.18) for k in range(whorls)]
        points, faces, turn = [], [], pick.uniform(0, 360)
        for k, up in enumerate(ups):
            gap = (ups[min(k + 1, whorls - 1)] - ups[min(k, whorls - 2)]) * height
            reach = height * wide * (1 - up) ** 0.92 + 0.028 * height ** 0.5
            count, y = round(9.0 - 2.4 * up), up * height
            # Each whorl fills the gaps of the one under it.
            turn += 180 / count + pick.uniform(-25, 25) / count
            hidden = 0.50 - 0.44 * up
            if up < 0.93:
                first, slim = len(points), 0.92 - 0.62 * float(ramp(up, 0.25, 0.70))
                points.append(Vector((0, y + 1.3 * gap, 0)))
                for i in range(sides):
                    a, (r, low) = 360 * i / sides + 0.5 * turn, ((0.70, 0.42) if i % 2 else (0.46, 0.12))
                    points.append(Vector((r * slim * reach * sin(a), y - low * reach, r * slim * reach * cos(a))))
                faces += [(first, first + 1 + i, first + 1 + (i + 1) % sides) for i in range(sides)]
            for i in range(count):
                a, longest = turn + 360 * (i + pick.uniform(-0.22, 0.22)) / count, reach * pick.uniform(0.84, 1.2)
                lift, droop, raised = pick.uniform(-0.12, 0.14), pick.uniform(0.40, 0.62), pick.uniform(-0.3, 0.3) * gap
                # A long bough ends in fingers.
                fingers = 3 if longest > 0.8 else 2 if longest > (0.42 if fine else 0.55) else 1
                for finger in range(fingers):
                    off = finger - (fingers - 1) / 2
                    b = a + off * pick.uniform(0.75, 1.1) * 285 / count / fingers
                    long = longest * (1 - 0.13 * abs(off) * pick.uniform(0.3, 1.6)) * pick.uniform(0.93, 1.06)
                    half = broad * long * pick.uniform(0.8, 1.2) * (0.17, 0.115, 0.098)[fingers - 1]
                    bent = droop * pick.uniform(0.9, 1.15) + 0.05 * abs(off)
                    if cos(b - ahead) < -0.12:
                        continue
                    size = long * (1 - hidden)
                    thick = load * (0.016 + 0.34 * half) * pick.uniform(0.75, 1.3) / size
                    rows = PAD if fine and up < 0.6 else PLAIN_PAD
                    grown = bough(room, pick, 2 * bent * hidden - lift, bent * (1 - hidden), thick, rows)
                    out = long * hidden
                    foot = (out * sin(b), y + raised + out * (lift - bent * hidden), out * cos(b))
                    grown = room.add(grown, foot, m.laden, turn=b, smooth=180, detail=0.78)
                    grown.matrix_world = grown.matrix_world @ Matrix.Diagonal((half / PAD[1][1], size, size, 1))
        room.add(room.mesh(points, faces), (0, 0, 0), m.within, detail=0.7)
        # The shoot at the top, thick with snow.
        r, top = 0.011 * height ** 0.5, [0.90, 0.93, 0.955, 0.98, 1.0, 1.012]
        tapered(
            room, [(pick.uniform(-0.3, 0.3) * r, up * height, 0) for up in top],
            [r * 1.2, r * 1.9, r * 1.2, r * 1.5, r * 0.8, 0.002], m.snow, sides=5, detail=1.0,
        )
        room.lathe(
            [(0.016 * height, -0.03 * height), (0.012 * height, 0.12 * height)], (0, 0, 0), m.post, sides=6, detail=0.5
        )
    around = circle(height * wide * 0.55, 10, (at[0], at[2]))
    pillow(room, around, at[1] - 0.10, 0.20, m.snow, seed=seed, uneven=0.3, step=0.5, detail=0.4)


def birch(height, seed, branches=26, twigs=12, tips=5):
    """A birch in hoar frost: the places of its trunk and of its boughs as (foot, tip, radius), for `spikes`."""
    pick, boughs, rime = random.Random(seed), [], []
    lean = Vector((pick.uniform(-0.08, 0.08), 1, pick.uniform(-0.08, 0.08)))
    stem = [Vector((0, -0.1, 0))]
    for k in range(1, 9):
        stem.append(
            lean * height * k / 8 + Vector((pick.uniform(-0.012, 0.012), 0, pick.uniform(-0.012, 0.012))) * height
        )
    where = lambda t: stem[int(t * 8)].lerp(stem[min(8, int(t * 8) + 1)], t * 8 - int(t * 8))
    for k in range(branches):
        t = 0.24 + 0.72 * (k + pick.random()) / branches
        a, long = 137.5 * k + pick.uniform(-25, 25), height * 0.34 * (1.12 - t) ** 0.7 * pick.uniform(0.75, 1.15)
        out, foot = Vector((sin(a), 0, cos(a))), where(min(t, 0.99))
        path = lambda u: foot + out * long * (u - 0.12 * u * u) + Vector((0, long * (0.95 * u - 0.62 * u * u * u), 0))
        for i in range(3):
            boughs.append((path(i / 3), path((i + 1) / 3), height * 0.0042 * (1.15 - t) * (1 - 0.28 * i)))
        # Its twigs leave it to both sides in turn, and the rime on them pulls their ends down.
        side = Vector((cos(a), 0, -sin(a)))
        for i in range(twigs):
            u = 0.22 + 0.78 * (i + pick.random()) / twigs
            aside = side * (-1) ** i * pick.uniform(0.35, 1.0)
            way = (out * pick.uniform(0.5, 1.0) + aside + Vector((0, pick.uniform(-0.1, 0.8), 0))).normalized()
            b = path(u)
            e = b + way * long * pick.uniform(0.22, 0.42) * (1.2 - 0.5 * u) - Vector((0, 0.12 * long, 0))
            rime.append((b, e, height * 0.0011))
            for _ in range(tips):
                c = b.lerp(e, pick.uniform(0.35, 0.9))
                f = way * 0.6 + Vector((pick.uniform(-0.5, 0.5), pick.uniform(-1.2, -0.3), pick.uniform(-0.5, 0.5)))
                rime.append((c, c + f.normalized() * long * pick.uniform(0.12, 0.24), height * 0.0008))
    return stem, boughs, rime


def frosted_birch(height, seed):
    """A birch that one can walk up to: its trunk as places, its boughs and their branches as (places, half the width at
    the foot), and its twigs as `tufts` takes them. Whatever grows from something begins on it."""
    pick, boughs, twigs = random.Random(seed), [], []
    lean = Vector((pick.uniform(-0.08, 0.08), 1, pick.uniform(-0.08, 0.08)))
    stem = [Vector((0, -0.1, 0))]
    for k in range(1, 9):
        stem.append(
            lean * height * k / 8 + Vector((pick.uniform(-0.012, 0.012), 0, pick.uniform(-0.012, 0.012))) * height
        )

    def on(line, t):
        """The place at a share of a line's length, on the straight pieces that are drawn."""
        at = min(t, 0.9999) * (len(line) - 1)
        return line[int(at)].lerp(line[int(at) + 1], at - int(at))

    def twigs_on(line, count, start, long):
        for i in range(count):
            t = start + (1 - start) * (i + pick.random()) / count
            foot, along_ = on(line, t), (on(line, min(1, t + 0.05)) - on(line, t - 0.05)).normalized()
            aside = along_.cross(Vector((0, 1, 0))).normalized() * (-1) ** i * pick.uniform(0.3, 1.0)
            way = along_ * pick.uniform(0.5, 1.0) + aside + Vector((0, pick.uniform(-0.75, 0.35), 0))
            twigs.append((foot, foot + way.normalized() * long * pick.uniform(0.6, 1.25), height * 0.0021))

    for k in range(16):
        t = 0.22 + 0.76 * (k + pick.random()) / 16
        a, long = 137.5 * k + pick.uniform(-25, 25), height * 0.36 * (1.12 - t) ** 0.7 * pick.uniform(0.8, 1.15)
        out, foot, bow = Vector((sin(a), 0, cos(a))), on(stem, min(t, 0.99)), pick.uniform(-0.12, 0.12)
        side = Vector((cos(a), 0, -sin(a)))
        line = []
        for i in range(6):
            u = i / 5
            up = 0.95 * u - 0.66 * u ** 3
            line.append(foot + (out * (u - 0.12 * u * u) + side * bow * math.sin(3 * u) + Vector((0, up, 0))) * long)
        boughs.append((line, height * 0.0056 * (1.2 - t)))
        twigs_on(line, 6, 0.35, 0.18 * long)
        for i in range(3):
            u = 0.30 + 0.21 * i + pick.uniform(-0.05, 0.05)
            start, grown = on(line, u), long * pick.uniform(0.34, 0.50) * (1.15 - 0.6 * u)
            way = out * 0.8 + side * (-1) ** (i + k) * pick.uniform(0.6, 1.0) + Vector((0, 0.40, 0))
            branch = [start + (way * v - Vector((0, 0.62 * v * v, 0))) * grown for v in (0, 0.5, 1)]
            boughs.append((branch, height * 0.0034 * (1.2 - t)))
            twigs_on(branch, 3, 0.25, 0.17 * long)
    return stem, boughs, twigs


def strips(room, lines, facing):
    """The mesh of many thin boughs, each one flat strip that ends in a point and is seen from `facing` only. `lines`
    are (places, half the width at the foot)."""
    points, faces = [], []
    for line, r in lines:
        for i, here in enumerate(line[:-1]):
            way = line[i + 1] - line[max(0, i - 1)]
            side = way.cross(Vector(facing) - here).normalized() * r * (1 - 0.75 * i / (len(line) - 1))
            points += [here - side, here + side]
            if i:
                n = len(points)
                faces.append((n - 4, n - 3, n - 1, n - 2))
        points.append(line[-1])
        faces.append((len(points) - 3, len(points) - 2, len(points) - 1))
    return room.mesh(points, faces)


# --- the land behind the visitor -------------------------------------------------------------------------------------

PATH = ((0.0, 4.4), (0.05, 5.9), (0.9, 7.1), (1.9, 7.9), (2.62, 8.75))


def on_path(t):
    """A place on the way from the jetty to the hut, and where it goes from there."""
    steps = PATH[0], *PATH, PATH[-1]
    i = min(int(t * (len(PATH) - 1)), len(PATH) - 2)
    u = t * (len(PATH) - 1) - i
    a, b, c, d = (np.array(steps[i + k]) for k in range(4))
    here = 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u ** 2 + (3 * b - a - 3 * c + d) * u ** 3)
    way = 0.5 * ((c - a) + 2 * (2 * a - 5 * b + 4 * c - d) * u + 3 * (3 * b - a - 3 * c + d) * u ** 2)
    return here, math.degrees(math.atan2(*way))


def off_path(x, z):
    """How far every place is from the middle of the path."""
    return np.min([np.hypot(x - at[0], z - at[1]) for at, _ in map(on_path, spread(0, 1, 60))], 0)


def shore_painting():
    p = Painting(-2.8, ASHORE - 0.1, 5.2, 10.4, 170)
    p.snow += 1
    # On the jetty people came straight along its middle, and spread from there.
    on_deck = np.hypot(p.x - 0.05, np.maximum(p.z - PATH[0][1], 0)) - 0.10 * ramp(p.z, 4.2, 3.2)
    off = np.minimum(off_path(p.x, p.z), on_deck) + (0.07 + 0.11 * ramp(p.z, 5.0, 4.2)) * rough(p.x, p.z, 0.40, 98, 4)
    trodden = ramp(off, 0.40, 0.14) * ramp(p.z + 0.35 * rough(p.x, p.z, 0.5, 95, 3), ASHORE + 0.2, ASHORE + 1.1)
    # It ends softly where the snow on the boards does.
    trodden = trodden * np.where(p.z < LAND - 0.1, ramp(drift(p.x, p.z), 0.004, 0.030), 1)
    p.dark += trodden * (0.75 + 0.45 * rough(p.x, p.z, 0.10, 99, 3))
    p.high += trodden * (0.30 * rough(p.x, p.z, 0.07, 96, 3) - 0.10)
    pick = random.Random(31)
    for walk in range(3):
        for k in range(17):
            t = (k + pick.uniform(0.2, 0.8)) / 17
            (x, z), turn = on_path(t)
            side = 0.10 * (-1) ** k + pick.uniform(-0.13, 0.13)
            p.step(
                (x + side * cos(turn), z - side * sin(turn)),
                turn + pick.uniform(-12, 12) + 180 * (walk == 1),
                k % 2 == 0,
                0.9,
            )
    for at, turn, left in steps_on_deck():
        if at[1] > ASHORE + 0.15:
            p.step(at, turn, left, 0.9)
    for k in range(11):
        # Somebody went round the hut for wood.
        a = k / 11
        p.step((-0.3 - 1.7 * a + 0.1 * (-1) ** k, 5.6 + 3.6 * a), -25 + pick.uniform(-8, 8), k % 2 == 0, 1.0)
    p.high += 0.10 * rough(p.x, p.z, 0.25, 97, 4) * ramp(p.z, ASHORE + 0.1, ASHORE + 0.5)
    return p


# So far from the middle of the room the snow near by ends, and the picture of the far land begins.
NEAR = 15


def ground_near(room, painting):
    """The shore as far as the picture of the far land begins."""
    xs = np.unique(
        np.round(
            np.concatenate(
                [
                    np.arange(-15, -9, 0.75),
                    np.arange(-9, -3.6, 0.40),
                    np.arange(-3.6, 5.6, 0.23),
                    np.arange(5.6, 9, 0.42),
                    np.arange(9, 15.1, 0.85),
                ]
            ),
            4,
        )
    )
    zs = np.unique(
        np.round(np.concatenate([np.arange(-1.6, 2.2, 0.32), np.arange(2.2, 9.6, 0.23), np.arange(9.6, 15.4, 0.7)]), 4)
    )
    x, z = np.meshgrid(xs, zs)
    mid = lambda t: (t[:-1, :-1] + t[1:, 1:]) / 2
    cx, cz = mid(x), mid(z)
    near = np.hypot(cx, cz) < NEAR
    x, z = round_edge(x, z, near, NEAR)
    high = near_land(x, z)
    corners = np.maximum.reduce([high[:-1, :-1], high[1:, :-1], high[:-1, 1:], high[1:, 1:]])
    there = (corners > ICE - 0.02) & near & ~((np.abs(cx) < DECK - 0.15) & (cz < LAND - 0.2))
    snow = snowy(room, 'trodden snow', painting)
    # Sharp along the path, where the prints are, and coarser wherever it is only snow.
    close = (cx > -2.8) & (cx < 5) & (cz > 2.2) & (cz < 9.8)
    terrain(room, x, z, high, snow, there & close, detail=0.6)
    terrain(room, x, z, high, snow, there & ~close, detail=0.28)


def near_land(x, z):
    """`land`, trodden down along the path, heaped up beside it, and kept under the boards of the jetty."""
    high, off = land(x, z), off_path(x, z)
    before_hut = ramp(np.hypot(x - 2.7, z - 8.9), 1.3, 2.6)
    high = high - 0.13 * ramp(off, 0.62, 0.22) + 0.08 * before_hut * ramp(off, 0.5, 0.75) * ramp(off, 1.5, 0.8)
    # Smooth where it meets the ice and the far land, which know nothing of its lumps.
    lumps = ramp(off, 0.4, 0.9) * ramp(np.hypot(x, z), NEAR, NEAR - 2) * ramp(high - ICE, 0.02, 0.2)
    high = high + 0.035 * rough(x, z, 0.9, 151, 4) * lumps
    # At the end of the jetty it is as high as the snow on the boards, and the path goes up to them.
    onto_deck = ramp(z, LAND + 1.2, LAND) * ramp(DECK + 0.7 - np.abs(x), 0, 0.7)
    meets = drift(np.clip(x, -2.6, 2.6), 0 * z + LAND - 0.12) - 0.004 + 0.012 * ramp(z, LAND - 0.10, LAND + 0.15)
    high = high + (meets - high) * onto_deck
    under = ramp(DECK + 0.12 - np.abs(x), 0, 0.10) * ramp(LAND - 0.12 - z, 0, 0.12)
    return high * (1 - under) + np.minimum(high, -0.13) * under


def hut(room, m):
    """The sauna: logs, a low door, a small lit window, and a stove whose pipe comes out through the snow on its
    roof."""
    with room.at(HUT, HUT_TURN):
        w, d, h, r = 2.5, 2.9, 1.95, 0.088
        for k in range(12):
            y = r + k * 0.158
            for s in (-1, 1):
                skip = [(0.12, 0.88)] if s > 0 and y < 1.66 else []
                if s > 0 and 0.82 < y < 1.42:
                    skip.append((-0.92, -0.36))
                ends = [-w / 2 - 0.16, *(e for pair in sorted(skip) for e in pair), w / 2 + 0.16]
                for a, b in zip(ends[::2], ends[1::2]):
                    room.tube([(a, y, s * d / 2), (b, y, s * d / 2)], r, m.log, sides=6, detail=0.8)
                room.tube(
                    [(s * w / 2, y + 0.079, -d / 2 - 0.16), (s * w / 2, y + 0.079, d / 2 + 0.16)],
                    r,
                    m.log,
                    sides=9,
                    detail=0.7,
                )
        # The gables, and the roof with a third of a metre of snow.
        rise = 0.78
        for s in (-1, 1):
            for k in range(5):
                y = 12 * 0.158 + r + k * 0.158
                half = (w / 2) * (1 - (y - 12 * 0.158) / (rise + 0.12))
                if half > 0.08:
                    room.tube([(-half, y, s * d / 2), (half, y, s * d / 2)], r, m.log, sides=6, detail=0.8)
        long = math.hypot(w / 2 + 0.42, rise)
        slope = math.degrees(math.atan2(rise, w / 2))
        for s in (-1, 1):
            with leaning(room, (0, h + rise + 0.07, 0), roll=-s * slope):
                room.box(long + 0.05, 0.05, d + 0.85, (s * (long + 0.05) / 2, -0.03, 0), m.pile, detail=0.6)
        with room.at((0, h + rise + 0.10, 0)):
            roof_snow(room, long + 0.10, d / 2 + 0.44, slope, 0.33, m.snow, seed=2, detail=0.6)
        ice, eaves = random.Random(5), []
        for k in range(26):
            s, z = ice.choice((-1, 1)), ice.uniform(-d / 2 - 0.4, d / 2 + 0.4)
            x, y = s * (w / 2 + 0.44), h + rise + 0.02 - (w / 2 + 0.44) * rise / (w / 2)
            eaves.append(((x, y, z), (x, y - 0.05 - 0.30 * ice.random() ** 2, z), 0.018))
        tufts(
            room,
            eaves,
            alike(room, 'icicle of the hut', '#b9d3ea', 0.3),
            (w / 2 + 0.47, h - 0.42, 1.2),
            (1, 0.2, 0.6),
            sides=3,
        )
        # The door and its frame, the window with four panes, a lamp and the step.
        front = d / 2 + 0.06
        for x in (0.12, 0.88):
            room.box(0.09, 1.70, 0.12, (x, 0, front - 0.03), m.slat, detail=0.8)
        room.box(0.94, 0.10, 0.13, (0.5, 1.66, front - 0.03), m.slat, detail=0.8)
        for k in range(5):
            room.box(0.134, 1.63, 0.035, (0.5 - 0.272 + 0.136 * k, 0.03, front - 0.05), m.door, bevel=0.004)
        for y in (0.35, 1.30):
            room.box(0.62, 0.05, 0.012, (0.52, y, front - 0.012), m.iron)
        room.tube(
            [
                (0.24, 0.92, front - 0.02),
                (0.24, 0.95, front + 0.035),
                (0.24, 1.07, front + 0.035),
                (0.24, 1.10, front - 0.02),
            ],
            0.011,
            m.slat,
            bend=0.02,
            sides=6,
        )
        room.box(0.90, 0.09, 0.42, (0.5, -0.05, front + 0.22), m.slat, bevel=0.01)
        panes(room, m, (-0.64, 0.86, front - 0.01), 0.50, 0.52, 1.5)
        lantern_on_wall(room, m, (1.03, 1.42, front + 0.08))
        # What the snow before it throws back of the light of the window and the lanterns, and a bit more.
        room.panel_light((-0.1, 0.35, front + 1.7), (-0.1, 1.15, front), 5.5, 2.2, 0.6, '#ffae6e')
        # The stove pipe.
        room.lathe(
            [(0.075, 0), (0.075, 0.95), (0.082, 0.96), (0.082, 1.0), (0.05, 1.0)],
            (-0.62, h + 0.40, -0.55),
            m.iron,
            sides=10,
        )
        room.lathe([(0.0, 0.12), (0.14, 0.05), (0.14, 0.04), (0.0, 0.08)], (-0.62, h + 1.42, -0.55), m.iron, sides=10)
        for a in (0, 120, 240):
            room.cylinder(0.006, 0.09, (-0.62 + 0.07 * sin(a), h + 1.38, -0.55 + 0.07 * cos(a)), m.iron, sides=5)
        pillow(room, circle(0.13, 12, (-0.62, -0.55)), h + 1.50, 0.10, m.snow, seed=4, uneven=0.2, step=0.07)
        firewood(room, m, (w / 2 + 0.36, 0, 0.1), 90, 2.0, 0.85)
        # A bench with a bucket and a ladle.
        room.box(0.95, 0.045, 0.28, (-0.66, 0.42, front + 0.30), m.slat, bevel=0.006)
        for x in (-1.05, -0.27):
            room.box(0.05, 0.42, 0.24, (x, 0, front + 0.30), m.slat, bevel=0.004)
        pillow(
            room,
            [(-1.12, front + 0.18), (-0.62, front + 0.18), (-0.62, front + 0.42), (-1.12, front + 0.42)],
            0.462,
            0.09,
            m.snow,
            seed=9,
            step=0.08,
        )
        room.lathe(
            [(0.10, 0), (0.125, 0.22), (0.115, 0.22), (0.095, 0.03), (0, 0.03)],
            (-0.36, 0.465, front + 0.30),
            m.slat,
            sides=12,
        )
        for y in (0.05, 0.16):
            room.lathe(
                [(0.111 + 0.09 * y, 0), (0.114 + 0.09 * y, 0.018)], (-0.36, 0.465 + y, front + 0.30), m.iron, sides=12
            )
        room.tube([(-0.36, 0.50, front + 0.30), (-0.30, 0.86, front + 0.22)], 0.011, m.slat, sides=6)
        # The wind has filled the corners, and somebody keeps the step clear.
        x, z = w / 2 + 0.07, d / 2 + 0.07
        loop = [
            (-x, z),
            (-0.9, z),
            (-0.5, z, 0.8),
            (-0.15, z, 0.5),
            (0.0, z, 0.25),
            (0.35, z, 0.1),
            (0.7, z, 0.1),
            (0.98, z, 0.3),
            (x, z, 0.9),
        ]
        loop += [(x, u * z) for u in (0.6, 0.2, -0.2, -0.6)] + [(u * x, -z) for u in (1, 0.5, 0, -0.5, -1)] + [
            (-x, u * z) for u in (-0.6, -0.2, 0.2, 0.6)
        ]
        ground = lambda x, z: near_land(
            HUT[0] + x * cos(HUT_TURN) + z * sin(HUT_TURN), HUT[2] - x * sin(HUT_TURN) + z * cos(HUT_TURN)
        ) - HUT[1]
        snowdrift(room, m, loop, 0.62, 0.42, 5, rows=5, low=ground, lee=0.25)


def panes(room, m, at, w, h, bright):
    """A lit window: a frame, a cross in it, snow on its sill, and the light it throws on what lies before it."""
    with room.at(at):
        room.sheet(w, h, (0, 0, 0), m.lit, detail=1.5)
        for x in (-w / 2, 0, w / 2):
            room.box(0.030 if x == 0 else 0.055, h + 0.05, 0.05, (x, -0.025, 0.012), m.trim, detail=0.8)
        for y in (0, h / 2, h):
            room.box(w + 0.05, 0.026 if y == h / 2 else 0.055, 0.05, (0, y - 0.02, 0.012), m.trim, detail=0.8)
        room.box(w + 0.16, 0.035, 0.12, (0, -0.075, 0.05), m.trim, detail=0.8)
        pillow(
            room,
            [(-w / 2 - 0.05, 0.0), (w / 2 + 0.05, 0.0), (w / 2 + 0.05, 0.10), (-w / 2 - 0.05, 0.10)],
            -0.042,
            0.06,
            m.snow,
            seed=3,
            step=0.07,
        )
        room.panel_light((0, h / 2, 0.09), (0, h / 2 - 0.45, 1.2), 9 * bright, w * 0.9, h * 0.9, '#ffab55')


def lantern_on_wall(room, m, at):
    with room.at(at):
        room.box(0.10, 0.015, 0.10, (0, -0.01, 0), m.iron)
        room.lathe([(0.036, 0), (0.042, 0.13)], (0, 0.004, 0), m.lit, sides=8)
        for a in range(45, 360, 90):
            room.cylinder(0.005, 0.135, (0.052 * sin(a), 0, 0.052 * cos(a)), m.iron, sides=5)
        room.lathe(
            [(0.075, 0), (0.03, 0.05), (0.012, 0.06), (0.012, 0.075), (0, 0.075)], (0, 0.135, 0), m.iron, sides=12
        )
        room.lamp((0, 0.07, 0.03), 9, '#ffa24f', 0.04)


def firewood(room, m, at, turn, wide, high):
    """Split logs, stacked, their ends toward whoever looks, with snow on top."""
    pick = random.Random(14)
    with room.at(at, turn):
        y, row = 0.07, 0
        while y < high:
            x = -wide / 2 + (0.05 if row % 2 else 0)
            while x < wide / 2:
                r = pick.uniform(0.066, 0.100)
                a0, n = pick.uniform(0, 360), pick.choice((3, 4, 5))
                ring = [(x + r * sin(a0 + 360 * k / n), y + r * cos(a0 + 360 * k / n)) for k in range(n)]
                out = pick.uniform(0.0, 0.03)
                points = [(px, py, pz) for pz in (-0.2, out) for px, py in ring]
                faces = [tuple(range(n, 2 * n)), *((k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n))]
                room.add(room.outward(room.mesh(points, faces)), (0, 0, 0), m.cut, detail=0.7)
                x += 2 * r * 0.96
            y += 0.145
            row += 1
        pillow(
            room,
            [(-wide / 2 - 0.05, -0.22), (wide / 2 + 0.05, -0.22), (wide / 2 + 0.05, 0.04), (-wide / 2 - 0.05, 0.04)],
            y - 0.05,
            0.16,
            m.snow,
            seed=6,
            step=0.14,
            lap=0.03,
        )


def trees_near(room, m):
    """The few that stand near enough to be more than a picture."""
    m.laden = laden(room)
    m.within = within(room)
    ground = lambda x, z: float(near_land(np.array([x]), np.array([z]))[0])
    for k, (x, z, high, wide, whorls) in enumerate((
        (-6.2, 6.4, 5.4, 0.23, 20), (-9.0, 3.4, 6.4, 0.21, 19), (-3.6, 11.6, 7.2, 0.20, 19), (7.6, 7.0, 6.2, 0.22, 19),
        (6.9, 12.4, 7.6, 0.19, 18),
    )):
        snowy_fir(room, m, (x, ground(x, z) - 0.05, z), high, wide, 60 + k, whorls, fine=k in (0, 3))
    # Two that have hardly grown out of the snow yet.
    for k, (x, z, high) in enumerate(((-4.4, 5.6, 1.3), (5.3, 5.2, 1.0))):
        snowy_fir(room, m, (x, ground(x, z) - 0.05, z), high, 0.33, 80 + k, 9, 1.1, broad=1.35)
    for k, (x, z, high) in enumerate(((-3.7, 8.6, 5.6), (-4.4, 9.5, 4.4), (5.9, 6.1, 5.0))):
        stem, boughs, twigs = frosted_birch(high, 40 + k)
        at, seen = Vector((x, ground(x, z) - 0.05, z)), (0, 1.6, 1.5)
        tapered(room, [at + p for p in stem], [high * 0.013 * (1 - 0.87 * i / 8) for i in range(9)], m.bark, detail=0.8)
        # Frost lies on top of them, so they take the light from above, from the brighter side of the sky.
        wood, rime, above = alike(room, 'bough', '#c9d3dc'), alike(room, 'twig', '#e8f3fb'), (-0.45, 0.9, -0.3)
        shared_light(room, at + stem[5] + Vector((-0.05, 0, -0.06)), above, wood)
        room.add(strips(room, [([at + p for p in line], r) for line, r in boughs], seen), (0, 0, 0), wood)
        twigs = [(at + a, at + b, r) for a, b, r in twigs]
        tufts(room, twigs, rime, at + stem[6] + Vector((-0.05, 0, -0.05)), above, seen)


# --- far off ---------------------------------------------------------------------------------------------------------

EYE = (0, 1.6, 2.9)
# The line of the mountains against the sky, as degrees to the right of straight ahead and up from the horizon. It is
# low where the view turns to for the northern lights and for the crystals, so that a phone still sees sky over it.
SKYLINE = (
    (-80, 5.0), (-70, 6.6), (-60, 5.2), (-52, 7.4), (-46, 6.0), (-39, 8.0), (-33, 5.8), (-28, 4.6), (-23, 5.6),
    (-17, 4.4), (-12, 5.4),
    (-8, 4.7), (-4, 6.2), (-1, 5.9), (3.2, 8.6), (6, 7.0), (9, 5.4), (14, 4.6), (19, 5.7), (25, 4.4), (30, 5.6),
    (36, 5.2), (42, 7.6),
    (48, 5.6), (55, 6.8), (66, 5.0), (78, 5.8),
)


def mountains(room):
    """Two ranges, worn by water into ridges and gullies, with snow wherever it can lie."""
    for name, far, deep, cell, seed in (('high', 1500, 620, 5.0, 3), ('low', 820, 300, 4.0, 9)):
        half = far * math.tan(math.radians(62))
        xs, zs = np.arange(-half, half, cell), np.arange(-far - deep, -far + deep * 0.9, cell)
        x, z = np.meshgrid(xs, zs)
        bearing = np.degrees(np.arctan2(x, -z))
        away = np.hypot(x, z)
        turns, ups = zip(*SKYLINE)
        up = np.interp(
            bearing + 1.6 * rough(x, z, 210, seed, 3), turns, ups
        ) if name == 'high' else 3.6 + 1.5 * rough(bearing, 0 * bearing, 11, 77, 3)
        crest = np.tan(np.radians(up)) * away
        # From the crest it falls to both sides, along spurs that run toward the lake.
        line = -far + 0.22 * deep * rough(x, 0 * x, 420, seed + 20, 3)
        off = np.abs(z - line) / deep
        spur = rough(x + 60 * rough(x, z, 160, seed + 5, 3), z * 0.35, 190, seed + 8, 5, 0.5, True)
        high = crest * np.maximum(0, 1 - off * (1.25 - 0.75 * spur)) ** 1.1 + crest * 0.20 * (
            rough(x, z, 120, seed + 11, 5) - 0.1
        ) * np.exp(-3 * off * off)
        high = worn(np.maximum(high, 0) / cell, 3000 if name == 'high' else 2200, 60, 40, seed) * cell
        terrain(room, xs, zs, high - 2, alpine(room, name))


def alpine(room, name):
    """Snow on whatever is not too steep for it, and dark rock where it is."""

    def build(n):
        shape = n.add('ShaderNodeNewGeometry')
        apart = n.add('ShaderNodeSeparateXYZ')
        n.link(shape.outputs['Normal'], apart, 0)
        coarse, fine = grains(
            n, shape.outputs['Position'], 0.018, 6, 0.65
        ), grains(n, shape.outputs['Position'], 0.09, 5, 0.7)
        stone = n.blend('#2a323e', '#566070', n.range(fine, 0.3, 0.7))
        level = n.math('ADD', apart.outputs['Z'], n.math('MULTIPLY', n.math('SUBTRACT', coarse, 0.5), 0.35))
        level = n.math('ADD', level, n.math('MULTIPLY', n.math('SUBTRACT', fine, 0.5), 0.22))
        lies = n.range(level, 0.58, 0.70) if name == 'high' else n.range(level, 0.52, 0.66)
        n.color(n.mix(stone, n.rgb('#eef3fb'), lies))
        bumped(n, fine, 6.0)

    return room.nodes(('alpine', name), build, '#aab4c4', 0.8)


def ground_far(room):
    """The land beyond the room. Returns the part of it that lies under the snow near by."""
    snow = snowy(room, 'far snow')
    # The ice as Cycles needs it: dark, so that no light comes up through the lake.
    ring = [(LAKE[0] + 1.02 * LAKE[2] * cos(a), LAKE[1] + 1.02 * LAKE[3] * sin(a)) for a in range(0, 360, 4)]
    room.floor(ring, (0, ICE - 0.012, 0), room.paint('#04080d', 0.05))
    xs, zs = np.arange(-90, 90.1, 0.9), np.arange(-120, 60.1, 0.9)
    x, z = np.meshgrid(xs, zs)
    under = np.hypot(x[:-1, :-1] + 0.45, z[:-1, :-1] + 0.45) < NEAR
    x, z = round_edge(x, z, under, NEAR - 0.03)
    # Under the snow near by it lies so deep that it comes through nowhere, though its points stand farther apart. By
    # the shore it does not, or the ice would begin too early.
    high, away = land(x, z), np.hypot(x, z)
    deep = 0.10 * ramp(away, NEAR + 0.1, NEAR - 1) + 0.20 * ramp(away, NEAR, NEAR - 4)
    high = high - 0.025 - deep * ramp(high - ICE, 0.05, 0.4)
    high = np.where((np.abs(x) < 3.4) & (z < 5.5) & (z > -4), np.minimum(high, -0.7), high)
    terrain(room, x, z, high, snow, ~under)
    hidden = terrain(room, x, z, high, snow, under)
    xs, zs = np.arange(-760, 760.1, 7), np.arange(-900, 620.1, 7)
    x, z = np.meshgrid(xs, zs)
    inner = (np.abs(x) < 86) & (z > -116) & (z < 56)
    terrain(room, xs, zs, land(x, z) - 6 * inner, snow)
    return hidden


def forest(room, m):
    """Spruces under snow, thick on the slopes and thin by the water, with clearings between them."""
    pick = np.random.default_rng(11)
    kinds = [
        spruce(9, wide, 90 + k, 21, 5, load)
        for k, (wide, load) in enumerate(
            ((0.20, 1), (0.24, 1.1), (0.17, 0.9), (0.27, 1.2), (0.21, 0.75), (0.185, 1.05), (0.23, 0.95), (0.15, 1))
        )
    ]
    small = [spruce(9, wide, 120 + k, 11, 3, 1.0) for k, wide in enumerate((0.22, 0.26, 0.19, 0.24))]

    def plant(trees, x, z, size, sink=0.1):
        high = land(x, z) - sink
        kind = pick.integers(0, len(trees), len(x))
        turn = pick.uniform(0, 360, len(x))
        broad = pick.uniform(0.85, 1.2, len(x))
        for k, tree in enumerate(trees):
            spots = [
                (
                    (float(x[i]), float(high[i]), float(z[i])),
                    float(turn[i]),
                    (float(size[i] * broad[i]), float(size[i]), float(size[i] * broad[i])),
                )
                for i in np.flatnonzero(kind == k)
            ]
            for mesh, mat in zip(tree, (m.needles, m.snow, m.trunk)):
                room.copies(mesh, mat, spots)

    def scatter(count, near, far, thick):
        """Places between two distances from the lake's edge, more of them where `thick` says so."""
        turn, out = pick.uniform(0, 2 * np.pi, count), near + (far - near) * pick.random(count) ** 0.8
        x = LAKE[0] + (LAKE[2] + out) * np.sin(turn)
        z = LAKE[1] - (LAKE[3] + out) * np.cos(turn)
        chance = thick(x, z, out)
        keep = pick.random(count) < chance
        bearing = np.degrees(np.arctan2(x - EYE[0], EYE[2] - z))
        away = np.hypot(x - EYE[0], z - EYE[2])
        # Nothing in front of the cabin, on its path, or where the room's own trees and the hut stand.
        clear = np.hypot(x - CABIN[0], (z - CABIN[2]) * 0.8) < 6.5
        clear |= (np.abs(x - CABIN[0] - 1.0) < 3.0) & (z > CABIN[2] - 1)
        clear |= away < 12.5
        clear |= (np.hypot(x, z) < 15.5) | ((np.abs(x - 1.5) < 6) & (z > 0) & (z < 17))
        keep &= ~clear
        return x[keep], z[keep], bearing[keep], away[keep]

    wood = lambda x, z: ramp(rough(x, z, 46, 201, 3), -0.30, 0.10)
    x, z, bearing, away = scatter(1500, 1.5, 75, lambda x, z, out: wood(x, z) * ramp(out, -5, 7) * 0.9)
    size = pick.uniform(0.42, 1.05, len(x)) * (0.75 + 0.35 * ramp(rough(x, z, 30, 207, 2), -0.4, 0.4))
    # The sky over the lake belongs to the northern lights, so nothing stands higher there than the mountains do.
    most = np.interp(np.abs(bearing), (0, 30, 50, 80), (4.6, 5.6, 9, 30))
    size = np.minimum(size, (1.6 + np.tan(np.radians(most)) * away - land(x, z)) / 9 * pick.uniform(0.75, 1.0, len(x)))
    fits = size > 0.22
    plant(kinds, x[fits], z[fits], size[fits])
    x, z, *_ = scatter(
        9000,
        70,
        560,
        lambda x, z, out: (0.10 + 0.90 * ramp(rough(x, z, 120, 211, 4), -0.22, 0.12)) * ramp(out, 620, 300),
    )
    plant(small, x, z, pick.uniform(0.6, 1.15, len(x)), 0.3)
    # Those that frame the cabin, and a few that stand alone.
    x0, _, z0 = CABIN
    chosen = (
        (x0 - 5.2, z0 - 1.5, 0.92), (x0 - 7.0, z0 + 0.8, 0.66), (x0 - 4.4, z0 - 5.0, 1.05), (x0 - 1.8, z0 - 6.5, 0.98),
        (x0 + 1.4, z0 - 6.0, 0.86),
        (x0 + 4.6, z0 - 3.8, 0.94), (x0 + 6.4, z0 - 1.8, 0.62), (x0 + 5.6, z0 + 0.6, 0.36), (x0 - 9.2, z0 - 2.4, 0.84),
        (4.5, -50.2, 0.44),
        (7.6, -51.5, 0.80), (9.0, -49.6, 0.55), (11.2, -52.5, 0.90), (14.5, -49.0, 0.62), (-20, -45.5, 0.78),
        (-22.5, -47, 0.95), (19.5, -46.4, 0.84), (22, -44.5, 0.6),
    )
    x, z, size = np.array(chosen).T
    plant(kinds, x, z, size)


def lakeside(room, m):
    """What stands along the water's edge over there: bushes white with rime, dry reeds, and stones under snow."""
    pick = random.Random(23)
    bushes, clumps = [], []
    for _ in range(5):
        twigs = []
        for _ in range(9):
            a, tilt = pick.uniform(0, 360), pick.uniform(8, 48)
            way = Vector((sin(a) * sin(tilt), cos(tilt), cos(a) * sin(tilt)))
            top = way * pick.uniform(0.7, 1.15)
            twigs.append((Vector((0, -0.1, 0)), top, 0.016))
            for _ in range(8):
                foot = top * pick.uniform(0.3, 0.95)
                side = (
                    way + Vector((pick.uniform(-0.9, 0.9), pick.uniform(-0.1, 0.6), pick.uniform(-0.9, 0.9)))
                ).normalized()
                tip = foot + side * pick.uniform(0.18, 0.42)
                twigs.append((foot, tip, 0.012))
                for _ in range(3):
                    start = foot.lerp(tip, pick.uniform(0.3, 0.9))
                    twigs.append(
                        (
                            start,
                            start + (
                                side + Vector((pick.uniform(-1, 1), pick.uniform(-0.5, 0.6), pick.uniform(-1, 1)))
                            ).normalized() * pick.uniform(0.07, 0.16),
                            0.009,
                        )
                    )
        bushes.append(pointed(room, twigs, 3))
        blades = []
        for _ in range(60):
            foot = Vector((pick.gauss(0, 0.6), -0.1, pick.gauss(0, 0.3)))
            blades.append(
                (foot, foot + Vector((pick.gauss(0.12, 0.12), pick.uniform(0.6, 1.25), pick.gauss(0, 0.1))), 0.013)
            )
        clumps.append(pointed(room, blades, 3))
    for meshes, mat, count, size, off in (
        (bushes, m.rime, 170, (0.6, 1.7), (0.6, 5)), (clumps, m.straw, 60, (0.7, 1.2), (0.1, 1.0))
    ):
        spots = [[] for _ in meshes]
        for _ in range(count):
            turn = math.radians(pick.uniform(-125, 125))
            grow = 0.985 + pick.uniform(*off) / 27
            x, z = LAKE[0] + LAKE[2] * grow * math.sin(turn), LAKE[1] - LAKE[3] * grow * math.cos(turn)
            here = np.array([x]), np.array([z])
            # They keep company, and stay off the way from the cabin to the ice.
            if rough(*here, 14, 301, 3)[0] < -0.05 or abs(x - CABIN[0] - 2.5) < 3.4 and z < -40:
                continue
            spots[pick.randrange(len(meshes))].append(
                ((x, float(land(*here)[0]), z), pick.uniform(0, 360), pick.uniform(*size))
            )
        for mesh, places in zip(meshes, spots):
            room.copies(mesh, mat, places)
    for k in range(26):
        turn = math.radians(pick.uniform(-110, 110))
        grow, size = 0.985 + pick.uniform(0.3, 2.2) / 27, pick.uniform(0.5, 1.9)
        x, z = LAKE[0] + LAKE[2] * grow * math.sin(turn), LAKE[1] - LAKE[3] * grow * math.cos(turn)
        if abs(x - CABIN[0] - 1.5) < 4.2 and z < -40:
            continue
        with room.at((0, float(land(np.array([x]), np.array([z]))[0]) - ICE - 0.08, 0)):
            boulder(room, m, (x, z), (size, 0.55 * size, 0.8 * size), 40 + k)


def birches_far(room, m):
    for k, (x, z, high) in enumerate(
        (
            (-13.6, -49.4, 6.0),
            (-12.4, -50.6, 4.6),
            (5.6, -49.2, 5.4),
            (6.5, -50.6, 4.4),
            (17, -47.8, 5.6),
            (-26, -42.5, 6.2),
            (27, -40.0, 6.0),
        )
    ):
        stem, boughs, rime = birch(high, 70 + k)
        at = Vector((x, float(land(np.array([x]), np.array([z]))[0]) - 0.1, z))
        trunk = [(at + a, at + b, high * 0.012 * (1 - 0.8 * i / 8)) for i, (a, b) in enumerate(zip(stem, stem[1:]))]
        spikes(room, trunk, m.bark, sides=6, belly=1.0)
        spikes(room, [(at + a, at + b, r) for a, b, r in boughs], m.bark, sides=4, belly=None)
        spikes(room, [(at + a, at + b, 1.6 * r) for a, b, r in rime], m.rime, sides=3, belly=None)


def cabin(room, m):
    """Across the lake: logs, a deep roof of snow, two lit windows and a lamp by the door."""
    with room.at(CABIN, CABIN_TURN):
        w, d, h = 5.0, 4.0, 2.3
        for k in range(12):
            y = 0.1 + k * 0.195
            for s in (-1, 1):
                room.tube([(-w / 2 - 0.2, y, s * d / 2), (w / 2 + 0.2, y, s * d / 2)], 0.11, m.log, sides=8)
                room.tube([(s * w / 2, y + 0.1, -d / 2 - 0.2), (s * w / 2, y + 0.1, d / 2 + 0.2)], 0.11, m.log, sides=8)
        rise = 1.55
        for s in (-1, 1):
            for k in range(8):
                y = h + 0.1 + 0.195 * k
                half = d / 2 * (1 - (y - h) / (rise + 0.1))
                room.tube([(s * w / 2, y, -half), (s * w / 2, y, half)], 0.11, m.log, sides=8)
        # The ridge runs from side to side, so one long slope of snow faces the lake.
        long, slope = math.hypot(d / 2 + 0.6, rise + 0.3), math.degrees(math.atan2(rise, d / 2))
        for s in (-1, 1):
            with leaning(room, (0, h + rise + 0.10, 0), tilt=s * slope):
                room.box(w + 1.1, 0.08, long, (0, -0.04, s * long / 2), m.pile)
                e = [
                    (-w / 2 - 0.58, 0),
                    (w / 2 + 0.58, 0),
                    (w / 2 + 0.58, s * (long + 0.12)),
                    (-w / 2 - 0.58, s * (long + 0.12)),
                ]
                pillow(room, e, 0.03, 0.46, m.snow, seed=11 + s, lap=0.08, step=0.3, uneven=0.10)
        wreath(
            room,
            [(-w / 2 - 0.6, h + rise + 0.22, 0), (w / 2 + 0.6, h + rise + 0.22, 0)],
            1.0,
            0.42,
            m.snow,
            seed=5,
            step=0.4,
            uneven=0.1,
        )
        x, y, z = CHIMNEY
        room.box(0.62, 2.2, 0.55, (x, y - 2.2, z), m.stone)
        room.box(0.76, 0.12, 0.69, (x, y - 0.12, z), m.stone)
        pillow(
            room,
            [(x - 0.36, z - 0.33), (x + 0.36, z - 0.33), (x + 0.36, z + 0.33), (x - 0.36, z + 0.33)],
            y - 0.01,
            0.16,
            m.snow,
            seed=2,
            step=0.15,
        )
        for x, y, z in WINDOWS:
            room.sheet(1.02, 0.92, (x, y, z + 0.05), m.window)
            for px in (-0.51, 0, 0.51):
                room.box(0.05 if px == 0 else 0.10, 1.0, 0.06, (x + px, y - 0.04, z + 0.07), m.trim)
            for py in (0, 0.46, 0.92):
                room.box(1.12, 0.045 if py == 0.46 else 0.10, 0.06, (x, y + py - 0.04, z + 0.07), m.trim)
            pillow(
                room,
                [(x - 0.6, z + 0.05), (x + 0.6, z + 0.05), (x + 0.6, z + 0.24), (x - 0.6, z + 0.24)],
                y - 0.05,
                0.12,
                m.snow,
                seed=1,
                step=0.12,
            )
            room.panel_light((x, y + 0.5, z + 0.25), (x, y - 0.9, z + 3.2), 150, 1.0, 0.8, '#ff9f45')
        # The door, a porch over it, and its lamp.
        room.box(0.95, 1.95, 0.10, (1.85, 0.05, d / 2 + 0.09), m.red)
        room.box(1.15, 0.12, 0.14, (1.85, 2.0, d / 2 + 0.09), m.trim)
        for x in (1.28, 2.42):
            room.box(0.10, 2.05, 0.14, (x, 0.0, d / 2 + 0.09), m.trim)
        room.ball(0.10, (1.16, 1.86, d / 2 + 0.24), m.window, sides=10)
        room.lamp((1.16, 1.80, d / 2 + 0.55), 55, '#ffa048', 0.1)
        firewood(room, m, (-w / 2 - 0.62, 0, 0.1), -90, 3.0, 1.35)
    # A path between small lights leads down to the ice, where a boat lies keel up under snow.
    for k in range(4):
        x, z = CABIN[0] + 2.2 + 0.35 * k + (0.9 if k % 2 else 0), CABIN[2] + 2.9 + 0.75 * k
        y = float(land(np.array([x]), np.array([z]))[0])
        room.lathe([(0.10, 0), (0.12, 0.26), (0, 0.26)], (x, y, z), m.window, sides=10)
        room.lamp((x, y + 0.45, z), 16, '#ffa048', 0.1)
    with leaning(room, (CABIN[0] - 4.4, 0.12, CABIN[2] + 3.9), turn=62):
        points = []
        for k in range(9):
            s = k / 8
            half = 0.62 * math.sin(math.pi * (0.06 + 0.88 * s)) ** 0.6
            points += [
                (-half, 0, 3.0 * (s - 0.5)),
                (0, 0.55 * math.sin(math.pi * (0.1 + 0.8 * s)) ** 0.4, 3.0 * (s - 0.5)),
                (half, 0, 3.0 * (s - 0.5)),
            ]
        faces = [(3 * i + k, 3 * i + k + 1, 3 * i + k + 4, 3 * i + k + 3) for i in range(8) for k in range(2)]
        room.add(upward(room.mesh(points, faces)), (0, 0, 0), m.snow, smooth=50)


def scale_of_the_picture(room):
    """The far picture is kept on the scale of the brightest two thousandth of it, and the lit windows are less than
    that. So a strip as bright as they are lies where the shore behind the visitor hides it. It lights nothing."""
    n, r = 60, 9.0
    ring = [(EYE[0] + r * sin(360 * k / n), EYE[2] + r * cos(360 * k / n)) for k in range(-10, 11)]
    y0, y1 = EYE[1] - r * math.tan(math.radians(13.8)), EYE[1] - r * math.tan(math.radians(12.4))
    points = [(x, y, z) for x, z in ring for y in (y0, y1)]
    faces = [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(len(ring) - 1)]
    mesh = room.mesh(points, faces)
    room.add(mesh, (0, 0, 0), shining(room, '#ffffff', 1.25))


def palette_far(room):
    return SimpleNamespace(
        snow=snowy(room, 'far snow'),
        needles=room.mottled('#1d2f2a', '#121e1d', scale=2, amount=0.8, rough=0.9),
        trunk=room.paint('#2a2220', 0.9),
        bark=room.mottled('#c9d0d8', '#6d737c', scale=5, amount=0.6, rough=0.9),
        rime=room.paint('#dfe8f5', 0.8),
        straw=room.mottled('#cdc8bd', '#9c9382', scale=3, amount=0.8, rough=0.9),
        log=room.mottled('#5b3a26', '#33201a', scale=5, amount=0.8, rough=0.8),
        pile=room.paint('#2b221d', 0.8),
        red=room.paint('#7a2f23', 0.6),
        trim=room.paint('#d8d2c6', 0.7),
        stone=room.mottled('#6c6f75', '#44474d', scale=3, amount=0.8, rough=0.9),
        cut=room.mottled('#b08a5e', '#7d5a38', scale=9, amount=0.8, rough=0.9),
        window=shining(room, (1.0, 0.56, 0.20), 1.25),
    )


# --- light -----------------------------------------------------------------------------------------------------------


def lights(room):
    # What metal and ice throw on from lamps as small as these would come out as single bright dots.
    bpy.context.scene.cycles.caustics_reflective = False
    # The stars and the snow under them: from all round, and a little stronger from the left behind the visitor.
    room.sky('#1f4a80', 0.55)
    room.sun((0.80, -0.62, -0.42), 0.42, '#8fbdf0', 0.22)
    with room.layer('aurora'):
        # It stands high in the north. So level snow and roofs are the greenest, and what faces the visitor stays dark.
        room.sun((0.08, -1, 0.50), 0.42, '#8df7c0', 0.75)
        # Lower curtains over the mountains, which every board with ice on it mirrors.
        room.panel_light((-8, 30, -52), (0, 0, -2), 6000, 80, 16, '#7df5b8')
    with room.layer('crystals'):
        # From the two places where the largest of them grow: from low down, for long shadows over the snow, and from
        # their upper halves, for the boards.
        room.lamp((CRYSTALS[0], 0.42, CRYSTALS[2]), 70, '#a3e2ff', 0.35)
        room.lamp((CRYSTALS[0], 1.15, CRYSTALS[2] - 0.1), 80, '#a3e2ff', 0.35)
        room.lamp((-1.1, 0.30, -3.6), 55, '#a3e2ff', 0.28)
        room.lamp((3.0, 0.15, -3.0), 14, '#a3e2ff', 0.2)


def lights_below(room, hidden):
    """The far land goes on under the snow near by, where no light reaches it. Whoever looks from higher up sees it
    beside that snow all the same. So it has the lights of the sky once more for itself, which nothing but itself can
    shade."""
    alone = bpy.data.collections.new('hidden land')
    alone.objects.link(hidden)
    # What it throws back up would come down on it again from the snow just above it, and make it too bright.
    hidden.visible_diffuse = False
    # A little weaker than theirs: the forest takes some of the light from the land beside it.
    ours = [room.sun((0, -1, 0), 0.48 * math.pi, '#1f4a80', 1.5), room.sun((0.80, -0.62, -0.42), 0.36, '#8fbdf0', 0.22)]
    with room.layer('aurora'):
        ours += [room.sun((0.08, -1, 0.50), 0.19, '#8df7c0', 0.75), room.sun((8, -30, 50), 0.22, '#7df5b8', 0.3)]
    for lamp in ours:
        lamp.light_linking.receiver_collection = lamp.light_linking.blocker_collection = alone


def build(room):
    room.eye, room.target = EYE, (0, 1.54, 0)
    # As far as a visitor who looks round is likely to go, so that nothing is hollow from the side of the lake.
    room.inside = (-3.6, -5.6, 3.6, 5.0)
    # The flames need no more, and on a finer scale the dark woods keep their colours in the compressed picture.
    room.headroom = 2.0
    m = palette(room)

    painting = deck_painting()
    jetty(room, m, (painting, painting.picture()))
    ashore = shore_painting()
    ashore = ashore, ashore.picture()
    deck_snow(room, m, ashore)
    icicles(room)
    bell_post(room, m)
    frosted_post(room)
    tripod(room, m)
    camera_bag(room, m)
    rope_coil(room, m)
    sled(room, m)
    crate(room, m)
    shovel(room, m)
    for k, (x, y, z, h) in enumerate(LANTERNS):
        lantern(room, m, (x, y, z), h, k, 16 if z < 0.6 else 12 if z < LAND else 10)
        if z < LAND and y < 0.3:
            pillow(
                room,
                circle(0.36 * h + 0.06, 13, (x, z)),
                -0.012,
                y + 0.028,
                m.snow,
                seed=k,
                uneven=0.25,
                step=0.045,
                on=0,
                detail=0.8,
            )
    boat(room, m)
    skis(room, m)
    reeds(room, (-5.6, -4.6), 42, 3, 0.9, 1.0)
    reeds(room, (4.9, -5.2), 36, 4, 0.8, 0.95)
    boulder(room, m, (-3.1, -8.2), (0.95, 0.62, 0.75), 5)
    boulder(room, m, (-2.1, -8.9), (0.5, 0.40, 0.45), 6)
    boulder(room, m, (4.6, -9.6), (1.3, 0.80, 0.95), 8)
    ground_near(room, ashore)
    hut(room, m)
    trees_near(room, m)
    with room.far():
        room.haze('#25406e', 45, 2100, 0.85, 0.55, height=260)
        far = palette_far(room)
        hidden = ground_far(room)
        mountains(room)
        forest(room, far)
        birches_far(room, far)
        lakeside(room, far)
        cabin(room, far)
        scale_of_the_picture(room)
    lights(room)
    lights_below(room, hidden)
