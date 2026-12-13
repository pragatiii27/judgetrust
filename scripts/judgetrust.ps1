# Runs the judgetrust CI tool with the backend's Python. Example:
#   $env:JUDGETRUST_TOKEN = "jt_..."
#   .\scripts\judgetrust.ps1 eval cli\examples\qa-gate.json
$root = Split-Path -Parent $PSScriptRoot
$py = Join-Path $root "backend\.venv\Scripts\python.exe"
if (-not (Test-Path $py)) { $py = "python" }
& $py (Join-Path $root "cli\judgetrust.py") @args
exit $LASTEXITCODE
