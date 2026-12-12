$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$app = Join-Path $repo 'maikede-backend\apps\backend'
$ev = Join-Path $repo 'docs\tasks\phase-b2\evidence\b2xl'
$scratch = Join-Path $app '.b2-scratch\xlsx'
$log = Join-Path $scratch 'phase1.log'
New-Item -ItemType Directory -Force -Path $ev | Out-Null
Set-Content -Path $log -Value "=== phase1 $(Get-Date -Format o) ===" -Encoding utf8
function Log([string]$s) { $s | Out-File -FilePath $log -Append -Encoding utf8 }

Set-Location $app

# --- 1. lint
Log "--- lint"
$lintOut = (& npx eslint src/scripts/b2-csv-import-export.ts src/scripts/lib/xlsx-to-csv.ts 2>&1)
$lintCode = $LASTEXITCODE
Log ("lint exit=" + $lintCode)
$lintOut | Out-File -FilePath (Join-Path $ev '01-lint.txt') -Encoding utf8
$lintOut | ForEach-Object { Log $_ }

# --- 2. cross-check the reader on a workbook made outside this repo (test side)
Log "--- crosscheck foreign workbook"
$env:B2_CSV_FILE = Join-Path $repo 'docs\tasks\phase-b2\evidence\b2x\fixtures\b2x-fresh.xlsx'
$env:B2_CSV_EXPORT = Join-Path $scratch 'crosscheck-export.csv'
$env:B2_XLSX_DECODED = Join-Path $scratch 'crosscheck-decoded.csv'
$out = (& npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts 2>&1)
$code = $LASTEXITCODE
Log ("crosscheck exit=" + $code)
$out | Out-File -FilePath (Join-Path $ev '02-crosscheck-foreign-xlsx.txt') -Encoding utf8
($out | Select-String -Pattern 'B2 xlsx decoded|B2 import:|B2_SUMMARY|Error') | ForEach-Object { Log ($_.Line) }

# --- 3. import the Excel-made sample workbook
Log "--- import excel sample"
$env:B2_CSV_FILE = Join-Path $repo 'docs\tasks\phase-b2\fixtures\b2-products-import.xlsx'
$env:B2_CSV_EXPORT = Join-Path $scratch 'b2-excel-export.csv'
$env:B2_XLSX_DECODED = Join-Path $scratch 'b2-excel-decoded.csv'
$out = (& npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts 2>&1)
$code = $LASTEXITCODE
Log ("import exit=" + $code)
$out | Out-File -FilePath (Join-Path $ev '03-import-excel-sample.txt') -Encoding utf8
($out | Select-String -Pattern 'B2 xlsx decoded|B2 import:|B2_SUMMARY|Error') | ForEach-Object { Log ($_.Line) }
if (Test-Path $env:B2_XLSX_DECODED) { Copy-Item $env:B2_XLSX_DECODED (Join-Path $ev 'b2-excel-decoded.csv') -Force }
if (Test-Path $env:B2_CSV_EXPORT) { Copy-Item $env:B2_CSV_EXPORT (Join-Path $ev 'b2-excel-export.csv') -Force }

# --- 4. database read-back after import
Log "--- db readback 1"
$env:B2_CHECK_HANDLES = '["maikede-b2xe-drift-jacket","maikede-b2xe-orbit-overshirt"]'
$out = (& npm exec -- medusa exec ./.b2-scratch/xlsx/check-db.ts 2>&1)
$code = $LASTEXITCODE
Log ("dbcheck1 exit=" + $code)
$out | Out-File -FilePath (Join-Path $ev '04-db-after-import.txt') -Encoding utf8
($out | Select-String -Pattern 'B2_DB_CHECK|Error') | ForEach-Object { Log ($_.Line) }

# --- 5. repeat the same import in a fresh process: must create nothing
Log "--- repeat import new process"
$out = (& npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts 2>&1)
$code = $LASTEXITCODE
Log ("repeat exit=" + $code)
$out | Out-File -FilePath (Join-Path $ev '05-repeat-new-process.txt') -Encoding utf8
($out | Select-String -Pattern 'B2 import:|B2_SUMMARY|Error') | ForEach-Object { Log ($_.Line) }

# --- 6. database read-back after the repeat
Log "--- db readback 2"
$out = (& npm exec -- medusa exec ./.b2-scratch/xlsx/check-db.ts 2>&1)
$code = $LASTEXITCODE
Log ("dbcheck2 exit=" + $code)
$out | Out-File -FilePath (Join-Path $ev '06-db-after-repeat.txt') -Encoding utf8
($out | Select-String -Pattern 'B2_DB_CHECK|Error') | ForEach-Object { Log ($_.Line) }

Log "=== END phase1 ==="
