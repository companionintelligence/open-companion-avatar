"""Blender bridge. Only reads the local converter's self-contained GLB."""
from pathlib import Path
import sys
import zipfile

import bpy


def check_rig(clips):
    rigs = [o for o in bpy.context.scene.objects if o.type == 'ARMATURE']
    if not any(len(o.data.bones) >= 80 for o in rigs):
        raise RuntimeError('Missing or incomplete skeleton')
    keys = [o.data.shape_keys for o in bpy.context.scene.objects
            if o.type == 'MESH' and o.data.shape_keys]
    if not any(len(k.key_blocks) >= 68 for k in keys):  # Basis + 67 channels
        raise RuntimeError('Missing face controls')
    if not all(any(name in a.name for a in bpy.data.actions) for name in clips):
        raise RuntimeError(f'Missing clips: {[a.name for a in bpy.data.actions]}')


def fbx(folder):
    # Packed image filenames need an extension for downstream FBX importers.
    for i, image in enumerate(bpy.data.images):
        if image.packed_file:
            suffix = 'png' if image.file_format == 'PNG' else 'jpg'
            image.filepath_raw = f'//turntable_{i}.{suffix}'
    file = folder / 'avatar.fbx'
    bpy.ops.export_scene.fbx(
        filepath=str(file), object_types={'ARMATURE', 'MESH'},
        add_leaf_bones=False, use_mesh_modifiers=False, bake_anim=True,
        bake_anim_use_all_actions=True, bake_anim_use_nla_strips=False,
        path_mode='COPY', embed_textures=True,
        axis_forward='-Z', axis_up='Y', apply_scale_options='FBX_SCALE_UNITS',
    )
    # Blender records absolute fallback filenames, including the capture directory,
    # even for packed textures. Make them relative without changing FBX byte offsets.
    root = str(folder).encode('utf-8')
    file.write_bytes(file.read_bytes().replace(root, b'.' + b'/' * (len(root) - 1)))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=str(file), use_image_search=False)
    check_rig(['Listen', 'Nod'])
    if not any(i.packed_file for i in bpy.data.images):
        raise RuntimeError('No embedded FBX textures')


def usdz(folder):
    # USDZ playback is one timeline. Use the active four-second Listen action.
    scene = bpy.context.scene
    scene.frame_start = 0
    scene.frame_end = 4 * scene.render.fps
    file = folder / 'avatar.usdz'
    bpy.ops.wm.usd_export(
        filepath=str(file), export_animation=True, convert_orientation=True,
        export_global_up_selection='Y', usdz_downscale_size='1024',
        export_lights=False, export_cameras=False, export_custom_properties=False,
    )
    with zipfile.ZipFile(file) as package:
        if not any('head_color' in name for name in package.namelist()):
            raise RuntimeError('No embedded USDZ portrait')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.wm.usd_import(filepath=str(file), import_textures_mode='IMPORT_PACK')
    check_rig(['Listen'])


if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:]
    path = Path(args[0]).resolve()
    for key in args[1:]:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=str(path / 'avatar-portable.glb'), import_pack_images=True)
        check_rig(['Listen', 'Nod'])
        {'fbx': fbx, 'usdz': usdz}[key](path)
