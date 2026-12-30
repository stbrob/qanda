#!/bin/bash
# Adds the plug-in to PowerPoint on this Mac. Usage: scripts/install-mac.sh [https://server]  (default: this computer)
set -euo pipefail
cd "$(dirname "$0")/.."
URL="${1:-https://localhost:3443}"
WEF="$HOME/Library/Containers/com.microsoft.Powerpoint/Data/Documents/wef"
NAME=qanda.xml; [[ "$URL" == *localhost* ]] && NAME=qanda-local.xml
OUT="$(node scripts/manifest.mjs "$URL")"
mkdir -p "$WEF"
printf '%s\n' "$OUT" > "$WEF/$NAME"
echo "Added for $URL. Restart PowerPoint, then use Home > Add-ins."
