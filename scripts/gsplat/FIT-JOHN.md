# Refit the John Gaussian head

[Fit script](fit_john.py) · [Differentiable rasterizer](fit_john.cc) · [Source converter](convert.py)

The candidate retains the original point order, positions, rotations and twelve expression fields. The trainer adjusts color, opacity and footprint for 20,018 Gaussians. It fits the existing single-view reconstruction. The teacher provides no new observations of identity, hidden surfaces or expression.

## Reproduce

Use a C++17 compiler and a Python environment with NumPy and headless OpenCV. The reference environment used Apple Clang on arm64 macOS, NumPy 2.5.5 and opencv-python-headless 5.1.0.95. The fitter compiles its helper in a temporary directory. No GPU, server, voice recordings or network access are needed during training.

Obtain the authorized [John.zip source preset](https://github.com/NavodPeiris/gsplat-talkinghead/tree/5da2574ef3fc9820c3d74cc89e00a0c3c771091a/gsplat-talkinghead/assets). Use the original archive. Its SHA-256 must be `41d384bfe1df47ba3cc6121acab861ef504399d84bad256103ea3352137240f6`. The script rejects other sources and existing output directories. Keep the archive outside the repository.

From the repository root run

```sh
python3 -IB scripts/gsplat/fit_john.py --archive /path/to/John.zip --out "$HOME/companion-john-candidate"
```

Review `scores.json` and the three aligned portrait PNGs. Import the two files in `model/` together using the [local head picker](../../docs/GSPLAT-ASSETS.md). The script leaves the bundled model untouched. Floating point and compiler differences can affect the final bytes.

## Read the scores

The target projects full-precision LAM splats at three times the width and height and averages each block of nine subpixels. A CPU approximation of the app shader projects the candidate at the display resolution. It uses the same covariance floor, cutoff, depth bins and mouth occlusion model. Analytic gradients through front-to-back alpha compositing update RGB, opacity and one log scale offset per Gaussian. The forward pass quantizes RGBA to bytes. Centers and rig weights stay fixed.

Ten epochs over twelve poses yield 120 updates. Eight other poses, including a half blink and two wider head turns, are withheld from optimization. The final file must improve mean PSNR and mean absolute error across these synthetic views before export. PSNR is in decibels and mean absolute error is in 8-bit RGB values. Each view contributes equally. These are fidelity tests against the source reconstruction, not measures of likeness to a person or of lip synchronization. Validate the candidate in the real renderer before promotion.
