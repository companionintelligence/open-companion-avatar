#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
libs=(libavcodec libavutil libswscale libturbojpeg json-c)
pkg-config --exists "${libs[@]}" || { echo "Need FFmpeg, libjpeg-turbo 3 and json-c development files" >&2;exit 1; }
opts=($(pkg-config --cflags --libs "${libs[@]}" | sed -e "s/-I/-isystem /g"))
bin=$(mktemp "$PWD/.relay.XXXXXXXX")
trap 'rm -f -- "$bin"' EXIT
"${CXX:-c++}" -std=c++17 -O3 -Wall -Wextra -Werror relay.cpp "${opts[@]}" -o "$bin"
chmod 700 "$bin"
"$bin" </dev/null
mv -f "$bin" native-relay
