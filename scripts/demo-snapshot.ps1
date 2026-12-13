# Records your real JudgeTrust results for the public demo website (docs\DEMO-SITE.md).
#   powershell -ExecutionPolicy Bypass -File scripts\demo-snapshot.ps1              (one account on this PC)
#   powershell -ExecutionPolicy Bypass -File scripts\demo-snapshot.ps1 you@example.com
# Then test it:  cd frontend; npm run build:demo; npx vite preview --mode demo
param([string]$Email = "")
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$py = "$root\backend\.venv\Scripts\python.exe"
if (-not (Test-Path $py)) { Write-Host "ERROR Run scripts\setup.ps1 first." -ForegroundColor Red; exit 1 }
Push-Location "$root\backend"
try {
  $args2 = @("-m", "app.cli", "snapshot")
  if ($Email) { $args2 += $Email }
  $args2 += @("--out", "$root\frontend\public\demo")
  & $py @args2
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally { Pop-Location }
Write-Host ""
Write-Host "Next: commit frontend\public\demo and push. Vercel rebuilds the demo site by itself." -ForegroundColor Cyan
