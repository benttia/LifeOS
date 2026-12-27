#!/bin/sh
# Compile with the macOS SDK from either Xcode or the Command Line Tools.
set -eu
cd "$(dirname "$0")/.."
dir=src-tauri/native/Widget
app=src-tauri/target/release/bundle/macos/LifeOS.app
mkdir -p .build/swift-modules
arch=$(uname -m)
executable=$app/Contents/MacOS/lifeos
ext=$app/Contents/PlugIns/LifeToday.appex
version=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")
build=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleVersion' "$app/Contents/Info.plist")
arch=$(lipo -archs "$executable")
mkdir -p "$ext/Contents/MacOS"
cp "$dir/Info.plist" "$ext/Contents/Info.plist"
plutil -replace CFBundleShortVersionString -string "$version" "$ext/Contents/Info.plist"
plutil -replace CFBundleVersion -string "$build" "$ext/Contents/Info.plist"
swiftc -module-cache-path "$PWD/.build/swift-modules" -target "$arch-apple-macos12.0" -parse-as-library \
  -application-extension -O "$dir/Today.swift" -o "$ext/Contents/MacOS/LifeToday"
codesign --force --sign - --entitlements "$dir/Widget.entitlements" "$ext"
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
