#!/bin/bash
set -euo pipefail

# Xcode launched from Finder does not inherit the shell's Node and Rust paths.
export PATH="$HOME/.cargo/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
cd "$SRCROOT/.."
case "$PLATFORM_NAME-$ARCHS" in
  iphonesimulator-arm64) target=aarch64-apple-ios-sim ;;
  iphonesimulator-x86_64) target=x86_64-apple-ios ;;
  iphoneos-arm64) target=aarch64-apple-ios ;;
  *) echo "error: Unsupported platform $PLATFORM_NAME ($ARCHS)"; exit 1 ;;
esac

if ! rustup target list --installed | grep -qx "$target"; then
  rustup target add "$target"
fi
VITE_CROW_PLATFORM="$PLATFORM_NAME" npm run build:ios
export TAURI_ENV_TARGET_TRIPLE="$target"
export CARGO_TARGET_DIR="$PWD/src-tauri/target"
profile=debug
if [[ "$CONFIGURATION" = Release ]]; then
  profile=release
fi
# Both configurations embed the iOS bundle, so a subsequent launch works offline.
unset SDKROOT MACOSX_DEPLOYMENT_TARGET
cargo build --locked --manifest-path src-tauri/Cargo.toml --lib \
  --target "$target" --profile "${profile/debug/dev}" --features tauri/custom-protocol
cp "$CARGO_TARGET_DIR/$target/$profile/libcrow_note_lib.a" "$BUILT_PRODUCTS_DIR/libcrow_note_lib.a"
