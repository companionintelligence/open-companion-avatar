# SnapHead 0.6.0 review for Avatar Studio

**Recommendation — keep SnapHead optional.** Its strongest ideas are fitting one head across several views, showing what each photo contributed, and keeping individual facial hairs attached during edits. Use a user-supplied GLB as a visual reference. Preserve the creator’s editable body, expressions and speech rig. Replacing the head directly would leave the new face motionless.

This review covers [source revision `874cc499e4a9c286a56609867c2e62262474f06b`](https://github.com/SnapHead3D/SnapHead/tree/874cc499e4a9c286a56609867c2e62262474f06b) and the [v0.6.0 release](https://github.com/SnapHead3D/SnapHead/releases/tag/v0.6.0). We read the source, inspected the released Iris files and validated the GLB. We did not install SnapHead, run its predictors or reconstruct a person.

## What the released head actually contains

The [sample archive](https://github.com/SnapHead3D/SnapHead/releases/download/v0.6.0/snaphead-0.6.0-sample.zip) matched GitHub’s published SHA-256, `d5d7e80b975fa1809c29df4d7f3959fd5eb167f2a7c8f023c3a186aea0ddbc65`. Its enclosed README identifies Iris as a fictional adult from a generated portrait, specifies noncommercial research and asks recipients to retain the notices. **This sample cannot establish real-person likeness or unseen-view accuracy.** No sample assets are included here.

| Local inspection of Iris | Result |
| --- | --- |
| GLB | 18,292,052 bytes, SHA-256 `ae4af95226a6f466a85c576d56462dc937ca48a6ff4faf9f88ac65e8804b0f5d` |
| [Khronos glTF Validator](https://github.com/KhronosGroup/glTF-Validator) 2.0.0-dev.3.10 | 0 errors, 0 warnings |
| Geometry | 10 indexed triangle meshes, 86,952 position entries, 163,012 triangles |
| Face parts | Skin, scalp, socket, gums, teeth, eyes, two eyebrows and two sets of lashes. Brows and lashes alone cost 47,154 triangles, about 29% of the total. |
| Materials | Skin and scalp have tangents. Base color, roughness and ambient occlusion maps are 2560 × 1824. The normal map is 3840 × 2736. |
| Animation | 0 skins, 0 joints, 0 morph targets, 0 animation clips |
| USDZ archive | `iris.usda` and four PNGs. Only the container contents were checked. |

**What I saw in the render.** I opened Iris in the [reference viewer](../packages/creator/demo/labHead.ts) using the [offline browser check](../packages/creator/demo/check-lab.mjs). At a matched camera angle the clay view retains the cheek contour, orbital rims, nose projection, lip separation and chin. The textured view adds substantial contrast around the eyelids and brows. The profile shows an ear and a continuous bare scalp, plus an open bust cut across the shoulders. A body attachment would need an explicit neck boundary, aligned normals, matched skin tone and a weight transition across the seam. A clay pass helps expose those problems before shading can hide them. These are visual observations of the supplied sample. They say nothing about its agreement with an unseen photograph.

**Rendering cost matters in WebXR.** From the four verified image sizes above, decoding every map as RGBA8 would require 93.5 MiB before mipmaps and approximately 124.7 MiB with a full mip chain. This is an arithmetic estimate, excluding geometry, framebuffers and CPU copies. The actual footprint depends on the renderer and texture formats. Skin and scalp together account for 89,152 triangles, while the brows alone contribute 34,410. For multiple visible characters I would first test distance-based brow and lash simplification, then lower-resolution maps for background characters. Keep the original for close-up comparisons. [Geometry and image checks](../packages/creator/src/snapHead.test.ts)

### Reproduce the inspection offline

After extracting the sample locally, point `SNAPHEAD_IRIS_DIR` at the directory containing both files. From the repository root, the [Node inspector](../packages/creator/demo/inspect-snaphead.mjs) runs without installing dependencies. Omit the last path to inspect a GLB alone.

```sh
export SNAPHEAD_IRIS_DIR=/path/to/snaphead-0.6.0-sample
node packages/creator/demo/inspect-snaphead.mjs "$SNAPHEAD_IRIS_DIR/Iris.glb" "$SNAPHEAD_IRIS_DIR/Iris.usdz"
```

The JSON report includes the GLB digest, mesh counts, tangents, PNG dimensions and optional USDZ entry names. Position counts include duplicates at seams. The [shared reader](../packages/creator/demo/snapHead.mjs) accepts only the static, embedded SnapHead format. Files with animation, skinning or morph targets fail inspection, so the corresponding counts in successful reports are always zero. The separate Khronos result above checks format conformance. Neither check measures likeness.

The [regression tests](../packages/creator/src/snapHead.test.ts) build a tiny synthetic fixture and verify that the [browser preview](../packages/creator/demo/labHead.ts) rejects malformed geometry, cycles, oversized files, external URLs and corrupt PNGs before loading. With the repository dependencies installed, run the following command in the same shell to include Iris. Without `SNAPHEAD_IRIS_DIR`, the release-specific check is skipped.

```sh
pnpm --filter @ci-avatar/creator exec vitest run src/snapHead.test.ts
```

For editing in a DCC tool, [SnapHead’s export guide](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/GUIDE.md#L59-L76) recommends USDZ to preserve skin and scalp quads plus all material maps. FBX uses centimeters. OBJ, GLB and USDZ use meters. Keep strand triangles separate during subdivision. Treat normal and roughness maps as data and respect the OpenGL normal convention.

## How the likeness is built

1. **Choose the anchor photo carefully.** The [capture guide](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/GUIDE.md#L38-L57) accepts one near-frontal portrait and up to four more views. The first image drives the eyes and lips. The [prediction stage](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/gnm_compare/infer.py#L56-L101) combines GLR landmarks, GMR estimates and a Google GNM head. A [correspondence map](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/notices/TEMPLATES.md#L3-L5) connects this model to ICT FaceKit Light. The editable result depends on fixed topology.
2. **Share shape, fit each camera separately.** A [robust Gauss–Newton solve](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/multiview/solve.py#L69-L196) shares identity across photos while adjusting expression, pose, translation and focal length per view. It strongly regularizes teeth because the landmarks cannot constrain them. [Neutralization and relaxation](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/wholehead/agent.py#L95-L167) adjust lids, lips and contacts before baking. The [lower head fit](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/wholehead/lower.py#L17-L44) moves ears with nearby skin. A [16-mode statistical basis](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/notices/HUTUBS.md#L3-L7) informs the crown, sides and back. Even a convincing profile leaves parts of the skull inferred.
3. **Distinguish captured texture from synthesized detail.** [Additional views](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/multiview/paint.py#L145-L179) match color where cheeks overlap and favor previously unsupported areas. The code records gain, overlap and contributing texels. With 500 or fewer shared samples it leaves gain at unity, so mismatched exposure deserves a seam check. The [skin bake](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/dermis/synthesis.py#L244-L264) seeds [procedural pores and roughness](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/dermis/synthesis.py#L106-L167) from the atlas. Inspect under moving light for residual photographic shadows and compare against an untextured render.
4. **Separate strands from skin.** [Roots store triangle and barycentric coordinates](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/groom/anchors.py#L1-L43). A local frame transports each strand when the surface changes. Reindexing the skin invalidates those attachments. [Regional edits](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/GUIDE.md#L236-L248) control coverage, length and direction. Coverage counts occupied 3 mm cells. [Export](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/groom/delivery.py#L7-L36) bakes colored tubes into meshes. The resulting triangles provide neither scalp hair dynamics nor animated lash attachments in Iris.

## Accuracy and failure modes

The [view filter](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/multiview/agent.py#L50-L89) warns above 0.003 and retries at 0.005 or higher while additional views remain. The statistic is median landmark reprojection distance divided by the landmark bounding-box diagonal. It measures agreement with the fitted images. It cannot measure millimeters of skull error or establish that everyone pictured is the same person.

The [fitting objective](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/multiview/solve.py#L69-L121) weights landmarks by validity and confidence. The [final view score](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/multiview/solve.py#L192-L196) takes a median across all point errors with no corresponding mask. Occluded landmarks could influence rejection even when they contributed little to the fit. A regression test should vary low-confidence points while holding all trusted observations fixed.

**Order can affect which image gets discarded.** When the primary photo has the largest residual, `max(worst - 1, 0)` removes the first supplementary image. An excellent side view could therefore be rejected because of a poor anchor. This is a source-level finding. Test it by holding the front photo fixed, reversing the side views and comparing accepted files and fitted geometry. A useful alternative is to request another primary image when it fits worst. [Per-view comparisons](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/multiview/agent.py#L130-L143) help users see the consequence.

A small worked example shows the [first rejection decision](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/engine/core/multiview/agent.py#L60-L74). These are hypothetical normalized residuals. The eventual solve can change after each removal.

| Input order | Residuals in order | First discarded view |
| --- | --- | --- |
| Front, left, right | 0.006, 0.001, 0.002 | Left, the best-fitting view |
| Front, right, left | 0.006, 0.002, 0.001 | Right |
| Front, left, right | 0.001, 0.002, 0.006 | Right, the worst-fitting view |

A regression test should keep the image identifiers fixed while permuting the helpers, include a primary-image outlier and report the decision for every view. If the anchor fits worst, flag it for review before dropping any helpers. To assess the scoring issue separately, hold the valid correspondences fixed and perturb only masked points. The view decision should stay unchanged.

The public tests cover [installation and cache checks](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/tests/test_install.py#L28-L77), [groom controls](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/tests/test_guides.py#L13-L62) and [project behavior](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/tests/test_neutral.py#L99-L127). The multi-photo test uses placeholder bytes and bypasses processing. The [export test](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/tests/test_neutral.py#L147-L180) substitutes an exporter. I found no held-out 3D accuracy study in these tests. The [model notes](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/MODEL_CARD.md#L3-L18) flag hidden eyes, residual smiles, beard occlusion and overlapping mouth surfaces.

## Local operation and redistribution

- **Deployment.** [Upstream requirements](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/GUIDE.md#L7-L17) specify Linux x86-64, about 4.06 GiB of initial downloads and 14 GiB on disk plus projects. The [three-photo estimate](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/GUIDE.md#L38-L41) is six minutes on four CPU cores, unverified here. [Two Python runtimes, CPU JAX, MediaPipe, libigl, ONNX Runtime and OpenCV](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/DEPENDENCIES.md#L3-L24) plus [native rasterization and collision libraries](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/notices/NATIVE.md#L1-L3) make this a desktop workload. An [offline cache](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/GUIDE.md#L218-L222) can be prepared in advance.
- **Privacy.** [Project creation](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/app/jobs.py#L496-L515) copies original photos into a private project directory. [Storage guidance](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/GUIDE.md#L115-L117) lists facial data and previews under `~/.local/share/snaphead/projects` and warns that an agent may forward previews to its provider. Use the local CLI directly for sensitive inputs. Make retention and deletion explicit.
- **Rights.** [Apache-2.0 applies to original code and documentation](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/THIRD_PARTY.md#L3-L13). Keep ICT’s MIT notice with exports containing substantial template material. The HUTUBS basis carries CC BY 4.0. Contributors offer [Ava-256-derived fitted parameters under CC BY-NC 4.0](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/notices/REGRESSORS.md#L3-L5). Check [downloaded model terms](https://github.com/SnapHead3D/SnapHead/blob/874cc499e4a9c286a56609867c2e62262474f06b/THIRD_PARTY.md#L15-L26) separately, particularly face parsers and converted 3DDFA weights. Do not redistribute the whole cache under the code license or infer a universal license for every output.

## What the review changed in Companion

Open **Create avatar → Humans → Character lab → Profile → Inspect SnapHead GLB**. In a standalone build select a human and use the same lab. The [offline browser scenario](../packages/creator/demo/check-lab.mjs) with the release sample opened a 1320 × 880 comparison of three angles in two materials. This path accepts a bounded static GLB, leaves the user’s rig in place and keeps the head out of saved characters and exports. It provides a visual check of what comes from texture, especially around the eyelids, lips and profile. It does not estimate identity or transfer likeness. [Host integration test](../tests/scenarios/character-lab.spec.ts) · [Reference viewer](../packages/creator/demo/labHead.ts)

## From a reference to an animated face

**Create avatar → Humans → Fit face from photos or video** starts a separate local fit. The [Studio test](../tests/scenarios/face-fit.spec.ts) checks duplicate rejection, transfer, restyling and GLB export. The [standalone path](../packages/creator/demo/check-face-lab.mjs) covers multi-view fitting, skin contribution and clay previews, tracking a short video and exporting the take. The original SnapHead GLB inspector remains separate.

The [photo guide and measurements](../packages/creator/PHOTO-FACES.md) report errors for every held-out landmark, including difficult points. Three usable inputs improved both held-out angles for one photographed subject. Two extreme views were rejected. [Fitting regressions](../packages/creator/src/portraitSolve.test.ts) cover order, masked landmarks and view filtering. [Attachment checks](../packages/creator/src/realFaceHair.test.ts) and the [neck seam regression](../packages/creator/src/realSurface.test.ts) exercise the animated geometry.

## Further validation

1. Keep [local reference inspection](../packages/creator/demo/labHead.ts) separate from the [editable human model](../packages/creator/real/SOURCES.md). Compare textured and clay views at identical angles. Keep a provenance record if the user later transfers geometry or materials.
2. Evaluate silhouette constraints alongside the current landmark fit, especially for the chin, nose and temple. Extend the [face and speech tests](../packages/creator/src/realExpressions.test.ts), [strand round trip](../packages/creator/src/realHair.test.ts) and [export scenario](../tests/scenarios/real-humans.spec.ts) with blink, smile and speech checks for floating roots, lip gaps and tooth intersections.
3. Before claiming consistent 360° likeness, compare one versus three versus five inputs on consenting subjects. Reserve camera angles and video frames that never enter fitting. Measure silhouette overlap and normalized landmark error on held-out views, and median and 95th-percentile surface distances against aligned scans where available. Report measured and inferred regions separately, including failures across skin tones, ages, facial hair, glasses and lighting.
