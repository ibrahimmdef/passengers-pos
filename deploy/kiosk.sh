#!/bin/sh
# ─────────────────────────────────────────────────────────────
# Opens the POS full screen. Started when "kassa" logs in (passengers-kiosk.desktop).
#   • waits until the server answers
#   • the screen never goes dark (no screen saver, no power saving)
#   • dark mode always (--force-dark-mode), whatever the desktop theme
#   • if the browser is closed or crashes, it opens again after 2 seconds
#   • "Close POS screen" in the ERP (Settings) leaves data/kiosk-closed: the browser
#     is closed and stays closed until the file is gone (the "Passengers POS"
#     icon on the desktop removes it; so does logging in again)
# ─────────────────────────────────────────────────────────────
URL=http://localhost:8000/pos
CLOSED=/opt/passengers-pos/data/kiosk-closed

rm -f "$CLOSED"
until curl -sf "$URL" >/dev/null; do sleep 1; done

xset s off -dpms s noblank 2>/dev/null

BROWSER=$(command -v chromium || echo /snap/bin/chromium)
while true; do
  if [ -e "$CLOSED" ]; then sleep 2; continue; fi

  "$BROWSER" --kiosk --app="$URL" --noerrdialogs --disable-infobars --disable-pinch \
    --overscroll-history-navigation=0 --disable-session-crashed-bubble --no-first-run \
    --force-dark-mode &
  PID=$!
  while kill -0 "$PID" 2>/dev/null; do
    if [ -e "$CLOSED" ]; then
      kill "$PID" 2>/dev/null
      pkill -f -- "--app=$URL" 2>/dev/null
      break
    fi
    sleep 1
  done
  wait "$PID" 2>/dev/null
  sleep 2
done
