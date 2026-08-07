#!/usr/bin/env bash

set -euo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
app_path="${repository_root}/apps/desktop/src-tauri/target/release/bundle/macos/LifeOS.app"
output_directory="${repository_root}/dist/macos"
staging_root="$(mktemp -d "${TMPDIR:-/tmp}/lifeos-dmg.XXXXXX")"

cleanup() {
  rm -rf -- "${staging_root}"
}
trap cleanup EXIT

cd -- "${repository_root}"
pnpm --filter @lifeos/desktop tauri build --bundles app

test -d "${app_path}"
test -x "${app_path}/Contents/MacOS/lifeos"
version="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "${app_path}/Contents/Info.plist")"
architecture="$(uname -m)"
dmg_path="${output_directory}/LifeOS_${version}_${architecture}_macos-unsigned.dmg"
checksum_path="${dmg_path}.sha256"

cp -R -- "${app_path}" "${staging_root}/LifeOS.app"
ln -s /Applications "${staging_root}/Applications"
mkdir -p -- "${output_directory}"
rm -f -- "${dmg_path}" "${checksum_path}"

hdiutil create \
  -volname LifeOS \
  -srcfolder "${staging_root}" \
  -ov \
  -format UDZO \
  "${dmg_path}"
hdiutil verify "${dmg_path}"

(
  cd -- "${output_directory}"
  shasum -a 256 "$(basename -- "${dmg_path}")" > "$(basename -- "${checksum_path}")"
)

echo "Unsigned macOS DMG: ${dmg_path}"
cat "${checksum_path}"
