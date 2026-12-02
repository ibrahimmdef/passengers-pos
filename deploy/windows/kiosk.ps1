# -------------------------------------------------------------
# Windows: opens the POS full screen (started at login by the "Passengers POS"
# shortcut that install.ps1 puts in Startup and on the desktop).
# Waits until the server answers, then opens Chrome - or Edge if there is no Chrome.
# Alt+F4 closes it; the desktop icon opens it again.
# -------------------------------------------------------------
$Url = 'http://localhost:8000'
# its own browser profile: a full-screen window of its own even when Chrome is already open
$BrowserDir = "$env:LocalAppData\PassengersPOS\browser"
for ($i = 0; $i -lt 120; $i++) {   # up to 4 minutes
  curl.exe -s -o NUL --max-time 2 $Url
  if ($LASTEXITCODE -eq 0) { break }
  Start-Sleep -Seconds 2
}
$Chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
            "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
            "$env:LocalAppData\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if ($Chrome) {
  Start-Process $Chrome -ArgumentList "--user-data-dir=`"$BrowserDir`" --kiosk --app=$Url --no-first-run --disable-pinch --overscroll-history-navigation=0 --disable-session-crashed-bubble --force-dark-mode"
} else {
  Start-Process 'msedge.exe' -ArgumentList "--user-data-dir=`"$BrowserDir`" --kiosk $Url --edge-kiosk-type=fullscreen --no-first-run --force-dark-mode"
}
