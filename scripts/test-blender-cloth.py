"""Verify a Studio GLB in Blender and save a portable, editable .blend.

blender --background --factory-startup --disable-autoexec --python-exit-code 1 \
  --python scripts/test-blender-cloth.py -- avatar.glb avatar.blend
"""

import importlib.util
import json
import math
from pathlib import Path
import struct
import sys

import bpy
from mathutils import Vector
from mathutils.kdtree import KDTree


def check_scan_seams(source):
    """Every original scan border must still be pinned after seam welding."""
    with source.open("rb") as stream:
        stream.seek(12)
        length, tag = struct.unpack("<I4s", stream.read(8))
        assert tag == b"JSON"
        data = json.loads(stream.read(length))
        for node in data["nodes"]:
            pins = node.get("extras", {}).get("scanPins")
            if not pins:
                continue
            obj = bpy.data.objects[node["name"]]
            group = obj.vertex_groups["Garment pins"]
            tree = KDTree(len(obj.data.vertices))
            for v in obj.data.vertices:
                if any(g.group == group.index and g.weight == 1 for g in v.groups):
                    tree.insert(v.co, v.index)
            tree.balance()
            face = data["meshes"][node["mesh"]]["primitives"][0]
            position = data["accessors"][face["attributes"]["POSITION"]]
            view = data["bufferViews"][position["bufferView"]]
            assert position["componentType"] == 5126
            start = length + 28 + view.get("byteOffset", 0) + position.get("byteOffset", 0)
            for index in pins:
                stream.seek(start + index * view.get("byteStride", 12))
                x, y, z = struct.unpack("<fff", stream.read(12))
                # Studio's metre-based glTF axes become Blender's Z-up axes.
                assert tree.find((x, -z, y))[2] < .00001
            print(f"{obj.name} retained all {len(pins)} scan border pins")


def frame_sample(scene, arm):
    """Keep a moving avatar in view as the user replaces its action."""
    camera = bpy.data.objects.new("Follow avatar", bpy.data.cameras.new("Portrait"))
    scene.collection.objects.link(camera)
    camera.location = (.85, -3.85, 1.3)
    camera.rotation_euler = (Vector((0, 0, .96)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
    camera.data.lens = 41
    camera.data.sensor_fit = 'VERTICAL'
    follow = camera.constraints.new('COPY_LOCATION')
    follow.target = arm
    follow.subtarget = "Hips"
    follow.use_z = False
    follow.use_offset = True
    scene.camera = camera
    scene.render.resolution_x, scene.render.resolution_y = 1080, 1350
    scene.world = bpy.data.worlds.new("Studio")
    scene.world.color = (.19, .22, .26)
    for name, position, power, size in [
            ("Key", (-3, -4, 4), 400, 4), ("Fill", (3, -4, 2), 220, 3), ("Rim", (1, 1, 3), 160, 2)]:
        source = bpy.data.lights.new(name, 'AREA')
        source.energy, source.shape, source.size = power, 'DISK', size
        light = bpy.data.objects.new(name, source)
        scene.collection.objects.link(light)
        light.location = position
        light.rotation_euler = (Vector((0, -1, 1)) - light.location).to_track_quat('-Z', 'Y').to_euler()
    profile = [(-12, 0)]
    for i in range(17):
        angle = math.pi * i / 32
        profile.append((2 + 2 * math.sin(angle), 2 - 2 * math.cos(angle)))
    profile.append((4, 10))
    floor = bpy.data.meshes.new("Studio backdrop")
    floor.from_pydata([(x, y, z - .018) for y, z in profile for x in (-12, 12)], [],
                      [(i, i + 1, i + 3, i + 2) for i in range(0, 2 * len(profile) - 2, 2)])
    for face in floor.polygons:
        face.use_smooth = True
    backdrop = bpy.data.objects.new("Studio backdrop", floor)
    scene.collection.objects.link(backdrop)
    mat = bpy.data.materials.new("Slate")
    mat.diffuse_color = (.13, .17, .22, 1)
    if bpy.app.version < (5, 0, 0):
        mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = mat.diffuse_color
    shader.inputs['Roughness'].default_value = .8
    floor.materials.append(mat)


def create_sample(source, path):
    sys.dont_write_bytecode = True
    addon_path = Path(__file__).resolve().parents[1] / "packages/core/studio-assets/companion_cloth.py"
    spec = importlib.util.spec_from_file_location("companion_cloth", addon_path)
    addon = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(addon)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    addon.register()
    try:
        result = bpy.ops.import_scene.companion_cloth(filepath=str(source))
        assert result == {'FINISHED'}
    finally:
        addon.unregister()
    check_scan_seams(source)
    scene = bpy.context.scene
    arm = next(obj for obj in scene.objects if obj.type == 'ARMATURE')
    scene.frame_set(scene.frame_start)
    frame_sample(scene, arm)
    bpy.ops.object.select_all(action='DESELECT')
    arm.data.display_type = 'STICK'
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                space = area.spaces.active
                space.overlay.show_overlays = False
                space.shading.color_type = 'TEXTURE'
                space.region_3d.view_perspective = 'CAMERA'
                space.region_3d.view_camera_zoom = 6
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True, check_existing=False)


def evaluate(path, shift):
    # Reopen without the add-on, then replace the imported action. An identical
    # skinned control without Cloth distinguishes simulation from bone motion.
    bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    assert not bpy.data.texts
    assert all(image.packed_file for image in bpy.data.images if image.source == 'FILE')
    arm = next(obj for obj in scene.objects if obj.type == 'ARMATURE')
    start = scene.frame_start
    scene.frame_set(start)
    if shift:
        arm.animation_data_clear()
        for bone in arm.pose.bones:
            bone.matrix_basis.identity()
        hip = arm.pose.bones["Hips"]
        for frame, x in [(0, 0), (8, shift), (16, 0)]:
            hip.location = hip.bone.matrix_local.to_3x3().inverted() @ Vector((x, 0, 0))
            hip.keyframe_insert(data_path="location", frame=start + frame)
        arm.animation_data.action.name = "New side step"
    pairs = []
    for obj in list(scene.objects):
        cloth = next((m for m in obj.modifiers if m.type == 'CLOTH'), None)
        if not cloth:
            continue
        assert not cloth.point_cache.is_baked
        assert cloth.collision_settings.use_collision
        colliders = cloth.collision_settings.collection.objects
        assert any(c.find_armature() == arm and any(m.type == 'COLLISION' for m in c.modifiers) for c in colliders)
        assert not obj.data.shape_keys or not any(
            k.name.startswith('Cloth_') for k in obj.data.shape_keys.key_blocks)
        group = obj.vertex_groups[cloth.settings.vertex_group_mass]
        pins = [v.index for v in obj.data.vertices if any(
            g.group == group.index and g.weight == 1 for g in v.groups)]
        assert pins
        control = obj.copy()
        scene.collection.objects.link(control)
        control.modifiers.remove(control.modifiers[cloth.name])
        pairs.append((obj, control, pins))
    assert pairs
    for frame in range(start, start + 9):
        scene.frame_set(frame)
    dg = bpy.context.evaluated_depsgraph_get()
    offsets = {}
    for obj, control, pins in pairs:
        a, b = [o.evaluated_get(dg).data.vertices for o in (obj, control)]
        delta = [v.co - w.co for v, w in zip(a, b, strict=True)]
        assert all(math.isfinite(d.length) and d.length < 1.5 for d in delta)
        assert max(delta[i].length for i in pins) < .00002
        peak = max(d.length for d in delta)
        print(f"shift {shift:+.2f} m, {obj.name}, {len(pins)} pins, peak offset {peak:.5f} m", flush=True)
        assert peak > .0001
        offsets[obj.name] = delta
    return offsets


if __name__ == "__main__":
    source, output = [Path(value).resolve() for value in sys.argv[sys.argv.index("--") + 1:]]
    if source.suffix.lower() != ".glb" or output.suffix.lower() != ".blend" or not bpy.app.background:
        raise ValueError("Run headlessly with an input .glb and output .blend")
    create_sample(source, output)
    original = evaluate(output, 0)
    left = evaluate(output, -.18)
    right = evaluate(output, .18)
    assert left.keys() == right.keys() == original.keys()
    for name in left:
        response = max((a - b).length for a, b in zip(left[name], right[name], strict=True))
        print(f"{name} response to reversed movement {response:.5f} m", flush=True)
        assert response > .0001
    print(f"Verified native cloth in {output}")
