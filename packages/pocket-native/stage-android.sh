#!/bin/bash
# Usage: stage-android.sh <pack> <arm64 build> <output> <speech output> [optional arm64 dotprod build]
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
out="$3/jniLibs/arm64-v8a"
: "${ANDROID_NDK_HOME:?Point to an NDK r27 or later}"
mkdir -p "$out"
python3 "$src/stage-pack.py" "$1" "$3/assets/PocketPack"
cp "$4/FLITE-LICENSE" "$4/FLITE-ACKNOWLEDGEMENTS" "$3/assets/PocketPack/"
cp "$2/libpocket_native.so" "$out"
if [[ -n "${5:-}" ]]; then
  cp "$5/libpocket_dotprod.so" "$out"
else
  rm -f "$out/libpocket_dotprod.so"
fi
bin=("$ANDROID_NDK_HOME"/toolchains/llvm/prebuilt/*/bin)
"${bin[0]}/aarch64-linux-android26-clang++" -O3 -fPIC -std=c++17 -shared -static-libstdc++ \
  "$src/pocket_jni.cpp" -L"$out" -lpocket_native "$4/arm64-v8a/libpocket_speech.a" -lm -ldl -Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384 -Wl,-z,defs -o "$out/libpocket_jni.so"
"${bin[0]}/llvm-readelf" -d "$out/libpocket_jni.so" | grep NEEDED
