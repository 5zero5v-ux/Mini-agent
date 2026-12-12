#!/usr/bin/env bash
# Buduje Mini-Marka na macOS z Linuksa: electron-builder pakuje .app (Apple Silicon i Intel),
# rcodesign podpisuje ad hoc (bez konta Apple Developer – inaczej macOS na M1+ w ogóle nie uruchomi aplikacji),
# a tar.xz mieści się w limicie 100 MB na plik w GitHubie (zip ma ok. 120 MB).
# Wymaga: rcodesign (https://github.com/indygreg/apple-platform-rs) w PATH albo w zmiennej RCODESIGN.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
RCODESIGN=${RCODESIGN:-rcodesign}
for ARCH in arm64 x64; do
  npx electron-builder --mac dir --$ARCH
  DIR=dist/mac-$ARCH; [ "$ARCH" = x64 ] && DIR=dist/mac
  "$RCODESIGN" sign "$DIR/Mini-Marek.app"
  tar -C "$DIR" -cf - Mini-Marek.app | xz -9e -T0 > "dist/Mini-Marek-$VERSION-mac-$ARCH.tar.xz"
  ls -la "dist/Mini-Marek-$VERSION-mac-$ARCH.tar.xz"
done
