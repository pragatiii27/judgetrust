# Puts your running JudgeTrust on the internet with a permanent https link, for free, using Tailscale Funnel.
# Your models stay on this PC; the link works while this window is open and the PC is on.
#
# Once:  install Tailscale from https://tailscale.com/download and sign in (free).
# Then:  powershell -ExecutionPolicy Bypass -File scripts\share.ps1
#
# Safety: sign-up is closed while shared (only existing accounts can log in). Add a friend with:
#   cd backend; .\.venv\Scripts\python.exe -m app.cli create-user friend@example.com --name "Friend"
param([int]$Port = 8000)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

$ts = (Get-Command tailscale -ErrorAction SilentlyContinue).Source
if (-not $ts -and (Test-Path "$env:ProgramFiles\Tailscale\tailscale.exe")) { $ts = "$env:ProgramFiles\Tailscale\tailscale.exe" }
if (-not $ts) {
  Write-Host "ERROR Tailscale isn't installed. Get it from https://tailscale.com/download, sign in, then run this again." -ForegroundColor Red
  exit 1
}
$status = & $ts status --json 2>$null | ConvertFrom-Json
if (-not $status -or $status.BackendState -ne "Running") {
  Write-Host "ERROR Tailscale isn't signed in. Open the Tailscale app and log in, then run this again." -ForegroundColor Red
  exit 1
}
$name = $status.Self.DNSName.TrimEnd(".")
$public = "https://$name"

Write-Host "Turning on Tailscale Funnel for $public ..." -ForegroundColor Cyan
& $ts funnel --bg $Port
if ($LASTEXITCODE -ne 0) {
  Write-Host "ERROR Funnel didn't start. The first time, Tailscale opens a page asking you to allow Funnel; approve it, then run this again." -ForegroundColor Red
  exit 1
}
Write-Host ""
Write-Host "  Your public link:  $public" -ForegroundColor Green
Write-Host "  (It can take a few minutes to work the very first time while the address is set up.)"
Write-Host ""
try {
  & "$PSScriptRoot\start.ps1" -Port $Port -PublicUrl $public -NoBrowser
} finally {
  Write-Host "Stopping the public link..." -ForegroundColor Cyan
  & $ts funnel reset 2>$null | Out-Null
}
