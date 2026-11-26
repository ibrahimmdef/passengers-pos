#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────
# Installs or updates Passengers POS on the café computer (Xubuntu 26.04 LTS), as root:
#
#   sudo bash deploy/install.sh
#
# Usually you don't run it by hand: deploy/update.sh sends the code from your own
# computer over SSH and runs this. The same command installs the first time and
# updates later — it never touches the database (data/), backups/ or .env.
#
#   • installs Node.js 24, Chromium and the helper programs
#   • copies the app to /opt/passengers-pos and installs its packages (npm ci)
#   • creates the "kassa" user, which logs in by itself when the computer starts
#     and gets the POS full screen (deploy/kiosk.sh); the screen never goes
#     dark, never locks, the computer never sleeps
#   • creates .env from .env.example (fill it in afterwards!)
#   • server starts at boot (passengers.service) — restarted on every update
#   • backup every 2 hours to USB (passengers-backup-quick.timer),
#     twice a day also by mail (passengers-backup.timer)
#   • disk health check once a day (passengers-disk.timer)
#   • SQL screen in the browser: sqlite-web on 127.0.0.1:8080 (passengers-sql.service)
#   • remote access: Tailscale (private network: ERP and SQL screen from home)
#     and RustDesk (see and use the screen from home)
#
# Needs the internet while installing.
# ─────────────────────────────────────────────────────────────
set -euo pipefail

APP_DIR=/opt/passengers-pos
APP_USER=kassa
SRC_DIR="$(cd "$(dirname "$0")/.." && pwd)"

if [ "$(id -u)" -ne 0 ]; then echo "Run with sudo: sudo bash deploy/install.sh"; exit 1; fi
warn() { echo "WARNING: $*" >&2; }

# 1) packages: rsync (copy), smartmontools (disk check), sqlite3 (SQL in the terminal),
#    pipx (to install sqlite-web), curl (downloads; the kiosk waits for the server with it)
apt-get update -q
apt-get install -y -q rsync smartmontools sqlite3 pipx curl ca-certificates

#    Node.js 24 (from NodeSource) if it is missing or older
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y -q nodejs
fi

#    Chromium for the POS screen (a snap on Ubuntu). Snap updates only at night.
command -v chromium >/dev/null || [ -x /snap/bin/chromium ] || snap install chromium
snap set system refresh.timer=03:00-05:00

# 2) user — in the "lp" group so it can write to the USB printer (/dev/usb/lp0)
id "$APP_USER" >/dev/null 2>&1 || useradd -m -s /bin/bash "$APP_USER"
usermod -aG lp "$APP_USER"
#    empty password: if someone presses "Lock" on the desktop, Enter unlocks it
#    (useradd leaves the account locked, and then the lock screen can never be opened)
passwd -d "$APP_USER" >/dev/null

# 3) app files. --delete removes files that were deleted from the code; the excluded
#    ones (database, backups, .env, packages) are never touched.
if [ "$SRC_DIR" != "$APP_DIR" ]; then
  mkdir -p "$APP_DIR"
  rsync -a --delete --exclude node_modules --exclude data --exclude backups --exclude .env --exclude .git \
    "$SRC_DIR"/ "$APP_DIR"/
fi
mkdir -p "$APP_DIR/data" "$APP_DIR/backups"
cd "$APP_DIR"
npm ci --omit=dev
[ -f .env ] || cp .env.example .env
chown -R "$APP_USER":"$APP_USER" "$APP_DIR"
chmod 600 .env

# 4) SQL screen (sqlite-web), for everyone in /usr/local/bin
[ -x /usr/local/bin/sqlite_web ] || PIPX_HOME=/opt/pipx PIPX_BIN_DIR=/usr/local/bin pipx install sqlite-web \
  || warn "sqlite-web could not be installed (internet?). Run this script again later."

# 5) services (restart = the new code is running after an update)
cp deploy/passengers.service \
   deploy/passengers-backup.service deploy/passengers-backup.timer \
   deploy/passengers-backup-quick.service deploy/passengers-backup-quick.timer \
   deploy/passengers-disk.service deploy/passengers-disk.timer \
   deploy/passengers-sql.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable passengers.service passengers-sql.service
systemctl restart passengers.service
systemctl enable --now passengers-backup.timer passengers-backup-quick.timer passengers-disk.timer
systemctl restart passengers-sql.service || true   # fails until SQLITE_WEB_PASSWORD is in .env
systemctl start passengers-disk.service || true

# 6) the computer is a till: it never sleeps or hibernates
systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target >/dev/null

# 7) "kassa" logs in by itself when the computer starts (LightDM, Xubuntu's login screen)
mkdir -p /etc/lightdm/lightdm.conf.d
cat > /etc/lightdm/lightdm.conf.d/50-passengers-autologin.conf <<EOF
# Passengers POS: log in as $APP_USER without a password (deploy/install.sh)
[Seat:*]
autologin-user=$APP_USER
autologin-user-timeout=0
EOF
#   lightdm.conf is read last: if the Ubuntu installer turned on auto-login for the
#   admin there ("Log in automatically"), it would win — point it at kassa as well
[ -f /etc/lightdm/lightdm.conf ] && sed -i "s/^autologin-user=.*/autologin-user=$APP_USER/" /etc/lightdm/lightdm.conf

# 8) kassa's desktop: POS full screen at login, no screen lock, screen never goes dark
HOME_DIR="/home/$APP_USER"
AUTOSTART="$HOME_DIR/.config/autostart"
XFCONF="$HOME_DIR/.config/xfce4/xfconf/xfce-perchannel-xml"
mkdir -p "$AUTOSTART" "$XFCONF"
cp deploy/passengers-kiosk.desktop "$AUTOSTART/"
#   desktop icon that opens the POS again after "Close POS screen" in the ERP
mkdir -p "$HOME_DIR/Desktop"
install -m 755 deploy/passengers-open.desktop "$HOME_DIR/Desktop/passengers-pos.desktop"
chown -R "$APP_USER":"$APP_USER" "$HOME_DIR/Desktop"
#   the screen lockers that start at login are switched off for kassa
for locker in light-locker xfce4-screensaver; do
  printf '[Desktop Entry]\nType=Application\nName=%s\nHidden=true\n' "$locker" > "$AUTOSTART/$locker.desktop"
done
#   power manager: never blank, never switch the screen off, never sleep, never lock
cat > "$XFCONF/xfce4-power-manager.xml" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<channel name="xfce4-power-manager" version="1.0">
  <property name="xfce4-power-manager" type="empty">
    <property name="dpms-enabled" type="bool" value="false"/>
    <property name="blank-on-ac" type="int" value="0"/>
    <property name="inactivity-on-ac" type="uint" value="0"/>
    <property name="lock-screen-suspend-hibernate" type="bool" value="false"/>
  </property>
</channel>
EOF
chown -R "$APP_USER":"$APP_USER" "$HOME_DIR/.config"

# 9) remote access
#    Tailscale: a private network between this computer and your phone / laptop
command -v tailscale >/dev/null || curl -fsSL https://tailscale.com/install.sh | sh \
  || warn "Tailscale could not be installed (internet?)."
#    RustDesk: remote screen (newest release from GitHub)
if ! command -v rustdesk >/dev/null; then
  DEB_URL=$(curl -fsSL https://api.github.com/repos/rustdesk/rustdesk/releases/latest \
    | grep -o 'https://[^"]*x86_64\.deb' | head -n 1) || true
  if [ -n "${DEB_URL:-}" ] && curl -fsSL -o /tmp/rustdesk.deb "$DEB_URL"; then
    apt-get install -y -q /tmp/rustdesk.deb && rm -f /tmp/rustdesk.deb
  else
    warn "RustDesk could not be downloaded (internet?)."
  fi
fi

echo
echo "Done. Passengers POS is running on http://localhost:8000"
echo "First time only:"
echo "  1. Fill in $APP_DIR/.env (backup password, USB folder, Gmail app password, mail to,"
echo "     SQL screen password), then:  sudo systemctl restart passengers-sql"
echo "  2. Test the backup:  sudo -u $APP_USER bash -c 'cd $APP_DIR && node --env-file=.env scripts/backup.ts'"
echo "  3. Restart the computer: it logs in as $APP_USER and opens the POS; create the admin there"
echo "  4. Tailscale:  sudo tailscale up   (log in with the same account as on your phone)"
echo "     then:       sudo tailscale serve --bg --http=8000 localhost:8000"
echo "                 sudo tailscale serve --bg --http=8080 localhost:8080"
echo "  5. RustDesk: open it from the menu, note the ID, set a permanent password"
echo "     (Settings → Security), and turn on 'Start on boot'"
