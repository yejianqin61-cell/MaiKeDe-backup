$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$scratch = Join-Path $root '.agent-tmp\b2xlsx'
$out = Join-Path $scratch 'parse-probe.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$env:B2X_XLSX = Join-Path $scratch 'xlsx-fresh-products.xlsx'
$env:B2X_CSV = Join-Path $scratch 'xlsx-accept-products.csv'
'--- native converter on .xlsx bytes vs CSV ---' | Add-Content $out -Encoding utf8
(node '.\\.b2xlsx-accept\\parse-probe.cjs') 2>&1 | Add-Content $out -Encoding utf8
"nodeRC=$LASTEXITCODE" | Add-Content $out -Encoding utf8

'--- DB state before/after: does an un-converted .xlsx path --help mention? (medusa exec help) ---' | Add-Content $out -Encoding utf8
'--- dependency inventory: any xlsx reader in node_modules ---' | Add-Content $out -Encoding utf8
foreach ($p in @('exceljs','xlsx','node-xlsx','read-excel-file','@e965/xlsx')) {
  "$p=" + (Test-Path (Join-Path $root ("maikede-backend\\node_modules\\" + $p))) | Add-Content $out -Encoding utf8
}
'--- native import entry points in @medusajs/core-flows/product ---' | Add-Content $out -Encoding utf8
Get-ChildItem (Join-Path $root 'maikede-backend\node_modules\@medusajs\core-flows\.medusa\server\src\product\workflows') -ErrorAction SilentlyContinue | ForEach-Object { $_.Name } | Where-Object { $_ -match 'import|export' } | Add-Content $out -Encoding utf8
'--- grep xlsx inside core-flows product utils ---' | Add-Content $out -Encoding utf8
$cf = Join-Path $root 'maikede-backend\node_modules\@medusajs\core-flows\.medusa\server\src\product'
if (Test-Path $cf) {
  Get-ChildItem $cf -Recurse -File -Include *.js -ErrorAction SilentlyContinue | Select-String -Pattern 'xlsx|application/vnd.openxmlformats' -ErrorAction SilentlyContinue | Select-Object -First 10 | ForEach-Object { $_.Path.Replace($root,'') + ':' + $_.LineNumber } | Add-Content $out -Encoding utf8
}
'=== done ===' | Add-Content $out -Encoding utf8
