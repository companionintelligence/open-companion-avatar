#!/bin/bash
# Run one fresh native worker in a booted iOS or visionOS simulator.
set -euo pipefail
src="$(cd "$(dirname "$0")/.." && pwd)"
sdk=$1; device=$2; model=$3; libraries=$4; speech=$5
case $sdk in
 iphonesimulator) platform=arm64-apple-ios16.0-simulator;;
 xrsimulator) platform=arm64-apple-xros2.0-simulator;;
 *) exit 2;;
esac
out=$(mktemp -d)
trap 'rm -f "$out/probe" "$out/bridge.h"; rmdir "$out"' EXIT
printf '#include "%s/pocket_native.h"\n#include "%s/speech/pocket_speech.h"\n' "$src" "$src" >"$out/bridge.h"
xcrun --sdk "$sdk" swiftc -O -swift-version 5 -sdk "$(xcrun --sdk "$sdk" --show-sdk-path)" \
 -target "$platform" -D POCKET_SPEECH -import-objc-header "$out/bridge.h" \
 "$src/apple/PocketRuntime.swift" "$src/apple/VoiceProbe.swift" \
 "$libraries/libpocket-$sdk.a" "$speech/$sdk/libpocket_speech.a" -lc++ -o "$out/probe"
xcrun simctl spawn "$device" "$out/probe" "$model"
