#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────
# Installs Passengers POS on the café computer (run once, as root):
#
#   sudo bash deploy/install.sh
#
#   • copies the app to /opt/passengers-pos (if run from somewhere else)
#   • creates the "kassa" user if it does not exist
#   • installs packages (npm ci)
#   • creates .env from .env.example (fill it in afterwards!)
#   • server starts at boot (passengers.service)
#   • backup twice a day, to USB and mail (passengers-backup.timer)
#   • POS opens full screen when "kassa" logs in (passengers-kiosk.desktop)
#
# Safe to run again (it does not overwrite an existing .env or database).
# ─────────────────────────────────────────────────────────────
set -euo pipefail

APP_DIR=/opt/passengers-pos
APP_USER=kassa
SRC_DIR="$(cd "$(dirname "$0")/.." && pwd)"

if [ "$(id -u)" -ne 0 ]; then echo "Run with sudo: sudo bash deploy/install.sh"; exit 1; fi
command -v node >/dev/null || { echo "Node.js 24+ is not installed."; exit 1; }
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 24 ] || { echo "Node.js 24 or newer is needed."; exit 1; }

# 1) user — in the "lp" group so it can write to the USB printer (/dev/usb/lp0)
id "$APP_USER" >/dev/null 2>&1 || useradd -m -s /bin/bash "$APP_USER"
usermod -aG lp "$APP_USER"

# 2) app files (data/ and backups/ are never copied over an existing install)
if [ "$SRC_DIR" != "$APP_DIR" ]; then
  mkdir -p "$APP_DIR"
  command -v rsync >/dev/null || { echo "Install rsync first (sudo apt install rsync)."; exit 1; }
  rsync -a --exclude node_modules --exclude data --exclude backups --exclude .env "$SRC_DIR"/ "$APP_DIR"/
fi
mkdir -p "$APP_DIR/data" "$APP_DIR/backups"
cd "$APP_DIR"
npm ci --omit=dev
[ -f .env ] || cp .env.example .env
chown -R "$APP_USER":"$APP_USER" "$APP_DIR"
chmod 600 .env

# 3) services
cp deploy/passengers.service deploy/passengers-backup.service deploy/passengers-backup.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now passengers.service
systemctl enable --now passengers-backup.timer

# 4) kiosk at login
AUTOSTART="/home/$APP_USER/.config/autostart"
mkdir -p "$AUTOSTART"
cp deploy/passengers-kiosk.desktop "$AUTOSTART/"
chown -R "$APP_USER":"$APP_USER" "/home/$APP_USER/.config"

echo
echo "Done. Next:"
echo "  1. Fill in $APP_DIR/.env (backup password, USB folder, Gmail app password, mail to)"
echo "  2. Test the backup:  sudo -u $APP_USER bash -c 'cd $APP_DIR && node --env-file=.env scripts/backup.ts'"
echo "  3. Open http://localhost:8000/pos and create the admin"
