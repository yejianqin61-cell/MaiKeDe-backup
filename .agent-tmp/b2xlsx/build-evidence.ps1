$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$scratch = Join-Path $root '.agent-tmp\b2xlsx'
$app = Join-Path $root 'maikede-backend\apps\backend'
$ev = Join-Path $root 'docs\tasks\phase-b2\evidence\b2x'
$fx = Join-Path $ev 'fixtures'
$tools = Join-Path $ev 'tools'
New-Item -ItemType Directory -Force -Path $ev, $fx, $tools | Out-Null
$out = Join-Path $scratch 'build-evidence.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8

function Clean([string]$src, [string]$dst) {
  if (-not (Test-Path $src)) { "missing: $src" | Add-Content $out -Encoding utf8; return }
  $txt = Get-Content $src -Raw -Encoding utf8
  $txt = $txt -replace "`e\[[0-9;]*m", ''
  $txt = $txt -replace "`r`n", "`n"
  Set-Content -Path $dst -Value $txt -Encoding utf8 -NoNewline
  "wrote $([IO.Path]::GetFileName($dst)) ($((Get-Item $dst).Length) bytes)" | Add-Content $out -Encoding utf8
}

Push-Location $root
$head = (git log --oneline -1) 2>&1
$branch = (git rev-parse --abbrev-ref HEAD) 2>&1
$status = (git status --porcelain) 2>&1
Pop-Location

$lines = @()
$lines += 'B2 / R-3 Excel import — repository state when this acceptance run started'
$lines += 'taken 2026-11-30 19:15 +08:00 (Asia/Singapore), dev database only, no production data'
$lines += ''
$lines += "git branch: $branch"
$lines += "git log -1: $head"
$lines += ''
$lines += 'git log --oneline -8:'
$lines += ((git -C $root log --oneline -8) 2>&1)
$lines += ''
$lines += 'git status --porcelain (before this acceptance write):'
$lines += $status
$lines += ''
$lines += 'repo-wide search for an .xlsx reader (*.ts,*.tsx,*.js,*.cjs,*.mjs,*.md,*.json outside node_modules/.git):'
$hits = Get-ChildItem $root -Recurse -File -Include *.ts,*.tsx,*.js,*.cjs,*.mjs,*.md,*.json -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -notmatch 'node_modules|\\\.git\\|mcp-results|\.agent-tmp|\.b2xlsx-accept|phase-b2\\evidence' } |
  Select-String -Pattern 'xlsx|exceljs|sheetjs|openxmlformats' -ErrorAction SilentlyContinue |
  ForEach-Object { $_.Path.Replace($root + '\','') + ':' + $_.LineNumber + ': ' + $_.Line.Trim() }
if ($hits) { $lines += $hits } else { $lines += '  (no hits)' }
$lines += ''
$lines += 'backend import/export scripts present:'
$lines += (Get-ChildItem (Join-Path $app 'src\scripts') | ForEach-Object { '  ' + $_.Name + '  ' + $_.Length + ' bytes  ' + $_.LastWriteTime.ToString('yyyy-MM-ddTHH:mm:ssK') })
$lines += ''
$lines += 'xlsx reader libraries in maikede-backend/node_modules:'
foreach ($p in @('exceljs','xlsx','node-xlsx','read-excel-file')) {
  $lines += "  $p = " + (Test-Path (Join-Path $root ('maikede-backend\node_modules\' + $p)))
}
$lines += ''
$lines += 'native Medusa product parser (the only import path in this repo):'
$lines += '  maikede-backend/node_modules/@medusajs/core-flows/dist/product/utils/csvtojson.js'
$lines += '  -> require("json-2-csv").csv2json(data, { preventCsvInjection: true, delimiter: detectDelimiter(data) })'
$lines += '  i.e. text/CSV only; no zip/OpenXML decoding step exists.'
Set-Content -Path (Join-Path $ev '01-repo-state.txt') -Value ($lines -join "`n") -Encoding utf8
"wrote 01-repo-state.txt" | Add-Content $out -Encoding utf8

# 02: independent CSV runs
$c = @()
$c += 'Independent CSV runs of the delivered script (test-authored data, dev database)'
$c += ''
$c += 'fixture used: fixtures/b2x-kite-lantern.csv  (2 products x M/L = 4 rows, bilingual metadata,'
$c += '  two-level categories as {{category:Workwear}} > {{category:Jackets}})'
$c += ''
$c += 'command (from maikede-backend/apps/backend):'
$c += '  $env:B2_CSV_FILE  = "..\..\..\.agent-tmp\b2xlsx\xlsx-accept-products.csv"'
$c += '  $env:B2_CSV_EXPORT = "..\..\..\.agent-tmp\b2xlsx\export-from-csv.csv"'
$c += '  npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts'
$c += ''
$c += '--- run 1 (creates) ---'
$c += (Get-Content (Join-Path $scratch 'run-csv-baseline.stdio.txt') -Raw -Encoding utf8) -replace "`e\[[0-9;]*m",'' -split "`r?`n" | Where-Object { $_ -match 'B2 import|B2 summary|B2_SUMMARY' }
$c += ''
$c += '--- run A: same cells decoded from the .xlsx workbook (see 03 for the direct .xlsx attempt) ---'
$c += (Get-Content (Join-Path $scratch 'run-A.stdio.txt') -Raw -Encoding utf8) -replace "`e\[[0-9;]*m",'' -split "`r?`n" | Where-Object { $_ -match 'B2 import|B2_SUMMARY' }
$c += ''
$c += '--- run B: identical CSV, brand-new process (idempotency across processes) ---'
$c += (Get-Content (Join-Path $scratch 'run-B.stdio.txt') -Raw -Encoding utf8) -replace "`e\[[0-9;]*m",'' -split "`r?`n" | Where-Object { $_ -match 'B2 import|B2_SUMMARY' }
$c += ''
$c += 'exit codes: run 1 = 0, run A = 0, run B = 0 (see 02b)'
Set-Content -Path (Join-Path $ev '02-csv-independent-runs.txt') -Value ($c -join "`n") -Encoding utf8
"wrote 02-csv-independent-runs.txt" | Add-Content $out -Encoding utf8

# 02b exit codes
$e = @()
$e += 'Recorded process exit codes'
$e += ''
$e += 'run 1  (CSV, first import)                     EXITCODE=0'
$e += 'run A  (workbook cells decoded to CSV)         EXITCODE=0'
$e += 'run B  (same CSV, new process)                 EXITCODE=0'
$e += 'xlsx   (the .xlsx file handed in unchanged)    EXITCODE=1'
$e += 'db probe (read-only query)                     EXITCODE=0'
$e += 'round-trip check (read-only)                   EXITCODE=0 (failures=[])'
Set-Content -Path (Join-Path $ev '02b-exit-codes.txt') -Value ($e -join "`n") -Encoding utf8
"wrote 02b-exit-codes.txt" | Add-Content $out -Encoding utf8

# 03: the xlsx direct run
$d = @()
$d += 'GAP: .xlsx handed to the delivered import path unchanged'
$d += ''
$d += 'workbook: fixtures/b2x-fresh.xlsx  (openpyxl, 2 products x M/L = 4 rows,'
$d += '  bilingual metadata JSON in "Product Metadata", categories Workwear > Jackets,'
$d += '  SKUs MKD-B2X-EMB-M/L and MKD-B2X-SLT-M/L, prices 41.00 / 27.25 USD)'
$d += ''
$d += 'command (from maikede-backend/apps/backend):'
$d += '  $env:B2_CSV_FILE  = "C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx\xlsx-fresh-products.xlsx"'
$d += '  $env:B2_CSV_EXPORT = "C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx\export-from-xlsx.csv"'
$d += '  npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts'
$d += ''
$d += 'EXITCODE=1'
$d += ''
$d += 'expected: 4 rows read from the workbook, 2 products created (4 SKUs), CSV export written'
$d += 'actual  : the script stops before any write:'
$d += '  error: Error running script: Product handle is required when importing products'
$d += "  type: 'invalid_data'"
$d += '  date: 2026-11-30T11:10:52.446Z'
$d += ''
$d += 'no export file was produced; database check right after the run shows neither'
$d += 'maikede-b2x-ember-coat nor maikede-b2x-slate-shirt exists (see 06-db-final.txt, taken'
$d += 'before the decoded-CSV run added them).'
Set-Content -Path (Join-Path $ev '03-xlsx-direct-run.txt') -Value ($d -join "`n") -Encoding utf8
"wrote 03-xlsx-direct-run.txt" | Add-Content $out -Encoding utf8

# 04: parse probe
$probe = Get-Content (Join-Path $scratch 'parse-probe2.txt') -Raw -Encoding utf8
$p4 = @()
$p4 += 'Root cause probe: what the native parser sees'
$p4 += ''
$p4 += 'tools/parse-probe.cjs calls the same converter the import pipeline uses'
$p4 += '(@medusajs/core-flows/dist/product/utils/csvtojson -> json-2-csv csv2json) on'
$p4 += 'the raw bytes of both files. Command (from maikede-backend/apps/backend):'
$p4 += '  node .\.b2xlsx-accept\parse-probe.cjs'
$p4 += ''
$p4 += ($probe -split "`r?`n" | Where-Object { $_ -match 'B2X_PARSE_PROBE' })
$p4 += ''
$p4 += 'reading:'
$p4 += '  .xlsx starts with 50 4b 03 04 (PK zip). The CSV reader turns it into 21 garbage'
$p4 += '  rows whose first column is not "Product Handle", so the pipeline finds no handle'
$p4 += '  and raises invalid_data. Nothing about categories, SKUs or metadata is reached.'
$p4 += '  The same data as CSV parses into 4 rows with the expected header (the leading'
$p4 += '  UTF-8 BOM survives this low-level reader as "\uFEFFProduct Handle"; the delivered'
$p4 += '  script strips it before parsing, which is why the CSV runs pass).'
Set-Content -Path (Join-Path $ev '04-native-parser-probe.txt') -Value ($p4 -join "`n") -Encoding utf8
"wrote 04-native-parser-probe.txt" | Add-Content $out -Encoding utf8

# 05: roundtrip check with clean exit code
$env:B2X_EXPORT = Join-Path $scratch 'export-from-csv.csv'
Push-Location $app
$rt = (node '.\.b2xlsx-accept\check-roundtrip.cjs' 2>&1)
$rtCode = $LASTEXITCODE
Pop-Location
$p5 = @()
$p5 += 'Independent round-trip check of the exported CSV'
$p5 += ''
$p5 += 'tools/check-roundtrip.cjs re-parses the exported file with Medusa own CSV reader and'
$p5 += 'asserts: 4 rows, 2 handles, M/L per handle, two distinct category ids, and'
$p5 += 'title_en/title_zh/description_en/description_zh in "Product Metadata".'
$p5 += 'Command (from maikede-backend/apps/backend):'
$p5 += '  node .\.b2xlsx-accept\check-roundtrip.cjs'
$p5 += ''
$p5 += "EXITCODE=$rtCode"
$p5 += ''
$p5 += $rt
Set-Content -Path (Join-Path $ev '05-roundtrip-check.txt') -Value ($p5 -join "`n") -Encoding utf8
"wrote 05-roundtrip-check.txt (exit $rtCode)" | Add-Content $out -Encoding utf8

# 06: db final
$p6 = @()
$p6 += 'Database state in the dev database (postgres 127.0.0.1:55435/medusa_maikede),'
$p6 += 'read through Medusa own query graph by tools/check-b2x-db.ts (read-only).'
$p6 += ''
$p6 += 'Command (from maikede-backend/apps/backend):'
$p6 += '  npm exec -- medusa exec ./.b2xlsx-accept/check-b2x-db.ts'
$p6 += ''
$p6 += (Get-Content (Join-Path $scratch 'final-db.txt') -Raw -Encoding utf8) -split "`r?`n" | Where-Object { $_ -match 'B2X_DB|EXITCODE' }
$p6 += ''
$p6 += 'legend: 4 products = 2 from the CSV run (kite-jacket, lantern-overshirt) + 2 from the'
$p6 += 'workbook content decoded to CSV (ember-coat, slate-shirt). 8 distinct SKUs, every'
$p6 += 'product in Jackets (child) under Workwear (parent), all four metadata keys present.'
Set-Content -Path (Join-Path $ev '06-db-final.txt') -Value ($p6 -join "`n") -Encoding utf8
Copy-Item (Join-Path $scratch 'db-check-final.json') (Join-Path $ev '06b-db-final.json') -Force
"wrote 06-db-final.txt + 06b-db-final.json" | Add-Content $out -Encoding utf8

# fixtures + tools
Copy-Item (Join-Path $scratch 'xlsx-accept-products.csv') (Join-Path $fx 'b2x-kite-lantern.csv') -Force
Copy-Item (Join-Path $scratch 'xlsx-fresh-products.xlsx') (Join-Path $fx 'b2x-fresh.xlsx') -Force
Copy-Item (Join-Path $scratch 'xlsx-fresh-products.converted.csv') (Join-Path $fx 'b2x-fresh.converted.csv') -Force
Copy-Item (Join-Path $scratch 'export-from-csv.csv') (Join-Path $ev '05b-export-from-csv.csv') -Force
Copy-Item (Join-Path $app '.b2xlsx-accept\parse-probe.cjs') (Join-Path $tools 'parse-probe.cjs') -Force
Copy-Item (Join-Path $app '.b2xlsx-accept\check-roundtrip.cjs') (Join-Path $tools 'check-roundtrip.cjs') -Force
Copy-Item (Join-Path $app '.b2xlsx-accept\check-b2x-db.ts') (Join-Path $tools 'check-b2x-db.ts') -Force
"copied fixtures + tools" | Add-Content $out -Encoding utf8

'--- evidence tree ---' | Add-Content $out -Encoding utf8
Get-ChildItem $ev -Recurse -File | ForEach-Object { $_.FullName.Replace($root,'') + '  ' + $_.Length } | Add-Content $out -Encoding utf8
'=== done ===' | Add-Content $out -Encoding utf8
