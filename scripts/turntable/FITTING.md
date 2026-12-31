# Fit a personal avatar locally

The input is a private **Create yourself** ZIP. Use only an adult's approved footage. Keep source clips, extracted frames, fitted geometry, textures and exports in a private folder outside source control. A permission checkbox records intent for this job. It gives no permission to publish a likeness.

## Capture guidance

Use a stationary camera, even light and a contrasting plain wall. Start facing the camera in both takes. Stand upright with your arms slightly away from the torso. Turn at a steady rate for about 12 seconds, returning to the front. Avoid pauses during the turn. Use the Face slot for the head and collarbones. Use Full body for head to shoes, with space above and below. Relax the jaw and eyes. Enter the actual standing height. See [Turntable Person’s input guidance](https://github.com/kesusugar/turntable-person/blob/564f8a8994888a7b70f4b1f2ba35632dbea548c2/SETUP.md#L115-L135).

Studio v1 jobs accept MP4, MOV or WebM clips up to 96 MiB per clip. The worker checks for 2–60 seconds and a 128–4096 pixel range on each edge. The first frame represents the front unless you choose a different face frame. The seven other views sample equal time intervals, so a pause or uneven spin shifts the comparisons. See [worker tests](test_prepare.py), especially the durationless WebM case.

## Optional face corrections

1. In **Create yourself → Style → Adjust face marks**, pause on a clear, forward-facing image. Choose **Use this frame**. The other seven views still sample the original turn, so begin and end facing forward.
2. Mark both pupils from screen left to right, both mouth corners in the same order and the bottom of the chin. Tap a number to select a point. Drag it or move it with the arrows (Shift for ten pixels). Enter advances. **Undo** steps back. **Preview** levels the selected frame about the pupils.
3. **Apply marks** keeps these changes for the next export. White rings in **Edit face marks** show the saved positions. **Cancel** keeps that earlier version. **Use automatic fit** or replacing the face clip clears the marks. Save separate private ZIPs and use fresh output paths to compare versions.

Manual ZIPs add a private `front.jpg` (1440 px long edge, up to 4 MiB) and `job.json.registration` with its dimensions, capture time, SHA-256 and five normalized [x, y] pairs. The URL must use HTTPS or localhost for browser hashing. The worker checks the image, scale and point order, uses that frame as the front view, and rotates the outline and landmarks together. This detects accidental image changes and does not authenticate the capture. Unmodified three-entry v1 archives still work. Older workers reject four-entry jobs.

The quick fit uses the marked lip width and vertical distance below the pupils. The added displacement is limited to 3 mm per axis around the mouth in the neutral template before height scaling. The local GNM solver already includes mouth constraints and bypasses this extra adjustment. Multiview fitting uses the chosen image for the front camera and applies the adjustment at export. Review the resulting mouth in motion and compare with the automatic fit. The displayed points are user marks, not detected landmarks.

## Select a fit

Use a fresh output path for each attempt. With the repository's JavaScript dependencies, FFmpeg, ffprobe and a local Chromium setup installed, run these commands from the repository root. The optional Apple Vision landmark pass uses a local Swift toolchain on macOS. The multiview worker can register the frontal portrait using the fitted pupil, chin and lip projections when Vision is unavailable. Without reliable landmarks, the worker records a warning and skips pupil-based detail transfer.

```sh
umask 077
work="$HOME/PrivateAvatar"
mkdir -p "$work"
uv venv --python 3.12 "$work/prepare-env"
uv pip install --python "$work/prepare-env/bin/python" 'numpy>=1.26' 'pillow>=10.1'
py="$work/prepare-env/bin/python"
"$py" scripts/turntable/build.py "$work/turntable-job.zip" "$work/first"
```

The default uses silhouette measurements, frame colors, optional hair and outfit selections and available facial landmarks. It adapts the template and existing rig. Garment and ponytail estimates depend on separation from the arms or head. A silhouette cannot identify arbitrary hairstyles, garment topology or precise physical measurements. See [estimate](prepare.py) and [export profile](../turnexport/profile.mjs).

### Local Google GNM Head fit

This path uses the [Google GNM V4 basis](https://github.com/google/GNM/blob/69a73d4e70c0daacdb2af9e71cc8e52260868781/gnm/shape/README_HEAD.md) and a Companion-specific regularized linear fit. It works on CPU without the prediction models. To provision a fresh machine, download the public model once and verify the pinned file before use. Only the public model is fetched. The command below assumes the previous environment setup.

```sh
model="$work/gnm_head.npz"
curl --fail --location --output "$model" \
  https://huggingface.co/google/gnm-v4/resolve/8d61589a34a9d2edbaf29a36bf280421f3aab632/v4_0/gnm_head.npz
echo "89bfb586614cf9baf7afbbe552877d6e96ea9d1877117fb8d01ebca0b0a2fc44  $model" | shasum -a 256 -c - &&
  "$py" scripts/turntable/build.py "$work/turntable-job.zip" "$work/linear" --gnm-model "$model"
```

The solver fits the 170 head coefficients using available width, depth, jaw, height, lip and eye measurements. It transfers a bounded 9 × 9 displacement field from the neutral GNM head to the animated template. The diagnostic `fit/head.obj` contains the full neutral head. Use the generated avatar GLB for speech and movement. See [the solver](turntable_gnm.py) and [test_real_gnm](test_prepare.py).

### Turntable Person multiview fit

Use an isolated workstation with adequate free storage and time. This mode invokes the [Turntable Person scripts](https://github.com/kesusugar/turntable-person/tree/564f8a8994888a7b70f4b1f2ba35632dbea548c2/scripts/gnm) for learned landmarks, pose initialization, a shared identity fit, the neutral mesh and OpenXR expression extraction. The wrapper checks five source files against fixed SHA-256 values. Supply a trusted interpreter outside the extracted job. No Python code or pickle input belongs in the capture ZIP.

First use can download several gigabytes of model data. An isolated Linux x86-64 worker with Python 3.12 and NumPy 2.5.5 completed the ViT-Large landmark and GMR passes, 2,000-step identity optimization, mesh export and 68-expression extraction on synthetic June footage using only the CPU. The GNM stages fit the head. Companion fits the body and transfers the shape to June's existing rig. The upstream reference project’s separate garment assets and donor meshes are absent from this workflow.

```sh
git clone https://github.com/kesusugar/turntable-person "$work/turntable-person"
git -C "$work/turntable-person" checkout 564f8a8994888a7b70f4b1f2ba35632dbea548c2
git clone https://github.com/google/GNM "$work/GNM"
git -C "$work/GNM" checkout 69a73d4e70c0daacdb2af9e71cc8e52260868781
uv venv --python 3.12 "$work/gnm-env"
uv pip install --python "$work/gnm-env/bin/python" "$work/GNM[predict]" 'numpy==2.5.5'
export GNM_CACHE_DIR="$work/cache"
"$py" scripts/turntable/build.py "$work/turntable-job.zip" "$work/multiview" \
  --gnm-source "$work/turntable-person" --gnm-python "$work/gnm-env/bin/python"
```

The three input frames correspond to estimated 0°, 45° and 315°. The default focal length is estimated. If calibrated, pass `--focal-px` in pixels at a 1440-pixel long edge. Optionally set `--steps` between 1 and 5000. If successful, `fit/head-openxr.npz` retains the diagnostic mesh and 68-expression basis separately. The animated GLB continues to use the template's authored actions and speech controls. See [upstream bridge](turntable_gnm.py). Keep the [GNM notices](GNM-NOTICE.txt) and Apache 2.0 license with GNM outputs.

### Headless worker

The fit can run independently of Node, Chromium, Blender and the public app. On a private worker, provision the same pinned checkouts, Python environments, FFmpeg and ffprobe. Keep `scripts/turntable` and `scripts/third-party/licenses/Apache-2.0.txt` in their original layout. Put the private archive and results outside the source tree. Use a unique job directory for every run.

```sh
umask 077
export JAX_PLATFORMS=cpu OPENBLAS_NUM_THREADS=1 GNM_CACHE_DIR="$work/cache"
"$py" scripts/turntable/build.py "$work/turntable-job.zip" "$work/fit-01" --fit-only \
  --gnm-source "$work/turntable-person" --gnm-python "$work/gnm-env/bin/python"
```

Review `fit/multiview.json` for timings and per-view median and 95th-percentile landmark errors. These pixel distances compare fitted projections with the landmark predictor on the same input, so they cannot establish real-person likeness. Review the warnings in `fit/fit.json` before exporting. The job contains original videos, face crops and fitted geometry. Use a private transfer to copy the job directory to the export workstation. No persistent server is required.

```sh
job="$work/fit-01"
node scripts/turnexport/export.mjs "$job"
node scripts/turnexport/check.mjs "$job"
node scripts/turntable/views.mjs "$job/export/avatar.glb" "$job/renders"
"$py" scripts/turntable/prepare.py "$job" --renders "$job/renders"
```

## Review and reproduce

For a close-up of the template’s 15 named speech controls, run the following command against a finished export. The silent clip holds each mouth shape for inspection. Check audio timing separately with **Audition → Test mouth movement** in Studio.

```sh
node scripts/turntable/views.mjs "$work/first/export/avatar.glb" "$work/first/checks" --speech
```

- Compare `fit/comparison.jpg` across all angles. With the render pass, each reference row has a matching avatar row. Check crown, side hair, jaw, clothing, shoes and body scale. The optional `--skip-views` mode saves only capture frames.
- `fit/comparison.json` reports silhouette intersection over union per view after centering and uniform height normalization. A null value signals unreliable segmentation. A high score cannot establish identity, realistic motion or exact size. Check the face under conversation lighting, including closed lips and eye contact.
- See `fit/fit.json` for method, measurements and warnings. A result marked `silhouette+vision+gnm-linear` uses the local shape basis. A multiview run ends in `+turntable-gnm`. Neither path invokes the sample subject's smile or nose edits.
- To rerun worker tests with the local model, run `GNM_HEAD_PATH="$model" "$py" -B -m unittest discover -s scripts/turntable -p 'test_*.py' -v`. The model test is skipped when the variable is absent. To inspect an export using the upstream asset checker, run `"$py" -I "$work/turntable-person/scripts/checks/glb_info.py" "$work/linear/export/avatar.glb"` after provisioning the pinned source.
