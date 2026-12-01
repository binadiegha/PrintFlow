# Renders hero.html to website/assets/screenshots/hero.png with headless Edge.
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $here '..\..\website\assets\screenshots\hero.png' | Resolve-Path -ErrorAction SilentlyContinue
if (-not $out) { $out = Join-Path $here '..\..\website\assets\screenshots\hero.png' }
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$profile = Join-Path $env:TEMP 'printflow-hero-render'
$uri = ([Uri](Join-Path $here 'hero.html')).AbsoluteUri
& $edge --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$profile" `
  --force-device-scale-factor=1.5 --window-size=1600,1000 --virtual-time-budget=3000 `
  --screenshot="$out" $uri 2>$null | Out-Null
Start-Sleep -Milliseconds 500
Get-Item $out | Select-Object FullName, Length
