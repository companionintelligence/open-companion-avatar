# Refit the John Gaussian head

[Fit script](fit_john.py) · [Differentiable rasterizer](fit_john.cc) · [Source converter](convert.py)

The candidate retains the original point order, positions, rotations and twelve expression fields. The trainer adjusts color, opacity and footprint for 20,018 Gaussians. It fits the existing single-view reconstruction. The teacher provides no new observations of identity, hidden surfaces or expression.

## Reproduce

Use a C++17 compiler and a Python environment with NumPy and headless OpenCV. The reference environment used Apple Clang on arm64 macOS, NumPy 2.5.5 and opencv-python-headless 5.1.0.95. The fitter compiles its helper in a temporary directory. No GPU, server, voice recordings or network access are needed during training.

Obtain the authorized [John.zip source preset](https://github.com/NavodPeiris/gsplat-talkinghead/tree/5da2574ef3fc9820c3d74cc89e00a0c3c771091a/gsplat-talkinghead/assets). Use the original archive. Its SHA-256 must be `41d384bfe1df47ba3cc6121acab861ef504399d84bad256103ea3352137240f6`. The script rejects other sources and existing output directories. Keep the archive outside the repository.

From the repository root, run both stages. The first invocation fits a common scale correction per point. The second starts from the first output and learns independent corrections for the three principal axes. Each command creates a new directory. Use fresh output paths for a repeat run.

```sh
python3 -IB scripts/gsplat/fit_john.py --archive /path/to/John.zip --out "$HOME/companion-john-base"
python3 -IB scripts/gsplat/fit_john.py --archive /path/to/John.zip --refine-from "$HOME/companion-john-base/model/john.splat" --out "$HOME/companion-john-candidate"
python3 -IB scripts/gsplat/test_fit_gradients.py
```

Review each `scores.json` and the three aligned portrait PNGs in the corresponding output directory. The first stage compares the fitted model with the original packed conversion. The second compares its result with the first-stage model. Verify that the second `base_sha256` equals the first `model_sha256`. Import the second pair from `model/` together using the [local head picker](../../docs/GSPLAT-ASSETS.md). The scripts leave the bundled model untouched. Compiler and floating-point differences can affect the final bytes.

## Read the scores

The target projects full-precision LAM splats at three times the display width and height and averages each block of nine subpixels. A CPU approximation of the app shader projects the candidate at display resolution. It uses the same covariance floor, cutoff, depth bins and mouth occlusion model. The forward pass quantizes RGBA to bytes. Analytic gradients through front-to-back alpha compositing adjust appearance and size. In the second stage, the projected principal axes are stored separately so that the optimizer can change aspect ratio. The serialized file layout, centers, rotations, point order and expression weights stay fixed.

| Stage | Training poses | Epochs | Updates | Learned parameters per point |
| --- | ---: | ---: | ---: | --- |
| Initial fit | 12 | 10 | 120 | RGB, opacity, one log scale |
| Refinement | 20 | 16 | 320 | RGB, opacity, three log scales |

Both stages withhold the same eight poses, including a half blink and two wider head turns. Each view contributes equally to the mean. Export requires an increase in mean PSNR (decibels) and a decrease in mean absolute error (8-bit RGB levels) relative to that stage’s input.

In the reference WebGL2 run on Apple M2 Max, the refinement raised mean PSNR from 45.78 to 47.08 dB and reduced mean absolute error from 0.531 to 0.486 at 320–512 px. Two larger views at 640 and 768 px showed a smaller change from 44.82 to 44.88 dB. These scores measure fit to the supersampled source. Independent photographs are needed to evaluate real-world likeness. The two derivative tests compare all 24 foreground and background gradients with finite differences. View a motion sweep in the intended renderer and check mouth shapes, eyelids and the hairline before approving a new model.
