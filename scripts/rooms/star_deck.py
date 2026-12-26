"""Oscar's star deck: the round lounge of a starship at night, all window to the front and all walnut to the back.

Places are given by their angle about the middle of the room, where the host stands: 0 is straight ahead, to the window,
and 90 is the visitor's right. What is outside, the shield, and the ship drawn in light over the table are drawn by the
app, in `shows/StarDeck.tsx`. The numbers below are where it draws them, so one changes only together with the other.

It is baked with `--samples 256 --quality 69`: then all its files together stay below 4 MB.
"""

import math
from contextlib import contextmanager
from types import SimpleNamespace

import bpy
import numpy as np
from mathutils import Matrix, Vector, noise

from kit import AXES, Nodes, linear, place

cos = lambda a: math.cos(math.radians(a))
sin = lambda a: math.sin(math.radians(a))

# The room is round. The window goes from one of these angles to the other, with 0 straight ahead (-Z), in PANES equal
# parts, so that the middle one has no post in it.
R, HIGH = 4.6, 4.4
SPAN, PANES = 78, 7
SILL, LINTEL = 0.5, 4.1
# The table with the ship: its middle, and the height of its top.
TABLE, TOP, TABLE_R = (-1.62, -1.72), 0.82, 0.46

# How far out the window stands.
OUTER = 5.02
# The ring lamp: how large it is, and how high it hangs.
RING, RING_Y = 2.2, 3.42
# The ribs stand between the panes, and go on round the back with a wider space for the door.
STEP = 2 * SPAN / PANES
POSTS = [-SPAN + k * STEP for k in range(PANES + 1)]
DOOR = (165, 195)
BACK = [SPAN + (165 - SPAN) * k / 4 for k in range(5)] + [195 + (165 - SPAN) * k / 4 for k in range(5)]
RIBS = [*POSTS, *BACK[1:-1]]

HELM, HELM_TURN = (1.53, -1.97), -25.6
# Where the hand goes to push the lever, and to raise the shield.
LEVER, TOUCH = (1.36, 1.07, -1.72), (-1.24, 0.96, -1.86)
SOFA, SOFA_TURN = (-3.54, 0.3), 72.8
TREE, BED = (3.1, 0.35), 0.45


def spot(angle, r, y=0):
    return (r * sin(angle), y, -r * cos(angle))


# --- shapes ---------------------------------------------------------------------------------------------------------


def spread(a, b, n):
    return [a + (b - a) * i / n for i in range(n + 1)]


def lengths(start, end, joint=15):
    """An arc in lengths, each laid out on the texture by itself: a whole ring would take as much of it as the disc it
    goes round."""
    count = max(1, round((end - start) / joint))
    ends = spread(start, end, count)
    return list(zip(ends, ends[1:]))


def sweep(room, outline, start, end, mat, step=4, smooth=35, joint=15, solid=True, **how):
    """The same outline, (distance from the middle, height), all along an arc round the room. When it is not `solid`,
    only what lies between its first point and its last, without the side that nobody would see."""
    points, faces, n = [], [], len(outline)
    for a, b in lengths(start, end, joint):
        count, first = max(1, math.ceil((b - a) / step - 1e-6)), len(points)
        for t in spread(a, b, count):
            points += [spot(t, r, y) for r, y in outline]
        for i in range(first, first + count * n, n):
            sides = range(n if solid else n - 1)
            faces += [(i + k, i + (k + 1) % n, i + n + (k + 1) % n, i + n + k) for k in sides]
    if solid and end - start < 359:
        faces += [tuple(range(n - 1, -1, -1)), tuple(range(len(points) - n, len(points)))]
    mesh = room.mesh(points, faces)
    # Which way round the outline goes tells its inside from its outside, also when it is open.
    if sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(outline, [*outline[1:], outline[0]])) < 0:
        mesh.flip_normals()
    return room.add(mesh, (0, 0, 0), mat, smooth=smooth, **how)


def rail(room, r, y, thick, start, end, mat, seen=(75, 285), **how):
    """As much of a round bar as shows, all along an arc: `seen` goes from over it, 90, past the side toward the middle
    of the room, 180, to under it, 270."""
    line = [(r + thick * cos(a), y + thick * sin(a)) for a in spread(*seen, round((seen[1] - seen[0]) / 45))]
    how = {'smooth': 60, 'joint': STEP / 4, 'step': STEP / 4, **how}
    return sweep(room, line, start, end, mat, solid=False, **how)


def bead(room, lines, r, mat, sides=5, **how):
    """Round bars along lists of (point, the way that is out there), all one part.

    Each list is laid out on the texture by itself, so none should go round a corner: a whole hoop takes as much of the
    texture as the disc in it.
    """
    points, faces = [], []
    for line in lines:
        first = len(points)
        for i, (here, out) in enumerate(line):
            along = (line[min(i + 1, len(line) - 1)][0] - line[max(i - 1, 0)][0]).normalized()
            out = (out - along * out.dot(along)).normalized()
            side = along.cross(out)
            points += [here + r * (cos(360 * k / sides) * out + sin(360 * k / sides) * side) for k in range(sides)]
        for i in range(first, len(points) - sides, sides):
            faces += [(i + k, i + (k + 1) % sides, i + sides + (k + 1) % sides, i + sides + k) for k in range(sides)]
    mesh = room.mesh(points, faces)
    here, out = lines[0][0]
    face = mesh.polygons[0]
    if (face.center - (lines[0][0][0] + lines[0][1][0]) / 2).dot(face.normal) < 0:
        mesh.flip_normals()
    return room.add(mesh, (0, 0, 0), mat, smooth=60, **how)


def hoop(room, R, r, at, mat, sides=40, thick=5, tilt=0, turn=0, **how):
    """A ring lying flat, or standing with `tilt=90`, in lengths."""
    each = max(2, round(sides / 12))
    turns = spread(0, 360, sides)
    way = lambda a: Vector((sin(a), 0, cos(a)))
    lines = [[(R * way(a), way(a)) for a in turns[i : i + each + 1]] for i in range(0, sides, each)]
    with leaning(room, at, turn, tilt):
        return bead(room, lines, r, mat, sides=thick, **how)


def skin(room, place, us, vs, mat, toward=(0, 1.5, 0), smooth=60, **how):
    """One side of something curved, through `place(u, v)`, seen from `toward`."""
    n = len(vs)
    points = [place(u, v) for u in us for v in vs]
    faces = [
        (i * n + k, i * n + k + 1, (i + 1) * n + k + 1, (i + 1) * n + k)
        for i in range(len(us) - 1)
        for k in range(n - 1)
    ]
    mesh = room.mesh(points, faces)
    if sum((Vector(toward) - face.center).dot(face.normal) * face.area for face in mesh.polygons) < 0:
        mesh.flip_normals()
    return room.add(mesh, (0, 0, 0), mat, smooth=smooth, **how)


def loft(room, rings, mat, at=(0, 0, 0), smooth=40, caps=True, **how):
    """A closed skin over outlines that follow one another, each with as many points."""
    n = len(rings[0])
    points = [point for ring in rings for point in ring]
    faces = [
        (k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i)
        for k in range(len(rings) - 1)
        for i in range(n)
    ]
    if caps:
        faces += [tuple(range(n - 1, -1, -1)), tuple(range((len(rings) - 1) * n, len(rings) * n))]
    return room.add(room.outward(room.mesh(points, faces)), at, mat, smooth=smooth, **how)


def turned(room, profile, at, mat, sides=32, smooth=40, **how):
    """A round surface, open at its ends. A profile on its way up shows its outside, on its way down its inside."""
    turns = [360 * i / sides for i in range(sides)]
    points = [(r * sin(a), y, r * cos(a)) for r, y in profile for a in turns]
    faces = [
        (k * sides + i, k * sides + (i + 1) % sides, (k + 1) * sides + (i + 1) % sides, (k + 1) * sides + i)
        for k in range(len(profile) - 1)
        for i in range(sides)
    ]
    return room.add(room.mesh(points, faces), at, mat, smooth=smooth, **how)


def disc(room, r, at, mat, sides=32, **how):
    """A flat round face, looking up."""
    return room.floor([(r * sin(360 * i / sides), r * cos(360 * i / sides)) for i in range(sides)], at, mat, **how)


def oval(rx, rz, y, sides=28, power=2.0):
    """A level outline: an ellipse, or with a higher `power` something nearer to a box with round corners."""
    points = []
    for i in range(sides):
        a = 360 * i / sides
        u, v = sin(a), cos(a)
        points.append((
            rx * math.copysign(abs(u) ** (2 / power), u), y, rz * math.copysign(abs(v) ** (2 / power), v),
        ))
    return points


def curve(points, steps=6):
    """A smooth line through points."""
    p = [np.array(q, float) for q in points]
    p = [2 * p[0] - p[1], *p, 2 * p[-1] - p[-2]]
    line = []
    for a, b, c, d in zip(p, p[1:], p[2:], p[3:]):
        for t in np.arange(steps) / steps:
            line.append(
                b + (c - a) * t / 2 + (2 * a - 5 * b + 4 * c - d) * t * t / 2 + (3 * b - a - 3 * c + d) * t**3 / 2
            )
    return [Vector(q) for q in (*line, p[-2])]


def limb(room, path, thick, mat, sides=7, **how):
    """A round bar whose thickness changes along it, from a list of points and one of radii: a branch, a lever."""
    rings, normal = [], None
    for i, here in enumerate(path):
        along = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
        normal = along.orthogonal() if normal is None else normal - along * normal.dot(along)
        normal.normalize()
        side = along.cross(normal)
        rings.append([here + thick[i] * (cos(a) * normal + sin(a) * side) for a in spread(0, 360, sides)[:-1]])
    return loft(room, rings, mat, smooth=60, **how)


def sewn(room, mat, key, build):
    """The same cloth with something sewn into it. `build` is given a Nodes helper and says how far each spot stands
    out, in metres, and how much of its colour it keeps."""
    key = ('sewn', mat.name, key)
    if key not in room.materials:
        own = room.materials[key] = mat.copy()
        n = Nodes(own.node_tree, own.node_tree.nodes['Principled BSDF'])
        high, share = build(n)
        if high is not None:
            bump = n.add('ShaderNodeBump', Strength=1, Distance=1)
            n.link(high, bump, 'Height')
            n.link(bump.outputs[0], n.shader, 'Normal')
        n.color(n.scale(n.shader.inputs['Base Color'].links[0].from_socket, share))
    return room.materials[key]


def folds(n, pick):
    """What the cloth of a cushion does over its stuffing: creases run in from the corners, and the seam puckers."""
    y, x = (np.mgrid[0:160, 0:160] + 0.5) / 80 - 1
    high = np.zeros_like(x)
    for corner in (45, 135, 225, 315):
        east, north = x - 1.24 * cos(corner), y - 1.24 * sin(corner)
        for side in (-1, 1):
            way = corner + 180 + side * pick.uniform(6, 24)
            long, deep = pick.uniform(0.6, 1.2), pick.uniform(0.002, 0.008)
            along = east * cos(way) + north * sin(way)
            aside = north * cos(way) - east * sin(way) + pick.uniform(-0.25, 0.25) * along * abs(along)
            wide = 0.03 + 0.10 * np.clip(along / long, 0, 1)
            share = np.clip(along / 0.16, 0, 1) * np.clip(1 - along / long, 0, 1) ** 1.3
            # A furrow, and the cloth pushed up beside it.
            high += deep * share * (0.6 * np.exp(-((aside / wide - side * 1.5) ** 2)) - np.exp(-((aside / wide) ** 2)))
    for out, run in ((x, y), (-x, y), (y, x), (-y, x)):
        ripple = np.sin(run * pick.uniform(13, 18) + 2 * np.sin(4 * run + pick.uniform(0, 6)))
        high += 0.0013 * ripple * np.exp((out - 1) / 0.12)
    image = bpy.data.images.new('folds', *high.shape, alpha=False, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    # Beside the height, how much of its colour the cloth keeps: less at the bottom of a fold.
    dots = np.ones((*high.shape, 4), np.float32)
    dots[..., 0], dots[..., 1] = high, 1 + 45 * np.minimum(high, 0)
    image.pixels.foreach_set(dots.ravel())
    image.update()
    picture = n.add('ShaderNodeTexImage', image=image, extension='EXTEND', interpolation='Cubic')
    n.link(n.where('Generated'), picture, 'Vector')
    apart = n.add('ShaderNodeSeparateColor')
    n.link(picture.outputs['Color'], apart, 0)
    return apart.outputs['Red'], apart.outputs['Green']


def cushion(room, w, h, thick, at, mat, dent=0.0, rest=None, **how):
    """A square bag full of down, with a cord in its seam: round at its corners, drawn in a little at its sides, and
    fullest below its middle. `dent` is how far somebody's back has pressed its upper edge down. `at` is the middle of
    its lower edge. With `rest`, a height in the room, it is pressed flat where it would sink lower."""
    here = room.frame @ Vector(at)
    # Each has folds and a shape of its own, by where it lies.
    key = round(1000 * abs(here.x) + 7000 * abs(here.z))
    pick = np.random.default_rng(key)
    uneven = lambda *q: noise.noise(Vector(q) + 10 * here)
    half = (0.3, 0.58, 0.80, 0.925, 1)
    line = [-t for t in reversed(half)] + [0, *half]
    n, m, bend, lean = len(line) - 1, len(line), 0.17, pick.uniform(-0.3, 0.3)

    def put(u, v, side):
        far = max(abs(u), abs(v), 1e-9)
        a, b = abs(u) / far, abs(v) / far
        if min(a, b) > 1 - bend:
            turn = 45 * (min(a, b) - 1 + bend) / bend
            long, short = 1 - bend + bend * cos(turn), 1 - bend + bend * sin(turn)
            a, b = (long, short) if a > b else (short, long)
        x, y = math.copysign(a * far, u), math.copysign(b * far, v)
        x *= 1 - 0.05 * (1 - v * v) + 0.03 * far * far * uneven(1.5 * u, 1.5 * v, 0)
        y *= 1 - (0.05 if v > 0 else 0.01) * (1 - u * u) + 0.03 * far * far * uneven(1.5 * u, 1.5 * v, 5)
        y -= 2 * dent * math.exp(-(((u - lean) / 0.65) ** 2)) * max(0, v) ** 2
        full = max(0, (1 - u * u) * (1 - v * v)) ** 0.56 * (1.02 - 0.2 * v + 0.16 * uneven(1.2 * u, 1.2 * v, side * 9))
        if side > 0:
            full *= 1 - (0.10 + 3 * dent) * math.exp(-(((u - lean) / 0.5) ** 2) - ((v - 0.45) / 0.5) ** 2)
        point = Vector(at) + Vector((w / 2 * x, h / 2 * (1 + y), side * thick / 2 * full))
        if rest is not None:
            point = room.frame @ point
            point.y = max(point.y, rest)
            point = room.frame.inverted() @ point
        return point

    points, faces = [], []
    for side in (1, -1):
        first = len(points)
        points += [put(u, v, side) for v in line for u in line]
        for j in range(n):
            for i in range(n):
                k = first + j * m + i
                # Cut along the diagonal that runs outward, so that the corners stay round.
                a, b, c, d = k, k + 1, k + m + 1, k + m
                faces += [(a, b, c), (a, c, d)] if (i < n / 2) == (j < n / 2) else [(a, b, d), (b, c, d)]
    mesh = room.mesh(points, faces)
    room.weld(mesh)
    room.add(room.outward(mesh), (0, 0, 0), sewn(room, mat, key, lambda n: folds(n, pick)), smooth=85, **how)

    # The cord goes once round, from the lower left, in lengths of which none turns a whole corner: what shows of it.
    edge = [(i, 0) for i in range(n)] + [(n, i) for i in range(n)]
    edge += [(n - i, n - j) for i, j in edge]
    seam = []
    for k, (i, j) in enumerate(edge):
        (a, b), (c, d) = edge[k - 1], edge[(k + 1) % len(edge)]
        along, on = points[d * m + c] - points[b * m + a], points[j * m + i]
        inner = min(max(j, 1), n - 1) * m + min(max(i, 1), n - 1)
        front, back = (on + 0.0048 * (points[inner + other] - on).normalized() for other in (0, m * m))
        seam.append((front, on + 0.0054 * Vector((along.y, -along.x, 0)).normalized(), back))
    seam += seam
    stops = [side * n + i for side in range(4) for i in (2, n - 2)] + [4 * n + 2]
    points, faces = [], []
    for first, last in zip(stops, stops[1:]):
        k = len(points)
        points += [point for three in seam[first : last + 1] for point in three]
        for i in range(k, len(points) - 3, 3):
            faces += [(i, i + 3, i + 4, i + 1), (i + 1, i + 4, i + 5, i + 2)]
    darker = sewn(room, mat, 'cord', lambda n: (None, n.rgb((0.75, 0.75, 0.75))))
    room.add(room.mesh(points, faces), (0, 0, 0), darker, smooth=80, **how)


@contextmanager
def leaning(room, at, turn=0, tilt=0, roll=0):
    """Places what is inside it relative to a spot that is tipped: a desk's top, a book against another."""
    outer = room.frame
    room.frame = outer @ place(at, turn, tilt, roll)
    yield
    room.frame = outer


@contextmanager
def finely(room, times):
    """Gives all that is made inside it more of the texture, or less."""
    first = len(room.parts)
    yield
    for part in room.parts[first:]:
        part['detail'] *= times


def sharpen(room):
    """Gives thin parts more of the texture: a bar that is narrower than a dot of it would take on any colour."""
    low, high = Vector((-3.0, 0.7, -3.2)), Vector((3.0, 1.75, 3.0))
    for part in room.parts:
        faces = [
            (f, max((part.data.vertices[a].co - part.data.vertices[b].co).length for a, b in f.edge_keys))
            for f in part.data.polygons
        ]
        # How wide it is, going by its longer sides. The sides of a round part are laid out two or three together.
        widths = sorted((f.area / long * (1.6 if f.use_smooth else 1), f.area) for f, long in faces if long > 0)
        half, wide = 0.35 * sum(area for _, area in widths), widths[-1][0]
        for width, area in widths:
            half -= area
            if half <= 0:
                wide = width
                break
        here = AXES.inverted() @ part.matrix_world @ (sum((Vector(c) for c in part.bound_box), Vector()) / 8)
        eye = Vector(min(max(v, a), b) for v, a, b in zip(here, low, high))
        near = min(5, max(1.1, (here - eye).length + 0.3))
        part['detail'] = max(part['detail'], min(4, 0.010 * near / max(wide, 1e-4)))


# --- surfaces -------------------------------------------------------------------------------------------------------


def grain(room, key, light, dark, stretch, rough=0.42, coat=0.15, fixed=False):
    """Wood. `fixed` grain runs on from one part to the next, for the walls: x and z in the room, and y up."""

    def build(n):
        x, y, z = stretch
        if fixed:
            here, stretched = n.add('ShaderNodeNewGeometry').outputs['Position'], (x, z, y)
        else:
            here, stretched = n.where(), stretch
        scaled = n.add('ShaderNodeVectorMath', operation='MULTIPLY')
        n.link(here, scaled, 0)
        scaled.inputs[1].default_value = stretched
        figure = n.add('ShaderNodeTexNoise', Scale=2.2, Detail=6, Roughness=0.65, Distortion=0.7)
        n.link(scaled.outputs[0], figure, 'Vector')
        n.color(n.blend(dark, light, n.range(figure.outputs[0], 0.34, 0.66)))
        n.shader.inputs['Coat Weight'].default_value = coat
        n.shader.inputs['Coat Roughness'].default_value = 0.2

    return room.nodes(key, build, light, rough)


def velvet(room, color, deep):
    """Cloth that is paler where it is seen aslant."""

    def build(n):
        edge = n.add('ShaderNodeLayerWeight', Blend=0.42)
        cloud = n.add('ShaderNodeTexNoise', Scale=5, Detail=5, Roughness=0.6)
        n.link(n.where(), cloud, 'Vector')
        pile = n.blend(deep, color, n.range(cloud.outputs[0], 0.25, 0.65))
        n.color(n.scale(pile, n.range(edge.outputs['Facing'], 0, 1, 0.85, 1.5)))

    return room.nodes(('velvet', color), build, rough=0.9)


# Where the rings of brass lie in the floor.
RINGS = (1.44, 2.36, 3.28, 3.56)


def deck(room):
    """Polished stone in slabs, each with its own tone and veins, and brass let in between them.

    The brass runs from the rug to the foot of every rib, and in rings round the middle.
    """

    def build(n):
        times, plus = lambda a, b: n.math('MULTIPLY', a, b), lambda a, b: n.math('ADD', a, b)
        size = lambda a: n.math('ABSOLUTE', a)
        apart = n.add('ShaderNodeSeparateXYZ')
        n.link(n.where(), apart, 0)
        x, z = apart.outputs['X'], apart.outputs['Z']
        away = n.math('SQRT', plus(times(x, x), times(z, z)))
        angle = n.math('ARCTAN2', x, times(z, -1))

        ring, sector, brass = 0, 0, 0
        for r in RINGS:
            ring = plus(n.math('GREATER_THAN', away, r), ring)
            brass = n.math('MAXIMUM', n.range(size(n.math('SUBTRACT', away, r)), 0.0092, 0.0052), brass)
        for a in RIBS:
            a = (a + 180) % 360 - 180
            sector = plus(n.math('GREATER_THAN', angle, math.radians(a)), sector)
            ahead = n.math('SUBTRACT', times(x, sin(a)), times(z, cos(a)))
            off = size(plus(times(x, cos(a)), times(z, sin(a))))
            brass = n.math(
                'MAXIMUM', times(n.range(off, 0.0082, 0.0044), n.range(ahead, RINGS[0], RINGS[0] + 0.003)), brass
            )
        pair = n.add('ShaderNodeCombineXYZ')
        n.link(ring, pair, 0)
        n.link(sector, pair, 1)
        each = n.add('ShaderNodeTexWhiteNoise', noise_dimensions='2D')
        n.link(pair.outputs[0], each, 'Vector')
        moved = n.add('ShaderNodeVectorMath', operation='MULTIPLY_ADD')
        n.link(each.outputs['Color'], moved, 0)
        moved.inputs[1].default_value = (19, 19, 19)
        n.link(n.where(), moved, 2)

        cloud = n.add('ShaderNodeTexNoise', Scale=1.9, Detail=9, Roughness=0.62, Distortion=0.5)
        n.link(moved.outputs[0], cloud, 'Vector')
        stone = n.blend('#2c2829', '#5d534c', n.range(cloud.outputs[0], 0.33, 0.70))
        pale = n.blend('#7c6a56', '#b09a7e', n.range(cloud.outputs[0], 0.33, 0.70))
        for scale, wide, color, much in ((1.1, 0.013, '#b3a38d', 0.75), (2.7, 0.010, '#8f7c68', 0.6)):
            line = n.add('ShaderNodeTexNoise', Scale=scale, Detail=6, Roughness=0.55, Distortion=1.1)
            n.link(moved.outputs[0], line, 'Vector')
            vein = n.range(size(n.math('SUBTRACT', line.outputs[0], 0.5)), 0, wide, 1, 0)
            stone = n.mix(stone, n.rgb(color), times(vein, times(n.range(cloud.outputs[0], 0.35, 0.6), much)))
        band = times(n.math('GREATER_THAN', away, RINGS[2]), n.math('LESS_THAN', away, RINGS[3]))
        band = n.math('MAXIMUM', band, n.math('LESS_THAN', away, RINGS[0]))
        stone = n.mix(stone, pale, band)
        stone = n.scale(stone, n.range(each.outputs['Value'], 0, 1, 0.78, 1.18))
        n.color(n.mix(stone, n.rgb('#c4954c'), brass))
        n.link(times(brass, 0.55), n.shader, 'Metallic')
        # The light lies on the stone itself, and only what it mirrors lies on the polish.
        n.link(n.range(brass, 0, 1, 0.60, 0.34), n.shader, 'Roughness')
        n.shader.inputs['Specular IOR Level'].default_value = 0.2
        n.shader.inputs['Coat Weight'].default_value = 0.7
        n.link(n.range(cloud.outputs[0], 0.3, 0.7, 0.17, 0.10), n.shader, 'Coat Roughness')

    return room.nodes('deck', build, '#4a4440', 0.35)


def marble(room, key, dark, light, veins, scale=1.0, rough=0.22):
    """Stone with thin pale veins that run into each other."""

    def build(n):
        cloud = n.add('ShaderNodeTexNoise', Scale=3.2 * scale, Detail=8, Roughness=0.6, Distortion=0.8)
        n.link(n.where(), cloud, 'Vector')
        stone = n.blend(dark, light, n.range(cloud.outputs[0], 0.34, 0.68))
        for size, wide, much in ((2.6 * scale, 0.016, 0.85), (6.5 * scale, 0.012, 0.5)):
            line = n.add('ShaderNodeTexNoise', Scale=size, Detail=6, Roughness=0.55, Distortion=1.3)
            n.link(n.where(), line, 'Vector')
            off = n.math('ABSOLUTE', n.math('SUBTRACT', line.outputs[0], 0.5))
            vein = n.range(off, 0, wide, 1, 0)
            stone = n.mix(stone, n.rgb(veins), n.math('MULTIPLY', vein, n.range(cloud.outputs[0], 0.36, 0.6, 0, much)))
        n.color(stone)
        n.shader.inputs['Coat Weight'].default_value = 0.5
        n.shader.inputs['Coat Roughness'].default_value = 0.08

    return room.nodes(key, build, light, rough)


# The rug: how large it is, and how thick. The app lays the companion's shadow 4 mm over the floor, so it is flatter.
RUG, PILE = 1.3, 0.002


def carpet(room):
    """The round rug: a sun in a dark blue sky, eight rays of gold with fainter ones between them, and orbits round it.
    It fills the lower half of a phone, where more rays of gold would flicker while the camera moves."""

    def build(n):
        times = lambda a, b: n.math('MULTIPLY', a, b)
        apart = n.add('ShaderNodeSeparateXYZ')
        n.link(n.where(), apart, 0)
        x, z = apart.outputs['X'], apart.outputs['Z']
        away = n.math('SQRT', n.math('ADD', times(x, x), times(z, z)))
        angle = n.math('ARCTAN2', x, times(z, -1))
        between = lambda a, b: times(n.range(away, a - 0.0025, a + 0.0025), n.range(away, b - 0.0025, b + 0.0025, 1, 0))

        def rays(count, inner, outer, wide):
            """`wide` at their foot, and pointed at their end."""
            off = times(n.math('PINGPONG', angle, math.pi / count), away)
            half = times(n.range(away, inner, outer, 1, 0), wide)
            return times(n.range(n.math('SUBTRACT', half, off), -0.0025, 0.0025), between(inner, outer))

        color = n.blend('#223a55', '#2f4c6b', n.range(away, 0.1, 1.2))
        color = n.mix(color, n.rgb('#4d6a86'), rays(32, 0.30, 0.62, 0.016))
        color = n.mix(color, n.rgb('#41607f'), rays(16, 0.26, 0.88, 0.034))
        color = n.mix(color, n.rgb('#b87f3c'), rays(8, 0.26, 0.88, 0.034))
        color = n.mix(color, n.rgb('#b4522c'), between(0.0, 0.235))
        color = n.mix(color, n.rgb('#d9c7a2'), between(0.205, 0.222))
        for a, b, tint in (
            (0.93, 0.945, '#d9c7a2'), (1.0, 1.10, '#b4522c'), (1.12, 1.135, '#d9c7a2'), (1.235, RUG, '#c98a3e'),
        ):
            color = n.mix(color, n.rgb(tint), between(a, b))
        beads = times(n.range(n.math('PINGPONG', angle, math.pi / 48), 0.030, 0.026), between(1.035, 1.065))
        color = n.mix(color, n.rgb('#d9c7a2'), beads)
        weave = n.add('ShaderNodeTexNoise', Scale=70, Detail=3, Roughness=0.7)
        n.link(n.where(), weave, 'Vector')
        worn = n.add('ShaderNodeTexNoise', Scale=2.4, Detail=4, Roughness=0.6)
        n.link(n.where(), worn, 'Vector')
        color = n.scale(color, n.range(weave.outputs[0], 0.3, 0.7, 0.84, 1.08))
        n.color(n.scale(color, n.range(worn.outputs[0], 0.3, 0.7, 0.86, 1.08)))

    return room.nodes('carpet', build, '#2f4c6b', 0.95)


def seen_only(n, mirrored=False):
    """Light goes through it, so that what moves or comes and goes leaves neither a shadow nor a glow where it was.
    When it is `mirrored`, polished things show it too."""
    path = n.add('ShaderNodeLightPath')
    clear, mixed = n.add('ShaderNodeBsdfTransparent'), n.add('ShaderNodeMixShader')
    seen = path.outputs['Is Camera Ray']
    n.link(n.math('MAXIMUM', seen, path.outputs['Is Glossy Ray']) if mirrored else seen, mixed, 0)
    n.tree.links.new(clear.outputs[0], mixed.inputs[1])
    n.tree.links.new(n.shader.outputs[0], mixed.inputs[2])
    n.tree.links.new(mixed.outputs[0], n.tree.nodes['Material Output'].inputs['Surface'])


def opal(room, mirrored=False):
    """Milk glass with a lamp in it: whitest underneath, and the colour of honey where it turns away."""

    def build(n):
        apart = n.add('ShaderNodeSeparateXYZ')
        n.link(n.add('ShaderNodeNewGeometry').outputs['Normal'], apart, 0)
        down = n.range(apart.outputs['Z'], 0.75, -0.75)
        n.link(n.mix(n.rgb((0.80, 0.36, 0.11)), n.rgb((1.12, 0.88, 0.60)), down), n.shader, 'Emission Color')
        n.shader.inputs['Specular IOR Level'].default_value = 0
        n.shader.inputs['Emission Strength'].default_value = 1
        seen_only(n, mirrored)

    return room.nodes(('opal', mirrored), build, '#000000', 1)


def ghost(room, color, rough=0.35, metal=0):
    """Paint or metal for the small parts that come and go."""

    def build(n):
        n.shader.inputs['Metallic'].default_value = metal
        seen_only(n)

    return room.nodes(('ghost', color, rough, metal), build, color, rough)


class Print:
    """A sheet with something drawn on it. Places on it are metres to the right of its middle and up from there."""

    def __init__(self, w, h, paper, fine=900):
        across, up = round(w * fine), round(h * fine)
        rows, columns = np.mgrid[0:up, 0:across]
        self.x, self.y = (columns + 0.5) / fine - w / 2, (rows + 0.5) / fine - h / 2
        self.fine, self.dots = fine, np.empty((up, across, 3), np.float32)
        self.dots[:] = linear(paper)[:3]

    def mark(self, off, color):
        """Colours in a shape, given how far off it everything is: less than nothing inside it."""
        share = np.clip(0.5 - off * self.fine, 0, 1)[..., None]
        self.dots += share * (np.array(linear(color)[:3], np.float32) - self.dots)

    def dot(self, at, r, color):
        self.mark(np.hypot(self.x - at[0], self.y - at[1]) - r, color)

    def ring(self, at, r, w, color):
        self.mark(np.abs(np.hypot(self.x - at[0], self.y - at[1]) - r) - w / 2, color)

    def line(self, a, b, w, color):
        x, y = b[0] - a[0], b[1] - a[1]
        t = np.clip(((self.x - a[0]) * x + (self.y - a[1]) * y) / (x * x + y * y), 0, 1)
        self.mark(np.hypot(self.x - a[0] - t * x, self.y - a[1] - t * y) - w / 2, color)

    def surface(self, room, key, lying=False, light=0.0, rough=0.7):
        """The paint for a part that is as big as the sheet, seen from the front, or from above when it is lying.
        With a `light` it is lit from behind."""

        def build(n):
            up, across = self.dots.shape[:2]
            image = bpy.data.images.new(str(key), across, up, alpha=False, float_buffer=True)
            image.colorspace_settings.name = 'Linear Rec.709'
            flat = np.ones((up, across, 4), np.float32)
            flat[:, :, :3] = self.dots
            image.pixels.foreach_set(flat.ravel())
            image.update()
            apart, spot = n.add('ShaderNodeSeparateXYZ'), n.add('ShaderNodeCombineXYZ')
            n.link(n.where('Generated'), apart, 0)
            n.link(apart.outputs['X'], spot, 0)
            n.link(n.math('SUBTRACT', 1, apart.outputs['Z']) if lying else apart.outputs['Y'], spot, 1)
            picture = n.add('ShaderNodeTexImage', image=image, extension='EXTEND')
            n.link(spot.outputs[0], picture, 'Vector')
            n.color(picture.outputs['Color'])
            if light:
                n.link(picture.outputs['Color'], n.shader, 'Emission Color')
                n.shader.inputs['Emission Strength'].default_value = light

        return room.nodes(('print', key), build, '#888888', rough)


def landscape(room, w, h):
    """A picture of a place nobody has been to: a lake between hills, under a large sun and a small one."""
    sheet = Print(w, h, '#e7b98a', fine=700)
    up = sheet.y / h + 0.5
    ramp = lambda a, b, t: np.array(linear(a)[:3]) + (np.array(linear(b)[:3]) - np.array(linear(a)[:3])) * t[..., None]
    sheet.dots[:] = ramp('#f0c58e', '#2f6470', np.clip((up - 0.35) / 0.65, 0, 1) ** 0.8)
    sheet.dot((-0.20 * w, 0.16 * h), 0.17 * h, '#f6e3b4')
    sheet.dot((0.05 * w, 0.31 * h), 0.045 * h, '#f3d3a0')

    def ridge(base, tall, rough, seed, color):
        across = sheet.x[0] / w
        line = np.array([
            sum(
                noise.noise((seed + x * f, 0.3 * f, seed)) / f**0.85 for f in (rough, 2 * rough, 4.3 * rough, 9 * rough)
            )
            for x in across
        ])
        sheet.mark((sheet.y - h * (base + tall * line)[None, :]) * 0.8, color)

    for base, tall, rough, seed, color in (
        (0.02, 0.62, 2.1, 3.1, '#a9907f'), (-0.05, 0.60, 2.9, 7.7, '#7c6d73'), (-0.13, 0.55, 3.4, 12.9, '#4c5564'),
    ):
        ridge(base, tall, rough, seed, color)
    lake = np.clip((sheet.y + 0.17 * h) * -sheet.fine + 0.5, 0, 1)[..., None]
    sheet.dots += lake * (ramp('#3a5f6c', '#d9a878', np.clip((up - 0.10) / 0.22, 0, 1)) - sheet.dots)
    for k in range(26):
        y = -0.18 * h - 0.010 * h * k
        wide = (0.05 + 0.13 * room.random.random()) * w
        x = -0.20 * w + room.random.uniform(-0.02, 0.02) * w * (1 + 0.2 * k)
        sheet.line((x - wide / 2, y), (x + wide / 2, y), 0.0022, '#f4dcae')
    ridge(-0.36, 0.42, 2.3, 21.3, '#28323c')
    ridge(-0.43, 0.36, 4.1, 33.9, '#171d24')
    return sheet.surface(room, 'landscape', rough=0.55)


def gauge(room, key, r, hand, tint, face='#12161b', every=5, count=30):
    """The face of a dial, lit from behind. It has marks and a hand, and no figures."""
    sheet = Print(2 * r, 2 * r, face, fine=2400)
    for k in range(count + 1):
        a = -135 + 270 * k / count
        long = 0.20 if k % every == 0 else 0.10
        inner, wide = (0.86 - long) * r, 0.045 * r if k % every == 0 else 0.022 * r
        sheet.line((inner * sin(a), inner * cos(a)), (0.86 * r * sin(a), 0.86 * r * cos(a)), wide, tint)
    sheet.ring((0, 0), 0.93 * r, 0.03 * r, tint)
    sheet.line(
        (-0.16 * r * sin(hand), -0.16 * r * cos(hand)), (0.66 * r * sin(hand), 0.66 * r * cos(hand)), 0.06 * r,
        '#ff7a3c',
    )
    sheet.dot((0, 0), 0.11 * r, '#e8dcc0')
    return sheet.surface(room, key, lying=True, light=0.75, rough=0.2)


def scope(room, r):
    """The round screen of the helm: the ship's way through circles of distance, in light."""
    sheet = Print(2 * r, 2 * r, '#04171a', fine=1800)
    glow = np.exp(-((np.hypot(sheet.x, sheet.y) / (0.75 * r)) ** 2))[..., None]
    sheet.dots += glow * np.array(linear('#0d5a58')[:3], np.float32)
    for share in (0.3, 0.6, 0.9):
        sheet.ring((0, 0), share * r, 0.018 * r, '#3fb9ae')
    for a in (0, 45, 90, 135):
        sheet.line((-0.9 * r * sin(a), -0.9 * r * cos(a)), (0.9 * r * sin(a), 0.9 * r * cos(a)), 0.012 * r, '#2b8c86')
    way = [(r * (0.75 * t - 0.45), r * (-0.62 + 1.25 * t - 0.45 * t * t)) for t in spread(0, 1, 14)]
    for a, b in zip(way, way[1:]):
        sheet.line(a, b, 0.032 * r, '#ffc98a')
    sheet.dot(way[-1], 0.075 * r, '#fff0d0')
    for x, y, size in ((0.42, -0.30, 0.05), (-0.52, 0.34, 0.035), (0.16, 0.08, 0.03), (-0.12, -0.55, 0.03)):
        sheet.dot((x * r, y * r), size * r, '#a5fff2')
    return sheet.surface(room, 'scope', lying=True, light=0.9, rough=0.15)


def palette(room):
    return SimpleNamespace(
        hull=room.mottled('#c9ccd2', '#bfc1c6', scale=0.8, amount=0.7, rough=0.42),
        plaster=room.mottled('#cbc8c3', '#c0bcb5', scale=0.7, amount=0.7, rough=0.85),
        # The sides of the ribs stand in the light from outside, which would make white of anything paler.
        cheek=room.mottled('#9b8e82', '#8a7e73', scale=0.9, amount=0.7, rough=0.5),
        bronze=room.paint('#86622f', 0.4),
        stoneware=room.mottled('#8c8278', '#756c63', scale=7, amount=0.7, rough=0.45),
        night=room.mottled('#26384f', '#1b2a3e', scale=1.8, amount=0.8, rough=0.6),
        sill=room.mottled('#7c7063', '#5d534a', scale=5, amount=0.8, rough=0.35),
        walnut=grain(room, 'walnut', '#85593d', '#4a2e1e', (7, 0.6, 7), fixed=True),
        round=grain(room, 'walnut round', '#7f553a', '#472c1d', (0.7, 9, 0.7), fixed=True),
        dark=grain(room, 'dark walnut', '#4b3020', '#27170e', (7, 0.6, 7), fixed=True),
        plank=grain(room, 'plank', '#8c5f41', '#4d311f', (0.6, 7, 7)),
        post=grain(room, 'post', '#8c5f41', '#4d311f', (7, 0.6, 7)),
        # For small parts that must be seen in the dark, where real brass would only mirror it.
        gilt=room.paint('#c2934a', 0.36, coat=0.25),
        steel=room.metal('#a9adb2', 0.3),
        iron=room.paint('#1d2024', 0.4, coat=0.3),
        lacquer=room.paint('#15181c', 0.18, coat=0.6),
        stone=room.mottled('#6f655c', '#4c443e', scale=7, amount=0.8, rough=0.3),
        serpentine=marble(room, 'serpentine', '#1d2f2a', '#3d5a4c', '#a9bda4', 1.5),
        blue=velvet(room, '#56718f', '#3d5672'),
        rust=velvet(room, '#a9502c', '#8a3d20'),
        ochre=velvet(room, '#c58f3c', '#a87428'),
        cream=room.mottled('#d8ccb4', '#c2b397', scale=30, amount=0.7, rough=0.95),
        wool=room.mottled('#c07a35', '#a4622a', scale=40, amount=0.7, rough=0.95),
        seam=room.paint('#34485f', 0.8),
        opal=opal(room),
        # The large lamp lies in the floor as a ring, where its many bulbs would be as many spots.
        tube=opal(room, mirrored=True),
        leaf=room.mottled('#5f8a45', '#3c6232', scale=9, amount=0.8, rough=0.55),
        moss=room.mottled('#5c7038', '#3a4d28', scale=22, amount=0.8, rough=0.95),
        bark=room.mottled('#6b5140', '#3f2e24', scale=26, amount=0.8, rough=0.9),
        rock=room.mottled('#7c7a77', '#565350', scale=9, amount=0.7, rough=0.85),
        clay=room.mottled('#a5583a', '#864229', scale=10, amount=0.6, rough=0.7),
        glaze=room.mottled('#2c6a6e', '#1c4b52', scale=9, amount=0.7, rough=0.12),
        ivory=room.mottled('#dcd0b8', '#c6b89c', scale=9, amount=0.6, rough=0.35),
        deck=deck(room),
        rug=carpet(room),
    )


# --- the shell ------------------------------------------------------------------------------------------------------

# A rib from its foot to the ring in the ceiling: where its inner edge is and where its back, both as distance from the
# middle and height, and half its width at the edge and at the back. It is slender where one looks out beside it.
RISE = (
    (4.41, 3.40, 4.98, 3.42, 0.042, 0.095),
    (4.34, 3.76, 4.98, 3.84, 0.050, 0.120),
    (4.22, 3.99, 4.90, 4.24, 0.058, 0.150),
    (4.04, 4.12, 4.56, 4.46, 0.062, 0.160),
    (3.80, 4.185, 4.05, 4.46, 0.060, 0.145),
    (3.42, 4.21, 3.50, 4.46, 0.055, 0.115),
    (2.95, 4.215, 2.97, 4.46, 0.050, 0.095),
    (2.44, 4.215, 2.44, 4.46, 0.048, 0.085),
)
POST = (
    (4.26, 0.500, 4.98, 0.500, 0.092, 0.140),
    (4.33, 0.60, 4.98, 0.60, 0.064, 0.112),
    (4.39, 0.80, 4.98, 0.80, 0.044, 0.090),
    (4.43, 1.20, 4.98, 1.20, 0.036, 0.080),
    (4.45, 2.00, 4.98, 2.00, 0.033, 0.075),
    (4.44, 2.80, 4.98, 2.80, 0.036, 0.080),
    *RISE,
)
WALL_POST = (
    (4.30, 0.00, 4.70, 0.00, 0.085, 0.110),
    (4.34, 0.12, 4.70, 0.12, 0.066, 0.095),
    (4.38, 0.45, 4.70, 0.45, 0.050, 0.080),
    (4.40, 1.20, 4.70, 1.20, 0.042, 0.072),
    (4.41, 2.20, 4.70, 2.20, 0.042, 0.072),
    *RISE,
)


def rib(room, angle, stations, p):
    out, side, up = Vector(spot(angle, 1)), Vector((cos(angle), 0, sin(angle))), Vector((0, 1, 0))
    put = lambda q, w: q.x * out + q.y * up + w * side
    rings, band = [], []
    for r, y, back, top, nose, heel in stations:
        inner, outer = Vector((r, y)), Vector((back, top))
        deep = (outer - inner).normalized()
        cheek = inner + 0.9 * nose * deep
        rings.append([
            put(inner, -0.45 * nose), put(inner, 0.45 * nose), put(cheek, nose), put(outer, heel), put(outer, -heel),
            put(cheek, -nose),
        ])
        band.append([put(inner - 0.003 * deep, w) for w in (-0.0095, 0.0095)])
    # In lengths, because a bent piece would take up a whole square of the texture.
    bends = [0, len(rings) - 8, len(rings) - 5, len(rings) - 1]
    for a, b in zip(bends, bends[1:]):
        fine = 1.0 if a == 0 else 0.8
        for mat, order in ((p.hull, (5, 0, 1, 2)), (p.cheek, (2, 3)), (p.cheek, (4, 5))):
            toward = (Vector(rings[a][order[0]]) + Vector(rings[a][order[-1]])) / 2 - 3 * out
            if mat is p.cheek:
                toward = rings[a][order[0]] + (3 if order[0] == 2 else -3) * side
            skin(room, lambda i, k: rings[i][k], range(a, b + 1), order, mat, toward=toward, smooth=50, detail=fine)
        skin(room, lambda i, k: band[i][k], range(a, b + 1), (0, 1), p.gilt, toward=(0, 1.8, 0), detail=2)
    # Where it ends at the ring it is a little deeper than that.
    end = room.mesh(rings[-1], [tuple(range(6))])
    if end.polygons[0].normal.dot(out) > 0:
        end.flip_normals()
    room.add(end, (0, 0, 0), p.hull)


def panes(room, p):
    """The frames of the window: round in their corners, with a bead of brass that runs right round each."""
    depth, bend = 4.80, 0.34
    for k in range(PANES):
        middle = POSTS[k] + STEP / 2
        half = STEP / 2 - math.degrees(0.076 / depth)
        wide = math.radians(half) * depth
        low, high = SILL + 0.012, LINTEL
        put = lambda s, y, r=depth: spot(middle + math.degrees(s / depth), r, y)
        lines, ends = [], []
        for sx, sy, first in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
            cx, cy = sx * (wide - bend), high - bend if sy > 0 else low + bend
            arc = [(cx + bend * cos(first + t), cy + bend * sin(first + t)) for t in spread(0, 90, 7)]
            corner = (sx * (wide + 0.03), high + 0.03 if sy > 0 else low - 0.03)
            points = [put(*corner), *(put(*q) for q in arc)]
            mesh = room.mesh(points, [(0, i, i + 1) for i in range(1, len(arc))])
            if mesh.polygons[0].normal.dot(Vector((0, 2, 0)) - Vector(points[0])) < 0:
                mesh.flip_normals()
            room.add(mesh, (0, 0, 0), p.hull)
            lines += [arc[:4], arc[3:6], arc[5:]]
            ends.append((arc[0], arc[-1]))
        for (_, a), (b, _) in zip(ends, ends[1:] + ends[:1]):
            # Up and down in one, and level in pieces that follow the curve of the window.
            count = 1 if abs(a[0] - b[0]) < 0.01 else 3
            stops = [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for t in spread(0, 1, count)]
            lines += [list(pair) for pair in zip(stops, stops[1:])]
        out = lambda s: Vector(spot(middle + math.degrees(s / depth), 1))
        bead(
            room, [[(Vector(put(*q)), out(q[0])) for q in line] for line in lines], 0.0125, p.bronze, sides=4, detail=2
        )


# Half a round slat: how far along it, and how far out.
ROUND = ((0.0, 0.0), (0.16, 0.66), (0.5, 1.0), (0.84, 0.66))


def flutes(room, r, y0, y1, start, end, pitch, deep, mat, **how):
    """Wood in upright round slats along the wall."""
    count = round(math.radians(end - start) * r / pitch)
    each = (end - start) / count
    line = [(start + (i + a) * each, r - b * deep) for i in range(count) for a, b in ROUND] + [(end, r)]
    whole = 10 * len(ROUND)
    for i in range(0, len(line) - 1, whole):
        piece = line[i : i + whole + 1]
        skin(room, lambda q, y: spot(q[0], q[1], y), piece, (y0, y1), mat, toward=(0, 1, 0), smooth=50, **how)


def slats(room, x0, x1, y0, y1, z, pitch, deep, mat, **how):
    """The same on a flat wall, standing out from `z`."""
    count = round((x1 - x0) / pitch)
    each = (x1 - x0) / count
    line = [(x0 + (i + a) * each, z + b * deep) for i in range(count) for a, b in ROUND] + [(x1, z)]
    toward = room.frame.inverted() @ Vector((0, 1, 0))
    return skin(room, lambda q, y: (q[0], y, q[1]), line, (y0, y1), mat, toward=toward, smooth=50, **how)


def sill(room, p):
    """The window seat: a stone top with a brass nosing, and slats of walnut under it, lit from above."""
    top = [(OUTER, 0.44), (OUTER, SILL), (4.112, SILL), (4.085, 0.494), (4.074, 0.478)]
    sweep(room, [*top, (4.074, 0.462), (4.12, 0.455), (4.14, 0.44)], -SPAN, SPAN, p.sill, joint=STEP, detail=1.5)
    rail(room, 4.074, 0.470, 0.0115, -SPAN, SPAN, p.gilt, detail=2)
    # This number also settles how all the pieces come to lie on the texture. With 2.2 a dark slat lay close beside the
    # ring lamp there, and a line of the lamp's light showed on it.
    flutes(room, 4.21, 0.075, 0.445, -SPAN, SPAN, 0.072, 0.028, p.round, detail=2.18)
    for a, b in ((-SPAN - 0.3, -SPAN + 0.05), (SPAN - 0.05, SPAN + 0.3)):
        sweep(room, [(4.10, 0), (4.78, 0), (4.78, SILL), (4.10, SILL)], a, b, p.post, smooth=20)
    sweep(room, [(4.27, 0), (4.27, 0.075), (4.185, 0.075), (4.185, 0)], -SPAN, SPAN, p.iron, joint=STEP)
    sweep(
        room, [(4.185, 0.079), (4.179, 0.079), (4.179, 0.060)], -SPAN, SPAN, p.gilt, joint=STEP / 2, solid=False,
        detail=1.6,
    )


def lintel(room, p):
    """Over the window: a brass line, and a lip that hides the light which washes the ceiling."""
    face = [(OUTER, LINTEL), (4.62, LINTEL), (4.52, LINTEL + 0.012), (4.44, LINTEL + 0.045), (4.40, LINTEL + 0.10)]
    sweep(
        room, [*face, (4.40, LINTEL + 0.125), (4.43, LINTEL + 0.125), (4.60, HIGH), (OUTER, HIGH)], -SPAN, SPAN, p.hull,
        joint=STEP, detail=1.6,
    )
    rail(room, 4.405, LINTEL + 0.112, 0.012, -SPAN, SPAN, p.gilt, detail=2)


def coffer(room, a, b, r0, r1, steps, mat, **how):
    """The ceiling between two ribs and two rings, from its edge inward: `steps` are (how far in, how high)."""
    loops = []
    for inset, y in steps:
        near, far = r0 + inset, r1 - inset
        low, high = [spread(a + math.degrees(inset / r), b - math.degrees(inset / r), 4) for r in (near, far)]
        loops.append([spot(t, near, y) for t in low] + [spot(t, far, y) for t in reversed(high)])
    n = len(loops[0])
    points = [q for loop in loops for q in loop]
    faces = [
        (k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i)
        for k in range(len(loops) - 1)
        for i in range(n)
    ]
    last = (len(loops) - 1) * n
    faces += [(last + i, last + i + 1, last + n - 2 - i, last + n - 1 - i) for i in range(4)]
    mesh = room.mesh(points, faces)
    if mesh.polygons[-1].normal.y > 0:
        mesh.flip_normals()
    return room.add(mesh, (0, 0, 0), mat, **how)


def ceiling(room, p):
    """Shallow coffers between the ribs, and in the middle a dish the colour of the night with stars let into it."""
    for a, b in zip(RIBS, [*RIBS[1:], RIBS[0] + 360]):
        with finely(room, 2.4 if abs(a + b) < 80 else 1.2 if abs(a + b) < 160 else 0.6):
            for r0, r1 in ((2.50, 3.30), (3.38, 4.40)):
                coffer(room, a, b, r0, r1, ((0, 4.355), (0.13, 4.355), (0.145, 4.40), (0.20, 4.415)), p.plaster)
            # Over the lip and the light that is hidden there, up to the wall.
            skin(
                room, lambda t, r: spot(t, r, 4.355), spread(a, b, 4), (4.40, OUTER), p.plaster, toward=(0, 0, 0),
                smooth=20,
            )
    for r, wide in ((3.34, 0.055), (2.44, 0.085)):
        ring = [(r - wide, 4.42), (r - wide, 4.28), (r + wide, 4.28), (r + wide, 4.42)]
        sweep(room, ring, -3 * STEP / 2, 3 * STEP / 2, p.hull, step=6, joint=STEP, solid=False, detail=2.4)
        sweep(room, ring, 3 * STEP / 2, 360 - 3 * STEP / 2, p.hull, step=6, joint=STEP / 2, solid=False, detail=0.8)
    with finely(room, 0.6):
        rail(room, 2.35, 4.30, 0.014, -SPAN, 360 - SPAN, p.gilt, seen=(180, 360), detail=2)
        dish = [(2.42, 4.40), (2.38, 4.47), (2.05, 4.60), (1.6, 4.72), (1.0, 4.82), (0.4, 4.86), (0.001, 4.865)]
        turned(room, dish[::-1], (0, 0, 0), p.night, sides=48)
        points, faces = [], []
        for _ in range(110):
            a, r = room.random.uniform(0, 360), 2.2 * math.sqrt(room.random.random())
            size = room.random.choice((0.011, 0.014, 0.014, 0.024))
            middle, first = Vector(spot(a, r)), len(points)
            for k in range(5):
                q = middle + Vector((size * sin(72 * k), 0, size * cos(72 * k)))
                away = math.hypot(q.x, q.z)
                points.append(
                    (q.x, float(np.interp(away, [d[0] for d in dish[::-1]], [d[1] for d in dish[::-1]])) - 0.006, q.z)
                )
            faces.append(tuple(range(first + 4, first - 1, -1)))
        room.add(room.mesh(points, faces), (0, 0, 0), p.gilt, detail=3)


def ring_lamp(room, p):
    """It hangs from the ring that the ribs meet round, a little lower than the ceiling, on rods of brass."""
    for r, y, thick, rods in ((RING, RING_Y, 0.052, 8), (1.32, 3.86, 0.040, 4)):
        glass = [(r + thick * cos(a), y + thick * sin(a)) for a in spread(150, 390, 6)]
        sweep(room, glass, 0, 360, p.tube, step=7.5, joint=30, smooth=60, solid=False, detail=1.4)
        cap = [(r + a * thick, y + b * thick) for a, b in ((0.9, 0.35), (0.6, 1.1), (-0.6, 1.1), (-0.9, 0.35))]
        sweep(room, cap, 0, 360, p.bronze, step=7.5, joint=30, solid=False, detail=1.4)
        # Brass bands hold the glass, every other one on a rod.
        for k in range(2 * rods):
            a, wide = 180 * k / rods + 22.5, math.degrees(0.011 / r)
            band = [(r + (thick + 0.004) * cos(t), y + (thick + 0.004) * sin(t)) for t in spread(150, 390, 6)]
            sweep(room, band, a - wide, a + wide, p.gilt, smooth=60, solid=False, detail=2)
        for k in range(rods):
            a = 360 * k / rods + 22.5
            top = spot(a, 2.37 if r == RING else 1.32, 4.33 if r == RING else 4.80)
            room.tube([spot(a, r, y + thick), top], 0.0065, p.gilt, sides=5, detail=2)
            room.cylinder(0.02, 0.02, spot(a, r, y + thick), p.gilt, sides=8)


def floor(room, p):
    """In pieces between the inlays, so that what lies before the window gets the finer part of the texture."""
    turns = [*RIBS, RIBS[0] + 360]
    for a, b in zip(turns, turns[1:]):
        middle = abs((a + b) / 2)
        middle = min(middle, 360 - middle)
        fine = next(fine for end, fine in ((12, 3.4), (40, 2.5), (80, 1.8), (125, 1.4), (360, 0.8)) if middle < end)
        for r0, r1 in ((RUG - 0.03, 2.36), (2.36, 3.28), (3.28, 4.24 if middle < SPAN else R + 0.08)):
            skin(room, spot, spread(a, b, 4), (r0, r1), p.deck, toward=(0, 5, 0), smooth=None, detail=fine)
    turned(room, [(RUG + 0.004, 0.0), (RUG, PILE)], (0, 0, 0), p.rug, sides=64)
    disc(room, RUG, (0, PILE, 0), p.rug, sides=64, detail=2.5)


# --- the walnut wall behind the visitor -----------------------------------------------------------------------------

DADO, CORNICE = 0.90, 3.62


@contextmanager
def bay(room, a, b):
    """The flat wall between two ribs. x runs from its middle to the right, and z stands out into the room."""
    middle, half = (a + b) / 2, (b - a) / 2
    with room.at(spot(middle, R * cos(half)), -middle):
        yield R * sin(half)


def board(room, x0, x1, y0, y1, mat, thick=0.018, z=0.0, **how):
    """A raised panel."""
    return room.box(x1 - x0, y1 - y0, thick, ((x0 + x1) / 2, y0, z + thick / 2), mat, **{'bevel': 0.006, **how})


def footing(room, w, p):
    """What every length of the wall has: a skirting, panels up to the rail, and the cornice. The strips of brass get
    more of the texture. With less, their low fronts would be narrower than a dot of it, and show the light on their
    tops."""
    room.box(2 * w, 0.10, 0.03, (0, 0, 0.015), p.iron)
    room.box(2 * w, 0.010, 0.036, (0, 0.10, 0.018), p.gilt, detail=3)
    room.box(2 * w, 0.034, 0.045, (0, DADO - 0.034, 0.0225), p.dark, bevel=0.006)
    room.box(2 * w, 0.008, 0.050, (0, DADO, 0.025), p.gilt, detail=3)
    room.box(2 * w, 0.05, 0.11, (0, CORNICE, 0.055), p.dark, bevel=0.008)
    room.box(2 * w, 0.010, 0.118, (0, CORNICE - 0.010, 0.059), p.gilt, detail=3)


def dado(room, w, p, count=2):
    for a, b in zip(spread(0.10 - w, w - 0.10, count), spread(0.10 - w, w - 0.10, count)[1:]):
        board(room, a + 0.02, b - 0.02, 0.17, DADO - 0.09, p.walnut, detail=1.5)


def upper(room, w, y, p, count=2):
    for a, b in zip(spread(0.10 - w, w - 0.10, count), spread(0.10 - w, w - 0.10, count)[1:]):
        board(room, a + 0.02, b - 0.02, y, CORNICE - 0.09, p.walnut, detail=1.5)


def frieze(room, w, p):
    room.wall((-w, 0), (w, 0), HIGH - CORNICE, p.plaster, y=CORNICE, detail=0.6)


def niche(room, w, x0, x1, y0, y1, deep, p, back, shelves=(), light=2.2, color='#ffb469'):
    """An opening in the wall with a lamp hidden in its top, and round it a frame of brass."""
    room.wall((-w, 0), (w, 0), CORNICE, p.dark, holes=[(x0 + w, y0, x1 - x0, y1 - y0)], thick=deep)
    room.sheet(x1 - x0, y1 - y0, ((x0 + x1) / 2, y0, -deep), back)
    for y in shelves:
        room.box(x1 - x0 - 0.002, 0.022, deep - 0.02, ((x0 + x1) / 2, y - 0.022, -deep / 2 - 0.01), p.plank, detail=1.2)
        room.box(x1 - x0 - 0.002, 0.024, 0.006, ((x0 + x1) / 2, y - 0.023, -0.019), p.gilt)
    for x in (x0, x1):
        room.box(
            0.022, y1 - y0 + 0.044, 0.026, (x + (0.011 if x > 0 else -0.011), y0 - 0.022, 0.009), p.gilt, bevel=0.004
        )
    for y in (y0 - 0.022, y1):
        room.box(x1 - x0, 0.022, 0.026, ((x0 + x1) / 2, y, 0.009), p.gilt, bevel=0.004)
    floors = [y0, *shelves]
    tops = [*(y - 0.03 for y in shelves), y1 - 0.01]
    for low, top in zip(floors, tops):
        room.panel_light(
            ((x0 + x1) / 2, top, -0.05), ((x0 + x1) / 2, low, -0.7 * deep), light, x1 - x0 - 0.1, 0.03, color
        )


def books(room, x0, x1, y, z, p, tall=0.27):
    """A row of books that stands a little uneven, with the last ones leaning."""
    pick, x = room.random, x0
    colors = ('#7a2f22', '#28485f', '#c2a56a', '#3d5a45', '#8b5a2b', '#d3c6a8', '#4a2f44', '#b4622f', '#2c3138')
    while x < x1:
        w, h = pick.uniform(0.020, 0.046), tall * pick.uniform(0.70, 1.0)
        deep, color = pick.uniform(0.15, 0.19), pick.choice(colors)
        mat = room.paint(color, 0.6)
        lean = -14 if x + w > x1 - 0.05 else 0
        with leaning(room, (x + w / 2 + (0.03 if lean else 0), y, z), roll=lean):
            out = pick.uniform(-0.012, 0)
            room.box(w - 0.002, h, deep, (0, 0, -deep / 2 + out), mat)
            if h > 0.8 * tall:
                for share in (0.16, 0.80):
                    room.sheet(w - 0.002, 0.007, (0, share * h, out + 0.0008), p.gilt, detail=1.5)
        x += w


def little_rocket(room, at, p):
    """A model on a stand, of the sort people drew before there were any."""
    red, white = room.paint('#b8402a', 0.25, coat=0.5), p.ivory
    with room.at(at, 25):
        room.cylinder(0.055, 0.014, (0, 0, 0), p.dark, sides=16)
        room.cylinder(0.006, 0.05, (0, 0.014, 0), p.gilt, sides=8)
        body = [(0.012, 0.055), (0.024, 0.07), (0.034, 0.13), (0.036, 0.19), (0.030, 0.26)]
        room.lathe(body, (0, 0, 0), white, sides=14)
        room.lathe([(0.030, 0.26), (0.020, 0.31), (0.008, 0.35), (0.0, 0.37)], (0, 0, 0), red, sides=14)
        turned(room, [(0.0366, 0.155), (0.0372, 0.165), (0.0366, 0.175)], (0, 0, 0), red, sides=14)
        for k in range(3):
            with room.at((0, 0, 0), 120 * k):
                points = [
                    (w, y, r)
                    for w in (-0.003, 0.003) for r, y in ((0.02, 0.13), (0.075, 0.06), (0.085, 0.018), (0.02, 0.07))
                ]
                faces = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
                room.add(room.outward(room.mesh(points, faces)), (0, 0, 0), red)


def little_globe(room, at, p, r=0.10):
    """A world with other seas than ours."""

    def build(n):
        land = n.add('ShaderNodeTexNoise', Scale=9, Detail=8, Roughness=0.6)
        n.link(n.where(), land, 'Vector')
        color = n.mix(n.rgb('#2d5f74'), n.rgb('#c0a064'), n.range(land.outputs[0], 0.505, 0.52))
        n.color(n.mix(color, n.rgb('#7c6a3c'), n.range(land.outputs[0], 0.58, 0.66)))

    with room.at(at):
        room.lathe(
            [(0.075, 0), (0.075, 0.010), (0.03, 0.022), (0.012, 0.05), (0.010, 0.07)], (0, 0, 0), p.gilt, sides=14
        )
        room.ball(r, (0, 0.08 + r, 0), room.nodes('world', build, '#2d5f74', 0.25), sides=16, tilt=20)
        hoop(room, r + 0.012, 0.005, (0, 0.08 + r, 0), p.gilt, sides=18, thick=3, tilt=90, turn=30)


def vase(room, at, mat, profile, sides=12, **how):
    room.lathe(profile, at, mat, sides=sides, smooth=60, **how)


BOTTLE = (
    (0.030, 0), (0.034, 0.006), (0.034, 0.12), (0.028, 0.15), (0.011, 0.18), (0.010, 0.22), (0.013, 0.225),
    (0.013, 0.235),
)
JUG = ((0.045, 0), (0.060, 0.02), (0.072, 0.08), (0.058, 0.15), (0.026, 0.20), (0.022, 0.25), (0.030, 0.27))
BOWL = ((0.030, 0), (0.034, 0.010), (0.080, 0.045), (0.105, 0.075), (0.100, 0.075), (0.074, 0.050), (0.0, 0.016))


def shelf_bay(room, a, b, p, seed):
    """Books and what stands among them, on three lit shelves."""
    with bay(room, a, b) as w:
        niche(room, w, -0.62, 0.62, 1.00, 2.42, 0.30, p, p.walnut, shelves=(1.47, 1.94))
        footing(room, w, p)
        dado(room, w, p)
        upper(room, w, 2.54, p)
        frieze(room, w, p)
        front = -0.045
        if seed == 0:
            books(room, -0.60, -0.10, 1.00, front, p)
            little_rocket(room, (0.16, 1.00, -0.15), p)
            vase(room, (0.44, 1.00, -0.15), p.glaze, JUG)
            little_globe(room, (-0.42, 1.47, -0.15), p)
            books(room, -0.12, 0.58, 1.47, front, p)
            books(room, -0.60, 0.02, 1.94, front, p)
            vase(room, (0.24, 1.94, -0.14), p.clay, BOWL)
            vase(room, (0.48, 1.94, -0.15), p.ivory, JUG)
        else:
            vase(room, (-0.46, 1.00, -0.15), p.clay, JUG)
            books(room, -0.26, 0.58, 1.00, front, p)
            books(room, -0.60, 0.06, 1.47, front, p)
            vase(room, (0.30, 1.47, -0.15), p.glaze, BOWL)
            room.ball(0.055, (0.50, 1.53, -0.14), p.gilt, sides=18)
            vase(room, (-0.44, 1.94, -0.15), p.glaze, BOTTLE)
            vase(room, (-0.30, 1.94, -0.15), p.ivory, JUG)
            books(room, -0.10, 0.44, 1.94, front, p)


def bar(room, a, b, p):
    """The drinks cabinet: bottles before a lit wall, over a counter with tambour doors."""
    with bay(room, a, b) as w:
        lit = room.nodes('onyx', onyx, '#000000', 1)
        niche(room, w, -0.60, 0.60, 1.10, 2.30, 0.22, p, lit, shelves=(1.62,), light=1.0)
        footing(room, w, p)
        upper(room, w, 2.42, p)
        frieze(room, w, p)
        pick = room.random
        glasses = [
            room.nodes(('bottle', c), lambda n: None, c, 0.08)
            for c in ('#5a2a12', '#173a26', '#3b1420', '#7a5a1e', '#1b3550')
        ]
        for y in (1.10, 1.62):
            x = -0.53
            while x < 0.54:
                size = pick.uniform(0.9, 1.35)
                shape = [(r * size ** 0.4, h * size) for r, h in BOTTLE]
                vase(room, (x, y, -0.12 + pick.uniform(-0.03, 0.03)), pick.choice(glasses), shape, sides=7)
                x += pick.uniform(0.095, 0.15)
        # The counter.
        room.box(1.36, 0.06, 0.36, (0, 0.02, 0.20), p.iron)
        room.box(1.40, 0.80, 0.40, (0, 0.08, 0.20), p.plank, bevel=0.01)
        room.box(1.46, 0.035, 0.45, (0, 0.88, 0.22), p.stone, bevel=0.008, detail=1.2)
        for side in (-1, 1):
            slats(room, *sorted((side * 0.045, side * 0.665)), 0.13, 0.83, 0.4005, 0.052, 0.018, p.post, detail=2.4)
            room.cylinder(0.008, 0.24, (side * 0.022, 0.36, 0.420), p.gilt, sides=8)
        room.box(1.40, 0.012, 0.012, (0, 0.862, 0.404), p.gilt)
        with room.at((-0.36, 0.915, 0.20)):
            disc(room, 0.17, (0, 0.012, 0), p.gilt, sides=28)
            turned(room, [(0.165, 0), (0.176, 0.02), (0.172, 0.02), (0.160, 0.012)], (0, 0, 0), p.gilt, sides=28)
            vase(
                room, (-0.06, 0.012, -0.03), p.steel,
                [(0.032, 0), (0.042, 0.01), (0.038, 0.13), (0.026, 0.165), (0.024, 0.19), (0.010, 0.21), (0.0, 0.21)],
            )
            for x, z in ((0.05, 0.05), (0.08, -0.04), (-0.02, 0.09)):
                room.lathe(
                    [(0.024, 0), (0.028, 0.004), (0.031, 0.075), (0.028, 0.075), (0.026, 0.010), (0, 0.009)],
                    (x, 0.012, z), p.ivory, sides=14,
                )
        vase(
            room, (0.30, 0.915, 0.16), p.steel,
            [(0.06, 0), (0.075, 0.02), (0.085, 0.15), (0.080, 0.15), (0.070, 0.03), (0, 0.03)],
        )
        vase(room, (0.50, 0.915, 0.17), p.clay, BOWL)


def onyx(n):
    """Thin stone with lamps behind it."""
    cloud = n.add('ShaderNodeTexNoise', Scale=4, Detail=7, Roughness=0.62, Distortion=1.6)
    n.link(n.where(), cloud, 'Vector')
    n.link(n.blend('#8c3a0c', '#ffb45e', n.range(cloud.outputs[0], 0.30, 0.72)), n.shader, 'Emission Color')
    n.shader.inputs['Emission Strength'].default_value = 0.62


def picture_bay(room, a, b, p):
    with bay(room, a, b) as w:
        room.wall((-w, 0), (w, 0), CORNICE, p.dark)
        footing(room, w, p)
        dado(room, w, p)
        board(room, 0.10 - w, w - 0.10, 1.02, CORNICE - 0.09, p.walnut)
        width, height, y = 1.12, 0.72, 1.42
        room.sheet(width, height, (0, y, 0.030), landscape(room, width, height), detail=1.6)
        for x in (-1, 1):
            room.box(0.035, height + 0.07, 0.035, (x * (width / 2 + 0.0175), y - 0.035, 0.034), p.gilt, bevel=0.006)
        for up in (y - 0.035, y + height):
            room.box(width, 0.035, 0.035, (0, up, 0.034), p.gilt, bevel=0.006)
        # A lamp over it, on two arms.
        room.tube([(-0.22, y + height + 0.17, 0.15), (0.22, y + height + 0.17, 0.15)], 0.018, p.gilt, sides=8)
        for x in (-0.12, 0.12):
            room.tube(
                [(x, y + height + 0.10, 0.02), (x, y + height + 0.17, 0.07), (x, y + height + 0.17, 0.15)], 0.006,
                p.gilt, bend=0.04, sides=6,
            )
        room.panel_light((0, y + height + 0.14, 0.17), (0, y + 0.1, 0.02), 4.5, 0.42, 0.03, '#ffd7a0')
        frieze(room, w, p)


def round_hole(room, x0, x1, y0, y1, at, r, mat, sides=48, **how):
    """A flat wall with a round hole in it."""
    rim, edge = [], []
    corners = [math.degrees(math.atan2(y - at[1], x - at[0])) % 360 for x in (x0, x1) for y in (y0, y1)]
    turns = sorted({*(360 * k / sides for k in range(sides)), *corners})
    for a in turns:
        u, v = cos(a), sin(a)
        reach = min(
            ((x1 if u > 0 else x0) - at[0]) / u if abs(u) > 1e-9 else 1e9,
            ((y1 if v > 0 else y0) - at[1]) / v if abs(v) > 1e-9 else 1e9,
        )
        rim.append((at[0] + r * u, at[1] + r * v, 0))
        edge.append((at[0] + reach * u, at[1] + reach * v, 0))
    n = len(turns)
    faces = [(k, n + k, n + (k + 1) % n, (k + 1) % n) for k in range(n)]
    mesh = room.mesh(rim + edge, faces)
    if mesh.polygons[0].normal.z < 0:
        mesh.flip_normals()
    return room.add(mesh, (0, 0, 0), mat, **how)


def door(room, p):
    """A round door with a porthole, in a frame like a ship's."""
    with bay(room, *DOOR) as w:
        r, y = 0.98, 0.96
        round_hole(room, -w, w, -0.04, CORNICE, (0, y), r + 0.04, p.dark, sides=48)
        turned(room, [(r + 0.04, -0.20), (r + 0.04, 0.0)][::-1], (0, y, 0), p.hull, sides=48, tilt=90)
        frame = [
            (r + 0.02, 0.0), (r + 0.02, 0.055), (r + 0.05, 0.075), (r + 0.10, 0.065), (r + 0.125, 0.030),
            (r + 0.125, 0.0),
        ]
        turned(room, frame[::-1], (0, y, 0), p.hull, sides=48, tilt=90, smooth=50)
        hoop(room, r + 0.018, 0.011, (0, y, 0.050), p.gilt, sides=36, thick=4, tilt=90, detail=2)
        room.cylinder(r + 0.03, 0.03, (0, y, -0.19), p.walnut, sides=48, tilt=90)
        for s in (0.62, 0.90):
            hoop(room, s, 0.008, (0, y, -0.158), p.gilt, sides=32, thick=3, tilt=90, detail=2)
        room.box(0.010, 1.96, 0.006, (0, y - 0.98, -0.158), p.iron)
        # The porthole, with the light of the passage in it.
        hole = 1.50
        hoop(room, 0.20, 0.030, (0, hole, -0.15), p.gilt, sides=24, thick=5, tilt=90)
        glass = room.nodes('passage', passage, '#000000', 1)
        room.cylinder(0.19, 0.006, (0, hole, -0.157), glass, sides=36, tilt=90)
        for k in range(8):
            a = 45 * k
            room.ball(0.010, (0.20 * sin(a), hole + 0.20 * cos(a), -0.122), p.gilt, sides=6)
        # The wheel that opens it.
        hoop(room, 0.15, 0.013, (0, 0.92, -0.085), p.gilt, sides=24, thick=5, tilt=90)
        room.cylinder(0.030, 0.08, (0, 0.92, -0.16), p.gilt, sides=16, tilt=90)
        for k in range(3):
            a = 120 * k
            room.tube([(0, 0.92, -0.085), (0.15 * sin(a), 0.92 + 0.15 * cos(a), -0.085)], 0.008, p.gilt, sides=6)
        room.box(1.0, 0.012, 0.24, (0, 0, -0.06), p.gilt, bevel=0.004)
        for side in (-1, 1):
            board(
                room, min(side * 0.72, side * (w - 0.10)), max(side * 0.72, side * (w - 0.10)), 2.30, CORNICE - 0.09,
                p.walnut,
            )
        # Over it a lamp like half a moon.
        room.lathe(
            [(0.0, 0.0), (0.10, 0.02), (0.17, 0.07), (0.20, 0.14), (0.19, 0.14), (0.0, 0.10)], (0, 2.42, 0.03), p.gilt,
            sides=28,
        )
        board(room, -0.68, 0.68, 2.30, CORNICE - 0.09, p.walnut)
        room.lamp((0, 2.66, 0.16), 5, '#ffc182', 0.05)
        room.box(2 * w, 0.05, 0.11, (0, CORNICE, 0.055), p.dark, bevel=0.008)
        room.box(2 * w, 0.010, 0.118, (0, CORNICE - 0.010, 0.059), p.gilt, detail=3)
        frieze(room, w, p)


def passage(n):
    apart = n.add('ShaderNodeSeparateXYZ')
    n.link(n.where('Generated'), apart, 0)
    n.link(n.blend('#123a4c', '#a9e2f2', n.range(apart.outputs['Z'], 0.95, 0.15)), n.shader, 'Emission Color')
    n.shader.inputs['Emission Strength'].default_value = 0.75


def slatted_bay(room, a, b, p):
    """Slats of walnut from the floor to the cornice, and light that climbs them."""
    flutes(room, R - 0.03, 0.10, CORNICE, a, b, 0.105, 0.034, p.walnut, detail=1.4)
    with bay(room, a, b) as w:
        room.box(2 * w, 0.10, 0.12, (0, 0, 0.04), p.iron)
        room.box(2 * w, 0.010, 0.126, (0, 0.10, 0.045), p.gilt, detail=3)
        room.box(2 * w, 0.05, 0.17, (0, CORNICE, 0.055), p.dark, bevel=0.008)
        room.box(2 * w, 0.010, 0.178, (0, CORNICE - 0.010, 0.059), p.gilt, detail=3)
        frieze(room, w, p)


def round_bay(room, a, b, p):
    """Three round niches, one over the other in a slant, each with one thing in it."""
    with bay(room, a, b) as w:
        # A length of wall for each, one over the other.
        bounds = [(DADO, 1.61), (1.61, 2.08), (2.08, CORNICE)]
        cells = ((-0.36, 1.32, 0.22), (0.34, 1.845, 0.22), (-0.30, 2.36, 0.22))
        room.wall((-w, 0), (w, 0), DADO, p.dark)
        for (x, y, r), (low, high) in zip(cells, bounds):
            round_hole(room, -w, w, low, high, (x, y), r, p.walnut, sides=36)
            turned(room, [(r, -0.26), (r, 0.0)][::-1], (x, y, 0), p.plank, sides=36, tilt=90)
            room.cylinder(r + 0.01, 0.01, (x, y, -0.27), p.round, sides=36, tilt=90)
            hoop(room, r + 0.006, 0.012, (x, y, 0.004), p.gilt, sides=28, thick=4, tilt=90)
            room.lamp((x, y + 0.8 * r, -0.10), 1.3, '#ffb469', 0.02)
            room.box(2 * r * 0.72, 0.012, 0.20, (x, y - 0.70 * r, -0.14), p.plank)
        for joint, _ in bounds[1:]:
            room.box(2 * w, 0.008, 0.002, (0, joint - 0.004, 0), p.dark)
        footing(room, w, p)
        dado(room, w, p)
        x, y, r = cells[0]
        vase(room, (x, y - 0.70 * r + 0.012, -0.13), p.glaze, [(q * 0.9, h * 0.95) for q, h in JUG])
        x, y, r = cells[1]
        little_globe(room, (x, y - 0.70 * r + 0.012, -0.13), p, r=0.085)
        x, y, r = cells[2]
        with room.at((x, y - 0.70 * r + 0.012, -0.13)):
            ammonite(room, p)
        frieze(room, w, p)


def ammonite(room, p):
    """A shell of stone from a far shore, on a little stand."""
    room.box(0.09, 0.012, 0.05, (0, 0, 0), p.gilt)
    path, thick = [], []
    for k in range(33):
        a, r = 31 * k, 0.012 * math.exp(0.0021 * 31 * k)
        path.append(Vector((r * cos(a), 0.115 + r * sin(a), 0)))
        thick.append(0.36 * r)
    limb(room, path, thick, p.ivory, sides=5)


def padded_bay(room, a, b, p):
    """Behind the sofa the wall is padded, in upright rolls."""
    with bay(room, a, b) as w:
        room.wall((-w, 0), (w, 0), CORNICE, p.dark)
        footing(room, w, p)
        slats(room, 0.08 - w, w - 0.08, DADO + 0.012, 1.62, 0.012, 0.15, 0.055, p.rust)
        room.box(2 * w, 0.03, 0.10, (0, 1.62, 0.05), p.dark, bevel=0.006)
        room.box(2 * w, 0.008, 0.106, (0, 1.65, 0.053), p.gilt, detail=3)
        dado(room, w, p)
        upper(room, w, 1.78, p)
        frieze(room, w, p)


# --- the helm -------------------------------------------------------------------------------------------------------


def helm(room, p):
    """A slim console like a lectern: a stem that opens into a tilted top, with the great lever at its front."""
    with room.at((HELM[0], 0, HELM[1]), HELM_TURN):
        foot = [oval(0.30, 0.19, 0), oval(0.30, 0.19, 0.014), oval(0.285, 0.178, 0.026)]
        loft(room, foot, p.gilt, smooth=30)
        stem = ((0.215, 0.125, 0.026), (0.150, 0.092, 0.10), (0.120, 0.078, 0.26), (0.125, 0.080, 0.44),
                (0.165, 0.098, 0.60), (0.260, 0.138, 0.73), (0.390, 0.188, 0.82), (0.455, 0.215, 0.862))
        rings = []
        for a, b, y in stem:
            # The higher, the more it leans with the top.
            share = max(0, y - 0.5) / 0.36
            ring = oval(a, b, y, 32, 2.0 + 0.9 * share)
            rings.append([(u, v - share * (0.012 + w * math.tan(math.radians(13))), w) for u, v, w in ring])
        loft(room, rings, p.hull, smooth=60, detail=1.3)
        room.tube(oval(0.222, 0.131, 0.030), 0.006, p.gilt, closed=True, sides=5)
        with leaning(room, (0, 0.885, 0.0), tilt=13):
            edge = (
                (0.470, 0.225, -0.028), (0.492, 0.247, -0.012), (0.495, 0.250, 0.016), (0.486, 0.241, 0.028),
                (0.462, 0.217, 0.028), (0.460, 0.215, 0.018),
            )
            rim = [oval(a, b, y, 40, 5) for a, b, y in edge]
            loft(room, rim, p.plank, smooth=35, caps=False, detail=2)
            face = room.mesh(oval(0.461, 0.216, 0.018, 40, 5), [tuple(range(40))])
            if face.polygons[0].normal.y < 0:
                face.flip_normals()
            room.add(face, (0, 0, 0), p.lacquer, detail=2)
            console(room, p)
        lever(room, p)
        # A reading lamp on a bent neck.
        neck = [(0.40, 0.93, -0.215), (0.42, 1.10, -0.235), (0.38, 1.24, -0.20), (0.27, 1.275, -0.12)]
        room.tube(curve(neck, 5), 0.0065, p.gilt, sides=6)
        room.cylinder(0.028, 0.012, (0.40, 0.925, -0.215), p.gilt, sides=16)
        with leaning(room, (0.265, 1.272, -0.115), tilt=24, roll=22):
            turned(
                room, [(0.012, 0.030), (0.030, 0.024), (0.056, -0.012), (0.062, -0.034)][::-1], (0, 0, 0), p.gilt,
                sides=20,
            )
            turned(
                room, [(0.060, -0.033), (0.053, -0.012), (0.026, 0.020), (0.001, 0.024)][::-1], (0, 0, 0), p.opal,
                sides=20,
            )
        room.spot((0.262, 1.262, -0.112), (0.12, 0.90, 0.02), 2.6, 120, '#ffca8c', 0.03)


def console(room, p):
    """What lies in the helm's top. The spot is the middle of the top, tipped with it, and its face is at 0.018."""
    y = 0.018
    screen = 0.094
    with room.at((0.265, y, -0.045)):
        room.cylinder(screen, 0.006, (0, 0, 0), scope(room, screen), sides=36, detail=3)
        turned(
            room, [(screen + 0.013, 0), (screen + 0.012, 0.010), (screen + 0.004, 0.013), (screen, 0.006)], (0, 0, 0),
            p.gilt, sides=36, detail=2,
        )
    dials = (
        (-0.375, -0.105, 0.050, -40, '#ffd9a0'), (-0.245, -0.115, 0.050, 35, '#ffd9a0'),
        (-0.115, -0.115, 0.050, 80, '#a8fff0'), (0.040, -0.105, 0.060, 10, '#ffd9a0'),
    )
    for k, (x, z, r, hand, tint) in enumerate(dials):
        with room.at((x, y, z)):
            room.cylinder(r, 0.005, (0, 0, 0), gauge(room, ('gauge', k), r, hand, tint), sides=28, detail=3.2)
            turned(
                room, [(r + 0.010, 0), (r + 0.009, 0.010), (r + 0.003, 0.012), (r, 0.005)], (0, 0, 0), p.gilt, sides=28,
                detail=2,
            )
    lit = [room.glow(c, s) for c, s in (('#ffb45a', 0.95), ('#ffe2b0', 0.85), ('#6ff0dc', 0.8), ('#e8543a', 0.8))]
    dull = [room.paint(c, 0.35) for c in ('#d6cdbb', '#8f8a80', '#5d2a20')]
    pick = room.random
    for row in range(3):
        for k in range(9):
            mat = pick.choice(lit) if pick.random() < 0.55 else pick.choice(dull)
            room.box(0.026, 0.008, 0.015, (0.075 + 0.040 * k, y, 0.095 + 0.030 * row), mat, detail=2)
    for k in range(5):
        x = -0.40 + 0.055 * k
        room.cylinder(0.011, 0.004, (x, y, 0.02), p.gilt, sides=12, detail=2)
        room.cylinder(
            0.0035, 0.024, (x, y + 0.003, 0.02), p.ivory, top=0.005, sides=8, tilt=-22 if k in (1, 4) else 22, detail=2
        )
    for k in range(3):
        room.cylinder(0.021, 0.016, (-0.385 + 0.075 * k, y, 0.115), p.iron, top=0.018, sides=18, bevel=0.002, detail=2)
        room.box(0.003, 0.002, 0.014, (-0.385 + 0.075 * k, y + 0.016, 0.110), p.gilt, detail=2)


def lever(room, p):
    """The great lever stands in a drum at the front. The host's hand comes down on its knob."""
    turn = Matrix.Rotation(math.radians(-HELM_TURN), 3, 'Y')
    x, _, z = turn @ Vector((LEVER[0] - HELM[0], 0, LEVER[2] - HELM[1]))
    high, pivot = LEVER[1] - 0.040, Vector((x, 0.80, z - 0.060))
    r, wide = 0.112, 0.086
    # The drum: its round face in lengths, with the slot dark between two bands, and a brass rim on either side.
    for a, b, mat, out in (
        (-wide / 2, -0.014, p.hull, 0), (-0.014, 0.014, p.iron, -0.010), (0.014, wide / 2, p.hull, 0)
    ):
        us = spread(-80, 100, 16)
        put = lambda t, w: (pivot.x + w, pivot.y + (r + out) * cos(t), pivot.z + (r + out) * sin(t))
        skin(room, put, us, (a, b), mat, toward=(pivot.x, 2.5, pivot.z + 0.6), detail=2)
    for side in (-1, 1):
        middle = (pivot.x + side * wide / 2, pivot.y, pivot.z)
        points = [middle, *((middle[0], pivot.y + r * cos(t), pivot.z + r * sin(t)) for t in spread(-90, 110, 18))]
        mesh = room.mesh(points, [(0, i, i + 1) for i in range(1, len(points) - 1)])
        if mesh.polygons[0].normal.x * side < 0:
            mesh.flip_normals()
        room.add(mesh, (0, 0, 0), p.hull, detail=2)
        rim = [(middle[0], pivot.y + r * cos(t), pivot.z + r * sin(t)) for t in spread(-80, 105, 18)]
        room.tube(rim, 0.0055, p.gilt, sides=5, detail=2)
        room.cylinder(0.020, 0.010, middle, p.gilt, sides=16, roll=-90 * side, detail=2)
    long = math.hypot(high - pivot.y, z - pivot.z)
    rest = math.degrees(math.atan2(z - pivot.z, high - pivot.y))
    bar, knob = ghost(room, '#d9b06c', 0.25, 0.6), ghost(room, '#c4301c', 0.2)
    for when, tilt in (('off', rest), ('on', -44)):
        with room.moving(tuple(pivot), tilt=tilt, thing='helm', when=when):
            room.cylinder(0.0105, long - 0.02 - 0.09, (0, 0.09, 0), bar, top=0.0085, sides=10, detail=2.5)
            room.lathe([(0.016, 0), (0.018, 0.006), (0.012, 0.016)], (0, long - 0.052, 0), bar, sides=14, detail=2.5)
            room.ball(0.038, (0, long, 0), knob, sides=20, detail=2.5)


# --- the table with the ship ----------------------------------------------------------------------------------------


def table(room, p):
    x, z = TABLE
    with room.at((x, 0, z)):
        foot = [(0.235, 0), (0.235, 0.012), (0.20, 0.026), (0.10, 0.050), (0.052, 0.10), (0.036, 0.22), (0.034, 0.42),
                (0.046, 0.58), (0.085, 0.68), (0.17, 0.745), (0.215, 0.765)]
        room.lathe(foot, (0, 0, 0), p.hull, sides=30, smooth=60)
        hoop(room, 0.237, 0.007, (0, 0.008, 0), p.gilt, sides=32, thick=4)
        top = [
            (0.20, TOP - 0.052), (0.42, TOP - 0.048), (0.452, TOP - 0.036), (TABLE_R, TOP - 0.020),
            (0.452, TOP - 0.005), (0.440, TOP), (0.215, TOP),
        ]
        turned(room, top, (0, 0, 0), p.serpentine, sides=64, smooth=35, detail=2.2)
        hoop(room, TABLE_R - 0.001, 0.0065, (0, TOP - 0.021, 0), p.gilt, sides=48, thick=4, detail=2)
        # The well with the lenses.
        turned(
            room, [(0.222, TOP), (0.218, TOP + 0.005), (0.206, TOP + 0.005), (0.196, TOP - 0.012)], (0, 0, 0), p.gilt,
            sides=48, detail=2,
        )
        disc(room, 0.198, (0, TOP - 0.012, 0), p.lacquer, sides=48, detail=2)
        lens = room.glow('#6ff0dc', 0.85)
        for k in range(12):
            at = spot(30 * k, 0.150, TOP - 0.012)
            room.cylinder(0.026, 0.008, at, p.gilt, sides=10, detail=2)
            room.ball(0.018, (at[0], at[1] + 0.008, at[2]), lens, sides=7, squash=0.6, detail=2)
        room.lathe([(0.082, 0), (0.080, 0.010), (0.068, 0.014)], (0, TOP - 0.012, 0), p.gilt, sides=32, detail=2)
        room.ball(0.066, (0, TOP - 0.004, 0), lens, sides=20, squash=0.35, detail=2)
        # What raises the shield: a dome of glass on a short stem, which the hand covers.
        dx, dz = TOUCH[0] - x, TOUCH[2] - z
        high = TOUCH[1] - 0.006 - TOP
        room.lathe(
            [
                (0.032, 0), (0.030, 0.008), (0.012, 0.018), (0.011, high - 0.045), (0.034, high - 0.030),
                (0.036, high - 0.022),
            ],
            (dx, TOP, dz), p.gilt, sides=20, detail=2,
        )
        room.ball(0.031, (dx, TOP + high - 0.022, dz), lens, sides=18, squash=0.70, detail=2)
        room.lamp((0, 1.05, 0), 1.6, '#6ff0dc', 0.15)


# --- where people sit -----------------------------------------------------------------------------------------------

# The sofa is part of a ring round a point this far before it.
BEND = 2.3


def bolster(room, outline, start, end, soft, mat, steps=8, puff=0.0, **how):
    """Something padded along the sofa's curve, from its outline as (distance before the sofa's middle, height), with
    round ends."""
    middle = Vector((sum(b for b, _ in outline), sum(y for _, y in outline))) / len(outline)
    # At its ends the outline grows to its full size over a quarter of a circle.
    edge = [(math.degrees(soft * (1 - cos(a)) / BEND), soft * (1 - sin(a))) for a in (0, 30, 60)]
    flat = math.degrees(soft / BEND)
    stations = [(start + along, inset) for along, inset in edge]
    stations += [(t, 0.0) for t in spread(start + flat, end - flat, steps)]
    stations += [(end - along, inset) for along, inset in reversed(edge)]
    rings = []
    for t, inset in stations:
        share = (t - start) / (end - start)
        ring = []
        for b, y in outline:
            q = Vector((b, y))
            way = middle - q
            q += way.normalized() * min(inset, 0.9 * way.length)
            if puff:
                q -= way.normalized() * puff * max(0, 1 - (2 * share - 1) ** 2)
            r = BEND - q.x
            ring.append((r * sin(t), q.y, BEND - r * cos(t)))
        rings.append(ring)
    return loft(room, rings, mat, smooth=60, **how)


def rounded(b0, b1, y0, y1, r, steps=3):
    """The outline of a cushion from its sides."""
    points = []
    for cb, cy, first in ((b1 - r, y1 - r, 0), (b0 + r, y1 - r, 90), (b0 + r, y0 + r, 180), (b1 - r, y0 + r, 270)):
        points += [(cb + r * cos(first + t), cy + r * sin(first + t)) for t in spread(0, 90, steps)]
    return points


def sofa(room, p):
    """Curved, low and deep, with a buttoned back, on a plinth of walnut and feet of brass."""
    wide = 19.4
    with room.at((SOFA[0], 0, SOFA[1]), SOFA_TURN):
        put = lambda t, b, y: ((BEND - b) * sin(t), y, BEND - (BEND - b) * cos(t))
        bolster(room, rounded(-0.40, 0.40, 0.10, 0.155, 0.015, 2), -wide + 0.6, wide - 0.6, 0.02, p.plank)
        for t in (-wide + 2.2, 0, wide - 2.2):
            for b in (-0.33, 0.35):
                x, _, z = put(t, b, 0)
                room.cylinder(0.014, 0.10, (x, 0, z), p.gilt, top=0.020, sides=10)
        bolster(room, rounded(-0.42, 0.43, 0.155, 0.30, 0.045), -wide, wide, 0.05, p.blue, steps=9)
        for k in range(3):
            a, b = -wide + 0.4 + k * (2 * wide - 0.8) / 3, -wide + 0.4 + (k + 1) * (2 * wide - 0.8) / 3
            bolster(
                room, rounded(-0.24, 0.455, 0.304, 0.450, 0.055), a + 0.06, b - 0.06, 0.05, p.blue, steps=5, puff=0.006,
                detail=1.2,
            )
        # The back: a padded wall that is lower at its ends, and its front in diamonds between the buttons.
        ends = lambda t: 0.80 - 0.16 * abs(t / wide) ** 4
        rings = []
        for t, inset in [
            (-wide, 0.05), (-wide + 0.35, 0.018), (-wide + 0.95, 0),
            *((q, 0) for q in spread(-wide + 2.4, wide - 2.4, 10)), (wide - 0.95, 0), (wide - 0.35, 0.018),
            (wide, 0.05),
        ]:
            top = ends(t) - inset
            shape = [
                (-0.42 + inset, 0.30), (-0.43 + inset, 0.45), (-0.42 + inset, top - 0.07), (-0.385, top - 0.015),
                (-0.33, top), (-0.275, top - 0.015), (-0.245 - inset, top - 0.06), (-0.235 - inset, 0.45),
                (-0.235 - inset, 0.30),
            ]
            rings.append([put(t, b, y) for b, y in shape])
        loft(room, rings, p.blue, smooth=60)
        columns, rows = 11, 2.5

        def buttoned(u, v):
            t = (2 * u - 1) * (wide - 0.8)
            y = 0.43 + (ends(t) - 0.055 - 0.43) * v
            i, j = u * columns, v * rows
            swell = abs(cos(90 * (i + j)) * cos(90 * (i - j))) ** 0.55
            edge = min(1, 9 * min(u, 1 - u, v * 0.8, (1 - v) * 0.8))
            return put(t, -0.238 + 0.045 * swell * edge + 0.006, y)

        skin(room, buttoned, spread(0, 1, 44), spread(0, 1, 10), p.blue, toward=(0, 0.6, 2), smooth=80, detail=1.3)
        for j in (1, 2):
            for i in range(1, columns):
                if (i + j) % 2:
                    x, y, z = buttoned(i / columns, min(0.97, j / rows))
                    room.ball(0.011, (x, y, z + 0.004), p.seam, sides=8, squash=1, detail=2)
        # Cushions, one slumped against the next.
        with leaning(room, put(-13.6, -0.10, 0.452), turn=26, tilt=-22, roll=3):
            cushion(room, 0.46, 0.44, 0.20, (0, 0, 0), p.rust, dent=0.03, detail=1.3)
        with leaning(room, put(-8.6, -0.03, 0.452), turn=10, tilt=-30, roll=-5):
            cushion(room, 0.38, 0.36, 0.17, (0, 0, 0), p.ochre, dent=0.02, detail=1.3)
        with leaning(room, put(14.6, -0.10, 0.462), turn=-26, tilt=-20, roll=-7):
            cushion(room, 0.46, 0.44, 0.20, (0, 0, 0), p.cream, dent=0.08, detail=1.3)
        throw(room, put, ends, p)


def throw(room, put, ends, p):
    """A blanket somebody left over the back, with a fringe."""
    path = [
        (-0.455, 0.36), (-0.452, 0.60), (-0.445, 0.76), (-0.40, 0.815), (-0.33, 0.828), (-0.262, 0.812),
        (-0.205, 0.755), (-0.180, 0.64), (-0.165, 0.52), (-0.13, 0.472), (-0.02, 0.466), (0.16, 0.468),
        (0.30, 0.470), (0.41, 0.462), (0.478, 0.425), (0.493, 0.33), (0.495, 0.26),
    ]
    line = [Vector((b, y, 0)) for b, y in path]

    def fold(k, u):
        b, y, _ = line[k]
        t = 9.6 + 6.4 * (u - 0.5) + 0.7 * math.sin(k * 0.46 + 1)
        ripple = 0.007 * math.sin(u * 19 + k * 0.24) * min(1, 0.3 + abs(k - 7) / 5)
        drop = ends(9.6) - 0.80
        return put(
            t, b + (ripple if y < 0.74 and b > 0.45 or b < -0.2 else 0),
            y + ripple * (b > -0.2 and b < 0.45) + 0.004 + (drop if y > 0.7 else 0),
        )

    cloth = skin(room, fold, range(len(line)), spread(0, 1, 11), p.wool, toward=(0, 3, 0.4), smooth=70, detail=1.2)
    thick = cloth.modifiers.new('thick', 'SOLIDIFY')
    thick.thickness, thick.offset = 0.008, 0
    points, faces = [], []
    for u in spread(0.01, 0.99, 34):
        x, y, z = fold(len(line) - 1, u)
        first = len(points)
        points += [
            (x - 0.003, y, z + 0.002), (x + 0.003, y, z + 0.002), (x + 0.002, y - 0.05, z + 0.004),
            (x - 0.002, y - 0.05, z + 0.004),
        ]
        faces.append((first, first + 3, first + 2, first + 1))
    room.add(room.mesh(points, faces), (0, 0, 0), p.wool, detail=1.5)


def side_table(room, p):
    """By the sofa: a drink and a book that somebody means to come back to."""
    with room.at((-3.98, 0, 1.52)):
        room.lathe(
            [(0.15, 0), (0.15, 0.010), (0.04, 0.026), (0.016, 0.06), (0.014, 0.44), (0.05, 0.488)], (0, 0, 0), p.gilt,
            sides=28,
        )
        turned(
            room, [(0.0, 0.488), (0.205, 0.490), (0.222, 0.502), (0.216, 0.514), (0.0, 0.516)], (0, 0, 0), p.stone,
            sides=40, detail=1.3,
        )
        room.box(0.15, 0.030, 0.21, (-0.05, 0.516, 0.02), room.paint('#7a2f22', 0.55), turn=24, bevel=0.003)
        room.box(0.142, 0.022, 0.202, (-0.048, 0.520, 0.021), p.cream, turn=24)
        room.box(0.13, 0.022, 0.19, (-0.045, 0.546, 0.015), room.paint('#28485f', 0.55), turn=8, bevel=0.003)
        room.lathe(
            [(0.032, 0), (0.036, 0.004), (0.040, 0.085), (0.037, 0.085), (0.034, 0.012), (0, 0.010)],
            (0.10, 0.516, -0.06), p.ivory, sides=18, detail=1.5,
        )
        disc(room, 0.036, (0.10, 0.516 + 0.050, -0.06), room.paint('#a4501c', 0.1), sides=18, detail=1.5)


def arc_lamp(room, p):
    """A tall lamp that leans over the sofa from behind it."""
    base = (-4.12, -0.88)
    room.cylinder(0.17, 0.05, (base[0], 0, base[1]), p.stone, sides=32, bevel=0.008)
    path = [
        (base[0], 0.05, base[1]), (base[0] - 0.02, 1.10, base[1] + 0.02), (base[0] + 0.03, 1.90, base[1] + 0.22),
        (-3.86, 2.26, -0.30), (-3.56, 2.30, 0.12), (-3.36, 2.17, 0.36),
    ]
    room.tube(curve(path, 5), 0.011, p.gilt, sides=6)
    with leaning(room, (-3.34, 2.15, 0.38), turn=60, tilt=10):
        shade = [(0.177 * sin(a), 0.172 * cos(a) - 0.115) for a in (8, 22, 36, 50, 64, 78, 90)]
        turned(room, shade[::-1], (0, 0, 0), p.gilt, sides=26)
        turned(room, [(r - 0.004, y - 0.002) for r, y in shade[:-1]] + [(0.174, -0.115)], (0, 0, 0), p.opal, sides=26)
        room.ball(0.045, (0, -0.045, 0), p.opal, sides=12)
    room.spot((-3.34, 2.08, 0.38), (-3.42, 0.0, 0.34), 30, 105, '#ffc484', 0.06)


def armchair(room, at, turn, cloth, p):
    """A low tub of walnut, padded inside, that turns on a foot of brass."""
    with room.at((at[0], 0, at[1]), turn):
        room.lathe(
            [(0.24, 0), (0.24, 0.010), (0.06, 0.028), (0.028, 0.05), (0.028, 0.20), (0.16, 0.235)], (0, 0, 0), p.gilt,
            sides=26,
        )
        turns = spread(-128, 128, 18)
        high = lambda t: 0.76 - 0.23 * (abs(t) / 128) ** 1.6
        put = lambda t, r, y: (r * sin(t), y, -r * cos(t))

        def closing(t):
            return max(0.0, abs(t) - 118) / 10

        shell, pad = [], []
        for t in turns:
            c, top = closing(t), high(t)
            shell.append(
                [
                    put(t, r, y)
                    for r, y in (
                        (0.335, 0.26), (0.365, top - 0.10), (0.372, top - 0.012), (0.392, top - 0.012),
                        (0.402, top - 0.10), (0.385, 0.36), (0.30, 0.225), (0.27, 0.235),
                    )
                ]
            )
            deep = 0.075 * (1 - 0.55 * c)
            pad.append(
                [
                    put(t, r, y)
                    for r, y in (
                        (0.335, 0.28), (0.366, top - 0.05), (0.362, top + 0.012), (0.335, top + 0.024),
                        (0.366 - deep, top - 0.01), (0.350 - deep, top - 0.12), (0.330 - deep, 0.30),
                    )
                ]
            )
        loft(room, shell, p.plank, smooth=50)
        loft(room, pad, cloth, smooth=70)
        room.lathe([(0.0, 0.215), (0.28, 0.225), (0.33, 0.26), (0.30, 0.30), (0.0, 0.30)], (0, 0, 0), p.plank, sides=24)
        seat = [(0.0, 0.30), (0.27, 0.30), (0.292, 0.325), (0.296, 0.375), (0.27, 0.412), (0.16, 0.428), (0.0, 0.432)]
        room.lathe(seat, (0, 0, 0.02), cloth, sides=26, smooth=60)


# --- the planter ----------------------------------------------------------------------------------------------------


def planter(room, p):
    x, z = TREE
    pick = room.random
    with room.at((x, 0, z)):
        bowl = [
            (0.24, 0), (0.25, 0.012), (0.33, 0.08), (0.425, 0.22), (0.455, 0.36), (0.450, 0.432), (0.442, BED),
            (0.422, BED), (0.415, 0.40),
        ]
        turned(room, bowl, (0, 0, 0), p.stoneware, sides=40, smooth=50)
        for r, y in ((0.4575, 0.345), (0.446, BED - 0.004)):
            hoop(room, r, 0.006, (0, y, 0), p.gilt, sides=36, thick=4, detail=2)
        mound = lambda px, pz: 0.055 * max(0, 1 - (px * px + pz * pz) / 0.18)
        height = lambda px, pz: 0.415 + mound(px, pz) + 0.022 * noise.noise((px * 7, pz * 7, 1.7))
        put = lambda t, r: (r * sin(t), height(r * sin(t), r * cos(t)), r * cos(t))
        skin(
            room, put, spread(0, 360, 36), (0.001, 0.08, 0.16, 0.24, 0.32, 0.38, 0.418), p.moss, toward=(0, 4, 0),
            detail=1.2,
        )
        for _ in range(9):
            a, r, size = pick.uniform(0, 360), pick.uniform(0.18, 0.36), pick.uniform(0.028, 0.075)
            pebble(room, (r * sin(a), height(r * sin(a), r * cos(a)) + 0.10 * size, r * cos(a)), size, p.rock)
        tree(room, p)


def pebble(room, at, size, mat):
    """A stone that water has rounded."""
    seed = room.random.uniform(0, 90)
    rings = []
    for v in spread(-80, 80, 6):
        ring = []
        for u in spread(0, 360, 9)[:-1]:
            way = Vector((cos(v) * sin(u), 0.62 * sin(v), cos(v) * cos(u)))
            ring.append(way * size * (1 + 0.35 * noise.noise(way * 1.6 + Vector((seed, 0, 0)))))
        rings.append(ring)
    return loft(room, rings, mat, at=at, smooth=60, turn=room.random.uniform(0, 360))


def tree(room, p):
    """Small, old and bent, with its leaves in clouds at the ends of its branches."""
    trunk = curve(
        [
            (0.05, 0.42, 0.02), (-0.03, 0.60, 0.04), (-0.13, 0.80, 0.00), (-0.06, 1.02, -0.06), (0.08, 1.20, -0.04),
            (0.10, 1.42, 0.03), (0.02, 1.62, 0.05),
        ],
        5,
    )
    count = len(trunk)
    limb(
        room, trunk, [0.062 * (1 - 0.72 * i / (count - 1)) + 0.030 * max(0, 1 - i / 4) for i in range(count)], p.bark,
        sides=9, detail=1.3,
    )
    for a in (20, 140, 250):
        root = curve(
            [
                (0.05, 0.50, 0.02), (0.05 + 0.10 * sin(a), 0.455, 0.02 + 0.10 * cos(a)),
                (0.05 + 0.20 * sin(a), 0.425, 0.02 + 0.20 * cos(a)),
            ],
            3,
        )
        limb(room, root, [0.034 - 0.024 * i / (len(root) - 1) for i in range(len(root))], p.bark, sides=6)
    # Each branch: where along the trunk it leaves, where its cloud is, and how large that is.
    crown = (
        (12, (-0.33, 1.18, 0.10), 0.20), (15, (0.36, 1.30, -0.22), 0.19), (18, (-0.20, 1.52, -0.30), 0.20),
        (20, (0.40, 1.56, 0.18), 0.21), (23, (-0.30, 1.72, 0.16), 0.22), (26, (0.16, 1.82, -0.16), 0.22),
        (29, (0.02, 1.96, 0.08), 0.23), (24, (0.10, 1.60, 0.36), 0.17),
    )
    leaves = []
    leaves = []
    for start, end, size in crown:
        here, end = trunk[start], Vector(end)
        mid = here.lerp(end, 0.55) + Vector((0, -0.05, 0))
        path = curve([here, mid, end - Vector((0, 0.03, 0))], 4)
        limb(room, path, [0.020 - 0.014 * i / (len(path) - 1) for i in range(len(path))], p.bark, sides=6)
        for _ in range(3):
            tip = end + Vector(
                (room.random.uniform(-1, 1), room.random.uniform(-0.1, 0.35), room.random.uniform(-1, 1))
            ) * size * 0.75
            room.tube([path[-3], path[-2].lerp(tip, 0.5), tip], 0.0045, p.bark, sides=3)
        leaves += cloud(room, end, size, round(2350 * size * size))
    foliage(room, leaves, p.leaf, detail=0.8)


def cloud(room, middle, size, count):
    """Leaves all over a flat cloud, each pointing out of it and up: (where, which way, how long)."""
    pick, out = room.random, []
    for _ in range(count):
        a, v = pick.uniform(0, 360), pick.uniform(-0.45, 1)
        level = math.sqrt(max(0, 1 - v * v))
        way = Vector((level * sin(a), v, level * cos(a)))
        reach = size * pick.uniform(0.55, 1.0)
        spot = middle + Vector((way.x * reach, way.y * reach * 0.48, way.z * reach))
        lean = (way + Vector((pick.uniform(-0.7, 0.7), pick.uniform(0.1, 0.9), pick.uniform(-0.7, 0.7)))).normalized()
        out.append((spot, lean, pick.uniform(0.046, 0.078)))
    return out


def foliage(room, leaves, mat, **how):
    """All of them one part. Each is a small diamond bent along its rib, with a front and a back of its own."""
    points, faces = [], []
    for root, way, long in leaves:
        side = way.cross(Vector((room.random.uniform(-0.6, 0.6), 1, room.random.uniform(-0.6, 0.6)))).normalized()
        up = side.cross(way).normalized()
        belly, half = root + long * (0.45 * way + 0.06 * up), 0.30 * long * side
        shape = [root, belly + half, root + long * (way - 0.10 * up), belly - half]
        # Both are folded along the rib. Else each would lie half under the other, in its shadow.
        for off, order in ((0.0004, (0, 1, 2, 3)), (-0.0004, (0, 3, 2, 1))):
            first = len(points)
            points += [q + up * off for q in shape]
            a, b, c, d = (first + i for i in order)
            faces += [(a, b, c), (a, c, d)]
    return room.add(room.mesh(points, faces), (0, 0, 0), mat, **how)


# --- on the sill ----------------------------------------------------------------------------------------------------


@contextmanager
def on_sill(room, angle, r=4.45):
    with room.at(spot(angle, r, SILL), -angle):
        yield


def sill_lamp(room, angle, p, r=4.42, size=0.085):
    """A ball of opal glass on a foot of brass."""
    with on_sill(room, angle, r):
        room.lathe(
            [(0.060, 0), (0.060, 0.008), (0.020, 0.018), (0.013, 0.05), (0.030, 0.075), (0.046, 0.085)], (0, 0, 0),
            p.gilt, sides=18, detail=2,
        )
        room.ball(size, (0, 0.078 + size, 0), p.opal, sides=20, detail=2)
        room.lamp((0, 0.085 + size, 0), 2.6, '#ffc078', size)


def pile(room, at, p, turn=0):
    """Three books, and the cup of whoever was reading."""
    with room.at(at, turn):
        for k, (w, d, color, lie) in enumerate(
            ((0.24, 0.17, '#7a2f22', 6), (0.22, 0.16, '#c2a56a', -9), (0.20, 0.15, '#28485f', 12))
        ):
            room.box(w, 0.026, d, (0, 0.027 * k, 0.02), room.paint(color, 0.55), turn=lie, bevel=0.003, detail=2)
        room.lathe(
            [(0.026, 0), (0.036, 0.02), (0.039, 0.062), (0.036, 0.062), (0.033, 0.022), (0, 0.018)],
            (0.01, 0.081, 0.02), p.ivory, sides=16, detail=2,
        )
        hoop(room, 0.022, 0.0045, (0.056, 0.115, 0.02), p.ivory, sides=12, thick=4, tilt=90, detail=2)


def fern(room, at, p, size=1.0, pot=None):
    """Long leaves that fall over the rim of their pot."""
    pick = room.random
    with room.at(at):
        with leaning(room, (0, 0, 0)):
            rim = [(0.050, 0), (0.078, 0.02), (0.094, 0.09), (0.092, 0.135), (0.083, 0.135), (0.080, 0.11), (0, 0.11)]
            room.lathe([(size * r, size * y) for r, y in rim], (0, 0, 0), pot or p.glaze, sides=20, detail=2)
        points, faces = [], []
        for k in range(20 if size > 1.5 else 16):
            a, long = 137.5 * k, size * pick.uniform(0.15, 0.27)
            rise, wide = pick.uniform(28, 82), size * pick.uniform(0.014, 0.022)
            out, side = Vector((sin(a), 0, cos(a))), Vector((cos(a), 0, -sin(a)))
            here, rows = Vector((0, 0.115 * size, 0)) + 0.03 * size * out, []
            for i in range(6):
                t = i / 5
                half = wide * math.sin(math.pi * min(1, 0.12 + 0.88 * t)) ** 0.8
                up = rise - 105 * t * t
                lift = Vector((0, 1, 0)) * cos(up) - out * sin(up)
                rows.append(
                    [
                        (here - side * half + lift * half * 0.5, lift), (here, lift),
                        (here + side * half + lift * half * 0.5, lift),
                    ]
                )
                here = here + (out * cos(up) + Vector((0, sin(up), 0))) * long / 5
            for off, back in ((0.0005, False), (-0.0005, True)):
                first = len(points)
                points += [q + lift * off for row in rows for q, lift in row]
                for i in range(5):
                    for j in range(2):
                        n = first + 3 * i + j
                        for face in ((n, n + 1, n + 4), (n, n + 4, n + 3)):
                            faces.append(face[::-1] if back else face)
        mesh = room.mesh(points, faces)
        # The first of the two sides looks up.
        if mesh.polygons[0].normal.y < 0:
            mesh.flip_normals()
        room.add(mesh, (0, 0, 0), p.leaf, smooth=60, detail=1.6)


def armillary(room, at, p):
    """A little world inside its rings."""
    with room.at(at):
        room.lathe([(0.044, 0), (0.044, 0.008), (0.012, 0.018), (0.009, 0.06)], (0, 0, 0), p.gilt, sides=16, detail=2)
        for tilt, turn in ((90, 20), (66, 110), (14, 0)):
            hoop(room, 0.085, 0.005, (0, 0.145, 0), p.gilt, sides=20, thick=3, tilt=tilt, turn=turn, detail=2)
        room.ball(0.030, (0, 0.145, 0), p.clay, sides=12, detail=2)


def seat_mat(room, start, end, mat, **how):
    """A mat for the window seat: padded like the sofa, sewn through in two lines so that it swells between them, with a
    cord in the seam round its upper edge."""
    near, far, low, high, r = 4.145, 4.770, SILL + 0.001, SILL + 0.052, 0.022
    # Its outline, from the window over the top to the front: the middle of each round edge, and the way out from there.
    edge = [(far - r, high - r, 0), (far - r, high - r, 45), (far - r, high - r, 90), (4.56, high - r, 90)]
    edge += [(4.35, high - r, 90), *((near + r, high - r, a) for a in (90, 125, 165)), (near + r, low + r, 185)]
    edge += [(near + r, low + r, 230), (near + r, low + r, 270), (far - r, low + r, 270)]
    # Along it, a third at a time: how far it is drawn in at its ends, and how far it swells.
    third, metre = (end - start) / 3, math.degrees(1 / 4.46)
    ends = [(metre * r * (1 - cos(a)), r * (1 - sin(a)), 0.1) for a in (0, 30, 60)] + [(metre * r, 0, 0.3)]
    ends += [(third * share, 0, swell) for share, swell in ((0.3, 0.85), (0.7, 0.85), (0.93, 0), (1, -0.9))]
    stations = ends + [(third * share, 0, swell) for share, swell in ((1.07, 0), (1.3, 0.85), (1.7, 0.85), (1.93, 0))]
    stations += [(3 * third - t, inset, swell) for t, inset, swell in reversed(ends)]
    rings = []
    for t, inset, swell in stations:
        ring = []
        for q, y, a in edge:
            flat = 1 - abs(2 * (q - near) / (far - near) - 1) ** 4
            grow = r - inset + (0.012 * swell * (0.4 + 0.6 * flat) if a < 180 else 0)
            ring.append(spot(start + t, q + grow * cos(a), y + grow * sin(a)))
        rings.append(ring)

    def seams(n):
        times, plus = lambda a, b: n.math('MULTIPLY', a, b), lambda a, b: n.math('ADD', a, b)
        apart = n.add('ShaderNodeSeparateXYZ')
        n.link(n.where(), apart, 0)
        x, y, z = (apart.outputs[axis] for axis in 'XYZ')
        away = n.math('SQRT', plus(times(x, x), times(z, z)))
        # Metres along it, from its middle, and how far from there its ends begin to turn down.
        along = plus(times(n.math('ARCTAN2', x, times(z, -1)), 4.46), -(start + end) / 2 / metre)
        turn = 1.5 * third / metre - r
        # How far it is to the nearest of the three edges, over the bend of each, and to the nearer of the two lines.
        cord = 1.0
        for inside in (plus(away, -near - r), plus(along, turn), plus(times(along, -1), turn)):
            bend = n.math('ARCTAN2', plus(y, r - high), times(inside, -1))
            cord = n.math('MINIMUM', cord, times(n.math('ABSOLUTE', plus(bend, -math.radians(52))), r))
        thread = n.math('ABSOLUTE', plus(n.math('ABSOLUTE', along), -0.5 * third / metre))
        cord, thread = n.range(cord, 0.0015, 0.005, 1, 0), n.range(thread, 0.001, 0.008, 1, 0)
        return plus(times(cord, 0.003), times(thread, -0.003)), n.range(n.math('MAXIMUM', cord, thread), 0, 1, 1, 0.6)

    return loft(room, rings, sewn(room, mat, (start, end), seams), smooth=60, **how)


def on_the_sill(room, p):
    """What people have left on the window seat. A phone sees no more of it than lies beside the two middle ribs."""
    sill_lamp(room, -15.6, p)
    with on_sill(room, -18.6):
        pile(room, (0, 0, 0), p, 10)
    with on_sill(room, 15.8):
        fern(room, (0, 0, 0), p, 1.25)
    with on_sill(room, 19.0, 4.40):
        armillary(room, (0, 0, 0), p)
    with on_sill(room, -7.9, 4.36):
        room.lathe(
            [(0.045, 0), (0.052, 0.006), (0.062, 0.05), (0.058, 0.05), (0.050, 0.012), (0, 0.010)], (0, 0, 0), p.gilt,
            sides=18, detail=2,
        )
    # At the far ends larger plants, which close the picture at its sides.
    with on_sill(room, -59.5, 4.50):
        fern(room, (0, 0, 0), p, 2.3, p.clay)
    with on_sill(room, 60.0, 4.52):
        fern(room, (0, 0, 0), p, 2.0, p.hull)
    # Mats and cushions, for those who sit there and look out. The cushions lean on the glass, or on one another.
    for a, b, mat in ((36.2, 52.8, p.rust), (-52.8, -36.2, p.blue)):
        seat_mat(room, a, b, mat, detail=2.2)
    for angle, r, rest, size, mat, dent, turn, tilt, roll in (
        (-27.8, 4.59, 0.004, 0.45, p.rust, 0.03, 6, -19, 4), (-23.4, 4.50, 0.004, 0.42, p.ochre, 0.05, 13, -26, -6),
        (25.5, 4.585, 0.004, 0.44, p.ochre, 0.03, -12, -20, 3), (49.6, 4.44, 0.05, 0.43, p.blue, 0.02, 18, -24, 3),
        (45.0, 4.59, 0.05, 0.45, p.cream, 0.05, -2, -20, -8), (-49.6, 4.585, 0.05, 0.44, p.ochre, 0.05, -16, -20, -3),
    ):
        # So low that hardly any of its lower edge is in the air.
        low = rest - 0.006 - 0.35 * size * abs(sin(roll))
        with on_sill(room, angle, r):
            with leaning(room, (0, low, 0), turn=turn, tilt=tilt, roll=roll):
                cushion(room, size, size - 0.02, 0.24, (0, 0, 0), mat, dent=dent, rest=SILL + rest, detail=2.2)


# --- lights ---------------------------------------------------------------------------------------------------------


def unseen(light):
    """For a lamp that has a glass of its own, or stands far outside the window. In what is polished it would be one hot
    spot, with stray bright dots round it."""
    light.visible_glossy = False
    light.data.cycles.use_multiple_importance_sampling = False


def lights(room):
    warm = '#ffd2a0'
    for k in range(16):
        # Between the bands, which would be white so near to it.
        unseen(room.lamp(spot(22.5 * k + 11.25, RING, RING_Y - 0.06), 13, warm, 0.09))
    for k in range(6):
        unseen(room.lamp(spot(60 * k + 30, 1.32, 3.80), 7, warm, 0.09))
    # Hidden under the sill, and behind the lip over the window.
    for k in range(PANES * 2):
        a = -SPAN + (k + 0.5) * STEP / 2
        hidden = room.panel_light(spot(a, 4.13, 0.440), spot(a, 4.17, 0.0), 1.6, 0.72, 0.03, '#ffab5e')
        # In the polished floor it would be no more than a band of noise.
        hidden.visible_glossy = False
        room.panel_light(spot(a, 4.47, 4.285), spot(a, 3.9, 4.6), 0.9, 0.80, 0.04, '#ffb877')
    # On the cornice, washing the wall over it.
    for a, b in zip(BACK, BACK[1:]):
        m, half = (a + b) / 2, (b - a) / 2
        r, wide = R * cos(half) - 0.10, 2 * R * sin(half) - 0.4
        room.panel_light(spot(m, r, CORNICE + 0.07), spot(m, r + 0.08, HIGH), 1.4 * wide, wide, 0.05, '#ffb877')
    # At the foot of the slats, behind the tree.
    for a in (84, 89, 94):
        room.spot(spot(a, 4.30, 0.12), spot(a, 4.62, 2.6), 9, 80, '#ffb062', 0.03)

    with room.layer('hole'):
        gas = room.lamp((-1.3, 5.9, -13.5), 40000, '#ffb365', 0.20)
        unseen(gas)
        # What shines in the floor is the whole width of the gas.
        room.panel_light((-0.5, 2.6, -7.6), (0, 1.0, 0), 75, 7, 1.6, '#ffb365')
    with room.layer('helm'):
        planet = room.panel_light((-4.6, 5.6, -12.5), (0, 0.6, 0), 11000, 1.6, 1.6, '#a6d0ff')
        unseen(planet)
        room.panel_light((-1.8, 2.8, -7.6), (0, 1.0, 0), 55, 7, 2.4, '#a6d0ff')
    with room.layer('shield'):
        for a in (-56, -28, 0, 28, 56):
            room.panel_light(spot(a, 6.0, 2.4), spot(a, 0, 1.2), 16, 2.6, 3.4, '#6ff0dc')
        x, z = TABLE
        room.lamp((x, 1.15, z), 12, '#6ff0dc', 0.2)


def build(room):
    room.eye, room.target = (0, 1.6, 2.9), (0, 1.54, 0)
    room.inside = (-3.4, -3.6, 3.4, 3.4)
    room.headroom = None
    bpy.context.scene.cycles.caustics_reflective = False
    p = palette(room)

    for angle in POSTS:
        rib(room, angle, POST, p)
    for angle in BACK[1:-1]:
        rib(room, angle, WALL_POST, p)
    panes(room, p)
    sill(room, p)
    lintel(room, p)
    ceiling(room, p)
    ring_lamp(room, p)
    floor(room, p)

    with finely(room, 0.8):
        spans = list(zip(BACK, BACK[1:]))
        slatted_bay(room, *spans[0], p)
        bar(room, *spans[1], p)
        shelf_bay(room, *spans[2], p, 0)
        picture_bay(room, *spans[3], p)
        door(room, p)
        round_bay(room, *spans[5], p)
        shelf_bay(room, *spans[6], p, 1)
        slatted_bay(room, *spans[7], p)
        padded_bay(room, *spans[8], p)

    helm(room, p)
    table(room, p)
    sofa(room, p)
    side_table(room, p)
    arc_lamp(room, p)
    armchair(room, (1.50, 3.70), 180 + 24, p.rust, p)
    armchair(room, (-1.50, 3.70), 180 - 24, p.blue, p)
    # A piece of its own. With it the rest would be so close to 65,536 corners that a little more cuts it in two.
    with room.moving((0, 0, 0)):
        planter(room, p)
    on_the_sill(room, p)
    lights(room)
    sharpen(room)
    for mat in room.materials.values():
        # What shines here is small or weak: light looked for on it would be more noise than light.
        mat.cycles.emission_sampling = 'NONE'
    room.sky('#0a1224', 0.3)
