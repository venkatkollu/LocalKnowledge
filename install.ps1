# Local KnowledgeOS installer for Windows (PowerShell 5+ or PowerShell 7+).
#
# Creates .venv, installs backend dependencies, builds the Rust compute core
# when Cargo is available, builds the React UI, and creates a launcher at
# %USERPROFILE%\bin\localrag.cmd plus a Start Menu shortcut.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File .\install.ps1
#   powershell -ExecutionPolicy Bypass -File .\install.ps1 -NoRust
param(
    [switch]$NoRust,
    [switch]$NoFrontendBuild
)

$ErrorActionPreference = "Stop"
# Keep the virtual environment self-contained even if a global PYTHONPATH is set.
Remove-Item Env:PYTHONPATH -ErrorAction SilentlyContinue
Remove-Item Env:PYTHONHOME -ErrorAction SilentlyContinue
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

function Require-Command([string]$Name, [string]$Hint) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "$Name was not found. $Hint"
    }
}

Require-Command "python" "Install Python 3.11 or newer from https://www.python.org/downloads/ and enable 'Add python.exe to PATH'."
$pyVersion = & python -c "import sys; raise SystemExit(0 if sys.version_info >= (3, 11) else 1)"
if ($LASTEXITCODE -ne 0) { throw "Python 3.11 or newer is required." }

Write-Host "[1/5] Creating virtual environment"
$VenvPython = Join-Path $Root ".venv\Scripts\python.exe"
if (-not (Test-Path $VenvPython)) {
    if (Test-Path (Join-Path $Root ".venv")) { Remove-Item -Recurse -Force (Join-Path $Root ".venv") }
    & python -m venv (Join-Path $Root ".venv")
}
& $VenvPython -m pip install --upgrade pip | Out-Null

Write-Host "[2/5] Installing Python dependencies"
& $VenvPython -m pip install -r backend\requirements.txt
if ($LASTEXITCODE -ne 0) { throw "Dependency installation failed." }

Write-Host "[3/5] Building Rust compute core"
if (-not $NoRust -and (Get-Command "cargo" -ErrorAction SilentlyContinue)) {
    try {
        & $VenvPython -m pip install --quiet maturin
        New-Item -ItemType Directory -Force -Path (Join-Path $Root "dist\rust") | Out-Null
        Get-ChildItem (Join-Path $Root "dist\rust") -Filter "localrag_core-*.whl" -ErrorAction SilentlyContinue | Remove-Item -Force
        & $VenvPython -m maturin build --release -m rust\localrag-core\Cargo.toml --out dist\rust
        if ($LASTEXITCODE -ne 0) { throw "maturin build exited with $LASTEXITCODE" }
        $wheel = Get-ChildItem (Join-Path $Root "dist\rust") -Filter "localrag_core-*.whl" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        & $VenvPython -m pip install --force-reinstall --no-deps $wheel.FullName
        if ($LASTEXITCODE -ne 0) { throw "wheel install exited with $LASTEXITCODE" }
        & $VenvPython -c "import localrag_core; print('Rust core:', localrag_core.__version__)"
    }
    catch {
        Write-Host "WARNING: Rust core build failed ($($_.Exception.Message)); continuing with the NumPy fallback."
    }
}
elseif ($NoRust) {
    Write-Host "Skipped (-NoRust). Using the NumPy fallback."
}
else {
    Write-Host "Cargo not found: skipping the Rust core. Install Rust from https://rustup.rs to enable it; the NumPy fallback works without it."
}

Write-Host "[4/5] Building the web UI"
$distIndex = Join-Path $Root "frontend\dist\index.html"
if (-not $NoFrontendBuild) {
    if (Get-Command "npm" -ErrorAction SilentlyContinue) {
        Push-Location (Join-Path $Root "frontend")
        try {
            if (Test-Path "package-lock.json") { npm ci --no-audit --no-fund } else { npm install --no-audit --no-fund }
            if ($LASTEXITCODE -ne 0) { throw "npm install failed." }
            npm run build
            if ($LASTEXITCODE -ne 0) { throw "UI build failed." }
        }
        finally { Pop-Location }
    }
    elseif (Test-Path $distIndex) {
        Write-Host "npm not found: using the existing frontend\dist build."
    }
    else {
        throw "npm is required to build the UI. Install Node.js 20 or newer from https://nodejs.org/."
    }
}
elseif (-not (Test-Path $distIndex)) {
    throw "frontend\dist is missing. Re-run without -NoFrontendBuild."
}

Write-Host "[5/5] Creating launcher and Start Menu shortcut"
$launcherDir = Join-Path $env:USERPROFILE "bin"
New-Item -ItemType Directory -Force -Path $launcherDir | Out-Null
$launcherPath = Join-Path $launcherDir "localrag.cmd"
$launcher = @"
@echo off
cd /d "$Root"
set PYTHONPATH=
set PYTHONHOME=
if "%KNOWLEDGEOS_DATA_DIR%"=="" set KNOWLEDGEOS_DATA_DIR=$Root\data
if "%KNOWLEDGEOS_PORT%"=="" set KNOWLEDGEOS_PORT=8000
"$VenvPython" -m uvicorn backend.main:app --app-dir "$Root" --host 127.0.0.1 --port %KNOWLEDGEOS_PORT%
"@
Set-Content -Path $launcherPath -Value $launcher -Encoding ASCII

try {
    $startMenu = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs"
    New-Item -ItemType Directory -Force -Path $startMenu | Out-Null
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut((Join-Path $startMenu "Local KnowledgeOS.lnk"))
    $shortcut.TargetPath = $launcherPath
    $shortcut.WorkingDirectory = $Root
    $shortcut.Description = "Local KnowledgeOS"
    $shortcut.Save()
}
catch {
    Write-Host "Could not create the Start Menu shortcut: $($_.Exception.Message)"
}

Write-Host ""
Write-Host "Installed. Start with: localrag   (or the Start Menu shortcut)"
Write-Host "Then open http://127.0.0.1:8000"
Write-Host "Optional: install Ollama from https://ollama.com and run 'ollama pull nomic-embed-text' for local embeddings."
Write-Host "OCR: RapidOCR (PP-OCRv6 small) is installed with the Python dependencies and needs no extra binary."
