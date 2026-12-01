# Starts PrintFlow for testing in Excel:
#   1. installs add-in dependencies (first run only)
#   2. makes sure the localhost HTTPS certificate is trusted
#   3. starts the C# service (http://localhost:5280) and the add-in dev server (https://localhost:3000)
#   4. opens Excel with the add-in sideloaded
# Press Enter in this window to stop everything.

param(
    # Start the services only; don't open Excel (useful for browser testing).
    [switch]$NoExcel
)

$ErrorActionPreference = "Stop"
$root   = $PSScriptRoot
$addin  = Join-Path $root "addin"
$server = Join-Path $root "server\PrintFlow.Server"
$logs   = Join-Path $root ".logs"
New-Item -ItemType Directory -Force $logs | Out-Null

function Step($msg) { Write-Host "`n> $msg" -ForegroundColor Cyan }
function Fail($msg) { Write-Host "`n$msg" -ForegroundColor Red; Read-Host "Press Enter to close"; exit 1 }

function Wait-Url($url, $seconds, $name, $log) {
    $deadline = (Get-Date).AddSeconds($seconds)
    while ((Get-Date) -lt $deadline) {
        try {
            Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 3 | Out-Null
            return
        } catch { Start-Sleep -Milliseconds 700 }
    }
    Fail "$name didn't start within $seconds s. See $log"
}

function Test-Url($url) {
    try { Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 2 | Out-Null; return $true } catch { return $false }
}

# ---- prerequisites --------------------------------------------------------------
Step "Checking prerequisites"
if (-not (Get-Command node -ErrorAction SilentlyContinue))   { Fail "Node.js is not installed (https://nodejs.org)." }
if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) { Fail ".NET SDK is not installed (https://dot.net)." }
if (-not ((dotnet --list-sdks) -match '^(8|9|10)\.')) { Fail ".NET 8 SDK or newer is required." }

Push-Location $addin
try {
    if (-not (Test-Path "node_modules")) {
        Step "Installing add-in dependencies (first run)"
        npm install
        if ($LASTEXITCODE) { Fail "npm install failed." }
    }

    Step "Checking the localhost HTTPS certificate"
    npx office-addin-dev-certs verify *> $null
    if ($LASTEXITCODE) {
        Write-Host "  Installing a trusted localhost certificate. Windows will ask you to confirm." -ForegroundColor Yellow
        npx office-addin-dev-certs install
        if ($LASTEXITCODE) { Fail "Certificate install failed." }
    }
} finally { Pop-Location }

# ---- services -------------------------------------------------------------------
$procs = @()

# Always restart the service: a copy left running from an earlier session would
# keep serving old code, and `dotnet run` rebuilds before starting.
$old = Get-Process PrintFlow.Server -ErrorAction SilentlyContinue
if ($old) {
    Step "Stopping the PrintFlow service from an earlier session"
    $old | Stop-Process -Force
    Start-Sleep -Milliseconds 500
}
Step "Building and starting PrintFlow service (C#)"
$procs += Start-Process dotnet -ArgumentList "run --project `"$server`"" -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput "$logs\server.log" -RedirectStandardError "$logs\server.err.log"
Wait-Url "http://localhost:5280/api/health" 180 "PrintFlow service" "$logs\server.log"
Write-Host "  http://localhost:5280 ready" -ForegroundColor Green

if (Test-Url "https://localhost:3000") {
    Step "Add-in dev server already running on :3000"
} else {
    Step "Starting add-in dev server (Vite)"
    $procs += Start-Process npm.cmd -ArgumentList "run dev" -WorkingDirectory $addin -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput "$logs\addin.log" -RedirectStandardError "$logs\addin.err.log"
    Wait-Url "https://localhost:3000" 60 "Add-in dev server" "$logs\addin.log"
}
Write-Host "  https://localhost:3000 ready" -ForegroundColor Green

# ---- Excel ------------------------------------------------------------------------
if (-not $NoExcel) {
    Step "Opening Excel with PrintFlow sideloaded"
    Push-Location $addin
    try {
        # Office caches add-in manifests and ribbon icons; clear it so label/icon changes show.
        if (Get-Process EXCEL -ErrorAction SilentlyContinue) {
            Write-Host "  Excel is open, so cached ribbon icons/labels may be stale until you close Excel and run this again." -ForegroundColor Yellow
        } else {
            # Microsoft's documented cache location; Office rebuilds it on next start.
            $wef = Join-Path $env:LOCALAPPDATA "Microsoft\Office\16.0\Wef"
            if (Test-Path $wef) { Get-ChildItem $wef -Force | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }
        }
        npx office-addin-debugging start manifest.xml desktop --app excel --no-debug --dev-server-port 3000
        if ($LASTEXITCODE) { Write-Host "  Sideloading failed. See the message above." -ForegroundColor Yellow }
    } finally { Pop-Location }
}

Write-Host "`nPrintFlow is running. In Excel: Home tab > PrintFlow > Label Designer." -ForegroundColor Green
Write-Host "Logs: $logs"
Read-Host "`nPress Enter to stop PrintFlow"

# ---- shutdown ---------------------------------------------------------------------
Step "Stopping"
Push-Location $addin
try { npx office-addin-debugging stop manifest.xml *> $null } catch { } finally { Pop-Location }
foreach ($p in $procs) {
    if (-not $p.HasExited) { taskkill /PID $p.Id /T /F *> $null }
}
Write-Host "Stopped." -ForegroundColor Green
