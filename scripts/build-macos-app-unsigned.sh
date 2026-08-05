#!/usr/bin/env bash

set -euo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
app_path="${repository_root}/apps/desktop/src-tauri/target/release/bundle/macos/LifeOS.app"
binary_path="${app_path}/Contents/MacOS/lifeos"
plist_path="${app_path}/Contents/Info.plist"
output_directory="${repository_root}/dist/macos"
archive_path="${output_directory}/LifeOS_0.1.0_macos-unsigned.zip"
checksum_path="${archive_path}.sha256"

cd -- "${repository_root}"
pnpm --filter @lifeos/desktop tauri build --bundles app

test -d "${app_path}"
test -x "${binary_path}"
test -f "${plist_path}"
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "${plist_path}")" = "com.lifeos.desktop"
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "${plist_path}")" = "0.1.0"

mkdir -p -- "${output_directory}"
rm -f -- "${archive_path}" "${checksum_path}"
ditto -c -k --keepParent "${app_path}" "${archive_path}"
(
  cd -- "${output_directory}"
  shasum -a 256 "$(basename -- "${archive_path}")" > "$(basename -- "${checksum_path}")"
)

echo "Unsigned macOS artifact: ${archive_path}"
cat "${checksum_path}"
