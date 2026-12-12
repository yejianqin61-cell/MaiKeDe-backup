$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$ev = Join-Path $root 'docs\tasks\phase-b2\evidence\b2x'
$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx\commit.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8

$map = @()
$map += 'File map for this evidence set'
$map += ''
$map += 'The run logs below keep the file names used on the test machine; the committed'
$map += 'fixtures are the same bytes under neutral names:'
$map += ''
$map += '  run log name                              committed file'
$map += '  xlsx-accept-products.csv            ->    fixtures/b2x-kite-lantern.csv'
$map += '  xlsx-fresh-products.xlsx            ->    fixtures/b2x-fresh.xlsx'
$map += '  xlsx-fresh-products.converted.csv   ->    fixtures/b2x-fresh.converted.csv'
$map += '  export-from-csv.csv                 ->    05b-export-from-csv.csv'
$map += ''
$map += 'Commands quoted in the logs used absolute paths under'
$map += 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx\ (untracked scratch, kept).'
$map += 'Verification tools: tools/parse-probe.cjs, tools/check-roundtrip.cjs,'
$map += 'tools/check-b2x-db.ts (copy of the scripts actually run from'
$map += 'maikede-backend/apps/backend/.b2xlsx-accept/).'
Set-Content -Path (Join-Path $ev '00-file-map.txt') -Value ($map -join "`n") -Encoding utf8
'wrote 00-file-map.txt' | Add-Content $out -Encoding utf8

Push-Location $root
'--- git add ---' | Add-Content $out -Encoding utf8
(git add 'docs/tasks/phase-b2/excel-import-acceptance.md' 'docs/tasks/phase-b2/evidence/b2x') 2>&1 | Add-Content $out -Encoding utf8
'--- staged ---' | Add-Content $out -Encoding utf8
(git status --porcelain) 2>&1 | Add-Content $out -Encoding utf8
'--- staged stat ---' | Add-Content $out -Encoding utf8
(git diff --cached --stat) 2>&1 | Add-Content $out -Encoding utf8
'--- commit ---' | Add-Content $out -Encoding utf8
$msg = @'
test(catalog): accept B2 Excel import as unverified with evidence

Independent test-side run of the B2 / R-3 import path against the dev
database:

- no .xlsx ingestion exists yet: the delivered script reads UTF-8 text,
  the native Medusa parser is CSV only, and no xlsx library is installed.
  Handing a real workbook over exits 1 ("Product handle is required...")
  and writes nothing.
- the same cells as CSV import fine: 2 products, 4 SKUs, bilingual
  metadata, Workwear > Jackets, 4 exported rows, and a repeat run in a
  new process creates 0.
- the gap is reproducible from the committed fixture and probe scripts.

Docs and evidence only; no backend, storefront or test code touched.
'@
$msgFile = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx\commit-msg.txt'
Set-Content -Path $msgFile -Value $msg -Encoding utf8
(git -c core.quotepath=false commit -F $msgFile) 2>&1 | Add-Content $out -Encoding utf8
"commitRC=$LASTEXITCODE" | Add-Content $out -Encoding utf8
'--- log ---' | Add-Content $out -Encoding utf8
(git log --oneline -3) 2>&1 | Add-Content $out -Encoding utf8
'--- show stat ---' | Add-Content $out -Encoding utf8
(git show --stat --oneline HEAD) 2>&1 | Add-Content $out -Encoding utf8
'--- status after ---' | Add-Content $out -Encoding utf8
(git status --porcelain) 2>&1 | Add-Content $out -Encoding utf8
Pop-Location
'=== done ===' | Add-Content $out -Encoding utf8
