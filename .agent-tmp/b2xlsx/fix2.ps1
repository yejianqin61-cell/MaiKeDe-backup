$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$scratch = Join-Path $root '.agent-tmp\b2xlsx'
$ev = Join-Path $root 'docs\tasks\phase-b2\evidence\b2x'
$out = Join-Path $scratch 'fix2.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$esc = [char]27

function Stripped([string]$file) {
  if (-not (Test-Path $file)) { return @('<missing: ' + (Split-Path $file -Leaf) + '>') }
  $t = Get-Content $file -Raw -Encoding utf8
  $t = $t -replace "$esc\[[0-9;]*m", ''
  $t = $t -replace "`r`n", "`n"
  return ($t -split "`n" | Where-Object { $_ -match 'B2 import|B2_SUMMARY' })
}

$c = @()
$c += 'Independent runs of the delivered script on test-authored data (dev database)'
$c += ''
$c += 'A. plain CSV fixture - fixtures/b2x-kite-lantern.csv'
$c += '   2 products x M/L = 4 rows; bilingual metadata in "Product Metadata";'
$c += '   categories {{category:Workwear}} (parent) and {{category:Jackets}} (child);'
$c += '   SKUs MKD-B2X-KJT-M/L, MKD-B2X-OVS-M/L; prices 48.50 / 32.00 USD.'
$c += ''
$c += 'B. the workbook fixtures/b2x-fresh.xlsx'
$c += '   2 products x M/L = 4 rows; SKUs MKD-B2X-EMB-M/L, MKD-B2X-SLT-M/L; 41.00 / 27.25 USD.'
$c += '   B1 = the workbook handed over unchanged (see 03-xlsx-direct-run.txt, EXITCODE=1).'
$c += '   B2 = the same cells decoded to CSV (fixtures/b2x-fresh.converted.csv) - exit 0.'
$c += '   B3 = B2 repeated in a brand-new process - exit 0, nothing created.'
$c += ''
$c += 'commands (working directory maikede-backend/apps/backend):'
$c += '  $env:B2_CSV_FILE   = "<abs path of the .csv>"'
$c += '  $env:B2_CSV_EXPORT = "<abs path of the export to write>"'
$c += '  npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts'
$c += ''
$c += '--- A: CSV fixture, run 1 (first import creates, then re-import in the same run) ---'
$c += (Stripped (Join-Path $scratch 'run-csv-baseline.stdio.txt'))
$c += ''
$c += '--- B2: workbook cells decoded to CSV, first import ---'
$c += (Stripped (Join-Path $scratch 'run-A.stdio.txt'))
$c += ''
$c += '--- B3: identical CSV, brand-new process ---'
$c += (Stripped (Join-Path $scratch 'run-B.stdio.txt'))
Set-Content -Path (Join-Path $ev '02-csv-independent-runs.txt') -Value ($c -join "`n") -Encoding utf8
'wrote 02-csv-independent-runs.txt' | Add-Content $out -Encoding utf8

$e = @()
$e += 'Recorded process exit codes (all runs in this acceptance)'
$e += ''
$e += 'A  CSV fixture, first + repeated import        EXITCODE=0'
$e += 'B1 the .xlsx file handed in unchanged          EXITCODE=1   <- gap'
$e += 'B2 workbook cells decoded to CSV               EXITCODE=0'
$e += 'B3 same CSV, brand-new process                 EXITCODE=0'
$e += 'C  read-only DB probe (query graph)            EXITCODE=0'
$e += 'D  read-only round-trip check                  EXITCODE=0   (failures=[])'
Set-Content -Path (Join-Path $ev '02b-exit-codes.txt') -Value ($e -join "`n") -Encoding utf8
'wrote 02b-exit-codes.txt' | Add-Content $out -Encoding utf8

'--- quick check: any ESC left in evidence ---' | Add-Content $out -Encoding utf8
Get-ChildItem $ev -File -Filter *.txt | ForEach-Object {
  $t = Get-Content $_.FullName -Raw -Encoding utf8
  "$($_.Name) hasEsc=" + ($t.Contains([string][char]27))
} | Add-Content $out -Encoding utf8
'=== done ===' | Add-Content $out -Encoding utf8
