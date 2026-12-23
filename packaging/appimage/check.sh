#!/bin/bash
#
# Starts an AppImage the way a person would, and checks that it shows its page in its window, in the
# expected version, then that everything stops when asked to.
#
#   packaging/appimage/check.sh Lunii-Stoudio-1.0-x86_64.AppImage 1.0

set -euo pipefail

APPIMAGE="$(readlink -f "$1")"
VERSION="$2"
SITE=http://localhost:8080
export HOME="$(mktemp -d)"

# A screen for the window, where there is none
SCREEN=()
if [ -z "${DISPLAY:-}" ]; then
    command -v xvfb-run > /dev/null || { echo "'xvfb-run' is missing: apt-get install xvfb" >&2; exit 1; }
    SCREEN=(xvfb-run --auto-servernum)
fi

# Extracted rather than mounted, since build machines and containers often lack FUSE
APPIMAGE_EXTRACT_AND_RUN=1 "${SCREEN[@]}" "$APPIMAGE" > "$HOME/output.log" 2>&1 &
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
PAGE="$(curl --silent --fail "$SITE/" || true)"
echo "$PAGE" | grep --quiet "<title>Lunii Stoudio" || fail "The page is missing"
# It must work without the Internet
echo "$PAGE" | grep --quiet --extended-regexp '(src|href)="?https?:' && fail "The page needs another site: $PAGE"
curl --silent --fail "$SITE/api/library/packs" > /dev/null || fail "The library cannot be read"

for _ in $(seq 30); do
    grep --quiet "The page is shown in its window" "$HOME/output.log" && break
    sleep 1
done
grep --quiet "The page is shown in its window" "$HOME/output.log" || fail "Nothing in the window"

curl --silent --fail --request POST "$SITE/api/quit" > /dev/null || fail "It refuses to quit"
for _ in $(seq 20); do
    kill -0 "$PID" 2> /dev/null || { echo "Works: $INFOS"; exit 0; }
    sleep 1
done
fail "It does not stop"
