#!/usr/bin/env bash
# Regenerates the synthetic test fixture used by e2e/export.spec.ts.
# Requires ffmpeg (dev/CI only — not a runtime dependency of the app itself).
set -euo pipefail
cd "$(dirname "$0")/.."
ffmpeg -y -f lavfi -i "sine=frequency=440:duration=8" -ar 44100 fixtures/test-tone.wav
