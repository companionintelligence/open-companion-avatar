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
python prefetch.py "$lib" --save "$bench/prefetch.tsv" --trace-link "$bench/halo-staged"
HALO_PREFETCH=1 "$bench/halo-staged" --check-prefetch
```

The optional `--trace-link` step keeps the full set of application reads.
After collecting that set, it evicts just the private libraries and samples
their page residency during a load-only child process. It orders the spans by
first observed use so the loader can resolve dependencies before kernels
needed later. Generate the plan once, outside the timed trials. Re-profile
after library changes. Omit the flag to use the static priority order.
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

### Automated gate for a profiled Q8 build

With a matching prefetch plan next to the staged worker, restore the installed
library paths for discovery. Use an existing local scratch directory with
at least 10 GiB free in addition to the temporary copy. GNU cp, readelf and
Linux /proc are required. The installed runtime and source profile stay in place.

```bash
unset LD_PRELOAD HALO_PREFETCH
export HALO_STAGED=1 LD_LIBRARY_PATH=/opt/rocm/lib
export HALO_CK_LIBRARY=/opt/rocm/lib/libMIOpenCKGroupedConv_gfx1151.so
python -B check.py "$bench/halo-staged" "$bench/profile" \
  --library-cold "$PRIVATE" --trials 6 --require-2s
```

Run the gate again with `--idle-seconds 4` to exercise the first request
after inactivity. The harness pauses before **each** trial, including the
first one, then checks file residency again and starts the timer before
spawning the renderer. The pause never runs the renderer. Keep the first
sample in both sets. A short interval between process launches can hide
driver initialization delays even with zero resident model and library
pages. Check [the idle-gate regression](test_library_cold.py) for this case.

Add `--kernel-cold` alongside `--library-cold` to include the on-disk
precompiled COMGR and MIOpen cache files. This variant uses a private
scratch XDG cache, config and user database. Unset `AMD_COMGR_CACHE_DIR`.
Discovery compiles the kernels before the test. The verifier includes
every nonempty file under this private cache in the eviction and residency
checks. It rejects unexpected cache names, links and oversized inputs.
This measures disk reads of precompiled kernels. A first-ever install that
still needs to compile kernels is a separate workload.

The prefetched worker starts HSA while the dynamic linker loads the other
dependencies and uses ordinary pages for its temporary model buffers to
avoid synchronous huge-page compaction on fragmented systems. The kernel
gate sets `HALO_COMGR_PREFETCH=1` for its child to overlap the private
kernel reads with CPU staging. The same 1 GiB read limit applies, with up
to 128 COMGR artifacts and at most 256 MiB for those artifacts combined.
Normal resident launches retain the original allocation and driver behavior.

The harness reports the untimed library-discovery process on stderr.
Keep this result separate from the timed JSON lines on stdout. Each timed
process uses verified private copies under a fresh temporary directory.
Before each launch the gate checks zero resident pages with mincore for
the staged binary, engine, prefetch plan, Q8 files, graph files, descriptors,
RGB portrait and libraries. It checks the live child mappings, 32-frame
error and exact reset replay. A single first frame at or above two seconds
fails the gate. Both variants leave shared OS and driver caches, system
kernel databases, device firmware and unrelated system libraries in
their existing state. The timer includes
the child’s HIP initialization. There is no driver reset, host reboot or
page-cache flush on shared files. Input normalization, language inference,
speech synthesis and browser playback are outside this measurement.

In the earlier Strix Halo baseline, the static schedule reached the first frame
in a median 2.067 s across four runs. Reordering the same 1,367 spans
by observed link time gave 1.849 s across 22 runs, with 19 under two
seconds. The first launch in both fresh-copy groups missed at 2.428 s and
2.477 s. In a separate ten-run group with the same private files already
on disk, no discovery launch and a five-second pause after setup, the
first launch took 2.058 s. All 22 runs had zero resident pages across
1,431,270 pages and verified all 57 ROCm and LibTorch library mappings.
All passed 32-frame image parity and exact reset replay. The strict
two-second startup gate still fails. These numbers apply to this fixed Q8
profile, runtime build and hardware.

The updated loader also tested precompiled kernels after idle intervals.
With 57 private libraries, 48 private compiler artifacts and the entire
profile verified cold, seven of eight launches of an installed copy beat
two seconds. They took 1.868–2.344 s. A fresh copy took 4.751, 2.192 and
1.852 s after discovery. The 32-frame image checks and exact replay passed
on every run. The two-second requirement remains open for the slower starts.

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
