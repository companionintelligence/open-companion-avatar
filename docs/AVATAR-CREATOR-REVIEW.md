# Avatar creation in Companion

**Recommendation** — Give people three clear ways to start. Choose an original character for creative freedom, fit an editable human when a likeness matters, or reconstruct a real capture when preserving the person's clothing and proportions matters. Let each workflow say what the resulting file can do. [Workshop scenario][flow] · [Photo and scan scenarios][studio]

## What the framework does well and where it falls short

| Starting point | What survives editing and export | Main limitation |
| --- | --- | --- |
| Original Workshop character | A small recipe regenerates the rig, face and wardrobe. Studio can wear it, animate it or rebuild it from its GLB. [Round trip][flow] | The six biped families can stand or use a wheelchair. Cat, wolf, stag, dragon and griffin share a four-legged rig. Only standing bipeds support humanoid motion import and VRM. [Motion checks][flow] · [Chair][chair] · [Creature][creature] |
| Workshop Photo | A single full-length photo, 4–24 numbered views or a turn video produce a textured rig with swappable clothing, facial controls and motion clips. [Guide](../packages/creator/CAPTURE.md) · [Tests](../packages/creator/src/human.test.ts) | Depth is estimated for one view. Background, occlusion and misalignment can distort the surface. Eyes deform the photograph. Fitted clothes inherit the captured silhouette. [Face](../packages/creator/src/humanFace.test.ts) · [Fitting](../packages/creator/src/humanOutfit.test.ts) [Handoff scenario][flow] |
| Library character or photo fit | Studio combines compatible faces, clothes, captured colors and fitted geometry. The design can carry a voice and role. [Studio scenarios][studio] | The underlying wardrobe has two frames and ten starting faces. Compatibility groups restrict which parts mix. The underlying assets have [separate terms](../NOTICE.md#ready-player-me-avatars). [Assembly tests][assembly] |
| Full turn from photos or video | A new surface, texture, measured skeleton and available face, hand and hair detail travel in a scan GLB. Studio can inspect its coverage. [Scan tests][studio] | Capture quality, visibility and pose still dominate fidelity. A silhouette score cannot certify identity or photorealism. [Held-out evaluation][scan] |
| An external character, performance or effect | The framework already has avatar loading, facial animation, motion import, a local inspection tool and procedural orbs. [Rig guide](avatar.md) · [Import and preflight checks][interop] | Rendering a file and reconstructing its editable source are different jobs. The Workshop recipe is required to regenerate its parts. Studio's GLB workflow expects a compatible skeleton and garments. [Import tests][round] |

The previous [three-capture evaluation][scan] reported held-out mean silhouette IoU of **0.884** for the photo set and **0.782** and **0.795** for the two videos. The worst held-out head overlap for one video was **0.493**. These are small-sample reconstruction results. They give no basis for claiming consistent 360° photorealism. For someone making a fictional character, the most useful improvement was a way to author a new model without a capture, pretrained weights or a licensed character base.

## What we borrowed from the ecosystem

The [earlier ten-project comparison](AVATAR-STUDIO.md#review-of-the-ten-projects) and [motion interoperability review][interop] cover the original references. Four ideas are especially useful for an open creator.

1. **Reproducibility.** [DiceBear](https://www.dicebear.com/how-to-use/js-library/) demonstrates seeded designs. Workshop supports deterministic variations and stores the actual parameters. A person can change just the outfit without rerolling their face. [Recipe tests][generator]
2. **Editable construction.** [MPFB](https://static.makehumancommunity.org/mpfb.html) and the [Humanoit editor](https://github.com/azakhary/humanoit) are useful references for combining a body and fitted parts. Workshop generates original geometry under one set of controls. Bipeds can wear four outfits plus up to eight community packs. Four-legged characters have a separate selection of collars and scarves. Shape and voice are independent of gender. [Body tests][body] · [Editor check][offline]
3. **Interchange that can be checked.** The [VRM 1.0 specification](https://github.com/vrm-c/vrm-specification/tree/master/specification/VRMC_vrm-1.0) provides a common humanoid vocabulary. The VRM test loads each export through three-vrm, checks 54 bone assignments and 16 preset expressions, and exercises the eyelids. The separate GLB test plays joint and facial tracks. [VRM round trip][round] · [GLB tests][generator]
4. **Performance independent of identity.** The existing [motion import tools][interop] separate hand gestures and body trajectories. Workshop bipeds expose 52 named facial controls and 14 speech shapes. Walk, Roll and Fly use the appropriate rig and cycle in place. [Creature motions][creature] · [Chair motion][chair] [Local audio analysis](../packages/creator/src/humanVoice.test.ts) drives facial animation on original and photo rigs. The acoustic estimates can miss phonemes. [Head tests][head] · [Animation tests][generator]

## What is open source

[Avatar Workshop](../packages/creator/README.md) is an independent TypeScript generator and browser editor. Its [MIT license](../packages/creator/LICENSE) covers the new package and original starter designs. It can be built without Companion assets. Its editor operates locally and the browser test blocks network access. [Offline check][offline] · [Build](../packages/creator/demo/build.mjs)

The wider Companion application retains [PolyForm Noncommercial](../LICENSE). Its restriction on commercial use conflicts with section 6 of the [Open Source Definition](https://opensource.org/osd). The [MIT package](https://opensource.org/license/mit) is the reusable OSS boundary. Keep [third-party asset notices](../NOTICE.md) with any applicable content. VRM author and usage choices are per-file metadata, separate from the software license. [Permissions tests][generator]

## Where the creator stands now

| Area | What you can do locally | Remaining limits |
| --- | --- | --- |
| Representation | Combine face width, age details, facial hair, freckles, shoulder and hip width. Give a biped a wheelchair with a seated rest pose and a Roll clip. [Head][head] · [Fit][pack] · [Chair][chair] | A stylized body and one manual chair cover a small part of human variation. Fit and reach still need feedback from people using these devices. |
| Different anatomies | Cat, stag, wolf, griffin and dragon have articulated legs, a moving tail and a greeting. Griffin and dragon also have articulated wings. [Creature tests][creature] · [Stage tests][stage] | The five animals share a rig family. There is no general retargeter for arbitrary skeletons or physically simulated flight. |
| Community contributions | Share a wardrobe from the offline editor. Add original shapes or indexed mesh panels through a [documented JSON format](../packages/creator/PACKS.md). Files include source, author and license. [Pack tests][pack] · [Offline check][offline] | A biped can combine up to eight ordered packs within 128 KiB. Extra geometry can overlap the avatar. The file records the creator’s attribution without verifying ownership. |
| Surface and movement | Woven, matte, satin and metal finishes use physical material parameters. Live GLB keeps hair and garment springs free to react to new motion. Animated GLB records their motion. [Export guide](../packages/creator/PHYSICS.md) · [Reload test](../packages/core/src/components/studio/workshopDynamics.node.test.ts) [Materials][pack] · [Hair tests][hair] · [GLB export][hairExport] | The weave texture is generated in the browser. Live secondary motion requires spring support in the viewer. Guides approximate groups of strands. The [surface solver](../packages/creator/FABRIC.md) handles the cape and apron panels directly and uses a fitted shell for upper garments. [Recorded playback](../packages/creator/src/recordFabric.test.ts) works in viewers with animated morphs. |

## What to measure next

- Check arm reach, seat clearance and garment penetrations across body shapes and contributed packs. Current checks cover [extreme proportions][body], [seated poses][chair] and [stage framing](../packages/core/src/components/scene/avatar/stageHead.node.test.ts).
- Test more rigs, materials and motion in independent viewers. Compare the same pose at several frame rates on mobile hardware. A viewer must implement a solver to simulate new cloth motion. Recorded folds can use ordinary morph tracks. [Cloth compatibility](AVATAR-STUDIO.md#self-collision-in-a-glb)
- Expand the [held-out capture evaluation][scan] with diverse real captures and per-angle comparisons. Keep capture fidelity separate from procedural character coverage.

[chair]: ../packages/creator/src/chair.test.ts
[creature]: ../packages/creator/src/creature.test.ts
[pack]: ../packages/creator/src/community.test.ts
[hair]: ../packages/creator/src/hair.test.ts
[hairExport]: ../packages/core/src/components/studio/hairExport.node.test.ts
[stage]: ../packages/core/src/components/scene/avatar/workshopStage.node.test.ts
[flow]: ../tests/scenarios/workshop.spec.ts
[studio]: ../tests/scenarios/avatar-studio.spec.ts
[scan]: SCAN-VERIFICATION.md
[interop]: STUDIO-INTEROP.md
[assembly]: ../packages/core/src/components/studio/assemble.node.test.ts
[generator]: ../packages/creator/src/creator.test.ts
[body]: ../packages/creator/src/body.test.ts
[head]: ../packages/creator/src/head.test.ts
[offline]: ../packages/creator/demo/check.mjs
[round]: ../packages/core/src/components/studio/workshop.node.test.ts
