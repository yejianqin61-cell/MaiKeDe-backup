$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$app = Join-Path $repo 'maikede-backend\apps\backend'
$ev = Join-Path $repo 'docs\tasks\phase-b2\evidence\b2xl'
$log = Join-Path $app '.b2-scratch\xlsx\phase4.log'
Set-Content -Path $log -Value "=== phase4 $(Get-Date -Format o) ===" -Encoding utf8
function Log([string]$s) { $s | Out-File -FilePath $log -Append -Encoding utf8 }

Set-Location $app
$env:B2_CHECK_HANDLES = '["maikede-b2-fixture-jacket","maikede-b2-fixture-overshirt","maikede-b2-verify-jacket","maikede-b2-verify-overshirt"]'
$env:B2_OUT = Join-Path $ev '09-csv-path-currency.json'
$out = (& npm exec -- medusa exec ./.b2-scratch/xlsx/check-db.ts 2>&1)
Log ("exit=" + $LASTEXITCODE)
($out | Select-String -Pattern 'B2_DB_CHECK|Error') | ForEach-Object { Log ($_.Line) }
Log ("json exists=" + (Test-Path $env:B2_OUT))
Log "--- line endings of tracked fixtures"
foreach ($f in @('C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\fixtures\b2-products-import.csv', 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\fixtures\b2-attribute-template.csv', 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2x\fixtures\b2x-fresh.converted.csv')) {
  if (Test-Path $f) {
    $bytes = [System.IO.File]::ReadAllBytes($f)
    $crlf = 0; $lf = 0
    for ($i = 0; $i -lt $bytes.Length; $i++) {
      if ($bytes[$i] -eq 10) { if ($i -gt 0 -and $bytes[$i - 1] -eq 13) { $crlf++ } else { $lf++ } }
    }
    Log ((Split-Path $f -Leaf) + " crlf=" + $crlf + " lf_only=" + $lf)
  }
}
Log "=== END phase4 ==="
