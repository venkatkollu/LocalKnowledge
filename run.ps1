# Local KnowledgeOS launcher for Windows.
#
#   .\run.ps1              start the app (built UI + API on one port) and open the browser
#   .\run.ps1 --no-open    start without opening the browser
#   .\run.ps1 status       show whether the app is running
#   .\run.ps1 stop         stop the app
#
# Run install.ps1 once before the first start. The app serves frontend\dist
# and the API from http://127.0.0.1:8000 (or KNOWLEDGEOS_PORT).
$ErrorActionPreference = "Stop"

$Action = "start"
$NoOpen = $false
foreach ($a in $args) {
    switch -Regex ($a) {
        '^stop$' { $Action = "stop" }
        '^status$' { $Action = "status" }
        '^--no-open$' { $NoOpen = $true }
        '^(-h|--help|help)$' {
            Get-Content $MyInvocation.MyCommand.Path | Select-Object -First 10 | ForEach-Object { $_ -replace '^# ?', '' }
            exit 0
        }
        default {
            Write-Host "Unknown option: $a" -ForegroundColor Red
            exit 2
        }
    }
}

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

# Keep the virtual environment self-contained even if a global PYTHONPATH is set.
$env:PYTHONPATH = $null
$env:PYTHONHOME = $null
if (-not $env:KNOWLEDGEOS_DATA_DIR) { $env:KNOWLEDGEOS_DATA_DIR = Join-Path $Root "data" }
if (-not $env:KNOWLEDGEOS_PORT) { $env:KNOWLEDGEOS_PORT = "8000" }
$BindHost = "127.0.0.1"
if ($env:KNOWLEDGEOS_HOST) { $BindHost = $env:KNOWLEDGEOS_HOST }
$Port = $env:KNOWLEDGEOS_PORT
$BaseUrl = "http://${BindHost}:${Port}"

$StateDir = $env:KNOWLEDGEOS_DATA_DIR
New-Item -ItemType Directory -Force -Path $StateDir | Out-Null
$PidFile = Join-Path $StateDir ".localrag.pid"
$LogFile = Join-Path $StateDir "localrag.log"
$ErrFile = Join-Path $StateDir "localrag.err.log"

function Test-Backend {
    try {
        $resp = Invoke-RestMethod -Uri "$BaseUrl/api/health" -TimeoutSec 1 -ErrorAction Stop
        return ($resp.ok -eq $true)
    }
    catch { return $false }
}

function Test-PortInUse([int]$PortNumber) {
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $wait = $client.BeginConnect("127.0.0.1", $PortNumber, $null, $null)
        if ($wait.AsyncWaitHandle.WaitOne(300, $false)) {
            $client.EndConnect($wait)
            return $true
        }
        return $false
    }
    catch { return $false }
    finally { $client.Close() }
}

function Get-PythonExe {
    foreach ($candidate in @((Join-Path $Root ".venv\Scripts\python.exe"), "python", "python3")) {
        $cmd = Get-Command $candidate -ErrorAction SilentlyContinue
        if (-not $cmd) { continue }
        & $cmd.Source -c "import uvicorn, fastapi" 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { return $cmd.Source }
    }
    return $null
}

function Stop-App {
    $stopped = $false
    if (Test-Path $PidFile) {
        $pidText = Get-Content $PidFile -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($pidText) {
            try {
                $procId = [int]$pidText.Trim()
                $null = Get-Process -Id $procId -ErrorAction Stop
                Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
                $stopped = $true
            }
            catch { }
        }
        Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
    }
    if ($stopped) { Write-Host "Stopped Local KnowledgeOS." -ForegroundColor Green }
    else { Write-Host "Local KnowledgeOS is not running from this script." }
}

if ($Action -eq "status") {
    if (Test-Backend) {
        Write-Host "Backend: running at $BaseUrl" -ForegroundColor Green
        Write-Host "Mode: built UI is served by the backend"
    }
    else {
        Write-Host "Backend: stopped"
    }
    Write-Host "Log: $LogFile"
    if (Test-Backend) { exit 0 } else { exit 1 }
}

if ($Action -eq "stop") {
    Stop-App
    exit 0
}

Write-Host "Local KnowledgeOS" -ForegroundColor Cyan

# Already running? Just open it. This makes repeated clicks harmless.
if (Test-Backend) {
    Write-Host "Already running at $BaseUrl" -ForegroundColor Green
    if (-not $NoOpen) { Start-Process $BaseUrl }
    exit 0
}

# Never mistake another program on the port for this app.
if (Test-PortInUse ([int]$Port)) {
    Write-Host "Port $Port is used by another program. Stop it first, or set KNOWLEDGEOS_PORT." -ForegroundColor Red
    exit 1
}

if (-not (Test-Path (Join-Path $Root "frontend\dist\index.html"))) {
    Write-Host "frontend\dist is missing. Run install.ps1 once first." -ForegroundColor Red
    exit 1
}

$PythonExe = Get-PythonExe
if (-not $PythonExe) {
    Write-Host "No Python with FastAPI and uvicorn found. Run install.ps1 once." -ForegroundColor Red
    exit 1
}

Write-Host "Starting backend on port $Port..."
try {
    $proc = Start-Process -FilePath $PythonExe `
        -ArgumentList @("-m", "uvicorn", "backend.main:app", "--app-dir", $Root, "--host", $BindHost, "--port", $Port) `
        -WorkingDirectory $Root -WindowStyle Hidden `
        -RedirectStandardOutput $LogFile -RedirectStandardError $ErrFile -PassThru
}
catch {
    Write-Host "The backend could not start: $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
Set-Content -Path $PidFile -Value $proc.Id -Encoding ASCII

$ready = $false
for ($i = 0; $i -lt 60; $i++) {
    if (Test-Backend) { $ready = $true; break }
    if ($proc.HasExited) { break }
    Start-Sleep -Milliseconds 500
}
if (-not $ready) {
    Write-Host "The backend did not start. Last log lines:" -ForegroundColor Red
    Get-Content $ErrFile -Tail 20 -ErrorAction SilentlyContinue
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
    exit 1
}

Write-Host ""
Write-Host "Local KnowledgeOS is running:" -ForegroundColor Green
Write-Host "  Frontend: $BaseUrl"
Write-Host "  Backend:  $BaseUrl"
Write-Host "  Log:      $LogFile"
Write-Host "Stop with: .\run.ps1 stop"
if (-not $NoOpen) { Start-Process $BaseUrl }
