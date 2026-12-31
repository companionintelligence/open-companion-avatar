# Avatar Studio offline portrait worker

Use a local folder to take a Studio job to a workstation. Only the two finished files need to return to Avatar. This workflow is for private previews. It does not authorize publishing a likeness, include a pretrained reconstruction model or train new identity weights.

## Choose an input

| Source | Local file next to `job.json` | Result and limitations |
| --- | --- | --- |
| Photo | One `portrait.png` or `portrait.jpg` | Approximate curved front shell with procedural motion. Face the camera with closed lips. Center the head in a square crop. Put the eyes about 43% down and lips about 67% down. Use 128–4096 pixels a side, 16 MiB maximum. The worker estimates the nose bridge, sockets and curvature. There are no teeth or modeled back of the head. |
| Scan | `scan.ply` | A cropped head, upright, Y up, facing +Z. Accepts binary little-endian PLY with float XYZ and RGB bytes or standard Gaussian DC, log scale, logit opacity and scalar-first rotations. Use 256 to one million vertices, 96 MiB maximum. No mesh faces. Crop away the room and body first. Dense scans are reduced to at most 50,000 points. Only DC color is retained. |
| LAM | `head.zip` | A permitted [packed LAM archive](GSPLAT-ASSETS.md) with `skin.glb` and `offset.ply`, up to 32 MiB. Preserves the authored motion and point order. Choose this route when an animatable neural capture is available. |

A centered front-facing crop is essential for procedural motion. The worker uses approximate feature regions. It cannot verify a person's identity or consent. For a new subject use a fresh folder and separate permission record. Never put source portraits, job queues or generated heads in a public repository.

## Make one preview

Install the pinned dependencies from the repository root. Use a private working folder outside this checkout. These examples assume a POSIX system, Python 3.12 and a new output directory.

```sh
umask 077
python3.12 -m venv "$HOME/.venvs/avatar-studio"
. "$HOME/.venvs/avatar-studio/bin/activate"
python -m pip install --only-binary=:all: -r ops/avatar-studio-worker/requirements.txt
python -IB scripts/gsplat/studio_worker.py build "$HOME/portrait-input" "$HOME/portrait-preview"
```

Use Studio's downloaded `job.json`. This example shows the format. Set consent to true only after confirming permission for the intended processing. The worker rejects false or missing consent, URLs, unrecognized fields and names that contain paths. See `test_reject_untrusted_settings` in the [worker tests](../scripts/gsplat/test_studio_worker.py).

```json
{
  "version": 1,
  "source": "photo",
  "name": "guide",
  "consent": false,
  "lighting": 0.55,
  "neck": "#be9075"
}
```

- Use 1–48 ASCII letters, digits, underscores or hyphens for `name`. Set `source` to `photo`, `scan` or `lam`.
- Optional `lighting` is a number from 0 through 1, default 0.55. It compensates a broad lateral cheek brightness imbalance in linearized RGB using a bounded gain. It cannot recover physical materials from one view.
- Optional `neck` is a six-digit sRGB color sampled from the intended body in neutral light. The worker shifts the lower neck toward it while retaining local contrast. It does not fit the new head to the body's skeleton. Omit this field and use zero lighting for unmodified LAM colors.
- Check `report.json` for actual adjustments, input and output hashes, point count, expression coverage and limitations. Treat the report as private. The short name and matching pair alone do not record ownership or usage rights.

Return to Avatar and choose **Settings → Avatar → Add neural heads**. Select both `guide.splat` and `guide.face` together. Test a blink, glance, lip closure, rounded vowels, a neutral pause and a slight head turn. Inspect the neck and the silhouette. Imported pairs are session-local portraits. The [loader](../packages/core/src/components/scene/splats/localHeads.ts) checks motion bounds but cannot determine whether a pair belongs to the same person. Keep each pair together.

## Dedicated queue

Run one queue per trusted OS account. Keep it on a local filesystem supporting atomic rename. Use a fresh absolute path. The first command snapshots the authorized job. It prints a random job ID. The second runs a foreground worker. Add `--once` to process at most one pending job.

```sh
queue="$HOME/.local/share/companion/avatar-queue"
python -IB scripts/gsplat/studio_worker.py submit "$HOME/portrait-input" "$queue"
python -IB scripts/gsplat/studio_worker.py work "$queue"
```

Completed previews appear under `done/<id>/`. A failed job writes a generic receipt under `failed/<id>/`. The worker removes its temporary input copy after processing. Source files outside the queue stay untouched. If the process is killed, inspect `running/` and any `.stage-*` folders privately before resubmitting. Results remain until the owner removes them. The spool requires owner-only directory permissions. It is a local queue, with no HTTP listener, shared-user authorization service, storage encryption or upload API. See `test_private_queue` and `test_refuse_links_and_shared_spool`.

## Container and acceleration

The [worker image](../ops/avatar-studio-worker/Dockerfile) uses a separate build context allowlist and a non-root user. Building needs access to the base image and Python packages. Runtime can stay disconnected. Use a host user with the same numeric UID as the queue owner. This example runs a single queued job on Linux.

```sh
docker build -f ops/avatar-studio-worker/Dockerfile --target cpu -t local/avatar-studio:cpu .
docker run --rm --network none --read-only --cap-drop ALL --security-opt=no-new-privileges \
  --user "$(id -u):$(id -g)" --memory 1500m --cpus 2 \
  --tmpfs /tmp:rw,nosuid,nodev,size=192m -v "$queue:/queue" \
  local/avatar-studio:cpu work /queue --once
```

The optional CUDA image accelerates the twelve procedural motion fields for photo and scan requests using CuPy. Parsing, color calibration, packing and file I/O stay on the CPU. Use the CPU worker for LAM. There is no GPU requirement for Avatar playback or the CPU job path. Reserve the selected device independently of the Hub inference worker. The GPU memory pool limit only bounds CuPy's allocations. The CUDA context uses additional memory.

```sh
docker build -f ops/avatar-studio-worker/Dockerfile --target cuda -t local/avatar-studio:cuda .
docker run --rm --device nvidia.com/gpu=0 --network none --read-only --cap-drop ALL \
  --security-opt=no-new-privileges --user "$(id -u):$(id -g)" --memory 1500m \
  --tmpfs /tmp:rw,nosuid,nodev,size=192m -v "$queue:/queue" local/avatar-studio:cuda
```

These device flags assume Docker with NVIDIA CDI on Linux and CUDA 12 support. Use a compatible NVIDIA container runtime's device flag when CDI is unavailable. Keep the spool private. There is no automatic fallback to a different device.

## Verify with synthetic targets

```sh
python -IB -m unittest discover -s scripts/gsplat -p 'test_studio_worker.py' -v
docker build -f ops/avatar-studio-worker/Dockerfile --target cuda-test -t local/avatar-studio:cuda-test .
docker run --rm --device nvidia.com/gpu=0 --network none --read-only --cap-drop ALL \
  --security-opt=no-new-privileges --tmpfs /tmp:rw,nosuid,nodev,size=192m local/avatar-studio:cuda-test
```

The CPU suite deliberately skips the GPU parity case. The GPU test target enables it. The [tests](../scripts/gsplat/test_studio_worker.py) use a numerical illumination chart, a synthetic hemisphere and a two-point LAM fixture. These tests check motion packing, cheek correction, neck matching, privacy boundaries and malformed input handling. They do not measure a real person's likeness, speech quality or the speed of a GPU training run.
