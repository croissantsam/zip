#!/bin/sh
# Builds the engine library and the ZipShell app bundle at zip-shell/build/Zip.app.
# Pass --open to launch the app after the build.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
app="$root/zip-shell/build/Zip.app"

cargo build --manifest-path "$root/Cargo.toml" -p zip-ffi

rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"

cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleExecutable</key><string>Zip</string>
    <key>CFBundleIdentifier</key><string>dev.zip.shell</string>
    <key>CFBundleName</key><string>Zip</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleShortVersionString</key><string>0.1</string>
    <key>LSMinimumSystemVersion</key><string>14.0</string>
    <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
PLIST

# Swift 5 language mode keeps the first shell simple; the C ABI is main actor
# only, as the header says.
swiftc -swift-version 5 -O -parse-as-library \
    -I "$root/zip-shell/CZip" \
    -L "$root/target/debug" -lzip_ffi \
    -lc++ -framework CoreFoundation \
    -o "$app/Contents/MacOS/Zip" \
    "$root/zip-shell/Sources/ZipShell.swift"

codesign --force --sign - "$app" >/dev/null 2>&1 || true
echo "built $app"

if [ "${1:-}" = "--open" ]; then
    open "$app"
fi
