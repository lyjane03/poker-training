#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
out=$(mktemp -d "${TMPDIR:-/tmp}/poker-mac.XXXXXXXX")
out=$(cd "$out" && pwd -P)
echo "$out"
cp test/mac-flow.js "$out/"
bash macos/build.sh "$out" --test
app="$out/德扑训练室测试.app"
check() {
    open -n -W "$app" --args "$out" "$1"
    cat "$out/$1.log"
    echo
    grep -q '^PASS' "$out/$1.log"
}
check first
check continue
if [[ ${1:-} == --live ]]; then check live; fi
check journey
check missing
