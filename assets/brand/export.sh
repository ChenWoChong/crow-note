#!/bin/bash
# Run on macOS after npm install. Never write to originals/.
set -euo pipefail
cd "$(dirname "$0")/../.."
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
icons=src-tauri/icons
brand=assets/brand
iconset="$work/crow-note.iconset"
mkdir "$iconset"

# The standalone vector artwork produces the two transparent brand assets.
node_modules/.bin/tauri icon "$brand/crow-master.svg" -o "$work/color" -p 2000
node_modules/.bin/tauri icon "$brand/crow-pearl.svg" -o "$work/pearl" -p 192 -p 2000
# The default icon set includes a multi-resolution ICO and the PNGs for web and docs.
node_modules/.bin/tauri icon "$brand/crow-master.svg" -o "$work/web"

# Only the desktop and dark favicons use the black tile.
ln -s "$PWD/$brand/originals" "$work/originals"
sed 's/viewBox="68 68 1864 1864"/viewBox="250 250 1500 1500"/' \
  "$brand/crow-app.svg" > "$work/dark.svg"
node_modules/.bin/tauri icon "$work/dark.svg" -o "$work/dark" -p 16 -p 32
node_modules/.bin/tauri icon "$brand/originals/crow-color.png" -o "$work/light" -p 16 -p 32 -p 192

node_modules/.bin/tauri icon "$brand/crow-app.svg" -o "$work" \
  -p 16 -p 32 -p 64 -p 128 -p 256 -p 512 -p 1024
for size in 16 32 128 256 512; do
  retina=$((size * 2))
  cp "$work/${size}x${size}.png" "$iconset/icon_${size}x${size}.png"
  cp "$work/${retina}x${retina}.png" "$iconset/icon_${size}x${size}@2x.png"
done
iconutil -c icns "$iconset" -o "$work/icon.icns"

# Publish only after every renderer has succeeded.
cp "$work/color/2000x2000.png" "$brand/crow-color.png"
cp "$work/pearl/2000x2000.png" "$brand/crow-pearl.png"
cp "$brand/crow-master.svg" public/favicon.svg
cp "$work/web/64x64.png" public/favicon.png
cp "$work/web/icon.ico" public/favicon.ico
cp "$work/web/icon.png" assets/logo.png
cp "$work/light/192x192.png" public/crow.png
cp "$work/pearl/192x192.png" public/crow-dark.png
for theme in light dark; do
  for size in 16 32; do
    cp "$work/$theme/${size}x${size}.png" "public/favicon-$theme-$size.png"
  done
done
cp "$work/icon.icns" "$icons/"
cp "$work/32x32.png" "$work/128x128.png" "$icons/"
cp "$work/256x256.png" "$icons/128x128@2x.png"
cp "$work/1024x1024.png" "$icons/icon.png"
