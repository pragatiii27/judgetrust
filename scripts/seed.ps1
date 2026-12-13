# Fills JudgeTrust with real example data: small evaluations, a security test, a model comparison,
# an adaptive study and a bias test, all run with your own Ollama models, plus two real garak reports.
# Nothing is made up; every result is a real model call. Human labels are left for you.
#
#   powershell -ExecutionPolicy Bypass -File scripts\seed.ps1                 demo account, 5 cases per run
#   powershell -ExecutionPolicy Bypass -File scripts\seed.ps1 --cases 10      bigger runs
#   powershell -ExecutionPolicy Bypass -File scripts\seed.ps1 --email you@example.com   into your own account
#
# Start JudgeTrust (scripts\dev.ps1) and Ollama first. Other options: --help
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$py = "$root\backend\.venv\Scripts\python.exe"
if (-not (Test-Path $py)) {
  Write-Host "ERROR JudgeTrust isn't set up yet. Run first:  powershell -ExecutionPolicy Bypass -File scripts\setup.ps1" -ForegroundColor Red
  exit 1
}
Push-Location "$root\backend"
try { & $py -m app.demo @args; $code = $LASTEXITCODE } finally { Pop-Location }
exit $code
