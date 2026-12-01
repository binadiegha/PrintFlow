# Builds installer\output\PrintFlowSetup-<version>.exe
#
#   powershell -ExecutionPolicy Bypass -File installer\build.ps1 [-Version 1.0.1]
#
# Needs Node, the .NET 8 SDK and Inno Setup 6 (https://jrsoftware.org/isinfo.php).

param([string]$Version = "1.0.0")

$ErrorActionPreference = "Stop"
$root      = Split-Path $PSScriptRoot
$build     = Join-Path $PSScriptRoot "build"
$app       = Join-Path $build "app"
$port      = 5281
$addinId   = "2bd8ba71-e941-4ae0-97fa-1d031ddec065"   # differs from the dev manifest so both can be installed

function Step($msg) { Write-Host "`n> $msg" -ForegroundColor Cyan }

$iscc = @("$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe", "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe") |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { throw "Inno Setup 6 not found. Install it from https://jrsoftware.org/isinfo.php" }

Remove-Item $build -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory $app | Out-Null

Step "Building the add-in UI"
Push-Location (Join-Path $root "addin")
try {
    if (-not (Test-Path node_modules)) { npm install; if ($LASTEXITCODE) { throw "npm install failed" } }
    npm run build
    if ($LASTEXITCODE) { throw "Add-in build failed" }
} finally { Pop-Location }

Copy-Item (Join-Path $PSScriptRoot "printflow.ico") $build

Step "Publishing the service (self-contained, win-x64)"
dotnet publish (Join-Path $root "server\PrintFlow.Server") -c Release -r win-x64 --self-contained true `
    -p:OutputType=WinExe -p:ApplicationIcon="$build\printflow.ico" -p:Version=$Version -o $app --nologo
if ($LASTEXITCODE) { throw "dotnet publish failed" }

Step "Publishing the tray app"
# Same folder and runtime as the service; it shows the status of PrintFlow.Server.exe and starts/stops it.
dotnet publish (Join-Path $root "server\PrintFlow.Tray") -c Release -r win-x64 --self-contained true `
    -p:Version=$Version -o $app --nologo
if ($LASTEXITCODE) { throw "dotnet publish (tray) failed" }
Remove-Item (Join-Path $app "*.pdb") -ErrorAction SilentlyContinue

Step "Writing the add-in manifest for https://localhost:$port"
$manifest = Get-Content (Join-Path $root "addin\manifest.xml") -Raw
$manifest = $manifest -replace "https://localhost:3000", "https://localhost:$port" `
                      -replace "<Id>[^<]+</Id>", "<Id>$addinId</Id>" `
                      -replace "<Version>[^<]+</Version>", "<Version>$Version.0</Version>"
Set-Content -Path (Join-Path $app "manifest.xml") -Value $manifest -Encoding UTF8

Copy-Item (Join-Path $PSScriptRoot "scripts\*.ps1") $app

Step "Building the installer"
Push-Location $PSScriptRoot
try {
    & $iscc /Q "/DAppVersion=$Version" "/DBuildDir=$build" PrintFlow.iss
    if ($LASTEXITCODE) { throw "Inno Setup failed" }
} finally { Pop-Location }

$setup = Join-Path $PSScriptRoot "output\PrintFlowSetup-$Version.exe"
Write-Host "`nDone: $setup ($([math]::Round((Get-Item $setup).Length / 1MB, 1)) MB)" -ForegroundColor Green
