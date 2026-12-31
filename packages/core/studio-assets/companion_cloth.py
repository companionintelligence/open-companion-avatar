"""Import a local Studio GLB as native Blender cloth.

Install this file from Blender's Add-ons preferences. Use File > Import >
Companion avatar with cloth. Play from the first frame after changing the
armature action. Save a .blend to retain the editable, unbaked simulation.
No handlers, external files or add-on are needed to play the saved scene.
"""

import json
import math
import os
import re
import struct
from collections import defaultdict

import bmesh
import bpy
from bpy.props import StringProperty
from bpy_extras.io_utils import ImportHelper
from mathutils import Vector

bl_info = {
    "name": "Companion avatar with cloth",
    "author": "Companion Avatar",
    "version": (1, 0, 0),
    "blender": (4, 2, 0),
    "location": "File > Import > Companion avatar with cloth (.glb)",
    "description": "Import Studio GLBs with native cloth, garment pins and moving body colliders",
    "category": "Import-Export",
}

# Fallbacks for early Studio exports without per-particle data.
GARMENTS = {"Wolf3D_Outfit_Top", "Wolf3D_Outfit_Bottom", "Studio_Cape"}
BODY = [
    ("Hips", "Spine2", .164), ("Spine2", "Neck", .137),
    ("LeftArm", "RightArm", .11), ("LeftUpLeg", "RightUpLeg", .127),
    *((side + a, side + b, r) for side in ("Left", "Right") for a, b, r in [
        ("UpLeg", "Leg", .109), ("Leg", "Foot", .079),
        ("Arm", "ForeArm", .074), ("ForeArm", "Hand", .061),
    ]),
]
# Mass per vertex, structural stiffness, shear stiffness, bend stiffness, air drag.
MATERIALS = {
    "Cotton": (.21, 29, 9, .65, 2.0),
    "Silk": (.11, 21, 6, .18, 1.5),
    "Denim": (.32, 43, 14, 1.8, 3.2),
}


def _metadata(path):
    # Reject linked resources before calling the glTF importer. Studio files
    # contain one JSON chunk followed by the binary geometry and packed images.
    with open(path, "rb") as stream:
        header = stream.read(20)
        if len(header) != 20:
            raise ValueError("Choose a binary Studio GLB")
        magic, version, size, length, kind = struct.unpack("<4sIII4s", header)
        if (magic != b"glTF" or version != 2 or kind != b"JSON" or
                size != os.fstat(stream.fileno()).st_size or
                length > min(size - 28, 32 * 1024 * 1024)):
            raise ValueError("Choose a binary Studio GLB")
        data = json.loads(stream.read(length))
        binary, tag = struct.unpack("<I4s", stream.read(8))
        if tag != b"BIN\x00" or binary + length + 28 != size or any(
                "uri" in item for key in ("buffers", "images") for item in data.get(key, [])):
            raise ValueError("Use a GLB with embedded images and buffers")
    scene = data["scenes"][data.get("scene", 0)]
    extras = scene.get("extras", {})
    settings = extras.get("companionCloth", {})
    solver = extras.get("companionClothSolver", {})
    if settings.get("version", 1) != 1 or solver.get("version", 1) != 1:
        raise ValueError("Unsupported Studio cloth version")
    panels = {p["node"]: p for p in solver.get("panels", [])}
    names = GARMENTS | set(panels)
    skinned = [node for node in data["nodes"] if node.get("name") in names and "skin" in node]
    if not skinned:
        raise ValueError("Choose a Studio avatar with skinned garments")
    aliases = {}
    for node in skinned:
        mesh = data["meshes"][node["mesh"]]
        # Blender creates a separate empty for a glTF node with animated
        # weights, leaving its skinned object named after the mesh instead.
        aliases[mesh.get("name") or f"Mesh_{node['mesh']}"] = node["name"]
        pins = node.get("extras", {}).get("scanPins", mesh.get("extras", {}).get("scanPins"))
        if pins:
            panels.setdefault(node["name"], {})["scanPins"] = pins
    return settings, solver, panels, aliases, data["asset"].get("copyright", "")


def _contact_shell(armature, definitions, collection):
    """One low-poly collision mesh, skinned at each capsule end to its joint."""
    vertices, faces = [], []
    groups = defaultdict(list)
    bones = armature.data.bones
    sides = 10

    def point(co, bone):
        groups[bone].append(len(vertices))
        vertices.append(co)
        return len(vertices) - 1

    for start, end, radius in definitions:
        if start not in bones or end not in bones or not 0 < radius <= .5:
            continue
        a, b = bones[start].head_local, bones[end].head_local
        if (b - a).length < .0001:
            continue
        direction = (b - a).normalized()
        u = direction.orthogonal().normalized()
        v = direction.cross(u)
        # Keep the shell inside a fitted shirt or trousers at the start of play.
        r = radius * .73
        bottom = point(a - direction * r, start)
        rings = []
        for center, bone, tilt in [(a, start, -math.pi / 4), (a, start, 0),
                                   (b, end, 0), (b, end, math.pi / 4)]:
            ring = []
            for i in range(sides):
                angle = math.tau * i / sides
                normal = u * math.cos(angle) + v * math.sin(angle)
                co = center + (direction * math.sin(tilt) + normal * math.cos(tilt)) * r
                ring.append(point(co, bone))
            rings.append(ring)
        top = point(b + direction * r, end)
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((bottom, rings[0][j], rings[0][i]))
            for lower, upper in zip(rings, rings[1:]):
                faces.append((lower[i], lower[j], upper[j], upper[i]))
            faces.append((rings[-1][i], rings[-1][j], top))
    if not vertices:
        raise ValueError("The imported skeleton has no matching body joints")
    mesh = bpy.data.meshes.new("Body capsules")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new("Body collision shell", mesh)
    collection.objects.link(obj)
    obj.parent = armature
    for name, indices in groups.items():
        obj.vertex_groups.new(name=name).add(indices, 1, 'REPLACE')
    obj.modifiers.new("Follow joints", 'ARMATURE').object = armature
    obj.modifiers.new("Body contact", 'COLLISION')
    obj.collision.thickness_outer = .002
    obj.collision.thickness_inner = .002
    obj.collision.cloth_friction = 4
    obj.display_type = 'WIRE'
    obj.hide_render = True
    obj.hide_set(True)
    return obj


def _pin_weights(mesh, panel, free):
    vertices = mesh.vertices
    mapping, inverse = panel.get("particleByVertex", []), panel.get("inverseMass", [])
    if len(mapping) == len(vertices) and inverse and all(
            isinstance(i, int) and 0 <= i < len(inverse) for i in mapping):
        mobility = [inverse[i] for i in mapping]
        if all(math.isfinite(m) and 0 <= m <= 1 for m in mobility) and min(mobility) == 0:
            return mobility
    # Resampled scans and older GLBs may only have garment names. Hold the
    # upper boundary and free the hem regardless of tessellation or vertex order.
    heights = [p.co.z for p in vertices]
    hi, lo = max(heights), min(heights)
    start = .025 if free else .14
    return [min(1, max(0, ((hi - z) / max(.001, hi - lo) - start) * 3)) for z in heights]


def _breeze(settings, collection):
    wind = min(100, max(0, settings.get("breeze", 0)))
    if not wind:
        return
    bpy.ops.object.effector_add(type='WIND', radius=.12, location=(-1.6, -.6, 1))
    obj = bpy.context.object
    obj.name = "Garment breeze"
    obj.rotation_euler = Vector((1, .42, .08)).to_track_quat('Z', 'Y').to_euler()
    obj.field.strength = wind * .1
    obj.field.noise = .15
    for parent in list(obj.users_collection):
        parent.objects.unlink(obj)
    collection.objects.link(obj)
    obj.hide_set(True)


def _garment(obj, panel, fabric, collection, scene):
    # Generated recordings are relative shape keys. Remove their animation
    # before simulation without affecting visemes or the body action.
    if obj.data.shape_keys:
        keys = obj.data.shape_keys
        generated = [key for key in keys.key_blocks if re.fullmatch(r"Cloth_\d+", key.name)]
        if generated and len(generated) + 1 == len(keys.key_blocks):
            obj.shape_key_clear()
        else:
            for key in generated:
                obj.shape_key_remove(key)
    free = bool(panel.get("columns")) or "cape" in obj.name.lower()
    mobility = _pin_weights(obj.data, panel, free)
    # A scan is cut into sections at the neck, cuffs and waist. Keep their
    # shared edges coincident with the adjoining animated skin.
    pins = {tuple(obj.data.vertices[i].co) for i in panel.get("scanPins", [])
            if isinstance(i, int) and 0 <= i < len(mobility)}
    if pins:
        # Mark all UV duplicates so every welded boundary keeps the pin.
        for v in obj.data.vertices:
            if tuple(v.co) in pins:
                mobility[v.index] = 0
    group = obj.vertex_groups.new(name="Garment pins")
    weights = defaultdict(list)
    for i, mass in enumerate(mobility):
        # Blender cloth goals use the pin weight nonlinearly. Fitted panels
        # stay close to their animated skin. A cape hangs from just its collar.
        weight = 1 - mass * (1 if free else .18)
        weights[round(weight, 3)].append(i)
    for weight, indices in weights.items():
        if weight:
            group.add(indices, weight, 'REPLACE')
    # glTF duplicates vertices at UV seams. Weld the simulation surface while
    # retaining Blender's per-corner UV coordinates and armature weights.
    if not obj.data.shape_keys:
        bm = bmesh.new()
        try:
            bm.from_mesh(obj.data)
            bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=.000001 if pins else .00008)
            bm.to_mesh(obj.data)
            obj.data.update()
        finally:
            bm.free()
    cloth = obj.modifiers.new("Live " + fabric.lower(), 'CLOTH')
    cfg = cloth.settings
    cfg.vertex_group_mass = group.name
    cfg.pin_stiffness = 12 if free else 42
    cfg.use_dynamic_mesh = not free
    cfg.quality = 8 if free else 5
    mass, tension, shear, bend, drag = MATERIALS[fabric]
    cfg.mass = mass if free else mass * .55
    cfg.tension_stiffness = cfg.compression_stiffness = tension
    cfg.shear_stiffness = shear
    cfg.bending_stiffness = bend
    cfg.air_damping = drag
    cfg.effector_weights.collection = collection
    contact = cloth.collision_settings
    contact.collection = collection
    contact.use_collision = True
    contact.distance_min = .003
    contact.collision_quality = 3
    contact.impulse_clamp = .5
    contact.use_self_collision = free and len(obj.data.vertices) <= 3000
    contact.self_distance_min = .004
    contact.self_impulse_clamp = .5
    cloth.point_cache.frame_start = scene.frame_start
    cloth.point_cache.frame_end = max(250, scene.frame_end)
    return cloth


def import_avatar(filepath):
    """Import into the current scene, leaving all existing avatars untouched."""
    settings, solver, panels, aliases, copyright_text = _metadata(filepath)
    scene = bpy.context.scene
    before = set(bpy.data.objects)
    options = dict(filepath=filepath, merge_vertices=False, import_pack_images=True)
    props = bpy.ops.import_scene.gltf.get_rna_type().properties
    for key in ("disable_bone_shape", "import_scene_extras"):
        if key in props:
            options[key] = key == "disable_bone_shape"
    if 'FINISHED' not in bpy.ops.import_scene.gltf(**options):
        raise ValueError("Could not read the GLB")
    imported = [obj for obj in bpy.data.objects if obj not in before]
    garments = {}
    for obj in imported:
        name = re.sub(r"\.\d{3,}$", "", obj.name)
        name = aliases.get(name, name)
        if obj.type == 'MESH' and (name in panels or name in GARMENTS) and obj.find_armature():
            obj.name = name
            garments[obj] = panels.get(name, {})
    if not garments:
        raise ValueError("No skinned Studio garments found")
    armature = next(iter(garments)).find_armature()
    if any(obj.find_armature() != armature for obj in garments):
        raise ValueError("The garments must share an armature")
    if copyright_text:
        armature["Avatar copyright"] = copyright_text
    empty = not any(obj.type in {"MESH", "ARMATURE"} for obj in before)
    if empty:
        action = armature.animation_data and armature.animation_data.action
        if action:
            first, last = action.frame_range
            scene.frame_start = max(0, math.floor(first))
            scene.frame_end = max(scene.frame_start + 1, math.ceil(last))
    scene.frame_set(scene.frame_start)
    collection = bpy.data.collections.new("Garment physics")
    scene.collection.children.link(collection)
    capsules = [(c["start"], c["end"], c["radius"]) for c in solver.get("capsules", [])[:32]]
    _contact_shell(armature, capsules or BODY, collection)
    # A force field can affect other simulations. Only add one in a fresh scene.
    if empty:
        _breeze(settings, collection)
    fabric = settings.get("fabric", "Cotton")
    if fabric not in MATERIALS:
        fabric = "Cotton"
    for obj, panel in garments.items():
        _garment(obj, panel, fabric, collection, scene)
    armature.select_set(True)
    bpy.context.view_layer.objects.active = armature
    scene.frame_set(scene.frame_start)
    return list(garments)


class IMPORT_SCENE_OT_companion_cloth(bpy.types.Operator, ImportHelper):
    bl_idname = "import_scene.companion_cloth"
    bl_label = "Import Companion avatar with cloth"
    bl_options = {'REGISTER', 'UNDO'}
    filename_ext = ".glb"
    filter_glob: StringProperty(default="*.glb", options={'HIDDEN'})

    @classmethod
    def poll(cls, context):
        return context.mode == 'OBJECT'

    def execute(self, context):
        try:
            clothes = import_avatar(self.filepath)
        except (ValueError, RuntimeError, KeyError, TypeError, IndexError, OSError) as error:
            self.report({'ERROR'}, str(error))
            return {'CANCELLED'}
        self.report({'INFO'}, f"{len(clothes)} cloth panels. Play from frame {context.scene.frame_start}.")
        return {'FINISHED'}


def _menu(self, context):
    self.layout.operator(IMPORT_SCENE_OT_companion_cloth.bl_idname, text="Companion avatar with cloth (.glb)")


def register():
    bpy.utils.register_class(IMPORT_SCENE_OT_companion_cloth)
    bpy.types.TOPBAR_MT_file_import.append(_menu)


def unregister():
    bpy.types.TOPBAR_MT_file_import.remove(_menu)
    bpy.utils.unregister_class(IMPORT_SCENE_OT_companion_cloth)


if __name__ == "__main__":
    register()
