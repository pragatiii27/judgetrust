# Starts JudgeTrust: the backend (port 8000) and the frontend (port 5173), each in its own window.
#   powershell -ExecutionPolicy Bypass -File scripts\dev.ps1               start and open the browser
#   powershell -ExecutionPolicy Bypass -File scripts\dev.ps1 -NoBrowser    start only
# Stop it by closing the two windows (or Ctrl+C in each).
param([switch]$NoBrowser)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$url = "http://localhost:5173"

function Note($msg) { Write-Host "NOTE  $msg" -ForegroundColor Yellow }
function PortBusy($port) {
  $c = New-Object Net.Sockets.TcpClient
  try { $c.Connect("127.0.0.1", $port); return $true } catch { return $false } finally { $c.Close() }
}
function Up($u) {
  try { Invoke-WebRequest -Uri $u -UseBasicParsing -TimeoutSec 2 | Out-Null; return $true } catch { return $false }
}

if (-not (Test-Path "$root\backend\.venv\Scripts\python.exe") -or -not (Test-Path "$root\frontend\node_modules")) {
  Write-Host "ERROR JudgeTrust isn't set up yet. Run first:  powershell -ExecutionPolicy Bypass -File scripts\setup.ps1" -ForegroundColor Red
  exit 1
}

# Each window gets a title so you can tell them apart in the taskbar.
if (PortBusy 8000) {
  if (Up "http://127.0.0.1:8000/api/health") { Note "The backend is already running (port 8000)." }
  else { Write-Host "ERROR Port 8000 is used by another program. Close it, then try again." -ForegroundColor Red; exit 1 }
} else {
  Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle = 'JudgeTrust backend'; Set-Location -LiteralPath '$root\backend'; .\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000 --reload"
}
if (PortBusy 5173) {
  if (Up $url) { Note "The frontend is already running (port 5173)." }
  else { Write-Host "ERROR Port 5173 is used by another program. Close it, then try again." -ForegroundColor Red; exit 1 }
} else {
  Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$Host.UI.RawUI.WindowTitle = 'JudgeTrust frontend'; Set-Location -LiteralPath '$root\frontend'; npm run dev"
}

# Wait until both answer instead of guessing a delay (the first start can take a while).
Write-Host "Starting" -NoNewline
$deadline = (Get-Date).AddSeconds(90)
while ((Get-Date) -lt $deadline -and -not ((Up "http://127.0.0.1:8000/api/health") -and (Up $url))) {
  Write-Host "." -NoNewline; Start-Sleep -Seconds 1
}
Write-Host ""
if (-not (Up "http://127.0.0.1:8000/api/health")) { Note "The backend hasn't answered yet. Check the 'JudgeTrust backend' window for errors." }

try { Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/version" -TimeoutSec 3 | Out-Null }
catch { Note "Ollama isn't running. Start the Ollama app (or run 'ollama serve') before testing models." }

Write-Host "JudgeTrust is at $url" -ForegroundColor Cyan
if (-not $NoBrowser) { Start-Process $url }
