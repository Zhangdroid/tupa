#!/bin/sh
set -eu
cd "$(dirname "$0")"
export CLANG_MODULE_CACHE_PATH="${TMPDIR:-/tmp}/tupa-module-cache"
bin=$(mktemp -d)
trap 'rm -rf "$bin"' EXIT
swiftc -D DEBUG Trip/Fixtures.swift Shared/LocalStore.swift Trip/Models.swift Trip/Photos.swift Tests/main.swift -o "$bin/test"
"$bin/test"
xcrun swiftc -sdk "$(xcrun --sdk iphoneos --show-sdk-path)" -target arm64-apple-ios26.0 -D DEBUG -swift-version 5 -typecheck Shared/*.swift Trip/*.swift
