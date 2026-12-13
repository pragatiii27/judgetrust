# Fills YOUR JudgeTrust account with real example data: an evaluation, a security test, a model
# comparison, an adaptive study and a bias test on your own Ollama models, plus two real garak reports.
# Every result is a real model call. No password needed: this is a local admin command.
#
#   powershell -ExecutionPolicy Bypass -File scripts\seed-my-account.ps1                      the only account
#   powershell -ExecutionPolicy Bypass -File scripts\seed-my-account.ps1 you@example.com      a specific account
#   powershell -ExecutionPolicy Bypass -File scripts\seed-my-account.ps1 --cases 10           bigger runs
#
# Start JudgeTrust (scripts\dev.ps1) and Ollama first. Or just press "Add example data" on the Overview.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$py = "$root\backend\.venv\Scripts\python.exe"
if (-not (Test-Path $py)) {
  Write-Host "ERROR JudgeTrust isn't set up yet. Run first:  powershell -ExecutionPolicy Bypass -File scripts\setup.ps1" -ForegroundColor Red
  exit 1
}
Push-Location "$root\backend"
try { & $py -m app.cli seed @args; $code = $LASTEXITCODE } finally { Pop-Location }
exit $code
