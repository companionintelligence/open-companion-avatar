#!/usr/bin/env bash
# Build Pocket's C ABI as one self-contained ARM64 Android library.
set -euo pipefail
: "${LLAMA_CPP_DIR:?Set LLAMA_CPP_DIR to the pinned llama.cpp checkout}"
: "${ANDROID_NDK_HOME:?Set ANDROID_NDK_HOME to Android NDK r27+}"
src="$(cd "$(dirname "$0")" && pwd)"
out="${1:-$src/build/arm64-v8a}"
variant=native
arch=${POCKET_ARM_ARCH:-armv8-a}
if [[ "${POCKET_DOTPROD:-OFF}" == ON ]]; then
    variant=dotprod
    arch=armv8-a+dotprod
fi
cmake -S "$src" -B "$out" -G Ninja \
  -DCMAKE_TOOLCHAIN_FILE="$ANDROID_NDK_HOME/build/cmake/android.toolchain.cmake" \
  -DLLAMA_CPP_DIR="$LLAMA_CPP_DIR" -DCMAKE_BUILD_TYPE=Release \
  -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-26 -DANDROID_STL=c++_static \
  -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON -DBUILD_SHARED_LIBS=OFF \
  -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DGGML_CPU_ARM_ARCH="$arch" -DPOCKET_DOTPROD="${POCKET_DOTPROD:-OFF}" \
  -DGGML_LLAMAFILE=OFF -DGGML_BACKEND_DL=OFF -DGGML_CPU_ALL_VARIANTS=OFF \
  -DCMAKE_SHARED_LINKER_FLAGS='-Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384 -Wl,--exclude-libs,ALL'
cmake --build "$out" --target pocket_native --parallel "${JOBS:-3}"
lib="$out/libpocket_$variant.so"
tools=("$ANDROID_NDK_HOME"/toolchains/llvm/prebuilt/*/bin)
"${tools[0]}/llvm-strip" --strip-unneeded "$lib"
"${tools[0]}/llvm-readelf" -W -l "$lib" | awk '/LOAD / {if ($NF != "0x4000" && $NF != "0x10000") exit 1; found=1} END { if(!found) exit 1 }'
if "${tools[0]}/llvm-readelf" -d "$lib" | grep NEEDED | grep -Ev '\[lib(android|log|dl|c|m)\.so\]'; then
    echo 'Unexpected run-time dependency' >&2
    exit 1
fi
exports=$("${tools[0]}/llvm-nm" -D --defined-only "$lib")
for fn in pocket_open pocket_prepare pocket_begin pocket_next pocket_reset pocket_close; do
  grep -E " T $fn$" <<< "$exports"
done
echo "Verified $lib"
