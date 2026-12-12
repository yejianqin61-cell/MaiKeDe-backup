$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$app = Join-Path $repo 'maikede-backend\apps\backend'
$ev = Join-Path $repo 'docs\tasks\phase-b2\evidence\b2xl'
$log = Join-Path $app '.b2-scratch\xlsx\phase7.log'
Set-Content -Path $log -Value "=== phase7 $(Get-Date -Format o) ===" -Encoding utf8
function Log([string]$s) { $s | Out-File -FilePath $log -Append -Encoding utf8 }

Set-Location $app

# --- lint after the assertion change
$lintOut = (& npx eslint src/scripts/b2-csv-import-export.ts src/scripts/lib/xlsx-to-csv.ts 2>&1)
Log ("lint exit=" + $LASTEXITCODE + " errors=" + (($lintOut | Select-String -Pattern 'error' | Measure-Object).Count))
$lintOut | Out-File -FilePath (Join-Path $ev '01-lint.txt') -Encoding utf8

# --- drop the template sample created by the failed-assertion run
$env:B2_DELETE_HANDLES = '["b2-template-example"]'
$out = (& npm exec -- medusa exec ./.b2-scratch/xlsx/delete-sample.ts 2>&1)
Log ("delete exit=" + $LASTEXITCODE)
($out | Select-String -Pattern 'B2_DELETED|Error') | ForEach-Object { Log ($_.Line) }

# --- template file: fill it in as a customer would, import, export, repeat
Copy-Item (Join-Path $repo 'docs\tasks\phase-b2\fixtures\b2-attribute-template.csv') (Join-Path $ev 'b2-attribute-template-copy.csv') -Force
$env:B2_CSV_FILE = Join-Path $ev 'b2-attribute-template-copy.csv'
$env:B2_CSV_EXPORT = Join-Path $ev 'b2-attribute-template-export.csv'
$out = (& npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts 2>&1)
Log ("template import exit=" + $LASTEXITCODE)
$out | Out-File -FilePath (Join-Path $ev '07-template-import.txt') -Encoding utf8
($out | Select-String -Pattern 'B2 import:|B2_SUMMARY') | ForEach-Object { Log ($_.Line) }

$env:B2_CHECK_HANDLES = '["b2-template-example"]'
$env:B2_OUT = Join-Path $ev '07-template-db.json'
$out = (& npm exec -- medusa exec ./.b2-scratch/xlsx/check-db.ts 2>&1)
Log ("template dbcheck exit=" + $LASTEXITCODE)
($out | Select-String -Pattern 'B2_DB_CHECK|Error') | ForEach-Object { Log ($_.Line) }

# --- regression: the committed .xlsx fixture still passes with derived assertions
$env:B2_CSV_FILE = Join-Path $repo 'docs\tasks\phase-b2\fixtures\b2-products-import.xlsx'
$env:B2_CSV_EXPORT = Join-Path $app '.b2-scratch\xlsx\b2-excel-export.csv'
$env:B2_XLSX_DECODED = Join-Path $app '.b2-scratch\xlsx\b2-excel-decoded.csv'
$out = (& npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts 2>&1)
Log ("fixture regression exit=" + $LASTEXITCODE)
$out | Out-File -FilePath (Join-Path $ev '08-fixture-regression.txt') -Encoding utf8
($out | Select-String -Pattern 'B2 import:|B2_SUMMARY') | ForEach-Object { Log ($_.Line) }

Copy-Item (Join-Path $app '.b2-scratch\xlsx\make-xlsx.log') (Join-Path $ev '00-build-xlsx-with-excel.txt') -Force
Log "=== END phase7 ==="
