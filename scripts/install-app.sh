#!/bin/bash
# Construit SkySurfing.app (sans whisper.cpp : la voix passe par Apple) et l'installe dans /Applications.
# Relancer après chaque mise à jour.
set -euo pipefail
cd "$(dirname "$0")/.."
NODE_DIR="$(dirname "$(node -p process.execPath)")"
MERMAID_SHA256="b53f1c4cf2da9c6c17fc1f09c47e5468a53df95b946bf971de53fcd675e0400f"
APP="dist/local/SkySurfing.app"; C="$APP/Contents"; R="$C/Resources"; W="dist/local/work"
rm -rf dist/local; mkdir -p "$C/MacOS" "$R"/{assets,native,node/bin,orchestrator} "$W"
cp native/Info.plist "$C/Info.plist"
pb() { /usr/libexec/PlistBuddy -c "$1" "$C/Info.plist"; }
pb 'Set :CFBundleExecutable SkySurfing'; pb 'Set :CFBundleIdentifier dev.skysurfing.app'; pb 'Set :CFBundleName SkySurfing'
pb 'Set :LSUIElement false'; pb 'Add :CFBundleIconFile string SkySurfing'
cp native/overlay.html native/desktop.html native/brand/menu-{idle,awake}.svg "$R/assets/"; cp native/brand/SkySurfing.icns "$R/"; cp -R native/fr.lproj "$R/"; mkdir "$R/en.lproj"
cp LICENSE "$R/LICENSE.txt"; cp NOTICE.md "$R/"; cp native/ThirdPartyNotices.txt "$R/"; cp native/canvas.html "$R/native/"
cp "$NODE_DIR/node" "$R/node/bin/node"
cp package.json package-lock.json "$R/orchestrator/"; cp -R src "$R/orchestrator/src"; [[ ! -d extensions ]] || cp -R extensions "$R/orchestrator/extensions"
pids=()
xcrun swiftc -O -wmo -swift-version 5 -target arm64-apple-macos14.0 -D APP_SHELL \
  native/main.swift native/engine/*.swift native/app/*.swift -o "$C/MacOS/SkySurfing" \
  -framework Cocoa -framework ApplicationServices -framework Speech -framework AVFoundation -framework WebKit -framework Security -framework CryptoKit & pids+=($!)
xcrun swiftc -O -swift-version 5 -target arm64-apple-macos14.0 native/tools/VoiceLab.swift -o "$C/MacOS/voicelab" -framework AVFoundation -framework Speech & pids+=($!)
# Claude et ChatGPT lancent src/mcp.ts sans l'app : il leur faut un moteur à part et sa bulle, là où ce fichier les cherche.
mkdir -p "$R/orchestrator/bin"
xcrun swiftc -O -wmo -swift-version 5 -target arm64-apple-macos14.0 native/main.swift native/engine/*.swift -o "$R/orchestrator/bin/skyd" \
  -framework Cocoa -framework ApplicationServices -framework Speech -framework AVFoundation \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker native/Info.plist & pids+=($!)
[[ -x bin/skyear ]] || bash scripts/build-ear.sh
cp bin/skyear "$C/MacOS/skyear"; cp native/ear/FluidAudio/LICENSE "$R/LICENSE-FluidAudio" 2>/dev/null || true
(cd "$R/orchestrator" && npm ci --omit=dev --no-audit --no-fund) & pids+=($!)
(curl -fsSL --proto '=https' https://registry.npmjs.org/mermaid/-/mermaid-13.0.0.tgz -o "$W/m.tgz"
 echo "$MERMAID_SHA256  $W/m.tgz" | shasum -a 256 -c -
 tar -xzf "$W/m.tgz" -C "$W" package/dist/mermaid.min.js; cp "$W/package/dist/mermaid.min.js" "$R/native/") & pids+=($!)
for p in "${pids[@]}"; do wait "$p"; done
cp -R "$R/native" "$R/orchestrator/native"; cp native/overlay.html "$R/orchestrator/native/"
# Avec un certificat Apple Development (git config skysurfing.sign), macOS garde les autorisations d'une mise à jour à l'autre. Sinon « - » : ce Mac seulement.
SIGN="${SKY_SIGN:-$(git config --get skysurfing.sign || echo -)}"
# « runtime » : aucun autre programme ne peut glisser son code dans SkySurfing, qui a le micro et l'accès à l'écran.
HARDEN=(--options runtime --entitlements native/SkySurfing.entitlements)
codesign --force --timestamp=none "${HARDEN[@]}" --sign "$SIGN" "$C/MacOS/voicelab" "$C/MacOS/skyear"
codesign --force --timestamp=none "${HARDEN[@]}" --sign "$SIGN" --identifier dev.skysurfing.skyd "$R/orchestrator/bin/skyd"
codesign --force --timestamp=none "${HARDEN[@]}" --sign "$SIGN" --identifier dev.skysurfing.app "$APP"
codesign --verify --strict "$APP"
[[ "${1:-}" == "--build-only" ]] && { echo "Construit : $APP"; exit 0; }
pgrep -f '/Applications/SkySurfing.app/Contents/MacOS/SkySurfing' >/dev/null && { echo "Quitte SkySurfing d'abord."; exit 1; }
rm -rf /Applications/SkySurfing.app; ditto "$APP" /Applications/SkySurfing.app; rm -rf dist/local
echo "Installé : /Applications/SkySurfing.app"
