#!/bin/bash
# Checks a running server from outside: health, manifest, going live, joining, and the recorded address.
# It creates one session, called "Smoke test". Usage: scripts/smoke.sh https://qanda.example.com CREATOR_KEY
set -euo pipefail
URL="${1%/}"; KEY="$2"
K=(); [[ "$URL" == https://localhost* ]] && K=(-k) # the local certificate is not trusted
get() { curl -fsS ${K[@]+"${K[@]}"} "$@"; }
post() { get -X POST -H "origin: $URL" -H 'content-type: application/json' "$@"; }
get --retry 30 --retry-delay 1 --retry-all-errors "$URL/health"; echo
get "$URL/manifest.xml" | grep -q "$URL/plugin.html"; echo "manifest ok"
CODE=$(post -H "authorization: Bearer $KEY" -d '{"deck":"smoketest000","cfg":{"title":"Smoke test"}}' "$URL/api/c/live" | sed 's/.*"code":"\([^"]*\)".*/\1/')
echo "live as $CODE"
post -d '{"name":"Smoke"}' "$URL/api/s/$CODE/join" | grep -q Smoke; echo "join ok"
X=$(post -H "authorization: Bearer $KEY" -d "{\"code\":\"$CODE\",\"kind\":\"incident\"}" "$URL/api/c/export" | sed 's/.*"path":"\([^"]*\)".*/\1/')
echo "Address and port recorded for this computer (must be the real ones, not your proxy's):"
get "$URL$X" | grep Joined | cut -d, -f7,8
