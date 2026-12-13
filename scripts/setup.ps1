# JudgeTrust one-time setup (Windows PowerShell). Safe to run again: it only adds what's missing.
#   powershell -ExecutionPolicy Bypass -File scripts\setup.ps1            normal setup
#   powershell -ExecutionPolicy Bypass -File scripts\setup.ps1 -WithE2E   also install the test browser
param([switch]$WithE2E)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

function Fail($msg) { Write-Host "ERROR $msg" -ForegroundColor Red; exit 1 }
function Ok($msg) { Write-Host "OK    $msg" -ForegroundColor Green }
function Note($msg) { Write-Host "NOTE  $msg" -ForegroundColor Yellow }
# True if a command runs and exits 0. Its output is hidden; in PowerShell 5.1 hiding stderr can throw,
# so errors are switched off while probing.
function Works([scriptblock]$cmd) {
  $old = $ErrorActionPreference; $ErrorActionPreference = "Continue"
  try { & $cmd *> $null; return (-not $LASTEXITCODE) } catch { return $false } finally { $ErrorActionPreference = $old }
}
# Native commands don't throw in PowerShell 5.1, so check their exit code ourselves.
function Run($what, [scriptblock]$cmd) {
  & $cmd
  if ($LASTEXITCODE) { Fail "$what failed (exit code $LASTEXITCODE). Scroll up for the reason." }
}

# --- Python 3.11 to 3.13 (3.12 preferred) ---
$python = $null; $pyArgs = @()
if (Get-Command py -ErrorAction SilentlyContinue) {
  foreach ($v in "3.12", "3.11", "3.13") {
    if (Works { py "-$v" -c "pass" }) { $python = "py"; $pyArgs = @("-$v"); break }
  }
}
if (-not $python -and (Get-Command python -ErrorAction SilentlyContinue)) { $python = "python" }
if (-not $python) { Fail "Python not found. Install Python 3.12 from https://www.python.org/downloads/ (tick 'Add to PATH')." }
$ver = (& $python @pyArgs -c "import sys; print('%d.%d' % sys.version_info[:2])").Trim()
if ([version]$ver -lt [version]"3.11") { Fail "Python $ver found; 3.11 or newer is required." }
if ([version]$ver -gt [version]"3.13") { Note "Python $ver is newer than tested (3.11-3.13). If installing fails, install Python 3.12." }
Ok "Python $ver"

# --- Node 20+ ---
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail "Node.js not found. Install Node 20 LTS or newer from https://nodejs.org/." }
$node = (node --version).Trim().TrimStart("v")
if ([version]$node -lt [version]"20.0") { Fail "Node $node found; 20 or newer is required." }
Ok "Node $node"

# --- Backend ---
Push-Location "$root\backend"
try {
  $venvPy = ".\.venv\Scripts\python.exe"
  if (Test-Path $venvPy) {
    # A venv made by a Python that has since been removed or upgraded can't be used.
    if (-not (Works { & $venvPy -c "pass" })) {
      Note "The existing backend\.venv is broken (its Python is gone). Making a new one."
      Remove-Item -Recurse -Force .venv
    }
  }
  if (-not (Test-Path $venvPy)) { Run "Creating the Python environment" { & $python @pyArgs -m venv .venv } }
  Run "Updating pip" { & $venvPy -m pip install --quiet --upgrade pip }
  Run "Installing backend packages" { & $venvPy -m pip install --quiet -e ".[dev]" }
  if (-not (Test-Path ".env")) { Copy-Item ".env.example" ".env"; Ok "Created backend\.env (all settings commented out = defaults)" }
  Run "Setting up the database" { & $venvPy -m app.cli migrate }
} finally { Pop-Location }
Ok "Backend installed, database up to date"

# --- Frontend ---
Push-Location "$root\frontend"
try {
  Run "Installing frontend packages" { npm install --no-fund --no-audit }
  if ($WithE2E) { Run "Installing the test browser" { npx playwright install chromium } }
} finally { Pop-Location }
Ok "Frontend installed"
if ($WithE2E) { Ok "Test browser installed" }

# --- Ollama (checked, never installed or downloaded automatically) ---
try {
  $v = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/version" -TimeoutSec 5
  $tags = Invoke-RestMethod -Uri "http://127.0.0.1:11434/api/tags" -TimeoutSec 5
  $n = @($tags.models).Count
  Ok "Ollama $($v.version) is running with $n model(s) installed"
  if ($n -eq 0) { Note "No models yet. A small one to start with:  ollama pull qwen2.5:1.5b" }
} catch {
  Note "Ollama isn't running. Install it from https://ollama.com/download and start it, then e.g.:  ollama pull qwen2.5:1.5b"
}

Write-Host "`nSetup done. Start JudgeTrust with:  powershell -ExecutionPolicy Bypass -File scripts\dev.ps1" -ForegroundColor Cyan
