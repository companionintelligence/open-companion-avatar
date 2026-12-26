"""The concert stage: smoke machines, spark fountains and lamps an hour before the doors open.

The smoke, the sparks and the beams of light are drawn by the app, in `shows/ConcertStage.tsx`. The numbers below are
where it draws them, so one changes only together with the other.

It is baked with `--samples 800 --quality 80`: so many samples leave little noise in its dark corners, and all its files
together stay below 4 MB.
"""

import math
from contextlib import contextmanager

import bmesh
import bpy
import numpy as np
from kit import linear, place

PINK, TEAL, VIOLET, BLUE = '#ff5fae', '#4fdde6', '#7a5cff', '#3f6bff'
GOLD = '#ffb84d'

# Where the smoke comes out, and which way.
SMOKE = (((-2.62, 0.42, -2.2), (0.5, 1, -0.12)), ((2.62, 0.42, -2.2), (-0.5, 1, -0.12)))
# Where the sparks come out, straight up.
SPARKS = ((-1.0, 0.34, -2.72), (1.0, 0.34, -2.72))
# The lamps that turn, in a row under the frame: their middle. And those on the floor before the curtain.
LAMPS = tuple((x, 3.62, -3.6) for x in (-2.5, -1.5, -0.5, 0.5, 1.5, 2.5))
FLOOR_LAMPS = tuple((x, 0.24, -5.1) for x in (-3.4, -1.6, 0.2, 2.9))
# The lamps that are always on and never move, whose beams stand in the haze: the lens, where it points, and its colour.
STILL = (
    ((-2.0, 3.6, -3.46), (-1.9, 0, -2.1), PINK),
    ((-1.0, 3.6, -3.46), (-0.72, 0, -1.9), PINK),
    ((1.0, 3.6, -3.46), (0.72, 0, -1.9), TEAL),
    ((2.0, 3.6, -3.46), (1.9, 0, -2.1), TEAL),
)
# The mirror ball, which turns while the show is on: its middle, and how big it is.
MIRROR, MIRROR_SIZE = (0, 3.05, -3.6), 0.2

# --- where a thing is put, when it leans ------------------------------------------------------------------------------


@contextmanager
def leaning(room, at, turn=0, tilt=0, roll=0):
    """Like `room.at`, for what is built upright and then tipped over."""
    outer = room.frame
    room.frame = outer @ place(at, turn, tilt, roll)
    try:
        yield
    finally:
        room.frame = outer


def toward(way):
    """The turn and the tilt that lay the upright axis of a round thing along a direction."""
    x, y, z = np.array(way, float) / np.linalg.norm(way)
    return {'turn': math.degrees(math.atan2(x, z)), 'tilt': math.degrees(math.acos(y))}


# --- shapes the kit does not have -------------------------------------------------------------------------------------


def skin(room, rings, mat, at=(0, 0, 0), caps=True, **how):
    """A surface over rings of points, all with the same number of them."""
    n = len(rings[0])
    points = [point for ring in rings for point in ring]
    faces = [
        (k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i)
        for k in range(len(rings) - 1)
        for i in range(n)
    ]
    if caps:
        faces += [tuple(range(n - 1, -1, -1)), tuple(range(len(points) - n, len(points)))]
    return room.add(room.outward(room.mesh(points, faces)), at, mat, **how)


def wedge(room, wide, side, at, mat, **how):
    """An outline of (z, y) points as seen from the left, `wide` metres across."""
    return skin(room, [[(s * wide / 2, y, z) for z, y in side] for s in (-1, 1)], mat, at, **how)


def turned(room, profile, at, mat, sides=32, smooth=40, **how):
    """A round surface, open at its ends. A profile on its way up shows its outside, on its way down its inside."""
    turns = [2 * math.pi * i / sides for i in range(sides)]
    points = [(r * math.sin(a), y, r * math.cos(a)) for r, y in profile for a in turns]
    faces = [
        (k * sides + i, k * sides + (i + 1) % sides, (k + 1) * sides + (i + 1) % sides, (k + 1) * sides + i)
        for k in range(len(profile) - 1)
        for i in range(sides)
    ]
    return room.add(room.mesh(points, faces), at, mat, smooth=smooth, **how)


def disc(room, r, at, mat, sides=32, **how):
    """A flat round face, looking up."""
    turns = [2 * math.pi * i / sides for i in range(sides)]
    return room.floor([(r * math.sin(a), r * math.cos(a)) for a in turns], at, mat, **how)


def plate(room, w, d, at, mat, **how):
    """A flat four-cornered face, looking up: tape, paper, a label."""
    return room.floor([(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)], at, mat, **how)


def grid(room, xs, zs, at, mat, keep=None, **how):
    """A flat floor in pieces, so that what furniture hides of it takes no room on the texture."""
    points, row = [(x, 0, z) for z in zs for x in xs], len(xs)
    faces = [
        (k * row + i, (k + 1) * row + i, (k + 1) * row + i + 1, k * row + i + 1)
        for k in range(len(zs) - 1)
        for i in range(row - 1)
        if not keep or keep((xs[i] + xs[i + 1]) / 2, (zs[k] + zs[k + 1]) / 2)
    ]
    return room.add(room.mesh(points, faces), at, mat, **how)


def curve(points, steps=6, closed=False):
    """A smooth line through points."""
    p = [np.array(q, float) for q in points]
    p = [p[-1], *p, p[0], p[1]] if closed else [2 * p[0] - p[1], *p, 2 * p[-1] - p[-2]]
    line = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for t in np.arange(steps) / steps:
            line.append(
                b + (c - a) * t / 2 + (2 * a - 5 * b + 4 * c - d) * t * t / 2 + (3 * b - a - 3 * c + d) * t**3 / 2
            )
    return line if closed else [*line, p[-2]]


def cut(thing, across=(), up=(), out=()):
    """Cuts a part along planes of its own axes, so that what is hidden of a big face can be left out."""
    shape = bmesh.new()
    shape.from_mesh(thing.data)
    for axis, places in enumerate((across, up, out)):
        normal = [float(axis == i) for i in range(3)]
        for spot in places:
            everything = [*shape.verts, *shape.edges, *shape.faces]
            bmesh.ops.bisect_plane(shape, geom=everything, plane_co=[spot * n for n in normal], plane_no=normal)
    shape.to_mesh(thing.data)
    shape.free()
    return thing


def cable(room, points, r=0.006, color='#1b1b1f', steps=4, sides=5, detail=0.4, **how):
    """A cable that lies or hangs softly through these points."""
    return room.tube(curve(points, steps), r, room.paint(color, 0.5), sides=sides, detail=detail, **how)


# --- pictures, painted with numbers -----------------------------------------------------------------------------------


def ink(color):
    return np.array([int(color[i : i + 2], 16) / 255 for i in (1, 3, 5)])


class Print:
    """Flat inks laid one over another, three times too large and then shrunk, so that every edge is smooth.

    `x` runs from 0 to 1 across it, and `y` up from 0 in the same unit.
    """

    def __init__(self, w, h, ground):
        self.w, self.h = w, h
        self.x, self.y = np.meshgrid((np.arange(w * 3) + 0.5) / (w * 3), (np.arange(h * 3) + 0.5) / (w * 3))
        self.inks = np.tile(ink(ground), (h * 3, w * 3, 1))

    def lay(self, where, color, share=1.0):
        self.inks[where] = self.inks[where] * (1 - share) + ink(color) * share

    def box(self, x, y, w, h):
        return (self.x > x) & (self.x < x + w) & (self.y > y) & (self.y < y + h)

    def disc(self, x, y, r):
        return np.hypot(self.x - x, self.y - y) < r

    def done(self):
        return self.inks.reshape(self.h, 3, self.w, 3, 3).mean((1, 3))


def printed(room, key, paint, size=None, lying=False, rough=0.5, coat=0.0, glow=0.0):
    """A picture as a surface: spread over the part it is on, or `size` metres wide about the part's own middle.

    `lying` is for what lies flat, with the foot of the picture towards the part's front. With `glow` it is a screen.
    """

    def build(n):
        picture = paint()
        h, w = picture.shape[:2]
        kept = bpy.data.images.new(str(key), w, h, alpha=False)
        flat = np.ones((h, w, 4), np.float32)
        flat[..., :3] = picture
        kept.pixels.foreach_set(flat.ravel())
        look = n.add('ShaderNodeTexImage', image=kept, extension='EXTEND')
        spot = n.where('Generated')
        if size:
            shift = n.add('ShaderNodeVectorMath', operation='MULTIPLY_ADD')
            n.link(n.where('Object'), shift, 0)
            shift.inputs[1].default_value = (1 / size, 1 / size, -1 / size) if lying else (1 / size, 1 / size, 0)
            shift.inputs[2].default_value = (0.5, 0.5 if lying else 0, 0.5)
            spot = shift.outputs[0]
        if lying:
            apart, flat_ = n.add('ShaderNodeSeparateXYZ'), n.add('ShaderNodeCombineXYZ')
            n.link(spot, apart, 0)
            n.link(apart.outputs[0], flat_, 0)
            n.link(apart.outputs[2] if size else n.math('SUBTRACT', 1, apart.outputs[2]), flat_, 1)
            spot = flat_.outputs[0]
        n.link(spot, look, 'Vector')
        if glow:
            n.link(look.outputs['Color'], n.shader, 'Emission Color')
            n.shader.inputs['Emission Strength'].default_value = glow
        else:
            n.color(look.outputs['Color'])
        n.shader.inputs['Coat Weight'].default_value = coat

    return room.nodes(key, build, color='#000000' if glow else '#808080', rough=rough)


def awake(room, key, paint, rough=0.45, strength=1.5):
    """Like `printed`, for what shines in some places: `paint` gives two pictures, of its colours and of its light."""

    def build(n):
        spot = n.where('Generated')
        for picture, socket in zip(paint(), ('Base Color', 'Emission Color')):
            h, w = picture.shape[:2]
            kept = bpy.data.images.new(f'{key} {socket}', w, h, alpha=False)
            flat = np.ones((h, w, 4), np.float32)
            flat[..., :3] = picture
            kept.pixels.foreach_set(flat.ravel())
            look = n.add('ShaderNodeTexImage', image=kept, extension='EXTEND')
            n.link(spot, look, 'Vector')
            if socket == 'Base Color':
                n.color(look.outputs['Color'])
            else:
                n.link(look.outputs['Color'], n.shader, socket)
        n.shader.inputs['Emission Strength'].default_value = strength

    return room.nodes(key, build, color='#808080', rough=rough)


# --- surfaces ---------------------------------------------------------------------------------------------------------


def axes(n, vector=None):
    apart = n.add('ShaderNodeSeparateXYZ')
    n.link(vector if vector is not None else n.where(), apart, 0)
    return apart.outputs


def pair(n, a, b, c=0.0):
    both = n.add('ShaderNodeCombineXYZ')
    for i, value in enumerate((a, b, c)):
        if isinstance(value, (int, float)):
            both.inputs[i].default_value = value
        else:
            n.link(value, both, i)
    return both.outputs[0]


def clouds(n, vector, scale, detail=5, rough=0.6, bend=0.0):
    noise = n.add('ShaderNodeTexNoise', Scale=scale, Detail=detail, Roughness=rough, Distortion=bend)
    n.link(vector, noise, 'Vector')
    return noise.outputs[0]


# How wide a board of the stage is.
BOARD = 0.145


def boards(n):
    """The stage: boards painted black many times over, and worn again by everybody who has played on them."""
    x, _, z = axes(n)
    wide, long = BOARD, 2.4
    row = n.math('FLOOR', n.math('DIVIDE', x, wide))
    start = n.add('ShaderNodeTexWhiteNoise', noise_dimensions='1D')
    n.link(row, start, 'W')
    along = n.math('ADD', n.math('DIVIDE', z, long), n.math('MULTIPLY', start.outputs['Value'], 7))
    piece = n.add('ShaderNodeTexWhiteNoise', noise_dimensions='2D')
    n.link(pair(n, row, n.math('FLOOR', along)), piece, 'Vector')
    edge = n.math('PINGPONG', x, wide / 2)
    joint = n.math(
        'MINIMUM',
        n.range(edge, 0.0007, 0.003, 0.12),
        n.range(n.math('PINGPONG', along, 0.5), 0.0004, 0.0016, 0.12),
    )
    # The paint is dull where feet have been, and gone where a board stands up a little.
    trodden = n.range(clouds(n, n.where(), 0.75, 4), 0.38, 0.66)
    fine = clouds(n, pair(n, n.math('MULTIPLY', x, 26), 0, n.math('MULTIPLY', z, 2.2)), 1, 3, 0.7)
    paint = n.scale(
        n.blend('#2b2b31', '#4c4a50', n.math('MULTIPLY', trodden, n.range(fine, 0.3, 0.75))),
        n.range(piece.outputs['Value'], 0, 1, 0.72, 1.3),
    )
    bare = n.math(
        'MULTIPLY',
        n.range(edge, 0.002, 0.016, 1, 0),
        n.range(clouds(n, n.where(), 3.1, 6, 0.75), 0.55, 0.68),
    )
    bare = n.math(
        'MAXIMUM',
        bare,
        n.math('MULTIPLY', n.range(clouds(n, n.where(), 1.35, 7, 0.78), 0.64, 0.7), n.range(fine, 0.45, 0.6)),
    )
    paint = n.mix(paint, n.rgb('#8a7055'), n.math('MULTIPLY', bare, 0.7))
    # Cases dragged over it leave long pale scratches, each way they were dragged.
    scratched = 0
    for angle, seed, much in ((14, 3.0, 0.7), (-38, 11.0, 0.69), (71, 23.0, 0.705)):
        cos, sin = math.cos(math.radians(angle)), math.sin(math.radians(angle))
        u = n.math('ADD', n.math('MULTIPLY', x, cos), n.math('MULTIPLY', z, sin))
        v = n.math('SUBTRACT', n.math('MULTIPLY', z, cos), n.math('MULTIPLY', x, sin))
        line = clouds(n, pair(n, n.math('MULTIPLY', u, 1.3), n.math('MULTIPLY', v, 70), seed), 1, 2, 0.5)
        line = n.math(
            'MULTIPLY', n.range(line, much, much + 0.035), n.range(clouds(n, pair(n, u, v, seed), 1.7, 2), 0.5, 0.62)
        )
        scratched = n.math('MAXIMUM', line, scratched)
    paint = n.mix(paint, n.rgb('#8f8c92'), n.math('MULTIPLY', scratched, 0.45))
    # Two screws in every board, wherever a joist runs under it.
    middle = n.math(
        'ABSOLUTE', n.math('SUBTRACT', n.math('MULTIPLY', n.math('FRACT', n.math('DIVIDE', x, wide)), wide), wide / 2)
    )
    du, dv = n.math('SUBTRACT', middle, 0.045), n.math('PINGPONG', n.math('ADD', z, 0.1), 0.3)
    far = n.math('SQRT', n.math('ADD', n.math('MULTIPLY', du, du), n.math('MULTIPLY', dv, dv)))
    paint = n.mix(paint, n.rgb('#0c0c0e'), n.range(far, 0.0062, 0.0075, 0.8, 0))
    paint = n.mix(paint, n.rgb('#a9abb0'), n.range(far, 0.0036, 0.005, 0.75, 0))
    n.color(n.scale(paint, joint))
    dull = n.math('ADD', n.range(trodden, 0, 1, 0.2, 0.4), n.math('MULTIPLY', scratched, 0.2))
    dull = n.math('ADD', dull, n.range(piece.outputs['Value'], 0, 1, -0.05, 0.07))
    # Two places near the front mirror the coloured lamps of the back straight at the visitor, brighter than whoever
    # stands behind them. The gloss is worn off there, so what is left is a soft sheen.
    across = n.math('SUBTRACT', n.math('ABSOLUTE', x), 0.93)
    ahead = n.math('MULTIPLY', n.math('SUBTRACT', z, 0.68), 0.75)
    off = n.math('SQRT', n.math('ADD', n.math('MULTIPLY', across, across), n.math('MULTIPLY', ahead, ahead)))
    off = n.math('ADD', off, n.range(fine, 0.3, 0.75, -0.08, 0.08))
    n.link(n.math('MAXIMUM', dull, n.range(off, 0.25, 0.85, 0.36, 0.2)), n.shader, 'Roughness')
    n.link(n.range(off, 0.25, 0.85, 0.27, 0.5), n.shader, 'Specular IOR Level')
    # No two boards lie quite level, so what the floor mirrors is broken at every joint.
    lean = n.add('ShaderNodeVectorMath', operation='MULTIPLY_ADD')
    n.link(piece.outputs['Color'], lean, 0)
    lean.inputs[1].default_value, lean.inputs[2].default_value = (0.03, 0.014, 0), (-0.015, -0.007, 1)
    level = n.add('ShaderNodeVectorMath', operation='NORMALIZE')
    n.link(lean, level, 0)
    n.link(level, n.shader, 'Normal')


def velvet(room, key, color, deep, pale=1.7, hem=0.0):
    """Heavy cloth that is paler where it is seen aslant, with the marks of its folds, and a hem."""

    def build(n):
        x, y, _ = axes(n)
        edge = n.add('ShaderNodeLayerWeight', Blend=0.4)
        streaks = clouds(n, pair(n, n.math('MULTIPLY', x, 9), n.math('MULTIPLY', y, 0.5)), 1, 3, 0.6)
        pile = n.blend(deep, color, n.range(streaks, 0.3, 0.68))
        pile = n.scale(pile, n.range(edge.outputs['Facing'], 0.05, 0.85, 0.85, pale))
        if hem:
            pile = n.scale(pile, n.range(n.math('ABSOLUTE', n.math('SUBTRACT', y, hem)), 0.003, 0.012, 0.35, 1))
        n.color(pile)

    return room.nodes(('velvet', key), build, rough=0.92)


def tolex(room, color, other):
    """The grained plastic that amplifiers and cases are covered with."""

    def build(n):
        grain = n.add('ShaderNodeTexVoronoi', Scale=170)
        n.link(n.where(), grain, 'Vector')
        worn = clouds(n, n.where(), 5, 6, 0.7)
        n.color(
            n.scale(
                n.blend(color, other, n.range(worn, 0.3, 0.7)), n.range(grain.outputs['Distance'], 0, 0.6, 1.25, 0.72)
            )
        )
        n.link(n.range(worn, 0.3, 0.7, 0.38, 0.6), n.shader, 'Roughness')

    return room.nodes(('tolex', color), build, rough=0.5)


def weave(room, key, color, thread, stripe=None, speakers=(), reach=0.14):
    """The cloth before a loudspeaker, in which the round holes behind it can be guessed."""

    def build(n):
        x, y, _ = axes(n)
        # Its threads are too fine to be told apart from where people stand, so they are a grain that runs both ways.
        warp = clouds(n, pair(n, n.math('MULTIPLY', x, 300), n.math('MULTIPLY', y, 60)), 1, 1)
        weft = clouds(n, pair(n, n.math('MULTIPLY', x, 60), n.math('MULTIPLY', y, 300)), 1, 1)
        look = n.blend(color, thread, n.range(n.math('ADD', warp, weft), 0.68, 1.38))
        if stripe:
            look = n.mix(look, n.rgb(stripe), n.range(n.math('PINGPONG', y, 0.032), 0.0012, 0.0034, 0.7, 0))
        seen = 1.0
        for sx, sy in speakers:
            du, dv = n.math('SUBTRACT', x, sx), n.math('SUBTRACT', y, sy)
            far = n.math('SQRT', n.math('ADD', n.math('MULTIPLY', du, du), n.math('MULTIPLY', dv, dv)))
            # The cone lies back in the dark. What light there is comes from above, so it meets the lower half of the
            # cone, the upper half of the cap in its middle, and the rubber that it swings in.
            cone = n.range(dv, -reach, reach * 0.7, 0.62, 0.24)
            cap = n.math(
                'MULTIPLY',
                n.range(far, reach * 0.3, reach * 0.36, 1, 0),
                n.range(dv, -reach * 0.3, reach * 0.3, 0.1, 0.62),
            )
            rubber = n.range(
                n.math('ABSOLUTE', n.math('SUBTRACT', far, reach * 0.84)), reach * 0.02, reach * 0.09, 0.24, 0
            )
            behind = n.math('ADD', n.math('ADD', cone, cap), rubber)
            open_ = n.range(far, reach * 0.94, reach * 1.0, 1, 0)
            rim = n.range(n.math('ABSOLUTE', n.math('SUBTRACT', far, reach * 1.035)), 0.001, 0.007, 0.45, 0)
            hole = n.math('ADD', n.math('ADD', n.math('MULTIPLY', open_, n.math('SUBTRACT', behind, 1)), 1), rim)
            seen = n.math('MULTIPLY', hole, seen)
        cloud = n.range(clouds(n, n.where(), 3, 4), 0.3, 0.7, 0.88, 1.1)
        n.color(n.scale(look, n.math('MULTIPLY', cloud, seen)))

    return room.nodes(('weave', key), build, rough=0.9)


def laminate(room, color, other, w, d):
    """The lid of a case that people sit on: dull in the middle, scratched each way, and rubbed pale along its edges."""

    def build(n):
        x, _, z = axes(n)
        spread = clouds(n, n.where(), 4, 6, 0.7)
        paint = n.blend(color, other, n.range(spread, 0.3, 0.7))
        near = n.math(
            'MINIMUM',
            n.math('SUBTRACT', w / 2, n.math('ABSOLUTE', x)),
            n.math('SUBTRACT', d / 2, n.math('ABSOLUTE', z)),
        )
        rubbed = n.math(
            'MULTIPLY', n.range(near, 0.0, 0.07, 1, 0), n.range(clouds(n, n.where(), 9, 6, 0.75), 0.42, 0.6)
        )
        marks = rubbed
        for angle, seed, much in ((21, 5.0, 0.66), (-52, 13.0, 0.67), (83, 29.0, 0.66)):
            cos, sin = math.cos(math.radians(angle)), math.sin(math.radians(angle))
            u = n.math('ADD', n.math('MULTIPLY', x, cos), n.math('MULTIPLY', z, sin))
            v = n.math('SUBTRACT', n.math('MULTIPLY', z, cos), n.math('MULTIPLY', x, sin))
            line = clouds(n, pair(n, n.math('MULTIPLY', u, 3.4), n.math('MULTIPLY', v, 120), seed), 1, 2, 0.5)
            line = n.math(
                'MULTIPLY', n.range(line, much, much + 0.04), n.range(clouds(n, pair(n, u, v, seed), 4, 2), 0.46, 0.6)
            )
            marks = n.math('MAXIMUM', marks, line)
        # Somebody put a mug down here, twice.
        for u, v in ((-0.3, -0.13), (-0.262, -0.105)):
            du, dv = n.math('SUBTRACT', x, u), n.math('SUBTRACT', z, v)
            far = n.math('SQRT', n.math('ADD', n.math('MULTIPLY', du, du), n.math('MULTIPLY', dv, dv)))
            ring = n.range(n.math('ABSOLUTE', n.math('SUBTRACT', far, 0.041)), 0.001, 0.0035, 0.7, 0)
            marks = n.math('MAXIMUM', marks, n.math('MULTIPLY', ring, n.range(clouds(n, n.where(), 22, 2), 0.4, 0.55)))
        n.color(n.mix(paint, n.rgb('#a9b4b6'), n.math('MULTIPLY', marks, 0.6)))
        n.link(n.range(spread, 0.3, 0.7, 0.3, 0.5), n.shader, 'Roughness')

    return room.nodes(('laminate', color), build, rough=0.4)


def sparkle(room, key, color, deep, flash):
    """The wrap of a drum: flakes of metal in clear lacquer."""

    def build(n):
        flakes = n.add('ShaderNodeTexVoronoi', Scale=130)
        n.link(n.where(), flakes, 'Vector')
        value = axes(n, flakes.outputs['Color'])[0]
        look = n.blend(deep, color, n.range(value, 0.1, 0.8))
        n.color(n.mix(look, n.rgb(flash), n.range(value, 0.86, 0.93)))
        n.link(n.range(value, 0, 1, 0.5, 0.22), n.shader, 'Roughness')

    return room.surface(('sparkle', key), color, 0.35, metal=0.35, build=build, coat=0.8)


def cymbal_brass(room, color='#efab4a', deep='#b36c26'):
    """Beaten brass, with the fine rings of the lathe, which draw every lamp out into a fan."""

    def build(n):
        x, _, z = axes(n)
        r = n.math('SQRT', n.math('ADD', n.math('MULTIPLY', x, x), n.math('MULTIPLY', z, z)))
        ring = n.add('ShaderNodeTexNoise', noise_dimensions='1D', Scale=230, Detail=3)
        n.link(r, ring, 'W')
        beaten = clouds(n, n.where(), 26, 2)
        around = n.math('ARCTAN2', x, z)
        fan = 0.0
        for turn, narrow, much in ((0.5, 14, 0.75), (1.75, 40, 0.4), (-0.7, 60, 0.3)):
            wedge_ = n.math('POWER', n.math('ABSOLUTE', n.math('COSINE', n.math('SUBTRACT', around, turn))), narrow)
            fan = n.math('ADD', n.math('MULTIPLY', wedge_, much), fan)
        worn = n.math('MULTIPLY', n.range(beaten, 0.3, 0.7, 0.72, 1.05), n.math('ADD', fan, 0.86))
        n.color(n.scale(n.blend(deep, color, n.range(ring.outputs[0], 0.3, 0.7)), worn))
        n.link(n.range(beaten, 0.3, 0.7, 0.4, 0.28), n.shader, 'Roughness')

    return room.surface(('cymbal', color), color, 0.3, metal=0.45, build=build)


def alu(room):
    """Aluminium that has been carried in and out of a lorry a hundred times."""
    return room.surface('alu', '#c3c7ce', 0.4, metal=0.55)


def chrome(room):
    return room.surface('chrome', '#d9dce2', 0.2, metal=0.8)


def dark(room):
    """The black that everything on a stage is painted with."""
    return room.surface('dark', '#2a2a2f', 0.45)


def lens(room, color, strength=1.5, size=0.08):
    """The coloured glass of a lamp: nearly white where the bulb is behind it, and its own colour towards the rim."""

    def build(n):
        x, _, z = axes(n)
        r = n.math('SQRT', n.math('ADD', n.math('MULTIPLY', x, x), n.math('MULTIPLY', z, z)))
        heart = n.range(r, size * 0.1, size * 0.75, 1, 0)
        n.link(n.mix(n.rgb(color), n.rgb('#fff6ea'), n.math('MULTIPLY', heart, 0.75)), n.shader, 'Emission Color')
        rings = n.range(n.math('PINGPONG', r, size * 0.07), 0, size * 0.07, 0.85, 1.1)
        n.link(
            n.math('MULTIPLY', n.math('MULTIPLY', n.range(heart, 0, 1, 0.55, 1.25), strength), rings),
            n.shader,
            'Emission Strength',
        )

    mat = room.surface(('glow', color, strength, '#141416', room.lit_by, 'lens'), '#141416', 0.2, build=build)
    if room.lit_by:
        mat['layer'] = room.lit_by
    return mat


# --- the house --------------------------------------------------------------------------------------------------------

# The stage runs from its front edge back to the wall behind the curtain, and lies `RAISED` above the floor of the hall.
EDGE, BACK, SIDE, RAISED = 3.9, -8.3, 9.0, 1.1
HALL, ROOF = 17.0, 7.6
CURTAIN = -5.7
# Where the curtain stands open and shows what is behind it.
GAP = (4.95, 6.4)


def drape(
    room, x0, x1, high, at, mat, fold=0.34, deep=0.09, seed=1, rows=5, steps=8, turn=0, tight=0.55, part=(0, 1), **how
):
    """A curtain in folds of which no two are of one width. `at` is where x is 0 at its foot, and it faces +z.

    `part` takes only a piece of its height, so that what hangs out of sight can be drawn more coarsely. From the foot
    to the top each piece of a fold keeps its direction and changes only its width. So all of them are flat, and the
    two halves of one always lie together on the texture: apart, each would run out into a point there, and take the
    light of its neighbours.
    """
    dice = np.random.default_rng(seed)
    count = max(2, round((x1 - x0) / fold))
    wide = dice.uniform(0.68, 1.35, count)
    wide *= (x1 - x0) / wide.sum()
    ends = x0 + np.concatenate(([0], np.cumsum(wide)))
    phase, big = dice.uniform(0, 6.28, count), (wide * count / (x1 - x0)) ** 0.8
    t, folds = np.linspace(0, 1, steps + 1), []
    for k in range(count):
        across = wide[k] * (t + 0.32 * math.sin(phase[k] * 2) * np.sin(math.pi * t) * t * (1 - t))
        swell = min(deep * big[k] * (0.7 + 0.45 * tight), wide[k] * 0.33) * np.sin(math.pi * t) ** 1.35
        pieces = np.diff(np.stack((across, swell)), axis=1)
        # The changes of width that leave both ends of the fold where they are.
        free = np.eye(steps) - np.linalg.pinv(pieces) @ pieces
        steep = np.abs(pieces[1]) / np.hypot(*pieces)
        folds.append((pieces, free @ dice.uniform(-1, 1, (steps, 2)), free @ steep))
    points = []
    for up in np.linspace(*part, rows + 1):
        for k, (pieces, wander, steep) in enumerate(folds):
            change = wander @ (math.sin(phase[k] + up * 4), math.cos(phase[k] * 2 + up * 3)) * 0.32
            change += steep * (0.4 - up) * (1 - tight) * 1.6
            x, z = np.cumsum(pieces * (1 + np.clip(change, -0.7, 0.9)), axis=1)
            points += [(ends[k], high * up, 0)]
            points += [(ends[k] + x[j], high * up, z[j]) for j in range(steps - 1)]
        points.append((x1, high * up, 0))
    row = count * steps + 1
    faces = [
        (k * row + i, k * row + i + 1, (k + 1) * row + i + 1, (k + 1) * row + i)
        for k in range(rows)
        for i in range(row - 1)
    ]
    return room.add(room.mesh(points, faces), at, mat, turn=turn, smooth=60, **how)


def stage_floor(room):
    mat = room.nodes('boards', boards, rough=0.3)
    # In pieces that meet where two boards do, because those lie closer together on the texture than one large one. What
    # the visitor sees from near is drawn finer.
    for x0, x1 in ((-29, -10), (-10, 10), (10, 29)):
        for z0, z1, rows, detail in (
            (-2.8, -2.0, 1, 1.05), (-2.0, 0.4, 4, 1.5 if x1 < 29 else 1.2), (0.4, EDGE, 5, 0.95)
        ):
            grid(room, np.linspace(x0, x1, 5) * BOARD, np.linspace(z0, z1, rows + 1), (0, 0, 0), mat, detail=detail)
    # Farther back it goes round the riser, which hides what is under it.
    left, right, behind = RISER[0] - 1.25, RISER[0] + 1.25, RISER[1] - 0.95
    grid(room, np.linspace(-29 * BOARD, left, 7), np.linspace(-5.95, -2.8, 7), (0, 0, 0), mat, detail=1.05)
    grid(room, np.linspace(right, 29 * BOARD, 4), np.linspace(-5.95, -2.8, 7), (0, 0, 0), mat, detail=1.05)
    grid(room, np.linspace(left, right, 4), (-5.95, behind), (0, 0, 0), mat, detail=0.5)
    grid(room, np.linspace(left, right, 4), (-3.0, -2.8), (0, 0, 0), mat, detail=1.05)
    for side in (-1, 1):
        across = sorted((side * 29 * BOARD, side * SIDE))
        grid(room, np.linspace(*across, 5), np.linspace(-5.95, EDGE, 11), (0, 0, 0), mat, detail=0.5)
    grid(room, np.linspace(29 * BOARD, SIDE, 5), np.linspace(BACK, -5.95, 4), (0, 0, 0), mat, detail=0.6)
    # Its front edge, as the first row of the audience knows it.
    room.box(SIDE * 2, 0.05, 0.06, (0, -0.05, EDGE), alu(room), detail=0.4)


# The drapes in the wings: how far from the middle each hangs, how deep, and its width.
LEGS = ((6.2, -3.9, 1.9), (5.9, -1.2, 2.4), (5.9, 1.4, 2.4))


def curtains(room):
    main = velvet(room, 'main', '#6b6480', '#38344a', hem=0.16)
    legs = velvet(room, 'legs', '#5a5664', '#312e3a', hem=0.12)
    tabs = velvet(room, 'tabs', '#8a2434', '#430f1b', hem=0.14)
    # A fold has few faces, and wide ones: where one is only a dot or two wide on the texture, the light of whatever
    # lies beside it there shines through as a thin line.
    parts = ((-SIDE, -5.0, 3, 2, 3, 0.44, 1.3), (-5.0, GAP[0], 5, 3, 6, 0.34, 2.0), (GAP[1], SIDE, 8, 2, 3, 0.44, 1.3))
    for x0, x1, seed, rows, steps, fold, detail in parts:
        how = {'fold': fold, 'seed': seed, 'steps': steps}
        drape(room, x0, x1, 6.8, (0, 0, CURTAIN), main, rows=rows, detail=detail, part=(0, 0.8), **how)
        drape(room, x0, x1, 6.8, (0, 0, CURTAIN), main, rows=1, detail=detail * 0.6, part=(0.8, 1), **how)
    for i, (x, z, w) in enumerate(LEGS):
        for side in (-1, 1):
            at, turn, how = (side * x, 0, z), -18 * side, {'fold': 0.48, 'deep': 0.13, 'rows': 1, 'steps': 3}
            drape(room, -w / 2, w / 2, 5.9, at, legs, seed=12 + 2 * i + side, turn=turn, detail=1.3, **how)
            # The same from the back, for whoever looks out at the hall.
            behind = (side * x, 0, z - 0.002)
            drape(room, -w / 2, w / 2, 5.9, behind, legs, seed=12 + i, turn=180 + turn, detail=1.0, **how)
    for z, seed in ((-4.9, 21), (-1.9, 22), (1.2, 23)):
        drape(room, -7.4, 7.4, 1.5, (0, 5.3, z), legs, fold=0.8, deep=0.1, seed=seed, rows=1, steps=3, detail=0.7)
    for x, seed in ((-5.3, 31), (5.3, 32)):
        drape(
            room,
            -0.85,
            0.85,
            5.6,
            (x, 0, 3.55),
            tabs,
            fold=0.3,
            deep=0.1,
            seed=seed,
            rows=2,
            steps=5,
            turn=180,
            detail=1.2,
        )


def walls(room):
    brick = room.tiles('#8d4f3d', '#5b524b', w=0.23, h=0.078, gap=0.012, shift=0.5, vary=0.28, rough=0.85)
    # Beside the stage they are of large blocks, painted black by hand.
    black = room.tiles('#443f43', '#2b292d', w=0.44, h=0.215, gap=0.014, shift=0.5, vary=0.26, rough=0.7)
    plum = room.mottled('#4b3140', '#33222f', 0.9, 0.7, 0.9)
    roof = room.mottled('#25232b', '#1a191f', 1.0, 0.6, 0.95)
    # Of the wall at the very back only as much is built as shows where the curtain stands open.
    room.wall((5.3, BACK), (SIDE, BACK), 5.2, brick, detail=1.5)
    room.wall((5.3, BACK), (SIDE, BACK), ROOF - 5.2, brick, y=5.2, detail=0.5)
    for side in (-1, 1):
        ends = [(side * SIDE, BACK), (side * SIDE, 3.95)]
        for y, high, detail in ((0, 2.8, 1.2), (2.8, ROOF - 2.8, 0.7)):
            cut(room.wall(*ends[::side], high, black, y=y, detail=detail), np.arange(1, 12, 1.4))
        ends = [(side * SIDE, 4.3), (side * SIDE, HALL)]
        room.wall(*ends[::side], ROOF + RAISED, plum, y=-RAISED, detail=0.4)
    # The wall that the stage looks out through.
    opening = [(SIDE - 5.6, 0, 11.2, 5.7)]
    room.wall((SIDE, 3.95), (-SIDE, 3.95), ROOF, black, holes=opening, thick=0.4, detail=0.6)
    room.floor([(-SIDE, BACK), (SIDE, BACK), (SIDE, HALL), (-SIDE, HALL)], (0, ROOF, 0), roof, up=False, detail=0.25)


def backstage(room):
    """What the gap in the curtain shows: the way out, a lamp over it, and what hangs about there."""
    with room.at((7.42, 0, BACK)):
        frame, leaf = room.paint('#3d4247', 0.5), room.mottled('#7d929b', '#647983', 3, 0.6, 0.5)
        for side in (-1, 1):
            room.box(0.09, 2.16, 0.1, (side * 0.545, 0, 0.05), frame, bevel=0.006)
        room.box(1.18, 0.09, 0.1, (0, 2.16, 0.05), frame, bevel=0.006)
        room.box(1.0, 2.12, 0.05, (0, 0.02, 0.03), leaf, detail=1.4)
        room.box(0.86, 0.26, 0.004, (0, 0.05, 0.057), alu(room), detail=1.2)
        room.tube(
            [(-0.4, 1.02, 0.055), (-0.4, 1.02, 0.12), (0.4, 1.02, 0.12), (0.4, 1.02, 0.055)],
            0.017,
            chrome(room),
            bend=0.03,
            detail=1.4,
        )
        for x in (-0.43, 0.43):
            room.box(0.06, 0.13, 0.03, (x, 0.955, 0.065), frame)
        # Green, and nothing on it but its light: everybody knows what that means.
        with room.at((0, 2.4, 0.03)):
            room.box(0.52, 0.2, 0.09, (0, 0, 0.045), frame, bevel=0.01)
            room.sheet(0.47, 0.155, (0, 0.022, 0.0915), room.glow('#2fdc84', 1.5), detail=1.3)
        bulkhead(room, (-0.02, 3.05, 0.02))
        # A pipe comes down beside the door and turns off along the wall.
        room.tube([(0.86, ROOF, 0.05), (0.86, 1.5, 0.05), (1.5, 1.5, 0.05)], 0.028, frame, bend=0.1, sides=8)
        room.tube([(-0.78, ROOF, 0.03), (-0.78, 1.36, 0.03)], 0.013, frame, sides=6)
        room.box(0.1, 0.16, 0.05, (-0.78, 1.2, 0.03), frame, bevel=0.008)
        extinguisher(room, (-0.8, 0.42, 0.11))
        for i, (y, turn) in enumerate(((2.05, 12), (1.98, -14))):
            coil(room, (-0.92 + 0.05 * i, y, 0.08 + 0.05 * i), 0.17, turn, ('#d98324', '#1d1d21')[i])
        ladder(room)
    room.lamp((7.4, 2.95, BACK + 0.55), 210, '#ffc07a', 0.07)


def bulkhead(room, at):
    """A lamp in a cage on a wall."""
    x, y, z = at
    room.cylinder(0.095, 0.035, at, dark(room), tilt=90, sides=16)
    room.ball(0.075, (x, y, z + 0.055), room.glow('#ffc98d', 1.7), sides=10)
    for turn in (0, 60, 120):
        a = math.radians(turn)
        bow = [(0.088 * s, 0.035 + 0.075 * math.sqrt(1 - s * s)) for s in np.linspace(-1, 1, 6)]
        room.tube([(x + u * math.cos(a), y + u * math.sin(a), z + w) for u, w in bow], 0.004, dark(room), sides=3)


def extinguisher(room, at):
    with room.at(at):
        red = room.paint('#c23327', 0.3)
        room.lathe(
            [(0.07, 0), (0.075, 0.01), (0.075, 0.4), (0.055, 0.46), (0.025, 0.485), (0.025, 0.51), (0, 0.51)],
            (0, 0, 0),
            red,
            sides=18,
            detail=1.2,
        )
        room.box(0.03, 0.045, 0.1, (0, 0.5, 0.02), dark(room))
        room.tube([(0.02, 0.52, 0), (0.1, 0.48, 0.01), (0.1, 0.25, 0.02)], 0.009, dark(room), bend=0.05, sides=6)
        room.sheet(0.09, 0.12, (0, 0.17, 0.0765), room.paint('#e8e2d2', 0.6), detail=1.2)


def coil(room, at, r, turn=0, color='#1d1d21', rounds=4, thick=0.009):
    """A cable wound up and hung on a hook, or thrown in a corner when it lies."""
    line = [
        (
            (r + 0.018 * math.sin(a * 0.73 + turn)) * math.sin(a),
            (r * 1.1 + 0.018 * math.cos(a * 0.61)) * math.cos(a) - r,
            0.022 * math.sin(a * 0.37 + turn),
        )
        for a in np.linspace(0, 2 * math.pi * rounds, rounds * 14)
    ]
    return room.tube(line, thick, room.paint(color, 0.5), at=at, turn=turn, sides=5)


def ladder(room):
    """It leans on the wall, a little farther along than the door."""
    wood = room.wood('#b88a56', '#7a5230', along='y', scale=2)
    with leaning(room, (0.92, 0, 0.62), tilt=-9.5):
        for x in (-0.19, 0.19):
            room.box(0.03, 3.4, 0.055, (x * 1.12, 0, 0), wood, detail=1.1)
        for i in range(10):
            room.cylinder(0.014, 0.4, (-0.2, 0.28 + 0.31 * i, 0), wood, roll=-90, sides=8)


# --- the hall, dark and empty -----------------------------------------------------------------------------------------


def hall(room):
    """What the companion looks out at: a barrier, the desk of the sound engineer, a balcony, and lamps turned low."""
    low = -RAISED
    floor = room.mottled('#5a4a4a', '#3a3032', 0.8, 0.7, 0.32)
    grid(room, np.linspace(-SIDE, SIDE, 7), np.linspace(EDGE, HALL, 7), (0, low, 0), floor, detail=0.4)
    plum, trim = room.mottled('#6b3f50', '#4a2c3c', 0.9, 0.7, 0.9), room.paint('#a07448', 0.45)
    deep, brass = room.mottled('#5d3848', '#412735', 0.9, 0.7, 0.9), room.metal('#c89b55', 0.3)
    front, y = 12.4, 2.3
    room.wall((SIDE, HALL), (-SIDE, HALL), ROOF + RAISED, deep, y=low, detail=0.4)
    # The balcony: its front in panels between two mouldings, a rail on it, two rows of seats, and lamps along its foot.
    room.box(SIDE * 2, 0.95, 0.14, (0, y, front + 0.07), plum, detail=0.5)
    room.floor([(-SIDE, front), (SIDE, front), (SIDE, HALL), (-SIDE, HALL)], (0, y, 0), deep, up=False, detail=0.3)
    for up, tall, out in ((0, 0.09, 0.05), (0.84, 0.11, 0.06)):
        room.box(SIDE * 2, tall, out, (0, y + up, front - out / 2), trim, detail=0.7)
    for i in range(9):
        x = -SIDE + 2 * (i + 0.5)
        for side in (-1, 1):
            room.box(0.035, 0.6, 0.02, (x + side * 0.82, y + 0.17, front - 0.01), trim, detail=0.7)
        for up in (0.17, 0.735):
            room.box(1.64, 0.035, 0.02, (x, y + up, front - 0.01), trim, detail=0.7)
        turned(room, [(0.085, 0), (0.03, 0.09)], (x + 0.2, y - 0.03, front - 0.1), trim, sides=8, detail=0.8)
        room.ball(0.045, (x + 0.2, y - 0.045, front - 0.1), room.glow('#ffb765', 1.7), sides=6, detail=0.8)
    room.tube([(-SIDE, y + 1.16, front + 0.02), (SIDE, y + 1.16, front + 0.02)], 0.028, brass, sides=5, detail=0.8)
    for i in range(10):
        room.tube(
            [(-SIDE + 2 * i, y + 0.95, front + 0.02), (-SIDE + 2 * i, y + 1.16, front + 0.02)], 0.013, brass, sides=4
        )
    seat = room.mottled('#8c2f3c', '#641f2b', 2, 0.6, 0.9)
    for row, (z, up) in enumerate(((13.3, 2.95), (14.3, 3.35))):
        for i in range(24):
            room.box(0.56, 0.5, 0.09, (-8.3 + 0.7 * i + 0.2 * row, up, z), seat, tilt=8, detail=0.5)
        room.box(SIDE * 2, up - y, 0.05, (0, y, z - 0.4), deep, detail=0.3)
    for x in (-6, 0, 6):
        room.panel_light(
            (x, y - 0.1, front - 0.25), (x, low, front - 0.4), 60, 4.5, 0.2, '#ffab5c'
        ).visible_camera = False
    # Under it are the doors, each with its green light.
    for x in (-5.6, 5.6):
        with room.at((x, low, HALL), 180):
            wood = room.paint('#8a5638', 0.5)
            for side in (-1, 1):
                room.box(0.86, 2.2, 0.05, (side * 0.44, 0, 0.03), wood, detail=0.7)
                room.sheet(0.3, 0.5, (side * 0.44, 1.3, 0.057), room.glow('#d99a56', 0.5), detail=0.6)
                room.box(0.03, 0.4, 0.05, (side * 0.09, 0.85, 0.07), brass, detail=0.8)
            room.box(1.95, 0.12, 0.09, (0, 2.2, 0.045), trim)
            room.box(0.62, 0.23, 0.08, (0, 2.45, 0.05), dark(room))
            room.sheet(0.56, 0.18, (0, 2.475, 0.092), room.glow('#2fdc84', 1.3), detail=0.9)
            room.lamp((0, 2.5, 0.5), 14, '#3fe08f', 0.1)
    # Up at the back somebody has left the lamp on in the little room of the projector.
    with room.at((0, 5.0, HALL), 180):
        room.sheet(0.9, 0.5, (0, 0, 0.012), room.glow('#ffc078', 0.8), detail=0.6)
        for x in (-0.47, 0, 0.47):
            room.box(0.05, 0.6, 0.05, (x, -0.05, 0.025), deep, detail=0.6)
    # The lamps of the hall, turned down to a glimmer.
    for z in (7.4, 10.2):
        for i in range(5):
            x = -6.4 + 3.2 * i
            room.tube([(x, 6.0, z), (x, ROOF, z)], 0.012, dark(room), sides=3, detail=0.6)
            room.ball(0.14, (x, 5.9, z), room.glow('#ffb35c', 1.0), sides=14, detail=0.7)
            room.cylinder(0.07, 0.07, (x, 6.02, z), trim, top=0.02, sides=8, detail=0.6)
    for side in (-1, 1):
        for z in (6.0, 9.2, 12.0):
            room.box(0.16, ROOF + RAISED, 0.55, (side * (SIDE - 0.08), low, z), deep, detail=0.4)
            with room.at((side * (SIDE - 0.17), 1.5, z), -90 * side):
                room.box(0.09, 0.24, 0.05, (0, -0.1, 0.025), trim, detail=0.8)
                turned(room, [(0.05, 0), (0.1, 0.16)], (0, 0.02, 0.12), room.glow('#ffb765', 1.4), sides=8, detail=0.8)
            room.lamp((side * (SIDE - 0.5), 1.75, z), 40, '#ffab5c', 0.1)
    posters(room)
    booth(room, (0.6, low, 9.4))
    barrier(room, 5.7, low)


def poster_picture(kind, w=84, h=118):
    """An evening long ago: one bold figure, and below it a few lines that said when it was."""
    p = Print(w, h, ('#d9582b', '#1f7f86', '#3b2a6e', '#e3b23c', '#a82a55', '#22386b')[kind])
    x, y, tall = p.x - 0.5, p.y, h / w
    far, turn = np.hypot(x, y - tall * 0.61), np.arctan2(x, y - tall * 0.61)
    if kind == 0:
        p.lay((far < 0.43) & (np.sin(turn * 11) > -0.1), '#f6dfae')
        p.lay(far < 0.25, '#d9582b')
        p.lay(far < 0.21, '#7c1b2b')
    elif kind == 1:
        for i, color in enumerate(('#f3dcae', '#35b3b0', '#f08a3c', '#114a55', '#35b3b0')):
            p.lay(y < tall * 0.86 - 0.17 * i + 0.055 * np.sin(p.x * 11 + i * 1.7), color)
        p.lay(np.hypot(x - 0.2, y - tall * 0.87) < 0.09, '#f08a3c')
    elif kind == 2:
        p.lay((np.sin(turn * 8) > 0.55) & (far > 0.36), '#ff5fae', 0.85)
        p.lay(far < 0.31, '#dfe3fb')
        p.lay((far < 0.31) & ((np.sin(x * 62) > 0.7) | (np.sin(y * 62) > 0.7)), '#5a48b8')
        p.lay((np.abs(x) < 0.012) & (y > tall * 0.61 + 0.31), '#dfe3fb')
    elif kind == 3:
        p.lay(far < 0.42, '#17171b')
        p.lay((far < 0.4) & (np.sin(far * 140) > 0.75), '#4a4a52')
        p.lay(far < 0.15, '#d2412c')
        p.lay(far < 0.022, '#e3b23c')
    elif kind == 4:
        p.lay(np.sin((x * 0.8 + y) * 21) > 0, '#ffb84d')
        # A cassette, with its two reels in the window.
        up, side = y - tall * 0.61, np.abs(x)
        p.lay((side < 0.4) & (np.abs(up) < 0.27), '#7c1b3e')
        p.lay((side < 0.36) & (np.abs(up) < 0.23), '#f6e8cf')
        p.lay((side < 0.3) & (np.abs(up - 0.045) < 0.115), '#35a3a0')
        p.lay((side < 0.23) & (np.abs(up - 0.045) < 0.075), '#2a1422')
        p.lay(np.hypot(side - 0.14, up - 0.045) < 0.055, '#f6e8cf')
        p.lay((side < 0.19 + 0.3 * (-0.13 - up)) & (up < -0.13) & (up > -0.23), '#a82a55')
    else:
        p.lay(far < 0.2, '#f6e3b0')
        for i, color in enumerate(('#7d4fc0', '#e0457f', '#16203f')):
            p.lay(y < tall * (0.52 - 0.11 * i) + 0.07 * np.sin(p.x * (6 + 2 * i) + i * 2.2), color)
    p.lay(y < tall * 0.2, '#efe6d2')
    for i, long in enumerate((0.76, 0.5, 0.62)):
        p.lay(p.box(0.12, tall * 0.2 - 0.08 - 0.066 * i, long, 0.034), '#26242b')
    p.lay((p.x < 0.035) | (p.x > 0.965) | (y < 0.035) | (y > tall - 0.035), '#efe6d2')
    return p.done()


def posters(room):
    """Who has played here. Each has a little lamp of its own, and hangs between the doors or beside them."""
    frame, brass = room.paint('#2b2426', 0.5), room.metal('#c89b55', 0.35)
    for kind, x in enumerate((-7.55, -3.85, -2.3, 2.3, 3.85, 7.55)):
        with room.at((x, 0.2, HALL), 180):
            room.box(1.06, 1.46, 0.04, (0, 0, 0.02), frame, detail=0.8)
            look = printed(room, ('poster', kind), lambda kind=kind: poster_picture(kind), rough=0.5, coat=0.2)
            room.sheet(0.98, 1.38, (0, 0.04, 0.0425), look, detail=1.8)
            room.tube([(0, 1.5, 0.01), (0, 1.62, 0.1), (0, 1.62, 0.26)], 0.012, brass, sides=4, detail=0.8)
            room.cylinder(0.035, 0.42, (-0.21, 1.6, 0.27), brass, roll=-90, sides=6, detail=0.8)
            room.spot((0, 1.57, 0.3), (0, 0.65, 0), 34, 120, '#ffcf95', 0.08)


def booth(room, at):
    """Where the sound is mixed: a low wall round a desk, screens seen from the back, and little lamps on bent necks."""
    with room.at(at):
        wall, black = room.mottled('#33303a', '#26242b', 4, 0.6, 0.7), dark(room)
        room.box(3.4, 1.05, 0.06, (0, 0, -0.75), wall, detail=0.8)
        room.box(3.44, 0.05, 0.12, (0, 1.05, -0.75), alu(room), detail=0.8)
        for side in (-1, 1):
            room.box(0.06, 1.05, 1.6, (side * 1.7, 0, 0.05), wall, detail=0.6)
        room.box(3.0, 0.06, 0.8, (0, 0.92, -0.2), black, detail=0.7)
        wedge(room, 1.7, [(-0.4, 0), (0.3, 0), (0.3, 0.05), (-0.4, 0.24)], (-0.4, 0.98, -0.2), black, detail=0.8)
        for x, turn in ((0.8, 12), (1.35, -14)):
            with room.at((x, 0.98, -0.32), turn):
                room.box(0.52, 0.32, 0.03, (0, 0.12, 0), black, bevel=0.006, detail=0.9)
                room.box(0.05, 0.14, 0.05, (0, 0, -0.02), black)
        light = room.panel_light((1.0, 1.35, 0.0), (0.9, 1.2, 2), 16, 0.9, 0.35, '#7fc4ff')
        light.visible_camera = False
        # The rack at its back catches the light of the screens.
        room.box(2.2, 1.3, 0.5, (0.4, 0, 1.25), wall, detail=0.6)
        for i in range(16):
            color = ('#54e08a', '#54e08a', '#ffb84d', '#ff5a4a')[i * 7 % 4]
            room.sheet(
                0.03,
                0.018,
                (-0.5 + 0.115 * i, 0.9 + 0.14 * (i % 3), 0.995),
                room.glow(color, 1.6),
                turn=180,
                detail=0.8,
            )
        for x in (-1.2, -0.2, 0.6):
            room.tube(
                [(x, 1.15, -0.5), (x, 1.5, -0.5), (x + 0.03, 1.6, -0.36), (x + 0.04, 1.52, -0.26)],
                0.008,
                black,
                bend=0.12,
                sides=5,
            )
            room.ball(0.028, (x + 0.04, 1.5, -0.26), room.glow('#ffd49a', 2.4), sides=8)
        room.lamp((-0.4, 1.45, -0.2), 9, '#ffcf95', 0.2)


def barrier(room, z, low):
    """The steel fence that keeps a crowd off the stage."""
    steel = alu(room)
    for i in range(9):
        with room.at((-7.2 + 1.8 * i, low, z)):
            room.tube(
                [(-0.86, 0.02, 0), (-0.86, 1.12, 0), (0.86, 1.12, 0), (0.86, 0.02, 0)],
                0.021,
                steel,
                sides=5,
                detail=0.6,
            )
            room.tube([(-0.86, 0.2, 0), (0.86, 0.2, 0)], 0.016, steel, sides=4, detail=0.6)
            for k in range(11):
                u = -0.72 + 0.144 * k
                room.tube([(u, 0.2, 0), (u, 1.12, 0)], 0.008, steel, sides=3, detail=0.6)


# --- the frame overhead, and what hangs from it -----------------------------------------------------------------------

FRAME = 4.0
HALF = 0.14


def girder(room, long, seams=(), **how):
    """A lattice girder along x, from the middle of its left end: four tubes, and bars to and fro between them."""
    metal, count = alu(room), round(long / (HALF * 1.9))
    corners_ = [(-HALF, -HALF), (HALF, -HALF), (HALF, HALF), (-HALF, HALF)]
    for y, z in corners_:
        room.tube([(0, y, z), (long, y, z)], 0.024, metal, sides=7, **how)
        for x in seams:
            room.cylinder(0.031, 0.11, (x - 0.055, y, z), dark(room), roll=-90, sides=7, **how)
    for k in range(4):
        ends = corners_[k], corners_[(k + 1) % 4]
        for i in range(count):
            room.tube([(long * (i + j) / count, *ends[(i + j + k) % 2]) for j in (0, 1)], 0.0098, metal, sides=3, **how)


def frame(room):
    metal, black = alu(room), dark(room)
    with room.at((-3.44, FRAME, -3.6)):
        girder(room, 6.88, (2.29, 4.58), detail=1.2)
    for side in (-1, 1):
        with leaning(room, (side * 3.6, 0.03, -3.6), roll=90):
            girder(room, 3.81, (1.9,), detail=1.1)
        with room.at((side * 3.6, 0, -3.6)):
            for x in (-1, 1):
                for z in (-1, 1):
                    room.box(0.055, 0.34, 0.055, (x * HALF, 3.83, z * HALF), metal, bevel=0.006)
            for y in (3.83, 4.115):
                room.box(0.33, 0.055, 0.33, (0, y, 0), metal, bevel=0.006)
            room.box(0.72, 0.014, 0.72, (0, 0, 0), black)
            for x in (-1, 1):
                for z in (-1, 1):
                    room.cylinder(0.035, 0.05, (x * 0.31, 0.01, z * 0.31), metal, sides=10)
            # The motor that pulled it up, and its chain.
            room.box(0.26, 0.3, 0.2, (0, 4.6, 0), black, bevel=0.02)
            room.tube([(0, 4.17, 0), (0, 4.6, 0)], 0.012, metal, sides=5)
            room.tube([(0, 4.9, 0), (0, ROOF, 0)], 0.01, metal, sides=4)
    # A thick loom of cables lies along the top of it and comes down the tower on the left.
    loom = [
        (-3.55, 4.2, -3.66),
        (-2.8, 4.17, -3.74),
        (-1.6, 4.18, -3.73),
        (-0.4, 4.17, -3.75),
        (0.9, 4.18, -3.73),
        (2.2, 4.17, -3.74),
        (3.3, 4.18, -3.72),
    ]
    cable(room, loom, 0.026, steps=3, sides=6)
    cable(
        room,
        [
            (-3.55, 4.2, -3.66),
            (-3.72, 4.1, -3.5),
            (-3.76, 3.4, -3.44),
            (-3.74, 2.2, -3.45),
            (-3.77, 1.1, -3.43),
            (-3.75, 0.25, -3.42),
            (-3.95, 0.03, -3.3),
            (-4.6, 0.03, -3.2),
        ],
        0.024,
        steps=3,
        sides=6,
    )


def hung(room, x, z=-3.6):
    """What a turning lamp hangs on: clamps round the lower tubes, a cable, and a wire that would catch it.

    The lamp itself is drawn by the app.
    """
    black = dark(room)
    for side in (-1, 1):
        for along in (-0.09, 0.09):
            room.box(0.03, 0.06, 0.066, (x + along, FRAME - HALF - 0.03, z + side * HALF), black)
    room.box(0.24, 0.016, 0.3, (x, 3.861, z), black)
    sway = 0.03 * math.sin(x * 5)
    cable(
        room,
        [
            (x - 0.1, 3.84, z - 0.09),
            (x - 0.19, 3.74, z - 0.13),
            (x - 0.24, 3.9, z - 0.16),
            (x - 0.2 + sway, 4.17, z - 0.16),
        ],
        0.007,
        steps=2,
        sides=4,
    )
    cable(
        room,
        [(x + 0.11, 3.85, z + 0.09), (x + 0.2, 3.79, z + 0.15), (x + 0.23, 3.93, z + 0.165), (x + 0.2, 4.14, z + 0.15)],
        0.003,
        '#b9bcc4',
        steps=2,
        sides=3,
    )


def can(room, at, to, lens, big=1.0, hang=True):
    """A small lamp that stays where it was put: a tube with a coloured glass at its mouth. `at` is the glass."""
    black, r = dark(room), 0.08 * big
    x, y, z = at
    with leaning(room, at, **toward(np.subtract(to, at))):
        body = [(0.036, -0.21), (0.064, -0.18), (r, -0.05), (r, 0.03), (r - 0.007, 0.03), (r - 0.007, -0.004)]
        turned(room, body, (0, 0, 0), black, sides=14, detail=1.2)
        disc(room, 0.036, (0, -0.21, 0), black, sides=14, up=False)
        disc(room, r - 0.006, (0, -0.002, 0), lens, sides=14, detail=1.4)
    if hang:
        top = FRAME - HALF - 0.02
        room.tube(
            [(x - 0.1, y, z - 0.03), (x - 0.1, y + 0.13, z), (x + 0.1, y + 0.13, z), (x + 0.1, y, z - 0.03)],
            0.007,
            black,
            sides=4,
        )
        room.box(0.04, top - y - 0.11, 0.05, (x, y + 0.12, z), black)


def lamps(room):
    for x, _, _ in LAMPS:
        hung(room, x)
    for x, _, z in FLOOR_LAMPS:
        cable(
            room,
            [(x + 0.14, 0.05, z), (x + 0.3, 0.012, z + 0.03), (x + 0.6, 0.012, z - 0.1), (x + 0.8, 0.012, z - 0.35)],
            0.007,
            steps=3,
        )
    for at, to, color in STILL:
        can(room, at, to, lens(room, color, 1.6))
    # One more on each side washes the whole stage in its colour, and four wait for the show.
    for side, color in ((-1, PINK), (1, TEAL)):
        can(room, (side * 3.0, 3.6, -3.46), (side * 0.3, 0.4, -1.2), lens(room, color, 1.4))
    with room.layer('lights'):
        for x, color in ((-2.75, VIOLET), (-1.25, GOLD), (1.25, GOLD), (2.75, VIOLET)):
            can(room, (x, 3.6, -3.74), (x * 0.7, 0, -1.6), lens(room, color, 1.7), 0.9)


def wings(room):
    """Between the drapes stands a pipe on each side, with two small lamps that light the band from there."""
    for side, color in ((-1, '#a85cff'), (1, '#4f92ff')):
        x, z = side * 4.7, 0.1
        room.cylinder(0.25, 0.02, (x, 0, z), dark(room), sides=20)
        room.cylinder(0.021, 2.6, (x, 0.02, z), alu(room), sides=8)
        for y, out in ((2.5, 0.15), (1.85, -0.15)):
            can(
                room,
                (x - side * 0.14, y, z + out),
                (-side * 1.5, 0.7 * y, -1.4),
                lens(room, color, 1.5, 0.1),
                1.25,
                hang=False,
            )
            room.box(0.05, 0.05, abs(out), (x, y - 0.01, z + out / 2), dark(room))
        cable(
            room,
            [
                (x, 2.4, z - 0.03),
                (x + side * 0.05, 1.6, z - 0.02),
                (x, 0.4, z - 0.04),
                (x + side * 0.3, 0.012, z - 0.3),
                (x + side * 1.2, 0.012, z - 0.5),
            ],
            0.008,
            steps=3,
        )
    dressing_table(room)
    costumes(room)
    ropes(room)


def dressing_table(room):
    """Where one gets ready, in the wing at the left: a mirror with bulbs round it, a small table, and a stool."""
    pale, black = room.paint('#cdbfa6', 0.5), dark(room)
    with room.at((-7.35, 0, 0.42), 80):
        room.box(1.2, 0.035, 0.46, (0, 0.735, 0), pale, detail=1.4)
        room.box(1.12, 0.12, 0.42, (0, 0.615, 0), room.paint('#8a6f86', 0.5), detail=1.2)
        for x in (-0.54, 0.54):
            for z in (-0.18, 0.18):
                room.box(0.045, 0.62, 0.045, (x, 0, z), pale)
        for x in (-0.28, 0.28):
            room.ball(0.016, (x, 0.675, 0.216), room.metal('#d8b066', 0.3), sides=6)
        room.box(1.06, 0.84, 0.05, (0, 0.8, -0.19), pale, detail=1.4)

        def glass(n):
            # It shows the stage, as a mirror does from far away: dusk, and a glow at one side.
            x, y, _ = axes(n)
            dusk = n.blend('#251c44', '#7a4aa6', n.range(n.math('ADD', y, n.math('MULTIPLY', x, 0.5)), -0.1, 0.7))
            streak = n.range(n.math('ABSOLUTE', n.math('ADD', x, n.math('MULTIPLY', y, 0.6))), 0.03, 0.07, 0.5, 0)
            n.link(n.mix(dusk, n.rgb('#ffc9e0'), streak), n.shader, 'Emission Color')
            n.shader.inputs['Emission Strength'].default_value = 0.42

        room.sheet(0.78, 0.58, (0, 0.91, -0.163), room.nodes('looking glass', glass, '#000000', 0.2), detail=1.6)
        bulb = room.glow('#ffe2b4', 1.75)
        for x, y in [(-0.46 + 0.23 * i, 1.565) for i in range(5)] + [
            (s * 0.46, 1.0 + 0.19 * i) for s in (-1, 1) for i in range(3)
        ]:
            room.ball(0.034, (x, y, -0.145), bulb, sides=7)
        # What lies about on it: a hat, two bottles, and brushes in a cup.
        hat = room.paint('#b3263f', 0.8)
        room.lathe(
            [(0.15, 0), (0.15, 0.008), (0.088, 0.014), (0.082, 0.1), (0.07, 0.115), (0, 0.112)],
            (0.36, 0.77, 0.02),
            hat,
            sides=14,
            detail=1.4,
        )
        room.lathe([(0.034, 0), (0.034, 0.09), (0, 0.09)], (-0.4, 0.77, 0.0), room.paint('#3fa7ad', 0.3), sides=9)
        for i in range(4):
            room.tube(
                [(-0.4 + 0.012 * i - 0.018, 0.84, 0), (-0.42 + 0.03 * i, 0.97 + 0.02 * (i % 2), 0.02 * i - 0.03)],
                0.005,
                room.paint('#e8dcc0', 0.5),
                sides=3,
            )
        for x, color in ((-0.22, '#d9557f'), (-0.13, '#e8b45a')):
            room.lathe(
                [(0.024, 0), (0.024, 0.075), (0.009, 0.095), (0.009, 0.12), (0, 0.12)],
                (x, 0.77, 0.05),
                room.paint(color, 0.25),
                sides=8,
            )
        light = room.panel_light((0, 1.25, -0.08), (0.1, 0.7, 3), 34, 0.95, 0.6, '#ffc98a')
        light.visible_camera = False
        room.lathe(
            [(0.17, 0), (0.175, 0.03), (0.15, 0.055), (0, 0.06)],
            (0.1, 0.44, 0.62),
            room.paint('#6b2f56', 0.7),
            sides=14,
        )
        for a in (20, 110, 200, 290):
            with room.at((0.1, 0, 0.62), a):
                room.tube([(0, 0.44, 0.11), (0, 0.0, 0.17)], 0.013, black, sides=4)


def costumes(room):
    """A rail on wheels with what the dancers wear. It stands between the drapes, ready for a quick change."""
    steel, dice = alu(room), np.random.default_rng(9)
    with room.at((-7.0, 0, -2.62), 68):
        for x in (-0.72, 0.72):
            room.tube([(x, 0.05, -0.24), (x, 0.05, 0.24)], 0.016, steel, sides=5)
            room.tube([(x, 0.05, 0), (x, 1.62, 0)], 0.015, steel, sides=5)
            for z in (-0.22, 0.22):
                room.ball(0.032, (x, 0.032, z), dark(room), sides=6)
        room.tube([(-0.76, 1.62, 0), (0.76, 1.62, 0)], 0.015, steel, sides=6)
        for i, color in enumerate(
            ('#2fb3bd', '#e0457f', '#e9b13f', '#6a4fd8', '#ece4d4', '#d9552f', '#3a7fd0', '#c23a8e')
        ):
            x, long = -0.6 + 0.165 * i, 0.75 + 0.3 * dice.random()
            cloth = sparkle(room, ('costume', color), color, '#1f1830', '#fff0d8') if i % 3 == 0 else room.mottled(
                color, '#2a1f38', 7, 0.9, 0.8
            )
            lean, wide = 0.03 * dice.normal(), 0.055 + 0.02 * dice.random()
            # Hung edge on: shoulders at the top, and wider towards the hem.
            rings = []
            for share, half, out in ((0, 0.05, 0.4), (0.05, 0.17, 0.75), (0.45, 0.13, 0.9), (1, 0.21, 1.5)):
                y = 1.56 - long * share
                rings.append(
                    [
                        (x + lean * share + s * wide * out, y, t * half)
                        for s, t in ((-1, -1), (1, -1), (1.15, 0), (1, 1), (-1, 1), (-1.15, 0))
                    ]
                )
            skin(room, rings[::-1], cloth, smooth=50, detail=1.2)


def ropes(room):
    """On the wall at the right are the lines on which every curtain up there hangs, each with its handle."""
    hemp, iron, wood = room.mottled('#b39a6e', '#86704a', 30, 0.6, 0.9), room.paint('#3f3d47', 0.5), room.wood(
        '#9a6a3f', '#61401f', along='x'
    )
    with room.at((SIDE, 0, 0.0), -90):
        room.box(3.1, 0.1, 0.14, (0, 0.92, 0.36), wood, detail=1.2)
        room.box(3.1, 0.1, 0.12, (0, 0.12, 0.3), iron)
        for x in (-1.5, 0, 1.5):
            room.box(0.07, 0.95, 0.34, (x, 0, 0.19), iron)
        for i in range(14):
            x = -1.36 + 0.21 * i
            room.tube([(x, 0.2, 0.34), (x, ROOF, 0.34)], 0.013, hemp, sides=4, detail=1.2)
            room.tube([(x, 0.2, 0.12), (x, ROOF, 0.12)], 0.013, hemp, sides=3)
            handle = room.paint(('#c9352b', '#c9352b', '#e0a526', '#c9352b', '#3f9aa3')[i % 5], 0.35)
            room.box(0.042, 0.26, 0.034, (x, 0.98, 0.42), handle, tilt=16 if i != 4 else 62, detail=1.4)
            room.sheet(0.1, 0.05, (x, 0.945, 0.432), room.paint('#ddd6c4', 0.7), detail=1.4)
            # The iron that balances what hangs on it.
            low, tall = 1.75 + 0.37 * ((i * 5) % 7), 0.35 + 0.12 * ((i * 3) % 4)
            room.box(0.15, tall, 0.1, (x, low, 0.14), iron, detail=1.1)
            room.box(0.15, 0.05, 0.11, (x, low + tall, 0.14), handle, detail=1.1)


def mirror_ball(room):
    """Three hundred little mirrors on a ball. No two lie quite alike, so there are always some that catch a lamp."""
    x, y, z = MIRROR
    room.cylinder(0.05, 0.09, (x, y + 0.36, z), dark(room), sides=14)
    room.tube([(x, y + 0.27, z), (x, y + 0.37, z)], 0.009, chrome(room), sides=6)
    room.tube([(x, y + 0.45, z), (x, FRAME - HALF, z)], 0.008, alu(room), sides=5)
    dice, size = np.random.default_rng(4), 0.0425
    shares = {
        'glass': 0.3, 'grey': 0.2, 'dusk': 0.14, 'pink': 0.08, 'teal': 0.08, 'show': 0.1, 'gold': 0.04, 'white': 0.06
    }
    kinds = {name: ([], []) for name in shares}
    rows = round(math.pi * MIRROR_SIZE / size)
    for row in range(rows):
        polar = math.pi * (row + 0.5) / rows
        count = max(3, round(2 * math.pi * MIRROR_SIZE * math.sin(polar) / size))
        for k in range(count):
            around = 2 * math.pi * k / count
            out = np.array((math.sin(polar) * math.sin(around), math.cos(polar), math.sin(polar) * math.cos(around)))
            side = np.array((math.cos(around), 0, -math.sin(around)))
            up = np.cross(out, side)
            tip = out + side * dice.normal(0, 0.03) + up * dice.normal(0, 0.03)
            wide = math.pi * MIRROR_SIZE * math.sin(polar) / count * 0.93
            tall = math.pi * MIRROR_SIZE / rows / 2 * 0.93
            points, faces = kinds[str(dice.choice(list(shares), p=list(shares.values())))]
            faces.append(tuple(range(len(points), len(points) + 4)))
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                spot = out * MIRROR_SIZE + side * a * wide + up * b * tall
                points.append(tuple(spot - out * np.dot(spot - out * MIRROR_SIZE, tip)))
    with room.moving(MIRROR, spin=(0, 0.35, 0), thing='lights'):
        room.ball(MIRROR_SIZE * 0.965, (0, 0, 0), dark(room), sides=16)
        room.cylinder(0.03, 0.09, (0, MIRROR_SIZE * 0.97, 0), chrome(room), sides=10)
        looks = {
            'glass': room.surface('mirror', '#e8edf5', 0.07, metal=1),
            'grey': room.glow('#a9a4cc', 0.3),
            'dusk': room.glow('#5b4c92', 0.35),
            'pink': room.glow('#ff8fc8', 0.8),
            'teal': room.glow('#8ff0f5', 0.8),
            'gold': room.glow('#ffdca0', 1.0),
            'white': room.glow('#f7f4ff', 1.35),
        }
        with room.layer('lights'):
            looks['show'] = room.glow('#f4ecff', 1.5, off='#80829a')
        for kind, (points, faces) in kinds.items():
            room.add(room.mesh(points, faces), (0, 0, 0), looks[kind], detail=1.6)


def dish(room, at, turn, tilt=4):
    """A lamp as big as a cartwheel, on a stand behind the band: a bulb before a ribbed mirror, warm and turned low."""
    x, y, z = at
    R, deep = 0.32, 0.12

    def embers(n):
        """Hot round the bulb and dying away to the rim, in rings and in petals, as pressed metal throws it back."""
        u, _, v = axes(n)
        r = n.math('SQRT', n.math('ADD', n.math('MULTIPLY', u, u), n.math('MULTIPLY', v, v)))
        rib = n.range(n.math('PINGPONG', r, 0.017), 0, 0.017, 0.62, 1.2)
        petal = n.math('PINGPONG', n.math('MULTIPLY', n.math('ARCTAN2', u, v), 28 / (2 * math.pi)), 0.5)
        heat = n.math('MULTIPLY', n.math('POWER', 2.718, n.math('MULTIPLY', r, -8.5)), 2.4)
        heat = n.math('MULTIPLY', heat, n.math('MULTIPLY', rib, n.range(petal, 0, 0.5, 0.7, 1.12)))
        n.link(n.blend('#ffd79a', '#ff7a26', n.range(r, 0.05, 0.27)), n.shader, 'Emission Color')
        n.link(heat, n.shader, 'Emission Strength')
        n.shader.inputs['Metallic'].default_value = 0.3

    line = [(R * t, deep * t * t) for t in (0.1, 0.4, 0.72, 1.0)]
    with leaning(room, at, turn, 90 + tilt):
        turned(room, line[::-1], (0, 0, 0), room.nodes('embers', embers, '#8a6a44', 0.4), sides=32, detail=1.8)
        turned(room, [(0.12, 0.0), (R + 0.002, deep - 0.01)], (0, 0, 0), dark(room), sides=20, detail=0.8)
        rim = [(R + 0.002, deep - 0.014), (R + 0.014, deep), (R + 0.004, deep + 0.012), (R - 0.006, deep)]
        turned(room, rim, (0, 0, 0), alu(room), sides=32, detail=1.5)
        room.cylinder(0.034, 0.05, (0, 0, 0), dark(room), sides=12, detail=1.3)
        # One bar across it carries the bulb.
        room.tube([(0, deep + 0.004, -R), (0, deep + 0.004, R)], 0.007, alu(room), sides=5, detail=1.3)
        room.ball(0.046, (0, 0.1, 0), room.glow('#ffd9a4', 1.9), sides=12, detail=1.5)
        with room.layer('lights'):
            room.lamp((0, 0.12, 0), 5, '#ffb96a', 0.05)
    face = math.radians(turn)
    before, ahead = (x + 0.2 * math.sin(face), y, z + 0.2 * math.cos(face)), (
        x + 2 * math.sin(face), y - 0.6, z + 2 * math.cos(face)
    )
    room.spot(before, ahead, 70, 120, '#ffab5e', 0.3)
    with room.layer('lights'):
        room.spot(before, ahead, 150, 120, '#ffb060', 0.3)
    black = dark(room)
    with room.at((x, 0, z), turn):
        room.tube(
            [(-R - 0.03, y, 0), (-R - 0.03, y - R - 0.05, -0.02), (R + 0.03, y - R - 0.05, -0.02), (R + 0.03, y, 0)],
            0.011,
            black,
            bend=0.12,
            sides=5,
        )
        room.cylinder(0.018, y - R - 1.0, (0, 0.95, -0.02), alu(room), sides=8)
        room.cylinder(0.025, 0.95, (0, 0.12, -0.02), black, sides=8)
        room.cylinder(0.034, 0.06, (0, 1.05, -0.02), black, sides=8)
        for a in (30, 150, 270):
            with room.at((0, 0, -0.02), a):
                room.tube([(0, 0.75, 0.02), (0, 0.02, 0.5)], 0.011, black, sides=4)
                room.tube([(0, 0.16, 0.02), (0, 0.32, 0.31)], 0.007, black, sides=3)


# --- the drum kit -----------------------------------------------------------------------------------------------------

RISER = (1.2, -3.95)
DECK = 0.4


def carpet(w=300, h=240):
    """What every drummer brings along so that the kit does not slide: an old rug."""
    p = Print(w, h, '#3a1420')
    tall = h / w
    edge = np.minimum(np.minimum(p.x, 1 - p.x), np.minimum(p.y, tall - p.y))
    for low, color in (
        (0.012, '#d8b98a'),
        (0.026, '#7c1f2b'),
        (0.075, '#d8a24a'),
        (0.085, '#1f3550'),
        (0.125, '#d8b98a'),
        (0.133, '#8a2230'),
    ):
        p.lay(edge > low, color)
    along = np.where(np.minimum(p.x, 1 - p.x) < np.minimum(p.y, tall - p.y), p.y, p.x)
    p.lay(
        (edge > 0.032) & (edge < 0.07) & (np.abs((along / 0.05) % 1 - 0.5) * 0.05 + np.abs(edge - 0.051) < 0.017),
        '#e0c08a',
    )
    p.lay(
        (edge > 0.092) & (edge < 0.119) & (np.abs((along / 0.034) % 1 - 0.5) * 0.034 + np.abs(edge - 0.105) < 0.012),
        '#c8543a',
    )
    inside = edge > 0.14
    step = lambda v, size: np.floor(v / size) * size
    for x, y, size in ((0.5, tall / 2, 0.24), (0.24, tall / 2, 0.12), (0.76, tall / 2, 0.12)):
        far = step(np.abs(p.x - x), 0.012) + step(np.abs(p.y - y), 0.012)
        for share, color in (
            (1, '#1f3550'),
            (0.84, '#d8a24a'),
            (0.72, '#5d1622'),
            (0.46, '#d8b98a'),
            (0.34, '#1f3550'),
            (0.16, '#c8543a'),
        ):
            p.lay(inside & (far < size * share), color)
    small = np.abs((p.x * 13) % 1 - 0.5) + np.abs((p.y * 13) % 1 - 0.5)
    ground = inside & (np.abs(p.inks - ink('#8a2230')).sum(2) < 0.01)
    p.lay(ground & (small < 0.2), '#d8a24a')
    dice = np.random.default_rng(3)
    return np.clip(
        p.done() * np.repeat(dice.uniform(0.82, 1.05, h // 5 + 1), 5)[:h, None, None] + dice.normal(0, 0.02, (h, w, 1)),
        0,
        1,
    )


def riser(room):
    x, z = RISER
    metal = alu(room)
    with room.at((x, 0, z)):
        # The rug hides most of its top, so that is four strips round the rug.
        top = room.mottled('#3b3a40', '#2a292e', 2, 0.7, 0.5)
        for u, v, w, d in (
            (0, 0.9, 2.6, 0.2), (0, -0.85, 2.6, 0.3), (-1.115, 0.05, 0.37, 1.5), (1.135, 0.05, 0.33, 1.5)
        ):
            plate(room, w, d, (u, DECK, v), top, detail=0.9)
        for side in (-1, 1):
            room.box(2.62, 0.05, 0.018, (0, DECK - 0.048, side * 1.009), metal, detail=1.2)
            room.box(0.018, 0.05, 2.0, (side * 1.309, DECK - 0.048, 0), metal, detail=1.2)
            for end in (-1, 1):
                room.box(0.05, 0.06, 0.05, (side * 1.292, DECK - 0.056, end * 0.992), metal, bevel=0.008)
                room.cylinder(0.024, 0.35, (side * 1.25, 0, end * 0.95), metal, sides=8)
        skirt = velvet(room, 'skirt', '#4a4754', '#23212a')
        drape(
            room,
            -1.28,
            1.28,
            DECK - 0.05,
            (0, 0, 0.965),
            skirt,
            fold=0.16,
            deep=0.03,
            seed=41,
            rows=1,
            steps=5,
            tight=0.7,
        )
        for side in (-1, 1):
            drape(
                room,
                -0.96,
                0.96,
                DECK - 0.05,
                (side * 1.265, 0, 0),
                skirt,
                fold=0.18,
                deep=0.03,
                seed=42,
                rows=1,
                steps=4,
                turn=90 * side,
                detail=0.7,
            )
        # A string of warm bulbs along its foot is all that it needs to be a stage upon a stage.
        room.box(
            2.5,
            0.045,
            0.03,
            (0, 0.235, 1.02),
            room.mottled('#7a1f27', '#5a141c', 6, 0.7, 0.45),
            bevel=0.006,
            detail=1.4,
        )
        for i in range(11):
            u = -1.15 + 0.23 * i
            room.cylinder(0.02, 0.016, (u, 0.2575, 1.035), room.metal('#c89b55', 0.3), tilt=90, sides=8, detail=1.3)
            room.ball(0.0235, (u, 0.2575, 1.068), room.glow('#ffb45c', 1.8), sides=8, detail=1.5)
        for i in range(6):
            room.lamp((-1.15 + 0.46 * i, 0.25, 1.2), 3.6, '#ffa64f', 0.13)
        with room.at((0.02, 0, 0.05), -2.5):
            rug = printed(room, 'carpet', carpet, lying=True, rough=0.95)
            room.box(2.02, 0.008, 1.62, (0, DECK, 0), rug, detail=1.2)
    cable(
        room,
        [
            (x - 1.1, DECK + 0.02, z - 0.6),
            (x - 1.33, DECK, z - 0.7),
            (x - 1.42, 0.05, z - 0.72),
            (x - 1.9, 0.012, z - 0.5),
            (x - 2.6, 0.012, z - 0.75),
            (x - 3.5, 0.012, z - 0.7),
        ],
        0.011,
        steps=4,
    )


def drum(room, r, h, at, turn=0, tilt=0, roll=0, lugs=6, wood=False, face=None, back=True, wrap=None, legs=0):
    """A drum standing on `at`, then tipped: its shell, two hoops, the skins, and the screws that tighten them."""
    shine, sides = chrome(room), 34 if r > 0.25 else 26
    wrap = wrap or sparkle(room, 'kit', '#e2b768', '#8f5f22', '#fff3d2')
    coated = room.nodes('skin of a drum', beaten_skin, rough=0.55)
    hoop, lift, wide = (0.044, 0.016, 0.017) if wood else (0.03, 0.0, 0.012)
    with leaning(room, at, turn, tilt, roll):
        turned(room, [(r, hoop * 0.7), (r, h - hoop * 0.7)], (0, 0, 0), wrap, sides=sides, detail=1.5)
        rim = room.paint('#251712', 0.3, coat=0.8) if wood else shine
        for foot, up in ((0, 1), (h, -1)):
            ring = [
                (r + 0.002, foot + up * hoop),
                (r + wide, foot + up * (hoop - 0.003)),
                (r + wide, foot - up * 0.007),
                (r - 0.004, foot - up * 0.004),
            ]
            turned(room, ring if up < 0 else ring[::-1], (0, 0, 0), rim, sides=sides, detail=1.4)
        disc(room, r, (0, h - 0.002, 0), face or coated, sides=sides, detail=1.8 if face else 1.3)
        if back:
            disc(room, r, (0, 0.002, 0), room.paint('#cfcac0', 0.4), sides=sides, up=False, detail=0.6)
        for k in range(lugs):
            a = 2 * math.pi * (k + 0.5) / lugs
            with room.at((math.sin(a) * (r + 0.008), 0, math.cos(a) * (r + 0.008)), math.degrees(a)):
                for foot in (h * 0.3 - 0.02, h * 0.7 - 0.02) if h > 0.2 else (h * 0.5 - 0.02,):
                    room.box(0.02, 0.042, 0.02, (0, foot, 0), shine)
                room.tube([(0, 0.0, 0.008 + lift), (0, h, 0.008 + lift)], 0.0034, shine, sides=3)
                if wood:
                    for foot in (-0.012, h - 0.028):
                        room.box(0.03, 0.04, 0.014, (0, foot, 0.012), shine)
        for k in range(legs):
            a = 2 * math.pi * k / legs + 0.5
            u, v = math.sin(a) * (r + 0.02), math.cos(a) * (r + 0.02)
            room.box(0.03, 0.07, 0.03, (u, h * 0.42, v), shine, turn=math.degrees(a))
            room.tube(
                [(u * 1.04, h * 0.75, v * 1.04), (u * 1.04, -0.12, v * 1.04), (u * 1.2, DECK - at[1] + 0.012, v * 1.2)],
                0.0065,
                shine,
                sides=5,
            )


def beaten_skin(n):
    """White, and grey in the middle, where the sticks land."""
    x, _, z = axes(n)
    r = n.math('SQRT', n.math('ADD', n.math('MULTIPLY', x, x), n.math('MULTIPLY', z, z)))
    marks = n.math('MULTIPLY', n.range(r, 0.02, 0.11, 1, 0), n.range(clouds(n, n.where(), 30, 5, 0.7), 0.42, 0.62))
    n.color(
        n.mix(
            n.blend('#efebe0', '#dcd6c8', n.range(clouds(n, n.where(), 8, 4), 0.35, 0.65)),
            n.rgb('#77736d'),
            n.math('MULTIPLY', marks, 0.6),
        )
    )


def kick_head(size=300):
    """Painted by a friend of the band: a sun with twelve rays, and two rings round it."""
    p = Print(size, size, '#efe3c8')
    x, y = p.x - 0.5, p.y - 0.5
    r, turn = np.hypot(x, y), np.arctan2(y, x)
    p.lay(r > 0.462, '#1f5f66')
    p.lay((r > 0.44) & (r < 0.462), '#efe3c8')
    p.lay((r > 0.425) & (r < 0.44), '#d9603c')
    ray = np.abs((turn / (2 * math.pi) * 16 + 0.5) % 1 - 0.5) * 2
    p.lay((r > 0.17) & (r < 0.375) & (ray < 0.62 * (1 - (r - 0.17) / 0.215)), '#e3a02f')
    p.lay(r < 0.155, '#d9603c')
    p.lay((r < 0.155) & (((y + 0.2) % 0.034) < 0.0095) & (y < 0.03), '#efe3c8')
    dice = np.random.default_rng(8)
    return np.clip(
        p.done() * (
            1 - 0.1 * np.exp(
                -((np.hypot(*np.meshgrid(np.linspace(-1, 1, size), np.linspace(-1, 1, size))) - 0.2) ** 2) / 0.05
            )
        )[..., None] + dice.normal(0, 0.012, (size, size, 1)),
        0,
        1,
    )


def cymbal(room, r, at, tilt=0, roll=0, sides=30, **how):
    """`at` is the hole in its middle. It leans the way a drummer likes it."""
    brass = cymbal_brass(room)
    top = [
        (r, -r * 0.15),
        (r * 0.62, -r * 0.072),
        (r * 0.25, -r * 0.022),
        (r * 0.2, r * 0.018),
        (r * 0.12, r * 0.055),
        (0.006, r * 0.068),
    ]
    with leaning(room, (at[0], at[1] - r * 0.068, at[2]), tilt=tilt, roll=roll):
        turned(room, top, (0, 0, 0), brass, sides=sides, smooth=30, detail=1.7, **how)
        turned(room, [(0.02, r * -0.05), (r, r * -0.153)], (0, 0, 0), brass, sides=sides, smooth=30, detail=1.2, **how)
        room.cylinder(0.017, 0.014, (0, r * 0.066, 0), room.paint('#d8d2c4', 0.9), sides=8)
        room.box(0.032, 0.012, 0.008, (0, r * 0.066 + 0.02, 0), chrome(room))


def stand(room, x, z, top, turn=0, reach=0.27, foot=DECK, lean=(0, 0)):
    """Three legs and a pole in two pieces, chromed."""
    shine = chrome(room)
    with room.at((x, foot, z), turn):
        room.cylinder(0.0125, 0.5, (0, 0.09, 0), shine, sides=7)
        room.cylinder(0.019, 0.05, (0, 0.56, 0), shine, sides=7)
        room.tube([(0, 0.55, 0), (lean[0], top - foot, lean[1])], 0.0085, shine, sides=6)
        for a in (0, 120, 240):
            with room.at((0, 0, 0), a):
                room.tube([(0, 0.4, 0.015), (0, 0.012, reach)], 0.0075, shine, sides=4)
                room.tube([(0, 0.13, 0.015), (0, 0.18, reach * 0.55)], 0.005, shine, sides=3)
                room.tube([(0, 0.03, reach * 0.955), (0, 0.004, reach * 1.02)], 0.013, dark(room), sides=5)


def drums(room):
    shine, black = chrome(room), dark(room)
    front = printed(room, 'kick head', kick_head, size=0.56, lying=True, rough=0.35, coat=0.3)
    # The big one lies on its side, and shows the audience its painted face.
    drum(room, 0.28, 0.45, (1.2, DECK + 0.315, -3.79), tilt=90, lugs=8, wood=True, face=front, back=False)
    for side in (-1, 1):
        room.tube(
            [(1.2 + side * 0.24, DECK + 0.24, -3.5), (1.2 + side * 0.4, DECK + 0.02, -3.36)], 0.009, shine, sides=6
        )
        room.ball(0.016, (1.2 + side * 0.4, DECK + 0.016, -3.36), black, sides=8)
    # Two toms ride on it, the deep one stands at the drummer's right hand, and the snare is before the stool.
    drum(room, 0.168, 0.215, (0.985, 1.035, -3.72), tilt=-13, roll=5)
    drum(room, 0.152, 0.19, (1.4, 1.05, -3.72), tilt=-13, roll=-5)
    for x, lean in ((1.13, -0.03), (1.26, 0.03)):
        room.tube(
            [(1.195 + lean, DECK + 0.58, -3.66), (1.195 + lean, 1.17, -3.66), (x + lean * 1.4, 1.17, -3.68)],
            0.0105,
            shine,
            bend=0.03,
            sides=6,
        )
    room.box(0.11, 0.03, 0.06, (1.195, DECK + 0.585, -3.66), shine, bevel=0.005)
    drum(room, 0.205, 0.37, (0.6, 0.575, -4.0), lugs=6, legs=3, turn=20)
    steel = room.surface('snare', '#cfd3da', 0.26, metal=0.85)
    drum(room, 0.18, 0.14, (1.5, 0.93, -4.16), tilt=-6, roll=-3, lugs=8, wrap=steel)
    stand(room, 1.5, -4.16, 0.92, 20, 0.22)
    for i, (turn, x) in enumerate(((24, 1.47), (31, 1.52))):
        with leaning(room, (x, 1.083 + 0.01 * i, -4.16), turn, -6):
            room.cylinder(
                0.0072,
                0.39,
                (0, 0, -0.17),
                room.wood('#d9b27c', '#b98a50', along='y', scale=2),
                top=0.0045,
                tilt=90,
                sides=7,
                detail=1.8,
            )
    # The metal: two on the left foot, and three to hit.
    stand(room, 2.02, -4.02, 1.32, 40, 0.25)
    cymbal(room, 0.18, (2.02, 1.255, -4.02), tilt=3, roll=2)
    with leaning(room, (2.02, 1.222, -4.02), tilt=180):
        cymbal(room, 0.18, (0, 0, 0))
    room.box(0.09, 0.02, 0.28, (2.0, DECK + 0.015, -4.12), shine, tilt=-12, bevel=0.004)
    stand(room, 1.86, -4.4, 1.66, 10, 0.28, lean=(-0.05, 0.2))
    cymbal(room, 0.225, (1.81, 1.7, -4.2), tilt=19, roll=9)
    stand(room, 0.72, -4.42, 1.44, 70, 0.28)
    cymbal(room, 0.26, (0.735, 1.475, -4.02), tilt=15, roll=-7)
    room.tube([(0.72, 1.4, -4.42), (0.735, 1.44, -4.02)], 0.009, shine, sides=6)
    stand(room, 1.0, -4.5, 1.78, 0, 0.28, lean=(0, 0.16))
    cymbal(room, 0.2, (1.0, 1.82, -4.34), tilt=21, roll=-6)
    # The stool, with a towel over it.
    room.lathe(
        [(0.15, 0), (0.172, 0.012), (0.176, 0.05), (0.16, 0.075), (0, 0.083)],
        (1.2, DECK + 0.46, -4.62),
        room.paint('#26262b', 0.5),
        sides=24,
    )
    room.cylinder(0.02, 0.4, (1.2, DECK + 0.08, -4.62), shine, sides=8)
    for a in (10, 130, 250):
        with room.at((1.2, DECK, -4.62), a):
            room.tube([(0, 0.26, 0.01), (0, 0.014, 0.24)], 0.01, shine, sides=5)
    # What picks the drums up: one before the big one, and one that looks down from above.
    small_mic(room, (0.86, DECK, -3.2), (1.02, 0.72, -3.27), 0.45)
    small_mic(room, (2.2, DECK, -3.35), (1.62, 1.95, -3.8), 1.45)


def small_mic(room, foot, head, up):
    """A microphone on a stand with an arm: where it stands, what its head reaches, and how high the arm is held."""
    black = dark(room)
    (x, y, z), (hx, hy, hz) = foot, head
    room.cylinder(0.085, 0.018, foot, black, top=0.075, sides=18)
    room.cylinder(0.0085, up, foot, black, sides=7)
    joint = np.array((x, y + up, z))
    way = np.array((hx, hy, hz)) - joint
    tail = joint - way * 0.22
    room.tube([tuple(tail), (hx, hy, hz)], 0.0065, black, sides=6)
    room.ball(0.02, tuple(joint), black, sides=8)
    turn = toward(way)
    with leaning(room, head, **turn):
        room.cylinder(0.016, 0.1, (0, -0.02, 0), room.metal('#8d9098', 0.35), top=0.024, sides=12, detail=1.4)
        room.ball(0.026, (0, 0.095, 0), room.metal('#a9acb3', 0.4), sides=12, detail=1.4)


# --- amplifiers and guitars -------------------------------------------------------------------------------------------


def corners(room, w, h, d, mat, size=0.05):
    """Caps on the eight corners of a box whose foot is at 0, a hair thicker than it."""
    for x in (-1, 1):
        for y in (0, 1):
            for z in (-1, 1):
                out = 0.003
                at = (x * (w / 2 - size / 2 + out), y * (h - size) + (y * 2 - 1) * out, z * (d / 2 - size / 2 + out))
                room.box(size, size, size, at, mat, detail=1.2)


def cabinet(room, w, h, d, skin_, cloth, piping, cap):
    """A box of loudspeakers: a frame with the cloth lying back in it, piping round that, a handle on each side."""
    t = 0.022
    room.box(w, h, d - 0.02, (0, 0, -0.01), skin_, bevel=0.012, detail=1.2)
    for x in (-1, 1):
        room.box(t, h, 0.022, (x * (w - t) / 2, 0, d / 2 - 0.011), skin_, detail=1.2)
    for y in (0, h - t):
        room.box(w - 2 * t, t, 0.022, (0, y, d / 2 - 0.011), skin_, detail=1.2)
    room.sheet(w - 2 * t, h - 2 * t, (0, t, d / 2 - 0.0185), cloth, detail=1.9)
    a, b = w / 2 - t - 0.006, h - t - 0.006
    room.tube(
        [(-a, t + 0.006, d / 2 - 0.012), (a, t + 0.006, d / 2 - 0.012), (a, b, d / 2 - 0.012), (-a, b, d / 2 - 0.012)],
        0.0045,
        piping,
        closed=True,
        sides=4,
        detail=1.6,
    )
    corners(room, w, h, d, cap)
    for x in (-1, 1):
        room.box(0.006, 0.09, 0.2, (x * (w / 2 + 0.001), h * 0.55, 0), dark(room))
        room.tube(
            [
                (x * (w / 2 + 0.002), h * 0.55 + 0.05, -0.08),
                (x * (w / 2 + 0.022), h * 0.55 + 0.05, -0.06),
                (x * (w / 2 + 0.022), h * 0.55 + 0.05, 0.06),
                (x * (w / 2 + 0.002), h * 0.55 + 0.05, 0.08),
            ],
            0.008,
            dark(room),
            sides=5,
        )


def head(room, w, h, d, skin_, panel, piping, cap, knobs=7, glow='#ff8a3a', jewel='#ff4030'):
    """What drives it: a row of knobs, a red lamp, and the valves glowing behind a grid."""
    t = 0.02
    room.box(w, h, d - 0.02, (0, 0, -0.01), skin_, bevel=0.012, detail=1.2)
    for x in (-1, 1):
        room.box(t, h, 0.024, (x * (w - t) / 2, 0, d / 2 - 0.012), skin_, detail=1.2)
    for y in (0, h - t):
        room.box(w - 2 * t, t, 0.024, (0, y, d / 2 - 0.012), skin_, detail=1.2)

    def valves(n):
        x, y, _ = axes(n)
        slot = n.range(n.math('PINGPONG', x, 0.0065), 0.0016, 0.0032)
        light = 0
        for i in range(5):
            u = n.math('DIVIDE', n.math('SUBTRACT', x, -0.2 + 0.1 * i), 0.026)
            v = n.math('DIVIDE', n.math('SUBTRACT', y, 0.05), 0.055)
            far = n.math('ADD', n.math('MULTIPLY', u, u), n.math('MULTIPLY', v, v))
            light = n.math('ADD', light, n.math('POWER', 2.718, n.math('MULTIPLY', far, -1.2)))
        n.link(n.rgb(glow), n.shader, 'Emission Color')
        n.link(
            n.math('MULTIPLY', n.math('ADD', n.math('MULTIPLY', light, 1.5), 0.05), slot), n.shader, 'Emission Strength'
        )

    low = h * 0.42
    room.sheet(w - 2 * t, low - t, (0, t, d / 2 - 0.019), panel, detail=1.6)
    # The light behind the grid is a picture, so it takes no lamp to have it.
    room.sheet(
        w - 2 * t,
        h - low - t,
        (0, low, d / 2 - 0.019),
        room.nodes(('valves', glow), valves, '#141416', 0.5),
        detail=1.7,
    )
    room.sheet(w - 2 * t, 0.009, (0, low - 0.004, d / 2 - 0.0125), piping, detail=1.8)
    for i in range(knobs):
        x = -w * 0.33 + w * 0.56 * i / (knobs - 1)
        room.cylinder(
            0.0135,
            0.016,
            (x, low * 0.57, d / 2 - 0.02),
            room.paint('#e9e0cc', 0.35) if knobs % 2 else room.paint('#1b1b1e', 0.3),
            top=0.0105,
            tilt=90,
            sides=9,
            detail=1.6,
        )
    room.ball(0.011, (w * 0.32, low * 0.57, d / 2 - 0.014), room.glow(jewel, 3), sides=10, detail=1.6)
    for x in (w * 0.375, w * 0.41):
        room.cylinder(0.004, 0.018, (x, low * 0.55, d / 2 - 0.02), chrome(room), tilt=76, sides=6)
    corners(room, w, h, d, cap, 0.042)
    room.tube(
        [(-0.12, h, 0), (-0.11, h + 0.026, 0), (0.11, h + 0.026, 0), (0.12, h, 0)],
        0.011,
        dark(room),
        bend=0.03,
        sides=6,
    )
    for x in (-0.125, 0.125):
        room.box(0.04, 0.012, 0.03, (x, h, 0), chrome(room), bevel=0.003)


def amplifiers(room):
    black, wine = tolex(room, '#28282e', '#1b1b20'), tolex(room, '#7c2735', '#591823')
    silver = weave(
        room, 'silver', '#202126', '#5b5e68', '#8d909b', [(x, y) for x in (-0.17, 0.17) for y in (0.17, 0.53)]
    )
    wheat = weave(room, 'wheat', '#8f7448', '#dcc394', '#6b2430', [(x, y) for x in (-0.17, 0.17) for y in (0.17, 0.53)])
    gold, cream, steel = room.metal('#d8b066', 0.35), room.paint('#e8dcc0', 0.5), chrome(room)
    # The tall one is for the bass: two boxes on wheels, and what drives them.
    with room.at((-2.25, 0, -3.62), 7):
        for x in (-0.28, 0.28):
            for z in (-0.12, 0.12):
                castor(room, (x, 0, z), 0.05)
        with room.at((0, 0.075, 0)):
            cabinet(room, 0.74, 0.74, 0.38, black, silver, steel, dark(room))
        with room.at((0.004, 0.82, 0.003), 0.8):
            cabinet(room, 0.74, 0.74, 0.38, black, silver, steel, dark(room))
        with room.at((0, 1.566, -0.03), -1):
            head(
                room,
                0.7,
                0.24,
                0.29,
                black,
                room.surface('panel black', '#3a3c42', 0.35, metal=0.5),
                steel,
                dark(room),
                knobs=8,
                glow='#5fa8ff',
                jewel='#58c7ff',
            )
    with room.at((-1.35, 0, -3.5), 4):
        with room.at((0, 0.012, 0)):
            cabinet(room, 0.74, 0.74, 0.36, wine, wheat, cream, gold)
        with room.at((0.005, 0.757, -0.01), 1.5):
            head(room, 0.7, 0.26, 0.27, wine, room.surface('panel gold', '#c9a25a', 0.35, metal=0.6), cream, gold)
        for x in (-0.3, 0.3):
            for z in (-0.13, 0.13):
                room.cylinder(0.02, 0.013, (x, 0, z), dark(room), sides=10)
        parlour_lamp(room, (0.21, 1.017, -0.02))
        # Somebody's towel, and the bottle that belongs to it.
        towel(room, (-0.2, 1.018, 0.0))
    cable(
        room,
        [
            (-2.0, 1.75, -3.8),
            (-1.82, 1.4, -3.86),
            (-1.86, 0.4, -3.86),
            (-1.7, 0.012, -3.95),
            (-1.0, 0.012, -4.1),
            (-0.5, 0.012, -4.0),
        ],
        0.007,
    )


def castor(room, at, r):
    with room.at(at):
        room.cylinder(r * 0.62, 0.024, (-0.012, r * 0.62, 0), room.paint('#2b2b30', 0.6), roll=-90, sides=10)
        room.box(0.05, 0.018, 0.05, (0, r * 1.36, 0), chrome(room))
        room.box(0.034, r * 0.6, 0.02, (0, r * 0.8, -0.012), chrome(room))


def parlour_lamp(room, at):
    """A little lamp from somebody's sitting room. It comes along to every concert."""
    with room.at(at):
        foot = [(0.052, 0), (0.054, 0.008), (0.02, 0.022), (0.014, 0.05), (0.024, 0.085), (0.008, 0.13), (0, 0.13)]
        brass = room.metal('#c89b55', 0.3)
        room.lathe(foot, (0, 0, 0), brass, sides=14, detail=1.4)
        turned(
            room,
            [(0.105, 0.14), (0.066, 0.27)],
            (0, 0, 0),
            room.nodes('shade', shade, color='#000000', rough=0.9),
            sides=20,
            detail=1.8,
        )
        turned(room, [(0.064, 0.27), (0.103, 0.14)], (0, 0, 0), room.glow('#ffcf90', 1.5), sides=16)
        for r, y in ((0.105, 0.141), (0.066, 0.27)):
            room.ring(r, 0.0032, (0, y, 0), brass, sides=18, thick=3)
        room.lamp((0, 0.2, 0.0), 11, '#ffb364', 0.05).data.use_shadow = False


def shade(n):
    """Cloth with a bulb behind it: brightest in the middle, with the threads to be seen."""
    x, y, z = axes(n)
    up = n.range(y, 0.14, 0.27)
    glow = n.math('ADD', 0.45, n.math('MULTIPLY', n.math('MULTIPLY', up, n.math('SUBTRACT', 1, up)), 2.6))
    thread = n.range(n.math('PINGPONG', n.math('MULTIPLY', n.math('ARCTAN2', x, z), 14), 0.5), 0, 0.5, 0.86, 1.0)
    n.link(n.blend('#ff9a45', '#ffc987', glow), n.shader, 'Emission Color')
    n.link(n.math('MULTIPLY', n.math('MULTIPLY', glow, thread), 1.5), n.shader, 'Emission Strength')


def towel(room, at):
    """Folded once and thrown down, and it hangs over the front a little."""
    cloth = room.nodes('towel', stripes, rough=0.95)
    line = [
        (-0.1, 0.03),
        (-0.1, 0.045),
        (0.02, 0.05),
        (0.11, 0.046),
        (0.15, 0.03),
        (0.158, -0.04),
        (0.16, -0.17),
        (0.152, -0.172),
        (0.148, -0.05),
        (0.13, 0.012),
        (0.0, 0.012),
        (-0.1, 0.012),
    ]
    rings = []
    for k in range(6):
        u = -0.13 + 0.052 * k
        rings.append(
            [
                (u + 0.006 * math.sin(y * 30 + k), y * (1 + 0.06 * math.sin(k * 2.1)), z + 0.004 * math.sin(k * 1.9))
                for z, y in line
            ]
        )
    skin(room, rings, cloth, at, smooth=60, detail=1.4)


def stripes(n):
    x, _, _ = axes(n)
    band = n.range(n.math('PINGPONG', n.math('ADD', x, 0.02), 0.05), 0.008, 0.011)
    n.color(n.scale(n.blend('#3f9aa3', '#ece6d8', band), n.range(clouds(n, n.where(), 120, 2), 0.3, 0.7, 0.8, 1.1)))


def guitar(room, at, turn, body, burst, guard, neck_long=0.66, four=False, tilt=-13):
    """An electric guitar of no known make, on its stand. `at` is on the floor under it."""
    outline = [
        (0.0, -0.225), (0.115, -0.21), (0.17, -0.135), (0.158, -0.05), (0.118, 0.012), (0.128, 0.075), (0.15, 0.13), (
            0.118, 0.165
        ),
        (0.062, 0.128), (0.026, 0.098), (-0.026, 0.098), (-0.058, 0.15), (-0.092, 0.225), (-0.142, 0.215), (
            -0.15, 0.13
        ), (-0.122, 0.045),
        (-0.135, -0.03), (-0.17, -0.105), (-0.15, -0.185), (-0.08, -0.222),
    ]
    big = 1.1 if four else 1.0
    line = [(x * big, y * big) for x, y, _ in curve([(x, y, 0) for x, y in outline], 2, closed=True)]

    def lacquer(n):
        x, y, _ = axes(n)
        far = n.math('SQRT', n.math('ADD', n.math('MULTIPLY', x, n.math('MULTIPLY', x, 2.2)), n.math('MULTIPLY', y, y)))
        grain = clouds(n, pair(n, n.math('MULTIPLY', x, 40), n.math('MULTIPLY', y, 3)), 1, 4)
        n.color(n.scale(n.blend(body, burst, n.range(far, 0.1, 0.225)), n.range(grain, 0.3, 0.7, 0.86, 1.1)))

    finish = room.surface(('lacquer', body), body, 0.25, build=lacquer, coat=1)
    maple, black, shine = room.wood('#c99a5e', '#9a6c39', along='y', scale=2), dark(room), chrome(room)
    with leaning(room, (at[0], 0.36, at[1]), turn, tilt):
        flat = [(x, -y) for x, y in line]
        room.slab(flat, 0.042, (0, 0, -0.021), finish, tilt=90, bevel=0.007, detail=1.7, smooth=35)
        pick = [
            (-0.128, -0.02),
            (-0.06, -0.12),
            (0.03, -0.17),
            (0.1, -0.15),
            (0.112, -0.09),
            (0.05, -0.03),
            (0.046, 0.06),
            (0.03, 0.085),
            (-0.03, 0.085),
            (-0.075, 0.13),
            (-0.118, 0.12),
            (-0.108, 0.05),
        ]
        smooth_ = [(x * big, -y * big) for x, y, _ in curve([(x, y, 0) for x, y in pick], 2, closed=True)]
        room.slab(smooth_, 0.0025, (0, 0, 0.021), room.paint(guard, 0.3), tilt=90, detail=1.8)
        top = 0.1 + neck_long
        wedge_ = [
            [(s * wide / 2, y, z) for s, z in ((-1, 0.031), (1, 0.031), (0.8, 0.006), (-0.8, 0.006))]
            for y, wide in ((0.03, 0.058), (top, 0.044))
        ]
        skin(room, wedge_, maple, detail=1.4)

        def frets(n):
            # The strings are painted on it, because from a step away they would be thinner than a dot of the screen.
            x, y, _ = axes(n)
            shares = n.math('LOGARITHM', n.math('DIVIDE', n.math('ADD', y, 0.12), top + 0.12), 2 ** (-1 / 12))
            line_ = n.range(n.math('PINGPONG', shares, 0.5), 0.03, 0.07, 0.8, 0)
            half = n.range(y, 0.055, top, 0.0245, 0.0185)
            place_ = n.math(
                'ADD', n.math('MULTIPLY', n.math('DIVIDE', x, half), 1.5 if four else 2.5), 0.5 if four else 0.5
            )
            string = n.range(n.math('ABSOLUTE', n.math('SUBTRACT', n.math('FRACT', place_), 0.5)), 0.36, 0.44, 0, 0.55)
            n.color(n.mix(n.mix(n.rgb('#33201a'), n.rgb('#b9b4a8'), line_), n.rgb('#c9c6bd'), string))

        board = [
            [(s * wide / 2, y, z) for s, z in ((-1, 0.0365), (1, 0.0365), (1, 0.031), (-1, 0.031))]
            for y, wide in ((0.055, 0.058), (top, 0.044))
        ]
        skin(room, board, room.nodes(('frets', neck_long), frets, rough=0.4), detail=1.7)
        for i, share in enumerate((0.36, 0.5, 0.6, 0.69, 0.83)):
            disc(
                room,
                0.005,
                (0, 0.055 + (top - 0.055) * share * 0.98, 0.0368),
                room.paint('#eee6d2', 0.4),
                tilt=90,
                sides=8,
                detail=1.8,
            )
        peg = [(-0.022, 0), (0.022, 0), (0.03, 0.05), (0.036, 0.13), (0.012, 0.175), (-0.022, 0.16), (-0.034, 0.05)]
        with leaning(room, (0, top, 0.014), tilt=-9):
            room.slab([(x, -y) for x, y in peg], 0.015, (0, 0, 0), finish, tilt=90, bevel=0.002, detail=1.5)
            for i in range(4 if four else 6):
                y = 0.03 + (0.03 if four else 0.022) * i
                room.cylinder(0.005, 0.012, (-0.014 + 0.004 * (i % 2), y, 0.015), shine, tilt=90, sides=8)
                room.box(0.02, 0.009, 0.012, (-0.045, y - 0.004, 0.006), shine, bevel=0.002)
        for y in ((0.04,) if four else (0.055, -0.02)):
            room.box(0.078, 0.02, 0.009, (0, y - 0.01, 0.023), black, detail=1.5)
            for i in range(4 if four else 6):
                disc(
                    room,
                    0.0022,
                    ((i - (1.5 if four else 2.5)) * (0.016 if four else 0.0105), y, 0.0325),
                    shine,
                    tilt=90,
                    sides=6,
                )
        room.box(0.085, 0.028, 0.012, (0, -0.105, 0.021), shine, bevel=0.003, detail=1.4)
        for x, y in ((0.085, -0.125), (0.108, -0.09)):
            room.cylinder(0.0105, 0.015, (x, y, 0.023), shine, tilt=90, sides=10, detail=1.4)
    # The stand: two feet, a fork under the body and one for the neck.
    lean = math.radians(-tilt)
    with room.at((at[0], 0, at[1]), turn):
        for x in (-1, 1):
            room.tube(
                [(x * 0.17, 0.014, 0.17), (x * 0.03, 0.35, -0.09), (x * 0.03, 0.62, -0.17)],
                0.009,
                black,
                bend=0.05,
                sides=6,
            )
            y, z = 0.36 - 0.235 * big * math.cos(lean), 0.235 * big * math.sin(lean) - 0.012
            room.tube(
                [
                    (x * 0.03, 0.2, -0.06),
                    (x * 0.09, y - 0.015, z - 0.03),
                    (x * 0.1, y - 0.012, z + 0.045),
                    (x * 0.1, y + 0.02, z + 0.06),
                ],
                0.008,
                black,
                bend=0.03,
                sides=6,
            )
        room.tube([(0, 0.3, -0.07), (0, 0.014, -0.2)], 0.009, black, sides=6)
        up = 0.36 + 0.3 * math.cos(lean)
        room.tube(
            [
                (-0.045, up, -0.3 * math.sin(lean) + 0.035),
                (-0.04, up, -0.3 * math.sin(lean) - 0.02),
                (0.04, up, -0.3 * math.sin(lean) - 0.02),
                (0.045, up, -0.3 * math.sin(lean) + 0.035),
            ],
            0.008,
            black,
            bend=0.02,
            sides=6,
        )
        room.tube([(0, 0.6, -0.165), (0, up, -0.3 * math.sin(lean) - 0.02)], 0.008, black, sides=6)


def pedals(room, at, turn):
    """What a guitarist dances on: small boxes in the colours of sweets, on a board, with short leads between them."""
    with room.at((at[0], 0, at[1]), turn):
        side = [(-0.17, 0), (0.17, 0), (0.17, 0.02), (-0.17, 0.075)]
        wedge(room, 0.62, side, (0, 0, 0), dark(room), detail=1.2)
        for x in (-0.315, 0.315):
            wedge(room, 0.014, [(z * 1.02, y * 1.08) for z, y in side], (x, 0, 0), alu(room))
        slope = math.degrees(math.atan2(0.055, 0.34))
        with leaning(room, (0, 0.0475, 0), tilt=slope):
            for i, color in enumerate(('#e2662f', '#2f9aa0', '#e0b23a', '#d7d2c6', '#a63a5e', '#5f7f3b')):
                x, z = -0.245 + 0.098 * i, 0.03 * (-1) ** i
                room.box(0.072, 0.035, 0.118, (x, 0.001, z), room.paint(color, 0.35, coat=0.4), bevel=0.005, detail=1.6)
                room.cylinder(0.0095, 0.011, (x, 0.036, z + 0.037), chrome(room), sides=9, detail=1.5)
                for k in (-1, 1):
                    room.cylinder(
                        0.0085, 0.013, (x + k * 0.017, 0.036, z - 0.036), dark(room), top=0.007, sides=8, detail=1.5
                    )
                room.ball(
                    0.0042, (x, 0.038, z + 0.003), room.glow('#ff4030' if i % 3 else '#58ff9a', 3), sides=6, detail=1.6
                )
        cable(room, [(0.31, 0.05, -0.02), (0.42, 0.012, -0.05), (0.62, 0.012, -0.2), (0.75, 0.012, -0.5)], 0.0055)
        cable(room, [(-0.31, 0.05, 0), (-0.4, 0.012, 0.03), (-0.5, 0.012, -0.12), (-0.42, 0.1, -0.24)], 0.0055)


# --- cases, and what works the show -----------------------------------------------------------------------------------


def sticker_picture(kind, w=132):
    """What people stick on a case: small bright pictures, and not a word on them."""
    h = round(w * 0.62) if kind in ('wave', 'bars') else w
    p = Print(w, h, '#f1ead8')
    tall, x = h / w, p.x - 0.5
    y = p.y - tall / 2
    r, turn = np.hypot(x, y), np.arctan2(y, x)
    inside = (np.minimum(np.minimum(p.x, 1 - p.x), np.minimum(p.y, tall - p.y)) > 0.035) if tall < 1 else r < 0.45
    if kind == 'wave':
        p.lay(inside, '#1f8f98')
        p.lay(inside & (np.hypot(p.x - 0.7, p.y - 0.36) < 0.13), '#ffb84d')
        for i, color in enumerate(('#f1ead8', '#0f5f70', '#f1ead8', '#1f8f98')):
            p.lay(inside & (p.y < 0.33 - 0.07 * i + 0.028 * np.sin(p.x * 21 + i * 1.1)), color)
    elif kind == 'bars':
        band = np.floor(((p.x + p.y * 0.8) * 9) % 4).astype(int)
        for i, color in enumerate(('#e2662f', '#f1ead8', '#ff5fae', '#2a2440')):
            p.lay(inside & (band == i), color)
    elif kind == 'star':
        p.lay(inside, '#ffcf3f')
        point = np.abs((turn / (2 * math.pi) * 5 - 0.25) % 1 - 0.5) * 2
        p.lay(r < 0.14 + 0.22 * point**1.3, '#d8317c')
    elif kind == 'heart':
        p.lay(inside, '#3a2a63')
        u, v = x / 0.27, (y + 0.03) / 0.27
        p.lay((u * u + v * v - 1) ** 3 - u * u * v**3 < 0, '#ff5a4a')
    else:
        p.lay(inside, '#6a48e0')
        a = x - 0.42 * y
        p.lay((y > -0.03) & (y < 0.34) & (np.abs(a + 0.05) < 0.09), '#ffe14d')
        p.lay((y < 0.06) & (y > -0.37) & (np.abs(a - 0.035) < 0.1 * (y + 0.37) / 0.4), '#ffe14d')
    return p.done()


def sticker(room, kind, at, size, roll=0):
    look = printed(
        room,
        ('sticker', kind, size),
        lambda: sticker_picture(kind),
        None if kind in ('wave', 'bars') else size,
        kind not in ('wave', 'bars'),
        0.35,
    )
    with leaning(room, at, roll=roll):
        if kind in ('wave', 'bars'):
            room.sheet(size, size * 0.62, (0, -size * 0.31, 0), look, detail=2)
        else:
            disc(room, size / 2, (0, 0, 0), look, sides=14, tilt=90, detail=2)


def latch(room, at, detail=1.5):
    """A lock like a butterfly, let into the front of a case."""
    metal = alu(room)
    with room.at(at):
        room.box(0.115, 0.105, 0.007, (0, -0.055, 0.002), metal, detail=detail)
        room.box(0.092, 0.082, 0.003, (0, -0.043, 0.006), room.paint('#6a6d74', 0.5), detail=detail)
        room.cylinder(0.021, 0.006, (0, -0.002, 0.0075), metal, tilt=90, sides=10, detail=detail)
        for s in (-1, 1):
            room.box(0.032, 0.036, 0.004, (s * 0.017, -0.024, 0.0125), metal, roll=s * 14, detail=detail)


def flight_case(
    room, w, h, d, color='#3b3c44', other='#2c2d34', wheels=0.0, lid=0.68, locks=2, belt=None, stuck=(), fine=1.0
):
    """A case that has seen the world: panels between aluminium edges, a ball on each corner, locks like butterflies.

    `stuck` lists the pictures on its front: which, where, how large and how much askew. `fine` is for one that is near.
    """
    metal, panel = alu(room), tolex(room, color, other)
    high, e, out = h - wheels, 0.026, 0.003
    if wheels:
        for x in (-1, 1):
            for z in (-1, 1):
                castor(room, (x * (w / 2 - 0.09), 0, z * (d / 2 - 0.09)), wheels / 1.55)
    with room.at((0, wheels, 0)):
        room.box(w - 0.006, high, d - 0.006, (0, 0, 0), panel, detail=1.2 * fine)
        for y in (-0.002, high - e + 0.002):
            for z in (-1, 1):
                room.box(w - 0.03, e, e, (0, y, z * ((d - e) / 2 + out)), metal, detail=1.3 * fine)
            for x in (-1, 1):
                room.box(e, e, d - 0.03, (x * ((w - e) / 2 + out), y, 0), metal, detail=1.3 * fine)
        for x in (-1, 1):
            for z in (-1, 1):
                room.box(
                    e,
                    high - 0.03,
                    e,
                    (x * ((w - e) / 2 + out), 0.015, z * ((d - e) / 2 + out)),
                    metal,
                    detail=1.3 * fine,
                )
                for y in (0.014, high - 0.014):
                    room.ball(
                        0.028,
                        (x * (w / 2 - 0.012), y, z * (d / 2 - 0.012)),
                        metal,
                        sides=7 if fine == 1 else 10,
                        detail=1.3,
                    )
        if lid:
            seam = high * lid
            for face, across, out in ((0, w, d), (90, d, w), (180, w, d), (270, d, w)):
                with room.at((0, 0, 0), face):
                    room.sheet(across - 0.05, 0.03, (0, seam - 0.015, out / 2 + 0.001), metal, detail=1.4 * fine)
                    room.sheet(
                        across - 0.05, 0.004, (0, seam - 0.002, out / 2 + 0.002), room.paint('#1c1c20', 0.7), detail=1.8
                    )
            for i in range(locks):
                x = (i - (locks - 1) / 2) * w * (0.56 if locks == 2 else 0.36)
                for face in (0, 180):
                    with room.at((0, seam, 0), face):
                        latch(room, (x, 0, d / 2), 1.5 * fine)
        for x in (-1, 1):
            with room.at((x * w / 2, high * 0.42, 0), 90 * x):
                room.box(0.17, 0.1, 0.006, (0, -0.05, 0.001), metal, detail=1.3 * fine)
                room.box(0.14, 0.074, 0.003, (0, -0.037, 0.004), room.paint('#55585f', 0.5), detail=1.3)
                room.tube(
                    [(-0.055, 0.02, 0.006), (-0.055, -0.012, 0.018), (0.055, -0.012, 0.018), (0.055, 0.02, 0.006)],
                    0.007,
                    dark(room),
                    sides=5,
                )
        if belt:
            for face in (0, 180):
                with room.at((0, 0, 0), face):
                    room.sheet(w - 0.06, 0.045, (0, high * 0.2, d / 2 - 0.001), room.paint(belt, 0.6), detail=1.3)
        for i, (kind, x, y, size, roll) in enumerate(stuck):
            sticker(room, kind, (x, y, d / 2 + 0.0005 * (i + 1)), size, roll)


def cases(room):
    # The one to sit on, with two broad stripes round it, and a roll of tape left at its end.
    with room.at((-2.46, 0, -0.21), 68.2):
        stuck = (
            ('wave', -0.3, 0.08, 0.15, 6),
            ('star', -0.12, 0.1, 0.105, -9),
            ('bars', 0.08, 0.07, 0.13, -4),
            ('heart', 0.2, 0.09, 0.09, 10),
            ('bolt', 0.12, 0.33, 0.085, 12),
        )
        flight_case(room, 1.12, 0.5, 0.64, '#30545c', '#223f47', wheels=0.1, lid=0.66, stuck=stuck, fine=1.4)
        plate(room, 1.066, 0.586, (0, 0.5004, 0), laminate(room, '#3c6670', '#294a53', 1.066, 0.586), detail=1.8)
        for x, wide, color in ((0.4, 0.075, '#e8dcc0'), (0.475, 0.035, '#e2662f')):
            band = room.mottled(color, '#8d8272' if wide > 0.05 else '#a4461f', 9, 0.5, 0.5)
            plate(room, wide, 0.586, (x, 0.5012, 0), band, detail=1.8)
            for face in (0, 180):
                with room.at((0, 0, 0), face):
                    for low, tall in ((0.128, 0.219), (0.382, 0.09)):
                        room.sheet(wide, tall, (x if face == 0 else -x, low, 0.3178), band, detail=1.8)
        # Two of the pictures are on its lid, and the older one is half gone.
        for i, (kind, x, z, size, turn) in enumerate((('star', 0.2, 0.13, 0.17, 24), ('bars', -0.06, -0.17, 0.2, -13))):
            with leaning(room, (x, 0.5016 + 0.0004 * i, z), turn, -90):
                sticker(room, kind, (0, 0, 0), size)
        # A strip of tape, where the name of its last concert was.
        room.box(0.26, 0.05, 0.002, (-0.07, 0.43, 0.3185), room.paint('#d9d3c3', 0.7), roll=-1.5, detail=1.8)
        with room.at((-0.47, 0.501, -0.17), 30):
            tape_roll = room.paint('#8f9198', 0.4)
            turned(
                room, [(0.062, 0), (0.062, 0.05), (0.04, 0.05), (0.04, 0.0)], (0, 0, 0), tape_roll, sides=20, detail=1.8
            )
        plate(room, 0.016, 0.1, (-0.44, 0.502, -0.09), room.paint('#8f9198', 0.4), turn=60, detail=1.5)
    # And a heap of them at the side, as they came out of the lorry.
    with room.at((-4.62, 0, -3.25), 24):
        flight_case(
            room,
            0.98,
            0.82,
            0.62,
            wheels=0.12,
            belt=PINK,
            stuck=(('bolt', 0.0, 0.34, 0.15, -8), ('wave', 0.33, 0.36, 0.17, 5)),
        )
        with room.at((-0.06, 0.822, 0.02), -7):
            flight_case(room, 0.8, 0.42, 0.52, '#6b2a35', '#4c1b25', lid=0.62, stuck=(('star', 0.0, 0.13, 0.13, 14),))
            with room.at((0.12, 0.424, 0.0), 13):
                flight_case(room, 0.5, 0.28, 0.36, lid=0.6, locks=1, belt=GOLD)
                coil(room, (0.02, 0.3, 0.16), 0.13, 0.4, '#d98324', 3)
    with room.at((-5.77, 0, -3.3), 10):
        flight_case(room, 0.9, 1.15, 0.6, wheels=0.12, lid=0.0, stuck=(('heart', 0.1, 0.62, 0.2, -7),))
    with room.at((4.7, 0, -4.4), -16):
        flight_case(
            room, 0.8, 0.7, 0.56, wheels=0.12, lid=0.66, locks=1, belt=TEAL, stuck=(('bars', -0.2, 0.42, 0.16, 7),)
        )


def smoke_machines(room):
    """Kettles, really: a black box on feet, a can of coloured water, and a spout that points up and inwards."""
    black, metal = dark(room), alu(room)
    for (x, y, z), way in SMOKE:
        side = 1 if x > 0 else -1
        juice = room.surface(
            ('juice', side),
            '#ff4f9e' if side < 0 else '#2fd0dc',
            0.15,
            coat=0.8,
            build=lambda n,
            c=PINK if side < 0 else TEAL: glimmer(n, c, 0.22),
        )
        with room.at((side * 2.9, 0, z), 0):
            room.box(0.42, 0.245, 0.27, (0, 0.035, 0), black, bevel=0.018, detail=1.4)
            for u in (-0.16, 0.16):
                for v in (-0.1, 0.1):
                    room.cylinder(0.021, 0.037, (u, 0, v), room.paint('#18181b', 0.8), sides=10)
            # Slots that let the heat out, on the side that the visitor sees.
            for i in range(7):
                room.box(
                    0.012, 0.12, 0.004, (side * 0.02 + 0.024 * i, 0.105, 0.1345), room.paint('#0b0b0d', 0.9), detail=1.4
                )
            room.box(0.12, 0.13, 0.005, (-side * 0.13, 0.1, 0.135), metal, bevel=0.002, detail=1.6)
            room.sheet(
                0.075,
                0.03,
                (-side * 0.13, 0.18, 0.1385),
                room.glow('#7fffb5' if side > 0 else '#ffb45c', 1.1),
                detail=1.8,
            )
            for i in range(3):
                room.cylinder(
                    0.008, 0.009, (-side * (0.1 + 0.03 * i), 0.13, 0.136), black, tilt=90, sides=8, detail=1.5
                )
            room.tube(
                [(-0.13, 0.28, 0), (-0.12, 0.345, 0), (0.12, 0.345, 0), (0.13, 0.28, 0)],
                0.012,
                metal,
                bend=0.04,
                sides=7,
                detail=1.4,
            )
            can_ = [(0.05, 0), (0.062, 0.01), (0.062, 0.2), (0.045, 0.235), (0.02, 0.245), (0.02, 0.27), (0, 0.27)]
            room.lathe(can_, (side * 0.27, 0.0, 0.03), juice, sides=18, detail=1.4)
            room.cylinder(0.024, 0.03, (side * 0.27, 0.262, 0.03), black, sides=12)
            room.tube(
                [
                    (side * 0.27, 0.29, 0.03),
                    (side * 0.26, 0.34, 0.03),
                    (side * 0.19, 0.31, 0.02),
                    (side * 0.17, 0.27, 0.02),
                ],
                0.006,
                juice,
                bend=0.03,
                sides=6,
            )
        # The spout ends exactly where the app lets the smoke out.
        end, along = np.array((x, y, z)), np.array(way) / np.linalg.norm(way)
        with leaning(room, tuple(end), **toward(way)):
            turned(
                room,
                [
                    (0.024, -0.15),
                    (0.03, -0.12),
                    (0.034, -0.06),
                    (0.05, -0.01),
                    (0.05, 0.0),
                    (0.04, 0.0),
                    (0.028, -0.05),
                ],
                (0, 0, 0),
                metal,
                sides=20,
                detail=1.6,
            )
            disc(room, 0.03, (0, -0.045, 0), room.paint('#0a0a0b', 0.9), sides=16)
            turned(room, [(0.037, -0.115), (0.043, -0.11), (0.043, -0.085), (0.037, -0.08)], (0, 0, 0), black, sides=18)
        root = end - along * 0.15
        room.tube([(side * 2.76, 0.2, z), (side * 2.7, 0.2, z), tuple(root)], 0.024, black, bend=0.06, sides=8)
        cable(
            room,
            [
                (side * 3.1, 0.1, z - 0.08),
                (side * 3.2, 0.03, z - 0.2),
                (side * 3.25, 0.012, z - 0.6),
                (side * 3.45, 0.012, z - 1.1),
            ],
            0.0075,
        )


def smoke_switch(room):
    """One switch works both machines. It is on a pole, so that nobody has to stoop for it."""
    x, z = -2.71, -2.1
    metal, black = alu(room), dark(room)
    room.cylinder(0.011, 0.53, (x, 0.275, z), metal, sides=8, detail=1.3)
    room.cylinder(0.02, 0.03, (x, 0.278, z), black, sides=10)
    with leaning(room, (x + 0.032, 0.792, z + 0.018), 58, 22):
        room.box(0.15, 0.05, 0.12, (0, 0, 0), room.paint('#d9a02a', 0.4, coat=0.4), bevel=0.006, detail=1.8)
        plate(room, 0.126, 0.096, (0, 0.0508, 0), room.paint('#232327', 0.9), detail=1.8)
        with room.at((-0.018, 0.05, 0)):
            turned(
                room,
                [(0.037, 0.001), (0.036, 0.009), (0.029, 0.01), (0.028, 0.003)],
                (0, 0, 0),
                metal,
                sides=20,
                detail=1.8,
            )
            turned(
                room,
                [(0.026, 0.002), (0.026, 0.014), (0.021, 0.019), (0.001, 0.021)],
                (0, 0, 0),
                room.glow('#ff6fb8', 1.1),
                sides=16,
            )
        for v, color in ((-0.026, '#58ff9a'), (0.0, '#ffb84d'), (0.026, '#4fdde6')):
            room.ball(0.0062, (0.044, 0.052, v), room.glow(color, 1.5), sides=7)
    cable(
        room,
        [
            (x - 0.012, 0.79, z - 0.02),
            (x - 0.02, 0.62, z - 0.018),
            (x - 0.013, 0.42, z - 0.02),
            (x - 0.02, 0.29, z - 0.03),
        ],
        0.0045,
        steps=3,
    )


def glimmer(n, color, strength):
    n.shader.inputs['Emission Color'].default_value = linear(color)
    n.shader.inputs['Emission Strength'].default_value = strength


def spark_machines(room):
    """Two heavy little boxes with a steel mouth on top. The rim of it glows as long as it throws."""
    black, metal = dark(room), alu(room)
    for i, (x, y, z) in enumerate(SPARKS):
        with room.at((x, 0, z), (9, -7)[i]):
            room.box(0.28, 0.235, 0.23, (0, 0.03, 0), black, bevel=0.014, detail=1.5)
            for u in (-0.115, 0.115):
                for v in (-0.09, 0.09):
                    room.box(0.034, 0.03, 0.034, (u, 0, v), room.paint('#18181b', 0.8))
            # Ribs that keep it cool, a band of warning, and a small display.
            for k in range(6):
                room.box(0.006, 0.17, 0.016, (0.147, 0.055, -0.075 + 0.03 * k), metal, detail=1.2)
                room.box(0.006, 0.17, 0.016, (-0.147, 0.055, -0.075 + 0.03 * k), metal, detail=1.2)
            room.sheet(0.255, 0.036, (0, 0.215, 0.1155), warning(room), detail=1.8)
            room.box(0.11, 0.07, 0.006, (0.05, 0.1, 0.1145), metal, bevel=0.002, detail=1.6)
            room.sheet(0.075, 0.03, (0.05, 0.128, 0.118), room.glow('#ff6a3a', 1.3), detail=1.8)
            for k in range(3):
                room.cylinder(0.006, 0.008, (0.025 + 0.025 * k, 0.113, 0.117), black, tilt=90, sides=8, detail=1.5)
            room.box(0.17, 0.018, 0.17, (0, 0.265, 0), metal, bevel=0.004, detail=1.5)
            turned(
                room,
                [(0.06, 0.283), (0.056, 0.3), (0.05, y - 0.008), (0.05, y)],
                (0, 0, 0),
                black,
                sides=24,
                detail=1.6,
            )
            turned(room, [(0.05, y), (0.036, y), (0.03, y - 0.03)], (0, 0, 0), metal, sides=24, detail=1.8)
            disc(room, 0.031, (0, y - 0.03, 0), room.paint('#0b0a0a', 0.9), sides=16)
            with room.layer('sparks'):
                room.ring(
                    0.041,
                    0.0065,
                    (0, y + 0.001, 0),
                    room.glow('#ffb347', 4, off='#5a5552'),
                    sides=24,
                    thick=6,
                    detail=1.8,
                )
            room.tube(
                [(-0.06, 0.283, -0.075), (-0.06, 0.34, -0.09), (0.06, 0.34, -0.09), (0.06, 0.283, -0.075)],
                0.008,
                metal,
                bend=0.03,
                sides=6,
            )
        side = 1 if x > 0 else -1
        cable(
            room,
            [
                (x + side * 0.1, 0.1, z - 0.12),
                (x + side * 0.16, 0.012, z - 0.2),
                (x + side * 0.4, 0.012, z - 0.26),
                (x + side * 0.75, 0.012, z - 0.34),
                (x + side * 1.2, 0.012, z - 0.5),
            ],
            0.007,
        )


def warning(room):
    """Yellow and black, aslant."""

    def build(n):
        x, y, _ = axes(n)
        band = n.range(n.math('PINGPONG', n.math('ADD', x, y), 0.022), 0.0105, 0.0115)
        n.color(
            n.scale(
                n.blend('#17171a', '#e8b02c', band), n.range(clouds(n, n.where(), 40, 5, 0.7), 0.35, 0.6, 0.7, 1.05)
            )
        )

    return room.nodes('warning', build, rough=0.45)


def button_box(room):
    """A yellow box with one big red button. It is on a stand, because the fountain behind it has to be seen under it."""
    x, z = -0.82, -2.0
    metal, black = alu(room), dark(room)
    with room.at((x, 0, z)):
        # A heavy round foot, a pole that slides out of a wider one, and the collar that holds it.
        foot = [(0.165, 0.0), (0.165, 0.011), (0.158, 0.017), (0.06, 0.026), (0.034, 0.034), (0.026, 0.055)]
        turned(room, foot, (0, 0, 0), black, sides=30, detail=1.2)
        room.cylinder(0.0185, 0.42, (0, 0.045, 0), black, sides=12, detail=1.2)
        room.cylinder(0.0135, 0.34, (0, 0.44, 0), metal, sides=12, detail=1.4)
        turned(room, [(0.0185, 0.425), (0.027, 0.43), (0.027, 0.472), (0.0135, 0.478)], (0, 0, 0), black, sides=16)
        room.cylinder(0.006, 0.04, (0.02, 0.45, 0.008), metal, tilt=90, turn=68, sides=6, detail=1.4)
        room.ball(0.014, (0.066, 0.45, 0.027), black, sides=8, detail=1.4)
        turned(room, [(0.0135, 0.75), (0.05, 0.768), (0.05, 0.783)], (0, 0, 0), metal, sides=16, detail=1.2)
        # The box itself slopes to whoever stands before it.
        side = [(-0.135, 0), (0.135, 0), (0.135, 0.07), (-0.135, 0.1)]
        wedge(room, 0.36, side, (0, 0.782, 0), room.paint('#d9a02a', 0.4, coat=0.4), bevel=0.006, detail=1.6)
        slope = math.degrees(math.atan2(0.03, 0.27))
    with leaning(room, (x, 0.867, z), tilt=slope):
        plate(room, 0.335, 0.245, (0, 0.0008, 0), room.paint('#2a2a2f', 0.4), detail=1.8)
        with room.at((0.08, 0, 0.055)):
            ring = [(0.066, 0.001), (0.066, 0.01), (0.053, 0.012), (0.05, 0.004)]
            turned(room, ring, (0, 0, 0), metal, sides=32, detail=1.8)
            turned(room, [(0.03, 0.002), (0.03, 0.02)], (0, 0, 0), black, sides=20)
            knob = [(0.03, 0.017), (0.043, 0.02), (0.045, 0.028), (0.04, 0.037), (0.022, 0.043), (0.001, 0.045)]
            turned(room, knob, (0, 0, 0), room.paint('#d62a1f', 0.25, coat=1), sides=32, detail=2)
            with room.layer('sparks'):
                room.ring(
                    0.058, 0.0035, (0, 0.012, 0), room.glow('#ff6a3a', 3, off='#6a2a20'), sides=32, thick=5, detail=1.8
                )
        room.sheet(0.1, 0.02, (0.08, 0.0014, 0.0), warning(room), tilt=-90, detail=1.8)
        for i, (color, strength) in enumerate((('#58ff9a', 2.2), ('#ffb84d', 1.6), ('#ff5a4a', 0.5))):
            room.cylinder(0.011, 0.006, (-0.115 + 0.034 * i, 0.001, 0.065), metal, sides=14, detail=1.7)
            room.ball(0.0085, (-0.115 + 0.034 * i, 0.008, 0.065), room.glow(color, strength), sides=10, detail=1.7)
        for i in range(2):
            room.cylinder(0.014, 0.007, (-0.105 + 0.045 * i, 0.001, 0.005), metal, sides=14, detail=1.6)
            room.tube(
                [(-0.105 + 0.045 * i, 0.006, 0.005), (-0.105 + 0.045 * i, 0.036, 0.013 if i else -0.004)],
                0.004,
                chrome(room),
                sides=6,
                detail=1.6,
            )
        room.sheet(0.11, 0.04, (-0.085, 0.0014, -0.045), room.glow('#7fd0ff', 0.7), tilt=-90, detail=1.8)
    # Its cables go down the back and part, one to each fountain, under strips of tape.
    cable(
        room,
        [
            (x - 0.05, 0.785, z - 0.06),
            (x - 0.032, 0.66, z - 0.034),
            (x - 0.02, 0.4, z - 0.022),
            (x - 0.024, 0.09, z - 0.026),
            (x - 0.05, 0.03, z - 0.11),
            (x - 0.09, 0.01, z - 0.24),
            (x - 0.2, 0.01, z - 0.46),
            (-1.06, 0.05, -2.72),
        ],
        0.0065,
    )
    cable(
        room,
        [
            (x + 0.05, 0.785, z - 0.06),
            (x + 0.03, 0.62, z - 0.034),
            (x + 0.018, 0.36, z - 0.024),
            (x + 0.028, 0.08, z - 0.03),
            (x + 0.07, 0.03, z - 0.11),
            (x + 0.15, 0.01, z - 0.27),
            (x + 0.5, 0.01, z - 0.45),
            (0.2, 0.01, -2.5),
            (0.8, 0.01, -2.56),
            (1.1, 0.05, -2.79),
        ],
        0.0065,
    )
    for u, v, turn in ((-0.45, -2.42, 80), (0.05, -2.485, 86), (0.55, -2.525, 84)):
        tape(room, u, v, turn, 0.05, 0.16, '#8b8d92')


def tape(room, x, z, turn, w, d, color, y=0.0125):
    """A strip stuck over a cable: flat at both ends and raised in its middle."""
    lie = [
        (-d / 2, 0.0012),
        (-d * 0.16, 0.002),
        (-d * 0.05, y + 0.002),
        (d * 0.05, y + 0.002),
        (d * 0.16, 0.002),
        (d / 2, 0.0012),
    ]
    points = [(s * w / 2, up, out) for out, up in lie for s in (-1, 1)]
    faces = [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(len(lie) - 1)]
    room.add(room.mesh(points, faces), (x, 0, z), room.paint(color, 0.45), turn=turn + 90, detail=1.3)


# --- the desk that plays the lamps ------------------------------------------------------------------------------------

DESK, DESK_TURN = (2.365, 0, -1.22), -25
# On its top, as shares of its width: where the first slider is, and the rows of small keys.
SLIDERS, KEYS = 0.055, (0.287, 0.333, 0.415, 0.462)


def lit_key(i, row):
    """Which of the small keys of the desk are lit, and in what colour."""
    return ((PINK, '#c45bff', VIOLET, TEAL, GOLD)[(i // 3 + row) % 5]) if (i * 3 + row * 5) % 7 < 3 else None


def lit_pad(i, k):
    return (TEAL, GOLD, PINK)[(i + k) % 3] if (i * 5 + k * 3) % 8 == 0 else None


def panel_picture(w=560, h=300):
    """The top of the desk: slots for the sliders with scales beside them, lines round groups, and the keys at rest."""
    p = Print(w, h, '#2b2d35')
    tall = h / w
    p.lay(p.box(0.012, 0.012, 0.976, tall - 0.024), '#363943')
    for x, y, a, b in (
        (0.03, 0.035, 0.5, 0.2),
        (0.03, 0.255, 0.5, 0.11),
        (0.03, 0.385, 0.5, 0.115),
        (0.56, 0.035, 0.41, 0.2),
        (0.56, 0.255, 0.41, 0.24),
    ):
        p.lay(p.box(x, y, a, b), '#4b4f5b')
        p.lay(p.box(x + 0.004, y + 0.004, a - 0.008, b - 0.008), '#2e3039')

    def key(x, y, a, b, color, light):
        p.lay(p.box(x - a / 2 - 0.002, y - b / 2 - 0.004, a + 0.004, b + 0.004), '#15161a')
        p.lay(p.box(x - a / 2, y - b / 2, a, b), color)
        p.lay(p.box(x - a / 2, y + b / 2 - 0.004, a, 0.004), light)

    for i in range(14):
        x = SLIDERS + i * 0.0346
        p.lay(p.box(x - 0.0035, 0.055, 0.007, 0.16), '#0c0c0f')
        for k in range(9):
            p.lay(p.box(x + 0.007, 0.06 + k * 0.0185, 0.007 if k % 4 else 0.011, 0.0022), '#a9adb8')
        for row, y in enumerate(KEYS):
            if not lit_key(i, row):
                key(x, y, 0.0237, 0.0194, '#5a5e6a', '#8a8f9c')
    for i in range(3):
        x = 0.6 + i * 0.06
        p.lay(p.box(x - 0.004, 0.055, 0.008, 0.16), '#0c0c0f')
        for k in range(9):
            p.lay(p.box(x + 0.01, 0.06 + k * 0.0185, 0.012, 0.0022), '#a9adb8')
    for i in range(7):
        for k in range(4):
            if not lit_pad(i, k):
                key(0.6 + 0.0555 * i, 0.285 + 0.057 * k, 0.04, 0.04, '#5b5f6c' if (i + k) % 2 else '#6a6e7c', '#959aa8')
    return p.done()


def screen_picture(w=360, h=220):
    """What the desk shows: a bar for every lamp, the stage from above, and the steps of the show."""
    p = Print(w, h, '#0d1526')
    tall, dice = h / w, np.random.default_rng(12)
    p.lay(p.box(0, tall - 0.05, 1, 0.05), '#1d3352')
    for i in range(5):
        p.lay(
            p.box(0.02 + 0.1 * i, tall - 0.04, 0.085, 0.03), ('#4fdde6', '#2a4a70', '#2a4a70', '#2a4a70', '#2a4a70')[i]
        )
    for i in range(20):
        x, up = 0.03 + i * 0.03, 0.05 + 0.2 * (0.5 + 0.5 * math.sin(i * 0.55)) * (0.75 + 0.25 * dice.random())
        color = (PINK, '#c45bff', VIOLET, TEAL, GOLD)[i // 4]
        p.lay(p.box(x, 0.04, 0.021, 0.27), '#17233c')
        p.lay(p.box(x, 0.04, 0.021, up), color)
        p.lay(p.box(x, 0.04 + up, 0.021, 0.006), '#ffffff')
    for i in range(20):
        p.lay(p.box(0.03 + i * 0.03, 0.02, 0.021, 0.01), '#7f94b8')
    for i in range(6):
        for k in range(3):
            p.lay(
                p.box(0.035 + i * 0.1, 0.36 + k * 0.05, 0.088, 0.04),
                ('#24395c', '#24395c', '#24395c', '#7a5cff', '#24395c', '#2c8f97', '#8f5a1e')[(i * 5 + k * 3) % 7],
            )
            p.lay(p.box(0.045 + i * 0.1, 0.375 + k * 0.05, 0.05, 0.008), '#b9c8e4')
    p.lay(p.box(0.67, 0.04, 0.31, 0.47), '#13203a')
    for i, color in enumerate((PINK, PINK, VIOLET, VIOLET, TEAL, TEAL)):
        x = 0.7 + i * 0.05
        p.lay(p.disc(x, 0.44, 0.017), color)
        reach = (np.abs(p.x - x - (0.44 - p.y) * (2.5 - i) * 0.07) < (0.44 - p.y) * 0.13) & (p.y < 0.43) & (p.y > 0.16)
        p.lay(reach, color, 0.3)
    p.lay(p.box(0.69, 0.07, 0.27, 0.06), '#24395c')
    p.lay(p.box(0.69, 0.07, 0.17, 0.06), '#4fdde6')
    return p.done()


def device_picture(kind, units, tone, seed):
    """The front of a device as two pictures, of its colours and of its light. It is drawn in millimetres."""
    wide, tall = 389.0, 43.0 * units - 4
    size = (400, round(400 * tall / wide))
    p, s, dice = Print(*size, tone), Print(*size, '#000000'), np.random.default_rng(seed)
    x, y, white, black = p.x * wide, p.y * wide, '#ffffff', '#08080a'

    def box(x0, y0, w, h):
        return (x > x0) & (x < x0 + w) & (y > y0) & (y < y0 + h)

    def words(x0, y0, long, color='#dcdfe5', high=4.2):
        while long > 5:
            part = min(long, dice.uniform(7, 17))
            p.lay(box(x0, y0, part, high), color, 0.72)
            x0, long = x0 + part + 4, long - part - 4

    def scale(x0, y0, r):
        """A ring of strokes round a knob, open at its foot."""
        far, turn = np.hypot(x - x0, y - y0), np.arctan2(x - x0, y - y0)
        p.lay(far < r * 1.2, '#000000', 0.45)
        ring = (far > r * 1.32) & (far < r * 1.32 + 3.4) & (np.abs(turn) < math.radians(140))
        p.lay(ring & (np.sin(turn * 9) > -0.35), '#d3d6dc', 0.75)

    p.lay(y > tall * 0.55, white, 0.03)
    p.lay(y > tall - 3, white, 0.3)
    p.lay(y < 2.6, black, 0.7)
    for ear in (0, wide - 17):
        p.lay(box(ear, 0, 17, tall), white, 0.06)
        for y0 in (9, tall - 9) if units > 1 else (tall / 2,):
            far = np.hypot(x - ear - 8.5, y - y0)
            p.lay(far < 5.6, black)
            p.lay(far < 4.4, '#b9bcc3')
            p.lay((far < 4.4) & (np.abs(x - ear - 8.5 - (y - y0) * 0.6) < 0.9), '#2c2c30')
    for x0 in (16, wide - 18):
        p.lay(box(x0, 0, 2, tall), black, 0.6)

    if kind == 'vent':
        for i in range(9):
            x0, y0, h = 34 + i * 36.5, tall * 0.2, tall * 0.6
            p.lay(box(x0, y0, 28, h), black)
            p.lay(box(x0, y0, 28, 2.6), white, 0.28)
    elif kind == 'lamps':
        p.lay(box(32, tall * 0.38, 326, tall * 0.46), black)
        for i in range(17):
            color = ('#38ff86', '#38ff86', '#38ff86', '#ffab35', '#39b8ff')[int(dice.integers(5))]
            on = dice.random() < 0.78
            (s if on else p).lay(box(41 + i * 18.6, tall * 0.5, 10.5, 8), color, 1 if on else 0.18)
        words(34, tall * 0.13, 120)
        words(230, tall * 0.13, 90)
    elif kind == 'knobs':
        for i in range(6):
            scale(54.5 + i * 55.3, tall * 0.56, 9)
            words(38 + i * 55.3, 6, 32)
        if units > 1:
            p.lay(box(26, tall - 13, 337, 4.5), '#ff7a3d', 0.9)
            words(26, tall - 24, 60)
    elif kind == 'screen':
        y0, h = tall * 0.17, tall * 0.66
        p.lay(box(38, y0 - 3, 146, h + 6), black)
        window = box(41, y0, 140, h)
        s.lay(window, '#2a78c2')
        lines = max(1, int(h / 15))
        for k in range(lines):
            x0, high = 47, min(7.5, h / lines * 0.5)
            while x0 < 112:
                part = dice.uniform(9, 22)
                s.lay(box(x0, y0 + h * (k + 0.5) / lines - high / 2, part, high) & window, '#eaf8ff', 0.9)
                x0 += part + 5
        for i in range(8):
            high = h * (0.25 + 0.6 * abs(math.sin(i * 0.8 + seed)))
            s.lay(box(124 + i * 6.8, y0 + 2, 4.6, high) & window, '#8df5d0' if i < 6 else '#ffc04a')
        for i in range(3):
            scale(231 + i * 45, tall * 0.55, 11)
        words(212, 5, 100)
        s.lay(np.hypot(x - 201, y - tall * 0.55) < 4.6, '#38ff86')
    elif kind == 'sliders':
        p.lay(box(28, 6, 333, tall - 17), black, 0.45)
        p.lay(box(28, tall * 0.47 - 1, 333, 2), white, 0.35)
        for i in range(17):
            x0, at = 40 + i * 19.3, 0.5 + 0.27 * math.sin(i * 0.47 + seed) + dice.uniform(-0.06, 0.06)
            p.lay(box(x0 - 1.8, 9, 3.6, tall - 23), '#000000')
            y0 = 12 + at * (tall - 34)
            p.lay(box(x0 - 6.4, y0 - 4.6, 12.8, 9.2), '#ff7a3d' if i in (0, 16) else '#e9e6dd')
            p.lay(box(x0 - 6.4, y0 - 0.9, 12.8, 1.8), black, 0.8)
        words(28, tall - 8.6, 90)
        words(250, tall - 8.6, 100)
    elif kind == 'meters':
        for middle in (92, 216):
            y0, w, h = tall * 0.24, 104, tall * 0.62
            p.lay(box(middle - w / 2 - 4, y0 - 4, w + 8, h + 8), black)
            window = box(middle - w / 2, y0, w, h)
            s.lay(window, '#d6a564')
            deep = np.clip(np.hypot((x - middle) / w, (y - y0 - h * 0.2) / h) * 1.15, 0, 1)
            s.inks[window] *= (1.12 - 0.72 * deep[window])[:, None]
            far, turn = np.hypot(x - middle, y - y0 + 14), np.degrees(np.arctan2(x - middle, y - y0 + 14))
            s.lay(window & (np.abs(far - h * 0.86) < 1.5) & (turn > -40) & (turn < 14), '#1a1206')
            s.lay(window & (np.abs(far - h * 0.86) < 2.4) & (turn > 14) & (turn < 40), '#c22a12')
            for mark in range(-36, 41, 12):
                s.lay(window & (np.abs(turn - mark) < 1.5) & (far > h * 0.86) & (far < h * 0.98), '#1a1206')
            s.lay(window & (np.abs(turn - (-9 if middle < 100 else 6)) * far < 80) & (far < h * 0.93), '#120b04')
            words(middle - 26, 6, 52)
        for i in range(2):
            scale(302 + i * 41, tall * 0.62, 11)
        s.lay(np.hypot(x - 302, y - tall * 0.24) < 5, '#ff5a2a')
        words(314, tall * 0.2, 46)
    else:
        # A drawer, with a strip of paper on which somebody has written what is in it.
        p.lay(box(24, 7, 341, tall - 14), black, 0.6)
        p.lay(box(26, 9, 337, tall - 18), tone)
        p.lay(box(26, tall - 12, 337, 3), white, 0.2)
        p.lay(box(132, tall * 0.5, 125, 19), black)
        p.lay(box(132, tall * 0.5 - 1, 125, 3), white, 0.35)
        far = np.hypot(x - 340, y - tall * 0.56)
        p.lay(far < 8, '#aeb1b8')
        p.lay((far < 5) & (np.abs(x - 340) < 1.3), black)
        slip = (np.abs(x - 78 - (y - tall * 0.6) * 0.06) < 42) & (np.abs(y - tall * 0.6 - (x - 78) * 0.035) < 9.5)
        p.lay(slip, '#d8d1be')
        wave = 2.6 * np.sin(x * 0.75) * np.sin(x * 0.21 + 1)
        p.lay(slip & (np.abs(y - tall * 0.6 - (x - 78) * 0.035 - wave) < 1.5) & (x > 44) & (x < 108), '#1d2a55')
    return p.done(), s.done()


def rack(room, w, h, at, devices):
    """A column of devices with their fronts, from below: what each is, how many units high, and its colour."""
    metal, pale = alu(room), {'knobs': '#e3ddcc', 'meters': '#c9ccd3', 'screen': '#c9ccd3'}

    def dial(x, y, r, turn, color):
        """A knob, with a line that says where it stands."""
        room.cylinder(r, 0.014, (x, y, 0.009), room.paint(color, 0.35), tilt=90, sides=10, top=r * 0.86, detail=1.6)
        with leaning(room, (x, y, 0.0236), roll=turn):
            room.sheet(r * 0.34, r * 0.86, (0, 0, 0), room.paint('#1b1b1f', 0.6), detail=2)

    with room.at(at):
        for x in (-1, 1):
            room.box(0.016, h, 0.012, (x * (w / 2 - 0.008), 0, 0.002), metal, detail=1.3)
        y = (h - 0.043 * sum(units for _, units, _ in devices)) / 2
        for k, (kind, units, tone) in enumerate(devices):
            tall, wide = 0.043 * units - 0.004, w - 0.036
            seed = round(at[0] * 1000) % 89 + k
            room.box(wide, tall, 0.018, (0, y, -0.0002), room.paint(tone, 0.45), detail=1.0)
            look = awake(
                room, ('device', kind, seed), lambda one=(kind, units, tone, seed): device_picture(*one), rough=0.42
            )
            room.sheet(wide, tall, (0, y, 0.0092), look, detail=2.4)
            turns = np.random.default_rng(seed + 7).uniform(-120, 120, 6)
            if kind == 'knobs':
                for i in range(6):
                    color = '#e2662f' if i % 3 == 0 else pale[kind]
                    dial(-0.14 + 0.0553 * i, y + tall * 0.56, 0.009, turns[i], color)
            elif kind == 'screen':
                for i in range(3):
                    dial(0.0365 + 0.045 * i, y + tall * 0.55, 0.011, turns[i], pale[kind])
            elif kind == 'meters':
                for i in range(2):
                    dial(0.1075 + 0.041 * i, y + tall * 0.62, 0.011, turns[i], pale[kind])
            y += 0.043 * units


def duck(room, at, turn):
    """It has been to every concert, and nobody remembers why."""
    yellow = room.paint('#ffcf33', 0.35, coat=0.6)
    with room.at(at, turn):
        body = [(0.001, 0), (0.017, 0.002), (0.025, 0.013), (0.021, 0.026), (0.001, 0.032)]
        room.lathe(body, (0, 0, 0), yellow, sides=9, detail=1.8)
        room.box(0.022, 0.01, 0.016, (0, 0.017, -0.024), yellow, tilt=-28, detail=1.6)
        room.ball(0.0155, (0, 0.042, 0.008), yellow, sides=8, detail=1.8)
        room.box(0.013, 0.005, 0.012, (0, 0.037, 0.026), room.paint('#f0762b', 0.4), detail=1.8)
        for x in (-0.0075, 0.0075):
            room.ball(0.0026, (x, 0.046, 0.0205), room.paint('#17171a', 0.2), sides=5, detail=1.8)


def desk(room):
    metal, black = alu(room), dark(room)
    with room.at(DESK, DESK_TURN):
        # Below: a case with two columns of devices. Its lid lies on it upside down and is the tray of the desk.
        for x in (-0.38, 0.38):
            for z in (-0.17, 0.17):
                castor(room, (x, 0, z), 0.06)
        with room.at((0, 0.094, 0)):
            h, d = 0.735, 0.5
            room.box(0.94, h, d - 0.05, (0, 0, -0.025), tolex(room, '#3b3c44', '#2c2d34'), detail=1.0)
            for y in (0, h - 0.028):
                room.box(0.94, 0.028, 0.052, (0, y, d / 2 - 0.026), metal, bevel=0.004, detail=1.3)
            for x in (-0.456, 0, 0.456):
                room.box(0.028, h - 0.056, 0.052, (x, 0.028, d / 2 - 0.026), metal, bevel=0.004, detail=1.3)
            for x in (-0.457, 0.457):
                for y in (0.014, h - 0.014):
                    for z in (d / 2 - 0.012, -d / 2 + 0.012):
                        room.ball(0.026, (x, y, z), metal, sides=10)
            night, slate, steel, red, cream = '#232429', '#33353d', '#5f636d', '#6a222c', '#948a74'
            # From below: what it is, how many units high, and its colour.
            left = (
                ('drawer', 3, night),
                ('vent', 1, slate),
                ('screen', 2, slate),
                ('lamps', 1, night),
                ('knobs', 2, red),
                ('vent', 1, night),
                ('meters', 3, steel),
                ('lamps', 1, slate),
                ('vent', 1, night),
            )
            right = (
                ('vent', 1, night),
                ('sliders', 2, slate),
                ('screen', 1, night),
                ('knobs', 1, steel),
                ('lamps', 1, night),
                ('drawer', 2, slate),
                ('vent', 1, night),
                ('sliders', 2, night),
                ('screen', 1, slate),
                ('knobs', 2, cream),
                ('lamps', 1, night),
            )
            rack(room, 0.425, h - 0.06, (-0.228, 0.03, d / 2 - 0.036), left)
            rack(room, 0.425, h - 0.06, (0.228, 0.03, d / 2 - 0.036), right)
            desk_back(room, h, d)
        with room.at((0, 0.832, 0)):
            room.box(0.97, 0.045, 0.585, (0, 0, 0), tolex(room, '#3b3c44', '#2c2d34'), detail=1.2)
            for z in (-1, 1):
                room.box(0.975, 0.02, 0.016, (0, 0.03, z * 0.289), metal, bevel=0.003, detail=1.5)
            for x in (-1, 1):
                room.box(0.016, 0.02, 0.56, (x * 0.481, 0.03, 0), metal, bevel=0.003, detail=1.5)
                for z in (-1, 1):
                    room.ball(0.024, (x * 0.473, 0.02, z * 0.281), metal, sides=10, detail=1.3)
        side = [(0.262, 0), (0.262, 0.028), (-0.2, 0.108), (-0.215, 0.15), (-0.25, 0.15), (-0.25, 0)]
        wedge(room, 0.915, side, (0, 0.878, 0), room.paint('#262830', 0.4), bevel=0.004, detail=1.4)
        for x in (-0.462, 0.462):
            wedge(
                room,
                0.014,
                [(z * 1.02, y * 1.05) for z, y in side],
                (x, 0.876, 0),
                room.wood('#9a6236', '#5e3519', along='z', scale=2, coat=0.5),
                bevel=0.002,
                detail=1.4,
            )
        slope = math.degrees(math.atan2(0.08, 0.462))
        with leaning(room, (0, 0.9065, 0.262), tilt=slope):
            controls(room)
        monitor(room, (0.235, 1.02, -0.19))
        duck(room, (-0.12, 1.028, -0.232), 14)
        # A lamp on a bent neck, so that whoever works here finds the right slider in the dark.
        neck = [
            (-0.4, 1.02, -0.225),
            (-0.4, 1.17, -0.235),
            (-0.36, 1.27, -0.18),
            (-0.28, 1.275, -0.08),
            (-0.235, 1.235, -0.03),
        ]
        room.tube(curve(neck, 4), 0.0055, black, sides=6, detail=1.5)
        with leaning(room, (-0.23, 1.23, -0.024), 42, 152):
            turned(room, [(0.011, -0.03), (0.017, -0.02), (0.02, 0.022)], (0, 0, 0), black, sides=12, detail=1.5)
            disc(room, 0.0185, (0, 0.018, 0), room.glow('#ffe2b0', 3), sides=12, detail=1.5)
        # Narrow enough to miss the boards in front, or the bake looks for its light there and finds only grain.
        room.spot((-0.22, 1.215, -0.015), (-0.16, 0.95, 0.08), 9, 84, '#ffd9a0', 0.02)
    # Where it gets its power, and where its word goes to the lamps overhead.
    cable(
        room,
        [
            (2.66, 0.5, -1.42),
            (2.76, 0.3, -1.5),
            (2.86, 0.012, -1.62),
            (3.15, 0.012, -1.9),
            (3.35, 0.012, -2.7),
            (3.5, 0.012, -3.5),
            (3.55, 0.3, -3.68),
        ],
        0.011,
        steps=5,
    )
    cable(
        room,
        [
            (2.61, 0.5, -1.4),
            (2.72, 0.3, -1.53),
            (2.82, 0.01, -1.7),
            (3.08, 0.01, -1.98),
            (3.27, 0.01, -2.7),
            (3.44, 0.01, -3.5),
        ],
        0.008,
        color='#8c4a2a',
        steps=5,
    )


def desk_back(room, h, d):
    """Its other side, for whoever looks out at the hall: a frame, slots for the air, and sockets with their cables."""
    metal, black = alu(room), dark(room)
    with room.at((0, 0, 0), 180):
        z = d / 2 + 0.001
        for y in (0, h - 0.026):
            room.box(0.94, 0.026, 0.012, (0, y, z), metal, detail=1.2)
        for x in (-0.457, 0.457):
            room.box(0.026, h - 0.052, 0.012, (x, 0.026, z), metal, detail=1.2)
        for x in (-0.3, 0.3):
            room.box(0.17, 0.1, 0.008, (x, 0.12, z), metal, detail=1.2)
            room.box(0.14, 0.074, 0.004, (x, 0.133, z + 0.003), black)
        for i in range(6):
            room.sheet(0.3, 0.014, (0.24, 0.33 + 0.034 * i, z), room.paint('#101013', 0.9))
        room.box(0.42, 0.2, 0.008, (-0.2, 0.42, z), room.surface('panel grey', '#70747d', 0.4, metal=0.5), detail=1.3)
        for i in range(8):
            for k in range(3):
                disc(
                    room,
                    0.013,
                    (-0.375 + 0.05 * i, 0.46 + 0.06 * k, z + 0.0062),
                    black if (i + k) % 5 else room.paint('#c9352b', 0.4),
                    sides=8,
                    tilt=90,
                )
        for i, color in ((1, '#2f9aa0'), (4, '#e2662f'), (6, '#d7d2c6')):
            u = -0.375 + 0.05 * i
            room.tube(
                [(u, 0.46, z), (u, 0.45, z + 0.06), (u + 0.02, 0.2, z + 0.07), (u - 0.03, -0.085, z + 0.09)],
                0.006,
                room.paint(color, 0.5),
                bend=0.05,
                sides=5,
            )


def controls(room):
    """The sliders, no two at one height, and rows of small lit keys. Here y is out of the desk, and z to its front."""
    wide = 0.885
    top = printed(room, 'panel', panel_picture, lying=True, rough=0.75)
    room.floor(
        [(-wide / 2, -0.462), (wide / 2, -0.462), (wide / 2, -0.006), (-wide / 2, -0.006)],
        (0, 0.0012, 0),
        top,
        detail=2.4,
    )
    spot = lambda u, v: (-wide / 2 + wide * u, 0.0014, -0.006 - 0.8512 * v)
    cap, line = room.paint('#e6e2d8', 0.4), room.paint('#17181c', 0.4)
    for i in range(14):
        x, y, z = spot(SLIDERS + i * 0.0346, 0.07 + 0.125 * (0.5 + 0.5 * math.sin(i * 0.62 + 0.4)))
        room.box(0.0155, 0.012, 0.027, (x, y, z), cap if i % 5 else room.paint('#e2662f', 0.4), detail=2)
        plate(room, 0.0155, 0.0025, (x, y + 0.0124, z), line, detail=2)
        for row, v in enumerate(KEYS):
            color = lit_key(i, row)
            if color:
                room.box(0.021, 0.006, 0.0165, spot(SLIDERS + i * 0.0346, v), room.glow(color, 1.3), detail=1.8)
    for i in range(3):
        color = ('#d62a1f', '#e6e2d8', '#e6e2d8')[i]
        room.box(
            0.024, 0.015, 0.034, spot(0.6 + i * 0.06, 0.08 + 0.04 * i), room.paint(color, 0.4), bevel=0.004, detail=2
        )
    for i in range(4):
        for v, look in ((0.09, chrome(room)), (0.17, room.paint('#17181c', 0.35))):
            room.cylinder(0.0145, 0.02, spot(0.79 + 0.047 * i, v), look, top=0.0125, sides=12, detail=1.8)
    for i in range(7):
        for k in range(4):
            if lit_pad(i, k):
                room.box(
                    0.035,
                    0.006,
                    0.0335,
                    spot(0.6 + 0.0555 * i, 0.285 + 0.057 * k),
                    room.glow(lit_pad(i, k), 1.2),
                    detail=1.6,
                )


def monitor(room, at):
    with leaning(room, at, tilt=-14):
        room.box(0.4, 0.255, 0.022, (0, 0.012, 0), dark(room), bevel=0.006, detail=1.6)
        room.sheet(0.374, 0.2285, (0, 0.025, 0.0118), printed(room, 'screen', screen_picture, glow=1.35), detail=2.4)
        room.box(0.08, 0.03, 0.05, (0, -0.014, -0.012), dark(room))
    x, y, z = at
    light = room.panel_light((x, y + 0.14, z + 0.05), (x, y - 0.1, z + 1), 3.2, 0.36, 0.2, '#8fb8ff')
    light.visible_camera = False


# --- what stands and lies about ---------------------------------------------------------------------------------------


def singer(room):
    """The microphone, with its cable wound round the stand as singers do."""
    x, z = 0.86, -1.2
    black, shine = dark(room), chrome(room)
    room.lathe(
        [(0.138, 0), (0.14, 0.008), (0.132, 0.018), (0.05, 0.03), (0.022, 0.045), (0, 0.045)],
        (x, 0, z),
        black,
        sides=32,
        detail=1.4,
    )
    room.cylinder(0.0125, 0.92, (x, 0.04, z), black, sides=10, detail=1.2)
    room.cylinder(0.018, 0.075, (x, 0.93, z), shine, sides=12, detail=1.4)
    room.cylinder(0.0085, 0.5, (x, 0.98, z), shine, sides=10, detail=1.3)
    with leaning(room, (x, 1.475, z), 180, 40):
        room.cylinder(0.0155, 0.05, (0, -0.02, 0), black, top=0.018, sides=12, detail=1.6)
        body = [(0.0105, -0.07), (0.0125, -0.065), (0.018, 0.075), (0.021, 0.085), (0.021, 0.095)]
        room.lathe(body, (0, 0, 0), room.surface('mic', '#4a4c53', 0.35, metal=0.5), sides=16, detail=1.9)

        def mesh(n):
            wire = n.add('ShaderNodeTexVoronoi', Scale=330)
            n.link(n.where(), wire, 'Vector')
            n.color(n.blend('#33353a', '#d5d8de', n.range(wire.outputs['Distance'], 0.25, 0.55)))

        room.ball(
            0.0285, (0, 0.113, 0), room.surface('mesh', '#aeb2ba', 0.35, metal=0.6, build=mesh), sides=18, detail=2
        )
        room.ring(0.0283, 0.0024, (0, 0.106, 0), shine, sides=20, thick=5, detail=1.8)
    wound = [(x + 0.02 * math.sin(a), 1.4 - 0.105 * a / 1.6, z + 0.02 * math.cos(a)) for a in np.linspace(0, 19, 34)]
    room.tube([(x, 1.41, z + 0.055), *wound], 0.0042, room.paint('#2b2b31', 0.5), sides=5, detail=1.2)
    lx, _, lz = wound[-1]
    cable(
        room,
        [
            (lx, 0.16, lz),
            (x + 0.1, 0.03, z + 0.08),
            (x + 0.24, 0.008, z - 0.02),
            (x + 0.3, 0.008, z - 0.4),
            (x + 0.12, 0.008, z - 0.75),
            (x + 0.32, 0.008, z - 1.05),
            (x + 0.75, 0.008, z - 1.3),
            (x + 1.05, 0.02, z - 1.6),
        ],
        0.0045,
        steps=5,
    )


def stage_box(room):
    """Where all the microphones are plugged in, beside the drums."""
    with room.at((1.98, 0, -2.78), -12):
        room.box(0.34, 0.11, 0.15, (0, 0.0, 0), dark(room), bevel=0.01, detail=1.5)
        for i in range(8):
            for k in range(2):
                room.cylinder(
                    0.0125,
                    0.006,
                    (-0.133 + 0.038 * i, 0.034 + 0.044 * k, 0.074),
                    chrome(room),
                    tilt=90,
                    sides=10,
                    detail=1.6,
                )
        for i, color in ((0, '#e2662f'), (2, '#2f9aa0'), (3, '#e0b23a'), (6, '#d7d2c6')):
            u = -0.133 + 0.038 * i
            room.tube(
                [
                    (u, 0.034, 0.076),
                    (u, 0.03, 0.12),
                    (u + 0.03, 0.008, 0.2),
                    (u + 0.16, 0.008, 0.24 + 0.02 * i),
                    (u + 0.5, 0.008, 0.18),
                ],
                0.005,
                room.paint(color, 0.5),
                bend=0.05,
                sides=5,
            )


def set_list(w=150, h=212):
    """What will be played tonight, in fat pen. Nobody but the band could read that hand."""
    p, dice = Print(w, h, '#a8a396'), np.random.default_rng(17)
    tall = h / w
    for line in range(8):
        y, x = tall - 0.2 - 0.148 * line, 0.1
        end = 0.1 + dice.uniform(0.42, 0.8)
        while x < end - 0.03:
            long = dice.uniform(0.12, 0.26)
            wave = 0.03 * np.sin(p.x * 84 + dice.uniform(0, 6)) * (0.6 + 0.4 * np.sin(p.x * 23 + line))
            p.lay((p.x > x) & (p.x < min(x + long, end)) & (np.abs(p.y - y - wave) < 0.019), '#17181f')
            x += long + 0.045
        if line == 4:
            p.lay((p.x > 0.07) & (p.x < end + 0.03) & (np.abs(p.y - y - (p.x - 0.4) * 0.05) < 0.012), '#b3271c')
    ring = np.hypot(p.x - 0.42, (p.y - tall + 0.2) * 3.4)
    p.lay(np.abs(ring - 0.36) < 0.018, '#b3271c')
    return p.done()


def small_things(room):
    # Crosses of tape: each says where somebody stands.
    for x, z, turn, color in (
        (0.0, 0.0, 6, '#ffd34d'),
        (-1.62, -1.55, 38, PINK),
        (0.6, -2.3, 12, '#ffd34d'),
        (1.62, -1.72, 50, '#58e0a0'),
        (-0.55, -1.42, 24, TEAL),
        (-2.0, -2.45, 5, '#ff7a3d'),
        (2.45, 0.7, 20, PINK),
        (-1.2, 1.3, 40, '#58e0a0'),
    ):
        for more in (0, 90):
            plate(
                room, 0.038, 0.26, (x, 0.0016 + more * 1e-5, z), room.paint(color, 0.55), turn=turn + more, detail=1.5
            )
    # The edge of the riser, and a line that says how far one may go.
    for i in range(6):
        plate(room, 0.05, 0.3, (-0.18, 0.0015, -4.8 + 0.36 * i), room.paint('#d9d5c8', 0.6), detail=1)
    for i in range(16):
        plate(room, 0.34, 0.045, (-3.3 + 0.44 * i, 0.0015, 3.12), room.paint('#e8c33c', 0.6), detail=0.8)
    # The set list, held by two strips.
    with room.at((0.62, 0, -1.62), -14):
        plate(room, 0.21, 0.297, (0, 0.0022, 0), printed(room, 'set list', set_list, lying=True, rough=0.8), detail=2)
        for z in (-0.14, 0.14):
            plate(room, 0.1, 0.028, (0, 0.0032, z), room.paint('#8b8d92', 0.5), turn=3, detail=1.5)
    bottle(room, (0.02, 0, -2.86))
    bottle(room, (-0.21, 0, -2.97))
    bottle(room, (1.72, DECK, -3.2))
    bottle(room, (-1.285, 1.017, -3.45), '#f0a040')
    stage_box(room)
    # Loudspeakers for the band, along the front edge.
    for x, turn in ((-1.9, 172), (0.0, 180), (1.9, 188)):
        with room.at((x, 0, 3.42), turn):
            floor_speaker(room)
    with room.at((-3.75, 0, -1.75), 62):
        floor_speaker(room)
    # The long cable of the band runs along the riser, held down every metre.
    run = [(-0.32, 0.01, -2.95), (0.3, 0.01, -2.84), (1.1, 0.01, -2.88), (1.75, 0.01, -2.84), (1.9, 0.04, -2.86)]
    cable(room, run, 0.009)
    cable(room, [(p[0] + 0.1, p[1], p[2] + 0.035) for p in run[:-1]], 0.006, color='#8c4a2a')
    tape(room, 0.42, -2.83, 88, 0.05, 0.17, '#8b8d92')
    tape(room, 1.42, -2.84, 92, 0.05, 0.17, '#8b8d92')
    with leaning(room, (-3.18, 0.012, -2.62), tilt=-90):
        coil(room, (0, 0.18, 0), 0.17, 3.0, '#d98324', 4, 0.0075)


def bottle(room, at, color='#7fb9d6'):
    clear = room.surface(('bottle', color), color, 0.12, coat=1)
    shape = [(0.03, 0), (0.033, 0.006), (0.033, 0.13), (0.03, 0.16), (0.0135, 0.19), (0.0135, 0.2), (0, 0.2)]
    room.lathe(shape, at, clear, sides=16, detail=1.5)
    x, y, z = at
    room.cylinder(0.0155, 0.02, (x, y + 0.197, z), room.paint('#e9e6dd', 0.4), sides=12, detail=1.5)
    turned(room, [(0.0336, 0.06), (0.0336, 0.115)], at, room.paint('#e9e6dd', 0.6), sides=16, detail=1.5)


def floor_speaker(room):
    """A loudspeaker that lies on the floor and looks up at the band."""
    side = [(-0.2, 0), (0.22, 0), (0.22, 0.05), (0.0, 0.34), (-0.2, 0.34)]
    body = tolex(room, '#34343a', '#25252a')
    wedge(room, 0.56, side, (0, 0, 0), body, bevel=0.012)
    lean = math.degrees(math.atan2(0.22, 0.29))
    with leaning(room, (0, 0.062, 0.2145), tilt=-lean):
        room.sheet(
            0.51,
            0.335,
            (0, 0, 0.004),
            weave(room, 'steel', '#3a3b41', '#6d7078', None, [(-0.1, 0.17)], 0.13),
            detail=1.2,
        )
    for x in (-0.283, 0.283):
        room.box(0.006, 0.05, 0.13, (x, 0.2, -0.08), dark(room))


def work_light(room):
    """Two lamps on a tripod, left on by whoever swept the stage."""
    x, z = -3.62, 2.86
    yellow, black = room.paint('#e0a526', 0.4, coat=0.4), dark(room)
    room.cylinder(0.02, 1.3, (x, 0.2, z), black, sides=10)
    room.cylinder(0.014, 1.5, (x, 1.35, z), alu(room), sides=8)
    for a in (60, 180, 300):
        with room.at((x, 0, z), a):
            room.tube([(0, 0.9, 0.02), (0, 0.02, 0.44)], 0.014, black, sides=6)
            room.tube([(0, 0.24, 0.02), (0, 0.42, 0.25)], 0.009, black, sides=5)
    with room.at((x, 2.86, z), 128):
        room.box(0.86, 0.035, 0.035, (0, 0, 0), yellow)
        for side in (-1, 1):
            with leaning(room, (side * 0.27, 0.07, 0.03), side * 6, 14):
                room.box(0.36, 0.27, 0.09, (0, -0.02, 0), yellow, bevel=0.018, detail=1.2)
                room.box(0.33, 0.24, 0.012, (0, -0.005, 0.046), black)
                with room.layer('work'):
                    room.sheet(0.3, 0.21, (0, 0.01, 0.053), room.glow('#ffe3b8', 4.5, off='#8c8778'), detail=1.2)
                for i in range(5):
                    room.box(0.006, 0.24, 0.008, (-0.13 + 0.065 * i, -0.005, 0.062), black)
                for i in range(6):
                    room.box(0.3, 0.012, 0.05, (0, 0.0 + 0.04 * i, -0.065), yellow)
    cable(
        room,
        [
            (x, 2.8, z - 0.03),
            (x - 0.05, 1.6, z + 0.03),
            (x + 0.03, 0.5, z + 0.05),
            (x - 0.2, 0.012, z + 0.15),
            (x - 1.4, 0.012, z - 0.4),
        ],
        0.007,
        color='#d98324',
    )


# --- light ------------------------------------------------------------------------------------------------------------


def battens(room):
    """Strips on the floor that throw their light up the curtain: pink on the left, violet, and teal on the right."""
    black = dark(room)
    colors = (
        '#ff4fa0', '#ff4fa0', '#f552c0', '#c05af0', '#8a62ff', '#5a86ff', '#46b4f4', '#3fd6e2', '#3fd6e2', '#3fd6e2'
    )
    show = (
        '#7a3cff', '#5a48ff', '#a040ff', '#ff3fb4', '#ff6a5a', '#ff9a3a', '#ff5a9a', '#8a4cff', '#4a6cff', '#38b8ff'
    )
    for i, color in enumerate(colors):
        x = -6.6 + 1.24 * i
        if GAP[0] - 0.4 < x < GAP[1] + 0.3:
            continue
        with room.at((x, 0, -5.24)):
            room.box(1.06, 0.085, 0.085, (0, 0, 0), black)
            with leaning(room, (0, 0.0885, 0), tilt=-12):
                for k in range(6):
                    disc(room, 0.032, (-0.425 + 0.17 * k, 0.001, 0), room.glow(color, 1.6), sides=7, detail=1.1)
        for name, tint, watts in ((None, color, 62), ('lights', show[i], 54 if abs(x) > 1.6 else 32)):
            lit_by, room.lit_by = room.lit_by, name
            if name:
                room.layers.setdefault(name, None)
            strip = room.panel_light((x, 0.11, -5.22), (x, 2.6, -5.78), watts, 1.1, 0.05, tint)
            strip.data.spread = math.radians(118)
            strip.visible_camera = False
            room.lit_by = lit_by


def feet(room):
    """More of them at the feet of the drapes in the wings. They sleep until the show begins."""
    for i, (x, z, w) in enumerate(LEGS):
        for side, color in ((-1, ('#3f6bff', '#38b8ff', '#8a4cff')[i]), (1, ('#7a3cff', '#d04dff', '#ff4fa0')[i])):
            ahead = 0.3 if i == 0 and side < 0 else 0.44
            with room.at((side * x, 0, z), -18 * side):
                room.box(1.06, 0.085, 0.085, (0, 0, ahead), dark(room))
                with room.layer('lights'):
                    with leaning(room, (0, 0.0885, ahead), tilt=-12):
                        for k in range(6):
                            disc(room, 0.032, (-0.425 + 0.17 * k, 0.001, 0), room.glow(color, 1.6), sides=7)
                    strip = room.panel_light((0, 0.11, ahead - 0.02), (0, 2.6, -0.06), 46, w * 0.7, 0.05, color)
                    strip.data.spread = math.radians(118)
                    strip.visible_camera = False


def lighting(room):
    battens(room)
    feet(room)
    for at, to, color in STILL:
        room.spot(at, to, 2600, 18, color, 0.05)
    # From behind and above, wide: this is what gives every shape its coloured edge.
    for side, color in ((-1, PINK), (1, TEAL)):
        room.spot((side * 3.05, 3.7, -4.4), (side * -0.2, 0.7, -2.0), 900, 105, color, 0.12)
        room.spot((side * 3.4, 3.4, 0.6), (side * 0.6, 0.6, -3.4), 150, 90, color, 0.4)
        # And one from the middle of the back, for the sides that are turned to the visitor.
        room.spot((side * -0.25, 3.45, -5.2), (side * 3.4, 0.6, -2.3), 420, 74, color, 0.12)
    # The lamps in the wings light the other side of the stage, and one lies behind the drapes and lights the wall.
    for side, color in ((-1, '#b55cff'), (1, '#4f9cff')):
        room.spot((side * 4.5, 2.0, 0.25), (side * -4, 1.6, -0.9), 420, 100, color, 0.25)
        wall = room.panel_light((side * 8.1, 0.3, -0.6), (side * 8.9, 4, -0.6), 160, 7, 0.3, color)
        wall.visible_camera = False
    room.spot((-5.9, 2.5, -1.9), (-7.0, 0.9, -2.62), 60, 80, '#ffb3d0', 0.15)
    # What the haze throws back, from all over: enough to see by.
    sky = room.panel_light((0, 7.2, -1.5), (0, 0, -1.5), 260, 11, 9, '#8f86d8')
    front = room.panel_light((0, 5.4, 8.5), (0, 0.5, -3), 160, 9, 3, '#8a86c0')
    warm = room.panel_light((0, 7.0, 9.0), (0, 0, 10), 1050, 13, 6, '#d88a62')
    for light in (sky, front, warm):
        light.visible_camera = False
    with room.layer('work'):
        room.spot((-3.36, 2.94, 2.68), (0.3, 0.5, -2.4), 1500, 118, '#ffcf96', 0.16)
        bounce = room.panel_light((-1.5, 0.05, 0.8), (-0.8, 3, -1.5), 60, 4, 4, '#ffb878')
        bounce.visible_camera = False
    with room.layer('lights'):
        # Little of it falls on the boards, because there the app draws the pools of the lamps that turn.
        colors = (VIOLET, GOLD, '#ff4fa0', '#4fb8ff', GOLD, VIOLET)
        for (x, y, z), color in zip(LAMPS, colors):
            room.spot((x, y - 0.25, z), (x * 0.62, 0, -1.7 + 0.25 * math.cos(x * 3)), 75, 62, color, 0.1)
        for (x, y, z), color in zip(FLOOR_LAMPS, (VIOLET, '#4fb8ff', '#ff4fa0', GOLD)):
            room.spot((x, y + 0.2, z), (x * 0.7, 3.4, z + 1.6), 200, 60, color, 0.1)
        for side, color in ((-1, VIOLET), (1, BLUE)):
            room.spot((side * 3.2, 4.4, -4.6), (side * -0.3, 0.8, -1.6), 250, 110, color, 0.15)
        # From the front of the house, low: it takes the band and leaves the floor in peace.
        for side, color in ((-1, '#ff5a8c'), (1, '#ffa54a')):
            room.spot((side * 2.6, 2.6, 4.6), (side * 1.4, 1.5, -3.8), 560, 36, color, 0.3)
        room.spot((-2.2, 4.3, 2.4), (2.5, 0.6, 9.5), 900, 60, VIOLET, 0.2)
        room.spot((2.2, 4.3, 2.4), (-2.5, 0.6, 9.5), 900, 60, '#ff4fa0', 0.2)
        haze = room.panel_light((0, 7.0, -1.5), (0, 0, -1.5), 85, 11, 9, '#7d62ff')
        haze.visible_camera = False
    with room.layer('sparks'):
        for x, y, z in SPARKS:
            for up, watts in ((0.35, 7), (0.8, 13), (1.4, 44), (2.1, 60), (2.75, 48)):
                room.lamp(
                    (x, y + up, z),
                    watts,
                    ('#ffbe62', '#ffb452', '#ffaa46', '#ffa03c', '#ff9432')[int(up / 0.65)],
                    0.09 + up * 0.05,
                )


# --- build ------------------------------------------------------------------------------------------------------------


def hushed(room):
    """Hundreds of little lights glow for the eye alone, with real lamps beside them that light the room, and the air
    shines faintly on every surface there is. With all of that to choose from, the bake would pick the lamps too
    seldom and be all grain, so it looks for the lamps only. As each kind of little light is one colour all over, one
    dot of the texture does for it.
    """
    bpy.context.scene.cycles.sampling_pattern = 'TABULATED_SOBOL'
    for key, mat in room.materials.items():
        mat.cycles.emission_sampling = 'NONE'
        if key[0] == 'glow' and key[3] == '#000000':
            mat['plain'] = True


def build(room):
    room.eye, room.target = (0, 1.6, 2.9), (0, 1.5, 0)
    room.inside = (-3.4, -2.6, 3.4, 3.1)
    room.headroom = 1.7
    stage_floor(room)
    curtains(room)
    walls(room)
    backstage(room)
    hall(room)
    frame(room)
    lamps(room)
    wings(room)
    mirror_ball(room)
    dish(room, (-1.22, 2.55, -4.95), 11)
    dish(room, (1.24, 2.62, -5.05), -10)
    riser(room)
    drums(room)
    amplifiers(room)
    guitar(room, (-1.8, -2.98), 14, '#e58a2e', '#5b1d14', '#efe6cf')
    guitar(room, (-2.98, -3.12), 26, '#e9e0c8', '#d5c7a4', '#7a2230', neck_long=0.8, four=True, tilt=-15)
    pedals(room, (-1.42, -2.86), 6)
    cases(room)
    smoke_machines(room)
    smoke_switch(room)
    spark_machines(room)
    button_box(room)
    desk(room)
    singer(room)
    work_light(room)
    small_things(room)
    lighting(room)
    room.haze('#4a4378', 7, 22, 0.55, 0.09)
    hushed(room)
