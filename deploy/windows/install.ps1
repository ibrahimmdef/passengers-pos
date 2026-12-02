# -------------------------------------------------------------
# Installs Passengers POS on a WINDOWS computer (for a test cafe; the real cafe
# runs Linux, see deploy/install.sh). Run it in PowerShell as administrator,
# inside the unpacked folder (for example C:\passengers-pos):
#
#   powershell -ExecutionPolicy Bypass -File deploy\windows\install.ps1
#
# Running it again later (after copying in new code) updates the app; the database
# (data\), backups\ and .env are never touched.
#
#   * installs Node.js (winget) and the app's packages (npm ci)
#   * the server starts when this Windows user logs in (Task Scheduler,
#     "Passengers POS"), and starts again by itself if it stops
#   * the POS opens full screen after login (Chrome, or Edge if there is no Chrome);
#     Alt+F4 closes it, the "Passengers POS" icon on the desktop opens it again
#   * backup every 2 hours (quick) and at 14:00 and 02:30 (full, also by mail)
#   * the computer never sleeps, the screen never switches off
#   * Tailscale and RustDesk for remote access
# -------------------------------------------------------------
#Requires -RunAsAdministrator
$ErrorActionPreference = 'Stop'
$App = (Resolve-Path "$PSScriptRoot\..\..").Path
Set-Location $App
Write-Host "Installing Passengers POS in $App"

# files downloaded as a ZIP are marked "from the internet": unmark them
Get-ChildItem -Recurse -File -Exclude node_modules | Unblock-File

function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Node-Major {
  try { [int]((& node -v) -replace '^v(\d+).*', '$1') } catch { 0 }
}

# 1) Node.js 24 or newer
if ((Node-Major) -lt 24) {
  cmd /c "winget install -e --id OpenJS.NodeJS.LTS --scope machine --silent --accept-source-agreements --accept-package-agreements 2>&1"
  Refresh-Path
}
if ((Node-Major) -lt 24) { throw 'Node.js 24 or newer is needed. Install it from nodejs.org and run this again.' }
$Node = (Get-Command node).Source
#    node runs in a hidden console (conhost --headless): no black window that someone could close
$Hidden = "$env:SystemRoot\System32\conhost.exe"
function Node-Action($arguments) { New-ScheduledTaskAction -Execute $Hidden -Argument "--headless `"$Node`" --env-file-if-exists=.env $arguments" -WorkingDirectory $App }
Write-Host "Node.js $(& node -v)"

# 2) the app's packages, folders, settings file
# (through cmd, so npm's notices on stderr do not count as errors in PowerShell)
cmd /c "npm ci --omit=dev --no-audit --no-fund 2>&1"
if ($LASTEXITCODE -ne 0) { throw 'npm ci failed (internet?)' }
New-Item -ItemType Directory -Force data, backups | Out-Null
if (-not (Test-Path .env)) { Copy-Item .env.example .env }

# 3) tasks that run as this Windows user (it can then also use the shared printer)
$User = [Security.Principal.WindowsIdentity]::GetCurrent().Name   # e.g. DESKTOP-123\fuad
$Principal = New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited
$Always = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)

#    the server: at login; if it stops, Task Scheduler starts it again after a minute
$Server = Node-Action 'src/server.ts'
Register-ScheduledTask -TaskName 'Passengers POS' -Action $Server -Trigger (New-ScheduledTaskTrigger -AtLogOn -User $User) `
  -Principal $Principal -Settings $Always -Force | Out-Null

#    backups: quick every 2 hours, full at 14:00 and 02:30 (missed ones run when the computer is on again)
$Once = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
$Quick = Node-Action 'scripts/backup.ts --quick'
$QuickTrigger = New-ScheduledTaskTrigger -Once -At '00:00' -RepetitionInterval (New-TimeSpan -Hours 2)
Register-ScheduledTask -TaskName 'Passengers backup (quick)' -Action $Quick -Trigger $QuickTrigger -Principal $Principal -Settings $Once -Force | Out-Null
$Full = Node-Action 'scripts/backup.ts'
$FullTriggers = @((New-ScheduledTaskTrigger -Daily -At '14:00'), (New-ScheduledTaskTrigger -Daily -At '02:30'))
Register-ScheduledTask -TaskName 'Passengers backup' -Action $Full -Trigger $FullTriggers -Principal $Principal -Settings $Once -Force | Out-Null

#    (re)start the server now, with the new code
Stop-ScheduledTask -TaskName 'Passengers POS' -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -like '*src/server.ts*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-ScheduledTask -TaskName 'Passengers POS'

# 4) POS full screen after login + an icon on the desktop that opens it again
$Open = "@start `"`" /min powershell -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$App\deploy\windows\kiosk.ps1`""
$Startup = [Environment]::GetFolderPath('Startup')
$Desktop = [Environment]::GetFolderPath('Desktop')
Set-Content -Path "$Startup\Passengers POS.cmd" -Value $Open -Encoding Ascii
Set-Content -Path "$Desktop\Passengers POS.cmd" -Value $Open -Encoding Ascii

# 4b) receipt printer: a USB printer that is plugged in becomes "XP80" (Windows' own
#     Generic / Text Only driver: the app sends the printer's ESC/POS bytes as they are),
#     shared, so the app can write to \\localhost\XP80
$Port = Get-PrinterPort -Name 'USB001' -ErrorAction SilentlyContinue
if ($Port -and -not (Get-Printer -Name 'XP80' -ErrorAction SilentlyContinue)) {
  if (-not (Get-PrinterDriver -Name 'Generic / Text Only' -ErrorAction SilentlyContinue)) { Add-PrinterDriver -Name 'Generic / Text Only' }
  Add-Printer -Name 'XP80' -DriverName 'Generic / Text Only' -PortName 'USB001'
}
if (Get-Printer -Name 'XP80' -ErrorAction SilentlyContinue) { Set-Printer -Name 'XP80' -Shared $true -ShareName 'XP80' }
else { Write-Warning 'No USB printer found: plug it in and run this script again.' }

# 5) a till never sleeps: no sleep, no hibernation, screen always on (when plugged in)
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /change monitor-timeout-ac 0

# 6) remote access (skipped if already there; winget may not work over SSH -> install by hand)
$Remote = @{ 'tailscale.tailscale' = "$env:ProgramFiles\Tailscale\tailscale.exe"; 'RustDesk.RustDesk' = "$env:ProgramFiles\RustDesk\rustdesk.exe" }
foreach ($id in $Remote.Keys) {
  if (-not (Test-Path $Remote[$id])) {
    cmd /c "winget install -e --id $id --silent --accept-source-agreements --accept-package-agreements 2>&1"
    if ($LASTEXITCODE -ne 0) { Write-Warning "$id could not be installed: install it from its website" }
  }
}

Write-Host ''
Write-Host 'Done. Passengers POS runs on http://localhost:8000'
Write-Host 'First time only:'
Write-Host "  1. Fill in $App\.env (notepad .env): backup password, USB folder (for example E:\passengers), mail"
Write-Host '  2. Printer: ERP > Settings > Receipt printer: USB, path \\localhost\XP80 > Print test page'
Write-Host '  3. Restart the computer: the POS opens full screen; create the admin there'
Write-Host '  4. Tailscale: open it from the Start menu and log in (same account as the other cafe computers)'
Write-Host '  5. RustDesk: note the ID, set a permanent password (Settings > Security)'
