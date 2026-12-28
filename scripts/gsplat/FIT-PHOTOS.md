# Refine the existing John rig from calibrated images

[Trainer](fit_photos.py) · [Synthetic tests](test_fit_photos.py) · [Original reconstruction fitter](FIT-JOHN.md)

This offline CPU experiment adjusts the RGB bytes of 20,018 Gaussians for the **same subject**. Positions, alpha, scales, rotations, order and all twelve expression channels stay fixed. Use a different reconstruction pipeline for a new person or changes to shape, hair, teeth or motion.

## Run the safe calibration check

Use Python 3.10+, NumPy, OpenCV and a C++17 compiler. Run from the repository root. Choose a new private output folder outside the checkout for every run.

```sh
python3 -IB -m unittest discover -s scripts/gsplat -p 'test*.py' -v
python3 -IB scripts/gsplat/fit_photos.py --synthetic --out "$HOME/john-calibration-check"
```

The first command should include six passing capture tests. Install the Python training dependencies if these tests are skipped. The second command creates nine synthetic RGBA views from a spatially tinted copy of the existing rig at varied poses, expressions and camera offsets. The learner sees six crops. It never receives the tint values. Three held-out angles measure recovery after 8 epochs and 48 updates.

| Synthetic recovery check at 256 px | Original | Fitted |
| --- | ---: | ---: |
| Mean held-out foreground PSNR, dB | 32.69 | 55.11 |
| Mean held-out absolute error in 8-bit RGB levels | 5.04 | 0.20 |

The renderer and geometry are shared with the synthetic teacher. These results test the optimizer, calibrated projection and export. They provide **no evidence of improved real-world likeness**. Keep synthetic weights out of release assets.

## Prepare an authorized photo capture

1. Confirm that the person depicted has explicitly agreed to this training use and that the source can be used for it. Preserve the permission record privately. Rights to show an existing preset do not establish consent for new photos. Keep all captures, masks and fitted models out of source control. Treat generated weights as sensitive.
2. Supply calibrated views of the same subject with consistent diffuse lighting and locked exposure. Use a separate take for evaluation. Exclude near-duplicate crops or neighboring frames across sets. The loader rejects exact duplicate RGB arrays and overlapping take IDs. It cannot check permission, identity, registration accuracy or near-duplicates.
3. Undistort and align square crops of 128–768 px. Update focal lengths and principal point after cropping and rescaling. Store as straight 8-bit sRGB RGBA PNG, up to 4,000,000 bytes each and eight megapixels total. Alpha indicates confidence. Use 0 for background, occlusion, glare, hair boundary and unmodeled regions. At least 75% of alpha mass must land on the projected head at opacity above 94%. The intersection must cover at least 4% of the frame.
4. Write a local `manifest.json` with 5–32 views, at least three distinct training yaws reaching −10° and +10°, and at least two independent holdouts. Use anonymous alphanumeric take IDs and image stems with underscores or hyphens. Place the images next to the manifest. Symlinks, absolute paths and subdirectories are rejected for image files.

The example shows one view only. Supply the complete set. Set the consent flag only after documenting authorization.

```json
{
  "version": 1,
  "source": "photo",
  "trainingConsent": false,
  "model": "67f139025896bd1cf111b8f4f23d1757bb707603c593e975bb3d500a347ec993",
  "rig": "d86c2d637183d47b8bf0edcc8eab387a0a09ee4a5b94977d640b74bb45dbb668",
  "views": [{
    "image": "left.png",
    "take": "a",
    "split": "train",
    "yaw": -18,
    "pitch": 0,
    "camera": [1975, 1975, 256, 256, 0, 0, 1.35, 0],
    "weights": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  }]
}
```

Use `train` or `holdout` for each whole take. Camera order is `[fx, fy, cx, cy, tx, ty, distance, roll]`. Intrinsics are in pixels after cropping, translations and distance in metres, angles in degrees. Center posed points at `[0, 1.663, 0.055]` and apply `Rz(roll) Rx(pitch) Ry(yaw)` to column vectors. Project to `u = cx + fx (x + tx)/(distance − z)` and `v = cy − fy (y + ty)/(distance − z)`. Positive y is up in the rig and down on the image. Weights in [0, 1] follow the existing channel order of jaw, blink, smile, press, funnel, pucker, stretch, lip roll, positive and negative gaze x, then positive and negative gaze y. This script expects supplied calibrations and masks.

```sh
python3 -IB scripts/gsplat/fit_photos.py --captures /private/calibrated-photos \
  --confirm-consent --out /private/new-candidate
```

The trainer checks both hashes before loading the bundled rig. It minimizes masked Huber loss with Adam, a prior on the initial colors, straight-through 8-bit quantization and a 23-level maximum channel shift. The optimizer receives training views only. The export gate tests the serialized candidate once. Mean holdout PSNR must improve by over 0.1 dB, mean absolute error must decrease and each holdout must stay within 0.05 dB of its starting score or improve. A rejected fit exits with failure and writes scores only in photo mode. Accepted runs also write a private `john.splat` and byte-identical `john.face`. Review motion, seam color and consent scope before considering deployment. The script never replaces the app’s installed pair.

## Hold-out checks for eyes and lips

Run the same command with `--details` to add a local contrast loss and require independent improvements around the eyes and lips before exporting. The default command remains RGB only. Choose separate private output folders to compare the two modes.

The projection uses each posed splat’s relative movement during a blink, gaze shift, lip press, funnel, pucker or stretch. A visibility render of these weights follows pose, camera and foreground occlusion. These regions are approximations derived from the John rig. They do not depend on a landmark service. An adjacent pair contributes to the edge loss only to the extent that **both pixels** are visible, supervised and within the same feature region. The bounded RGB optimizer, geometry, alpha and expression rig stay unchanged.

The output `scores.json` reports held-out RGB and neighbor-difference mean absolute errors in 8-bit levels for each feature. Acceptance requires improvement in all four average errors, no increase above 0.05 levels on an individual holdout, and the usual full-face thresholds. A crop with inadequate eye or lip support stops the run. Review registration and masks before using this option on real inputs.

For a controlled check, run the following from the repository root.

```sh
python3 -IB scripts/gsplat/fit_photos.py --synthetic --details --out "$HOME/john-detail-check"
```

The synthetic check can detect local contrast regressions when overall color error looks good. It does not test a new identity, anatomical detail or realism. Separate calibrated photos of the same source subject and training permission are needed for photographic evaluation. June needs her own calibrated rig and corresponding permissions.
