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

## Optional staged cold start on Strix Halo

On Linux x86-64 with AVX-512 BF16 and BW, build the staged loader next to
its matching `halo-engine.so`. It reads the audio and portrait weights while
loading ROCm and LibTorch. It starts larger reads slightly later to give those
two models priority on the SSD. Use a trusted local `--stripped` export.

```bash
unset LD_PRELOAD HALO_PREFETCH
export HALO_STAGED=1
if test -f "$ck"; then export HALO_CK_LIBRARY="$ck"; fi
./build.sh "$PRIVATE/bin" --staged
python quantize.py "$PRIVATE/profile" "$PRIVATE/q8-profile"
python check.py "$PRIVATE/bin/halo-staged" "$PRIVATE/q8-profile" --trials 5
```

The optional Q8 export needs another 2.1 GiB. It uses signed 8-bit values
with one FP32 scale per group of 64, preserves the integer lookahead indices
and clears the training-only mask embedding. CPU threads expand the data into
the original BF16 and FP32 types before HIP registration. GPU memory use stays
similar. Q8 changes some pixels, so compare with the uncompressed export.
Point the staged worker at the original `$PRIVATE/profile` to retain the full
weight precision. The standard `halo` executable requires its original profile.

To test an uncached launch, use a dedicated, idle benchmark copy. The command
below assumes the staged binary, engine, Q8 files and test fixtures are private
regular files owned by the current user. Use a new directory each time.

```bash
bench=$(mktemp -d "$PRIVATE/bench.XXXXXXXX")
cp "$PRIVATE/bin/halo-staged" "$PRIVATE/bin/halo-engine.so" "$bench/"
cp -R "$PRIVATE/q8-profile" "$bench/profile"
python check.py "$bench/halo-staged" "$bench/profile" --trials 10 --disk-cold --require-2s
```

Before each timed spawn, `--disk-cold` asks Linux to discard pages only for
the worker, adjacent engine, graphs, weight sidecars and raw portrait. It
requires zero resident pages via `mincore`. Shared ROCm and LibTorch libraries,
OS files and kernel caches may remain resident. Timing includes portrait encoding
and ends on the first full 512 × 512 RGB frame. For an uninterrupted 25 FPS
stream each 16-frame block has a separate 640 ms budget.

### Experiment with private library reads

Leave `HALO_PREFETCH` unset for normal use. Persistent services can already
have the required library pages in memory. On an isolated machine where
ROCm and LibTorch pages are consistently cold, test the optional schedule
below against the default. It gives the libraries priority before the model
and can slow down a launch with resident libraries.

1. Use a dedicated copy of the worker, engine and Q8 profile under `$bench`.
   Observe the regular LibTorch and ROCm files in `/proc/PID/maps` after
   generating the first block with the default worker. Copy only those files
   to a new local `$bench/lib` with mode 0700. Give each copy mode 0600, use
   its resolved basename, and recreate required SONAME symlinks inside that
   directory. Keep the original installed kernel data available. Never evict
   shared libraries or use an active worker directory for this test.
2. Set the absolute library root and start one worker without prefetching.
   Check the child’s `/proc/PID/maps` again during inference. Verify that
   every relevant loaded library resolves to a private copy. Reject the test
   if the dynamic linker falls back to another directory.
3. Use [prefetch.py](prefetch.py) to record the file ranges resident after
   that launch. Generate a new plan after any library or worker update.

```bash
unset LD_PRELOAD HALO_PREFETCH
lib=$(cd "$bench/lib" && pwd -P)
export LD_LIBRARY_PATH="$lib:/opt/rocm/lib"
export HALO_CK_LIBRARY="$lib/libMIOpenCKGroupedConv_gfx1151.so"
python prefetch.py "$lib" --evict
python check.py "$bench/halo-staged" "$bench/profile" --trials 1
python prefetch.py "$lib" --save "$bench/prefetch.tsv"
HALO_PREFETCH=1 "$bench/halo-staged" --check-prefetch
```

The last command validates and reads the schedule without initializing HIP.
Every row lists a library basename, byte offset and length. The launcher
accepts at most 128 private objects, 4,096 spans of at most 1 MiB each and
1 GiB of total reads. It opens regular files relative to the private directory,
rejects links and shared permissions, and clamps the final partial page to EOF.
The plan cannot select libraries for dynamic loading.

Enable `HALO_PREFETCH=1` only for the private benchmark worker. For each timed
run, evict and verify zero resident pages across its dedicated copies of the
libraries, schedule, launcher, engine, model and raw portrait together using
[disk_cold.evict](disk_cold.py). Time a fresh child and verify the mapped paths
again before accepting the result. The standard `check.py --disk-cold` gate
rejects this mode because it covers only the model and worker files. Run
`HALO_STAGED_TEST_BINARY="$bench/halo-staged" python -B -m unittest test_prefetch`
to exercise the CPU probe and failure cases on Linux.

## Run a private conversation

In the [resident service](../RESIDENT.md) renderer wrapper, use the environment
above. Pass the CK library path through `HALO_CK_LIBRARY` to limit preloading to
the native child. Keep the original Python worker available for other profiles.

```bash
unset LD_PRELOAD HALO_PREFETCH HALO_STAGED
if test -f "$ck"; then export HALO_CK_LIBRARY="$ck"; fi
exec python -u ../stream.py --native-worker "$PRIVATE/bin/halo" \
  --native-model "$PRIVATE/profile" --side 512 --steps 2 --block 16 --crop 78 \
  --reuse-motion --trim-decode --jpeg-quality 84 --detail --timings
```

For the staged variant, set `HALO_STAGED=1` in the Python wrapper to let the
launcher open CK after starting the reads. Keep the staged binary and its
matching engine together. The profile supplies its own reference portrait.

```bash
unset LD_PRELOAD HALO_PREFETCH
export HALO_STAGED=1
if test -f "$ck"; then export HALO_CK_LIBRARY="$ck"; fi
exec python -u ../stream.py --native-worker "$PRIVATE/bin/halo-staged" \
  --native-model "$PRIVATE/q8-profile" --side 512 --steps 2 --block 16 --crop 78 \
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
