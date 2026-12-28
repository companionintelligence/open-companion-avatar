# Fit and animate a face offline

Choose a human whose head and body are close to the intended result. Open **Fit face from photos** in the picker, or **Character lab → Face**. The selected body, hair and outfit remain editable. [Offline browser check](demo/check-face-lab.mjs)

1. Pick a sharp, neutral front view and two views turned roughly 30–45° left and right. Use the same person and similar soft lighting. Keep the mouth relaxed, take off glasses, move hair off the eyes and avoid filters. Choose up to six JPEG, PNG or WebP images together. **Use profile photos** reuses your existing references. The fitter needs a near-front view. It can reject duplicate angles, small faces, groups or extreme poses. Check the per-view report. The same skin sample may be seen from multiple cameras. [Camera tests](src/portraitSolve.test.ts) · [Photo reader](demo/portraitInput.ts)
2. Inspect the face from the side. Switch **Inspect surface** to **Clay** for untextured skin or **Photo coverage** for the texture blend. Teal marks a contribution from the photographs. Gray marks the underlying atlas. This visualizes skin colour coverage only. Hair, eyes, teeth and the unseen cranium are separate. [Texture tests](src/portraitBake.test.ts) · [Inspector check](demo/check-face-lab.mjs)
3. **Try expressions** plays a four-second rig check. **Pose the face** lets you inspect blink, gaze, smile, jaw, brows and pucker. **Track video** reads a local 0.5–12 second clip in a format your browser decodes. Start facing the camera, keep one face visible and avoid cuts. Capture samples at 24 Hz, measures head turns relative to the initial pose and fills short gaps. It rejects extended tracking losses. The take is silent. [Capture implementation](demo/recordFace.ts) · [Rig checks](src/faceTake.test.ts)
4. Export from **Face** before leaving. Choose **Animated GLB** and play the **Face capture** clip in an animation-capable viewer. **Live HTML** runs the hair and cloth simulation offline. The pose sliders are for inspection. **Apply design** transfers appearance, and **Profile → Save locally** stores a character. Neither saves a performance. [Export and reload check](demo/check-face-lab.mjs)

### What a saved file contains

The fit saves 468 three-dimensional displacements, a 524 × 436 colour patch, a skin tone, a view count and editable appearance controls. The GLB retains an editable recipe and textures. Treat exports, thumbnails and backups as personal data. Direct Face inputs stay in memory during processing. Saving a Profile that contains references retains those reference images separately. Isolated hair, pose, outfit and shoe records omit the identity patch. [Storage tests](src/portraitSurface.test.ts) · [Offline export checks](demo/check-face-lab.mjs)

### Where likeness comes from

- [Calibration](demo/calibrate-face.mjs) associates landmark indices with triangles of the bundled [CC0 human mesh](real/SOURCES.md). The [solver](src/portraitSolve.ts) estimates each camera and fits one shared shape. It downweights occluded, expressive and inconsistent points, then smooths the bounded corrections across the base. The mouth and eye regions move together locally to preserve articulation. [Held-out geometry and neck tests](src/portraitSolve.test.ts) · [Seam test](src/realSurface.test.ts)
- The [skin bake](src/portraitBake.ts) projects visible samples into UV space, registers the lips, corrects exposure and feathers the boundary. Eye openings and mouth interiors stay clear. The [surface tests](src/portraitSurface.test.ts) check iris estimates and bounded relief from local contrast. Fine relief, pore texture and roughness approximate skin under changing lights. These cues cannot recover measured depth or separate all baked shadows.
- [Brow and lash attachments](src/realFaceHair.test.ts) follow the same animated triangles as the skin. [Skin tests](src/realSkin.test.ts) check animated normals and their GLB round trip. [Hair tests](src/strandMotion.test.ts) cover all six grooms, pinned roots, separate tip motion for each solid fiber, and export. Shared guides shape the locks. The editor and live HTML add up to 4 mm of spring-driven tip flex. Animated GLB records guide movement. Individual fiber collisions are outside the solver.
- This is an independent implementation for a fixed rig. It does not use SnapHead model weights or recover an arbitrary head, hairline or rear view. A good landmark fit can coexist with an inaccurate nose profile, eyelid shape, hair or skin reflectance. Extreme poses, tinted light, facial hair and occlusion can reduce likeness.

### Repeat the measurements

Build with the vision and motion packs as described in [README](README.md). Install Playwright Chromium. Use the following commands from the creator directory. Replace paths with your private inputs.

```sh
FIT_PERSON=Jonah node demo/check-face-fit.mjs /private/photos/{25,23,27,22,28,24,26}.jpg
FIT_PERSON=Jonah FIT_PREVIEW=/private/preview.png node demo/check-face-fit.mjs /private/photos/{25,23,27,24,26}.jpg
FIT_PERSON=Mei node demo/check-face-fit.mjs /private/portrait-fixtures/view{0..6}.jpg
node demo/check-face-lab.mjs /private/proof /private/portrait-fixtures/acting.webm /private/portrait-fixtures/view{0..5}.jpg
```

The [fit check](demo/check-face-fit.mjs) uses the first one, three and five inputs for runs with at least six files. Each subsequent file after the first five stays held out. Up to five files run a single fit with all submitted views. **allMedian** and **allP95** measure the median and 95th percentile 2D landmark distance after camera alignment, divided by the projected length of a nominal 130 mm span, in percent. Lower is better. The comparison below includes all 468 landmarks in each held-out view. The separate **percent** field filters by the solver weights.

Real photographs and subject by **Yukihiro Iwayama**, [Full Body Photogrammetry](https://github.com/HappyOcean/Full_Body_Photogrammetry). In the first command the two held-out photographs are 24 and 26. The last two candidate inputs, 22 and 28, failed detection. The second command fits all five usable views for inspection, leaving no independent test view. The fictional fixture uses seven rendered Leila views and a silent performance as input for Mei. [Measurement script](demo/check-face-fit.mjs) · [Projection tests](src/portraitSolve.test.ts)

| Fit | Held-out medians, % | Held-out 95th percentiles, % |
| --- | --- | --- |
| Unfitted Jonah | 2.09 / 1.99 | 4.82 / 4.69 |
| One real view | 1.75 / 1.71 | 4.13 / 3.92 |
| Three real views | 1.45 / 1.45 | 3.70 / 3.75 |
| Unfitted Mei | 1.79 / 1.78 | 4.25 / 4.11 |
| One synthetic view | 1.47 / 1.43 | 3.55 / 3.44 |
| Three synthetic views | 1.28 / 1.27 | 3.32 / 3.13 |
| Five synthetic views | 1.30 / 1.23 | 3.36 / 3.19 |

The [offline scenario](demo/check-face-lab.mjs) tracked 95 of 96 frames of the four-second synthetic video. One frame was interpolated. These checks use one real subject and one synthetic source. They do not establish general photorealism, real-video expression fidelity, metric 3D accuracy or demographic coverage. The detector also supplies the reference landmarks. An independent 3D scan and independent evaluation across a diverse group would give stronger evidence.
