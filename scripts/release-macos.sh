#!/bin/sh
# Run after pnpm package. The default path stays entirely on this Mac.
set -eu
cd "$(dirname "$0")/.."
mode=${1:-local}
src=src-tauri/target/release/bundle/macos/LifeOS.app
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$src/Contents/Info.plist")
[ "$version" = "$(node -p 'require("./package.json").version')" ] || { echo '应用和源码版本不一致，请先重新打包。' >&2; exit 1; }
arch=$(lipo -archs "$src/Contents/MacOS/lifeos" | tr ' ' '-')
case "$mode" in
  local) label="LifeOS-$version-macOS-$arch";;
  notarize)
    : "${LIFEOS_SIGN_IDENTITY:?请指定 Developer ID Application 证书}"
    : "${LIFEOS_NOTARY_PROFILE:?请指定已有的 notarytool 钥匙串配置}"
    label="LifeOS-$version-macOS-$arch-notarized"
    ;;
  *) echo '请选择 local 或 notarize' >&2; exit 2;;
esac
mkdir -p .build release
work=$(mktemp -d "$PWD/.build/archive-XXXXXX")
kit=$work/$label
mkdir -p "$kit"
app=$kit/LifeOS.app
ditto "$src" "$app"
widget=$app/Contents/PlugIns/LifeToday.appex
test -x "$widget/Contents/MacOS/LifeToday"
codesign --verify --strict "$widget"
codesign --verify --deep --strict "$app"
if [ "$mode" = notarize ]; then
  # Only the explicit notarize mode submits a copy to Apple.
  codesign --force --options runtime --timestamp --sign "$LIFEOS_SIGN_IDENTITY" --entitlements src-tauri/native/Widget/Widget.entitlements "$widget"
  codesign --force --options runtime --timestamp --sign "$LIFEOS_SIGN_IDENTITY" "$app"
  codesign --verify --strict --deep "$app"
  ditto -c -k --sequesterRsrc --keepParent "$app" "$work/submission.zip"
  xcrun notarytool submit "$work/submission.zip" --keychain-profile "$LIFEOS_NOTARY_PROFILE" --wait
  xcrun stapler staple "$app"
  xcrun stapler validate "$app"
  spctl --assess --type execute "$app"
fi
if [ -f docs/用户试用说明.md ]; then
  cp docs/用户试用说明.md "$kit/用户试用说明.md"
fi
for sample in tests/fixtures/bills/*-试用账单.csv; do
  [ -f "$sample" ] || continue
  mkdir -p "$kit/试用账单"
  cp "$sample" "$kit/试用账单/"
done
printf '{"product":"LifeOS","version":"%s","arch":"%s","distribution":"%s"}\n' "$version" "$arch" "$mode" > "$kit/版本说明.json"
ditto -c -k --sequesterRsrc --keepParent "$kit" "$work/$label.zip"
ditto -x -k "$work/$label.zip" "$work/verify"
codesign --verify --deep --strict --verbose=2 "$work/verify/$label/LifeOS.app"
cmp "$app/Contents/MacOS/lifeos" "$work/verify/$label/LifeOS.app/Contents/MacOS/lifeos"
for sample in tests/fixtures/bills/*-试用账单.csv; do
  [ -f "$sample" ] || continue
  cmp "$sample" "$work/verify/$label/试用账单/$(basename "$sample")"
done
if [ -e "release/$label" ];then mv "release/$label" "$work/previous";fi
mv "$kit" "release/$label"
mv "$work/$label.zip" "release/$label.zip"
(cd release && shasum -a 256 LifeOS-*.zip > SHA256SUMS.txt && shasum -a 256 -c SHA256SUMS.txt)
echo "release/$label.zip"
