# Bringing motion and external assets into Avatar Studio

For an animated companion, start with a skinned body, import an XYZ performance and add a gesture to each hand. For scenery, use the Gaussian preview path. [Motion scenario][browser] · [Scene decoder test][ply]

## Which tool to use

The status describes the local integration. **Integrated** refers to a file format, **Preflight** to the inspection CLI. **Reference** and **Research** describe ideas we evaluated. The tools run independently. See the [body][xyz], [finger][hand], [motion review][review], [inspection][check] and [preview][ply] tests for coverage.

| Source reviewed | Stage | Status | Where it helps | Constraint |
| --- | --- | --- | --- | --- |
| [Handcraft](https://github.com/kevintngo/handcraft/blob/af2c578e6489afe88bf5dcc092a5da5cac11be68/README.md) | Fingers | Integrated | Use a gesture on either hand while the body drives both wrists. The 128 clips cover 64 left and right pairs. | Needs articulated fingers. A gesture can close too early or miss the prop. Check timing and clearance before use. |
| [HumanML3D](https://github.com/EricGuo5513/HumanML3D/blob/9176e8fb446b71c7d2a725eb5cf6fec1ae3b3c23/README.md#data-structure) | Body | Integrated | Choose `new_joints` or unnormalized `new_joint_vecs` for 22-joint body motion. [Importer tests][xyz] | Use data you have rights to. The importer recovers positions. Joint positions alone cannot specify all axial twist or finger articulation. |
| [Motion Diffusion Model](https://github.com/GuyTevet/motion-diffusion-model/blob/ef8edce6a53c6ab19e53b4d4dcf15bc0bc60a778/sample/generate.py#L162-L201) | Body | Integrated | Choose MDM for text-directed variations. Export one trimmed XYZ take from the generator and open it in Studio. | The adapter runs beside the generator. Studio does no MDM inference and never deserializes results.npy. |
| [OpenPersonGS](https://github.com/justianbuilds/OpenPersonGS/blob/fec9aefbd817107f19789683e7b6d468b175385d/scripts/gaussian_ply.py#L17-L68) | Scenery | Static preview | Use the geometry from a Gaussian portrait for a static set or reference. Reduce it to a local PLY within the scene budget. | Keep the original. The preview loses view-dependent colour and has no skeleton, expressions or lip sync. |
| [Humanoit](https://github.com/azakhary/humanoit/blob/b802c2a8429c640fa871c23e3491e76a5778f9f4/docs/editor.md#L243-L247) | Avatar | Preflight | Start here for an editable full body and wardrobe. Inspect the portable four-weight animation GLB for a single coherent rig. | Check rest pose, joint axes and face channels before retargeting. Review individual asset terms as well as the code license. |
| [charbaby](https://github.com/directed-games/charbaby/blob/cc93f6225e5e929a9e40f76e92c49c9fb28e04a9/src/charbaby/anim/retarget.py#L82-L135) | Avatar | Preflight | Try this for a photo-derived full character. Check the exported UE-style skeleton and the facial controls that survived export. | ARKit-style controls do not guarantee the required speech shapes. Hair dependencies and end-to-end reproducibility need verification. |
| [Anyone3D](https://github.com/CharlieDreemur/Anyone3D/blob/d018c7d8dbb6cc97aa5fa71e345fc4a360fb877c/SKILL.md) | Head | Preflight | Choose this for a Blender head study. Inspect exported smile and jawOpen morphs before investing in a body fit. | A head still needs a neck seam, skin weights and a speech rig. Respect the combined smile and jaw limit during authoring. |
| [Armature](https://github.com/Kinggoz18/armature/blob/1edf4bcf8965c205c1ff6ddf88b32b3eb57fbe60/README.md#license-in-plain-english) | Evaluation | Reference | Keep interactive scene authoring separate. Its measurable export checks inspired Studio’s jump to the closest wrist or fingertip approach. | GLB omits runtime behaviours. Keep the AGPL engine and code-bearing exports separate from geometry review. |
| [COSMI](https://github.com/ptrvilya/cosmi/blob/c16a5cec091a24f4580c0e76009a7b809f1c3ba0/README.md#code) · [Demos](https://ptrvilya.github.io/cosmi/) | Interaction | Research | The next step for multi-prop action is to anchor each hand to an object over a time window. The project demonstrates motion composed from local contacts. | The reviewed revision had no released inference path. Finger layers alone cannot keep a moving cup in a hand. |
| [Michael Guo · Lina](https://x.com/Michaelzsguo/status/2136301930636861575) | Rendering | Reference | Prioritize mesh-bound splats, camera matching and smoothed joints for a moving portrait. Test 262,144 points as a lower phone budget. | A static PLY has no skin binding. The phone budget is an experiment, with no hardware performance claim. |

## Make a performance

1. Open **Gallery → People → Create avatar → Motion → Import motion**. Choose **Try a wave** for a SprongMotion example with six [Handcraft gestures per hand](../packages/core/studio-assets/NOTICE-handcraft.txt). To keep your own body movement, use **Load body NPY** or generate a performance first, then select **Try six gestures**. File imports are local. [Browser scenario][browser] · [Studio scenario][studio]
2. For more gestures, use **Load finger GLB** with Handcraft’s [hands.glb](https://github.com/kevintngo/handcraft/blob/af2c578e6489afe88bf5dcc092a5da5cac11be68/library/hands.glb) or choose **Reference hands → Finger layer** in the [Handcraft editor](https://kevintngo.github.io/handcraft/). Choose **Left fingers** and **Right fingers** independently. For a greeting, try Point on the left and Wave on the right. Each clip plays once over the body duration. **Use body motion** clears just that hand. [Finger tests][hand] · [Browser scenario][browser]
3. Check the horizontal distance travelled by the hips and the minimum distances between the wrists and between each layered thumb and index tip. Select a measurement to pause on that pose. The review samples the target skeleton at 60 Hz. Joint centres cannot establish skin contact, grasp strength or collisions. Visually inspect how fingers meet props. [Review tests][review] · [Browser scenario][browser]
4. Choose **Download animated GLB** for baked playback. To check it, open the file under **Profile** and choose **Play embedded motion**. For adjustable clothing on supported outfits, try the live GLB or standalone live HTML. [Browser scenario][browser] · [Studio scenario][studio]

Handcraft needs all three joints of all five fingers on the selected hand, plus fitted skin weights to show the pose. The importer takes GLBs up to 16 MiB and ignores wrist animation, event timelines and object paths. The exported animation retains the avatar credit and includes the [Handcraft MIT notice](https://github.com/kevintngo/handcraft/blob/af2c578e6489afe88bf5dcc092a5da5cac11be68/LICENSE) for layered gestures. Preserve source credits and check reuse rights for each motion. [Finger tests][hand] · [Browser scenario][browser]

## Supply a body take

Use a C-order numeric NumPy file with 2–600 frames sampled at 20 Hz. Use float32 or float64, metres, Y up, ground near zero and the HumanML3D 22-joint order. Feed `new_joints` as `(frames, 22, 3)`, unnormalized `new_joint_vecs` as `(frames, 263)` or an unpadded MDM XYZ sample as `(22, 3, frames)`. For vectors, the importer integrates the heading and planar velocity, then rotates the root-relative joint positions into the scene. It uses the reconstructed positions to estimate contacts. Undo any training normalization first. Studio estimates torso twist from the pelvis, spine and shoulders, and infers foot support from speed and floor proximity. The source label reports the layout, so an MDM label alone does not identify the generator. [XYZ tests][xyz]

For MDM, place [studio_motion.py](../pipeline/studio_motion.py) on the generator’s Python path. With the HumanML3D configuration, insert these lines immediately **after** the [upstream results save](https://github.com/GuyTevet/motion-diffusion-model/blob/ef8edce6a53c6ab19e53b4d4dcf15bc0bc60a778/sample/generate.py#L193-L201). The generator recreates the output directory before that save.

```python
from studio_motion import save_studio_take

save_studio_take(os.path.join(out_path, "take.npy"), all_motions, all_lengths, index=0)
```

The adapter requires NumPy, reads an in-memory `(samples, 22, 3, frames)` batch, trims padding using the selected length and creates a new file. Use a fresh path for each take. Keep `results.npy` out of the import path. Studio rejects object arrays, 21-joint KIT motions, unsupported feature layouts and complete batches. [Adapter tests][adapter] · [XYZ tests][xyz]

Use licensed inputs. [HumanML3D preparation](https://github.com/EricGuo5513/HumanML3D/blob/9176e8fb446b71c7d2a725eb5cf6fec1ae3b3c23/README.md) depends on separate source data. The [MDM license notes](https://github.com/GuyTevet/motion-diffusion-model/blob/ef8edce6a53c6ab19e53b4d4dcf15bc0bc60a778/README.md#license) distinguish the code, models and data. No external checkpoint or motion corpus is necessary to run these tests.

## Check a model before fitting

```sh
node pipeline/inspect_external.mjs candidate.glb
node pipeline/inspect_external.mjs --json candidate.vrm
node pipeline/validate_avatar.mjs adapted.glb
```

Inspection uses local metadata. It checks a single skin for joint coverage, counts named morphs and speech channels, and flags buffer or image URIs without opening them. Exit codes are 0 for inspection without a reported blocker, 1 for blockers and 2 for invalid input or usage. A 22/22 match is a naming check. Check the bind pose, skin weights, scale, facial motion and garment fit on the actual character. VRM expressions may use different names. [Inspector tests][check] · [Rig contract](AVATAR-PIPELINE.md#2-the-rig-contract-what-every-avatar-must-expose)

For Humanoit, choose **Build rig → Portable · 4 weights → Export animation rig**. For charbaby, check the emitted mesh against its [facial controls](https://github.com/directed-games/charbaby/blob/cc93f6225e5e929a9e40f76e92c49c9fb28e04a9/src/charbaby/rig/control_composition.py#L39-L69) and [asset dependencies](https://github.com/directed-games/charbaby/blob/cc93f6225e5e929a9e40f76e92c49c9fb28e04a9/README.md). For Anyone3D, export a GLB from the Blender head with expression keys retained. Map joints and targets separately before testing a full companion. Review [Humanoit asset terms](https://github.com/azakhary/humanoit/blob/b802c2a8429c640fa871c23e3491e76a5778f9f4/LICENSES.md) and [charbaby asset terms](https://github.com/directed-games/charbaby/blob/cc93f6225e5e929a9e40f76e92c49c9fb28e04a9/LICENSES.md) before distributing any output.

## Prepare a static Gaussian scene

```sh
node pipeline/inspect_external.mjs portrait.ply
node pipeline/reduce_gaussians.mjs portrait.ply preview.ply --limit 262144
node pipeline/inspect_external.mjs preview.ply
```

Use the geometry file only. The reducer reads vertex-only binary little-endian float PLYs with Graphdeco fields, up to 8 million points and 2 GiB. It favours high-opacity points across occupied spatial cells. The new file keeps XYZ, base colour, opacity, scale and rotation, discarding normals and higher spherical harmonics. The default ceiling is 500,000 points. Use a new output path, then choose **Studio** in **Settings → Scene** and open the preview via **Gaussian scene**. [Reducer and scene decoder tests][ply] · [Local picker](../packages/core/src/components/control/LocalRoomPicker.tsx)

For the [COSMI examples](https://ptrvilya.github.io/cosmi/), compare the moving prop with the wrist throughout a grasp. A future test could measure hand-to-handle drift from pickup to release as well as fingertip spacing. For a moving Gaussian person, plan for mesh attachment and camera calibration before spending more points on detail.

## Repeat the checks

From the workspace root with the project dependencies and NumPy installed, run the following checks. For the browser scenario use the same WebGL configuration as [Avatar Studio][studio].

```sh
node --test pipeline/inspect_external.test.mjs pipeline/reduce_gaussians.test.mjs
python3 -m unittest pipeline.test_studio_motion
pnpm exec vitest run humanMotion.node.test.ts handcraft.node.test.ts takeReview.node.test.ts
pnpm exec playwright test -c playwright.config.capture.ts tests/scenarios/motion-files.spec.ts
```

[xyz]: ../packages/core/src/components/studio/humanMotion.node.test.ts
[hand]: ../packages/core/src/components/studio/handcraft.node.test.ts
[review]: ../packages/core/src/components/studio/takeReview.node.test.ts
[adapter]: ../pipeline/test_studio_motion.py
[browser]: ../tests/scenarios/motion-files.spec.ts
[studio]: ../tests/scenarios/avatar-studio.spec.ts
[check]: ../pipeline/inspect_external.test.mjs
[ply]: ../pipeline/reduce_gaussians.test.mjs
