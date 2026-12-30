#!/bin/bash
# Construit bin/skyear (transcription Cohere, français et anglais, et empreinte de voix). Le code de FluidAudio est pris à un commit fixe.
# Les modèles vont dans ~/Library/Application Support/SkySurfing/models (voir native/ear/README.md).
set -euo pipefail
cd "$(dirname "$0")/../native/ear"
COMMIT=07346bf506b60968f88054d58d21e2e0fd66417a
if [[ ! -d FluidAudio/Sources ]]; then
  rm -f FluidAudio; git init -q FluidAudio
  git -C FluidAudio fetch -q --depth 1 https://github.com/FluidInference/FluidAudio "$COMMIT"
  git -C FluidAudio checkout -q FETCH_HEAD; rm -rf FluidAudio/.git FluidAudio/Tests
fi
swift build -c release --product skyear -j 4
mkdir -p ../../bin; cp .build/release/skyear ../../bin/skyear; rm -rf .build
echo "Construit : bin/skyear"
