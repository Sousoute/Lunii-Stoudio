#!/bin/bash
#
# Starts an AppImage the way a person would, and checks that it answers, in the expected version,
# then that it stops when asked to.
#
#   packaging/appimage/check.sh STUdio-1.0-x86_64.AppImage 1.0

set -euo pipefail

APPIMAGE="$(readlink -f "$1")"
VERSION="$2"
SITE=http://localhost:8080
export HOME="$(mktemp -d)"

# Extracted rather than mounted, since build machines and containers often lack FUSE
APPIMAGE_EXTRACT_AND_RUN=1 JAVA_TOOL_OPTIONS=-Dstudio.open=false "$APPIMAGE" > "$HOME/output.log" 2>&1 &
PID=$!

fail() {
    echo "$1" >&2
    # The application is a child of the process below, and does not stop with it
    curl --silent --request POST "$SITE/api/quit" > /dev/null || true
    kill "$PID" 2> /dev/null || true
    tail -n 40 "$HOME/output.log" >&2
    exit 1
}

INFOS=
for _ in $(seq 60); do
    INFOS="$(curl --silent --fail "$SITE/api/evergreen/infos" || true)"
    [ -n "$INFOS" ] && break
    sleep 1
done
[ -n "$INFOS" ] || fail "It does not answer"
echo "$INFOS" | grep --quiet --fixed-strings "\"version\":\"$VERSION\"" || fail "Not version $VERSION: $INFOS"
curl --silent --fail "$SITE/" | grep --quiet "<title>STUdio" || fail "The page is missing"
curl --silent --fail "$SITE/api/library/packs" > /dev/null || fail "The library cannot be read"

curl --silent --fail --request POST "$SITE/api/quit" > /dev/null || fail "It refuses to quit"
for _ in $(seq 20); do
    kill -0 "$PID" 2> /dev/null || { echo "Works: $INFOS"; exit 0; }
    sleep 1
done
fail "It does not stop"
