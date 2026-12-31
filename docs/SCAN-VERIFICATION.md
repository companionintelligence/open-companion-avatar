# Checking 360° scans on real captures

[Avatar studio](AVATAR-STUDIO.md) builds geometry and a textured skeleton locally. This test checks the **exported file**. It measures approximate silhouette and texture agreement on a small set of controlled captures. It cannot certify photorealism, likeness, accurate body measurements or the shape of hidden surfaces. The [verifier](../scripts/verify-avatar-scan.mjs) uses a loopback Vite server and refuses off-origin browser requests.

## Measurements

These runs used the [verification script](../scripts/verify-avatar-scan.mjs) with the commands below. The photo capture used one stationary subject. The videos each show a different person turning, with changes of speed, posture and foot placement. No source photos, videos or reconstructed models are committed to the repository.

| Input | Fit / held out | Fit IoU | Test IoU | Worst test IoU | RGB error, mesh → with Gaussians | SSIM, mesh → with Gaussians |
| --- | --- | --- | --- | --- | --- | --- |
| Yukihiro Iwayama, calibrated photographs | 8 / 8 | 0.923 | 0.884 | 0.836 | 17.27 → 17.02 | 0.4823 → 0.4933 |
| People-Snapshot, female-3-casual | 16 / 16 | 0.793 | 0.782 | 0.690 | 7.44 → 7.29 | 0.7864 → 0.7916 |
| People-Snapshot, male-3-casual | 16 / 16 | 0.805 | 0.795 | 0.711 | 10.57 → 10.26 | 0.7095 → 0.7158 |

The [head comparison](../scripts/verify-avatar-scan.mjs) uses pixels above a fixed camera row corresponding to 1.52 m on the normalized 1.78 m body. This area can include hair, neck and background errors. With no common head pixels, IoU is zero and colour error is unavailable. These are development comparisons on three subjects, including captures used to tune the reconstruction.

| Held-out capture | Mean head IoU | Lowest head IoU | Mean head error, mesh → with Gaussians | Highest head error with Gaussians | Head SSIM, mesh → with Gaussians |
| --- | --- | --- | --- | --- | --- |
| Yukihiro Iwayama | 0.918 | 0.845 | 13.25 → 13.12 | 24.46 | 0.5460 → 0.5534 |
| People-Snapshot, female-3-casual | 0.835 | 0.517 | 14.60 → 14.13 | 30.46 | 0.5619 → 0.5757 |
| People-Snapshot, male-3-casual | 0.721 | 0.493 | 14.16 → 13.75 | 22.88 | 0.6126 → 0.6246 |

- **Geometry.** Intersection over union (IoU) divides the common silhouette area by the combined area. A value of 1 would mean identical masks. The reference is a local pose segmentation refined by colour, so segmentation errors and calibration errors affect the result. The comparison uses the unwarped views. The [uneven turn regression](../packages/core/src/components/studio/scanSurface.node.test.ts) covers the direction, drift and occlusion correction.
- **Colour.** The [verifier](../scripts/verify-avatar-scan.mjs) reloads the GLB and renders an unlit base colour twice at each angle, with and without the bound Gaussians. It measures absolute sRGB channel differences only inside the overlap. Missing hands or feet reduce IoU and may leave the colour metric largely unchanged. Means weight each view equally.
- **Separation.** For the photos, all 88 cameras contributed to the initial camera registration. The 8-view fit saw only even-numbered columns for surface extraction, landmark fitting and texture. The script evaluated the remaining 8 after export using cameras estimated from the complete sequence. For each video it fitted 16 frames, re-decoded 32, checked the even frames against the originals, and rejected held-out frames duplicating any fitted frame. The 16 intermediate poses interpolate adjacent fitted cameras. They are temporally close to the original frames. [Holdout implementation](../scripts/verify-avatar-scan.mjs)
- **Structural similarity.** The [verifier](../scripts/verify-avatar-scan.mjs) computes local luminance SSIM on non-overlapping 8 × 8 blocks sharing at least 32 foreground pixels, using only shared samples. Higher values indicate closer local luminance patterns. This masked metric is specific to this protocol. It excludes some thin structures and cannot measure whether the model resembles a particular person. Lower RGB error means a closer colour match on the 0–255 scale.
- **Withheld angles.** With the layer enabled the [paired comparison](../scripts/verify-avatar-scan.mjs) found higher full-body SSIM in 40 of 40 withheld views, higher head SSIM in 37 and lower body colour error in 39. These are small improvements. The poorest head outline on the second video still scores below 0.5. Occluded hands, neck, underarms and hair remain hard to recover. The shared calibration and neighbouring video frames limit what can be inferred about new subjects.
- **All 16 angles.** The [reloaded photo GLB](../scripts/verify-avatar-scan.mjs) from 2,560 px views and three portraits had 3,790 estimated strands and 74,283 bound Gaussians. Mean body IoU was 0.921 and head IoU 0.941. Turning on the Gaussian layer changed body RGB error from 13.49 to 13.20, head error from 10.14 to 9.88 and body SSIM from 0.6536 to 0.6588. Worst head error reached 16.90. With one close-up the mean was 9.87. At 1,280 px without portraits it was 10.53. Inspect eyes, wrist seams and fingertip silhouettes in the lit model too. The unlit check cannot measure changes in [surface finish](../packages/core/src/components/studio/scanFinish.node.test.ts).
- **Seams.** The [verifier](../scripts/verify-avatar-scan.mjs) pairs reversed edges with matching positions in the reloaded GLB and samples both sides with bilinear filtering at 25%, 50% and 75% along each edge, excluding separate eye, mouth and strand surfaces. On the 16-view fit with three portraits, 18,424 joins had a mean absolute difference of 1.65 out of 255, down from 1.72. The 95th percentile went from 3.63 to 3.40. Repeating the check on a half-size atlas with the same browser filter gave 2.12 versus 3.09 previously. The verifier reports this second scale as `halfResolutionSeams`. Display filtering can vary by viewer. These scores describe local texture continuity. They do not measure sharpness, recovery of hidden surfaces or identity. [Seam tests](../packages/core/src/components/studio/scanSeams.node.test.ts)
- **In Studio.** The [capture review](../packages/core/src/components/studio/scanChecks.ts) reports an outline match for each fitted view before grounding and adding the separate strand mesh. Use it to choose where to inspect the preview. The tables above use a separate render of the final exported file and include withheld views. [Scan scenario](../tests/scenarios/avatar-studio.spec.ts)
- **Playback.** A static reconstruction score says nothing about animation or garment behavior. See the [video motion checks](MOTION-VERIFICATION.md), [facial and eye tests](../packages/core/src/components/studio/scanExpression.node.test.ts), [hair playback tests](../packages/core/src/components/studio/hairDynamics.node.test.ts), [timed action tests](../packages/core/src/components/studio/motion.node.test.ts) and [external cloth checks](EXTERNAL-CLOTH.md) for those.

## Run locally

Use the normal workspace installation with Chromium available to Playwright. Start the web app with `pnpm dev:web`. Keep captures, calibration caches and GLBs in private directories outside web roots. Use the actual local port printed by Vite.

```sh
node scripts/verify-avatar-scan.mjs /private/views --url http://127.0.0.1:5173 --distance 3.5 --holdout
node scripts/verify-avatar-scan.mjs /private/turn.webm --url http://127.0.0.1:5173 --distance 3.5 --holdout
```

The [verifier](../scripts/verify-avatar-scan.mjs) writes JSON to standard output. Omit `--holdout` for a fit on all the supplied views. Add `--output /private/new.glb` to keep the measured GLB. Choose a fresh filename. Use `--model /private/previous.glb` to measure an earlier GLB with the same source, distance and split. This skips fitting, so independently check which images the earlier model used. The photo split needs an even count of 16–24 numbered images. Ordinary photos from one camera height and short videos need no external preprocessing.

## Reproduce the stacked-camera example

Photos and subject by **Yukihiro Iwayama**. See [Full Body Photogrammetry](https://github.com/HappyOcean/Full_Body_Photogrammetry) for the original files, use conditions and required credit. The test used the [88 photographs from this revision](https://github.com/HappyOcean/Full_Body_Photogrammetry/tree/ff5ba9ac9258741ecf395c2902365540afd960a2). Place the numbered JPEGs directly inside `/private/photos`.

These cameras see partial regions from different heights. The optional [CPU preparation script](../scripts/prepare-scan.py) estimates camera poses and a sparse feature cloud using local COLMAP, then reprojects and blends each vertical stack into one numbered view. This requires overlapping views with fixed intrinsics, a level circular array and the same pose. The measured registration had 88 registered cameras, 25,462 sparse points and 1.32 px mean feature reprojection error. This is a camera registration measurement. The rigged mesh comes from Studio's visual hull and stereo refinement.

```sh
python3.12 -m venv /private/scan-env
/private/scan-env/bin/python -m pip install pycolmap==3.13.0 numpy==2.3.5 opencv-python-headless==5.1.0.95
/private/scan-env/bin/python scripts/prepare-scan.py /private/photos /private/views \
  --work /private/calibration --front 41.jpg --views 16 --center -.26 --offset -.01 -.03
node scripts/verify-avatar-scan.mjs /private/views --url http://127.0.0.1:5173 --distance 1.3 --holdout
node scripts/verify-avatar-scan.mjs /private/views --url http://127.0.0.1:5173 --distance 1.3 --output /private/full.glb
/private/scan-env/bin/python scripts/prepare-scan.py /private/photos /private/views2560 \
  --model /private/calibration/cameras/0 --front 41.jpg --views 16 --height 2560 --center -.26 --offset -.01 -.03
node scripts/verify-avatar-scan.mjs /private/views2560 --url http://127.0.0.1:5173 --distance 1.3 \
  --portrait /private/photos/25.jpg --output /private/portrait.glb
node scripts/verify-avatar-scan.mjs /private/views2560 --url http://127.0.0.1:5173 --distance 1.3 \
  --portrait /private/photos/23.jpg --portrait /private/photos/25.jpg --portrait /private/photos/27.jpg \
  --output /private/three-portraits.glb
```

In Studio choose **Stacked cameras · 1.3 m** and select only the 16 JPEGs. That option assumes a roughly 1.3 m radius, a tangent plane 0.065 radii toward the lens, a vertical strip projection and a lowest camera about 45 cm below the midline at normalized body scale. The command's centering offsets are specific to this array. For later adjustments reuse a saved model with `--model /private/calibration/cameras/0` instead of `--work` and choose a new output directory. [Camera tests](../packages/core/src/components/studio/scanSurface.node.test.ts) · [Preparation script](../scripts/prepare-scan.py)

## Reproduce the video measurements

The research examples use [People-Snapshot](https://graphics.tu-braunschweig.de/people-snapshot), Thiemo Alldieck, Marcus Magnor, Weipeng Xu, Christian Theobalt and Gerard Pons-Moll, [Video Based Reconstruction of 3D People Models](https://openaccess.thecvf.com/content_cvpr_2018/html/Alldieck_Video_Based_Reconstruction_CVPR_2018_paper.html), CVPR 2018. Obtain authorized copies under the dataset terms. Only aggregate measurements are included here.

The [video verifier](../scripts/verify-avatar-scan.mjs) used one turn per clip, starting at 0.80 s for 7.76 s in female-3-casual and at 1.64 s for 7.64 s in male-3-casual. The assumed distance was 3.5 metres. These examples show the local conversion for Chromium installations without an MP4 decoder.

```sh
ffmpeg -ss 0.80 -t 7.76 -i female-3-casual.mp4 -an -threads 4 -c:v libvpx-vp9 -crf 16 -b:v 0 -speed 5 -row-mt 1 female-3.webm
ffmpeg -ss 1.64 -t 7.64 -i male-3-casual.mp4 -an -threads 4 -c:v libvpx-vp9 -crf 16 -b:v 0 -speed 5 -row-mt 1 male-3.webm
node scripts/verify-avatar-scan.mjs female-3.webm --url http://127.0.0.1:5173 --distance 3.5 --holdout
node scripts/verify-avatar-scan.mjs male-3.webm --url http://127.0.0.1:5173 --distance 3.5 --holdout
```
