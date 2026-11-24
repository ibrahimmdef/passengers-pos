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
#   • backup every 2 hours to USB (passengers-backup-quick.timer),
#     twice a day also by mail (passengers-backup.timer)
#   • disk health check once a day (passengers-disk.timer)
#   • POS opens full screen when "kassa" logs in (passengers-kiosk.desktop)
#   • SQL screen in the browser: sqlite-web on 127.0.0.1:8080 (passengers-sql.service)
#   • remote access: Tailscale (private network: ERP and SQL screen from home)
#     and RustDesk (see and use the screen from home)
#
# Needs the internet while installing.
# Safe to run again (it does not overwrite an existing .env or database).
# ─────────────────────────────────────────────────────────────
set -euo pipefail

APP_DIR=/opt/passengers-pos
APP_USER=kassa
SRC_DIR="$(cd "$(dirname "$0")/.." && pwd)"

if [ "$(id -u)" -ne 0 ]; then echo "Run with sudo: sudo bash deploy/install.sh"; exit 1; fi
command -v node >/dev/null || { echo "Node.js 24+ is not installed."; exit 1; }
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 24 ] || { echo "Node.js 24 or newer is needed."; exit 1; }

# 0) packages: rsync (copy), smartmontools (disk check), sqlite3 (SQL in the terminal),
#    pipx (to install sqlite-web), curl (downloads below)
apt-get update -q
apt-get install -y -q rsync smartmontools sqlite3 pipx curl

# 1) user — in the "lp" group so it can write to the USB printer (/dev/usb/lp0)
id "$APP_USER" >/dev/null 2>&1 || useradd -m -s /bin/bash "$APP_USER"
usermod -aG lp "$APP_USER"

# 2) app files (data/ and backups/ are never copied over an existing install)
if [ "$SRC_DIR" != "$APP_DIR" ]; then
  mkdir -p "$APP_DIR"
  rsync -a --exclude node_modules --exclude data --exclude backups --exclude .env "$SRC_DIR"/ "$APP_DIR"/
fi
mkdir -p "$APP_DIR/data" "$APP_DIR/backups"
cd "$APP_DIR"
npm ci --omit=dev
[ -f .env ] || cp .env.example .env
chown -R "$APP_USER":"$APP_USER" "$APP_DIR"
chmod 600 .env

# 3) SQL screen (sqlite-web), for everyone in /usr/local/bin
PIPX_HOME=/opt/pipx PIPX_BIN_DIR=/usr/local/bin pipx install sqlite-web \
  || echo "WARNING: sqlite-web could not be installed (internet?). Run this script again later."

# 4) services
cp deploy/passengers.service \
   deploy/passengers-backup.service deploy/passengers-backup.timer \
   deploy/passengers-backup-quick.service deploy/passengers-backup-quick.timer \
   deploy/passengers-disk.service deploy/passengers-disk.timer \
   deploy/passengers-sql.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now passengers.service
systemctl enable --now passengers-backup.timer passengers-backup-quick.timer passengers-disk.timer
systemctl enable passengers-sql.service   # starts once SQLITE_WEB_PASSWORD is in .env
systemctl start passengers-disk.service || true

# 5) remote access
#    Tailscale: a private network between this computer and your phone / laptop
command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh \
  || echo "WARNING: Tailscale could not be installed (internet?)."
#    RustDesk: remote screen (newest release from GitHub)
if ! command -v rustdesk >/dev/null; then
  DEB_URL=$(curl -fsSL https://api.github.com/repos/rustdesk/rustdesk/releases/latest \
    | grep -o 'https://[^"]*x86_64\.deb' | head -n 1) || true
  if [ -n "${DEB_URL:-}" ] && curl -fsSL -o /tmp/rustdesk.deb "$DEB_URL"; then
    apt-get install -y -q /tmp/rustdesk.deb && rm -f /tmp/rustdesk.deb
  else
    echo "WARNING: RustDesk could not be downloaded (internet?)."
  fi
fi

# 6) kiosk at login
AUTOSTART="/home/$APP_USER/.config/autostart"
mkdir -p "$AUTOSTART"
cp deploy/passengers-kiosk.desktop "$AUTOSTART/"
chown -R "$APP_USER":"$APP_USER" "/home/$APP_USER/.config"

echo
echo "Done. Next:"
echo "  1. Fill in $APP_DIR/.env (backup password, USB folder, Gmail app password, mail to,"
echo "     SQL screen password), then:  sudo systemctl restart passengers-sql"
echo "  2. Test the backup:  sudo -u $APP_USER bash -c 'cd $APP_DIR && node --env-file=.env scripts/backup.ts'"
echo "  3. Open http://localhost:8000/pos and create the admin"
echo "  4. Tailscale:  sudo tailscale up   (log in with the same account as on your phone)"
echo "     then:       sudo tailscale serve --bg --http=8000 localhost:8000"
echo "                 sudo tailscale serve --bg --http=8080 localhost:8080"
echo "  5. RustDesk: open it from the menu, note the ID, set a permanent password"
echo "     (Settings → Security), and turn on 'Start on boot'"
