#!/bin/bash
# Usage: build-apple.sh <iphonesimulator|iphoneos|xrsimulator|xros> <output>
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
sdk=$1
out=$2
: "${LLAMA_CPP_DIR:?Set LLAMA_CPP_DIR to the pinned absolute checkout}"
case "$sdk" in
  iphonesimulator|iphoneos) system=iOS;min=16.0;;
  xrsimulator|xros) system=visionOS;min=2.0;;
  *) exit 2;;
esac
mkdir -p "$out"
cd "$out"
cmake -S "$src" -B "$sdk" -G Ninja -DLLAMA_CPP_DIR="$LLAMA_CPP_DIR" \
  -DCMAKE_BUILD_TYPE=Release -DCMAKE_SYSTEM_NAME="$system" -DCMAKE_OSX_DEPLOYMENT_TARGET=$min \
  -DCMAKE_OSX_SYSROOT="$(xcrun --sdk "$sdk" --show-sdk-path)" -DCMAKE_OSX_ARCHITECTURES=arm64 \
  -DCMAKE_TRY_COMPILE_TARGET_TYPE=STATIC_LIBRARY -DGGML_CPU_ARM_ARCH=armv8.2-a+dotprod
cmake --build "$sdk" -j "${JOBS:-4}" --target pocket_native
find "$sdk" -name 'lib*.a' -print |sort > "$sdk.list"
xcrun libtool -static -o "libpocket-$sdk.a" -filelist "$sdk.list"
