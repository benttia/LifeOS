#!/usr/bin/env bash

set -euo pipefail

repository_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
app_path="${repository_root}/apps/desktop/src-tauri/target/release/bundle/macos/LifeOS.app"
dmg_directory="${repository_root}/apps/desktop/src-tauri/target/release/bundle/dmg"
dmg_path="${dmg_directory}/LifeOS_0.1.0_aarch64.dmg"
staging_root="$(mktemp -d "${TMPDIR:-/tmp}/lifeos-dmg.XXXXXX")"

cleanup() {
  rm -rf -- "${staging_root}"
}
trap cleanup EXIT

cd -- "${repository_root}"
pnpm --filter @lifeos/desktop tauri build --bundles app

cp -R -- "${app_path}" "${staging_root}/LifeOS.app"
ln -s /Applications "${staging_root}/Applications"
mkdir -p -- "${dmg_directory}"

hdiutil create \
  -volname LifeOS \
  -srcfolder "${staging_root}" \
  -ov \
  -format UDZO \
  "${dmg_path}"
hdiutil verify "${dmg_path}"

shasum -a 256 "${dmg_path}"
