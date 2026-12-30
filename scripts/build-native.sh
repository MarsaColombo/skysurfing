#!/bin/sh
# Builds bin/skyd with its Info.plist embedded (macOS needs it for mic + speech permission prompts).
set -e
cd "$(dirname "$0")/.."
mkdir -p bin
swiftc -O -wmo -swift-version 5 native/main.swift native/engine/*.swift -o bin/skyd \
  -framework Cocoa -framework ApplicationServices -framework Speech -framework AVFoundation \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker native/Info.plist
codesign --force --sign - --identifier dev.skysurfing.skyd bin/skyd 2>/dev/null || true
echo "built bin/skyd"
# The voice lab: hands-free capture and transcription only, for npm run voice-test. It never controls the Mac.
swiftc -O -swift-version 5 native/tools/VoiceLab.swift -o bin/voicelab -framework AVFoundation -framework Speech \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker native/Info.plist
codesign --force --sign - --identifier dev.skysurfing.voicelab bin/voicelab 2>/dev/null || true
echo "built bin/voicelab"
swiftc -O -swift-version 5 native/tools/Transcribe26.swift -o bin/transcribe26 -framework AVFoundation -framework Speech \
  -Xlinker -sectcreate -Xlinker __TEXT -Xlinker __info_plist -Xlinker native/Info.plist
codesign --force --sign - --identifier dev.skysurfing.voicelab bin/transcribe26 2>/dev/null || true
echo "built bin/transcribe26"
