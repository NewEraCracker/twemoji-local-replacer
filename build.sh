#!/bin/bash

# Local build script targeting Ubuntu (GNU sed/coreutils), mirroring .github/workflows/build.yaml
# Prerequisite: sudo apt-get update && sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends librsvg2-bin

set -euo pipefail

TWEMOJI_PKG_PREFIX="twemoji/node_modules/@sableclient/twemoji-"

# Build core extension
npm ci --no-audit --prefix twemoji
python3 main.py
: > output/src/twemoji.css

# Keep ZWJ/FE0F and 5-digit supplementary-plane emoji ranges for "Twemoji Prepend",
# while stripping 2-4 digit BMP ranges so standard text symbols aren't overridden
sed -E \
  -e "s|font-family: 'Twemoji';|font-family: \"Twemoji Prepend\";|" \
  -e "s|src: url\('./files/twemoji.woff2'\) format\('woff2'\);|src: url(\"chrome-extension://__MSG_@@extension_id__/src/twemoji.woff2\") format(\"woff2\");|" \
  -e '/^[[:space:]]*U\+(200D|FE0F),/!{/^[[:space:]]*U\+[0-9A-F]{2,4}(-[0-9A-F]{2,4})?,/d;}' \
  -e "s|font-display: swap;|font-display: block;|" \
  "${TWEMOJI_PKG_PREFIX}font/dist/index.css" >> output/src/twemoji.css

for family in "Segoe UI Emoji" "Noto Color Emoji" "Apple Color Emoji"; do
  sed -E \
    -e "s|font-family: 'Twemoji';|font-family: \"${family}\";|" \
    -e "s|src: url\('./files/twemoji.woff2'\) format\('woff2'\);|src: url(\"chrome-extension://__MSG_@@extension_id__/src/twemoji.woff2\") format(\"woff2\");|" \
    -e "s|font-display: swap;|font-display: block;|" \
    "${TWEMOJI_PKG_PREFIX}font/dist/index.css" >> output/src/twemoji.css
done

# Bundle assets
cp "${TWEMOJI_PKG_PREFIX}font/dist/files/twemoji.woff2" output/src/
for size in 16 32 48 128; do
  rsvg-convert -w "$size" -h "$size" "${TWEMOJI_PKG_PREFIX}assets/svg/1f601.svg" -o "output/src/icon-${size}.png"
  echo "Generated ${size}x${size} icon"
done
