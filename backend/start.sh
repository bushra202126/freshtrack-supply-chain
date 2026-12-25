#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "Starting FreshTrack Supply Chain (ML Service + Express API)..."
exec node "$SCRIPT_DIR/scripts/startAll.js" "$@"
