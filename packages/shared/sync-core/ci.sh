#!/usr/bin/env bash
# Use the same compiler for reproducible offline WebAssembly and the native clients.
set -euo pipefail
cd "$(dirname "$0")"
export RUSTUP_TOOLCHAIN=1.101.0
case "$1" in
  apple) targets=aarch64-apple-ios,aarch64-apple-ios-sim,x86_64-apple-ios,aarch64-apple-darwin,x86_64-apple-darwin ;;
  android|code) targets=aarch64-linux-android,armv7-linux-androideabi,x86_64-linux-android,i686-linux-android ;;
  *) exit 1 ;;
esac
if [[ "$1" == code ]]; then targets="$targets,wasm32-unknown-unknown"; fi
rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal --target "$targets"
echo "RUSTUP_TOOLCHAIN=$RUSTUP_TOOLCHAIN" >> "$GITHUB_ENV"
if [[ "$1" == apple ]]; then
  ./native.sh apple
elif [[ "$1" == code ]]; then
  cargo test --offline --locked
  node build.ts --check --compile
fi
