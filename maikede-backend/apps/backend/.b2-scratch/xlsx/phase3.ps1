$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$app = Join-Path $repo 'maikede-backend\apps\backend'
$ev = Join-Path $repo 'docs\tasks\phase-b2\evidence\b2xl'
$log = Join-Path $app '.b2-scratch\xlsx\phase3.log'
Set-Content -Path $log -Value "=== phase3 $(Get-Date -Format o) ===" -Encoding utf8
function Log([string]$s) { $s | Out-File -FilePath $log -Append -Encoding utf8 }

Set-Location $app
$env:B2_CHECK_HANDLES = '["maikede-b2xe-drift-jacket","maikede-b2xe-orbit-overshirt","maikede-b2x-kite-jacket","maikede-b2x-ember-coat","maikede-b2x-lantern-overshirt","maikede-b2x-slate-shirt"]'
$env:B2_OUT = Join-Path $ev '08-db-readback.json'
$out = (& npm exec -- medusa exec ./.b2-scratch/xlsx/check-db.ts 2>&1)
Log ("dbcheck exit=" + $LASTEXITCODE)
($out | Select-String -Pattern 'B2_DB_CHECK|Error') | ForEach-Object { Log ($_.Line) }
Log ("json exists=" + (Test-Path $env:B2_OUT))
if (Test-Path $env:B2_OUT) { Log ("json size=" + (Get-Item $env:B2_OUT).Length) }
Log "=== END phase3 ==="
