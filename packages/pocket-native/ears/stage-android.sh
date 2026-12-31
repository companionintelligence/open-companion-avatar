#!/bin/bash
# Usage: stage-android.sh <pinned offline inputs> <POCKET_NATIVE_DIR>
set -euo pipefail
src="$(cd "$(dirname "$0")" && pwd)"
input="$(cd "$1" && pwd)"
out="$2/jniLibs/arm64-v8a"
assets="$2/assets/PocketEars"
: "${ANDROID_NDK_HOME:?Set the NDK r27 or later directory}"
bin=("$ANDROID_NDK_HOME"/toolchains/llvm/prebuilt/*/bin)
(
 cd "$input"
 shasum -a 256 -c <<'HASHES'
30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498  en.zip
ab2f8b91ac8051561aa325546b35fed9a68b36b8121bac5c6fb927525c4adfad  vosk.aar
bb618af833c817ab01c1564bd3ec75ba4b4f9cf30910a4a2168e30a674ee8cc6  COPYING
HASHES
)
mkdir -p "$out" "$assets"
unzip -p "$input/vosk.aar" jni/arm64-v8a/libvosk.so > "$out/libvosk.so"
"${bin[0]}/aarch64-linux-android26-clang" -O3 -fPIC -shared "$src/pocket_ears.c" -L"$out" -lvosk \
 -Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384 -Wl,-z,defs -o "$out/libpocket_ears.so"
for f in "$out/libvosk.so" "$out/libpocket_ears.so"; do
 "${bin[0]}/llvm-readelf" -W -l "$f" | awk '/LOAD / {if ($NF != "0x4000" && $NF != "0x10000") exit 1; found=1} END { if (!found) exit 1 }'
done
python3 "$src/store_model.py" "$input/en.zip" "$assets"
cp "$input/COPYING" "$assets/VOSK-LICENSE"
printf '%s\n' 'Vosk Android 0.3.75 and US English 0.15 by Alpha Cephei Inc. Apache License 2.0' 'The build repacks the original model without compression. The app changes decoder settings in its extracted copy of conf/model.conf.' > "$assets/VOSK-NOTICE"
unzip -p "$input/en.zip" vosk-model-small-en-us-0.15/README >> "$assets/VOSK-NOTICE"
