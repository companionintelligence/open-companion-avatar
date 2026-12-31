#!/bin/bash
# Produce a single Apple Silicon CPU dylib for the local portrait bridge.
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
: "${LLAMA_CPP_DIR:?Set LLAMA_CPP_DIR to the pinned absolute checkout}"
mkdir -p "$1"
cd "$1"
cmake -S "$src" -B mac -G Ninja -DLLAMA_CPP_DIR="$LLAMA_CPP_DIR" -DCMAKE_BUILD_TYPE=Release \
 -DCMAKE_OSX_ARCHITECTURES=arm64 -DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod
cmake --build mac -j "${JOBS:-3}" --target pocket_native
find mac -name 'lib*.a' -print |sort > mac.list
xcrun libtool -static -o libpocket-macos.a -filelist mac.list
xcrun clang++ -O3 -arch arm64 -dynamiclib -Wl,-force_load,libpocket-macos.a -o libpocket_mac.dylib
