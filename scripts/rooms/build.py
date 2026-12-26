"""Builds one room of the app, from its script beside this one.

    /Applications/Blender*.app/Contents/MacOS/Blender -b --factory-startup -P scripts/rooms/build.py -- kitchen --look

--look            pictures of the room as the app's camera sees it, in a few seconds each. Nothing is baked.
--desktop         with --look: as a computer shows it. Phones and headsets bend the colours, a computer does not.
--eye x,y,z --to x,y,z   the same from somewhere else. Repeat them together for more pictures.
--bake            bakes the light into one texture and writes the .glb. Takes minutes.
--draft           a small, rough bake, for a first try in the app.
--out DIR         where to write. assets/environments for --bake, or a folder of your own.
--size --samples --quality   of the baked texture, 4096, 96 and 82. --look takes 48 samples if you name no number.
--layer-size      of the picture each `layer` of the room's light is baked to, 2048.
--lit fire,moon   with --look: only these layers are on, besides the room's own light. Without it, all of them are.
--far             with --bake: draws only what stands `far` off, and writes its numbers into the room's .glb, whose
                  models and light stay as they are.
--far-size        of that picture, 4096 across.
"""

import argparse
import importlib.util
import json
import math
import os
import struct
import subprocess
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

here = os.path.dirname(os.path.abspath(__file__))
sys.dont_write_bytecode = True
sys.path.insert(0, here)
from kit import AXES, Room  # noqa: E402

args = argparse.ArgumentParser()
args.add_argument('name')
args.add_argument('--look', action='store_true')
args.add_argument('--desktop', action='store_true')
args.add_argument('--bake', action='store_true')
args.add_argument('--draft', action='store_true')
args.add_argument('--eye', action='append', default=[])
args.add_argument('--to', action='append', default=[])
args.add_argument('--out')
args.add_argument('--size', type=int, default=4096)
args.add_argument('--samples', type=int)
args.add_argument('--quality', type=int, default=82)
args.add_argument('--layer-size', type=int, default=2048)
args.add_argument('--lit')
args.add_argument('--far', action='store_true')
args.add_argument('--far-size', type=int, default=4096)
args.add_argument('--fov', type=float, default=50)
opts = args.parse_args(sys.argv[sys.argv.index('--') + 1 :])
look_samples, opts.samples = opts.samples or 48, opts.samples or 96
if opts.draft:
    opts.bake, opts.size, opts.samples = True, min(opts.size, 1024), min(opts.samples, 24)
    opts.layer_size, opts.far_size = min(opts.layer_size, 512), min(opts.far_size, 2048)
started = time.time()


def say(*words):
    print(f'[{time.time() - started:6.1f}s]', *words, flush=True)


bpy.ops.wm.read_factory_settings(use_empty=True)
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
    # Blender can offer a kind that this computer has no card for.
    if any(device.use for device in cycles.devices):
        scene.cycles.device = 'GPU'
        break

spec = importlib.util.spec_from_file_location(opts.name, os.path.join(here, opts.name.replace('-', '_') + '.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
room = Room()
module.build(room)
say(len(room.parts), 'parts,', len(room.materials), 'surfaces')

vector = lambda text: tuple(float(n) for n in text.split(','))

# --- the air, and the light that comes and goes -------------------------------------------------------------------------


def fade(material, air):
    """Mixes the air's own light into a surface, more of it the farther the surface is from the middle of the room."""
    color, near, far, most, strength, height = air
    tree = material.node_tree
    end = tree.nodes['Material Output'].inputs['Surface']
    if not end.links:
        return
    place = tree.nodes.new('ShaderNodeNewGeometry')
    away = tree.nodes.new('ShaderNodeVectorMath')
    away.operation = 'LENGTH'
    share = tree.nodes.new('ShaderNodeMapRange')
    share.interpolation_type = 'SMOOTHSTEP'
    for name, value in (('From Min', near), ('From Max', far), ('To Min', 0), ('To Max', most)):
        share.inputs[name].default_value = value
    glow, mix = tree.nodes.new('ShaderNodeEmission'), tree.nodes.new('ShaderNodeMixShader')
    glow.name = 'air'
    glow.inputs['Color'].default_value, glow.inputs['Strength'].default_value = color, strength
    tree.links.new(place.outputs['Position'], away.inputs[0])
    tree.links.new(away.outputs['Value'], share.inputs['Value'])
    much = share.outputs['Result']
    if height:
        apart, thin, thick = (tree.nodes.new(f'ShaderNode{kind}') for kind in ('SeparateXYZ', 'Math', 'Math'))
        tree.links.new(place.outputs['Position'], apart.inputs[0])
        thin.operation, thick.operation = 'MULTIPLY', 'EXPONENT'
        thin.inputs[1].default_value = -1 / height
        tree.links.new(apart.outputs['Z'], thin.inputs[0])
        tree.links.new(thin.outputs[0], thick.inputs[0])
        less = tree.nodes.new('ShaderNodeMath')
        less.operation, less.use_clamp = 'MULTIPLY', True
        tree.links.new(thick.outputs[0], less.inputs[0])
        tree.links.new(much, less.inputs[1])
        much = less.outputs[0]
    tree.links.new(much, mix.inputs['Fac'])
    tree.links.new(end.links[0].from_socket, mix.inputs[1])
    tree.links.new(glow.outputs[0], mix.inputs[2])
    tree.links.new(mix.outputs[0], end)


for material in room.materials.values():
    air = room.far_air if material['far'] else room.air
    if air:
        fade(material, air)
# Its surfaces look up where they are by the same names as the room's.
for mesh in {thing.data for thing in room.distance}:
    local = np.empty(len(mesh.vertices) * 3, np.float32)
    mesh.vertices.foreach_get('co', local)
    low, size = local.reshape(-1, 3).min(0), np.maximum(np.ptp(local.reshape(-1, 3), 0), 1e-6)
    for name, values in (('place', local), ('span', ((local.reshape(-1, 3) - low) / size).ravel())):
        mesh.attributes.new(name, 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', values)
lamps = [thing for thing in bpy.data.objects if thing.type == 'LIGHT']
# Everything that shines by itself, with how brightly. Where a node says how brightly, the surface's own number does
# nothing, so what the node says is multiplied by one that can be 0.
shining = []
for material in room.materials.values():
    tree = material.node_tree
    for node in list(tree.nodes):
        if node.type not in ('EMISSION', 'BSDF_PRINCIPLED'):
            continue
        socket = node.inputs['Strength' if node.type == 'EMISSION' else 'Emission Strength']
        if socket.is_linked:
            share = tree.nodes.new('ShaderNodeMath')
            share.operation, share.inputs[1].default_value = 'MULTIPLY', 1
            tree.links.new(socket.links[0].from_socket, share.inputs[0])
            tree.links.new(share.outputs[0], socket)
            socket = share.inputs[1]
        shining.append((material.get('layer'), socket, socket.default_value))
world = scene.world and scene.world.use_nodes and scene.world.node_tree.nodes['Background'].inputs['Strength']
daylight = world.default_value if world else 0


def shine(*wanted):
    """Leaves only these layers alight. None is the room's own light."""
    for lamp in lamps:
        lamp.hide_render = lamp.get('layer') not in wanted
    for layer, socket, strength in shining:
        socket.default_value = strength if layer in wanted else 0
    if world:
        world.default_value = daylight if None in wanted else 0


if opts.lit is not None:
    shine(None, *filter(None, opts.lit.split(',')))


def camera(eye, target):
    data = bpy.data.cameras.new('eye')
    data.sensor_fit = 'VERTICAL'
    data.angle = math.radians(opts.fov)
    data.clip_end = 5000
    thing = bpy.data.objects.new('eye', data)
    scene.collection.objects.link(thing)
    where, aim = AXES @ Vector(eye), AXES @ Vector(target)
    thing.location = where
    thing.rotation_euler = (aim - where).to_track_quat('-Z', 'Y').to_euler()
    scene.camera = thing


# --- one mesh out of all the parts -------------------------------------------------------------------------------------


def joined(things):
    """All the parts as arrays, each corner knowing where it was on its own part."""
    points, places, spans, loops, starts, materials, smooths, details, nodes = [], [], [], [], [], [], [], [], []
    slots, count, corner = [], 0, 0
    graph = bpy.context.evaluated_depsgraph_get()
    for thing in things:
        mesh = bpy.data.meshes.new_from_object(thing.evaluated_get(graph))
        n = len(mesh.vertices)
        local = np.empty(n * 3, np.float32)
        mesh.vertices.foreach_get('co', local)
        local = local.reshape(-1, 3)
        world = np.array(thing.matrix_world)
        points.append(local @ world[:3, :3].T + world[:3, 3])
        places.append(local)
        low, size = local.min(0), np.maximum(np.ptp(local, 0), 1e-6)
        spans.append((local - low) / size)
        index = np.empty(len(mesh.loops), np.int32)
        mesh.loops.foreach_get('vertex_index', index)
        loops.append(index + count)
        first = np.empty(len(mesh.polygons), np.int32)
        mesh.polygons.foreach_get('loop_start', first)
        starts.append(first + corner)
        slot = thing.data.materials[0]
        if slot not in slots:
            slots.append(slot)
        materials.append(np.full(len(first), slots.index(slot), np.int32))
        smooth = np.empty(len(first), bool)
        mesh.polygons.foreach_get('use_smooth', smooth)
        smooths.append(smooth)
        details.append(np.full(len(first), thing['detail'], np.float32))
        nodes.append(np.full(len(first), thing['mover'], np.int32))
        sharp = mesh.attributes.get('sharp_edge')
        if sharp is not None:
            keep = np.empty(len(mesh.edges), bool)
            sharp.data.foreach_get('value', keep)
            pairs = np.empty(len(mesh.edges) * 2, np.int32)
            mesh.edges.foreach_get('vertices', pairs)
            sharps.append(pairs.reshape(-1, 2)[keep] + count)
        count += n
        corner += len(index)
    stack = np.concatenate
    mesh = bpy.data.meshes.new('room')
    points, loops, starts = stack(points), stack(loops), stack(starts)
    mesh.vertices.add(len(points))
    mesh.vertices.foreach_set('co', points.astype(np.float32).ravel())
    mesh.loops.add(len(loops))
    mesh.loops.foreach_set('vertex_index', loops)
    mesh.polygons.add(len(starts))
    mesh.polygons.foreach_set('loop_start', starts)
    mesh.update(calc_edges=True)
    for slot in slots:
        mesh.materials.append(slot)
    mesh.polygons.foreach_set('material_index', stack(materials))
    mesh.polygons.foreach_set('use_smooth', stack(smooths))
    for name, values in (('place', places), ('span', spans)):
        mesh.attributes.new(name, 'FLOAT_VECTOR', 'POINT').data.foreach_set(
            'vector', stack(values).astype(np.float32).ravel()
        )
    mesh.attributes.new('detail', 'FLOAT', 'FACE').data.foreach_set('value', stack(details))
    mesh.attributes.new('node', 'INT', 'FACE').data.foreach_set('value', stack(nodes))
    if sharps:
        wanted = {tuple(sorted(pair)) for pair in stack(sharps).tolist()}
        edges = np.empty(len(mesh.edges) * 2, np.int32)
        mesh.edges.foreach_get('vertices', edges)
        flags = [tuple(sorted(pair)) in wanted for pair in edges.reshape(-1, 2).tolist()]
        mesh.attributes.new('sharp_edge', 'BOOLEAN', 'EDGE').data.foreach_set('value', flags)
    thing = bpy.data.objects.new('room', mesh)
    scene.collection.objects.link(thing)
    return thing


sharps = []
whole, movers = joined(room.parts), room.movers
for part in room.parts:
    bpy.data.objects.remove(part)
mesh = whole.data
say(len(mesh.vertices), 'points,', len(mesh.polygons), 'faces,', len(movers), 'moving pieces')

for pane in room.panes:
    glass = bpy.data.materials.new('glass')
    glass.use_nodes = True
    tree = glass.node_tree
    clear = tree.nodes.new('ShaderNodeBsdfTransparent')
    tree.links.new(clear.outputs[0], tree.nodes['Material Output'].inputs['Surface'])
    pane['color'] = list(pane.data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value)
    pane.data.materials[0] = glass

out = opts.out or os.path.join(here, '..', '..', 'assets', 'environments')
os.makedirs(out, exist_ok=True)

# --- pictures ----------------------------------------------------------------------------------------------------------

if opts.look or opts.eye:
    if not opts.out:
        sys.exit('--look writes pictures, so give it an --out folder outside the repository')
    views = [(vector(e), vector(t)) for e, t in zip(opts.eye, opts.to)] or [(room.eye, room.target)]
    scene.cycles.samples = look_samples
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1120, 630
    # The nearest thing Blender has to the tone curve the app draws with, which is three.js's ACES: 1 / 0.6 brighter.
    for name in ('Standard',) if opts.desktop else ('ACES 1.3', 'AgX'):
        try:
            scene.view_settings.view_transform = name
            break
        except TypeError:
            continue
    scene.view_settings.exposure = 0 if opts.desktop else math.log2(1 / 0.6)
    for i, (eye, target) in enumerate(views):
        camera(eye, target)
        scene.render.filepath = os.path.join(out, f'{opts.name}-look-{i}.png')
        bpy.ops.render.render(write_still=True)
        say('drew', scene.render.filepath)

if not opts.bake:
    sys.exit()

# --- light as a picture ------------------------------------------------------------------------------------------------


def save(lit, webp, headroom=None, cover=None):
    """Writes light as a picture, and says what its white stands for: `headroom` times white, or as bright as nearly all
    of it is. A night kept at a day's scale would have a few dozen steps from its darkest to its brightest. `cover` says
    where the picture is clear."""
    lit = np.nan_to_num(lit)
    if headroom is None:
        bright = lit.max(2)
        bright = bright[bright > 1e-4]
        headroom = float(np.clip(np.quantile(bright, 0.9995) if len(bright) else 1, 0.1, 4))
    gamma = np.clip(lit / headroom, 0, 1)
    gamma = np.where(gamma <= 0.0031308, gamma * 12.92, 1.055 * gamma ** (1 / 2.4) - 0.055)
    tall, wide = lit.shape[:2]
    picture = bpy.data.images.new('picture', wide, tall, alpha=cover is not None)
    picture.colorspace_settings.name = 'Non-Color'
    picture.alpha_mode = 'STRAIGHT'
    flat = np.ones((tall, wide, 4), np.float32)
    flat[:, :, :3] = gamma
    if cover is not None:
        flat[:, :, 3] = cover
    picture.pixels.foreach_set(flat.ravel())
    png = os.path.join(bpy.app.tempdir, 'room.png')
    picture.filepath_raw, picture.file_format = png, 'PNG'
    picture.save()
    bpy.data.images.remove(picture)
    os.makedirs(os.path.dirname(webp), exist_ok=True)
    subprocess.run(['cwebp', '-quiet', '-q', str(opts.quality), '-m', '6', '-sharp_yuv', png, '-o', webp], check=True)
    return round(headroom, 4)


def rewrite(path, change):
    """Changes what a .glb says about itself, and leaves its models and pictures as they are."""
    with open(path, 'rb') as file:
        data = file.read()
    size = struct.unpack_from('<I', data, 12)[0]
    said = json.loads(data[20 : 20 + size])
    change(said)
    text = json.dumps(said, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    rest = data[20 + size :]
    with open(path, 'wb') as file:
        file.write(struct.pack('<III', 0x46546C67, 2, 20 + len(text) + len(rest)))
        file.write(struct.pack('<II', len(text), 0x4E4F534A) + text + rest)


# --- what stands far off --------------------------------------------------------------------------------------------------


def shrunk(picture, edges, axis):
    """The mean of the picture between each two edges, given in its own dots along one axis."""
    picture = np.moveaxis(picture, axis, 0)
    sums = np.concatenate([np.zeros((1, *picture.shape[1:]), np.float64), np.cumsum(picture, 0, np.float64)])
    whole_ = np.minimum(edges.astype(int), len(picture) - 1)
    part = (edges - whole_).reshape(-1, *[1] * (picture.ndim - 1))
    at = sums[whole_] + picture[whole_] * part
    wide = np.diff(edges).reshape(-1, *[1] * (picture.ndim - 1))
    return np.moveaxis((np.diff(at, axis=0) / wide).astype(np.float32), 0, axis)


def filled(color, cover):
    """The colour of the nearest solid part where a picture is clear, so that no edge gets a rim from what is behind it."""
    if cover.min() > 0 or min(cover.shape) < 2:
        return color / np.maximum(cover, 1e-6)[..., None]
    tall, wide = (n + n % 2 for n in cover.shape)
    pad = ((0, tall - cover.shape[0]), (0, wide - cover.shape[1]))
    half = lambda a: (a[0::2, 0::2] + a[1::2, 0::2] + a[0::2, 1::2] + a[1::2, 1::2]) / 4
    under = filled(half(np.pad(color, (*pad, (0, 0)), 'edge')), half(np.pad(cover, pad, 'edge')))
    under = under.repeat(2, 0).repeat(2, 1)[: cover.shape[0], : cover.shape[1]]
    solid = np.clip(cover * 8, 0, 1)[..., None]
    return color / np.maximum(cover, 1e-6)[..., None] * solid + under * (1 - solid)


def landscape():
    """Draws what is `far`, all round, and once more for each layer that lights it. Returns how the app has to read it.

    Straight ahead, toward -Z, is the middle of the picture. A dot there covers a sixth of the angle that one behind the
    visitor does: `farAt` in the app's `farView.ts` undoes that with the same two numbers.
    """
    wide = opts.far_size
    tall = round((room.high - room.low) * 16 * wide / 4096 / 8) * 8
    render, image = scene.render, scene.render.image_settings
    render.resolution_x, render.resolution_y = wide * 3 // 2, round((room.high - room.low) * wide * 1.5 / 360)
    render.resolution_percentage = 100
    camera(room.eye, (room.eye[0], room.eye[1], room.eye[2] - 1))
    data = scene.camera.data
    data.type, data.panorama_type = 'PANO', 'EQUIRECTANGULAR'
    data.latitude_min, data.latitude_max = math.radians(room.low), math.radians(room.high)
    scene.cycles.samples, scene.cycles.use_denoising = opts.samples, True
    render.film_transparent = True
    hidden = [whole, *room.panes]
    for thing in hidden:
        thing.visible_camera = False
    way = np.linspace(-math.pi, math.pi, 20001)
    edges = np.interp(np.linspace(0, 1, wide + 1), 0.5 + 0.375 * np.sin(way / 2) + 0.125 * way / math.pi, way)
    edges = np.clip((edges / (2 * math.pi) + 0.5) * render.resolution_x, 0, render.resolution_x)
    rows = np.linspace(0, render.resolution_y, tall + 1)
    file = os.path.join(bpy.app.tempdir, 'far.exr')
    found = {'low': room.low, 'high': room.high, 'from': list(room.eye), 'layers': {}}
    for name in (None, *room.layers):
        shine(name)
        image.file_format, image.color_mode, image.color_depth = 'OPEN_EXR', 'RGBA', '32'
        render.filepath = file
        bpy.ops.render.render(write_still=True)
        drawn = bpy.data.images.load(file, check_existing=False)
        flat = np.empty(render.resolution_x * render.resolution_y * 4, np.float32)
        drawn.pixels.foreach_get(flat)
        bpy.data.images.remove(drawn)
        flat = shrunk(shrunk(flat.reshape(render.resolution_y, render.resolution_x, 4), edges, 1), rows, 0)
        cover = np.clip(flat[..., 3], 0, 1)
        color = filled(flat[..., :3], cover)
        path = os.path.join(out, opts.name, f'far-{name}.webp' if name else 'far.webp')
        # A little of it on the nearest snow or grass is not worth a picture of the whole land.
        if name and np.quantile(color.max(2), 0.9995) < 0.1:
            say(name, 'does not reach what is far')
            continue
        scale = save(color, path, None, None if name else cover)
        if name:
            found['layers'][name] = scale
        else:
            found['headroom'] = scale
        say(f'{path}: {os.path.getsize(path) / 1e6:.2f} MB, white is {scale}')
    for thing in hidden:
        thing.visible_camera = True
    render.film_transparent = False
    scene.cycles.use_denoising = False
    return found


if opts.far:
    told = {'far': landscape()}
    path = os.path.join(out, opts.name + '.glb')
    if os.path.exists(path):
        rewrite(path, lambda said: said['scenes'][0].setdefault('extras', {}).update(told))
    sys.exit()

# --- what can be seen, and from how near ---------------------------------------------------------------------------------

import bmesh  # noqa: E402

# A bent face stands in front of its own middle, so those are cut into flat ones first.
shape = bmesh.new()
shape.from_mesh(mesh)
bmesh.ops.connect_verts_nonplanar(shape, angle_limit=math.radians(1), faces=shape.faces)
shape.to_mesh(mesh)
shape.free()

count = len(mesh.polygons)
normals = np.empty(count * 3, np.float32)
mesh.polygons.foreach_get('normal', normals)
facing = [Vector(normal) for normal in normals.reshape(-1, 3)]
piece_of = np.empty(count, np.int32)
mesh.attributes['node'].data.foreach_get('value', piece_of)
points, sides = [v.co for v in mesh.vertices], [tuple(p.vertices) for p in mesh.polygons]
steps = lambda a, b: np.linspace(a + 0.35, b - 0.35, max(2, round((b - a) / 0.9)))
left, far, right, front = room.inside
eyes = [AXES @ Vector((x, y, z)) for x in steps(left, right) for z in steps(far, front) for y in (0.7, 1.25, 1.75)]
eyes.append(AXES @ Vector(room.eye))
# Evenly over a whole sphere.
turns = np.arange(30000) + 0.5
polar, round_ = np.arccos(1 - 2 * turns / len(turns)), math.pi * (1 + 5**0.5) * turns
ways = np.stack([np.sin(polar) * np.cos(round_), np.sin(polar) * np.sin(round_), np.cos(polar)], 1)
ways = [Vector(way) for way in ways]
nearest = np.full(count, np.inf)
for piece in np.unique(piece_of):
    # What moves, or comes and goes, hides nothing for long. What turns shows its other side in time, too.
    turning = piece and ('spin' in movers[piece - 1][1] or 'swing' in movers[piece - 1][1])
    around = np.flatnonzero(np.isin(piece_of, [piece] if turning else [0, piece]))
    tree = BVHTree.FromPolygons(points, [sides[i] for i in around])
    for index in np.flatnonzero(piece_of == piece):
        normal, corners = facing[index], [points[v] for v in sides[index]]
        middle = sum(corners, Vector()) / len(corners)
        order = sorted(eyes, key=lambda eye: (eye - middle).length_squared)
        for spot in [middle] + [middle.lerp(c, near) for near in (0.85, 0.97, 0.5) for c in corners]:
            for eye in order:
                aim = eye - spot
                away = aim.length
                if away >= nearest[index]:
                    break
                if aim.dot(normal) > 0 and tree.ray_cast(spot + normal * 0.0008, aim / away, away)[0] is None:
                    nearest[index] = away
                    break
    # Of a large face only a strip may show, between those spots. So look every way from the same places, too.
    for eye in eyes:
        for way in ways:
            _, _, hit, away = tree.ray_cast(eye, way)
            if hit is not None and away < nearest[around[hit]] and facing[around[hit]].dot(way) < 0:
                nearest[around[hit]] = away
    # The far side of a mirror ball comes round to the front.
    if turning:
        nearest[around] = np.minimum(nearest[around], nearest[around].min())
seen = np.isfinite(nearest)
say(f'{(~seen).sum()} faces of {count} that nobody can see are left out')

shape = bmesh.new()
shape.from_mesh(mesh)
shape.faces.ensure_lookup_table()
layer = shape.faces.layers.float.new('near')
for face, near in zip(shape.faces, nearest):
    face[layer] = near if math.isfinite(near) else -1
bmesh.ops.delete(shape, geom=[f for f in shape.faces if f[layer] < 0], context='FACES')
shape.to_mesh(mesh)
shape.free()

# --- where each face is on the texture -----------------------------------------------------------------------------------

for thing in bpy.data.objects:
    thing.select_set(False)
bpy.context.view_layer.objects.active = whole
whole.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0, area_weight=0, scale_to_bounds=False)
bpy.ops.object.mode_set(mode='OBJECT')

shape = bmesh.new()
shape.from_mesh(mesh)
uv = shape.loops.layers.uv.active
near, detail = shape.faces.layers.float['near'], shape.faces.layers.float['detail']
shape.faces.ensure_lookup_table()
island = [-1] * len(shape.faces)
islands, twins, place_of = [], [], {}
for face in shape.faces:
    if island[face.index] >= 0:
        continue
    todo, group = [face], []
    island[face.index] = len(islands)
    while todo:
        one = todo.pop()
        group.append(one)
        for loop in one.loops:
            for other in loop.link_loops if hasattr(loop, 'link_loops') else [loop.link_loop_radial_next]:
                next_face = other.face
                if island[next_face.index] >= 0:
                    continue
                a, b = loop, other
                same = (a[uv].uv - b.link_loop_next[uv].uv).length < 1e-6 and (
                    a.link_loop_next[uv].uv - b[uv].uv
                ).length < 1e-6
                if same:
                    island[next_face.index] = len(islands)
                    todo.append(next_face)
    # What is `plain` is the same all over, so all of it shares one place. Hundreds of stars with a place each would lie
    # bright among the thin dark parts of the room, and shine into them wherever the app draws the texture small.
    light = mesh.materials[face.material_index]
    if light.get('plain') and place_of.setdefault(light.name, len(islands)) < len(islands):
        twins.append(([one.index for one in group], place_of[light.name]))
        for one in group:
            one.hide_set(True)
        continue
    islands.append(group)
for group in islands:
    area = sum(f.calc_area() for f in group)
    flat = 0
    for face in group:
        corners = [loop[uv].uv for loop in face.loops]
        flat += abs(sum(a.x * b.y - b.x * a.y for a, b in zip(corners, corners[1:] + corners[:1]))) / 2
    close = min(f[near] for f in group)
    # As sharp from where it will be seen as everything else is, within reason.
    wanted = max(f[detail] for f in group) / min(5, max(1.1, close))
    grow = wanted * math.sqrt(area / flat) if flat > 1e-12 else 1
    for face in group:
        for loop in face.loops:
            loop[uv].uv = loop[uv].uv * grow
islands = [[face.index for face in group] for group in islands]
shape.to_mesh(mesh)
shape.free()
say(len(islands), 'islands, and', len(twins), 'more that share a place')
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(
    rotate=True, scale=True, margin_method='FRACTION', margin=3.0 / opts.size, shape_method='AABB'
)
bpy.ops.object.mode_set(mode='OBJECT')
# An island thinner than a dot can miss the middle of every one, and would stay black. There is room for it to grow,
# to a dot of the pictures of light as well, which have fewer.
dot = 1.05 / (min(opts.size, opts.layer_size) if room.layers else opts.size)
places = np.empty(len(mesh.loops) * 2, np.float32)
mesh.uv_layers.active.data.foreach_get('uv', places)
places = places.reshape(-1, 2)
for group in islands:
    loops = [loop for index in group for loop in mesh.polygons[index].loop_indices]
    low, high = places[loops].min(0), places[loops].max(0)
    middle = (low + high) / 2
    places[loops] = middle + (places[loops] - middle) * np.maximum(1, dot / np.maximum(high - low, 1e-9))
for group, twin in twins:
    shared = places[[loop for index in islands[twin] for loop in mesh.polygons[index].loop_indices]]
    places[[loop for index in group for loop in mesh.polygons[index].loop_indices]] = shared.mean(0)
mesh.uv_layers.active.data.foreach_set('uv', places.ravel())
say('packed')

# --- the light ---------------------------------------------------------------------------------------------------------


def target(name, size):
    image = bpy.data.images.new(name, size, size, alpha=False, float_buffer=True)
    image.colorspace_settings.name = 'Linear Rec.709'
    return image


def aim_at(image):
    for slot in mesh.materials:
        nodes = slot.node_tree.nodes
        node = nodes.get('bake') or nodes.new('ShaderNodeTexImage')
        node.name = 'bake'
        node.image = image
        nodes.active = node


camera(room.eye, room.target)
settings = scene.render.bake
settings.margin_type = 'ADJACENT_FACES'
settings.view_from = 'ACTIVE_CAMERA'
scene.cycles.max_bounces = 8
scene.cycles.sample_clamp_indirect = 6
scene.cycles.use_denoising = False


def bake(size, wanted):
    """The light of these layers as it falls on every surface, with the colour and the slope of each as a guide."""
    settings.margin = max(4, size // 256)
    light, color, bumps = (target(name, size) for name in ('light', 'color', 'normal'))
    shine(*wanted)
    scene.cycles.samples = opts.samples
    aim_at(light)
    bpy.ops.object.bake(type='COMBINED', use_clear=True)
    say('lit', *(name or 'the room' for name in wanted))
    scene.cycles.samples = 4
    aim_at(color)
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, use_clear=True)
    aim_at(bumps)
    bpy.ops.object.bake(type='NORMAL', normal_space='OBJECT', use_clear=True)
    clean = denoised(size, light, color, bumps)
    for image in (light, color, bumps):
        bpy.data.images.remove(image)
    return clean


def pixels(image, size):
    flat = np.empty(size * size * 4, np.float32)
    image.pixels.foreach_get(flat)
    return flat.reshape(size, size, 4)[:, :, :3]


def denoised(size, light, color, bumps):
    """Cycles' own denoiser, run on the texture as if it were a picture."""
    group = bpy.data.node_groups.new('clean', 'CompositorNodeTree')
    group.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    clean, end = group.nodes.new('CompositorNodeDenoise'), group.nodes.new('NodeGroupOutput')
    for image, socket in ((light, 'Image'), (color, 'Albedo'), (bumps, 'Normal')):
        node = group.nodes.new('CompositorNodeImage')
        node.image = image
        group.links.new(node.outputs[0], clean.inputs[socket])
    group.links.new(clean.outputs[0], end.inputs[0])
    scene.compositing_node_group = group
    scene.use_nodes = True
    whole.hide_render = True
    scene.cycles.samples = 1
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    file = os.path.join(bpy.app.tempdir, 'clean.exr')
    scene.render.image_settings.file_format = 'OPEN_EXR'
    scene.render.image_settings.color_depth = '32'
    scene.render.filepath = file
    bpy.ops.render.render(write_still=True)
    whole.hide_render = False
    scene.use_nodes, scene.compositing_node_group = False, None
    image = bpy.data.images.load(file, check_existing=False)
    clean = pixels(image, size)
    bpy.data.images.remove(image)
    return clean


webp = os.path.join(bpy.app.tempdir, 'room.webp')
far_off = landscape() if room.distance else None
camera(room.eye, room.target)
headroom = save(bake(opts.size, [None]), webp, room.headroom)
for name in room.layers:
    path = os.path.join(out, opts.name, f'light-{name}.webp')
    room.layers[name] = save(bake(opts.layer_size, [name]), path)
    say(f'{path}: {os.path.getsize(path) / 1e6:.2f} MB')

# --- the file ----------------------------------------------------------------------------------------------------------

mesh.calc_loop_triangles()
uvs = np.empty(len(mesh.loops) * 2, np.float32)
mesh.uv_layers.active.data.foreach_get('uv', uvs)
uvs = uvs.reshape(-1, 2)
uvs[:, 1] = 1 - uvs[:, 1]
co = np.empty(len(mesh.vertices) * 3, np.float32)
mesh.vertices.foreach_get('co', co)
co = co.reshape(-1, 3)
triangles = np.empty(len(mesh.loop_triangles) * 3, np.int32)
mesh.loop_triangles.foreach_get('loops', triangles)
owners = np.empty(len(mesh.loop_triangles), np.int32)
mesh.loop_triangles.foreach_get('polygon_index', owners)
node_of = np.empty(len(mesh.polygons), np.int32)
mesh.attributes['node'].data.foreach_get('value', node_of)
vertex_of = np.empty(len(mesh.loops), np.int32)
mesh.loops.foreach_get('vertex_index', vertex_of)
triangles, owners = triangles.reshape(-1, 3), node_of[owners]

gltf = {
    'asset': {'version': '2.0', 'generator': 'scripts/rooms/build.py'},
    'extensionsUsed': ['KHR_materials_unlit', 'EXT_texture_webp'],
    'extensionsRequired': ['EXT_texture_webp'],
    'scene': 0,
    'scenes': [{'nodes': [], **({'extras': {'far': far_off}} if far_off else {})}],
    'nodes': [],
    'meshes': [],
    'accessors': [],
    'bufferViews': [],
    'images': [{'mimeType': 'image/webp'}],
    'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 33071, 'wrapT': 33071}],
    'textures': [{'sampler': 0, 'extensions': {'EXT_texture_webp': {'source': 0}}}],
    'materials': [
        {
            'name': 'baked',
            'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0},
            'extensions': {'KHR_materials_unlit': {}},
            'extras': {'headroom': headroom, **({'layers': room.layers} if room.layers else {})},
        }
    ],
}
blob = bytearray()


def view(data, goal=None):
    while len(blob) % 4:
        blob.append(0)
    gltf['bufferViews'].append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)})
    if goal:
        gltf['bufferViews'][-1]['target'] = goal
    blob.extend(data)
    return len(gltf['bufferViews']) - 1


def accessor(values, kind, component, goal, limits=False):
    gltf['accessors'].append(
        {'bufferView': view(values.tobytes(), goal), 'componentType': component, 'count': len(values), 'type': kind}
    )
    if limits:
        gltf['accessors'][-1].update(min=values.min(0).tolist(), max=values.max(0).tolist())
    return len(gltf['accessors']) - 1


back = np.array(AXES.inverted())


def primitive(places, texture, index, material):
    attributes = {'POSITION': accessor(places.astype(np.float32), 'VEC3', 5126, 34962, True)}
    if texture is not None:
        attributes['TEXCOORD_0'] = accessor(texture.astype(np.float32), 'VEC2', 5126, 34962)
    index = index.astype(np.uint16 if len(places) < 65536 else np.uint32).reshape(-1)
    count = accessor(index, 'SCALAR', 5123 if index.dtype == np.uint16 else 5125, 34963)
    return {'attributes': attributes, 'indices': count, 'material': material}


def node(name, primitives, **more):
    gltf['meshes'].append({'primitives': primitives})
    gltf['nodes'].append({'name': name, 'mesh': len(gltf['meshes']) - 1, **more})
    gltf['scenes'][0]['nodes'].append(len(gltf['nodes']) - 1)


def together(index, count):
    """The triangles in an order in which those that share points follow one another."""
    group = np.arange(count)
    while True:
        before, least = group.copy(), group[index].min(1)
        for corner in index.T:
            np.minimum.at(group, corner, least)
        if np.array_equal(group, before):
            return index[np.argsort(group[index[:, 0]], kind='stable')]


total = 0
for which in range(len(movers) + 1):
    corners = triangles[owners == which].reshape(-1)
    if not len(corners):
        continue
    keys = np.concatenate([co[vertex_of[corners]], uvs[corners]], 1)
    unique, index = np.unique(np.round(keys, 6), axis=0, return_inverse=True)
    places = unique[:, :3]
    total += len(corners) // 3
    if which == 0:
        # Sixteen bits count no more than 65,536 points. Of a room that has more, two halves with one short index each
        # take less space than all of it with a long one.
        halves = []
        for part in np.array_split(together(index.reshape(-1, 3), len(unique)), 1 + (len(unique) - 1) // 65536):
            used, short = np.unique(part, return_inverse=True)
            halves.append(primitive(places[used] @ back[:3, :3].T, unique[used, 3:], short, 0))
        node('Room', halves)
        continue
    matrix, extras = movers[which - 1]
    # The part turns about its own origin, so its points are kept relative to that.
    own = np.array(matrix.inverted())
    app = AXES.inverted() @ matrix
    node(
        f'Moving{which}',
        [primitive(places @ own[:3, :3].T + own[:3, 3], unique[:, 3:], index, 0)],
        matrix=[round(app[r][c], 6) for c in range(4) for r in range(4)],
        extras=extras,
    )
for pane in room.panes:
    color4 = pane['color']
    gltf['materials'].append(
        {
            'name': 'glass',
            'pbrMetallicRoughness': {'baseColorFactor': [*color4[:3], pane['opacity']], 'metallicFactor': 0},
            'alphaMode': 'BLEND',
            'doubleSided': True,
            'extensions': {'KHR_materials_unlit': {}},
        }
    )
    pane.data.calc_loop_triangles()
    places = np.array([(AXES.inverted() @ pane.matrix_world) @ v.co for v in pane.data.vertices], np.float32)
    index = np.array([t.vertices for t in pane.data.loop_triangles], np.uint16)
    node('Glass', [primitive(places, None, index, len(gltf['materials']) - 1)])
with open(webp, 'rb') as file:
    gltf['images'][0]['bufferView'] = view(file.read())
while len(blob) % 4:
    blob.append(0)
gltf['buffers'] = [{'byteLength': len(blob)}]
text = json.dumps(gltf, separators=(',', ':')).encode()
text += b' ' * (-len(text) % 4)
path = os.path.join(out, opts.name + '.glb')
with open(path, 'wb') as file:
    file.write(struct.pack('<III', 0x46546C67, 2, 28 + len(text) + len(blob)))
    file.write(struct.pack('<II', len(text), 0x4E4F534A) + text)
    file.write(struct.pack('<II', len(blob), 0x004E4942) + blob)
say(f'{path}: {total} triangles, {os.path.getsize(path) / 1e6:.2f} MB, texture {os.path.getsize(webp) / 1e6:.2f} MB')
