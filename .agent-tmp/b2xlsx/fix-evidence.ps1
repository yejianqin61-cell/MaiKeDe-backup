$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$scratch = Join-Path $root '.agent-tmp\b2xlsx'
$app = Join-Path $root 'maikede-backend\apps\backend'
$ev = Join-Path $root 'docs\tasks\phase-b2\evidence\b2x'
$out = Join-Path $scratch 'fix-evidence.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8

# --- rerun probe, writing node stdout straight to a file (utf8 bytes, no codepage loss) ---
$env:B2X_XLSX = Join-Path $scratch 'xlsx-fresh-products.xlsx'
$env:B2X_CSV = Join-Path $scratch 'xlsx-accept-products.csv'
$probeOut = Join-Path $scratch 'parse-probe.out.txt'
Push-Location $app
& cmd /c "node .\.b2xlsx-accept\parse-probe.cjs > `"$probeOut`" 2>&1"
"probeRC=$LASTEXITCODE" | Add-Content $out -Encoding utf8
Pop-Location

# --- rerun roundtrip check, file redirect ---
$env:B2X_EXPORT = Join-Path $scratch 'export-from-csv.csv'
$rtOut = Join-Path $scratch 'roundtrip.out.txt'
Push-Location $app
& cmd /c "node .\.b2xlsx-accept\check-roundtrip.cjs > `"$rtOut`" 2>&1"
$rtCode = $LASTEXITCODE
"roundtripRC=$rtCode" | Add-Content $out -Encoding utf8
Pop-Location

$probe = (Get-Content $probeOut -Raw -Encoding utf8).Trim()
$rt = (Get-Content $rtOut -Raw -Encoding utf8).Trim()

# --- rewrite 01 (ASCII header) ---
$head = (git -C $root log --oneline -1) 2>&1
$branch = (git -C $root rev-parse --abbrev-ref HEAD) 2>&1
$status = (git -C $root status --porcelain) 2>&1
$l = @()
$l += 'B2 / R-3 Excel import - repository state when this acceptance run started'
$l += 'taken 2026-11-30 19:15 +08:00 (Asia/Singapore), dev database only, no production data'
$l += ''
$l += "git branch: $branch"
$l += "git log -1: $head"
$l += ''
$l += 'git log --oneline -8:'
$l += ((git -C $root log --oneline -8) 2>&1)
$l += ''
$l += 'git status --porcelain (before this acceptance write):'
$l += $status
$l += ''
$l += 'repo-wide search for an .xlsx reader (*.ts,*.tsx,*.js,*.cjs,*.mjs,*.md,*.json outside node_modules/.git):'
$hits = Get-ChildItem $root -Recurse -File -Include *.ts,*.tsx,*.js,*.cjs,*.mjs,*.md,*.json -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -notmatch 'node_modules|\\\.git\\|mcp-results|\.agent-tmp|\.b2xlsx-accept|phase-b2\\evidence' } |
  Select-String -Pattern 'xlsx|exceljs|sheetjs|openxmlformats' -ErrorAction SilentlyContinue |
  ForEach-Object { $_.Path.Replace($root + '\','') + ':' + $_.LineNumber + ': ' + $_.Line.Trim() }
if ($hits) { $l += $hits } else { $l += '  (no hits)' }
$l += ''
$l += 'backend import/export scripts present:'
$l += (Get-ChildItem (Join-Path $app 'src\scripts') | ForEach-Object { '  ' + $_.Name + '  ' + $_.Length + ' bytes  ' + $_.LastWriteTime.ToString('yyyy-MM-ddTHH:mm:ssK') })
$l += ''
$l += 'xlsx reader libraries in maikede-backend/node_modules:'
foreach ($p in @('exceljs','xlsx','node-xlsx','read-excel-file')) {
  $l += "  $p = " + (Test-Path (Join-Path $root ('maikede-backend\node_modules\' + $p)))
}
$l += ''
$l += 'native Medusa product parser (the only import path in this repo):'
$l += '  maikede-backend/node_modules/@medusajs/core-flows/dist/product/utils/csvtojson.js'
$l += '  -> require("json-2-csv").csv2json(data, { preventCsvInjection: true, delimiter: detectDelimiter(data) })'
$l += '  i.e. text/CSV only; no zip/OpenXML decoding step exists.'
Set-Content -Path (Join-Path $ev '01-repo-state.txt') -Value ($l -join "`n") -Encoding utf8
'wrote 01-repo-state.txt' | Add-Content $out -Encoding utf8

# --- rewrite 04 ---
$a = @()
$a += 'Root cause probe: what the native parser sees'
$a += ''
$a += 'tools/parse-probe.cjs calls the same converter the import pipeline uses'
$a += '(@medusajs/core-flows/dist/product/utils/csvtojson -> json-2-csv csv2json) on the'
$a += 'raw bytes of both files. Command (from maikede-backend/apps/backend):'
$a += '  node .\.b2xlsx-accept\parse-probe.cjs'
$a += ''
$a += $probe
$a += ''
$a += 'reading:'
$a += '  .xlsx starts with 50 4b 03 04 (PK zip container). The CSV reader turns it into 21'
$a += '  garbage rows whose columns are zip/XML fragments, not "Product Handle", so the'
$a += '  pipeline finds no handle and raises invalid_data. Categories, SKUs and metadata'
$a += '  are never reached.'
$a += '  The identical data stored as CSV parses into 4 rows with all 12 expected columns,'
$a += '  so the difference is the file container, not the content.'
Set-Content -Path (Join-Path $ev '04-native-parser-probe.txt') -Value ($a -join "`n") -Encoding utf8
'wrote 04-native-parser-probe.txt' | Add-Content $out -Encoding utf8

# --- rewrite 05 ---
$b = @()
$b += 'Independent round-trip check of the exported CSV'
$b += ''
$b += 'tools/check-roundtrip.cjs re-parses the exported file with the Medusa CSV reader and'
$b += 'asserts: 4 rows, 2 handles, M/L per handle, two distinct category ids, and'
$b += 'title_en/title_zh/description_en/description_zh in "Product Metadata".'
$b += 'Command (from maikede-backend/apps/backend, B2X_EXPORT = exported file):'
$b += '  node .\.b2xlsx-accept\check-roundtrip.cjs'
$b += ''
$b += "EXITCODE=$rtCode"
$b += ''
$b += $rt
Set-Content -Path (Join-Path $ev '05-roundtrip-check.txt') -Value ($b -join "`n") -Encoding utf8
'wrote 05-roundtrip-check.txt' | Add-Content $out -Encoding utf8

# refresh tools copy
Copy-Item (Join-Path $app '.b2xlsx-accept\parse-probe.cjs') (Join-Path $ev 'tools\parse-probe.cjs') -Force
'copied tools' | Add-Content $out -Encoding utf8
Get-ChildItem $ev -Recurse -File | ForEach-Object { $_.FullName.Replace($root,'') + '  ' + $_.Length } | Add-Content $out -Encoding utf8
'=== done ===' | Add-Content $out -Encoding utf8
