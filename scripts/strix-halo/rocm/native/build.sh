#!/usr/bin/env bash
# Build against the active ROCm torch wheel without initializing its GPU.
set -euo pipefail
umask 077
src=$(cd "$(dirname "$0")" && pwd)
out=${1:?Usage: build.sh output-directory}
mkdir -p "$out"
flags=()
target="$out/halo"
if [[ "${2:-}" == --staged ]]; then
    flags=(-fPIC -shared -DHALO_SHARED)
    target="$out/halo-engine.so"
elif [[ $# != 1 ]]; then
    echo "Usage: build.sh output-directory [--staged]" >&2
    exit 2
fi
torch=${TORCH_ROOT:-$(python -c 'from importlib.util import find_spec;from pathlib import Path;print(Path(find_spec("torch").origin).parent)')}
rocm=${ROCM_PATH:-/opt/rocm}
export LD_LIBRARY_PATH="$rocm/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
test -r "$torch/lib/libtorch_hip.so"
headers="$rocm/include"
if [[ ! -r "$headers/hip/hip_runtime.h" ]]; then headers="$torch/../triton/backends/amd/include"; fi
test -r "$headers/hip/hip_runtime.h"
"${HIPCC:-hipcc}" -std=c++17 -I"$headers" -O3 -fPIC --offload-arch=gfx1151 -c "$src/rope.hip" -o "$out/rope.o"
"${CXX:-g++}" -std=c++17 -O2 "${flags[@]}" -DNDEBUG -pthread -D__HIP_PLATFORM_AMD__ \
    -I"$torch/include" -I"$torch/include/torch/csrc/api/include" -I"$headers" \
    "$src/runtime.cpp" "$out/rope.o" -L"$torch/lib" -L"$rocm/lib" \
    -Wl,-rpath,"$torch/lib:$rocm/lib" -Wl,--no-as-needed -Wl,--allow-shlib-undefined \
    -ltorch -ltorch_cpu -ltorch_hip -lc10 -lc10_hip -lamdhip64 -o "$target.new"
# Some ROCm wheels require versioned MIOpen symbols from an unversioned
# system library. Verify every relocation at runtime before installing.
if [[ "${2:-}" == --staged ]]; then
    "${CXX:-g++}" -std=c++17 -O3 -mavx512bf16 -mavx512bw -pthread "$src/staged.cpp" -ldl -o "$out/halo-staged.new"
    LD_BIND_NOW=1 "$out/halo-staged.new" --check "$target.new"
    mv "$target.new" "$target"
    mv "$out/halo-staged.new" "$out/halo-staged"
else
    LD_BIND_NOW=1 "$target.new" --check
    mv "$target.new" "$target"
fi
