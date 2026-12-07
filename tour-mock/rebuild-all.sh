#!/bin/bash
# Rebuilds both sides and the app: tour-mock/rebuild-all.sh (paths are this session's scratch checkouts)
set -euo pipefail
S=/tmp/claude-1000/s/940992924642/scratchpad; cd "$(dirname "$0")/.."
./tour-mock/build.sh before $S/sc/before $S/fx/out/before >/dev/null
./tour-mock/build.sh after $S/sc/after $S/fx/out/after >/dev/null
npm run build --silent 2>&1 | grep -v "chunk\|codeSplitting\|chunkSizeWarningLimit\|dynamic import\|^$\|vite-reporter" || true
echo rebuilt
