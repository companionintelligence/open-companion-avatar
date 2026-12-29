#!/bin/bash
# Local export only. Use a fresh project prepared by prepare-bundle.mjs.
set -eu
umask 077
: "${SIGNING_TEAM:?Set the registered signing team}" "${SIGNING_PROFILE:?Set the App Store distribution profile}"
stage="$(cd "${1:?Supply the prepared directory}" && pwd)"
scripts="$(cd "$(dirname "$0")" && pwd)"
project="$stage/project/web-spatial.xcodeproj"
signing="$scripts/../../../scripts/xcode-manual-signing.mjs"
test ! -e "$stage/export" && test ! -e "$stage/Avatar.xcarchive" || { echo 'Use a fresh output directory.' >&2; exit 1; }
test -s "$stage/Version.xcconfig"
node "$signing" "$project/project.pbxproj" web-spatial
node "$signing" --export-options "$stage/ExportOptions.plist" com.companionintelligence.avatar export
XCODE_XCCONFIG_FILE="$stage/Version.xcconfig" xcodebuild -project "$project" -scheme web-spatial \
  -sdk xros -destination 'generic/platform=visionOS' -configuration Release -jobs 2 \
  -derivedDataPath "$stage/dd" -archivePath "$stage/Avatar.xcarchive" archive
xcodebuild -exportArchive -archivePath "$stage/Avatar.xcarchive" -exportPath "$stage/export" \
  -exportOptionsPlist "$stage/ExportOptions.plist"
ipa=("$stage"/export/*.ipa)
[[ "${#ipa[@]}" == 1 && -s "${ipa[0]}" ]]
ditto -x -k "${ipa[0]}" "$stage/check"
app=("$stage"/check/Payload/*.app)
[[ "${#app[@]}" == 1 && -s "${app[0]}/embedded.mobileprovision" ]]
codesign --verify --deep --strict "${app[0]}"
node "$scripts/verify-bundle.mjs" "${app[0]}" "$stage/Version.xcconfig"
