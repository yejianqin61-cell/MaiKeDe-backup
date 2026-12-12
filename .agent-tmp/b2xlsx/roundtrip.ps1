$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$scratch = Join-Path $root '.agent-tmp\b2xlsx'
$out = Join-Path $scratch 'roundtrip.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8

$export = Join-Path $scratch 'export-from-csv.csv'
'--- independent round-trip check of export-from-csv.csv ---' | Add-Content $out -Encoding utf8
$env:B2X_EXPORT = $export
$p = Start-Process -FilePath 'node.exe' -ArgumentList '.\.b2xlsx-accept\check-roundtrip.cjs' -WorkingDirectory (Join-Path $root 'maikede-backend\apps\backend') -PassThru -WindowStyle Hidden -RedirectStandardOutput (Join-Path $scratch 'roundtrip.stdout.txt') -RedirectStandardError (Join-Path $scratch 'roundtrip.stderr.txt')
$done = $p.WaitForExit(120000)
"EXITCODE=$($p.ExitCode)" | Add-Content $out -Encoding utf8
Get-Content (Join-Path $scratch 'roundtrip.stdout.txt') -Encoding utf8 | Add-Content $out -Encoding utf8
$err = Get-Content (Join-Path $scratch 'roundtrip.stderr.txt') -ErrorAction SilentlyContinue
if ($err) { '--- stderr ---' | Add-Content $out -Encoding utf8; $err | Add-Content $out -Encoding utf8 }

'--- db-check.json ---' | Add-Content $out -Encoding utf8
$dbj = Join-Path $root 'maikede-backend\apps\backend\.b2xlsx-accept\db-check.json'
if (Test-Path $dbj) {
  Copy-Item $dbj (Join-Path $scratch 'db-check.json') -Force
  $j = Get-Content $dbj -Raw -Encoding utf8 | ConvertFrom-Json
  "matchedProducts=$($j.matchedProducts) distinctSkus=$($j.distinctSkus.Count) total=$($j.totalProductsInDb)" | Add-Content $out -Encoding utf8
  foreach ($p1 in $j.products) {
    "  handle=$($p1.handle) cats=$($p1.categories.Count) skus=$($p1.skus -join ',') title_zh=$($p1.metadata.title_zh) desc_zh=$($p1.metadata.description_zh)" | Add-Content $out -Encoding utf8
  }
  '--- any fresh xlsx handles present? ---' | Add-Content $out -Encoding utf8
  "emberPresent=$([bool]($j.products | Where-Object { $_.handle -like '*ember*' })) slatePresent=$([bool]($j.products | Where-Object { $_.handle -like '*slate*' }))" | Add-Content $out -Encoding utf8
} else { 'db-check.json missing' | Add-Content $out -Encoding utf8 }
'=== done ===' | Add-Content $out -Encoding utf8
