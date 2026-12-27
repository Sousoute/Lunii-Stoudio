#!/bin/bash
#
# Builds the Linux AppImage out of the distribution made by `mvn package`.
#
#   packaging/appimage/build.sh [output directory]
#
# The AppImage carries its own Java, and Electron for its window (see `window`), so that nothing has
# to be installed to use it, not even a browser. What is downloaded is pinned by version and
# checksum, and kept in the `cache` directory of the output.

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$(mkdir -p "${1:-$HERE/target}" && cd "${1:-$HERE/target}" && pwd)"
CACHE="$OUT/cache"
APPDIR="$OUT/Lunii-Stoudio.AppDir"

JDK_URL=https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_x64_linux_hotspot_21.0.13.1_2.tar.gz
JDK_SHA=bb8a93f9ae6e7a693b2b721e85dbeff26ae1a77447985a8d7afcdd9c7cf6222e
TOOL_URL=https://github.com/AppImage/appimagetool/releases/download/1.9.0/appimagetool-x86_64.AppImage
TOOL_SHA=46fdd785094c7f6e545b61afcfb0f3d98d8eab243f644b4b17698c01d06083d1
RUNTIME_URL=https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64
RUNTIME_SHA=2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d
ELECTRON_URL=https://github.com/electron/electron/releases/download/v45.8.2/electron-v45.8.2-linux-x64.zip
ELECTRON_SHA=fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3

# What Lunii Stoudio uses of Java, from `jdeps`, plus what is only looked up while running: the ciphers of
# HTTPS servers (jdk.crypto.ec) and the texts of the languages other than English (jdk.localedata).
MODULES=java.base,java.compiler,java.desktop,java.instrument,java.management,java.naming,java.prefs,java.rmi,java.scripting,java.sql,jdk.unsupported,jdk.crypto.ec,jdk.localedata

for command in curl unzip desktop-file-validate cargo musl-gcc; do
    command -v "$command" > /dev/null || {
        echo "'$command' is missing: apt-get install curl unzip desktop-file-utils cargo musl-tools, and rustup target add x86_64-unknown-linux-musl" >&2
        exit 1
    }
done

fetch() { # url sha256 file
    if ! echo "$2  $CACHE/$3" | sha256sum --check --status 2>/dev/null; then
        curl --fail --location --silent --show-error --retry 3 --output "$CACHE/$3" "$1"
        echo "$2  $CACHE/$3" | sha256sum --check --quiet
    fi
}

DIST=("$ROOT"/web-ui/target/studio-web-ui-*-dist.zip)
if [ ${#DIST[@]} -ne 1 ] || [ ! -f "${DIST[0]}" ]; then
    echo "Expected exactly one web-ui/target/studio-web-ui-*-dist.zip. Run 'mvn clean package' first." >&2
    exit 1
fi
VERSION="$(basename "${DIST[0]}" -dist.zip)"
VERSION="${VERSION#studio-web-ui-}"

mkdir -p "$CACHE"
fetch "$JDK_URL" "$JDK_SHA" jdk.tar.gz
fetch "$TOOL_URL" "$TOOL_SHA" appimagetool
fetch "$RUNTIME_URL" "$RUNTIME_SHA" runtime
fetch "$ELECTRON_URL" "$ELECTRON_SHA" electron.zip
chmod +x "$CACHE/appimagetool"

rm -rf "$APPDIR" "$OUT/jdk"
mkdir -p "$APPDIR/usr/lib" "$OUT/jdk"

tar --extract --gzip --file "$CACHE/jdk.tar.gz" --directory "$OUT/jdk" --strip-components 1
"$OUT/jdk/bin/jlink" --add-modules "$MODULES" --include-locales=en,fr \
    --strip-debug --no-header-files --no-man-pages --output "$APPDIR/usr/lib/java"

unzip -q "${DIST[0]}" -d "$APPDIR/usr/lib"
mv "$APPDIR/usr/lib/studio-web-ui-$VERSION" "$APPDIR/usr/lib/studio"
# The launchers and native libraries of other systems
rm -f "$APPDIR"/usr/lib/studio/studio-{windows.bat,macos.sh} \
      "$APPDIR"/usr/lib/studio/lib/libusb4java-*-{darwin,win32,linux-arm,linux-aarch64,linux-x86.jar}*

WINDOW="$APPDIR/usr/lib/window"
unzip -q "$CACHE/electron.zip" -d "$WINDOW"
mv "$WINDOW/electron" "$WINDOW/studio-window"
# Its sample application, the languages Lunii Stoudio does not speak, and a helper that only works when it
# belongs to root, which an AppImage cannot do
rm "$WINDOW/resources/default_app.asar" "$WINDOW/chrome-sandbox"
find "$WINDOW/locales" -type f ! -name 'en-US*' ! -name 'fr*' -delete
cp -r "$HERE/window" "$WINDOW/resources/app"
sed -i "s/\"version\": \"0.0.0\"/\"version\": \"$VERSION\"/" "$WINDOW/resources/app/package.json"
install -m 644 "$HERE/studio.png" "$WINDOW/resources/app/"

# Encodes the sounds. Without any library of the system, which may be older than the one of this computer.
ENCODER="$ROOT/packaging/encoder"
TARGET=x86_64-unknown-linux-musl
for step in test build; do
    CARGO_TARGET_DIR="$OUT/encoder" cargo "$step" --quiet --locked --release --target "$TARGET" --manifest-path "$ENCODER/Cargo.toml"
done
install -D -m 755 "$OUT/encoder/$TARGET/release/studio-encoder" "$APPDIR/usr/lib/encoder/studio-encoder"
install -m 644 "$ENCODER"/LICENSE* "$APPDIR/usr/lib/encoder/"

install -m 755 "$HERE/AppRun" "$APPDIR/AppRun"
install -m 644 "$HERE/studio.desktop" "$HERE/studio.png" "$APPDIR/"
ln -s studio.png "$APPDIR/.DirIcon"
install -m 644 "$ROOT"/LICENSE* "$APPDIR/usr/lib/studio/"

# Extracted rather than mounted, since build machines and containers often lack FUSE
ARCH=x86_64 VERSION="$VERSION" APPIMAGE_EXTRACT_AND_RUN=1 "$CACHE/appimagetool" --no-appstream \
    --runtime-file "$CACHE/runtime" "$APPDIR" "$OUT/Lunii-Stoudio-$VERSION-x86_64.AppImage"

rm -rf "$APPDIR" "$OUT/jdk"
echo "Built $OUT/Lunii-Stoudio-$VERSION-x86_64.AppImage"
