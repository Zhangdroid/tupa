#!/bin/sh
set -eu
cd "$(dirname "$0")"
export CLANG_MODULE_CACHE_PATH="${TMPDIR:-/tmp}/tupa-module-cache"
bin=$(mktemp -d)
trap 'rm -rf "$bin"' EXIT
swiftc -D DEBUG Trip/Fixtures.swift Trip/ActivityIntent.swift Trip/Landmarks.swift Shared/LocalStore.swift Shared/Parallax.swift Trip/Models.swift Trip/Ledger.swift Trip/Photos.swift Tests/main.swift -o "$bin/test"
"$bin/test"
framework=$(find "$HOME/Library/Developer/Xcode/DerivedData" -path '*/SourcePackages/artifacts/maplibre-gl-native-distribution/MapLibre/MapLibre.xcframework/ios-arm64/MapLibre.framework' -print -quit)
if [ -z "$framework" ]; then
  echo "Resolve MapLibre in Xcode before running the iOS type check." >&2
  exit 1
fi
voice=$(find "$HOME/Library/Developer/Xcode/DerivedData" -path "*/SourcePackages/artifacts/voiceruntime/whisper/whisper.xcframework/ios-arm64/whisper.framework" -print -quit)
test -n "$voice" || { echo "Resolve VoiceRuntime in Xcode first." >&2; exit 1; }
xcrun swiftc -F "$(dirname "$voice")" -F "$(dirname "$framework")" -sdk "$(xcrun --sdk iphoneos --show-sdk-path)" -target arm64-apple-ios26.0 -D DEBUG -swift-version 5 -typecheck Shared/*.swift Trip/*.swift
