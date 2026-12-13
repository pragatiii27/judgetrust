# Starts JudgeTrust in production mode: one window, one port (8000), no dev server.
# The backend serves the built frontend. Builds it first if there's no build yet or the code changed.
#   powershell -ExecutionPolicy Bypass -File scripts\start.ps1              build if needed, start, open the browser
#   powershell -ExecutionPolicy Bypass -File scripts\start.ps1 -Rebuild     always rebuild the frontend first
#   powershell -ExecutionPolicy Bypass -File scripts\start.ps1 -Port 8080 -NoBrowser
#   -PublicUrl https://x.ts.net   also accept that public address (used by share.ps1)
param([switch]$Rebuild, [switch]$NoBrowser, [int]$Port = 8000, [string]$PublicUrl = "")
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$py = "$root\backend\.venv\Scripts\python.exe"
$url = "http://localhost:$Port"

if (-not (Test-Path $py) -or -not (Test-Path "$root\frontend\node_modules")) {
  Write-Host "ERROR JudgeTrust isn't set up yet. Run first:  powershell -ExecutionPolicy Bypass -File scripts\setup.ps1" -ForegroundColor Red
  exit 1
}

# Rebuild when asked, when there's no build, or when any source file is newer than the build.
$index = "$root\frontend\dist\index.html"
$stale = $Rebuild -or -not (Test-Path $index)
if (-not $stale) {
  $built = (Get-Item $index).LastWriteTime
  $stale = [bool](Get-ChildItem "$root\frontend\src", "$root\frontend\index.html", "$root\frontend\public" -Recurse -File |
    Where-Object { $_.LastWriteTime -gt $built } | Select-Object -First 1)
}
if ($stale) {
  Write-Host "Building the frontend (about a minute)..." -ForegroundColor Cyan
  Push-Location "$root\frontend"
  try { npm run build; if ($LASTEXITCODE -ne 0) { throw "The frontend build failed. See the errors above." } }
  finally { Pop-Location }
}

$c = New-Object Net.Sockets.TcpClient
try { $c.Connect("127.0.0.1", $Port); $busy = $true } catch { $busy = $false } finally { $c.Close() }
if ($busy) { Write-Host "ERROR Port $Port is in use. Stop the other program (or the dev servers), or use -Port." -ForegroundColor Red; exit 1 }

try { Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/version" -TimeoutSec 3 | Out-Null }
catch { Write-Host "NOTE  Ollama isn't running. Start the Ollama app before testing models." -ForegroundColor Yellow }

$env:JT_ENVIRONMENT = "production"
$origins = @("$url", "http://127.0.0.1:$Port")
if ($PublicUrl) {
  # Reachable from the internet: secure cookies, and nobody new can sign up (add people with create-user).
  $origins += $PublicUrl.TrimEnd("/")
  $env:JT_COOKIE_SECURE = "true"
  if (-not $env:JT_SIGNUP_MODE) { $env:JT_SIGNUP_MODE = "first_only" }
}
$env:JT_CORS_ORIGINS = "[" + (($origins | ForEach-Object { "`"$_`"" }) -join ",") + "]"
Write-Host "JudgeTrust is at $url  (Ctrl+C to stop)" -ForegroundColor Cyan
if (-not $NoBrowser) {
  Start-Job -ScriptBlock { param($u) Start-Sleep 3; Start-Process $u } -ArgumentList $url | Out-Null
}
Set-Location -LiteralPath "$root\backend"
& $py -m uvicorn app.main:app --host 127.0.0.1 --port $Port --workers 1
