# Private turntable exports

Run the [archive builder](../turntable/build.py) from the repository root, after installing the web workspace dependencies and the capture worker prerequisites. Use a new folder outside the checkout. The two optional native formats use Blender in background mode. Set `BLENDER` to its executable if it is neither on the search path nor in the standard Blender 5 app on macOS.

```sh
python3 scripts/turntable/build.py ~/Downloads/turntable-job.zip ~/Private/guide-one --fbx --usdz
node scripts/turnexport/check.mjs ~/Private/guide-one
```

For a previously prepared folder containing `job.json` and `fit/fit.json` but no export, run `node scripts/turnexport/export.mjs ~/Private/guide-one --fbx --usdz`. Omit both flags for GLB only. Consent, height consistency, local portrait handling and preservation of existing output are covered in [export.test.mjs](export.test.mjs).

## Choose one file for the target

| File under `export/` | Use | What to check |
| --- | --- | --- |
| `avatar.glb` | In Avatar Studio open **Create yourself** and select the local model. Use the close model for conversation. | The web loaders support Meshopt and WebP. Check the neck seam, blink, mouth closures and hair under different lights. |
| `avatar-low.glb` | Select this file explicitly for a lower geometry and texture budget. It retains speech controls. | Alternate with the close model. Loading both together would overlap two bodies. The two files are independent, with no automatic switch. |
| `avatar-portable.glb` | Use for a native glTF importer without Meshopt or WebP. This uncompressed version uses JPEG and PNG. | Check skinning, shape names, opacity cards and metres after importing. |
| `avatar.fbx` | Import as a skeletal mesh in Unity or Unreal. Include blend shapes or morph targets and animations. Use Generic in Unity to retain the supplied bone axes while testing. | Confirm the 80-joint rig and two clips. Test texture extraction and hair alpha in the target editor. |
| `avatar.usdz` | Preview on Apple platforms. Includes the four-second Listen timeline. | Run `usdchecker --arkit ~/Private/guide-one/export/avatar.usdz` where available. Validate playback on hardware separately. |

The [Studio import](../../apps/web/src/studio/CreateYourself.tsx) is a local audition. It uses a temporary object URL tagged for the existing [Rocketbox rig and clip catalog](../../packages/core/src/components/scene/avatar/AvatarOptions.ts). A guide pack does not contain a private mesh. [Studio's local import tests](../../apps/web/src/studio/turntable.node.test.ts) exercise the import boundary. [check.mjs](check.mjs) checks each GLB's digest, Three.js loading, height, skeleton, spoken vertex offsets and Listen and Nod playback. It omits material references in memory for Node. [views.mjs](../turntable/views.mjs) renders the textured model. [native.py](native.py) reimports requested native outputs in Blender before the export directory is published locally. Successful conversion alone does not establish Unity, Unreal, headset or store readiness.

## Fit and privacy limits

The person starts from the [June mesh](../../NOTICE.md). Height, shoulder, waist and hip proportions, ponytail length, face measurements and optional bounded GNM residuals modify the rig, neutral mesh and shape deltas together. The side view can adjust the length of the existing ponytail. Hair, jacket and denim retain their template design and take new colours. With aligned pupils the worker transfers a limited amount of forehead, nose and cheek detail from the private crop. The manifest records whether projection and GNM offsets were used. [Geometry tests](export.test.mjs) cover additive morph transfer and the face boundary. Review identity, gaze and silhouette against the input before sharing anything.

Keep clips, crops, diagnostic geometry and exports private. The code's [repository licence](../../LICENSE) is separate from the Rocketbox mesh's [MIT notice](NOTICE.txt). Keep the included attribution with the model. GNM exports also carry [Google GNM and third-party credits](../turntable/GNM-NOTICE.txt) and [Apache 2.0](../third-party/licenses/Apache-2.0.txt). The export contains no GNM weights. A software or model licence does not establish permission to use a person's likeness or redistribute their photos.
