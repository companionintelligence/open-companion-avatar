# Fit and animate a face offline

Choose a human whose head and body are close to the intended result. Open **Fit face from photos or video** in the picker, or **Character lab → Face**. The selected body, hair and outfit remain editable. [Offline browser check](demo/check-face-lab.mjs)

### Fit the body on the same character

In **Face → Fit body proportions**, supply one full-length front image, 4–24 evenly spaced numbered images, or a 1–40 second video of one full turn. Start facing the camera with arms slightly apart. Select a plain or transparent background for cutouts. **Undo body fit** restores the three changed controls independently of the face. [Browser scenario](../../tests/scenarios/face-fit.spec.ts) · [Proportion tests](src/portraitBuild.test.ts)

The fitter compares widths at seven heights on the selected rig with the central silhouette in each usable view. It adjusts build, hips and shoulders. Loose layers, arm overlap, perspective and uneven turn speed affect this estimate. It cannot recover hidden anatomy or the exact garment. [Shape tests](src/portraitBuild.test.ts)

To repeat the [body measurement](demo/check-body-fit.mjs), pass an even number of registered views in rotation order, starting at the front. The script uses even indices for fitting and odd indices for testing. It reports mean absolute projected width error as a percentage of standing height. On 16 prepared views of the [Iwayama subject](https://github.com/HappyOcean/Full_Body_Photogrammetry), the 8 withheld views measured 3.52% on Jonah and 3.19% after fitting. This is one subject, with no independent 3D ground truth.

```sh
FIT_PERSON=Jonah node demo/check-body-fit.mjs /private/views/{00..15}.jpg
```

### Choose one source for the face

**Fit from photos** accepts one to six JPEG, PNG or WebP images together, plus HEIC or HEIF if the browser can decode them. On Mac, use Preview → File → Export → JPEG if decoding fails. Keep each file within 32 MiB and 64 megapixels. **Use profile photos** reuses existing references. [Photo reader tests](src/portraitInput.test.ts)

**Fit from video** accepts one 0.5–12 second MP4, MOV or WebM up to 128 MiB, subject to browser codec support. Keep one relaxed face close to the camera, include a clear front view and turn slowly about 35° in each direction. Use even light and remove glasses. The fitter checks up to 60 frames for sharpness, expression, alignment and angle, then reads up to six distinct views at higher detail. A stationary video may contribute only one view. Use **Track video** separately to animate the result. [Selection tests](src/portraitFrames.test.ts) · [Decoder tests](src/recordFace.test.ts) · [Offline fit](demo/check-face-lab.mjs)

### Check the result

1. Select a photo number or timestamp to rotate to its estimated angle. The same skin sample may be visible in several views. **Cancel** stops a pending read. When you replace an existing fit, **Undo refit** restores the previous face in the current session. **Remove photo fit** clears the fitted identity. [Camera tests](src/portraitSolve.test.ts) · [Cancel and retry](../../tests/scenarios/face-fit.spec.ts) · [Undo check](demo/check-face-lab.mjs)
2. Inspect the face from the side. Switch **Inspect surface** to **Clay** for untextured skin or **Photo coverage** for the texture blend. Teal marks a contribution from the photographs. Gray marks the underlying atlas. This visualizes skin colour coverage only. Hair, eyes, teeth and the unseen cranium are separate. [Texture tests](src/portraitBake.test.ts) · [Inspector check](demo/check-face-lab.mjs)
3. **Try expressions** plays a four-second rig check. **Pose the face** lets you inspect blink, gaze, smile, jaw, brows and pucker. **Track video** reads a local 0.5–12 second clip in a format your browser decodes. Start facing the camera, keep one face visible and avoid cuts. Capture samples at about 24 Hz, preserves the clip duration, measures head turns relative to the initial pose and fills short gaps. It rejects extended tracking losses. The take is silent. A [guarded lip-gap estimate](src/lipAperture.test.ts) can supplement a weak jaw signal during speech. [Tracking and timing tests](src/recordFace.test.ts) · [Scrubbing test](src/labScene.test.ts) · [Rig checks](src/faceTake.test.ts)
4. Export from **Face** before leaving, or use **Combine with motion and voice** to [layer a tracked face over generated body motion](CHARACTER-LAB.md#combine-a-recorded-face-speech-and-a-walk). [Layering tests](src/performanceMix.test.ts) Choose **Animated GLB** and play the **Face capture** clip in an animation-capable viewer. **Live HTML** runs the hair and cloth simulation offline. The pose sliders are for inspection. **Apply design** transfers appearance, and **Profile → Save locally** stores a character. Neither saves a performance. [Export and reload check](demo/check-face-lab.mjs)

### What a saved file contains

New fits store nine relative changes to face proportions, 468 three-dimensional displacements, a 524 × 436 colour patch, a skin tone, a view count and editable appearance controls. The GLB retains an editable recipe and textures. Treat exports, thumbnails and backups as personal data. Direct Face inputs stay in memory during processing. Saving a Profile that contains references retains those reference images separately. Isolated hair, pose, outfit and shoe records omit the identity patch and fitted proportions. This build reads both the original v1 face identity and v2. Use this build or newer to reopen a v2 design in the editor. [Storage tests](src/portraitSurface.test.ts) · [Offline export checks](demo/check-face-lab.mjs)

### Where likeness comes from

- [Calibration](demo/calibrate-face.mjs) associates landmark indices with triangles of the bundled [CC0 human mesh](real/SOURCES.md). The [solver](src/portraitSolve.ts) estimates each camera and fits one shared shape. The [proportion fit](src/fitProportions.ts) adjusts eye size and tilt, nose size and bridge, mouth width and lip size, cheeks, jaw and face width before refining individual points. It uses the same accepted views for each trial. The solver downweights occluded, expressive and inconsistent points and smooths the bounded corrections across the base. The mouth and eye regions move together locally to preserve articulation. [Held-out geometry and neck tests](src/portraitSolve.test.ts) · [Seam test](src/realSurface.test.ts)
- The [skin bake](src/portraitBake.ts) projects visible samples into UV space, registers the lips, corrects exposure and feathers the boundary. When two reliable views agree on colour, it reduces the influence of an isolated glare spot, shadow or colour cast in a third. [Colour tests](src/portraitBake.test.ts) Eye openings and mouth interiors stay clear. The [surface tests](src/portraitSurface.test.ts) check iris estimates and bounded relief from local contrast. [Photo surface tests](src/realSkinPhoto.test.ts) cover local relief and roughness and exclude clipped samples and abrupt colour edges. [Eye tests](src/realEyes.test.ts) cover the moving cornea and normals. Reflections depend on scene lighting. These cues cannot recover measured depth or separate all baked shadows.
- [Brow and lash attachments](src/realFaceHair.test.ts) follow the same animated triangles as the skin. [Skin tests](src/realSkin.test.ts) check animated normals and their GLB round trip. [Hair tests](src/strandMotion.test.ts) cover all six grooms, pinned roots, separate tip motion for each solid fiber, and export. Shared guides shape the locks. [Directional highlights](src/realHair.test.ts) depend on the viewer's support for `KHR_materials_anisotropy`. The editor and live HTML add up to 4 mm of spring-driven tip flex. Animated GLB records guide movement. Individual fiber collisions are outside the solver.
- This is an independent implementation for a fixed rig. It does not use SnapHead model weights or recover an arbitrary head, hairline or rear view. A good landmark fit can coexist with an inaccurate nose profile, eyelid shape, hair or skin reflectance. Extreme poses, tinted light, facial hair and occlusion can reduce likeness.

### Repeat the measurements

Build with the vision and motion packs as described in [README](README.md). Install Playwright Chromium. Use the following commands from the creator directory. Replace paths with your private inputs.

```sh
FIT_PERSON=Jonah FIT_SKIN=1 node demo/check-face-fit.mjs /private/photos/{25,23,27,22,28,24,26}.jpg
FIT_PERSON=Jonah FIT_PREVIEW=/private/preview.png node demo/check-face-fit.mjs /private/photos/{25,23,27,24,26}.jpg
FIT_PERSON=Mei node demo/check-face-fit.mjs ../../tests/data/portrait-fixtures/view{0..6}.jpg
FIT_PERSON=Mei FIT_TRACK=1 FIT_TURN=../../tests/data/portrait-fixtures/acting.webm node demo/check-face-fit.mjs ../../tests/data/portrait-fixtures/view{0..6}.jpg
node demo/check-face-lab.mjs /private/proof /private/portrait-fixtures/acting.webm /private/portrait-fixtures/view{0..5}.jpg
```

With `FIT_TURN`, the [fit check](demo/check-face-fit.mjs) estimates the face from that video and holds out every supplied photograph. With photos alone, it uses the first one, three and five inputs for runs with at least six files. Each subsequent file after the first five stays held out. Up to five files run a single fit with all submitted views. **allMedian** and **allP95** measure the median and 95th percentile 2D landmark distance after camera alignment, divided by the projected length of a nominal 130 mm span, in percent. Lower is better. The comparison below includes all 468 landmarks in each held-out view. The separate **percent** field filters by the solver weights.

Real photographs and subject by **Yukihiro Iwayama**, [Full Body Photogrammetry](https://github.com/HappyOcean/Full_Body_Photogrammetry). In the first command the two held-out photographs are 24 and 26. The last two candidate inputs, 22 and 28, failed detection. The second command fits all five usable views for inspection, leaving no independent test view. The fictional fixture uses seven rendered Leila views and a silent performance as input for Mei. [Measurement script](demo/check-face-fit.mjs) · [Projection tests](src/portraitSolve.test.ts)

| Fit | Held-out medians, % | Held-out 95th percentiles, % |
| --- | --- | --- |
| Unfitted Jonah | 2.06 / 2.00 | 4.72 / 4.71 |
| One real view | 1.58 / 1.71 | 3.94 / 3.73 |
| Three real views | 1.28 / 1.35 | 3.39 / 3.46 |
| Unfitted Mei | 1.79 / 1.78 | 4.25 / 4.11 |
| One synthetic view | 1.47 / 1.41 | 3.40 / 3.24 |
| Three synthetic views | 1.12 / 1.18 | 2.95 / 3.04 |
| Five synthetic views | 1.14 / 1.15 | 2.89 / 2.98 |

### Real camera checks

These are development measurements from the [offline fit check](demo/check-face-fit.mjs) in Linux Chromium. Each row averages the per-image median error over the held-out views. The previous column uses [04e9495a](https://github.com/companionintelligence/open-companion-avatar/tree/04e9495a30095decadca1901f575a855ed76b6ea) with the same presets and splits. The colour column compares the starting preset and the current fit.

| Input | Preset | Views used | Held out | Preset % | Previous % | Current % | Skin RGB error, preset → current |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Iwayama stills | Jonah | 3 | 2 | 2.030 | 1.445 | 1.314 | 42.3 → 7.6 |
| AMIS EF1_M4 | Mei | 1 | 4 | 1.765 | 1.527 | 1.464 | 54.4 → 12.8 |
| AMIS EF2_M4 | Mei | 1 | 4 | 2.105 | 1.783 | 1.770 | 54.9 → 11.8 |
| AMIS EM_M4 | Jonah | 2 | 4 | 1.641 | 1.085 | 1.027 | 35.0 → 17.0 |
| Head shake | Jonah | 4 | 6 | 2.178 | 1.227 | 1.168 | 16.4 → 5.7 |

Across 20 held-out images, all 20 improved over their starting presets and 16 improved over the previous fit. Two images each of EF1 and EF2 got worse than the previous fit. Those recordings each supplied only one usable angle. The [frame selector](src/portraitFrames.test.ts) treats repeated viewpoints as a single view and [penalizes pursed lips, stretching and blinks](src/portraitInput.test.ts).

- `FIT_SKIN=1` adds a [skin check](demo/skinHoldout.ts) to the last fit. It uses one camera alignment on the fitted geometry and compares the two diffuse maps to the same raw camera samples on visible cheeks, forehead and chin. The score is mean absolute RGB error per channel, 0–255, averaged across views. [Mask and error tests](src/portraitBake.test.ts) cover the comparison. A change in overall tint can improve this score. Illumination affects it too.
- `FIT_TRACK=1` runs the [performance check](src/recordFace.test.ts) separately. It tracked 144/144 samples on each six-second AMIS clip and 24/24 on the head shake. On EM_M4 the peak jaw channel rose from 0.029 to 0.101. These values measure coverage and motion range. Decode timing near frame boundaries may vary. The bundled synthetic clip yielded five views and 96/96 samples.
- These comparisons use the same detector for fitting and scoring. They cannot establish accurate 3D depth, skin reflectance, expression fidelity, recovery of hidden surfaces, or photorealism across people and angles. The held-out images come from the same sessions. The samples informed development and are too few for a population estimate.

### Reproduce the video splits locally

The real inputs are separate from the code. Obtain them under their own terms. Keep media and any optional previews in a private working directory. The [check](demo/check-face-fit.mjs) fails on HTTP(S) requests and prints only measurements and fit diagnostics by default. From the creator directory, set `MEDIA` to a fresh local directory with the originals. The commands below use Bash and FFmpeg and keep the test frames outside the fitting intervals.

The talking videos are from [AMIS by Abhinav Bhattacharya et al.](https://doi.org/10.1145/3712676.3718344), [original monologues](https://avtshare01.rz.tu-ilmenau.de/amis/dataset/talking-head-videos/Monologues/), [CC BY-NC-SA 4.0](https://github.com/Telecommunication-Telemedia-Assessment/AMIS/blob/main/LICENSE). Each test uses a silent 24 fps excerpt starting at eight seconds and four stills from the original.

```bash
for id in EF1_M4 EF2_M4 EM_M4; do
  dir="${MEDIA:?Set MEDIA to a private directory}/$id"
  mkdir -p "$dir"
  ffmpeg -ss 8 -i "$dir.mp4" -t 6 -an -map 0:v:0 -vf fps=24 -c:v libx264 \
    -pix_fmt yuv420p -preset veryfast -crf 16 -threads 6 -movflags +faststart "$dir/fit.mp4"
  for t in 0 4 15 20; do
    ffmpeg -ss "$t" -i "$dir.mp4" -an -frames:v 1 -q:v 1 "$dir/hold$t.jpg"
  done
  actor=Mei
  if [[ "$id" == EM_M4 ]]; then actor=Jonah; fi
  FIT_PERSON="$actor" FIT_TURN="$dir/fit.mp4" FIT_SKIN=1 FIT_TRACK=1 \
    node demo/check-face-fit.mjs "$dir"/hold{0,4,15,20}.jpg
done
```

[NMu11er, Head Shake Example](https://commons.wikimedia.org/wiki/File:Head_Shake_Example.gif), [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Save the original as `head.gif`. Use the first 20 frames for fitting, then six later frames, indexed from zero, for evaluation.

```bash
dir="${MEDIA:?Set MEDIA to a private directory}/shake"
mkdir -p "$dir"
ffmpeg -i "$MEDIA/head.gif" -an -frames:v 20 -c:v libx264 -pix_fmt yuv420p \
  -crf 14 -movflags +faststart "$dir/fit.mp4"
for i in 21 24 27 30 33 36; do
  ffmpeg -i "$MEDIA/head.gif" -vf "select=eq(n\,$i)" -frames:v 1 "$dir/hold$i.png"
done
FIT_PERSON=Jonah FIT_TURN="$dir/fit.mp4" FIT_SKIN=1 FIT_TRACK=1 \
  node demo/check-face-fit.mjs "$dir"/hold{21,24,27,30,33,36}.png
```
