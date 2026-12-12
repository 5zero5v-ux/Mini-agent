#!/usr/bin/env bash
# Buduje instalator Windows bez Wine: electron-builder pakuje aplikację (win-unpacked),
# a makensis (natywny, z cache electron-builder) składa instalator z build/instalator.nsi.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(node -p "require('./package.json').version")
npx electron-builder --win dir --x64
# dxcompiler.dll (25 MB) służy tylko do WebGPU, którego Mini-Marek nie używa; bez niej instalator
# mieści się w limicie 100 MB na plik w GitHubie.
rm -f dist/win-unpacked/dxcompiler.dll dist/win-unpacked/dxil.dll
NSIS=$(ls -d "${ELECTRON_BUILDER_CACHE:-$HOME/.cache/electron-builder}"/nsis-*/nsis-*/ | head -1)
NSISDIR="$NSIS" "$NSIS/linux/makensis" -V2 \
  -DSRC="$PWD/dist/win-unpacked" -DOUTFILE="$PWD/dist/Mini-Marek-Setup-$VERSION.exe" \
  -DICON="$PWD/assets/icon.ico" -DVERSION="$VERSION" build/instalator.nsi
ls -la "dist/Mini-Marek-Setup-$VERSION.exe"
