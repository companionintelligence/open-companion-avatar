# FlashHead Lite on gfx1151

This optional worker moves inference into a C++17 executable linked to ROCm LibTorch.
It runs locally exported TorchScript graphs, with a HIP kernel built ahead of time for
the 12-head attention layers. LibTorch still initializes the GPU and its libraries
on a fresh launch. [check.py](check.py) measures that cost.

Use the [private installation](../README.md) and the pinned source and checkpoints.
The exporter needs Python with the existing dependencies. The build needs Linux,
the ROCm torch wheel (tested with 2.8.0+rocm7.2), hipcc, HIP headers and g++.
Keep the model directory, test speech, portrait, executable and logs outside
the checkout. Load only archives and libraries built or verified locally.
TorchScript archives can execute code. File permission checks do not establish trust.

## Build and verify

From this directory, activate the existing renderer environment and set
`PRIVATE` to an absolute path on local storage. Choose a new export directory
per portrait. Allow approximately 4.1 GiB on disk for one export plus temporary space.

```bash
set -eu
umask 077
export PYTHONPATH="$PRIVATE/SoulX-FlashHead"
export LD_LIBRARY_PATH=/opt/rocm/lib HIP_VISIBLE_DEVICES=0
export OMP_NUM_THREADS=4 OPENBLAS_NUM_THREADS=1 MIOPEN_FIND_MODE=2
export HF_HUB_OFFLINE=1 TOKENIZERS_PARALLELISM=false
./build.sh "$PRIVATE/bin"
python export_model.py --models "$PRIVATE/models" --portrait "$PRIVATE/portrait.png" \
  --output "$PRIVATE/profile" --stripped
export HALO_MAP_WEIGHTS=huge
ck=/opt/rocm/lib/libMIOpenCKGroupedConv_gfx1151.so
if test -f "$ck"; then export LD_PRELOAD="$ck"; fi
python check.py "$PRIVATE/bin/halo" "$PRIVATE/profile" --trials 5
```

The installer resolves all dynamic symbols before replacing the executable.
Use matching runtime libraries. A warning about missing MIOpen version metadata
means the host's shared object lacks symbol versions requested by the torch wheel.
Check the runtime on that exact host before use.

* The default export fixture uses seeded noise. For speech, add `--sample`
  with a local, authorized 16 kHz mono PCM16 **synthesized** WAV of at least 1.44 s.
* `--stripped` saves small graphs and aligned raw weight sidecars. The C++ reader
  checks key sets, offsets, dtypes and bounds. The huge mode copies weights to private
  pages in parallel and requests transparent huge pages before pinning. The OS
  can use ordinary pages. Use `HALO_MAP_WEIGHTS=1` to pin directly or unset `HALO_MAP_WEIGHTS` to copy
  weights to the GPU instead of pinning the mappings on unified memory. Omit
  `--stripped` to store parameters in the graph archives.
* The exporter verifies the reloaded graphs against the original portrait latent
  and two consecutive blocks. The native kernel uses a different reduction order.
  The [native check](check.py) requires exact reset replay, mean absolute error
  below 2 across 32 frames and below 3 for every frame in 8-bit RGB units.
  These tolerances are engineering checks. Inspect eye detail and lip motion too.
* Each trial starts the clock before spawning a new executable. It reads a
  center-cropped RGB portrait from disk, encodes it, processes an already normalized
  speech window, then stops the first-frame clock after receiving a full RGB frame.
  Models are loaded anew in every process. The measurement excludes offline export,
  OS cache eviction, input preparation, language inference and browser delivery.
  Add `--require-2s` to fail if any first frame takes at least two seconds.
  `--prepared` measures the separate cached-portrait case.
* Set `HALO_NATIVE_PROFILE=1` for loader and host submission times on stderr.
  GPU execution overlaps host submission. The final synchronized interval includes
  queued work. Use the end-to-end clock for comparisons.

## Run a private conversation

In the [resident service](../RESIDENT.md) renderer wrapper, use the environment
above. Pass the CK library path through `HALO_CK_LIBRARY` to limit preloading to
the native child. Keep the original Python worker available for other profiles.

```bash
unset LD_PRELOAD
if test -f "$ck"; then export HALO_CK_LIBRARY="$ck"; fi
exec python -u ../stream.py --native-worker "$PRIVATE/bin/halo" \
  --native-model "$PRIVATE/profile" --side 512 --steps 2 --block 16 --crop 78 \
  --reuse-motion --trim-decode --jpeg-quality 84 --detail --timings
```

The stream uses the verified portrait latent. Add `--blink-guard --motion-seed 33`
only for the calibrated front-facing Sasha framing. The optional motion seed changes
expression and head movement independently of portrait encoding. Check new portraits
for long eye closures before enabling the correction. See [blink tests](../test_blink.py).

[NativeWorker](../native_worker.py) accepts the same lookahead and turn queue
as the existing renderer. Each request sends a byte (0 to continue, 1 to reset
with seed 71, or 2–255 for an explicit motion seed) and 128,000 normalized
little-endian float32 samples. Each response contains 16 packed 512 × 512 RGB8
frames. The wrapper trims the tail, rejects partial output and discards cancelled
turns. No PCM or image data is written to the timing log.

```bash
(cd .. && python -B -m unittest discover -s . -p 'test_*.py')
python -B -m unittest discover -s . -p 'test_*.py'
```
