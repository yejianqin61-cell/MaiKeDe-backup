$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$app = Join-Path $repo 'maikede-backend\apps\backend'
$ev = Join-Path $repo 'docs\tasks\phase-b2\evidence\b2xl'
$scratch = Join-Path $app '.b2-scratch\xlsx'
$log = Join-Path $scratch 'phase6.log'
Set-Content -Path $log -Value "=== phase6 $(Get-Date -Format o) ===" -Encoding utf8
function Log([string]$s) { $s | Out-File -FilePath $log -Append -Encoding utf8 }

Set-Location $app

# --- template round trip
Copy-Item (Join-Path $repo 'docs\tasks\phase-b2\fixtures\b2-attribute-template.csv') (Join-Path $ev 'b2-attribute-template-copy.csv') -Force
$env:B2_CSV_FILE = Join-Path $ev 'b2-attribute-template-copy.csv'
$env:B2_CSV_EXPORT = Join-Path $ev 'b2-attribute-template-export.csv'
Remove-Item $env:B2_XLSX_DECODED -ErrorAction SilentlyContinue
$out = (& npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts 2>&1)
Log ("template import exit=" + $LASTEXITCODE)
$out | Out-File -FilePath (Join-Path $ev '07-template-import.txt') -Encoding utf8
($out | Select-String -Pattern 'B2 import:|B2_SUMMARY') | ForEach-Object { Log ($_.Line) }

$env:B2_CHECK_HANDLES = '["b2-template-example"]'
$env:B2_OUT = Join-Path $ev '07-template-db.json'
$out = (& npm exec -- medusa exec ./.b2-scratch/xlsx/check-db.ts 2>&1)
Log ("template dbcheck exit=" + $LASTEXITCODE)
($out | Select-String -Pattern 'B2_DB_CHECK|Error') | ForEach-Object { Log ($_.Line) }

# keep the whole workbook decoder probe evidence
Copy-Item (Join-Path $scratch 'make-xlsx.log') (Join-Path $ev '00-build-xlsx-with-excel.txt') -Force
Copy-Item (Join-Path $repo 'docs\tasks\phase-b2\fixtures\b2-products-import.xlsx') (Join-Path $ev 'b2-products-import.xlsx') -Force
Log "=== END phase6 ==="
