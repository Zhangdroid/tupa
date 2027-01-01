#!/usr/bin/env bash
# Build directly from the same freestanding Rust module as the browser.
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

object() {
  rustc src/lib.rs --edition 2021 --crate-type lib --emit=obj -C panic=abort \
    -C opt-level=s -C relocation-model=pic "$@" -o "$tmp/core.o"
}

case "$1" in
  linux)
    object
    mkdir -p target
    ar rcs target/libtupa_core.a "$tmp/core.o"
    ;;
  host)
    object
    mkdir -p "$(dirname "$2")"
    cc -shared "$tmp/core.o" -o "$2"
    ;;
  android)
    # No libc, JNI headers or SDK symbols. Reject unresolved symbols at link time.
    host=$(rustc -vV | sed -n 's/^host: //p')
    linker="$(rustc --print sysroot)/lib/rustlib/$host/bin/rust-lld"
    android() {
      object --target "$1"
      mkdir -p "$2"
      "$linker" -flavor gnu -shared -z defs -z max-page-size=16384 --build-id=sha1 \
        -soname libtupa_core.so -o "$2/libtupa_core.so" "$tmp/core.o"
    }
    android aarch64-linux-android "$2/arm64-v8a"
    android armv7-linux-androideabi "$2/armeabi-v7a"
    android x86_64-linux-android "$2/x86_64"
    android i686-linux-android "$2/x86"
    ;;
  apple)
    archive() {
      object --target "$1"
      xcrun ar rcs "$tmp/$1.a" "$tmp/core.o"
    }
    export IPHONEOS_DEPLOYMENT_TARGET=26.0 MACOSX_DEPLOYMENT_TARGET=26.0
    archive aarch64-apple-ios
    archive aarch64-apple-ios-sim
    archive x86_64-apple-ios
    archive aarch64-apple-darwin
    archive x86_64-apple-darwin
    mkdir "$tmp"/{sim,ios,mac}
    mv "$tmp/aarch64-apple-ios.a" "$tmp/ios/libTupaCore.a"
    xcrun lipo -create "$tmp/"*-ios*.a -output "$tmp/sim/libTupaCore.a"
    xcrun lipo -create "$tmp/"*-darwin.a -output "$tmp/mac/libTupaCore.a"
    xcodebuild -create-xcframework \
      -library "$tmp/ios/libTupaCore.a" -headers "$PWD/include" \
      -library "$tmp/sim/libTupaCore.a" -headers "$PWD/include" \
      -library "$tmp/mac/libTupaCore.a" -headers "$PWD/include" \
      -output "$tmp/TupaCore.xcframework"
    rm -rf ../../apple/core/TupaCore.xcframework
    mv "$tmp/TupaCore.xcframework" ../../apple/core/
    ;;
  *) echo 'Expected apple, linux, android <directory> or host <file>' >&2; exit 1 ;;
esac
