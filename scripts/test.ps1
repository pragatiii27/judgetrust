# Runs every automated check. Stops at the first failure.
#   .\scripts\test.ps1            all checks, including the Playwright browser tests
#   .\scripts\test.ps1 -SkipE2E   everything except the browser tests (faster)
# First time only, for the browser tests:  cd frontend; npx playwright install chromium
param([switch]$SkipE2E)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$py = "$root\backend\.venv\Scripts\python.exe"

function Step($name, [scriptblock]$cmd) {
  Write-Host "`n== $name" -ForegroundColor Cyan
  & $cmd
  if ($LASTEXITCODE) { Write-Host "FAILED: $name" -ForegroundColor Red; Pop-Location; exit 1 }
}

Push-Location "$root\backend"
Step "ruff lint" { & $py -m ruff check . }
Step "ruff format" { & $py -m ruff format --check . }
Step "pytest" { & $py -m pytest -q }
# Models and migrations must match: build a throwaway database and ask Alembic for differences.
$tmp = Join-Path $env:TEMP "jt-alembic-check-$PID.db"
$env:JT_DATABASE_URL = "sqlite:///" + $tmp.Replace("\", "/")
Step "migrations up to date" { & $py -m alembic upgrade head; if (-not $LASTEXITCODE) { & $py -m alembic check } }
Remove-Item Env:JT_DATABASE_URL
Remove-Item "$tmp*" -ErrorAction SilentlyContinue
Pop-Location

Push-Location "$root\frontend"
Step "typecheck" { npm run typecheck }
Step "unit tests" { npm test }
Step "production build" { npm run build }
if (-not $SkipE2E) {
  # Starts its own backend (port 8001), Ollama test double (11435) and frontend (5174).
  Step "browser tests" { npx playwright test }
}
Pop-Location
Write-Host "`nAll checks passed." -ForegroundColor Green
