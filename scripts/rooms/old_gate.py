"""The old gate: a ruined courtyard in the woods by moonlight, and a stone arch in it that still opens.

Fire, the other world in the arch, its signs, the mist and the sky are drawn by the app, in `shows/OldGate.tsx`. The
numbers below are where it draws them, so one changes only together with the other.

The Moon stands behind the gate to the right, so its light comes toward the visitor over the stones, and what faces the
visitor has only the light of the sky, until the fires and the gate add theirs.

It is baked with `--samples 200 --layer-size 2560 --quality 51`: then the light of the fires and of the gate is as fine
as the stones that it falls on, and all its files together stay below 4 MB.
"""

import math
import random
from types import SimpleNamespace

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, noise
from mathutils.geometry import delaunay_2d_cdt, intersect_line_line_2d

from kit import Nodes, place
from nature import fir, rock

cos = lambda a: math.cos(math.radians(a))
sin = lambda a: math.sin(math.radians(a))

# The middle of the threshold, and the arch over it: half its width, how high its straight sides are, how wide its ring
# of stones is, and how deep.
GATE = (0, 0.3, -4.2)
HALF, SPRING, RING, DEPTH = 1.1, 2.1, 0.5, 0.8
STONES = 11
FRONT = GATE[2] + DEPTH / 2
# The hollows for the signs: how far from the middle of the round part or of the opening, half their width, how deep,
# and how high those on the straight sides are.
SIGNS, SIGN, SUNK = 1.35, 0.13, 0.02
SIGNS_BELOW = (0.65, 1.35, 2.05)
# The two fire bowls: their middle, the height of the rim, and of the coals.
BOWLS = ((-1.18, -2.9), (1.18, -2.9))
RIM, COALS, BOWL = 1.0, 0.95, 0.32
# The marker stone, which way it is turned, and the hollow for a palm on it.
MARKER, MARKER_TURN, PALM = (-2.25, 0, -2.95), 36, (-2.1, 1.08, -2.76)
TABLE, TABLE_TURN = (-2.33, 0, -0.53), 19.6
SEAT, SEAT_TURN = (2.3, 0, -0.42), -25
COLUMN = (3.5, 0, -2.7)
# The steps before the arch, as (width, depth, height). Both have the same middle.
STEPS = ((4.4, 1.7, 0.15), (3.8, 1.3, 0.3))
# Where the paving ends: left, back, right, front. The path to the gate is this wide to each side.
YARD, PATH = (-4.5, -5.6, 4.5, 4.7), 1.2
# Where the room's own ground ends, and what is `far` begins: the middle of a circle (x, z) and its radius.
NEAR = (0, 1.3, 10.1)
# The joints between the flagstones lie this deep.
JOINT = -0.014
# Which way the Moon's light goes.
MOONLIGHT = (-2.6, -3.0, 5.4)
# The visitor's eye, and which way the light of the other world's sun goes when it comes through the gate.
EYE = Vector((0, 1.6, 2.9))
AFTERNOON = Vector((0.37, -0.44, 0.82))
# What lies burning in both bowls: how each log is turned, how high its middle is over the coals, its radius and length.
LOGS = (
    (-7.0, ((11.6, 0.045, 0.036, 0.50), (88.6, 0.075, 0.031, 0.46), (135.7, 0.10, 0.028, 0.42))),
    (-10.9, ((31.1, 0.045, 0.036, 0.50), (76.0, 0.075, 0.031, 0.46), (150.9, 0.10, 0.028, 0.42))),
)


# --- shapes ---------------------------------------------------------------------------------------------------------


def spread(a, b, n):
    return [a + (b - a) * i / n for i in range(n + 1)]


def over(a, b, v):
    """0 at `a` and 1 at `b`, smooth between them and level beyond."""
    t = max(0, min(1, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)


def own(room, mesh, at, mat, **how):
    """Adds a stone that has a place of its own in the patterns of its surface, so that no two look alike.

    Its points are moved by whole eights of metres and the part is moved back by as many. `weathered` reads the number
    of the eight for the stone's own tint.
    """
    room.stones = getattr(room, 'stones', 0) + 1
    aside = Vector((8 * (room.stones % 40), 8 * (room.stones // 40), 0))
    mesh.transform(Matrix.Translation(aside))
    part = room.add(mesh, at, mat, **how)
    part.matrix_world = part.matrix_world @ Matrix.Translation(-aside)
    return part


def loop_of(outline, step):
    """The outline again, with a point every `step` metres or so."""
    points = []
    for i, a in enumerate(outline):
        b = outline[(i + 1) % len(outline)]
        count = max(1, round((b - a).length / step))
        points += [a.lerp(b, k / count) for k in range(count)]
    return points


def within(p, outline):
    odd = False
    for i, a in enumerate(outline):
        b = outline[i - 1]
        if (a.y > p.y) != (b.y > p.y) and p.x < a.x + (b.x - a.x) * (p.y - a.y) / (b.y - a.y):
            odd = not odd
    return odd


def off_line(p, a, b):
    way = b - a
    t = max(0, min(1, (p - a).dot(way) / max(way.dot(way), 1e-12)))
    return (p - a - t * way).length


def off_edge(p, outline):
    return min(off_line(p, a, outline[i - 1]) for i, a in enumerate(outline))


def filled(rim, holes, inner):
    """Triangles between an outline and the holes in it, with the `inner` points in them. Their numbers count the points
    of the outline first, then those of each hole, then the inner ones."""
    given = [*rim, *(p for hole in holes for p in hole), *inner]
    edges, first = [], 0
    for ring in (rim, *holes):
        edges += [(first + i, first + (i + 1) % len(ring)) for i in range(len(ring))]
        first += len(ring)
    points, _, faces, olds, _, _ = delaunay_2d_cdt(given, edges, [], 0, 1e-6)
    number = [old[0] if old else None for old in olds]
    kept = []
    for face in faces:
        middle = sum((points[k] for k in face), Vector((0, 0))) / len(face)
        if None in (number[k] for k in face) or not within(middle, rim) or any(within(middle, hole) for hole in holes):
            continue
        a, b, c = (points[k] for k in face)
        turned = (b - a).cross(c - a) < 0
        kept.append(tuple(number[k] for k in (reversed(face) if turned else face)))
    return kept


class Rough:
    """Noise that is another for each stone. All of it is between -1 and 1, near enough."""

    def __init__(self, seed):
        pick = random.Random(seed)
        self.away = Vector([pick.uniform(-40, 40) for _ in range(3)])

    def __call__(self, x, y=0.0, z=0.0, size=1.0):
        return noise.noise(Vector((x, y, z)) / size + self.away)


def crossed(ring):
    """Whether an outline runs through itself."""
    n = len(ring)
    return any(
        intersect_line_line_2d(ring[i], ring[(i + 1) % n], ring[k], ring[(k + 1) % n])
        for i in range(n)
        for k in range(i + 2, n - (i == 0))
    )


def square_hollow(x, y, turn, rough):
    """The rim of a hollow for a sign, turned like that round (x, y), and its floor."""
    rim = []
    for k in range(4):
        c, s = cos(turn + 90 * k), sin(turn + 90 * k)
        for t in (-0.90, -0.4, 0.35, 0.90):
            u, v = SIGN * t, -SIGN - 0.0012 * (1 + rough(t, k, size=0.4))
            rim.append(Vector((x + u * c - v * s, y + u * s + v * c)))
    return rim, [Vector((*(p.lerp(Vector((x, y)), 0.035)), -SUNK)) for p in rim]


def dots_in(outline, holes, wide, pick):
    """Points `wide` apart, more or less, inside an outline and off its edges."""
    dots, xs, ys = [], [p.x for p in outline], [p.y for p in outline]
    for r in range(math.ceil((max(ys) - min(ys)) / wide) + 1):
        for c in range(math.ceil((max(xs) - min(xs)) / wide) + 1):
            p = Vector((min(xs) + wide * (c + 0.5 * (r % 2)), min(ys) + wide * r))
            p += Vector((pick.uniform(-0.2, 0.2), pick.uniform(-0.2, 0.2))) * wide
            if within(p, outline) and all(off_edge(p, ring) > 0.55 * wide for ring in (outline, *holes)):
                dots.append(p)
    return dots


def hewn(
    room, outline, depth, at, mat, seed=1, step=0.08, soft=0.012, chips=2, hollow=None, relief=0.004, sag=None,
    back=True, waves=2, inner=True, fat=0.006, fine=True, **how
):
    """A dressed stone. `outline` is its front, counter-clockwise, on z 0, and it goes back `depth`.

    Its edges are worn round by about `soft`, and in `chips` places something broke off. `relief` is how uneven the
    front is, and it only ever goes back from z 0. `sag(x, y)` wears it down further. `hollow` is (x, y, turn): a
    square hollow for a sign. `waves` is how often its sides are cut across, for their own unevenness. Behind its worn
    edge it is larger than its outline by `fat`, so that the joint between two stones ends there, and is dark. `back`
    can be 'plain', which is a flat one, for what only shows from outside the courtyard. The edge of a stone that is
    not `fine` is one slope and not two.
    """
    pick, rough = random.Random(seed), Rough(seed)
    low = lambda p: -relief * (1 + rough(p.x, p.y, size=0.21)) * 0.8 - (sag(p.x, p.y) if sag else 0)
    holes, floor = [], []
    if hollow:
        rim, floor = square_hollow(*hollow, rough)
        holes = [rim]
    loop = loop_of([Vector(p) for p in outline], step)
    n = len(loop)
    knocks = [(pick.choice(loop), pick.uniform(0.05, 0.14), pick.uniform(0.012, 0.042)) for _ in range(chips)]

    def worn(much):
        """Its outline, again and again, from the rim of the front to the back, with so much of the damage."""
        rings = [[] for _ in range(waves + 3 + (back is True) + fine)]
        for i, p in enumerate(loop):
            a, b = (p - loop[i - 1]).normalized(), (loop[(i + 1) % n] - p).normalized()
            inward = Vector((-a.y - b.y, a.x + b.x)).normalized()
            square = max(0.68, inward.dot(Vector((-a.y, a.x))))
            wear = soft * (1 + 0.8 * rough(p.x, p.y, size=0.11)) * (1.5 if a.dot(b) < 0.8 else 1)
            wear += much * sum(deep * max(0, 1 - (p - c).length / r) ** 0.7 for c, r, deep in knocks)
            wear = min(wear, 0.4 * depth, *((off_edge(p, hole) - 0.016) * square for hole in holes))
            rim, mid = p + inward * (wear / square), p + inward * (0.3 * wear / square)
            top = low(rim)
            row = [(rim, top), *([(mid, top - 0.42 * wear)] if fine else ()), (p - inward * fat, top - 1.15 * wear)]
            for k in range(1, waves + 1):
                z = -depth * k / (waves + 1)
                row.append((p + inward * (0.004 * rough(p.x, p.y, z, size=0.25) - fat), z))
            row.append((p, 0.5 * wear - depth))
            if back is True:
                row.append((p + inward * (wear / square), -depth))
            for ring, (q, z) in zip(rings, row):
                ring.append(Vector((q.x, q.y, z)))
        return rings

    # Two deep chips near a corner can cut through each other. Then less of them has to do.
    for much in (1, 0.7, 0.4, 0):
        rings = worn(much)
        front = [Vector((p.x, p.y)) for p in rings[0]]
        if not crossed(front):
            break
    dots = dots_in(front, holes, step * 1.35, pick) if inner else []
    faces = filled(front, holes, dots)
    points = [*rings[0], *(Vector((*p, low(p))) for hole in holes for p in hole), *(Vector((*p, low(p))) for p in dots)]
    if hollow:
        first, m = len(points), len(floor)
        points += floor
        faces += [(n + k, n + (k + 1) % m, first + (k + 1) % m, first + k) for k in range(m)]
        faces.append(tuple(range(first, first + m)))
    before = 0
    for ring in rings[1:]:
        first = len(points)
        points += ring
        faces += [(first + k, first + (k + 1) % n, before + (k + 1) % n, before + k) for k in range(n)]
        before = first
    if back is True:
        faces.append(tuple(range(before + n - 1, before - 1, -1)))
    elif back:
        first = len(points)
        points += [Vector((*p, 0.02 - depth)) for p in outline]
        faces.append(tuple(range(len(points) - 1, first - 1, -1)))
    return own(room, room.mesh(points, faces), at, mat, **{'smooth': 50, **how})


def moulded(room, w, d, profile, at, mat, seed=1, step=0.09, wear=0.004, **how):
    """A course that goes round a rectangle: its section is (how far out, how high) pairs from the bottom up."""
    rough, rings = Rough(seed), []
    base = loop_of([Vector(p) for p in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2))], step)
    for out, y in profile:
        rings.append([])
        for p in base:
            x = p.x + math.copysign(out, p.x) * (abs(p.x) > w / 2 - 1e-6)
            v = p.y + math.copysign(out, p.y) * (abs(p.y) > d / 2 - 1e-6)
            worn = wear * rough(x, y, v, size=0.08)
            rings[-1].append((x * (1 - worn / w), y + (worn if 0 < y else 0), -v * (1 - worn / d)))
    n = len(base)
    points, faces = [*rings[0], *rings[-1]], [tuple(range(n - 1, -1, -1)), tuple(range(n, 2 * n))]
    corners = [i for i, p in enumerate(base) if abs(p.x) > w / 2 - 1e-6 and abs(p.y) > d / 2 - 1e-6]
    for a, b in zip(corners, [*corners[1:], n]):
        # Each side by itself. A whole frame would take as much of the texture as everything inside it.
        first, wide = len(points), b - a + 1
        points += [ring[i % n] for ring in rings for i in range(a, b + 1)]
        faces += [
            (k + i, k + i + 1, k + wide + i + 1, k + wide + i)
            for k in range(first, first + wide * (len(rings) - 1), wide)
            for i in range(wide - 1)
        ]
    return own(room, room.mesh(points, faces), at, mat, **{'smooth': 45, **how})


# --- surfaces -------------------------------------------------------------------------------------------------------


class Words:
    """A few more words for Blender's shader nodes, on top of those in kit.py."""

    def __init__(self, n):
        self.n = n
        self.shape = n.add('ShaderNodeNewGeometry')
        apart = n.add('ShaderNodeSeparateXYZ')
        n.link(self.shape.outputs['Normal'], apart, 0)
        # How much the surface looks up, and where it is in the room: x to the right, y up, z toward the visitor.
        self.up = apart.outputs['Z']
        spot = n.add('ShaderNodeSeparateXYZ')
        n.link(self.shape.outputs['Position'], spot, 0)
        self.x, self.y = spot.outputs['X'], spot.outputs['Z']
        self.z = self.times(spot.outputs['Y'], -1)
        self.world = self.shape.outputs['Position']
        self.own = n.where()
        apart = n.add('ShaderNodeSeparateXYZ')
        n.link(self.own, apart, 0)
        self.own_x, self.own_y, self.own_z = (apart.outputs[k] for k in 'XYZ')

    def times(self, a, b):
        return self.n.math('MULTIPLY', a, b)

    def plus(self, a, b):
        return self.n.math('ADD', a, b)

    def less(self, a, b):
        return self.n.math('SUBTRACT', a, b)

    def dim(self, color, share):
        node = self.n.add('ShaderNodeVectorMath', operation='SCALE')
        self.n.link(color, node, 0)
        node.inputs['Scale'].default_value = share
        return node.outputs[0]

    def fuzz(self, scale, where=None, detail=5, rough=0.6, bend=0.0, stretch=None):
        """Noise from 0 to 1 with its middle at a half, `scale` lumps to the metre."""
        where = where or self.own
        if stretch:
            longer = self.n.add('ShaderNodeVectorMath', operation='MULTIPLY')
            self.n.link(where, longer, 0)
            longer.inputs[1].default_value = stretch
            where = longer.outputs[0]
        node = self.n.add('ShaderNodeTexNoise', Scale=scale, Detail=detail, Roughness=rough, Distortion=bend)
        self.n.link(where, node, 'Vector')
        return node.outputs[0]

    def cells(self, scale, where=None, feature='F1', result='Distance'):
        node = self.n.add('ShaderNodeTexVoronoi', Scale=scale, feature=feature)
        self.n.link(where or self.own, node, 'Vector')
        return node.outputs[result]

    def part(self, color, which='X'):
        apart = self.n.add('ShaderNodeSeparateXYZ')
        self.n.link(color, apart, 0)
        return apart.outputs[which]

    def number(self):
        """Two numbers from 0 to 1 that a stone from `own` has to itself."""
        middle = self.n.add('ShaderNodeVectorMath', operation='ADD')
        self.n.link(self.own, middle, 0)
        middle.inputs[1].default_value = (4, 4, 4)
        eight = self.n.add('ShaderNodeVectorMath', operation='SNAP')
        self.n.link(middle.outputs[0], eight, 0)
        eight.inputs[1].default_value = (8, 8, 8)
        each = self.n.add('ShaderNodeTexWhiteNoise', noise_dimensions='3D')
        self.n.link(eight.outputs[0], each, 'Vector')
        apart = self.n.add('ShaderNodeSeparateXYZ')
        self.n.link(each.outputs['Color'], apart, 0)
        return apart.outputs['X'], apart.outputs['Y'], each.outputs['Color']

    def hidden(self, far=0.16):
        """1 in the open and 0 deep in a corner."""
        node = self.n.add('ShaderNodeAmbientOcclusion', samples=12)
        node.inputs['Distance'].default_value = far
        return node.outputs['AO']

    def rounded(self, far=0.014):
        """The slope as if every edge were a little round, and how much of an edge there is here."""
        node = self.n.add('ShaderNodeBevel', samples=8)
        node.inputs['Radius'].default_value = far
        dot = self.n.add('ShaderNodeVectorMath', operation='DOT_PRODUCT')
        self.n.link(node.outputs[0], dot, 0)
        self.n.link(self.shape.outputs['Normal'], dot, 1)
        return node.outputs[0], self.n.range(dot.outputs['Value'], 0.985, 0.80)

    def bump(self, height, strength=0.5, deep=0.01, slope=None):
        node = self.n.add('ShaderNodeBump', Strength=strength, Distance=deep)
        self.n.link(height, node, 'Height')
        if slope is not None:
            self.n.link(slope, node, 'Normal')
        self.n.link(node.outputs[0], self.n.shader, 'Normal')


class Stone(Words):
    """Words for old stone. Most of them take the colour so far and give it back with one more thing on it."""

    def __init__(self, n, signs=False, clean=None):
        super().__init__(n)
        self.one, self.two, self.three = self.number()
        self.big, self.mid = self.fuzz(1.9, bend=0.4), self.fuzz(7, bend=0.3)
        self.fine = self.fuzz(26, detail=6, rough=0.68)
        # What is round in stone and on it has no even edge, so its place is shaken a little first.
        self.shaken = self.moved(self.own, self.times(self.less(self.fuzz(38, detail=3), 0.5), 0.05))
        # Nothing grows where the app draws a sign: in the hollows, which are deeper than the front is uneven, and
        # where hands have kept the stone clean.
        self.bare = 1
        if signs:
            self.bare = n.range(n.math('ABSOLUTE', self.plus(self.own_z, SUNK)), 0.004, 0.007)
        if clean:
            self.bare = n.range(self.off(clean[:3]), 0.8 * clean[3], clean[3])
        # Pores and small pits, in patches.
        self.pit = self.times(n.range(self.cells(30, self.shaken), 0.34, 0.16), n.range(self.mid, 0.47, 0.60))
        self.slope, self.edge = self.rounded()
        self.open = self.hidden()
        # Where it is cracked, how thick lies what grows on it, and the grooves that a chisel left.
        self.split = self.growth = self.groove = 0

    def moved(self, where, by):
        node = self.n.add('ShaderNodeVectorMath', operation='ADD')
        self.n.link(where, node, 0)
        self.n.link(by, node, 1)
        return node.outputs[0]

    def off(self, at):
        """How far away a place in the room is, (x, y, z)."""
        node = self.n.add('ShaderNodeVectorMath', operation='DISTANCE')
        self.n.link(self.world, node, 0)
        node.inputs[1].default_value = (at[0], -at[2], at[1])
        return node.outputs['Value']

    def bared(self, light, dark, warm, tint):
        """The stone itself. Some blocks are browner than others, and each is lighter or darker."""
        n, much = self.n, self.plus(self.times(self.big, 0.45), self.times(self.fine, 0.55))
        color = n.blend(dark, light, n.range(much, 0.41, 0.59))
        brown = n.scale(n.rgb('#a08a68'), n.range(self.mid, 0.3, 0.7, 0.5, 1.0))
        color = n.mix(color, brown, n.range(self.two, 0.35, 1, 0, warm))
        color = n.scale(color, n.range(self.one, 0, 1, 1 - tint, 1 + tint))
        return n.scale(color, n.range(self.pit, 0, 1, 1, 0.38))

    def chiselled(self, color, much):
        """Slanting grooves, to the left on one stone and to the right on another, worn away in places."""
        n = self.n
        if not much:
            return color
        along = self.plus(self.times(self.own_x, n.range(self.one, 0.49, 0.51, -1, 1)), self.times(self.own_y, 0.9))
        wave = n.math('SINE', self.plus(self.times(along, 118), self.times(self.mid, 5)))
        deep = self.times(self.bare, n.range(self.fuzz(3.3, detail=2), 0.42, 0.58, 0, 0.13 * much))
        self.groove = self.times(wave, deep)
        return n.scale(color, self.plus(1, self.times(self.groove, 1.6)))

    def dirty(self, color, crust, stain):
        """Dark patches that rain never washes, and streaks where it runs down."""
        n = self.n
        if crust:
            dirt = self.plus(self.times(self.fuzz(4.2, bend=0.9), 0.7), self.times(self.fine, 0.3))
            color = n.scale(color, self.less(1, self.times(self.bare, n.range(dirt, 0.51, 0.58, 0, crust))))
        if stain:
            run = n.range(self.fuzz(1.0, self.world, detail=5, stretch=(7.5, 7.5, 0.55)), 0.50, 0.68)
            color = n.scale(color, self.plus(1, self.times(run, n.range(self.up, 0.5, 0.2, 0, -stain))))
        return color

    def worn(self, color):
        """Pale edges and dark corners."""
        n, bright = self.n, self.dim(color, 1.7)
        color = n.mix(color, bright, self.times(self.edge, n.range(self.fine, 0.35, 0.6, 0.15, 0.75)))
        return n.scale(color, n.range(self.open, 0.15, 0.95, 0.30, 1))

    def cracked(self, color, share):
        """`share` of the blocks have a crack."""
        if not share:
            return color
        n, waves = self.n, self.times(self.less(self.big, 0.5), 0.30)
        bent = self.moved(self.own, self.plus(waves, self.times(self.less(self.fine, 0.5), 0.035)))
        line = n.range(self.cells(1.2, bent, 'DISTANCE_TO_EDGE'), 0.013, 0.004)
        some = self.times(n.range(self.two, share + 0.01, share, 0, 1), n.range(self.big, 0.40, 0.48))
        self.split = self.times(line, some)
        return n.scale(color, n.range(self.split, 0, 1, 1, 0.28))

    def lichened(self, color, much):
        """Round patches with paler rims, large and small, and here and there a yellow one."""
        n = self.n
        if not much:
            return color
        for scale, tone, share, rare in (
            (5, '#b9bfa6', 0.75, 0.61), (8, '#c4c9b1', 0.80, 0.59), (13, '#cbcdb8', 0.85, 0.57),
            (11, '#c08f33', 0.80, 0.65),
        ):
            off = self.cells(scale, self.shaken)
            size = n.range(self.part(self.cells(scale, self.shaken, result='Color')), 0.35, 1, 0.10, 0.46)
            spot = self.times(n.range(self.less(off, size), 0.0, -0.06), self.bare)
            rim = n.range(n.math('DIVIDE', off, size), 0.45, 0.95, 0.62, 1.1)
            rare -= 0.09 * much
            here = self.times(spot, n.range(self.fuzz(2.1 + 0.13 * scale, detail=2), rare, rare + 0.05))
            pale = n.scale(n.rgb(tone), self.times(rim, n.range(self.fine, 0.3, 0.7, 0.75, 1.15)))
            color = n.mix(color, pale, self.times(here, share))
            self.growth = self.plus(self.growth, self.times(here, 0.12))
        return color

    def mossy(self, color, much, low, path):
        """Moss on what looks up and in what is hidden, more of it `low` over the ground, and none on the `path`."""
        n = self.n
        lying = self.plus(self.times(self.up, 0.75), self.times(self.less(self.mid, 0.5), 1.7))
        lying = self.plus(lying, self.times(self.less(self.big, 0.5), 1.3))
        lying = self.plus(lying, self.times(self.less(1, self.open), 0.7))
        lying = self.plus(lying, self.times(self.split, 0.25))
        if low:
            lying = self.plus(lying, n.range(self.y, 0.5, 0.0, 0, 0.42))
        green = n.range(lying, 1.15 - 0.85 * much, 1.30 - 0.85 * much)
        if path:
            green = self.times(green, n.range(n.math('ABSOLUTE', self.x), 0.7, 1.5))
        tuft = self.fuzz(75, self.world, detail=3)
        self.growth = self.plus(self.growth, self.times(green, n.range(tuft, 0.3, 0.7, 0.5, 1.6)))
        return n.mix(color, n.blend('#22330f', '#66852f', n.range(tuft, 0.3, 0.7)), green)

    def smoked(self, color, soot, ash):
        n = self.n
        for x, y, z, far in soot:
            off = self.plus(self.off((x, y, z)), self.times(self.less(self.mid, 0.5), 0.9))
            color = n.mix(color, n.rgb('#15120f'), n.range(off, far, far * 0.35, 0, 0.72))
        for x, z in ash:
            square = lambda v: n.math('POWER', v, 2)
            off = n.math('SQRT', self.plus(square(self.less(self.x, x)), square(self.less(self.z, z))))
            fall = n.range(self.plus(off, self.times(self.less(self.mid, 0.5), 0.7)), 0.62, 0.10)
            color = n.mix(color, n.blend('#2c2824', '#99928a', n.range(self.fine, 0.35, 0.65)), self.times(fall, 0.8))
            bits = self.times(n.range(self.cells(30, self.world), 0.30, 0.22), n.range(fall, 0.15, 0.6))
            color = n.mix(color, n.rgb('#0b0908'), bits)
        return color

    def jointed(self, color, rough):
        """What is lower than the floor is earth between the flagstones, with moss on it."""
        n, joint = self.n, self.n.range(self.y, -0.003, -0.009)
        soil = n.blend('#17140e', '#39301f', n.range(self.fine, 0.35, 0.65))
        green = n.blend('#1f3010', '#5b7a30', n.range(self.fuzz(60, self.world), 0.35, 0.65))
        soil = n.mix(soil, green, n.range(self.fuzz(2.3, self.world), 0.38, 0.52))
        return n.mix(color, soil, joint), self.plus(rough, self.times(joint, 0.2))

    def relief(self):
        """How high it is. Nothing in it is finer than a centimetre, which is what the texture can hold."""
        grain = self.fuzz(24, detail=1.5, rough=0.5)
        height = self.plus(self.times(grain, 0.65), self.times(self.mid, 0.55))
        height = self.less(height, self.plus(self.times(self.pit, 0.40), self.times(self.split, 0.5)))
        return self.plus(self.plus(height, self.times(self.growth, 0.35)), self.groove)

    def leaning(self, much):
        """Its slope, with the front of each block turned a little its own way."""
        n = self.n
        if not much:
            return self.slope
        lean = n.add('ShaderNodeVectorMath', operation='SUBTRACT')
        n.link(self.three, lean, 0)
        lean.inputs[1].default_value = (0.5, 0.5, 0.5)
        turned = n.add('ShaderNodeVectorMath', operation='MULTIPLY_ADD')
        n.link(lean.outputs[0], turned, 0)
        turned.inputs[1].default_value = (much, much, much)
        n.link(self.slope, turned, 2)
        straight = n.add('ShaderNodeVectorMath', operation='NORMALIZE')
        n.link(turned.outputs[0], straight, 0)
        return straight.outputs[0]


def weathered(
    room, key, light, dark, moss=0.45, lichen=0.4, tint=0.3, bump=0.55, soot=(), smooth=0.0, tilt=0.0, stain=0.5,
    paved=False, warm=0.4, cracks=0.3, ash=(), crust=0.5, tooled=0.0, clean=None
):
    """Old stone. Each block has its own tone, its edges are worn pale, dirt sits in its corners and rain has run down
    it.

    `moss` is, from 0 to 1, how much of what looks up is green, and of what is hidden or near the ground. `lichen` is
    the same for pale and yellow spots. `tilt` is how much the front of each block leans its own way, which is what
    makes a wall or a floor of them come alive. `smooth` is how polished it is where people walk, along the path to the
    gate. Where it is `paved`, all below the floor is joints, with earth and moss in them. `warm` is how brown the
    brownest of the blocks are, and `cracks` the share of blocks that have one. `ash` is the (x, z) of the fires that
    ash and bits of charcoal have fallen from, and `soot` the (x, y, z, radius) of where smoke has blackened it.
    `crust` is how dark the patches are that rain never washes, and `tooled` how much is left of the mason's chisel on
    stones with signs. `clean` is the (x, y, z, radius) of a place that hands have kept free of all that.
    """

    def build(n):
        w = Stone(n, tooled > 0, clean)
        color = w.dirty(w.chiselled(w.bared(light, dark, warm, tint), tooled), crust, stain)
        color = w.lichened(w.cracked(w.worn(color), cracks), lichen)
        color = w.smoked(w.mossy(color, moss, not paved, smooth > 0), soot, ash)
        rough = n.range(w.fine, 0.3, 0.7, 0.92, 0.74)
        if smooth:
            polished = w.times(n.range(n.math('ABSOLUTE', w.x), 1.35, 0.55), n.range(w.mid, 0.35, 0.6, 0.35, 1))
            rough = w.less(rough, w.times(polished, smooth))
        if paved:
            color, rough = w.jointed(color, rough)
        n.color(color)
        n.link(rough, n.shader, 'Roughness')
        w.bump(w.relief(), bump, 0.022, w.leaning(tilt))

    return room.nodes(('weathered', key), build, light, 0.85)


def trodden(w):
    """1 on the path that goes on into the wood behind the visitor, and 0 beside it."""
    n, on = w.n, w.less(w.z, 5)
    bend = w.times(w.plus(w.times(on, 0.05), 0.02), n.math('SINE', w.times(on, 0.33)))
    off = n.math('ABSOLUTE', w.less(w.x, w.plus(1.05, w.plus(w.times(on, -0.03), bend))))
    edge = w.plus(off, w.times(w.less(w.fuzz(1.6, w.world), 0.5), 0.9))
    return w.times(n.range(edge, 0.72, 0.34), n.range(w.z, 4.4, 5.3))


def earth(room):
    """The ground of the wood: soil with needles and dry leaves on it, moss in cushions, and short grass."""

    def build(n):
        w = Words(n)
        big, mid, fine = w.fuzz(0.6, w.world), w.fuzz(3.2, w.world, bend=0.6), w.fuzz(30, w.world, detail=5, rough=0.7)
        color = n.blend('#1a150f', '#51412c', n.range(fine, 0.32, 0.66))
        blade = w.fuzz(1.0, w.world, detail=4, rough=0.6, stretch=(34, 11, 34))
        fresh = n.blend('#17290d', '#5f7d33', n.range(blade, 0.32, 0.68))
        dry = n.blend('#2b2812', '#8c8548', n.range(blade, 0.32, 0.68))
        green = n.mix(fresh, dry, n.range(w.fuzz(1.2, w.world), 0.50, 0.64, 0, 0.75))
        grown = n.range(w.plus(w.times(big, 0.5), w.times(mid, 0.5)), 0.44, 0.53)
        color = n.mix(color, green, grown)
        cushion = n.range(w.cells(3.6, w.world, 'SMOOTH_F1'), 0.62, 0.08)
        moss = w.times(n.range(cushion, 0.30, 0.50), n.range(w.fuzz(0.8, w.world, detail=2), 0.50, 0.57))
        color = n.mix(
            color,
            n.blend('#27400f', '#6d8a34', n.range(w.plus(w.times(fine, 0.4), w.times(cushion, 0.6)), 0.35, 0.75)), moss,
        )
        # Dry leaves have gathered in the hollows.
        leaf = w.times(
            n.range(w.cells(14, w.world), 0.36, 0.26),
            n.range(w.plus(w.times(big, -0.6), w.times(mid, -0.4)), -0.49, -0.42),
        )
        color = n.mix(color, n.blend('#3a2110', '#a56c32', w.part(w.cells(14, w.world, result='Color'))), leaf)
        path = trodden(w)
        color = n.mix(color, n.blend('#2f261b', '#7a6750', n.range(fine, 0.3, 0.7)), path)
        n.color(color)
        height = w.plus(
            w.plus(w.times(mid, 0.9), w.times(blade, w.times(grown, 0.7))), w.times(moss, w.times(cushion, 1.3))
        )
        w.bump(w.plus(w.times(height, n.range(path, 0, 1, 1, 0.3)), w.times(leaf, 0.35)), 0.9, 0.06)

    return room.nodes('earth', build, '#2d2a1e', 0.95)


def bark(room, key, light, dark, moss=0.4):
    def build(n):
        w = Words(n)
        ridge = w.fuzz(13, detail=5, rough=0.6, bend=0.9, stretch=(1, 0.17, 1))
        fine, big = w.fuzz(34, detail=4), w.fuzz(2.2)
        split = n.range(n.math('ABSOLUTE', w.less(ridge, 0.5)), 0.0, 0.07)
        color = n.blend(dark, light, w.times(split, n.range(w.plus(w.times(big, 0.5), w.times(fine, 0.5)), 0.36, 0.62)))
        pale = w.times(n.range(w.fuzz(5, bend=0.8), 0.57, 0.62), n.range(split, 0.3, 0.8))
        color = n.mix(color, n.rgb('#9aa08a'), w.times(pale, 0.55))
        green = n.range(w.plus(big, w.times(w.y, -0.09)), 0.62 - 0.25 * moss, 0.72 - 0.25 * moss)
        color = n.mix(color, n.blend('#1b2a10', '#4c6829', n.range(fine, 0.3, 0.7)), green)
        n.color(color)
        w.bump(w.plus(w.times(split, 0.8), w.times(fine, 0.35)), 1.0, 0.035)

    return room.nodes(('bark', key), build, light, 0.9)


def leafage(room, key, light, dark, dry=None, rough=0.7):
    """Leaves: each has its own green, and light shines through them."""

    def build(n):
        w, tree = Words(n), n.tree
        each = w.shape.outputs['Random Per Island']
        color = n.blend(dark, light, n.range(w.plus(w.times(each, 0.7), w.times(w.fuzz(40, w.world), 0.3)), 0.1, 0.8))
        if dry:
            color = n.mix(color, n.rgb(dry), n.range(each, 0.90, 0.93, 0, 0.8))
        n.color(color)
        n.shader.inputs['Specular IOR Level'].default_value = 0.10
        through, both = n.add('ShaderNodeBsdfTranslucent'), n.add('ShaderNodeMixShader')
        n.link(w.dim(color, 1.25), through, 'Color')
        both.inputs[0].default_value = 0.42
        tree.links.new(n.shader.outputs[0], both.inputs[1])
        tree.links.new(through.outputs[0], both.inputs[2])
        tree.links.new(both.outputs[0], tree.nodes['Material Output'].inputs['Surface'])

    return room.nodes(('leafage', key), build, light, rough)


def forged(room):
    """Wrought iron: black, uneven under the hammer, with rust where water stays."""

    def build(n):
        w = Words(n)
        blow, fine = w.fuzz(28, w.world, detail=2), w.fuzz(60, w.world)
        rust = n.range(w.fuzz(11, w.world, detail=6), 0.50, 0.64)
        _, edge = w.rounded(0.006)
        color = n.mix(
            n.blend('#2c2a29', '#4d4a47', blow), n.blend('#5c3018', '#8b4c24', n.range(fine, 0.35, 0.65)),
            w.times(rust, 0.75),
        )
        n.color(n.mix(color, n.rgb('#a19a92'), w.times(edge, 0.55)))
        n.link(n.range(rust, 0, 1, 0.75, 0.15), n.shader, 'Metallic')
        n.link(n.range(rust, 0, 1, 0.42, 0.85), n.shader, 'Roughness')
        w.bump(w.plus(blow, w.times(fine, 0.4)), 0.45, 0.012)

    return room.nodes('forged', build, '#3b3836', 0.5)


def embers(room):
    """The coals: grey ash and black crust while the fire is out, and with it light from every crack."""

    def build(n):
        w = Words(n)
        crack, lump = w.cells(34, w.world, 'DISTANCE_TO_EDGE'), w.fuzz(12, w.world)
        n.color(n.blend('#0e0c0b', '#6c6660', n.range(w.plus(w.fuzz(30, w.world), w.times(w.up, 0.15)), 0.5, 0.72)))
        hot = w.plus(n.range(crack, 0.16, 0.0), n.range(lump, 0.42, 0.66, 0, 0.9))
        glow = n.mix(n.rgb((0.10, 0.004, 0.0)), n.rgb((1.0, 0.20, 0.012)), n.range(hot, 0.15, 0.7))
        n.link(n.mix(glow, n.rgb((1.0, 0.50, 0.09)), n.range(hot, 0.75, 1.4)), n.shader, 'Emission Color')
        n.shader.inputs['Emission Strength'].default_value = 1.6

    mat = room.nodes('embers', build, '#1a1412', 0.95)
    mat['layer'] = 'fire'
    return mat


def candle(room):
    """The flame of the lantern: dim and blue at the wick, pale over it, and orange toward its tip."""

    def build(n):
        up = n.range(Words(n).y, 0.790, 0.896)
        foot = n.blend('#4457a8', '#ffe6ae', n.range(up, 0.02, 0.26))
        n.link(n.mix(foot, n.rgb('#ff8c2e'), n.range(up, 0.42, 1.0)), n.shader, 'Emission Color')
        n.shader.inputs['Emission Strength'].default_value = 1

    return room.nodes('candle', build, '#000000', 0.5)


def charred(room):
    """A burnt log: black scales, white at their edges, and red between them on the side that lies in the coals."""

    def build(n):
        w = Words(n)
        scale = w.cells(26, None, 'DISTANCE_TO_EDGE')
        ash = n.range(w.fuzz(9), 0.52, 0.68)
        n.color(n.mix(n.blend('#070606', '#1f1b19', n.range(scale, 0.02, 0.2)), n.rgb('#8a837b'), w.times(ash, 0.6)))
        deep = w.times(
            n.range(scale, 0.09, 0.0), n.range(w.plus(w.y, w.times(w.fuzz(8), 0.12)), COALS + 0.18, COALS + 0.03)
        )
        n.link(n.mix(n.rgb((0, 0, 0)), n.rgb((1.0, 0.22, 0.015)), deep), n.shader, 'Emission Color')
        n.shader.inputs['Emission Strength'].default_value = 1.5
        w.bump(scale, 0.7, 0.03)

    mat = room.nodes('charred', build, '#141110', 0.9)
    mat['layer'] = 'fire'
    return mat


def woollen(room):
    """A red blanket with pale stripes near both ends, and the ribs of its weave."""

    def build(n):
        w = Words(n)
        off = n.math('ABSOLUTE', w.own_x)
        fluff = w.fuzz(60, detail=3)
        red = n.blend('#5d1a16', '#96352b', n.range(w.plus(w.times(fluff, 0.6), w.times(w.fuzz(9), 0.4)), 0.3, 0.7))
        stripe = lambda at, half: n.range(n.math('ABSOLUTE', w.less(off, at)), half, half * 0.7)
        color = n.mix(red, n.rgb('#c9b591'), w.times(stripe(0.215, 0.012), 0.9))
        color = n.mix(color, n.rgb('#c9b591'), w.times(stripe(0.180, 0.004), 0.9))
        color = n.mix(color, n.rgb('#241a1c'), w.times(stripe(0.247, 0.009), 0.8))
        n.color(color)
        n.shader.inputs['Sheen Weight'].default_value = 0.4
        ribs = n.math('SINE', w.times(w.own_x, 900))
        w.bump(w.plus(w.times(ribs, 0.25), fluff), 0.5, 0.004)

    return room.nodes('woollen', build, '#8c2f27', 0.95)


def palette(room):
    near = [(x, 1.55, FRONT, 0.62) for x, _ in BOWLS]
    return SimpleNamespace(
        gate=weathered(
            room, 'gate', '#ada693', '#67645a', moss=0.54, lichen=0.85, tint=0.24, bump=0.75, soot=near, tilt=0.06,
            warm=0.34, cracks=0, crust=0.45, tooled=1,
        ),
        step=weathered(
            room, 'step', '#9b9885', '#65645a', moss=0.58, lichen=0.45, tint=0.16, bump=0.55, smooth=0.38, stain=0.3,
            warm=0.25, cracks=0.4, ash=BOWLS,
        ),
        paving=weathered(
            room, 'paving', '#989e8c', '#565c50', moss=0.46, lichen=0.5, tint=0.27, bump=0.55, smooth=0.42, tilt=0.12,
            stain=0, paved=True, warm=0.22, cracks=0.36, ash=BOWLS,
        ),
        ruin=weathered(
            room, 'ruin', '#9d9b87', '#55554b', moss=0.70, lichen=0.9, tint=0.3, bump=0.8, tilt=0.09, warm=0.38
        ),
        column=weathered(
            room, 'column', '#bbb4a0', '#76725f', moss=0.54, lichen=0.8, tint=0.12, bump=0.6, warm=0.25, cracks=0,
            crust=0.35,
        ),
        rubble=weathered(room, 'rubble', '#8d8b79', '#5a584d', moss=0.55, lichen=0.6, tint=0.3, bump=0.6),
        marker=weathered(
            room, 'marker', '#8a8a7e', '#4b4c48', moss=0.56, lichen=0.8, tint=0.0, bump=0.7, warm=0.2, cracks=0,
            clean=(*PALM, 0.17),
        ),
        earth=earth(room), iron=forged(room), coal=embers(room), log=charred(room),
        bark=bark(room, 'oak', '#6d604e', '#231d17'),
        ivy=leafage(room, 'ivy', '#6d9440', '#2a4a1e', dry='#9a7432'),
        fern=leafage(room, 'fern', '#7c9c46', '#3a5e26', dry='#9a7638'),
        grass=leafage(room, 'grass', '#93a656', '#48662a', dry='#b09a5e'),
        litter=leafage(room, 'litter', '#9a6430', '#4a2c17', dry='#b88a3c', rough=0.75),
        vine=room.mottled('#5b4a36', '#352a1e', 20, 0.8, 0.9),
        oak=room.wood('#8f6b45', '#4c3420', along='x', rough=0.6),
        oak_up=room.wood('#8f6b45', '#4c3420', along='y', rough=0.6),
        split=room.wood('#b08a5c', '#7a5733', along='z', rough=0.8),
        rind=room.mottled('#55463a', '#2a211b', 18, 0.9, 0.95), brass=room.metal('#c99a45', 0.32),
        gilt=room.paint('#b98a3e', 0.35, coat=0.5), leather=room.mottled('#8d5b31', '#57351c', 16, 0.85, 0.5),
        strap=room.mottled('#4a2d1a', '#2a190e', 16, 0.8, 0.5), wool=woollen(room),
        paper=room.mottled('#d8c69c', '#b89d6c', 9, 0.8, 0.9),
        clay=room.mottled('#5b7480', '#3f5661', 12, 0.7, 0.4, coat=0.3), dark=room.paint('#0d0c0b', 0.7),
        flame=candle(room),
    )


# --- the gate -------------------------------------------------------------------------------------------------------


def arch(room, m):
    """Seventeen stones and two courses, each cut by itself. Nothing on them stands out before z -3.80."""
    x, y, z = GATE
    pick = random.Random(5)
    for side in (-1, 1):
        middle = side * (HALF + RING / 2)
        moulded(
            room, RING, DEPTH, [(0.05, 0), (0.05, 0.085), (0.036, 0.105), (0.006, 0.124)], (middle, y, z), m.gate,
            seed=3 + side, step=0.13, detail=1.5,
        )
        # The stones touch behind their worn edges, so that no light comes through a joint.
        for k, (low, high) in enumerate(((0.42, 1.0), (1.0, 1.7), (1.7, 2.334))):
            w, h = RING / 2 - 0.002, high - low + 0.001
            outline = [(-w, 0), (w, 0), (w, h), (-w, h)]
            how = dict(
                seed=20 + 3 * side + k, hollow=(0, SIGNS_BELOW[k] - low, 0), detail=1.5, relief=0.004, waves=0,
                inner=False,
            )
            if side < 0 and k == 1:
                # The crack: a corner of this stone broke off long ago and has slipped a little.
                crack = [(w, 0.17), (0.17, 0.155), (0.155, 0.09), (0.09, 0.055), (0.075, 0)]
                hewn(
                    room, [(-w, 0), *reversed(crack), (w, h), (-w, h)], DEPTH, (middle, low, FRONT), m.gate, chips=1,
                    **how,
                )
                how['hollow'] = None
                hewn(
                    room, [(px + 0.006, py - 0.007) for px, py in crack] + [(w, 0)], DEPTH - 0.01,
                    (middle + 0.004, low, FRONT - 0.006), m.gate, chips=0, step=0.06, **how,
                )
                continue
            hewn(room, outline, DEPTH, (middle, low, FRONT), m.gate, chips=pick.choice((2, 3, 4)), **how)
        # The thin ledge that the round part starts from.
        moulded(
            room, RING, DEPTH,
            [(0.004, 0), (0.022, 0.006), (0.030, 0.022), (0.052, 0.036), (0.052, 0.066), (0.044, 0.073)],
            (middle, y + 2.03, z), m.gate, seed=9 + side, step=0.12, detail=1.5,
        )
    for i in range(STONES):
        a, b = math.pi * i / STONES, math.pi * (i + 1) / STONES
        key, less = i == STONES // 2, -0.0006
        inner = HALF - (0.03 if key else pick.uniform(-0.004, 0.006))
        outer = HALF + RING + (0.10 if key else pick.uniform(-0.035, 0.03))
        at = lambda r, t, e: (r * math.cos(t) - e * math.sin(t), r * math.sin(t) + e * math.cos(t))
        arc = lambda r, n: [
            at(r, a + (b - a) * k / n, less if k == 0 else -less if k == n else 0) for k in range(n + 1)
        ]
        middle = (a + b) / 2
        hewn(
            room, [*arc(outer, 5), *reversed(arc(inner, 4))], DEPTH + (0.03 if key else 0), (x, y + SPRING, FRONT),
            m.gate, seed=60 + i, hollow=(SIGNS * math.cos(middle), SIGNS * math.sin(middle), math.degrees(middle) - 90),
            chips=pick.choice((2, 3, 4)), relief=0.004, waves=0, inner=False, detail=1.5,
        )


def steps(room, m):
    """Two steps, of long stones. Feet have hollowed them in the middle."""
    _, _, z = GATE
    worn = lambda x: math.exp(-((x / 0.62) ** 2))
    # The lowest go a little into the ground, so that nothing shows under a worn edge.
    below = -0.05
    for level, ((w, d, h), cuts, deep) in enumerate(zip(STEPS, ((-1.02, 0.18, 1.24), (-0.74, 0.70)), (0.46, 0.44))):
        front = z + d / 2
        edges = [-w / 2, *cuts, w / 2]
        for k, (a, b) in enumerate(zip(edges, edges[1:])):
            middle, half = (a + b) / 2, (b - a) / 2 - 0.003
            hewn(
                room, [(-half, 0), (half, 0), (half, deep), (-half, deep)], h - below, (middle, h, front), m.step,
                tilt=-90, seed=100 + 10 * level + k, step=0.12, soft=0.017, chips=4, relief=0.004, waves=0, back=False,
                sag=lambda u, v, c=middle: 0.022 * worn(u + c) * math.exp(-v / 0.32), detail=1.15,
            )
        for side in (-1, 1):
            # The ends, and what is under the arch.
            long = d - deep - 0.004
            wide = 0.42 if level == 0 else w / 2 - HALF
            hewn(
                room, [(-wide / 2, 0), (wide / 2, 0), (wide / 2, long), (-wide / 2, long)], h - below,
                (side * (w / 2 - wide / 2), h, front - deep - 0.004), m.step, tilt=-90, seed=130 + 10 * level + side,
                step=0.16, chips=2, waves=0, back=False,
            )
        below = h - 0.03
    # What only shows from behind the gate: the back of the lower step.
    w, d, h = STEPS[0]
    for k, (a, b) in enumerate(((-1.78, -0.5), (-0.5, 0.85), (0.85, 1.78))):
        half = (b - a) / 2 - 0.003
        hewn(
            room, [(-half, 0), (half, 0), (half, 0.22), (-half, 0.22)], h + 0.05, ((a + b) / 2, h, z - d / 2), m.step,
            tilt=-90, turn=180, seed=140 + k, step=0.3, chips=2, waves=0, back=False, inner=False,
        )
    # The threshold, inside the arch.
    for k, (a, b) in enumerate(((-HALF, 0.16), (0.16, HALF))):
        middle, half, long = (a + b) / 2, (b - a) / 2 - 0.003, STEPS[1][1] - 0.445
        hewn(
            room, [(-half, 0), (half, 0), (half, long), (-half, long)], 0.14,
            (middle, 0.3, z + STEPS[1][1] / 2 - 0.443), m.step, tilt=-90, seed=150 + k, step=0.14, chips=2,
            relief=0.003, waves=0, back=False, sag=lambda u, v, c=middle: 0.014 * worn(u + c), detail=1.1,
        )


# --- the courtyard --------------------------------------------------------------------------------------------------


def cut_up(box, most, pick):
    """Cuts a rectangle, (left, back, right, front), into flagstones of about `most` square metres."""
    left, back, right, front = box
    w, d = right - left, front - back
    if w * d < most * pick.uniform(0.75, 1.5) and max(w, d) < 1.35:
        return [box]
    share = pick.uniform(0.36, 0.64)
    if w * pick.uniform(0.8, 1.25) > d:
        x = left + share * w
        return cut_up((left, back, x, front), most, pick) + cut_up((x, back, right, front), most, pick)
    z = back + share * d
    return cut_up((left, back, right, z), most, pick) + cut_up((left, z, right, front), most, pick)


def paving(room, m):
    """The flagstones. Each part is one of them with half the joint round it, so that no part of the texture goes to
    what lies under a stone."""
    pick = random.Random(21)
    left, back, right, front = YARD
    foot = GATE[2] + STEPS[0][1] / 2
    boxes, z = [], front
    # The path: rows of two or three large stones, worn smooth.
    while z > foot + 0.02:
        deep = min(pick.uniform(0.55, 0.92), z - foot)
        if z - deep - foot < 0.35:
            deep = z - foot
        cuts = sorted(pick.choice(((-0.45, 0.35), (0.1,), (-0.2,), (-0.6, 0.15), (0.45, -0.25))))
        edges = [-PATH, *(c + pick.uniform(-0.08, 0.08) for c in cuts), PATH]
        boxes += [(a, z - deep, b, z, True) for a, b in zip(edges, edges[1:])]
        z -= deep
    side = STEPS[0][0] / 2
    for box in (
        (left, foot, -PATH, front), (PATH, foot, right, front), (left, back, -side, foot), (side, back, right, foot),
        (-side, back, side, GATE[2] - STEPS[0][1] / 2),
    ):
        boxes += [(*one, False) for one in cut_up(box, 0.36, pick)]
    bare = []
    for k, (a, b, c, d, path) in enumerate(boxes):
        x, z = (a + c) / 2, (b + d) / 2
        # The nearer the edge of the yard, the more of them are gone.
        rim = max(abs(x) - 2.9, abs(z + 0.4) - 3.6, 0) / 1.5
        if not path and pick.random() < 0.04 + 0.75 * rim:
            bare.append((a, b, c, d))
            continue
        flagstone(room, m, (a, b, c, d), path, pick, 200 + k)
    for box in bare:
        patch(room, m, box)
    return bare


def uneven(x, z):
    """Where a place in the paving really is: no joint in it is quite straight. Its border and the steps stay put."""
    left, back, right, front = YARD
    border = min(x - left, right - x, z - back, front - z)
    wide, deep = STEPS[0][0] / 2, STEPS[0][1] / 2
    steps_ = math.hypot(max(abs(x) - wide, 0), max(abs(z - GATE[2]) - deep, 0))
    much = 0.05 * over(0, 0.6, min(border, steps_))
    wave = lambda k: noise.noise(Vector((x * 1.0, z * 1.0, k))) + 0.5 * noise.noise(Vector((x * 3.3, z * 3.3, k)))
    return x + much * wave(3), z + much * wave(11)


def flagstone(room, m, box, path, pick, seed):
    left, back, right, front = box
    x, z = (left + right) / 2, (back + front) / 2
    rough = Rough(seed)
    corners = [Vector(p) for p in ((left, front), (right, front), (right, back), (left, back))]
    cell = [Vector(uneven(p.x, p.y)) for p in loop_of(corners, 0.32 if path else 0.46)]
    cell = [Vector((p.x - x, z - p.y)) for p in cell]
    n = len(cell)
    stone, ground = [], []
    for i, p in enumerate(cell):
        a, b = (p - cell[i - 1]).normalized(), (cell[(i + 1) % n] - p).normalized()
        inward = Vector((-a.y - b.y, a.x + b.x)).normalized()
        square = max(0.7, inward.dot(Vector((-a.y, a.x))))
        gap = 0.010 + 0.005 * rough(p.x, p.y, size=0.3)
        stone.append((p + inward * gap / square, a.dot(b) < 0.8))
        # The ground in the joint reaches a little under that of the next stone, or one could see between them.
        ground.append(p - inward * 0.006 / square)
    corner = [k for k, (_, sharp) in enumerate(stone) if sharp]
    stone = [p for p, _ in stone]
    if pick.random() < (0.12 if path else 0.35):
        # A corner is gone.
        k, short = pick.choice(corner), pick.uniform(0.07, 0.19)
        here, before, after = stone[k], stone[k - 1], stone[(k + 1) % len(stone)]
        cut = lambda p, share: here + (p - here).normalized() * min(short * share, 0.8 * (p - here).length)
        stone[k : k + 1] = [cut(before, 1), cut(after, pick.uniform(0.6, 1.4))]
    top = 0.001 - pick.uniform(0, 0.004) - (pick.uniform(0.004, 0.009) if not path and pick.random() < 0.15 else 0)
    count, rim, edge = len(stone), [], []
    for i, p in enumerate(stone):
        a, b = (p - stone[i - 1]).normalized(), (stone[(i + 1) % count] - p).normalized()
        inward = Vector((-a.y - b.y, a.x + b.x)).normalized()
        wear = 0.011 * (1 + 0.7 * rough(p.x, p.y, size=0.15)) * (1.6 if a.dot(b) < 0.8 else 1)
        rim.append(Vector((*(p + inward * wear), top)))
        edge.append(Vector((*p, JOINT)))
    low = JOINT - pick.uniform(0, 0.003)
    points, faces = [*rim, *edge], [tuple(range(count))]
    faces += [(count + k, count + (k + 1) % count, (k + 1) % count, k) for k in range(count)]
    frame, sides = [*(Vector((*p, low)) for p in ground), *edge], {}
    for face in filled(ground, [[Vector((p.x, p.y)) for p in edge]], []):
        middle = sum((frame[k] for k in face), Vector())
        u, v = middle.x / (right - left), middle.y / (front - back)
        # Round a large stone it is cut into its four sides. A whole frame takes as much of the texture as the stone.
        sides.setdefault((abs(u) > abs(v), u + v > 0) if path else None, []).append(face)
    for strip in sides.values():
        first, used = len(points), sorted({k for face in strip for k in face})
        points += [frame[k] for k in used]
        faces += [tuple(first + used.index(k) for k in face) for face in strip]
    own(room, room.mesh(points, faces), (x, 0, z), m.paving, tilt=-90, smooth=50, detail=1.05 if path else 1)


def patch(room, m, box):
    """Ground where a flagstone is missing."""
    left, back, right, front = box
    rough = Rough(int(left * 100) * 31 + int(front * 100))
    nx, nz = max(1, round((right - left) / 0.42)), max(1, round((front - back) / 0.42))
    points = []
    for z in spread(back, front, nz):
        for x in spread(left, right, nx):
            edge = min(x - left, right - x, z - back, front - z)
            px, pz = uneven(x, z)
            points.append((px, JOINT + (0.018 + 0.014 * rough(x, z, size=0.3)) * min(1, edge / 0.1), pz))
    row = nx + 1
    faces = [
        (k * row + i, (k + 1) * row + i, (k + 1) * row + i + 1, k * row + i + 1) for k in range(nz) for i in range(nx)
    ]
    room.add(room.mesh(points, faces), (0, 0, 0), m.earth, smooth=60)


def old_road(room, m):
    """What is left of the road that went through the gate: worn stones in the grass, down toward the valley."""
    pick, z, far = random.Random(47), -5.42, 0
    while z > -8.4:
        far = -5.4 - z
        wide = pick.choice((1, 2, 2))
        for k in range(wide):
            middle = 0.10 * far + 0.16 * math.sin(far * 1.3) + (k - (wide - 1) / 2) * 0.80 + pick.uniform(-0.08, 0.08)
            if pick.random() < 0.12:
                continue
            slab(
                room, m, (middle, z - pick.uniform(0.2, 0.32)), pick.uniform(0.32, 0.43), pick.uniform(0.24, 0.31), pick
            )
        z -= pick.uniform(0.60, 0.74)


def slab(room, m, at, half, deep, pick):
    """A flat stone with uneven sides, sunk in the grass."""
    x, z = at
    n = 9
    rim, foot = [], []
    for k in range(n):
        a = 360 * k / n + pick.uniform(-9, 9)
        square = 1 / max(abs(sin(a)), abs(cos(a))) ** 0.7
        p = Vector((half * sin(a) * square, -deep * cos(a) * square)) * pick.uniform(0.88, 1.06)
        rim.append(Vector((*(p * 0.94), pick.uniform(-0.006, 0.003))))
        foot.append(Vector((*p, -0.06)))
    faces = [tuple(range(n)), *((n + k, n + (k + 1) % n, (k + 1) % n, k) for k in range(n))]
    mesh = room.mesh([*rim, *foot], faces)
    if mesh.polygons[0].normal.z < 0:
        mesh.flip_normals()
    own(
        room, mesh, (x, lie(x, z) + 0.008, z), m.step, tilt=-90 + pick.uniform(-2, 2), roll=pick.uniform(-2, 2),
        turn=pick.uniform(-12, 12), smooth=50,
    )


def lie(x, z):
    """How high the ground is outside the paving. It begins level with the joints."""
    left, back, right, front = YARD
    off = max(left - x, x - right, back - z, z - front, 0)
    return JOINT + 0.05 * over(0, 0.8, off) + 0.022 * off + 0.12 * over(0, 2, off) * noise.noise(
        Vector((x * 0.7, z * 0.7, 3))
    )


def surroundings(room, m):
    """The ground between the paving and what is `far`, in pieces, because what is one piece is one island on the
    texture, as sharp all over as its nearest corner."""
    left, back, right, front = YARD
    mx, mz, reach = NEAR
    tile, step = 2.0, 0.66

    def drawn_in(x, z):
        """The same place, or the one on the edge nearest to it."""
        share = min(1, reach / max(0.1, math.hypot(x - mx, z - mz)))
        return mx + (x - mx) * share, mz + (z - mz) * share

    for i in range(-6, 6):
        for k in range(-6, 6):
            a, b, c, d = tile * i, tile * k, tile * (i + 1), tile * (k + 1)
            xs = sorted({*spread(a, c, round(tile / step)), *(v for v in (left, right) if a < v < c)})
            zs = sorted({*spread(b, d, round(tile / step)), *(v for v in (back, front) if b < v < d)})
            free = [math.hypot(x - mx, z - mz) < reach - 0.15 for z in zs for x in xs]
            row, faces = len(xs), []
            for kz in range(len(zs) - 1):
                for kx in range(row - 1):
                    x, z = (xs[kx] + xs[kx + 1]) / 2, (zs[kz] + zs[kz + 1]) / 2
                    face = (kz * row + kx, (kz + 1) * row + kx, (kz + 1) * row + kx + 1, kz * row + kx + 1)
                    if not (left < x < right and back < z < front) and any(free[v] for v in face):
                        faces.append(face)
            if faces:
                places = [drawn_in(x, z) for z in zs for x in xs]
                used = sorted({v for face in faces for v in face})
                number = {v: j for j, v in enumerate(used)}
                points = [(x, lie(x, z), z) for x, z in (places[v] for v in used)]
                mesh = room.mesh(points, [tuple(number[v] for v in face) for face in faces])
                room.add(mesh, (0, 0, 0), m.earth, smooth=60, detail=0.8)


# --- what grows ----------------------------------------------------------------------------------------------------


def tufts(room, mat, places, seed=1, blades=9, wide=1):
    """Grass. `places` are (x, y, z, height). The app draws a face from its front only, so each blade outside the
    paving looks into the courtyard, more or less. Far from the visitor a few `wide` ones have to do for many."""
    pick, points, faces = random.Random(seed), [], []
    for x, y, z, tall in places:
        inward = math.degrees(math.atan2(-x, -0.5 - z))
        about = 34 if math.hypot(x, z + 0.5) > 3.4 else 180
        for _ in range(max(4, round(blades * pick.uniform(0.7, 1.3)))):
            face, a, lean = inward + pick.uniform(-about, about), pick.uniform(0, 360), pick.uniform(0.1, 0.75)
            h, w = tall * pick.uniform(0.5, 1.2), wide * (0.0022 + 0.009 * tall)
            root = Vector((x + pick.gauss(0, 0.34 * tall), y - 0.004, z + pick.gauss(0, 0.34 * tall)))
            out, side = Vector((sin(a), 0, cos(a))), Vector((cos(face), 0, -sin(face)))
            first = len(points)
            points += [root - side * w, root + side * w, root + Vector((0, h * (1 - 0.35 * lean), 0)) + out * lean * h]
            faces.append((first, first + 1, first + 2))
    return room.add(room.mesh(points, faces), (0, 0, 0), mat, detail=0.8)


def crown(room, size, seed, fronds, pairs, inward=None):
    """The fronds of a fern, which rise and bend over. Those that lean `inward` get a back."""
    pick, points, faces = random.Random(seed), [], []
    for k in range(fronds):
        a = 360 * (k + pick.uniform(-0.3, 0.3)) / fronds
        out, side = Vector((sin(a), 0, cos(a))), Vector((cos(a), 0, -sin(a)))
        long, rise, sway = size * pick.uniform(0.75, 1.15), pick.uniform(0.75, 1.15), pick.uniform(-0.12, 0.12)
        spine = [
            (out + side * sway * t) * long * 0.95 * t + Vector((0, long * rise * (1.35 * t - 1.05 * t * t), 0))
            for t in spread(0.10, 1, pairs)
        ]
        first = len(points)
        points += spine
        frond = []
        for s in range(pairs):
            t = (s + 0.5) / pairs
            here, ahead = spine[s], (spine[s + 1] - spine[s]).normalized()
            far = long * 0.31 * math.sin(math.pi * min(1, 0.17 + 0.80 * t)) ** 0.8 * pick.uniform(0.85, 1.12)
            for hand in (-1, 1):
                tip = here + side * hand * far + ahead * far * 0.55 - Vector((0, 0.20 * far, 0))
                pair = (first + s, first + s + 1) if hand > 0 else (first + s + 1, first + s)
                frond.append((pair[0], len(points), pair[1]))
                points.append(tip)
        mid = [points[v] for v in frond[4]]
        if (mid[1] - mid[0]).cross(mid[2] - mid[0]).y < 0:
            frond = [tuple(reversed(face)) for face in frond]
        faces += frond
        if inward and out.dot(inward) > 0.1:
            under = {v: len(points) + j for j, v in enumerate(range(first, len(points)))}
            points += [Vector(points[v]) - Vector((0, 0.0015, 0)) for v in range(first, len(points))]
            faces += [tuple(under[v] for v in reversed(face)) for face in frond]
    return room.mesh(points, faces)


def fern(room, m, at, size=0.55, seed=1, fronds=9, pairs=11):
    """Of the fronds that lean toward the courtyard one sees the back as well."""
    inward = Vector((-at[0], 0, -0.5 - at[2])).normalized()
    return room.add(crown(room, size, seed, fronds, pairs, inward), at, m.fern, detail=0.8)


# Leaves as (across, along) from the stem to the tip and back. The first has the three lobes of ivy.
IVY_LEAF = ((0, 0.04), (0.60, 0.15), (0.22, 0.50), (0, 1.15), (-0.22, 0.50), (-0.60, 0.15))
PLAIN_LEAF = ((0, 0), (0.50, 0.14), (0, 1), (-0.50, 0.14))


def ivy_leaves(room, m, places, seed=1, size=0.070):
    """`places` are (where, the way it looks, the way its tip hangs, how big). Each leaf is bent along its middle. Those
    that turn to the visitor get their lobes, and for all others a plain shape has to do."""
    pick, points, faces = random.Random(seed), [], []
    for at, face, down, big in places:
        face = (face + Vector([pick.gauss(0, 0.36) for _ in range(3)])).normalized()
        tip = down + Vector([pick.gauss(0, 0.4) for _ in range(3)])
        tip = (tip - face * tip.dot(face)).normalized()
        side = tip.cross(face)
        s, first, eye = size * big * pick.uniform(0.65, 1.3), len(points), EYE - at
        leaf = IVY_LEAF if eye.length < 8.5 and eye.dot(face) > 0.3 * eye.length else PLAIN_LEAF
        points += [at + s * (u * side + (v - 0.2) * tip + face * (0.07 - 0.14 * abs(u))) for u, v in leaf]
        faces += [(first, first + k, first + k + 1) for k in range(1, len(leaf) - 1)]
    mesh = room.mesh(points, faces)
    # It has to look the way it was meant to, whichever way its sides were counted.
    if places and mesh.polygons[0].normal.dot(places[0][1]) < 0:
        mesh.flip_normals()
    return room.add(mesh, (0, 0, 0), m.ivy, detail=1.1)


def tendril(room, m, path, r):
    """A stem along `path`, a list of (where, the way it looks there). It is a low ridge, since nobody sees the side
    that lies on the stone. It is made of short pieces: a long crooked one would take a wide strip of the texture and
    leave it nearly empty."""
    points, faces = [], []
    for k in range(0, len(path) - 1, 2):
        piece = path[k : k + 3]
        for i, (at, look) in enumerate(piece):
            ahead = piece[min(i + 1, len(piece) - 1)][0] - piece[max(i - 1, 0)][0]
            side, first = look.cross(ahead).normalized() * r, len(points)
            points += [at - 1.2 * side - look * 0.2 * r, at + look * 0.4 * r, at + 1.2 * side - look * 0.2 * r]
            if i:
                faces += [(first + j, first + 1 + j, first - 2 + j, first - 3 + j) for j in (0, 1)]
    room.add(room.mesh(points, faces), (0, 0, 0), m.vine, smooth=80)


def climb(room, m, spot, strands, seed, free=lambda at: True, thick=0.38):
    """Ivy on a surface. `spot(up, across)` gives a place on it, the way it looks there, and the way up. `strands` are
    (where it starts across, how far up it gets, how far it may go to each side, as two numbers)."""
    pick, leaves = random.Random(seed), []
    for k, (across, top, least, most) in enumerate(strands):
        up, path, drift = pick.uniform(0.02, 0.2), [], pick.uniform(-0.05, 0.05)
        while up < top:
            drift = 0.8 * drift + pick.gauss(0, 0.012)
            across = min(max(across + drift, least), most)
            up += pick.uniform(0.029, 0.048)
            at, face, rise = spot(up, across)
            if not free(at):
                break
            path.append((at + face * 0.007, face))
            share = up / top
            for _ in range(3 if pick.random() < thick * (1 - share) else 1):
                if pick.random() < 1.05 - 0.45 * share:
                    here, look, rise = spot(
                        up + pick.gauss(0, 0.03), min(max(across + pick.gauss(0, 0.045), least), most)
                    )
                    hang = -0.7 * rise + Vector((pick.gauss(0, 0.3), -0.6, 0))
                    leaves.append((here + look * pick.uniform(0.010, 0.05), look, hang, 1.25 - 0.5 * share))
        if len(path) > 4 and k % 2 == 0:
            tendril(room, m, path[::6], 0.0055 if top > 2 else 0.004)
    return [leaf for leaf in leaves if free(leaf[0])]


def ivy_on_the_gate(room, m):
    """It climbs the right side from the ground, and thins out before it reaches the keystone. The signs stay free."""
    pick, x0 = random.Random(12), HALF + RING

    def on_stone(up, across):
        """`up` goes along the arch's outer edge from the ground. `across` goes from that edge over the front where it
        is below 0, and round the corner where it is above."""
        turned = up - GATE[1] - SPRING
        if turned < 0:
            out, rise, edge = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((x0, up, FRONT))
        else:
            a = turned / x0
            out, rise = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
            edge = Vector((0, GATE[1] + SPRING, FRONT)) + x0 * out
        if across < 0:
            return edge + out * across, Vector((0, 0, 1)), rise
        # Round the corner the leaves still turn toward the light and the visitor.
        return edge - Vector((0, 0, across)), (out + Vector((0, 0, 1.5 - 2.6 * across))).normalized(), rise

    strands = [(pick.uniform(-0.08, 0.15), top, -0.105, 0.36) for top in (4.75, 4.6, 4.35, 4.05, 3.7, 3.4, 3.1, 2.8)]
    strands += [(pick.uniform(-0.1, 0.35), pick.uniform(1.2, 2.6), -0.105, 0.5) for _ in range(7)]
    strands += [(pick.uniform(-0.3, 0.2), pick.uniform(0.35, 0.8), -0.34, 0.5) for _ in range(7)]
    leaves = climb(room, m, on_stone, strands, 12)
    # Some of it hangs over the front, in the joints between the stones, where it covers no sign.
    for joint, long in ((1, 0.44), (2, 0.40), (3, 0.31), (4, 0.24), (5, 0.13)):
        a, line = 180 * joint / STONES, []
        out, along = Vector((cos(a), sin(a), 0)), Vector((-sin(a), cos(a), 0))
        for k in range(round(long / 0.026)):
            at = Vector((0, GATE[1] + SPRING, FRONT + 0.009))
            at += out * (x0 + 0.025 - 0.026 * k) + along * 0.018 * math.sin(0.5 * k + joint)
            line.append((at, Vector((0, 0, 1))))
            for _ in range(2 if k < 0.6 * long / 0.026 else 1):
                aside = Vector((pick.gauss(0, 0.024), pick.gauss(0, 0.018), pick.uniform(0.002, 0.03)))
                hang = Vector((pick.gauss(0, 0.4), -1, 0)) - 0.5 * out
                leaves.append((at + aside, Vector((0, 0, 1)), hang, 1.12 - 0.45 * k * 0.026 / long))
        if len(line) > 6:
            tendril(room, m, line[::3], 0.0042)
    ivy_leaves(room, m, [leaf for leaf in leaves if off_sign(leaf[0]) > 0.022], seed=4)


def ivy_on_the_ruins(room, m, stones):
    pick = random.Random(19)
    x0, _, z0 = COLUMN

    def on_column(up, across):
        a, r = -62 + math.degrees(across / 0.4), 0.505 if up < 0.29 else 0.412 - 0.012 * (up - 0.3) / 0.7
        out = Vector((sin(a), 0, cos(a)))
        return Vector((x0, up, z0)) + out * r, out, Vector((0, 1, 0))

    strands = [(pick.uniform(-0.3, 0.3), high, -0.42, 0.42) for high in (2.35, 1.9, 1.5, 1.1, 0.8, 0.6, 0.5)]
    leaves = climb(room, m, on_column, strands, 21)
    start, end = Vector((-5.75, 0, -6.0)), Vector((-2.75, 0, -6.35))
    way = (end - start).normalized()
    look = Vector((-way.z, 0, way.x))

    def on_wall(up, across):
        return start + way * across + look * 0.012 + Vector((0, up, 0)), look, Vector((0, 1, 0))

    def on_a_stone(at):
        along = (at - start).dot(way)
        return any(a - 0.02 < along < b + 0.02 and low - 0.02 < at.y < high for a, b, low, high in stones)

    strands = [(pick.uniform(0.35, 0.8), high, 0.1, 0.86) for high in (2.7, 2.5, 2.2, 1.7, 1.3)]
    strands += [(pick.uniform(1.86, 2.3), high, 1.84, 2.9) for high in (1.9, 1.5, 1.2, 0.9, 0.7)]
    leaves += climb(room, m, on_wall, strands, 23, free=on_a_stone)
    ivy_leaves(room, m, leaves, seed=6, size=0.076)


def off_sign(at):
    """How far a place on the arch is from the nearest of the hollows for its signs, less than 0 inside one."""
    if at.z < FRONT - 0.01:
        return 1
    middles = [(side * SIGNS, y) for side in (-1, 1) for y in SIGNS_BELOW]
    middles += [
        (SIGNS * math.cos(a), GATE[1] + SPRING + SIGNS * math.sin(a))
        for a in (math.pi * (i + 0.5) / STONES for i in range(STONES))
    ]
    return min(math.hypot(at.x - x, at.y - y) for x, y in middles) - SIGN * 1.2


def on_the_walls(room, m, crowns):
    """Grass in the cracks on top of the walls on the left, and a young tree that has rooted there. `crowns` are the
    walls as (start, end, stones)."""
    pick, spots = random.Random(37), []
    for (x0, z0), (x1, z1), stones in crowns:
        long = math.hypot(x1 - x0, z1 - z0)
        for a, b, _, high in stones:
            covered = any(low < high + 0.06 and top > high + 0.06 and p < b and q > a for p, q, low, top in stones)
            if covered or pick.random() < 0.35:
                continue
            for _ in range(pick.choice((1, 2))):
                u = pick.uniform(a + 0.04, b - 0.04) / long
                spots.append((x0 + (x1 - x0) * u, high - 0.012, z0 + (z1 - z0) * u, pick.uniform(0.10, 0.24)))
    tufts(room, m.grass, spots, seed=8, blades=6)


def sapling(room, m, at, tall, seed):
    """A thin young tree with few leaves."""
    pick, leaves, stem = random.Random(seed), [], [Vector(at)]
    for _ in range(5):
        stem.append(stem[-1] + Vector((pick.uniform(-0.05, 0.07), tall / 5, pick.uniform(-0.03, 0.05))))
    room.tube(stem, 0.010, m.bark, sides=4)
    for k in range(9):
        start, a = stem[1 + k // 2], 137 * k
        way = Vector((sin(a), 0.8, 0.7 * cos(a))).normalized() * tall * (0.44 - 0.03 * k)
        room.tube([start, start + 0.5 * way - Vector((0, 0.02, 0)), start + way], 0.0045, m.bark, sides=3)
        for j in range(2, 8):
            aside = Vector([pick.gauss(0, 0.018) for _ in range(3)])
            leaves.append((
                start + way * (j / 7) + aside, Vector((pick.gauss(0, 0.5), 0.4, 1)),
                Vector((pick.gauss(0, 0.5), -1, 0.2)), 0.8,
            ))
    ivy_leaves(room, m, leaves, seed=seed, size=0.062)


def greenery(room, m, bare):
    pick = random.Random(31)
    left, back, right, front = YARD
    spots = []
    # In the joints: short, because people walk here.
    for _ in range(18):
        x, z = pick.uniform(left, right), pick.uniform(back, front)
        if abs(x) < 1.0 or (abs(x) < 2.3 and z < -3.3):
            continue
        spots.append((x, JOINT, z, pick.uniform(0.025, 0.05)))
    for a, b, c, d in bare:
        for _ in range(round(3 * (c - a) * (d - b)) + 1):
            x, z = pick.uniform(a, c), pick.uniform(b, d)
            free = abs(x) < 2.75 and -2.8 < z < 2.55
            spots.append((x, 0, z, pick.uniform(0.03, 0.05) if free else pick.uniform(0.08, 0.118)))
    tufts(room, m.grass, spots, seed=2, blades=5)
    # And where nobody walks: seen through the gate above all, then along the edges, and round what lies in the grass.
    tall = []
    for count, (a, b, c, d), low, high in (
        (46, (-1.5, -8.5, 1.5, -5.75), 0.12, 0.26), (24, (-2.7, -6.9, -1.55, -5.75), 0.18, 0.40),
        (14, (-3.6, -8.5, -1.6, -6.9), 0.25, 0.45), (36, (1.55, -6.9, 3.9, -5.75), 0.18, 0.40),
        (20, (1.6, -8.4, 5.0, -6.9), 0.25, 0.45), (12, (4.5, -5.2, 5.3, 3.0), 0.15, 0.32),
        (12, (-5.3, -5.4, -4.5, 3.5), 0.15, 0.32), (12, (-4.5, 4.6, 0.2, 6.6), 0.16, 0.34),
        (6, (1.9, 4.6, 4.5, 6.6), 0.16, 0.34), (16, (-7.6, -2.2, -5.4, 2.2), 0.2, 0.42),
        (16, (5.4, -1.6, 7.6, 3.2), 0.2, 0.42), (7, (-7.4, -5.2, -5.6, -3.2), 0.2, 0.4),
    ):
        for _ in range(count):
            x, z = pick.uniform(a, c), pick.uniform(b, d)
            if abs(x - 0.10 * (-5.4 - z)) < 0.55 and z < -5.4 and pick.random() < 0.75:
                continue
            tall.append((x, lie(x, z), z, pick.uniform(low, high)))
    tufts(room, m.grass, tall, seed=3, blades=5, wide=2.6)
    for k, (x, z, size, fronds) in enumerate((
        (-4.05, -5.0, 0.62, 9), (-3.1, -5.35, 0.52, 8), (-4.4, -3.5, 0.55, 8), (4.55, -4.6, 0.62, 9),
        (4.35, -3.4, 0.5, 8), (2.75, -5.0, 0.48, 9), (-2.75, -4.55, 0.42, 9), (4.05, -1.9, 0.42, 8),
        (-4.4, 0.9, 0.6, 7), (4.5, 1.4, 0.58, 7), (-3.2, 4.5, 0.6, 7), (2.9, 4.6, 0.6, 7), (-1.75, -6.3, 0.5, 8),
        (1.95, -6.6, 0.55, 8), (-1.3, -7.9, 0.6, 7), (-5.7, 0.4, 0.62, 6), (6.0, 0.1, 0.6, 6), (7.2, -1.6, 0.7, 6),
    )):
        fern(room, m, (x, lie(x, z), z), size, seed=70 + k, fronds=fronds, pairs=8 if k < 10 else 5)


def litter(room, m):
    """Dry leaves that the wind has left in the corners, and small stones."""
    pick, points, faces = random.Random(41), [], []
    drifts = (
        # x, z, how far they spread, how many
        (-1.7, -3.28, 0.30, 26), (1.75, -3.26, 0.30, 24), (-2.6, -3.3, 0.25, 14), (3.1, -2.35, 0.35, 20),
        (2.6, -0.95, 0.3, 14),
        (-3.6, -3.7, 0.4, 20), (-2.9, -0.2, 0.35, 14), (0, -2.0, 1.6, 26), (0, 1.0, 2.2, 34), (0.9, -4.2, 0.2, 7),
        (-0.8, -4.0, 0.25, 7),
        (4.1, -3.9, 0.5, 20), (-3.0, 3.6, 0.7, 24), (2.4, 4.1, 0.7, 24),
    )
    for x, z, far, count in drifts:
        for _ in range(count):
            px, pz = x + pick.gauss(0, far), z + pick.gauss(0, far * 0.5 if far < 0.5 else far)
            y = 0.303 if abs(px) < 1.05 and -4.8 < pz < -3.6 else 0.153 if abs(px) < 2.2 and -5 < pz < -3.36 else 0.003
            if y > 0.1 and pick.random() < 0.6:
                continue
            a, s = pick.uniform(0, 360), pick.uniform(0.022, 0.042)
            out = Vector((sin(a), pick.uniform(-0.05, 0.15), cos(a)))
            side = Vector((cos(a), pick.uniform(-0.1, 0.1), -sin(a))) * 0.55 + Vector((0, 0.3, 0))
            at, first = Vector((px, y + pick.uniform(0.002, 0.012), pz)), len(points)
            points += [
                at - out * s, at - Vector((side.x, -side.y, side.z)) * s, at + out * s * 1.1 + Vector((0, 0.15 * s, 0)),
                at + side * s,
            ]
            faces += [(first, first + 2, first + 1), (first, first + 3, first + 2)]
    mesh = room.mesh(points, faces)
    for face in mesh.polygons:
        if face.normal.y < 0:
            face.flip()
    room.add(mesh, (0, 0, 0), m.litter, detail=1)
    for k in range(26):
        x, z = pick.choice((
            (-1.9, -3.2), (2.0, -3.2), (3.3, -3.6), (-3.7, -3.6), (4.2, -2.0), (-4.2, -1.8), (3.0, 3.6), (-3.4, 3.4)
        ))
        x, z = x + pick.gauss(0, 0.45), z + pick.gauss(0, 0.3)
        if (abs(x) < 2.75 and -2.8 < z < 2.6) or (abs(x) < 2.25 and z < -3.3):
            continue
        s = pick.uniform(0.05, 0.17)
        stone = rock(
            room, (s, s * pick.uniform(0.5, 0.8), s * pick.uniform(0.7, 1.2)), (x, 0, z), m.rubble, seed=300 + k,
            detail=1, turn=pick.uniform(0, 360),
        )
        stone['detail'] = 0.9


# --- the fires -----------------------------------------------------------------------------------------------------


def fire_bowl(room, m, at, turn, logs, seed):
    """Wrought iron on three legs: a pan, a band of upright straps that the coals show through, and a rim."""
    x, z = at
    with room.at((x, 0, z), turn):
        room.lathe(
            [(0.02, 0.715), (0.10, 0.722), (0.20, 0.765), (0.262, 0.825), (0.281, 0.868), (0.0, 0.80)],
            (0, 0, 0), m.iron, sides=24, detail=1.2,
        )
        hoop(room, m, 0.292, 0.852, 0.016, 0.030)
        hoop(room, m, BOWL + 0.004, RIM - 0.032, 0.022, 0.032)
        for k in range(15):
            a = 24 * k
            out, side = Vector((sin(a), 0, cos(a))), Vector((cos(a), 0, -sin(a)))
            low, high = out * 0.288 + Vector((0, 0.86, 0)), out * (BOWL - 0.002) + Vector((0, RIM - 0.01, 0))
            half, thick = side * 0.013, out * 0.007
            points = [low - half, low + half, high + half, high - half]
            points += [p + thick for p in points]
            room.add(
                room.outward(room.mesh(points, [(4, 5, 6, 7), (3, 2, 1, 0), (0, 4, 7, 3), (5, 1, 2, 6)])), (0, 0, 0),
                m.iron,
            )
            if k % 2 == 0:
                r = 0.985 * (BOWL + 0.009)
                room.lathe(
                    [(0.0095, 0), (0, 0.008)], (r * sin(a), RIM - 0.015, r * cos(a)), m.iron, turn=a, tilt=90, sides=6
                )
        coals(room, m, seed)
        for k, log in enumerate(logs):
            burnt_log(room, m, *log, seed + k)
        for k in range(3):
            a = 120 * k + 60
            path = (
                (0.285, 0.90), (0.313, 0.835), (0.300, 0.75), (0.262, 0.62), (0.222, 0.47), (0.210, 0.34),
                (0.218, 0.20), (0.258, 0.09), (0.310, 0.035), (0.352, 0.016),
            )
            room.tube([(r * sin(a), y, r * cos(a)) for r, y in path], 0.0138, m.iron, sides=5)
            room.ball(0.020, (0.352 * sin(a), 0.016, 0.352 * cos(a)), m.iron, sides=6)
        room.ring(0.208, 0.0088, (0, 0.33, 0), m.iron, sides=18, thick=4)
        for a in (90, 270):
            # A ring on each side to carry it by.
            out = BOWL + 0.014
            room.ring(0.042, 0.0065, (out * sin(a), 0.925, out * cos(a)), m.iron, sides=10, thick=4, tilt=82, turn=a)
    with room.layer('fire'):
        room.lamp((x, 1.14, z), 32, '#ff9843', 0.10)
        room.lamp((x, 1.42, z), 34, '#ffa755', 0.12)
        room.lamp((x, 1.74, z), 26, '#ffb166', 0.09)


def hoop(room, m, r, y, w, h):
    """A band of iron, forged from six pieces. In one it would leave its middle empty in the texture."""
    section, points, faces = ((r - w, y), (r, y), (r, y + h), (r - w, y + h)), [], []
    for piece in range(6):
        first = len(points)
        for k in range(5):
            a = 15 * (4 * piece + k)
            points += [(far * sin(a), high, far * cos(a)) for far, high in section]
        faces += [
            (k + i, k + 4 + i, k + 4 + (i + 1) % 4, k + (i + 1) % 4)
            for k in range(first, first + 16, 4)
            for i in range(4)
        ]
    room.add(room.mesh(points, faces), (0, 0, 0), m.iron, smooth=40, detail=1.2)


def coals(room, m, seed):
    """A heap of lumps with a level middle, and what shows of it between the straps. All of it is one piece: bright
    scraps would lie among the thin dark leaves on the texture, and shine into them."""
    rings, around, points = 7, 22, [(0, COALS + 0.012, 0)]
    rough = Rough(seed)
    for r in range(1, rings + 1):
        far = 0.296 * r / rings
        for k in range(around):
            a = 360 * k / around + 8 * r
            lump = 0.022 * rough(far * sin(a), far * cos(a), size=0.05)
            points.append((far * sin(a), COALS + lump + (-0.020 if r == rings else 0.012), far * cos(a)))
    points += [(0.274 * sin(a), 0.862, 0.274 * cos(a)) for a in (360 * k / around + 8 * rings for k in range(around))]
    faces = [(0, 1 + k, 1 + (k + 1) % around) for k in range(around)]
    for r in range(rings):
        a, b = 1 + around * r, 1 + around * (r + 1)
        faces += [(a + k, b + k, b + (k + 1) % around, a + (k + 1) % around) for k in range(around)]
    room.add(room.mesh(points, faces), (0, 0, 0), m.coal, smooth=30, detail=1.5)


def burnt_log(room, m, turn, lift, r, long, seed):
    rough, points, sides, count = Rough(seed), [], 9, 6
    for i, t in enumerate(spread(-0.5, 0.5, count)):
        for k in range(sides):
            a = 360 * k / sides
            rr = r * (1 + 0.22 * rough(t * 8, k * 1.3)) * (0.72 if i in (0, count) else 1)
            points.append((t * long, rr * sin(a), rr * cos(a)))
    faces = [
        (i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k)
        for i in range(count) for k in range(sides)
    ]
    faces += [tuple(range(sides - 1, -1, -1)), tuple(range(count * sides, (count + 1) * sides))]
    room.add(room.outward(room.mesh(points, faces)), (0, COALS + lift, 0), m.log, turn=turn, smooth=40)


def firewood(room, m):
    """Split wood by the left bowl, out of the way."""
    pick = random.Random(17)
    with room.at((-1.83, 0, -3.13), 6):
        for row in range(3):
            for k in range(4 - row):
                r = pick.uniform(0.042, 0.055)
                x, y = (k - (3 - row) / 2) * 0.108, 0.048 + 0.088 * row
                billet(
                    room, m, (x, y, pick.uniform(-0.02, 0.02)), r, pick.uniform(0.30, 0.35), pick.uniform(0, 360), pick
                )
        billet(room, m, (0.30, 0.046, 0.05), 0.048, 0.32, 80, pick, turn=52)


def billet(room, m, at, r, long, roll, pick, turn=0):
    """A quarter or a half of a small trunk: pale where it was split, bark round the rest."""
    start, end = roll, roll + pick.choice((120, 180, 180, 230))
    arc = [(r * sin(a), r * cos(a)) for a in spread(start, end, 5)]
    core = (0.15 * r * sin((start + end) / 2), 0.15 * r * cos((start + end) / 2))
    points = [(x, y, z) for z in (-long / 2, long / 2) for x, y in (*arc, core)]
    n = len(arc) + 1
    round_ = [(k, k + 1, n + k + 1, n + k) for k in range(n - 2)]
    flat = [
        (n - 2, n - 1, 2 * n - 1, 2 * n - 2), (n - 1, 0, n, 2 * n - 1), tuple(range(n)),
        tuple(range(2 * n - 1, n - 1, -1)),
    ]
    whole = room.outward(room.mesh(points, round_ + flat))
    sides = [tuple(face.vertices) for face in whole.polygons]
    room.add(room.mesh(points, sides[: len(round_)]), at, m.rind, turn=turn, smooth=60)
    room.add(room.mesh(points, sides[len(round_) :]), at, m.split, turn=turn)


# --- what stands in the yard ---------------------------------------------------------------------------------------


def marker(room, m):
    """The stone that wakes the gate. Its head slopes toward whoever stands before it, with a hollow worn by palms."""
    with room.at(MARKER, MARKER_TURN):
        palm = Matrix.Rotation(math.radians(-MARKER_TURN), 4, 'Y') @ (Vector(PALM) - Vector(MARKER))
        low, high = Vector((0, 0.90, 0.215)), Vector((0, 1.22, 0.035))
        slope = (high - low).normalized()
        out = Vector((0, -slope.z, slope.y))
        middle = low + slope * (palm - low).dot(slope)
        # Its body: the outline seen from the side, set out as rings from the left to the right, with a groove cut round
        # it under its head.
        rough = Rough(77)
        side = [
            (-0.13, 0), (0.24, 0), (0.232, 0.10), (0.226, 0.42), (0.220, 0.745), (0.206, 0.760), (0.206, 0.785),
            (0.220, 0.800), (0.215, 0.90), (0.035, 1.22), (-0.04, 1.245), (-0.105, 1.20), (-0.13, 1.08),
            (-0.128, 0.800), (-0.116, 0.785), (-0.116, 0.760), (-0.13, 0.745), (-0.14, 0.42),
        ]
        outline = [Vector(p) for p in side]
        points, n = [], len(outline)
        across = (-0.228, -0.208, -0.11, 0, 0.11, 0.208, 0.228)
        last = len(across) - 1
        for i, x in enumerate(across):
            edge = i in (0, last)
            for p in outline:
                z, y = (0.05 + (p.x - 0.05) * 0.88, 0.01 + p.y * 0.982) if edge else (p.x, p.y)
                groove = 0.90 if 0.75 < p.y < 0.79 and edge else 1
                shrink = (1.06 - 0.13 * over(0, 1.25, y)) * groove
                worn = lambda k_: rough(z * 1.3, y, x + k_, size=0.19) + 0.4 * rough(z, y, x + k_, size=0.07)
                head = 0.3 if p.y > 0.88 else 1
                points.append((x * shrink + 0.012 * head * worn(0), y, z + 0.013 * head * worn(9)))
        # The sloping face is made below, with the hollow in it.
        sloping = lambda p, q: p.x > 0.03 and p.y > 0.89 and q.x > 0.03 and q.y > 0.89
        faces = [
            (i * n + k, (i + 1) * n + k, (i + 1) * n + (k + 1) % n, i * n + (k + 1) % n)
            for i in range(last) for k in range(n)
            if i in (0, last - 1) or not sloping(outline[k], outline[(k + 1) % n])
        ]
        faces += [tuple(range(n)), tuple(range(len(points) - 1, len(points) - 1 - n, -1))]
        own(room, room.outward(room.mesh(points, faces)), (0, 0, 0), m.marker, smooth=50, detail=1.15)
        hollow_for_a_palm(room, m, low, slope, middle, out)


def hollow_for_a_palm(room, m, low, slope, middle, out):
    """The slope of the marker stone, with a round bowl in it. The app draws a sign round the bowl."""
    side, r, count = Vector((1, 0, 0)), 0.088, 28
    up = (middle - low).dot(slope)
    round_ = lambda far: [Vector((far * cos(360 * k / count), up + far * sin(360 * k / count))) for k in range(count)]
    rim = loop_of([Vector(p) for p in ((-0.212, -0.006), (0.212, -0.006), (0.200, 0.370), (-0.200, 0.370))], 0.09)
    ring = round_(r * 1.14)
    place = lambda p, deep=0.0: low + side * p.x + slope * p.y + out * (0.004 - deep)
    faces = filled(rim, [ring], [])
    points = [place(p) for p in (*rim, *ring)]
    before = len(rim)
    for share, deep in ((1.0, 0.004), (0.86, 0.014), (0.62, 0.024), (0.32, 0.030)):
        first = len(points)
        points += [place(p, deep) for p in round_(r * share)]
        faces += [(before + k, before + (k + 1) % count, first + (k + 1) % count, first + k) for k in range(count)]
        before = first
    points.append(place(Vector((0, up)), 0.031))
    faces += [(before + k, before + (k + 1) % count, len(points) - 1) for k in range(count)]
    # Its edge goes down over the sides of the stone.
    first, n = len(points), len(rim)
    points += [place(p * 1.01, 0.02) for p in rim]
    faces += [(k, (k + 1) % n, first + (k + 1) % n, first + k)[::-1] for k in range(n)]
    mesh = room.mesh(points, faces)
    if mesh.polygons[0].normal.dot(out) < 0:
        mesh.flip_normals()
    own(room, mesh, (0, 0, 0), m.marker, smooth=60, detail=1.4)
    with room.layer('gate'):
        # It glows with the gate.
        room.lamp(tuple(middle + out * 0.05), 0.5, '#9fe8e0', 0.05)


def column(room, m):
    """What is left of a column: its base, three drums and the broken one on top, with twenty flutes."""
    with room.at(COLUMN, 11):
        moulded(room, 1.0, 1.0, [(0, 0), (0.0, 0.10), (-0.012, 0.115)], (0, 0, 0), m.column, seed=51, step=0.16)
        room.lathe([
            (0.485, 0.112), (0.502, 0.140), (0.496, 0.172), (0.452, 0.194), (0.441, 0.216), (0.466, 0.240),
            (0.468, 0.268), (0.425, 0.284), (0.40, 0.30),
        ], (0, 0, 0), m.column, sides=24)
        rises = (0.292, 0.99, 1.66, 2.18)
        for k, (low, high) in enumerate(zip(rises, rises[1:])):
            drum(
                room, m, low + 0.003, high - 0.003, 0.405 - 0.012 * k, 60 + k, turn=(0, 2.5, -2)[k],
                shift=((0, 0), (0.008, 0.004), (-0.012, 0.010))[k],
            )
        drum(room, m, 2.183, 2.52, 0.368, 64, turn=6, shift=(0.01, -0.006), broken=0.30)


def lower_end(points, n, r):
    """The faces of a drum's lower end, for one that lies on its side. `points` has the `n` of its edge already. A
    smooth band, on which it stood, goes round a middle that lies deeper, with a square hole for a peg of wood."""
    x, low, z = (sum(p[i] for p in points[:n]) / n for i in range(3))
    around = lambda angles, far, deep: [(x + far * sin(a), low + deep, z + far * cos(a)) for a in angles]
    circle, square = range(0, 360, 20), range(45, 405, 90)
    rings, first = [points[:n]], [0]
    for ring in (
        around(circle, 0.72 * r, 0), around(circle, 0.69 * r, 0.016), around(square, 0.075, 0.016),
        around(square, 0.066, 0.11),
    ):
        rings.append(ring)
        first.append(len(points))
        points += ring
    faces = [tuple(range(first[4] + 3, first[4] - 1, -1))]
    for outer, inner in ((0, 1), (2, 3)):
        edge, hole = ([Vector((p[0], p[2])) for p in rings[k]] for k in (outer, inner))
        faces += [
            tuple(first[outer] + v if v < len(edge) else first[inner] + v - len(edge) for v in face)
            for face in filled(edge, [hole], [])
        ]
    for outer, inner in ((1, 2), (3, 4)):
        count = len(rings[outer])
        faces += [
            (first[outer] + k, first[inner] + k, first[inner] + (k + 1) % count, first[outer] + (k + 1) % count)
            for k in range(count)
        ]
    return faces


def drum(
    room, m, low, high, r, seed, turn=0, shift=(0, 0), broken=0.0, at=None, plain=False, lying=False, **how
):
    """One round stone of a column. `broken` is by how much its top slopes, where the rest broke off. `plain` is for one
    that is seen from afar only. Of one that is `lying` the lower end shows."""
    flutes, rough, tall, wide = 20, Rough(seed), high - low, 2 if plain else 3
    points, n = [], flutes * wide
    rows = [0, 0.03, tall - 0.03, tall] if plain else [0, 0.02, tall - 0.02, tall]
    last = len(rows) - 1

    def torn(x, z):
        """How high the broken top is there."""
        slope = 0.5 + 0.5 * (x * sin(40) + z * cos(40)) / r
        return tall - broken * slope + 0.07 * rough(x, z, 5, size=0.17) + 0.03 * rough(x, z, 8, size=0.06)

    for i, y in enumerate(rows):
        for k in range(n):
            a, arris = 360 * k / n, k % wide == 0
            chip = max(0, rough(a / 26, y * 4, seed) - 0.34) * (0.09 if arris else 0.03)
            rr = r - (0 if arris else 0.024) - chip - (0.012 if i in (0, last) and not (broken and i == last) else 0)
            x, z = rr * sin(a), rr * cos(a)
            up = min(y, max(0.05, torn(x, z) - 0.02 * (last - i))) if broken else y
            points.append((x + shift[0], low + up, z + shift[1]))
    faces = [
        (i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k)
        for i in range(last)
        for k in range(n)
    ]
    rim = [Vector((points[last * n + k][0] - shift[0], -(points[last * n + k][2] - shift[1]))) for k in range(n)]
    dots = []
    if broken:
        pick = random.Random(seed)
        while len(dots) < 22:
            a, far = pick.uniform(0, 360), 0.86 * r * math.sqrt(pick.random())
            p = Vector((far * sin(a), far * cos(a)))
            if all((p - q).length > 0.10 for q in dots):
                dots.append(p)
    first = len(points)
    points += [(p.x + shift[0], low + torn(p.x, -p.y), -p.y + shift[1]) for p in dots]
    faces += [
        tuple(last * n + (n - 1 - v) if v < n else first + v - n for v in face) for face in filled(rim[::-1], [], dots)
    ]
    faces += lower_end(points, n, r) if lying else [tuple(range(n - 1, -1, -1))]
    mesh = room.mesh(points, faces)
    return own(room, mesh, at or (0, 0, 0), m.column, turn=turn, **{'smooth': 45, **how})


def capital(room, m):
    """The column's head, fallen beside it: a thin slab, a band under it that rolls up into two scrolls, and a row of
    egg-shaped stones between them."""
    with room.at((2.92, 0.235, -3.70), 6):
        with tilted(room, 0, 0, 0, tilt=-24, roll=-13):
            moulded(
                room, 0.80, 0.80,
                [(-0.045, 0.165), (-0.04, 0.185), (0.0, 0.205), (0.012, 0.225), (0.012, 0.252), (0.0, 0.262)],
                (0, 0, 0), m.column, seed=81, step=0.11, detail=1.1,
            )
            for sx in (-1, 1):
                scroll(room, m, sx)
            band = [
                (-0.36, 0.172), (0.36, 0.172), (0.36, 0.085), (0.20, 0.060), (0, 0.050), (-0.20, 0.060), (-0.36, 0.085)
            ]
            hewn(
                room, band[::-1], 0.74, (0, 0, 0.372), m.column, seed=82, step=0.09, soft=0.008, chips=1, inner=False,
                detail=1.1,
            )
            room.lathe([
                (0.30, -0.24), (0.325, -0.20), (0.325, -0.05), (0.355, -0.03), (0.37, 0.0), (0.355, 0.055), (0.33, 0.07)
            ], (0, 0, 0), m.column, sides=30)
            for k in range(-3, 4):
                a = 15.5 * k
                room.ball(0.036, (0.368 * sin(a), 0.012, 0.368 * cos(a)), m.column, sides=6, squash=1.25)


def tilted(room, x, y, z, tilt=0, roll=0, turn=0):
    """`with tilted(room, ...):` like `room.at`, for what leans."""
    class Spot:
        def __enter__(self):
            self.outer = room.frame
            room.frame = room.frame @ place((x, y, z), turn, tilt, roll)

        def __exit__(self, *_):
            room.frame = self.outer

    return Spot()


def scroll(room, m, hand):
    """One of the two rolls: narrow in the middle, and at its end a spiral that winds in to a small round eye."""
    x, y, r = 0.345 * hand, 0.005, 0.172
    room.lathe([
        (0.02, -0.38), (r, -0.38), (r * 0.98, -0.33), (r * 0.76, -0.12), (r * 0.76, 0.12), (r * 0.98, 0.33), (r, 0.385),
        (0.02, 0.385),
    ], (x, y, 0), m.column, tilt=90, sides=26, detail=1.1)
    path, a = [], 0
    while a < 945:
        # In shorter steps where it is wide.
        rr = 0.94 * r * (1 - a / 945) ** 0.85 + 0.018
        path.append((x - hand * rr * sin(a), y + rr * cos(a), 0.388))
        a += 17 + 0.018 * a
    room.tube(path, 0.0115, m.column, sides=3)
    room.ball(0.022, (x, y, 0.392), m.column, sides=8)


def stump(room, m):
    """Another column, of which only one drum still stands."""
    with room.at((-3.7, 0, -4.4), -14):
        moulded(room, 1.0, 1.0, [(0, 0), (0.0, 0.10), (-0.012, 0.115)], (0, 0, 0), m.column, seed=52, step=0.16)
        room.lathe([
            (0.485, 0.112), (0.500, 0.14), (0.495, 0.18), (0.45, 0.20), (0.44, 0.22), (0.465, 0.24), (0.462, 0.27),
            (0.42, 0.285),
        ], (0, 0, 0), m.column, sides=20)
        drum(room, m, 0.285, 1.13, 0.40, 90, broken=0.34)


def masonry(room, m, start, end, top, thick=0.55, holes=(), seed=1, course=0.29, y=0.0, back='plain', step=0.18, **how):
    """What is left of a wall, stone by stone, from one (x, z) to the other, seen from its left. `top(u)` is how high it
    still is `u` metres along. `holes` are (along, up, width, height). Returns where its stones are, as (from, to,
    bottom, top)."""
    pick, stones = random.Random(seed), []
    (x0, z0), (x1, z1) = start, end
    long, turn = math.hypot(x1 - x0, z1 - z0), math.degrees(math.atan2(-(z1 - z0), x1 - x0))
    with room.at((x0, y, z0), turn):
        low, row = -0.06, 0
        while low < max(top(u) for u in spread(0, long, 40)):
            high = course * pick.uniform(0.78, 1.25)
            u = -pick.uniform(0, 0.3)
            while u < long:
                wide = pick.uniform(0.28, 0.80)
                a, b = max(0, u), min(long, u + wide)
                u += wide
                if b - a < 0.12:
                    continue
                parts = [(a, b)]
                for along, up, w, h in holes:
                    if low + high > up + 0.03 and low < up + h - 0.03:
                        parts = [p for a, b in parts for p in ((a, min(b, along)), (max(a, along + w), b))]
                        parts = [(p, q) for p, q in parts if q - p > 0.1]
                for p, q in parts:
                    reach = min(top(p + 0.05), top((p + q) / 2), top(q - 0.05))
                    if low + 0.55 * high > reach:
                        continue
                    stones.append((p, q, low, low + high))
                    half, tall, out = (q - p) / 2 + 0.004, high + 0.006, pick.uniform(-0.035, 0.016)
                    loose = low + 1.6 * high > reach
                    slip = lambda: pick.uniform(-0.004, 0.012)
                    outline = [
                        (slip() - half, slip()), (half - slip(), slip()), (half - slip(), tall - slip()),
                        (slip() - half, tall - slip()),
                    ]
                    if loose and pick.random() < 0.6:
                        # Its upper corner is broken off.
                        k, cut = pick.choice((2, 3)), pick.uniform(0.35, 0.75) * tall
                        x, y_ = outline[k]
                        inward = -1 if k == 2 else 1
                        cuts = [(x, y_ - cut), (x + inward * min(cut * pick.uniform(0.7, 1.5), 1.1 * half), y_)]
                        outline[k : k + 1] = cuts if k == 2 else cuts[::-1]
                    hewn(
                        room, outline, thick + 2 * out, ((p + q) / 2, low, thick / 2 + out), m.ruin,
                        seed=seed * 1000 + 37 * row + round(100 * p), step=step, soft=0.026, chips=2, relief=0.016,
                        waves=0, fine=False, fat=0.014, back=back,
                        turn=pick.uniform(-4, 4) if loose else pick.uniform(-0.8, 0.8),
                        roll=pick.uniform(-3, 3) if loose else 0, **{'inner': False, **how},
                    )
            low += high
            row += 1
    return stones


def ragged(pairs, seed):
    """The height of a broken wall: straight lines between the given (along, height) pairs, with teeth."""
    rough = Rough(seed)

    def top(u):
        for (a, low), (b, high) in zip(pairs, pairs[1:]):
            if u <= b:
                break
        return low + (high - low) * max(0, min(1, (u - a) / (b - a))) + 0.10 * rough(u, size=0.35)

    return top


def walls(room, m):
    """Returns the two walls on the left as (start, end, stones), the one with the window first, for what grows on
    them."""
    window, side = ((-5.75, -6.0), (-2.75, -6.35)), ((-5.35, -1.2), (-5.35, -6.0))
    # Left: a corner of a house. The end that faces the visitor has a window in it, and the wood behind.
    top = ragged([(0, 2.75), (0.8, 2.95), (2.0, 2.55), (2.45, 1.6), (3.05, 0.65)], 1)
    first = masonry(room, m, *window, top, holes=((0.88, 0.95, 0.92, 1.12),), seed=3, detail=2.0, step=0.21)
    with room.at((-5.75, 0, -6.0), math.degrees(math.atan2(0.35, 3.0))):
        # Its lintel and its sill.
        hewn(
            room, [(-0.64, 0), (0.64, 0), (0.64, 0.24), (-0.64, 0.24)], 0.62, (1.34, 2.07, 0.31), m.ruin, seed=5,
            step=0.13, chips=4, detail=2.0,
        )
        hewn(
            room, [(-0.58, 0), (0.58, 0), (0.58, 0.11), (-0.58, 0.11)], 0.68, (1.34, 0.86, 0.36), m.ruin, seed=6,
            step=0.13, chips=3, detail=2.0,
        )
    second = masonry(
        room, m, *side, ragged([(0, 0.35), (0.8, 0.8), (1.9, 1.05), (3.2, 1.8), (4.9, 2.65)], 2), seed=4, detail=1.65,
        step=0.24,
    )
    # Right: lower, and more of it is on the ground.
    masonry(
        room, m, (3.9, -6.5), (5.45, -5.4), ragged([(0, 0.35), (0.8, 0.85), (1.9, 1.15)], 5), seed=6, detail=1.5,
        step=0.27,
    )
    masonry(
        room, m, (5.3, -5.4), (5.3, -1.4), ragged([(0, 1.2), (1.2, 1.05), (2.6, 0.75), (4.0, 0.3)], 6), seed=7,
        detail=1.5, step=0.27,
    )
    # Behind the visitor, with a gap for the path into the wood.
    masonry(
        room, m, (4.6, 5.1), (1.75, 5.25), ragged([(0, 0.75), (1.4, 0.95), (2.4, 0.6), (2.9, 0.3)], 7), seed=8,
        detail=0.75, step=0.4,
    )
    masonry(
        room, m, (0.35, 5.25), (-4.6, 5.0), ragged([(0, 0.3), (0.6, 0.65), (2.0, 0.95), (3.5, 0.75), (5.0, 1.15)], 8),
        seed=9, detail=0.75, step=0.4,
    )
    return [(*window, first), (*side, second)]


def fallen_stones(room, m):
    """What came down from the walls, at their feet and in the grass."""
    pick = random.Random(53)
    places = (
        # x, z, how large, and how far it has sunk
        (-4.72, -2.35, 0.42, 0.10), (-4.62, -3.05, 0.34, 0.08), (-3.05, -5.95, 0.40, 0.12), (-2.45, -6.75, 0.36, 0.14),
        (4.75, -2.2, 0.38, 0.10), (4.65, -5.35, 0.44, 0.12), (3.55, -5.75, 0.36, 0.13), (-4.95, 0.2, 0.40, 0.14),
        (4.9, 0.6, 0.36, 0.12),
        (2.15, 4.7, 0.36, 0.12), (-0.6, 4.95, 0.30, 0.09),
    )
    for k, (x, z, size, sunk) in enumerate(places):
        w, h, d = size * pick.uniform(1.0, 1.4), size * pick.uniform(0.6, 0.8), size * pick.uniform(0.8, 1.1)
        outline = [(-w / 2, 0), (w / 2, 0), (w / 2 - pick.uniform(0, 0.05), h), (-w / 2 + pick.uniform(0, 0.05), h)]
        with room.at((x, lie(x, z) - sunk, z), pick.uniform(-50, 50)):
            hewn(
                room, outline, d, (0, 0, d / 2), m.ruin, seed=900 + k, step=0.2, soft=0.03, chips=3, relief=0.018,
                waves=0, fine=False, inner=False, tilt=pick.uniform(-14, 14), roll=pick.uniform(-16, 16), detail=1.1,
            )


def lying_trunk(room, start, end, r, seed, ground):
    """The points of a tree that lies on the ground from one (x, z) to the other, thinner toward its end."""
    rough, points, sides = Rough(seed), [], 10
    start, end = Vector((start[0], 0, start[1])), Vector((end[0], 0, end[1]))
    way, long = (end - start).normalized(), (end - start).length
    across = way.cross(Vector((0, 1, 0)))
    rows = spread(0, long, max(5, round(long / 0.5)))
    for along in rows:
        spot = start + way * along + across * 0.10 * rough(along, 3, size=2.5)
        thick = r * (1 - 0.45 * along / long) * (1 + 0.5 * math.exp(-along / 0.35))
        for k in range(sides):
            a = 360 * k / sides
            p = spot + (across * cos(a) + Vector((0, 1, 0)) * sin(a)) * thick * (1 + 0.18 * rough(along * 0.5, a / 60))
            points.append((p.x, ground(spot.x, spot.z) + 0.55 * thick + p.y + 0.06 * rough(along, size=1.5), p.z))
    faces = [
        (i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k)
        for i in range(len(rows) - 1) for k in range(sides)
    ]
    faces += [tuple(range(sides - 1, -1, -1)), tuple(range(len(points) - sides, len(points)))]
    return room.outward(room.mesh(points, faces))


def windfall(room, m):
    """At the sides, where the visitor looks when they turn round: an old trunk in the grass on the left, boulders with
    moss on them on the right, and a drum of a column that rolled away."""
    own(room, lying_trunk(room, (-7.9, 1.9), (-5.7, -2.1), 0.33, 77, lie), (0, 0, 0), m.bark, smooth=60, detail=0.8)
    for k, (x, z, size, high) in enumerate((
        (6.7, -0.5, 0.95, 0.60), (7.5, 0.7, 0.62, 0.40), (6.25, 0.75, 0.34, 0.24), (-6.6, -3.9, 0.70, 0.42),
        (-7.4, -4.9, 0.42, 0.30), (6.9, 4.6, 0.80, 0.50), (-6.2, 4.2, 0.55, 0.36), (3.1, -7.6, 0.60, 0.36),
        (-3.3, -7.9, 0.50, 0.32),
    )):
        stone = rock(
            room, (size, high, size * 0.8), (x, lie(x, z) - 0.05, z), m.ruin, seed=440 + k, detail=2 if k < 2 else 1,
            turn=70 * k,
        )
        stone['detail'] = 0.9
    drum(
        room, m, 0, 0.75, 0.42, 88, at=(5.9, lie(5.9, 2.4) + 0.34, 2.4), tilt=90, turn=62, plain=True, lying=True,
        detail=1.1,
    )


def fallen(room, m):
    """A column that fell behind the visitor and has sunk into the ground."""
    for k, (x, z, turn) in enumerate(((-2.35, 3.75, 74), (-3.05, 3.98, 77))):
        with room.at((x, 0.10, z), turn):
            with tilted(room, 0, 0, 0, tilt=90, roll=0):
                drum(room, m, -0.32, 0.33, 0.36, 93 + k, plain=True)


def seat(room, m):
    """A lintel that came down, with its mouldings to the front, and a wool blanket on it. Both its ends broke off:
    `broken_ends` takes the outlines of them that this returns."""
    with room.at(SEAT, SEAT_TURN):
        front = 0.245
        section = loop_of([Vector(p) for p in (
            (-0.25, 0), (front - 0.012, 0), (front - 0.012, 0.13), (front - 0.028, 0.142), (front - 0.028, 0.262),
            (front - 0.010, 0.276), (front - 0.010, 0.318), (front + 0.012, 0.345), (front + 0.012, 0.385),
            (front + 0.004, 0.462), (front - 0.012, 0.47), (-0.24, 0.47), (-0.25, 0.46),
        )], 0.075)
        rough, xs = Rough(14), [-0.575, -0.51, -0.36, 0, 0.36, 0.50, 0.565]
        points, n = [], len(section)
        for i, x in enumerate(xs):
            side, off = (-1, i) if i < 4 else (1, len(xs) - 1 - i)
            for z, y in section:
                broken = (1, 0.5, 0, 0, 0)[off] * 0.06 * rough(z, y, 1 + side, size=0.13)
                worn = 0.004 * rough(x, y, z, size=0.09)
                x_ = x + side * (broken - 0.05 * max(0, y - 0.3) * (off == 0))
                points.append((x_, y + (worn if 0 < y < 0.46 else -abs(worn) * (y > 0)), z + worn))
        faces = [
            (i * n + k, (i + 1) * n + k, (i + 1) * n + (k + 1) % n, i * n + (k + 1) % n)
            for i in range(len(xs) - 1)
            for k in range(n)
        ]
        own(room, room.mesh(points, faces), (0, 0, 0), m.gate, smooth=34, detail=1.1)
        for k in range(1, 11):
            # A row of small blocks under its edge. One is gone.
            if k != 7:
                room.box(0.052, 0.062, 0.030, (-0.53 + 0.103 * k, 0.200, front - 0.018), m.gate, bevel=0.005)
        blanket(room, m)
    return points[:n], points[-n:]


def broken_ends(room, m, *ends):
    """Where the seat broke off. No tool has been there: it is as rough as the walls, with ridges and hollows."""
    for side, end in zip((-1, 1), ends):
        rough, ring = Rough(60 + side), [Vector(p) for p in end]
        middle, n = sum(ring, Vector()) / len(ring), len(ring)
        points = list(ring)
        for share in (0.84, 0.54, 0.22):
            for p in ring:
                q = middle.lerp(p, share)
                deep = 0.055 * rough(q.y, q.z, size=0.17) + 0.018 * rough(q.y, q.z, 5, size=0.055)
                points.append(q + Vector((side * deep * min(1, 5 * (1 - share)), 0, 0)))
        faces = [
            (k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i)
            for k in range(3) for i in range(n)
        ]
        faces.append(tuple(range(3 * n, 4 * n)))
        with room.at(SEAT, SEAT_TURN):
            own(
                room, room.mesh(points, faces if side < 0 else [face[::-1] for face in faces]), (0, 0, 0), m.ruin,
                smooth=26, detail=1.9,
            )


def blanket(room, m):
    """Folded twice, and hanging a little over the front."""
    layers = ((0.60, -0.215, 0.185, 0.004, 0.0), (0.53, -0.200, 0.120, 0.022, -0.018))
    for k, (w, back, long, lift, aside) in enumerate(layers):
        path = [
            (back, lift + 0.004), (-0.08, lift), (0.10, lift + 0.003), (0.225, lift + 0.001),
            (0.262 + 0.012 * k, lift - 0.014), (0.279 + 0.018 * k, lift - 0.05), (0.281 + 0.019 * k, lift - 0.6 * long),
            (0.283 + 0.020 * k, lift - long),
        ]
        thick, points, n = 0.014, [], len(path)
        xs = spread(-w / 2, w / 2, 11)
        for x in xs:
            for j, (z, y) in enumerate(path):
                # It lies flat on the stone and falls in soft folds in front of it.
                fold = (0.5 + 0.5 * math.sin(17 * x)) * 0.015 * over(4, 7, j)
                ripple = 0.004 * math.sin(9 * x + 21 * z)
                points.append((
                    x + 0.006 * math.sin(31 * z + k),
                    0.47 + y + (ripple if j < 4 else 0) - 0.008 * over(4, 7, j) * math.sin(7 * x), z + fold,
                ))
        # The wool is thick upward where it lies, toward the visitor where it hangs, and both where it bends.
        out = [Vector((0, 1, 0))] * 4 + [Vector((0, 0.7, 0.7))] + [Vector((0, 0, 1))] * (n - 5)
        count = len(points)
        top = [Vector(p) + thick * out[i % n] for i, p in enumerate(points)]
        at = lambda i, j, over_=0: over_ * count + i * n + j
        last = len(xs) - 1
        faces = [
            (at(i, j, 1), at(i, j + 1, 1), at(i + 1, j + 1, 1), at(i + 1, j, 1))
            for i in range(last)
            for j in range(n - 1)
        ]
        faces += [(at(i, n - 1), at(i + 1, n - 1), at(i + 1, n - 1, 1), at(i, n - 1, 1)) for i in range(last)]
        for i in (0, last):
            faces += [(at(i, j), at(i, j + 1), at(i, j + 1, 1), at(i, j, 1)) for j in range(n - 1)]
        room.add(
            room.outward(room.mesh([*points, *top], faces)), (0.05 + aside, 0, 0), m.wool, turn=-3 + 1.2 * k, smooth=55,
            detail=1.15,
        )


# --- the field table ------------------------------------------------------------------------------------------------


def table(room, m):
    with room.at(TABLE, TABLE_TURN):
        for k in range(4):
            z = -0.2245 + 0.1497 * k
            room.box(1.04, 0.024, 0.146, (0.004 * (k % 2), 0.726, z), m.oak, bevel=0.004)
        for x in (-0.40, 0.40):
            room.box(0.05, 0.03, 0.56, (x, 0.697, 0), m.oak, bevel=0.004)
            for side in (-1, 1):
                room.tube(
                    [(x + 0.018 * side, 0.70, 0.24 * side), (x + 0.018 * side, 0.02, -0.24 * side)], 0.019, m.oak_up,
                    sides=6,
                )
            room.cylinder(0.011, 0.09, (x - 0.045, 0.36, 0), m.iron, roll=-90, sides=8)
        room.tube([(-0.40, 0.17, 0.19), (0.40, 0.17, 0.19)], 0.014, m.oak, sides=6)
        lantern(room, m, (-0.37, 0.75, -0.17))
        maps(room, m)
        bag(room, m)


def lantern(room, m, at):
    """A small field lantern, lit. It is the one warm light that is always there."""
    with room.at(at, 20):
        room.lathe([(0.056, 0), (0.060, 0.005), (0.060, 0.026), (0.030, 0.038)], (0, 0, 0), m.brass, sides=12)
        room.lathe(
            [(0.030, 0.178), (0.058, 0.190), (0.040, 0.214), (0.022, 0.228), (0.022, 0.242), (0, 0.247)], (0, 0, 0),
            m.brass, sides=12,
        )
        room.lathe([
            (0.005, 0.040), (0.0125, 0.048), (0.0175, 0.060), (0.019, 0.072), (0.0175, 0.086), (0.0135, 0.101),
            (0.0085, 0.117), (0.004, 0.132), (0.0005, 0.146),
        ], (0, 0, 0), m.flame, sides=9)
        for k in range(4):
            a = 90 * k + 45
            room.tube(
                [(0.050 * sin(a), 0.03, 0.050 * cos(a)), (0.050 * sin(a), 0.186, 0.050 * cos(a))], 0.0032, m.brass,
                sides=3,
            )
        for y in (0.082, 0.132):
            room.ring(0.051, 0.0026, (0, y, 0), m.brass, sides=12, thick=3)
        room.tube([
            (-0.050, 0.19, 0), (-0.050, 0.26, 0), (-0.026, 0.305, 0), (0.026, 0.305, 0), (0.050, 0.26, 0),
            (0.050, 0.19, 0),
        ], 0.0028, m.brass, sides=3)
        room.lamp((0, 0.10, 0), 5.5, '#ffb25e', 0.02)


def maps(room, m):
    paper = lambda seed: room.nodes(('map', seed), lambda n: coast(n, seed), '#d8c69c', 0.9)
    lay = lambda w, d, at, turn, seed, curl: sheet_of_paper(room, w, d, at, turn, paper(seed), curl)
    lay(0.58, 0.42, (0.06, 0.7515, 0.03), -7, 1, 0.022)
    lay(0.36, 0.27, (0.30, 0.7535, -0.10), 21, 2, 0.012)
    for k, (x, z, turn, r, long) in enumerate(((0.33, -0.235, 82, 0.019, 0.38), (0.27, -0.200, 96, 0.016, 0.33))):
        room.cylinder(r, long, (x - long / 2, 0.75 + r + 0.012 * k, z), m.paper, tilt=90, turn=turn, sides=12)
    # A compass, a glass, and a mug on the corner of the map.
    with room.at((-0.13, 0.7525, 0.155), 30):
        room.lathe(
            [(0.030, 0), (0.034, 0.003), (0.034, 0.014), (0.031, 0.017), (0.029, 0.014), (0, 0.013)], (0, 0, 0),
            m.brass, sides=12, detail=1.4,
        )
        room.cylinder(0.0285, 0.001, (0, 0.0135, 0), m.paper, sides=12, detail=1.4)
        room.slab([(-0.003, 0), (0, 0.022), (0.003, 0), (0, -0.022)][::-1], 0.001, (0, 0.0155, 0), m.dark, detail=1.4)
        room.tube([(0.034, 0.008, 0), (0.044, 0.008, 0)], 0.004, m.brass, sides=6)
        room.lathe(
            [(0.034, 0), (0.034, 0.005), (0.031, 0.008), (0, 0.009)], (0.036, 0.012, 0.0), m.brass, sides=12, roll=68
        )
    with room.at((0.19, 0.758, 0.165), -32):
        room.ring(0.041, 0.0045, (0, 0.004, 0), m.brass, sides=16, thick=4, detail=1.3)
        room.tube([(0.045, 0.004, 0), (0.062, 0.004, 0), (0.135, 0.006, 0)], 0.0075, m.oak, sides=6)
        room.cylinder(0.0385, 0.0015, (0, 0.004, 0), room.mottled('#cdbd98', '#b8a678', 5, 0.6, 0.12), sides=16)
    with room.at((0.42, 0.75, 0.17), 200):
        room.lathe(
            [(0.036, 0), (0.040, 0.006), (0.041, 0.085), (0.038, 0.092), (0.035, 0.088), (0.035, 0.03), (0, 0.028)],
            (0, 0, 0), m.clay, sides=16,
        )
        room.tube(
            [(0.038, 0.074, 0), (0.066, 0.070, 0), (0.068, 0.034, 0), (0.039, 0.022, 0)], 0.0055, m.clay, bend=0.02,
            sides=6,
        )
        room.cylinder(0.0345, 0.001, (0, 0.066, 0), room.paint('#2a1408', 0.1), sides=16)
    room.box(0.11, 0.022, 0.15, (-0.40, 0.7505, 0.13), m.leather, turn=14, bevel=0.003)
    room.box(0.105, 0.016, 0.145, (-0.40, 0.7535, 0.131), m.paper, turn=14)
    rock(room, (0.06, 0.034, 0.05), (0.33, 0.752, 0.02), m.rubble, seed=8, detail=1)


def sheet_of_paper(room, w, d, at, turn, mat, curl):
    """An old map: it lies flat in the middle, and two of its corners curl up."""
    xs, zs = spread(-w / 2, w / 2, 9), spread(-d / 2, d / 2, 6)

    def lift(x, z):
        corner = max(0, (abs(x) * 2 / w + abs(z) * 2 / d - 1.35) / 0.65)
        return max(0, curl * corner**2 * (1 if x * z > 0 else 0.25) + 0.0015 * math.sin(11 * x + 5 * z))

    points = [(x, lift(x, z), z) for z in zs for x in xs]
    row = len(xs)
    faces = [
        (k * row + i, (k + 1) * row + i, (k + 1) * row + i + 1, k * row + i + 1)
        for k in range(len(zs) - 1)
        for i in range(row - 1)
    ]
    room.add(room.mesh(points, faces), at, mat, turn=turn, smooth=60, detail=1.5)


def coast(n, seed):
    """An invented coast: brown land, a dark shore, lines in the shallow water, and the straight courses of ships."""
    w = Words(n)
    apart = n.add('ShaderNodeSeparateXYZ')
    n.link(w.own, apart, 0)
    x, z = apart.outputs['X'], apart.outputs['Z']
    aside = n.add('ShaderNodeVectorMath', operation='ADD')
    n.link(w.own, aside, 0)
    aside.inputs[1].default_value = (3.7 * seed, 1.3, 5.1 * seed)
    land = w.fuzz(7.5 if seed == 1 else 11, aside.outputs[0], detail=7, rough=0.55)
    paper = n.blend('#c9b484', '#e2d2a8', n.range(w.fuzz(9), 0.3, 0.7))
    color = n.mix(paper, n.rgb('#b58d58'), n.range(land, 0.52, 0.53, 0, 0.55))
    line = lambda v, at, half: n.range(n.math('ABSOLUTE', w.less(v, at)), half, half * 0.5)
    for at, half, dark in ((0.52, 0.006, 0.9), (0.495, 0.0035, 0.45), (0.475, 0.003, 0.3)):
        color = n.mix(color, n.rgb('#3a2718'), w.times(line(land, at, half), dark))
    for angle in (17, 62, 107, 152):
        run = w.plus(w.times(x, cos(angle)), w.times(z, sin(angle)))
        color = n.mix(color, n.rgb('#7a3d24'), w.times(line(run, 0.03, 0.0016), 0.45))
    hills = w.times(n.range(w.cells(46, aside.outputs[0]), 0.22, 0.16), n.range(land, 0.60, 0.61))
    color = n.mix(color, n.rgb('#4a3322'), w.times(hills, 0.7))
    span = n.where('Generated')
    ends = n.add('ShaderNodeSeparateXYZ')
    n.link(span, ends, 0)
    rim = n.math('MINIMUM', n.math('PINGPONG', ends.outputs['X'], 0.5), n.math('PINGPONG', ends.outputs['Z'], 0.5))
    color = n.mix(color, n.rgb('#4a3322'), w.times(line(rim, 0.045, 0.008), 0.8))
    n.color(n.scale(color, n.range(rim, 0, 0.12, 0.62, 1)))


def bag(room, m):
    """A leather bag that leans against the table's foot."""
    with room.at((0.515, 0, 0.19), -14):
        with tilted(room, 0, 0, 0, roll=11):
            rough, points, faces = Rough(5), [], []
            rows = (
                (0.0, 0.90, 0.80), (0.03, 1.0, 1.0), (0.14, 1.03, 1.05), (0.24, 0.97, 0.82), (0.31, 0.90, 0.45),
                (0.33, 0.86, 0.22),
            )
            n = 20
            for y, w, d in rows:
                for k in range(n):
                    a = 360 * k / n
                    px = math.copysign(abs(sin(a)) ** 0.55, sin(a)) * 0.075 * d
                    pz = math.copysign(abs(cos(a)) ** 0.55, cos(a)) * 0.17 * w
                    points.append((px + 0.005 * rough(px, y, pz, size=0.08), y, pz))
            for i in range(len(rows) - 1):
                faces += [
                    (i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k) for k in range(n)
                ]
            faces += [tuple(range(n - 1, -1, -1)), tuple(range(len(points) - n, len(points)))]
            room.add(room.outward(room.mesh(points, faces)), (0, 0, 0), m.leather, smooth=50)
            flap = [(-0.030, 0.325), (0.018, 0.338), (0.060, 0.300), (0.088, 0.225), (0.090, 0.140)]
            strip = [(x, y, z) for x, y in flap for z in (-0.150, -0.05, 0.05, 0.150)]
            fs = [
                (i * 4 + j, i * 4 + j + 1, (i + 1) * 4 + j + 1, (i + 1) * 4 + j)
                for i in range(len(flap) - 1)
                for j in range(3)
            ]
            mesh = room.mesh(strip, fs)
            if mesh.polygons[-1].normal.x < 0:
                mesh.flip_normals()
            room.add(mesh, (0, 0, 0), m.leather, smooth=60)
            for z in (-0.085, 0.085):
                room.tube(
                    [(0.020, 0.344, z), (0.063, 0.305, z), (0.092, 0.225, z), (0.094, 0.11, z)], 0.007, m.strap,
                    bend=0.03, sides=5,
                )
                room.box(0.008, 0.026, 0.030, (0.099, 0.15, z), m.brass, bevel=0.002)
            room.tube(
                [(-0.02, 0.32, -0.15), (-0.03, 0.43, -0.09), (-0.03, 0.45, 0.06), (-0.02, 0.32, 0.15)], 0.0075, m.strap,
                bend=0.07, sides=6,
            )


# --- the wood ------------------------------------------------------------------------------------------------------


def bough(room, m, start, way, r, long, pick, parts):
    """A branch that bends upward and gets thinner, with others on it, and theirs on those."""
    sides, count = (6, 4) if parts == 2 else (4, 3) if parts == 1 else (3, 2)
    if parts == 2 and not room.distant:
        sides, count = 9, 6
    path, here, going = [start], start.copy(), way.copy()
    for _ in range(count):
        going = (
            going + Vector((pick.uniform(-0.3, 0.3), pick.uniform(-0.12, 0.34), pick.uniform(-0.3, 0.3)))
        ).normalized()
        here = here + going * long / count
        path.append(here)
    points = []
    for i, p in enumerate(path):
        ahead = (path[min(i + 1, count)] - path[max(i - 1, 0)]).normalized()
        side = ahead.cross(Vector((0.3, 0.2, 1))).normalized()
        across, thin = ahead.cross(side), r * (1 - 0.72 * i / count) * (1.3 if parts == 2 and i == 0 else 1)
        points += [p + (side * cos(360 * k / sides) + across * sin(360 * k / sides)) * thin for k in range(sides)]
    faces = [
        (i * sides + k, i * sides + (k + 1) % sides, (i + 1) * sides + (k + 1) % sides, (i + 1) * sides + k)
        for i in range(count) for k in range(sides)
    ]
    # A thin twig needs a few dots of the texture for itself, or it shines in the colour of what is next to it there.
    room.add(room.outward(room.mesh(points, faces)), (0, 0, 0), m.bark, smooth=70, detail=1.5)
    if parts:
        for _ in range(3 if parts == 2 else 2):
            i = pick.randint(1, count)
            out = Vector((pick.uniform(-1, 1), pick.uniform(-0.1, 0.7), pick.uniform(-1, 1))).normalized()
            going = (path[i] - path[i - 1]).normalized()
            bough(
                room, m, path[i], (going * 0.8 + out).normalized(), r * (1 - 0.72 * i / count) * 0.7, long * 0.62, pick,
                parts - 1,
            )


def old_tree(room, m, at, r, tall, seed, ground=lie, size=1):
    """An old oak without its leaves: roots, a trunk, and boughs that part again and again."""
    pick, rough = random.Random(seed), Rough(seed)
    x, z = at
    sides, points = 16, []
    # Above the last row it closes, between the boughs.
    rows = [
        *((y, 1) for y in (-0.1, 0.04, 0.16, 0.36, 0.7, 1.3, 2.1, 3.0, tall)), (tall + 0.15, 0.8), (tall + 0.26, 0.4)
    ]
    for y, narrow in rows:
        share = max(0, y) / tall
        for k in range(sides):
            a = 360 * k / sides
            root = (0.55 + 0.45 * sin(5 * a + 57 * seed)) * math.exp(-max(0, y) / 0.38)
            rr = narrow * r * (1 - 0.38 * share) * (1 + 1.0 * root + 0.12 * rough(a / 40, y * 0.6))
            points.append((rr * sin(a) + 0.16 * math.sin(1.3 * y + seed) * share, y, rr * cos(a)))
    n = sides
    faces = [
        (i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k)
        for i in range(len(rows) - 1)
        for k in range(n)
    ]
    faces.append(tuple(range(len(points) - n, len(points))))
    with room.at((x, ground(x, z), z)):
        trunk = room.outward(room.mesh(points, faces))
        if room.distant:
            room.add(trunk, (0, 0, 0), m.bark, smooth=60)
        else:
            own(room, trunk, (0, 0, 0), m.bark, smooth=60, detail=2)
        top = Vector((0.16 * math.sin(1.3 * tall + seed), tall - 0.12, 0))
        turn = pick.uniform(0, 360)
        for k in range(5):
            a = turn + 72 * k + pick.uniform(-18, 18)
            rise = 1.5 if k == 0 else pick.uniform(0.55, 1.0)
            way = Vector((sin(a), rise, cos(a))).normalized()
            long = pick.uniform(1.9, 2.7) * size
            bough(room, m, top - Vector((0, 0.5 * (k % 2), 0)), way, r * pick.uniform(0.34, 0.5), long, pick, 2)


# --- what stands far off --------------------------------------------------------------------------------------------


def around(turn, size, k):
    """Noise along the horizon that ends where it began, with waves of about `size` degrees."""
    r = 57.3 / size
    return noise.noise(Vector((r * sin(turn), r * cos(turn), k)))


def hills(x, z):
    """The land out there. The courtyard lies on a knoll. Before the visitor the ground falls into a valley with mist in
    it, and two ridges rise behind that. Behind the visitor the wood goes on."""
    far, turn = math.hypot(x, z), math.degrees(math.atan2(x, -z))
    ahead = 1 - over(80, 125, abs(turn))
    lumps = 2.4 * noise.noise(Vector((x / 23, z / 23, 3))) + 0.7 * noise.noise(Vector((x / 7, z / 7, 5)))
    low = -0.10 - 10 * over(12, 80, far) * ahead + lumps * over(15, 60, far)
    gap = 1 - 0.40 * math.exp(-(((turn - 26) / 11) ** 2))
    first = 30 + 14 * around(turn, 11, 1.7) + 4 * around(turn, 3.1, 7.7)
    second = 38 + 26 * around(turn, 14, 5.1) + 8 * around(turn, 4, 2.7)
    return low + first * gap * over(150, 330, far) + second * gap * over(480, 800, far)


def skyline(turn):
    """How high a tree less than a hundred metres off may reach that way, in degrees above the eye."""
    if 13 < turn < 37:
        return 4.6
    if -39 < turn < -13:
        return 2.6
    if abs(turn) <= 13:
        # A dip in the middle, where the companion's head is, and the highest tips left and right of it.
        return 4.2 + 4.2 * over(2.5, 7, abs(turn)) + 1.2 * math.sin(turn * 1.9)
    return 40


def air_color(n, way):
    """What mist looks like that way: like the sky low down, and brighter under the Moon."""
    straight = n.add('ShaderNodeVectorMath', operation='NORMALIZE')
    toward = n.add('ShaderNodeVectorMath', operation='DOT_PRODUCT')
    n.link(way, straight, 0)
    n.link(straight.outputs[0], toward, 0)
    toward.inputs[1].default_value = (sin(26), cos(26), 0)
    return n.blend('#30456b', '#5f7fae', n.math('POWER', n.range(toward.outputs['Value'], 0.2, 1.0), 3))


def far_surface(room, key, build, color, rough=0.9):
    """A surface that is seen through the air. The air is light too, and Cycles is told not to look for it as for a
    lamp: there are square kilometres of it, and the real lamps would hardly get a ray."""
    mat = room.nodes(key, build, color, rough)
    mat.cycles.emission_sampling = 'NONE'
    return mat


def with_air(n, thin=1500, bank=1.0):
    """The air between the eye and what is far away: thin over the hills, thick as milk low in the valley and between
    the trees of the wood, and lighter on the Moon's side."""
    w, tree = Words(n), n.tree
    where = n.add('ShaderNodeVectorMath', operation='SUBTRACT')
    n.link(w.world, where, 0)
    where.inputs[1].default_value = (EYE.x, -EYE.z, EYE.y)
    long = n.add('ShaderNodeVectorMath', operation='LENGTH')
    n.link(where.outputs[0], long, 0)
    far = long.outputs['Value']
    haze = w.less(1, n.math('EXPONENT', w.times(far, -1 / thin)))
    wisps = w.times(w.less(w.fuzz(0.018, w.world, detail=4), 0.5), 13)
    # In the valley before the gate it lies lower than in the wood round the courtyard.
    level = n.range(w.z, -34, 2, 4.5, -3.0)
    depth = n.math('MAXIMUM', w.plus(w.plus(w.y, level), wisps), 0)
    low = w.times(w.times(n.range(far, 11, 66), n.math('EXPONENT', w.times(depth, -1 / 7.0))), bank)
    much = w.less(1, w.times(w.less(1, haze), w.less(1, low)))
    glow, mixed = n.add('ShaderNodeEmission'), n.add('ShaderNodeMixShader')
    n.link(air_color(n, where.outputs[0]), glow, 'Color')
    end = tree.nodes['Material Output'].inputs['Surface']
    n.link(much, mixed, 0)
    tree.links.new(end.links[0].from_socket, mixed.inputs[1])
    tree.links.new(glow.outputs[0], mixed.inputs[2])
    tree.links.new(mixed.outputs[0], end)


def far_off(room):
    with room.far():
        far_land(room)
        mountains(room)
        meadow(room)
        forest(room)
        undergrowth(room)
        aqueduct(room)
        colonnade(room)
        cabin(room)
        for far, low, high, much, seed in (
            (40, -7, 1.6, 0.35, 0), (58, -9, 2.5, 0.45, 1), (104, -13, 6, 0.6, 2), (430, 0, 48, 0.4, 4)
        ):
            mist(room, far, low, high, much, seed)
        mist(room, 205, -10, 15, 0.55, 3)
        mist(room, 212, -6, 44, 0.8, 5, turns=(-62, -4))


def far_land(room):
    def turf(n):
        w = Words(n)
        big, mid, fine = w.fuzz(0.14, w.world), w.fuzz(1.3, w.world, bend=0.6), w.fuzz(9, w.world, detail=6, rough=0.7)
        color = n.blend('#1a2610', '#526a2f', n.range(w.plus(w.times(fine, 0.5), w.times(mid, 0.5)), 0.34, 0.66))
        color = n.mix(
            color, n.blend('#231a10', '#5c4329', n.range(fine, 0.3, 0.7)),
            n.range(w.plus(w.times(big, 0.5), w.times(mid, 0.5)), 0.50, 0.58),
        )
        path = trodden(w)
        color = n.mix(color, n.blend('#2f261b', '#7a6750', n.range(fine, 0.3, 0.7)), path)
        n.color(color)
        w.bump(w.times(w.plus(mid, w.times(fine, 0.6)), n.range(path, 0, 1, 1, 0.3)), 1.0, 0.18)
        # It goes on under the courtyard, where it shines as if the Moon got there, more of it on the Moon's side. A
        # visitor who goes far back looks in over the edge of that ground, and would see a black ditch round it.
        mx, mz, reach = NEAR
        x, z = w.less(w.x, mx), w.less(w.z, mz)
        off = n.math('SQRT', w.plus(w.times(x, x), w.times(z, z)))
        ahead = w.less(w.times(x, 0.044), w.times(z, 0.089))
        moonlit = n.add('ShaderNodeVectorMath', operation='MULTIPLY')
        n.link(color, moonlit, 0)
        moonlit.inputs[1].default_value = (0.25, 0.32, 0.85)
        # As a part of the color and not of its strength, which has to stay a plain number: `build.py` sets that to 0
        # when it draws what a fire lights.
        share = w.times(n.range(off, reach - 0.1, reach, 1, 0), n.range(ahead, -0.2, 0.9, 0.3, 1.0))
        n.link(n.scale(moonlit.outputs[0], share), n.shader, 'Emission Color')
        n.shader.inputs['Emission Strength'].default_value = 1
        with_air(n)

    land = far_surface(room, 'far land', turf, '#26301c', 0.95)
    rings = [2.5, 4.5, 7, 9, 11, 13, 15.5, 18.5, 22, 26, 31, 37, 45, 55, 68, 84, 104, 128, 155, 185, 220, 260, 300]
    rings += [335, 370, 420, 480, 560, 640, 720, 790, 860, 940, 1050]
    count = 36
    for a0 in range(-180, 180, 30):
        points = []
        for r in rings:
            for t in spread(a0, a0 + 30, count):
                px, pz = r * sin(t), -r * cos(t)
                points.append((px, hills(px, pz), pz))
        row = count + 1
        faces = [
            (k * row + i, k * row + i + 1, (k + 1) * row + i + 1, (k + 1) * row + i)
            for k in range(len(rings) - 1) for i in range(count)
        ]
        mesh = room.mesh(points, faces)
        if mesh.polygons[0].normal.y < 0:
            mesh.flip_normals()
        room.add(mesh, (0, 0, 0), land, smooth=70)


def mountains(room):
    """The last row: bare rock and old snow, a good two kilometres off, with the mist below them."""

    def bare(n):
        w = Words(n)
        big, fine = w.fuzz(0.0042, w.world, detail=8, rough=0.62), w.fuzz(0.02, w.world, detail=7, rough=0.7)
        lying = w.plus(w.times(w.up, 0.9), w.times(w.less(fine, 0.5), 1.5))
        white = w.times(n.range(lying, 0.50, 0.66), n.range(w.plus(w.y, w.times(w.less(big, 0.5), 260)), 130, 230))
        n.color(n.mix(n.blend('#20242c', '#454b57', fine), n.rgb('#c3cddd'), white))
        w.bump(w.plus(big, w.times(fine, 0.35)), 1.0, 60)
        with_air(n, thin=3600, bank=0)

    rock_ = far_surface(room, 'mountains', bare, '#5b6270', 0.95)
    ridged = lambda x, z, size, k: 1 - 2 * abs(noise.noise(Vector((x / size, z / size, k))))
    points, across, deep = [], 460, 26
    for r in spread(1250, 2700, deep):
        for t in spread(-75, 75, across):
            x, z = r * sin(t), -r * cos(t)
            # The highest of them stands a little left of the gate's middle, and there is a gap for the Moon.
            most = 10.4 + 2.2 * noise.noise(Vector((t / 9, 3.3, 0))) + 2.6 * math.exp(-(((t + 5.5) / 5) ** 2))
            most -= 3.6 * math.exp(-(((t - 26) / 12) ** 2))
            shape = over(1250, 2150, r) * (1 - 0.35 * over(2200, 2700, r))
            broken = 0.62 + 0.26 * ridged(x, z, 520, 1) + 0.13 * ridged(x, z, 210, 2) + 0.07 * ridged(x, z, 90, 3)
            points.append((x, 2150 * math.tan(math.radians(most)) * shape * broken, z))
    row = across + 1
    faces = [
        (k * row + i, k * row + i + 1, (k + 1) * row + i + 1, (k + 1) * row + i)
        for k in range(deep)
        for i in range(across)
    ]
    mesh = room.mesh(points, faces)
    if mesh.polygons[0].normal.y < 0:
        mesh.flip_normals()
    room.add(mesh, (0, 0, 0), rock_, smooth=80)


def road_at(z):
    """Where the old road from the gate is, that far off: it winds down into the valley."""
    far = -5.4 - z
    return 0.10 * far + (0.16 + 0.05 * far) * math.sin(far * (1.3 if far < 6 else 0.22) + (0 if far < 6 else 6.5))


def way_back(z):
    """Where the path into the wood behind the visitor is, that far back. `trodden` draws the same."""
    on = z - 5
    return 1.05 - 0.03 * on + (0.02 + 0.05 * on) * math.sin(0.33 * on)


def edge(turn, far=0):
    """The place `far` metres beyond the end of the room's own ground, in that direction."""
    x, z, reach = NEAR
    return x + (reach - 0.9 + far) * sin(turn), z - (reach - 0.9 + far) * cos(turn)


def meadow(room):
    """Grass and stones between the courtyard and the wood. The Moon is behind them, so their edges shine."""
    pick = random.Random(61)

    def blade(n):
        w, tree = Words(n), n.tree
        ripe = n.range(w.plus(w.times(w.own_y, 1.3), w.times(w.fuzz(0.5, w.world), 0.7)), 0.25, 1.1)
        color = n.blend('#2c3b1c', '#a3a968', ripe)
        n.color(color)
        through, both = n.add('ShaderNodeBsdfTranslucent'), n.add('ShaderNodeMixShader')
        n.link(w.dim(color, 1.5), through, 'Color')
        both.inputs[0].default_value = 0.6
        tree.links.new(n.shader.outputs[0], both.inputs[1])
        tree.links.new(through.outputs[0], both.inputs[2])
        tree.links.new(both.outputs[0], tree.nodes['Material Output'].inputs['Surface'])
        with_air(n)

    def bare(n):
        w = Words(n)
        n.color(n.mix(n.blend('#4a4a45', '#8a877c', w.fuzz(3, w.world)), n.rgb('#3f5524'), n.range(w.up, 0.5, 0.85)))
        w.bump(w.fuzz(6, w.world), 0.8, 0.08)
        with_air(n)

    grass = far_surface(room, 'far grass', blade, '#4c5c30', 0.6)
    stone = far_surface(room, 'far stones', bare, '#6c6a62')
    for _ in range(4):
        points, faces = [], []
        for _ in range(26):
            a, lean, h = pick.uniform(0, 360), pick.uniform(0.1, 0.9), pick.uniform(0.4, 1.1)
            root = Vector((pick.gauss(0, 0.32), 0, pick.gauss(0, 0.32)))
            out, side = Vector((sin(a), 0, cos(a))), Vector((cos(a * 1.7), 0, sin(a * 1.7))) * 0.013
            middle, tip = root + out * lean * h * 0.3 + Vector((0, 0.6 * h, 0)), root + out * lean * h
            first = len(points)
            points += [root - side, root + side, middle + side * 0.6, tip + Vector((0, h * (1 - 0.35 * lean), 0))]
            faces += [(first, first + 1, first + 2), (first, first + 2, first + 3)]
        mesh, spots = room.mesh(points, faces), []
        for i in range(4200):
            turn, far = pick.uniform(-62, 62) if i < 2700 else pick.uniform(62, 298), 48 * pick.random() ** 1.5
            x, z = edge(turn, far)
            # In patches, and not on the old road.
            thick = noise.noise(Vector((x / 4, z / 4, 9))) + 0.6 * noise.noise(Vector((x / 1.3, z / 1.3, 4)))
            if thick < 0.02 or (z < 0 and abs(x - road_at(z)) < 0.6) or (z > 0 and abs(x - way_back(z)) < 0.8):
                continue
            size = pick.uniform(0.16, 0.30) + 0.16 * min(1, thick) + 0.10 * over(2, 28, far)
            spots.append(((x, hills(x, z) - 0.02, z), pick.uniform(0, 360), size))
        room.copies(mesh, grass, spots)
    for k in range(60):
        turn, far = pick.uniform(-58, 58) if k < 40 else pick.uniform(58, 302), 2 + 34 * pick.random() ** 1.3
        x, z = edge(turn, far)
        s = pick.uniform(0.25, 0.8)
        rock(
            room, (s, s * pick.uniform(0.35, 0.6), s * pick.uniform(0.7, 1.1)), (x, hills(x, z), z), stone,
            seed=500 + k, detail=3,
        )
    for k in range(66):
        z = -8.75 - 0.62 * k * (1 + 0.004 * k)
        x = road_at(z) + pick.uniform(-0.45, 0.45)
        rock(
            room, (pick.uniform(0.6, 0.95), 0.12, pick.uniform(0.45, 0.65)), (x, hills(x, z) + 0.03, z), stone,
            seed=600 + k, detail=2, turn=pick.uniform(-20, 20),
        )


def far_leaf(light, dark):
    """A leaf far off, which the Moon shines through."""

    def build(n):
        w, tree = Words(n), n.tree
        color = n.blend(dark, light, n.range(w.fuzz(0.8, w.world), 0.3, 0.7))
        n.color(color)
        through, both = n.add('ShaderNodeBsdfTranslucent'), n.add('ShaderNodeMixShader')
        n.link(w.dim(color, 1.3), through, 'Color')
        both.inputs[0].default_value = 0.45
        tree.links.new(n.shader.outputs[0], both.inputs[1])
        tree.links.new(through.outputs[0], both.inputs[2])
        tree.links.new(both.outputs[0], tree.nodes['Material Output'].inputs['Surface'])
        with_air(n)

    return build


def off_the_paths(x, z):
    """Not on one of the two paths, and not where the visitor looks through the gate."""
    return not (z < 0 and abs(x - road_at(z)) < 1.6 + 0.05 * abs(z)) and not (z > 0 and abs(x - way_back(z)) < 1.1)


def undergrowth(room):
    """What is on the ground of the wood all round: ferns, green and brown, young firs, bare oaks, and trees that
    fell."""
    pick = random.Random(71)
    far_ferns(room, pick)
    young_firs(room, pick)

    def rind(n):
        w = Words(n)
        crust = w.fuzz(1.0, w.world, detail=5, rough=0.65, bend=0.3, stretch=(5, 5, 2))
        color = n.blend('#2a241d', '#8a8071', n.range(crust, 0.34, 0.68))
        n.color(n.mix(
            color, n.blend('#22330f', '#5d7530', crust),
            n.range(w.plus(w.up, w.less(w.fuzz(1.5, w.world), 0.5)), 0.55, 0.85),
        ))
        w.bump(crust, 0.9, 0.08)
        with_air(n)

    m = SimpleNamespace(bark=far_surface(room, 'old wood', rind, '#5a5145', 0.95))
    fallen_trees(room, m, pick)
    # Bare oaks stand between the firs. None of them is under the Moon, and none keeps it off the courtyard.
    for k, (turn, far, r, tall) in enumerate((
        (-57, 22, 0.42, 4.2), (49, 24, 0.44, 4.6), (70, 18, 0.40, 3.9), (101, 21, 0.5, 4.8), (139, 19, 0.42, 4.2),
        (-131, 18, 0.46, 4.4), (-108, 23, 0.44, 4.8), (196, 24, 0.5, 5.0),
    )):
        old_tree(room, m, (far * sin(turn), 2.9 - far * cos(turn)), r, tall, 20 + k, ground=hills, size=1.5)


def far_ferns(room, pick):
    kinds = (
        ('#5d7c35', '#25381a', 430, 0.10), ('#4c6b34', '#1f3018', 330, 0.05), ('#8f5a2a', '#4a2c17', 230, 0.16),
        ('#a27b3c', '#573a1c', 130, 0.18),
    )
    for k, (light, dark, count, least) in enumerate(kinds):
        mat = far_surface(room, ('far fern', k), far_leaf(light, dark), light, 0.7)
        mesh, spots, tries = crown(room, 1, 90 + k, 9, 13), [], 0
        while len(spots) < count and tries < 12000:
            tries += 1
            turn, far = pick.uniform(-180, 180), 0.6 + 34 * pick.random() ** 1.4
            x, z = edge(turn, far)
            grown = noise.noise(Vector((x / 5.5, z / 5.5, 21 + 4 * k))) >= least and off_the_paths(x, z)
            # None right behind the gate, where one looks through it.
            if not grown or (abs(turn) < 24 and far < 6):
                continue
            spots.append(((x, hills(x, z) - 0.03, z), pick.uniform(0, 360), pick.uniform(0.55, 1.05)))
        room.copies(mesh, mat, spots)


def young_firs(room, pick):
    needles = far_surface(room, 'young firs', far_leaf('#4a6a3e', '#20331f'), '#31482b', 0.8)
    for k in range(3):
        leaves, _ = fir(3, 0.36, seed=60 + k, whorls=15)
        spots, tries = [], 0
        while len(spots) < 26 and tries < 5000:
            tries += 1
            turn, far = pick.uniform(27, 333), 2.5 + 26 * pick.random()
            x, z = edge(turn, far)
            size = pick.uniform(0.35, 1.0)
            if noise.noise(Vector((x / 9, z / 9, 55))) < 0.05 or not off_the_paths(x, z):
                continue
            if before_the_columns(x, z) or shades(x, hills(x, z), z, 3 * size):
                continue
            spots.append(((x, hills(x, z) - 0.05, z), pick.uniform(0, 360), size))
        room.copies(leaves, needles, spots)


def fallen_trees(room, m, pick):
    for k, (turn, far, way, long, r) in enumerate((
        (-97, 17, 150, 7, 0.34), (74, 16, 170, 8, 0.36), (118, 17, 60, 7, 0.30), (152, 20, 30, 8, 0.33)
    )):
        x, z = far * sin(turn), 2.9 - far * cos(turn)
        room.add(
            lying_trunk(room, (x, z), (x + long * sin(way), z + long * cos(way)), r, 80 + k, hills), (0, 0, 0), m.bark,
            smooth=60,
        )
        for share in (0.35, 0.6, 0.8):
            px, pz = x + share * long * sin(way), z + share * long * cos(way)
            up = Vector((pick.uniform(-0.6, 0.6), 1, pick.uniform(-0.6, 0.6))).normalized()
            bough(room, m, Vector((px, hills(px, pz) + r, pz)), up, 0.07, pick.uniform(0.7, 1.4), pick, 1)


def mist(room, far, low, high, much, seed, turns=(-180, 180)):
    """A bank of mist, as an upright sheet: thick at its foot, torn at its top. It keeps no light off anything."""

    def veil(n):
        w, tree = Words(n), n.tree
        up = n.add('ShaderNodeSeparateXYZ')
        n.link(n.where('Generated'), up, 0)
        torn = w.fuzz(1.0, w.world, detail=6, rough=0.55, stretch=(2.2 / far, 2.2 / far, 7 / far))
        body = n.range(w.less(w.plus(w.times(torn, 1.15), 0.18), up.outputs['Y']), 0.0, 0.62)
        clear, glow, mixed = (n.add('ShaderNode' + kind) for kind in ('BsdfTransparent', 'Emission', 'MixShader'))
        n.link(air_color(n, w.world), glow, 'Color')
        share = w.times(w.times(body, n.range(up.outputs['Y'], 1.0, 0.7)), much)
        if turns[1] - turns[0] < 360:
            # A single bank gets thin toward its two ends.
            share = w.times(share, w.times(n.range(up.outputs['X'], 0, 0.3), n.range(up.outputs['X'], 1, 0.7)))
        n.link(share, mixed, 0)
        tree.links.new(clear.outputs[0], mixed.inputs[1])
        tree.links.new(glow.outputs[0], mixed.inputs[2])
        tree.links.new(mixed.outputs[0], tree.nodes['Material Output'].inputs['Surface'])

    steps_ = spread(*turns, max(12, round((turns[1] - turns[0]) / 3)))
    points = [(far * sin(t), y, -far * cos(t)) for y in (low, high) for t in steps_]
    n = len(steps_)
    sheet = room.add(
        room.mesh(points, [(k, k + 1, n + k + 1, n + k) for k in range(n - 1)]), (0, 0, 0),
        far_surface(room, ('mist', seed), veil, '#4f70ad', 1),
    )
    sheet.visible_shadow = False


def forest(room):
    pick = random.Random(11)
    room.near_firs = []

    def needle(light, dark):
        def build(n):
            w = Words(n)
            n.color(n.blend(dark, light, n.range(w.fuzz(1.4, w.world), 0.32, 0.68)))
            with_air(n)

        return build

    def stem(n):
        n.color(n.rgb('#3a3028'))
        with_air(n)

    needles = [
        far_surface(room, ('needles', k), needle(a, b), a, 0.8)
        for k, (a, b) in enumerate((('#2f4836', '#18251c'), ('#39502f', '#1c2a1e'), ('#29423e', '#152322')))
    ]
    trunk = far_surface(room, 'far trunks', stem, '#3a3028')
    kinds = [(9, spread_, whorls) for spread_, whorls in ((0.21, 34), (0.25, 31), (0.18, 38), (0.29, 29), (0.23, 33))]
    for k, (tall, wide, whorls) in enumerate(kinds):
        leaves, wood = fir(tall, wide, seed=40 + k, whorls=whorls)
        spots, close = [], []
        # Rows of them: near, down in the valley, and on both ridges.
        for count, nearest, farthest, low, high in (
            (14, 16, 27, 10, 15), (420, 27, 95, 9, 15), (330, 95, 210, 9, 15), (900, 210, 400, 8, 14),
            (900, 560, 860, 9, 16),
        ):
            got = tries = 0
            while got < count and tries < 9000:
                tries += 1
                turn = pick.uniform(-180, 180) if farthest < 100 else pick.uniform(-78, 78)
                far = nearest + (farthest - nearest) * pick.random() ** (1.2 if farthest < 100 else 0.9)
                x, z = far * sin(turn), -far * cos(turn)
                # Clearings, and more of them near by. None of the trees hides the aqueduct.
                if noise.noise(Vector((x / 26, z / 26, 7))) < (-0.12 if far < 95 else -0.5):
                    continue
                if -42 < turn < -12 and 95 < far < 330 and pick.random() < 0.88:
                    continue
                y, size = hills(x, z), pick.uniform(low, high)
                seen, away = math.degrees(math.atan2(x - EYE.x, EYE.z - z)), math.hypot(x - EYE.x, z - EYE.z)
                if far < 95:
                    most = EYE.y + away * math.tan(math.radians(skyline(seen) * pick.uniform(0.6, 1.0))) - y
                    size = min(size, most)
                    if size < 3.0 or (abs(seen) < 27 and far < 40) or (13 < seen < 36 and far < 48):
                        continue
                    if shades(x, y, z, size):
                        continue
                    if far < 70 and abs(x - (road_at(z) if z < 0 else way_back(z))) < 2.2:
                        continue
                    # The nearest stand apart, or they would be one black wall.
                    if far < 27 and any(math.hypot(x - a, z - b) < 5.5 for a, b in close + room.near_firs):
                        continue
                    if before_the_columns(x, z):
                        continue
                got += 1
                if far < 27:
                    close.append((x, z))
                spots.append(((x, y - 0.1, z), pick.uniform(0, 360), size / tall))
        room.near_firs += close
        room.copies(leaves, needles[k % 3], spots)
        room.copies(wood, trunk, spots)


def shades(x, y, z, tall):
    """Whether a tree there would keep the Moon off the courtyard."""
    way = Vector(MOONLIGHT).normalized()
    # Where the shadow of its top and of its middle fall.
    for share in (1, 0.6, 0.3):
        t = (y + share * tall) / -way.y
        px, pz = x + way.x * t, z + way.z * t
        if abs(px) < 4.2 + 0.2 * tall and -5.5 - 0.2 * tall < pz < 4.0 + 0.2 * tall:
            return True
    return False


# Where the columns of a second court stand, where the wood begins on the right: from here to there, as (x, z).
COLONNADE = ((11.7, -6.8), (15.2, 6.2))


def before_the_columns(x, z):
    """Whether something there would hide them from the courtyard."""
    (x0, z0), (x1, z1) = COLONNADE
    return x > 0 and z0 - 3 < z < z1 + 3 and x < x0 + (x1 - x0) * (z - z0) / (z1 - z0) + 2.2


def colonnade(room):
    """What is left of a second court. Two of its columns still carry a stone, the others broke off, and the drums of
    one lie in the grass."""

    def old(n):
        w = Words(n)
        crust = w.fuzz(1.5, w.world, detail=7, rough=0.65)
        color = n.blend('#5a564b', '#b3ac9a', n.range(crust, 0.34, 0.66))
        green = n.range(w.plus(w.up, w.times(w.less(w.fuzz(1.1, w.world), 0.5), 2.2)), 0.42, 0.80)
        n.color(n.mix(color, n.blend('#22330f', '#5d7530', crust), green))
        w.bump(w.fuzz(4, w.world, detail=5), 0.8, 0.10)
        with_air(n)

    m = SimpleNamespace(column=far_surface(room, 'columns', old, '#8f8b80', 0.9))
    start, end = (Vector((x, 0, z)) for x, z in COLONNADE)
    way = (end - start).normalized()
    turn = math.degrees(math.atan2(-way.z, way.x))
    # How high each of them still is, and by how much its broken top slopes.
    kinds = ((2.3, 0.5), (3.5, 0), (3.5, 0), (1.25, 0.4), (2.8, 0.6), (0.0, 0), (3.5, 0), (1.9, 0.5))
    places = [start + (end - start) * k / (len(kinds) - 1) for k in range(len(kinds))]
    ground = [hills(at.x, at.z) for at in places]
    for k, (at, y, kind) in enumerate(zip(places, ground, kinds)):
        far_column(room, m, (at.x, y, at.z), *kind, turn, k)
    # The stone across two of them, and what is left of the next one.
    y = (ground[1] + ground[2]) / 2 + 0.33 + 3.5 + 0.45
    middle = (places[1] + places[2]) / 2
    long = (places[2] - places[1]).length
    for out, low, high in ((0.40, 0, 0.42), (0.46, 0.42, 0.62), (0.60, 0.62, 0.78)):
        room.box(long + 1.0 + out, high - low, 2 * out, (middle.x, y + low, middle.z), m.column, turn=turn, bevel=0.03)
    at, y = places[6], ground[6] + 0.33 + 3.5 + 0.45
    rock(
        room, (1.5, 0.75, 0.9), (at.x + 0.2 * way.x, y - 0.06, at.z + 0.2 * way.z), m.column, seed=9, detail=3, cuts=10,
        turn=turn,
    )
    # The one that fell, and stones of the roof.
    for k, (x, z, about, r) in enumerate(((11.3, 1.1, 62, 0.42), (11.9, 2.35, 75, 0.41), (11.2, 3.5, 40, 0.40))):
        drum(
            room, m, 0, 0.88, r, 170 + k, at=(x, hills(x, z) + r - 0.10, z), tilt=90, turn=about,
            broken=0.3 if k == 2 else 0,
        )
    pick = random.Random(83)
    for k in range(16):
        share, off = pick.random(), pick.uniform(-1.9, 1.6)
        at, s = start + (end - start) * share + Vector((off, 0, 0.3 * off)), pick.uniform(0.3, 0.95)
        rock(
            room, (s, s * pick.uniform(0.5, 0.8), s * pick.uniform(0.6, 1)), (at.x, hills(at.x, at.z) - 0.05, at.z),
            m.column, seed=700 + k, detail=3, cuts=10, turn=pick.uniform(0, 360),
        )


def far_column(room, m, at, tall, broken, turn, k):
    """One column of the second court, or only the block it stood on."""
    x, y, z = at
    room.box(1.25, 0.55, 1.25, (x, y - 0.22, z), m.column, turn=turn + 3 * (-1) ** k, bevel=0.03)
    if not tall:
        return
    foot, rise = y + 0.33, 0.22
    room.lathe([(0.54, 0), (0.56, 0.06), (0.50, 0.12), (0.52, 0.18), (0.44, 0.24)], (x, foot, z), m.column, sides=28)
    while rise < tall - 0.05:
        top = min(tall, rise + 0.9)
        drum(
            room, m, rise + 0.006, top - 0.006, 0.42 - 0.012 * rise, 130 + 9 * k + round(rise), turn=9 * k + 4 * rise,
            broken=broken if top == tall else 0, at=(x + 0.012 * (-1) ** round(rise), foot, z),
        )
        rise = top
    if not broken:
        room.lathe(
            [(0.38, 0), (0.42, 0.05), (0.40, 0.09), (0.58, 0.27), (0.58, 0.30)], (x, foot + tall, z), m.column,
            sides=28,
        )
        room.box(1.24, 0.15, 1.24, (x, foot + tall + 0.30, z), m.column, turn=turn, bevel=0.02)


def aqueduct(room):
    """Two rows of arches across the valley on the left. Some of them are gone. Mist rises behind it, so its outline is
    clear."""

    def old(n):
        w = Words(n)
        n.color(n.blend('#57534a', '#a39c8a', n.range(w.fuzz(0.5, w.world, detail=7, rough=0.65), 0.35, 0.65)))
        w.bump(w.fuzz(0.9, w.world, detail=5), 0.8, 0.5)
        with_air(n, thin=9000, bank=0.6)

    stone = far_surface(room, 'aqueduct', old, '#8f8b80', 0.9)
    start, end = Vector((-150, 0, -84)), Vector((-33, 0, -170))
    way = (end - start).normalized()
    turn = math.degrees(math.atan2(-way.z, way.x))
    count = 13
    wide = (end - start).length / count
    low, high = 14.0, 25.0
    broken = {(1, 5), (1, 6), (1, 7), (1, 12)}
    for tier, (y0, y1, pier, deep) in enumerate(((-14, low, 1.7, 3.6), (low + 0.9, high, 1.3, 2.7))):
        for k in range(count):
            if (tier, k) in broken:
                continue
            at = start + way * wide * (k + 0.5)
            arch_of(room, stone, at, turn, wide, y0, y1, pier, deep)
            room.box(wide, 0.9, deep + 0.7, (at.x, y1, at.z), stone, turn=turn)
            if tier:
                room.box(wide * 0.98, 1.7, 1.9, (at.x, high + 0.9, at.z), stone, turn=turn)
    # What stands of the piers where the upper row fell.
    for k, tall in ((5.0, 4.4), (6.0, 2.0), (7.0, 5.2), (13.0, 3.4)):
        at = start + way * wide * k
        room.box(2.5, tall, 2.6, (at.x, low + 0.9, at.z), stone, turn=turn)


def arch_of(room, mat, at, turn, wide, y0, y1, pier, deep):
    """One bay: the wall between two piers with a round opening in it."""
    half, r = wide / 2, wide / 2 - pier
    spring = y1 - r - 1.0
    curve = [(-r * cos(180 * i / 14), spring + r * sin(180 * i / 14)) for i in range(15)]
    outline = [(-half, y0), (-r, y0), *curve, (r, y0), (half, y0), (half, y1), (-half, y1)]
    front = [Vector(p) for p in outline]
    faces = filled(front, [], [])
    n = len(front)
    points = [(p.x, p.y, deep / 2) for p in front] + [(p.x, p.y, -deep / 2) for p in front]
    faces = [*faces, *(tuple(n + k for k in reversed(face)) for face in faces)]
    faces += [(n + k, n + (k + 1) % n, (k + 1) % n, k) for k in range(n)]
    room.add(room.mesh(points, faces), (at.x, 0, at.z), mat, turn=turn)


def cabin(room):
    """One lit window, a long way off: somebody else is awake."""
    turn, far = 20.2, 172
    x, z = far * sin(turn), 2.9 - far * cos(turn)
    y = hills(x, z) - 0.5

    def black(n):
        n.color(n.rgb('#241f1b'))
        with_air(n, bank=0.3)

    dark = far_surface(room, 'cabin', black, '#241f1b')
    with room.at((x, y, z), -turn + 14):
        room.box(7, 3.4, 5.5, (0, 0, 0), dark)
        ends = [(-4.1, 3.2, 3.4), (4.1, 3.2, 3.4), (4.1, 3.2, -3.4), (-4.1, 3.2, -3.4), (-4.1, 6.2, 0), (4.1, 6.2, 0)]
        room.add(room.outward(room.mesh(ends, [(0, 1, 5, 4), (2, 3, 4, 5), (0, 4, 3), (1, 2, 5)])), (0, 0, 0), dark)
        room.box(1.0, 1.0, 0.05, (-1.3, 1.3, 2.78), room.glow('#ffb45e', 6))


# --- light ---------------------------------------------------------------------------------------------------------


def night(room):
    """The light of the sky: brighter low down, and brightest round the Moon."""
    room.sky('#2a4272', 1.0)
    tree = bpy.context.scene.world.node_tree
    back = tree.nodes['Background']
    where, apart = tree.nodes.new('ShaderNodeTexCoord'), tree.nodes.new('ShaderNodeSeparateXYZ')
    ramp = tree.nodes.new('ShaderNodeValToRGB')
    tree.links.new(where.outputs['Generated'], apart.inputs[0])
    tree.links.new(apart.outputs['Z'], ramp.inputs[0])
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.0, 0.75
    ramp.color_ramp.elements[0].color = (0.060, 0.105, 0.225, 1)
    ramp.color_ramp.elements[1].color = (0.024, 0.048, 0.125, 1)
    tree.links.new(ramp.outputs[0], back.inputs['Color'])


def afternoon(room):
    """The other world's sun. It stands behind the gate, and shines through the opening only: for each of its rays the
    lamp works out where it crosses the gate. So no light goes past the stones on the outside, and its edge is soft."""
    middle, away = Vector((0, 1.9, GATE[2])), 26
    at = middle - AFTERNOON.normalized() * away
    lamp = room.lamp(tuple(at), 82000, '#ffd0a0', 0.55)
    lamp.data.use_nodes = True
    tree = lamp.data.node_tree
    shine = next(node for node in tree.nodes if node.type == 'EMISSION')
    n = Nodes(tree, shine)
    way, apart = n.add('ShaderNodeTexCoord'), n.add('ShaderNodeSeparateXYZ')
    tree.links.new(way.outputs['Normal'], apart.inputs[0])
    # Blender's y goes away from the visitor.
    share = n.math('DIVIDE', at.z - GATE[2], apart.outputs['Y'])
    x = n.math('ADD', n.math('MULTIPLY', apart.outputs['X'], share), at.x)
    high = n.math('ADD', n.math('MULTIPLY', apart.outputs['Z'], share), at.y - GATE[1])
    up = n.math('MAXIMUM', n.math('SUBTRACT', high, SPRING), 0)
    off = n.math('SQRT', n.math('ADD', n.math('MULTIPLY', x, x), n.math('MULTIPLY', up, up)))
    n.link(n.math('MULTIPLY', n.range(off, HALF + 0.02, HALF - 0.16), n.range(high, -0.02, 0.06)), shine, 'Strength')


def curtain(room):
    """Between the courtyard and the wood. It keeps from the wood what the lit stones here would shine back at it.
    Nobody sees it, no lamp is held up by it, and what looks out from the courtyard looks through it."""

    def one_way(n):
        shape, clear, mixed = (n.add('ShaderNode' + kind) for kind in ('NewGeometry', 'BsdfTransparent', 'MixShader'))
        n.color(n.rgb('#000000'))
        n.shader.inputs['Specular IOR Level'].default_value = 0
        n.link(shape.outputs['Backfacing'], mixed, 0)
        n.tree.links.new(n.shader.outputs[0], mixed.inputs[1])
        n.tree.links.new(clear.outputs[0], mixed.inputs[2])
        n.tree.links.new(mixed.outputs[0], n.tree.nodes['Material Output'].inputs['Surface'])

    n, (mx, mz, reach) = 48, NEAR
    points = [
        (mx + (reach - 1.05) * sin(360 * k / n), y, mz - (reach - 1.05) * cos(360 * k / n))
        for y in (-1.5, 7)
        for k in range(n)
    ]
    mesh = room.mesh(points, [(k, (k + 1) % n, n + (k + 1) % n, n + k) for k in range(n)])
    if mesh.polygons[0].normal.dot(mesh.polygons[0].center) < 0:
        mesh.flip_normals()
    with room.far():
        sheet = room.add(mesh, (0, 0, 0), far_surface(room, 'curtain', one_way, '#000000'))
    sheet.visible_camera = sheet.visible_shadow = False


def spare_the_distance(room):
    """The fires and the gate do not light what is far off. Hardly anything of them would get there, and each would need
    a picture of its own for it."""
    away = bpy.data.collections.new('far')
    for thing in room.distance:
        away.objects.link(thing)
    for each in away.collection_objects:
        each.light_linking.link_state = 'EXCLUDE'
    for thing in bpy.data.objects:
        if thing.type == 'LIGHT' and thing.get('layer'):
            thing.light_linking.receiver_collection = away


def finer_in_front(room):
    """Shares out the texture by how near each thing is to a visitor in the courtyard. `room.inside` is larger than
    that, because they can also go back a long way and look at all of it from outside. What only shows from out there is
    a part of its own here, and is drawn coarser."""
    grid = lambda left, far, right, front: np.array([
        (x, -z, y)
        for x in np.linspace(left, right, 7)
        for z in np.linspace(far, front, 7)
        for y in (0.7, 1.25, 1.75)
    ])
    yard, outside = grid(-2.85, -2.95, 2.85, 2.65), grid(*room.inside)
    near = lambda points, eyes: min(5, max(1.1, np.linalg.norm(points[:, None] - eyes[None], axis=2).min()))
    for part in list(room.parts):
        mesh, world = part.data, np.array(part.matrix_world)
        points, middles, ways = (
            np.empty(3 * len(things), np.float32) for things in (mesh.vertices, mesh.polygons, mesh.polygons)
        )
        mesh.vertices.foreach_get('co', points)
        mesh.polygons.foreach_get('center', middles)
        mesh.polygons.foreach_get('normal', ways)
        points, middles = (v.reshape(-1, 3) @ world[:3, :3].T + world[:3, 3] for v in (points, middles))
        part['detail'] *= near(points, outside) / near(points, yard)
        ways = ways.reshape(-1, 3) @ world[:3, :3].T
        turned = ((yard[None] - middles[:, None]) * ways[:, None]).sum(2).max(1) <= 0
        if not turned.any() or part.modifiers:
            continue
        back = part
        if not turned.all():
            back = part.copy()
            back.data = mesh.copy()
            for collection in part.users_collection:
                collection.objects.link(back)
            room.parts.append(back)
            leave_out(mesh, turned)
            leave_out(back.data, ~turned)
        back['detail'] *= 0.38


def leave_out(mesh, faces):
    """Takes these faces away from a mesh."""
    shape = bmesh.new()
    shape.from_mesh(mesh)
    shape.faces.ensure_lookup_table()
    bmesh.ops.delete(shape, geom=[shape.faces[k] for k in np.flatnonzero(faces)], context='FACES')
    shape.to_mesh(mesh)
    shape.free()


def lights(room):
    # Where the moon only grazes a stone, one ray in thousands finds it, and would leave a white dot in the texture.
    bpy.context.scene.cycles.sample_clamp_direct = 20
    room.sun(MOONLIGHT, 3.2, '#a9c4ff', 0.03)
    night(room)
    # The open sky behind the visitor, so that what faces them can be made out.
    room.panel_light((-2.5, 6.5, 7.5), (0, 0.8, -3.5), 210, 7, 5, '#86a6ea')
    with room.layer('gate'):
        room.panel_light((0, 1.95, GATE[2] + 0.02), (0, 1.0, 3), 62, 2 * HALF - 0.1, 3.0, '#ffd2a2')
        afternoon(room)


def build(room):
    room.eye, room.target = tuple(EYE), (0, 1.44, 0)
    room.inside = (-6.6, -7.0, 6.6, 9.6)
    room.headroom = None
    m = palette(room)
    arch(room, m)
    steps(room, m)
    bare = paving(room, m)
    surroundings(room, m)
    old_road(room, m)
    for k, (at, burning) in enumerate(zip(BOWLS, LOGS)):
        fire_bowl(room, m, at, *burning, 7 + k)
    firewood(room, m)
    marker(room, m)
    column(room, m)
    capital(room, m)
    stump(room, m)
    left = walls(room, m)
    fallen(room, m)
    fallen_stones(room, m)
    windfall(room, m)
    others = len(room.parts)
    ends = seat(room, m)
    table(room, m)
    for part in room.parts[others:]:
        # These two stand nearest to the camera that everybody starts with.
        part['detail'] *= 1.75
    greenery(room, m, bare)
    litter(room, m)
    ivy_on_the_gate(room, m)
    ivy_on_the_ruins(room, m, left[0][2])
    on_the_walls(room, m, left)
    sapling(room, m, (-5.18, max(high for a, b, _, high in left[0][2] if a < 0.6 < b) - 0.03, -6.10), 0.95, 5)
    old_tree(room, m, (-3.9, 6.7), 0.40, 3.5, 5)
    old_tree(room, m, (3.8, 7.0), 0.48, 3.9, 9)
    # After all other stones, each of which has the tint of its number.
    broken_ends(room, m, *ends)
    far_off(room)
    curtain(room)
    lights(room)
    spare_the_distance(room)
    finer_in_front(room)
