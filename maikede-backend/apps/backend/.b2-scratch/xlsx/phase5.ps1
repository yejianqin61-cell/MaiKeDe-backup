$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$app = Join-Path $repo 'maikede-backend\apps\backend'
$ev = Join-Path $repo 'docs\tasks\phase-b2\evidence\b2xl'
$scratch = Join-Path $app '.b2-scratch\xlsx'
$log = Join-Path $scratch 'phase5.log'
New-Item -ItemType Directory -Force -Path $ev | Out-Null
Set-Content -Path $log -Value "=== phase5 $(Get-Date -Format o) ===" -Encoding utf8
function Log([string]$s) { $s | Out-File -FilePath $log -Append -Encoding utf8 }

Set-Location $app

# --- 1. lint
$lintOut = (& npx eslint src/scripts/b2-csv-import-export.ts src/scripts/lib/xlsx-to-csv.ts 2>&1)
Log ("lint exit=" + $LASTEXITCODE)
$lintOut | Out-File -FilePath (Join-Path $ev '01-lint.txt') -Encoding utf8

# --- 2. remove only my own CRLF-era sample products
$env:B2_DELETE_HANDLES = '["maikede-b2xe-drift-jacket","maikede-b2xe-orbit-overshirt"]'
$out = (& npm exec -- medusa exec ./.b2-scratch/xlsx/delete-sample.ts 2>&1)
Log ("delete exit=" + $LASTEXITCODE)
($out | Select-String -Pattern 'B2_DELETED|Error') | ForEach-Object { Log ($_.Line) }

# --- 3. cross-check on the workbook made outside this repo
$env:B2_CSV_FILE = Join-Path $repo 'docs\tasks\phase-b2\evidence\b2x\fixtures\b2x-fresh.xlsx'
$env:B2_CSV_EXPORT = Join-Path $scratch 'crosscheck-export.csv'
$env:B2_XLSX_DECODED = Join-Path $scratch 'crosscheck-decoded.csv'
$out = (& npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts 2>&1)
Log ("crosscheck exit=" + $LASTEXITCODE)
$out | Out-File -FilePath (Join-Path $ev '02-crosscheck-foreign-xlsx.txt') -Encoding utf8
($out | Select-String -Pattern 'B2 import:|B2_SUMMARY') | ForEach-Object { Log ($_.Line) }

# --- 4. import the Excel-made sample from zero
$env:B2_CSV_FILE = Join-Path $repo 'docs\tasks\phase-b2\fixtures\b2-products-import.xlsx'
$env:B2_CSV_EXPORT = Join-Path $scratch 'b2-excel-export.csv'
$env:B2_XLSX_DECODED = Join-Path $scratch 'b2-excel-decoded.csv'
$out = (& npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts 2>&1)
Log ("import exit=" + $LASTEXITCODE)
$out | Out-File -FilePath (Join-Path $ev '03-import-excel-sample.txt') -Encoding utf8
($out | Select-String -Pattern 'B2 import:|B2_SUMMARY') | ForEach-Object { Log ($_.Line) }
if (Test-Path $env:B2_XLSX_DECODED) { Copy-Item $env:B2_XLSX_DECODED (Join-Path $ev 'b2-excel-decoded.csv') -Force }
if (Test-Path $env:B2_CSV_EXPORT) { Copy-Item $env:B2_CSV_EXPORT (Join-Path $ev 'b2-excel-export.csv') -Force }

# --- 5. read back from the database (UTF-8 JSON written by Node)
$env:B2_CHECK_HANDLES = '["maikede-b2xe-drift-jacket","maikede-b2xe-orbit-overshirt"]'
Remove-Item (Join-Path $ev '04-db-after-import.txt') -ErrorAction SilentlyContinue
$env:B2_OUT = Join-Path $ev '04-db-after-import.json'
$out = (& npm exec -- medusa exec ./.b2-scratch/xlsx/check-db.ts 2>&1)
Log ("dbcheck1 exit=" + $LASTEXITCODE)
($out | Select-String -Pattern 'B2_DB_CHECK|Error') | ForEach-Object { Log ($_.Line) }

# --- 6. repeat the same import in a fresh process
$out = (& npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts 2>&1)
Log ("repeat exit=" + $LASTEXITCODE)
$out | Out-File -FilePath (Join-Path $ev '05-repeat-new-process.txt') -Encoding utf8
($out | Select-String -Pattern 'B2 import:|B2_SUMMARY') | ForEach-Object { Log ($_.Line) }

# --- 7. read back again after the repeat
Remove-Item (Join-Path $ev '06-db-after-repeat.txt') -ErrorAction SilentlyContinue
$env:B2_OUT = Join-Path $ev '06-db-after-repeat.json'
$out = (& npm exec -- medusa exec ./.b2-scratch/xlsx/check-db.ts 2>&1)
Log ("dbcheck2 exit=" + $LASTEXITCODE)
($out | Select-String -Pattern 'B2_DB_CHECK|Error') | ForEach-Object { Log ($_.Line) }

Log "=== END phase5 ==="
