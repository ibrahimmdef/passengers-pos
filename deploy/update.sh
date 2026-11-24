#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────
# Sends the code from THIS computer to the café computer and installs it there.
# The same command for the first install and for every update:
#
#   bash deploy/update.sh ibrahim@192.168.1.25        (or ibrahim@passengers-kassa via Tailscale)
#
#   1. checks the code here (npm run check + npm test) — broken code is never sent
#   2. copies it over SSH to ~/passengers-pos on the café computer
#   3. runs deploy/install.sh there (asks for that computer's sudo password)
#
# The database, backups and .env on the café computer are never touched.
# The POS restarts for a moment: update when the café is closed.
# ─────────────────────────────────────────────────────────────
set -euo pipefail

TARGET="${1:?Usage: bash deploy/update.sh user@computer}"
cd "$(dirname "$0")/.."

npm run check
npm test

rsync -az --delete \
  --exclude node_modules --exclude data --exclude backups --exclude .env \
  --exclude .git --exclude .claude --exclude graphify-out \
  ./ "$TARGET":passengers-pos/

ssh -t "$TARGET" 'sudo bash ~/passengers-pos/deploy/install.sh'
