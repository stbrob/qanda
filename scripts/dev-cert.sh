#!/bin/bash
# Makes a 90 day certificate for localhost, which PowerPoint needs for local development. On a Mac it also trusts it.
# Usage: scripts/dev-cert.sh [--remove]
set -euo pipefail
cd "$(dirname "$0")/.."
KC="$HOME/Library/Keychains/login.keychain-db"
MAC=false; [ "$(uname)" = Darwin ] && MAC=true
if [ "${1:-}" = "--remove" ]; then
  if $MAC; then
    [ -f certs/cert.pem ] && security remove-trusted-cert certs/cert.pem || true
    security delete-certificate -c "qanda-dev localhost" "$KC" || true
  fi
  rm -f certs/key.pem certs/cert.pem; echo "Removed."; exit
fi
mkdir -p certs
if [ ! -f certs/cert.pem ]; then
  (umask 077; openssl req -x509 -newkey rsa:2048 -nodes -days 90 -keyout certs/key.pem -out certs/cert.pem -config scripts/dev-cert.cnf)
fi
if $MAC; then security add-trusted-cert -r trustRoot -p ssl -k "$KC" certs/cert.pem
else echo "Now add certs/cert.pem to this computer's trusted root certificates."; fi
echo "Done. Next: npm run dev"
