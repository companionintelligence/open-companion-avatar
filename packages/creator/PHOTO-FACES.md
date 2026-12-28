# Fit and animate a face offline

Choose a human whose head and body are close to the intended result. Open **Fit face from photos or video** in the picker, or **Character lab → Face**. The selected body, hair and outfit remain editable. [Offline browser check](demo/check-face-lab.mjs)

### Choose one source for the face

**Fit from photos** accepts one to six JPEG, PNG or WebP images together, plus HEIC or HEIF if the browser can decode them. On Mac, use Preview → File → Export → JPEG if decoding fails. Keep each file within 32 MiB and 64 megapixels. **Use profile photos** reuses existing references. [Photo reader tests](src/portraitInput.test.ts)

**Fit from video** accepts one 0.5–12 second MP4, MOV or WebM up to 128 MiB, subject to browser codec support. Keep one relaxed face close to the camera, include a clear front view and turn slowly about 35° in each direction. Use even light and remove glasses. The fitter checks up to 60 frames for sharpness, expression, alignment and angle, then reads up to six distinct views at higher detail. A stationary video may contribute only one view. Use **Track video** separately to animate the result. [Selection tests](src/portraitFrames.test.ts) · [Decoder tests](src/recordFace.test.ts) · [Offline fit](demo/check-face-lab.mjs)

### Check the result

1. Select a photo number or timestamp to rotate to its estimated angle. The same skin sample may be visible in several views. **Cancel** stops a pending read. When you replace an existing fit, **Undo refit** restores the previous face in the current session. **Remove photo fit** clears the fitted identity. [Camera tests](src/portraitSolve.test.ts) · [Cancel and retry](../../tests/scenarios/face-fit.spec.ts) · [Undo check](demo/check-face-lab.mjs)
2. Inspect the face from the side. Switch **Inspect surface** to **Clay** for untextured skin or **Photo coverage** for the texture blend. Teal marks a contribution from the photographs. Gray marks the underlying atlas. This visualizes skin colour coverage only. Hair, eyes, teeth and the unseen cranium are separate. [Texture tests](src/portraitBake.test.ts) · [Inspector check](demo/check-face-lab.mjs)
3. **Try expressions** plays a four-second rig check. **Pose the face** lets you inspect blink, gaze, smile, jaw, brows and pucker. **Track video** reads a local 0.5–12 second clip in a format your browser decodes. Start facing the camera, keep one face visible and avoid cuts. Capture samples at about 24 Hz, preserves the clip duration, measures head turns relative to the initial pose and fills short gaps. It rejects extended tracking losses. The take is silent. [Timing tests](src/recordFace.test.ts) · [Scrubbing test](src/labScene.test.ts) · [Rig checks](src/faceTake.test.ts)
4. Export from **Face** before leaving. Choose **Animated GLB** and play the **Face capture** clip in an animation-capable viewer. **Live HTML** runs the hair and cloth simulation offline. The pose sliders are for inspection. **Apply design** transfers appearance, and **Profile → Save locally** stores a character. Neither saves a performance. [Export and reload check](demo/check-face-lab.mjs)

### What a saved file contains

The fit saves 468 three-dimensional displacements, a 524 × 436 colour patch, a skin tone, a view count and editable appearance controls. The GLB retains an editable recipe and textures. Treat exports, thumbnails and backups as personal data. Direct Face inputs stay in memory during processing. Saving a Profile that contains references retains those reference images separately. Isolated hair, pose, outfit and shoe records omit the identity patch. [Storage tests](src/portraitSurface.test.ts) · [Offline export checks](demo/check-face-lab.mjs)

### Where likeness comes from

- [Calibration](demo/calibrate-face.mjs) associates landmark indices with triangles of the bundled [CC0 human mesh](real/SOURCES.md). The [solver](src/portraitSolve.ts) estimates each camera and fits one shared shape. It downweights occluded, expressive and inconsistent points, then smooths the bounded corrections across the base. The mouth and eye regions move together locally to preserve articulation. [Held-out geometry and neck tests](src/portraitSolve.test.ts) · [Seam test](src/realSurface.test.ts)
- The [skin bake](src/portraitBake.ts) projects visible samples into UV space, registers the lips, corrects exposure and feathers the boundary. When two reliable views agree on colour, it reduces the influence of an isolated glare spot, shadow or colour cast in a third. [Colour tests](src/portraitBake.test.ts) Eye openings and mouth interiors stay clear. The [surface tests](src/portraitSurface.test.ts) check iris estimates and bounded relief from local contrast. Fine relief, pore texture and roughness approximate skin under changing lights. These cues cannot recover measured depth or separate all baked shadows.
- [Brow and lash attachments](src/realFaceHair.test.ts) follow the same animated triangles as the skin. [Skin tests](src/realSkin.test.ts) check animated normals and their GLB round trip. [Hair tests](src/strandMotion.test.ts) cover all six grooms, pinned roots, separate tip motion for each solid fiber, and export. Shared guides shape the locks. The editor and live HTML add up to 4 mm of spring-driven tip flex. Animated GLB records guide movement. Individual fiber collisions are outside the solver.
- This is an independent implementation for a fixed rig. It does not use SnapHead model weights or recover an arbitrary head, hairline or rear view. A good landmark fit can coexist with an inaccurate nose profile, eyelid shape, hair or skin reflectance. Extreme poses, tinted light, facial hair and occlusion can reduce likeness.

### Repeat the measurements

Build with the vision and motion packs as described in [README](README.md). Install Playwright Chromium. Use the following commands from the creator directory. Replace paths with your private inputs.

```sh
FIT_PERSON=Jonah node demo/check-face-fit.mjs /private/photos/{25,23,27,22,28,24,26}.jpg
FIT_PERSON=Jonah FIT_PREVIEW=/private/preview.png node demo/check-face-fit.mjs /private/photos/{25,23,27,24,26}.jpg
FIT_PERSON=Mei node demo/check-face-fit.mjs ../../tests/data/portrait-fixtures/view{0..6}.jpg
FIT_PERSON=Mei FIT_TURN=../../tests/data/portrait-fixtures/acting.webm node demo/check-face-fit.mjs ../../tests/data/portrait-fixtures/view{0..6}.jpg
node demo/check-face-lab.mjs /private/proof /private/portrait-fixtures/acting.webm /private/portrait-fixtures/view{0..5}.jpg
```

With `FIT_TURN`, the [fit check](demo/check-face-fit.mjs) estimates the face from that video and holds out every supplied photograph. With photos alone, it uses the first one, three and five inputs for runs with at least six files. Each subsequent file after the first five stays held out. Up to five files run a single fit with all submitted views. **allMedian** and **allP95** measure the median and 95th percentile 2D landmark distance after camera alignment, divided by the projected length of a nominal 130 mm span, in percent. Lower is better. The comparison below includes all 468 landmarks in each held-out view. The separate **percent** field filters by the solver weights.

Real photographs and subject by **Yukihiro Iwayama**, [Full Body Photogrammetry](https://github.com/HappyOcean/Full_Body_Photogrammetry). In the first command the two held-out photographs are 24 and 26. The last two candidate inputs, 22 and 28, failed detection. The second command fits all five usable views for inspection, leaving no independent test view. The fictional fixture uses seven rendered Leila views and a silent performance as input for Mei. [Measurement script](demo/check-face-fit.mjs) · [Projection tests](src/portraitSolve.test.ts)

| Fit | Held-out medians, % | Held-out 95th percentiles, % |
| --- | --- | --- |
| Unfitted Jonah | 2.06 / 2.00 | 4.72 / 4.71 |
| One real view | 1.72 / 1.70 | 4.10 / 4.00 |
| Three real views | 1.43 / 1.46 | 3.74 / 3.74 |
| Unfitted Mei | 1.79 / 1.78 | 4.25 / 4.11 |
| One synthetic view | 1.47 / 1.43 | 3.55 / 3.44 |
| Three synthetic views | 1.28 / 1.27 | 3.32 / 3.13 |
| Five synthetic views | 1.30 / 1.23 | 3.36 / 3.19 |

The [video fit check](demo/check-face-fit.mjs) selected five views from the four-second synthetic clip. On the seven held-out stills, the median distance across the 468 landmarks improved in each case. For views 5 and 6 it fell from 1.79% and 1.78% to 1.33% and 1.30%. The [offline scenario](demo/check-face-lab.mjs) separately tracked 96 of 96 performance frames in Linux Chromium. Decoder and detector results can vary. These checks use one real subject and one synthetic source. They do not establish general photorealism, real-video expression fidelity, metric 3D accuracy or demographic coverage. The detector also supplies the reference landmarks. An independent 3D scan and independent evaluation across a diverse group would give stronger evidence.
