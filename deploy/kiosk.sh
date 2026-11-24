#!/bin/sh
# ─────────────────────────────────────────────────────────────
# Opens the POS full screen. Started when "kassa" logs in (passengers-kiosk.desktop).
#   • waits until the server answers
#   • the screen never goes dark (no screen saver, no power saving)
#   • if the browser is closed or crashes, it opens again after 2 seconds
# ─────────────────────────────────────────────────────────────
URL=http://localhost:8000/pos

until curl -sf "$URL" >/dev/null; do sleep 1; done

xset s off -dpms s noblank 2>/dev/null

BROWSER=$(command -v chromium || echo /snap/bin/chromium)
while true; do
  "$BROWSER" --kiosk --app="$URL" --noerrdialogs --disable-infobars --disable-pinch \
    --overscroll-history-navigation=0 --disable-session-crashed-bubble --no-first-run
  sleep 2
done
