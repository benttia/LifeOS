#!/bin/sh
# Build a drag-to-install disk image from a local LifeOS release ZIP.
# An existing DMG is only verified. No network access or installation.
set -eu
[ "$#" -eq 1 ] && [ -f "$1" ] || { echo "Usage: sh $0 <LifeOS-*-macOS-*.zip>" >&2; exit 2; }
base=$(cd "$(dirname "$1")" && pwd -P)
name=$(basename "$1" .zip)
case "$name" in LifeOS-*-macOS-*) ;; *) echo "Unexpected release name" >&2; exit 2 ;; esac
archive="$base/$name.zip"
output="$base/$name.dmg"
work=$(mktemp -d "$base/.lifeos-dmg.XXXXXXXX")
mount="$work/mounted"
attached=no
cleanup() {
    if [ "$attached" = yes ]; then
        hdiutil detach -quiet "$mount" || { echo "Unmount manually: $mount" >&2; return 1; }
    fi
    rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
ditto -x -k "$archive" "$work/unpacked"
app="$work/unpacked/$name/LifeOS.app"
[ -d "$app" ] && [ ! -L "$app" ] || { echo "Missing LifeOS.app" >&2; exit 1; }
plist="$app/Contents/Info.plist"
[ "$(plutil -extract CFBundleIdentifier raw "$plist")" = app.lifeos.journal ]
version=$(plutil -extract CFBundleShortVersionString raw "$plist")
arch=$(lipo -archs "$app/Contents/MacOS/lifeos" | tr ' ' '-')
case "$name" in "LifeOS-$version-macOS-$arch"|"LifeOS-$version-macOS-$arch-notarized") ;; *) echo "Version or CPU mismatch" >&2; exit 1 ;; esac
codesign --verify --deep --strict "$app"
if [ -L "$output" ]; then echo "Refusing symlink destination" >&2; exit 1; fi
if [ -e "$output" ]; then
    [ -f "$output" ]
    image="$output"
    echo "Checking existing image without overwriting it"
else
    image="$work/$name.dmg"
    mkdir "$work/volume"
    ditto "$app" "$work/volume/LifeOS.app"
    ln -s /Applications "$work/volume/Applications"
    hdiutil create -quiet -volname "LifeOS $version" -srcfolder "$work/volume" -fs HFS+ -format UDZO "$image"
fi
hdiutil verify -quiet "$image"
[ "$(hdiutil imageinfo -plist "$image" | plutil -extract Format raw -)" = UDZO ]
mkdir "$mount"
hdiutil attach -readonly -nobrowse -noautoopen -mountpoint "$mount" -quiet "$image"
attached=yes
[ "$(readlink "$mount/Applications")" = /Applications ]
[ ! -L "$mount/LifeOS.app" ]
codesign --verify --deep --strict "$mount/LifeOS.app"
cmp "$app/Contents/MacOS/lifeos" "$mount/LifeOS.app/Contents/MacOS/lifeos"
diff -qr "$app" "$mount/LifeOS.app"
ls -A "$mount"
hdiutil detach -quiet "$mount"
attached=no
# Atomic no-clobber publication, even if two concurrent builds finish together.
if [ "$image" != "$output" ]; then ln -h "$image" "$output"; fi
echo "Verified UDZO, /Applications shortcut, signed app and ZIP contents: $output"
