$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$scratch = Join-Path $root '.agent-tmp\b2xlsx'
$out = Join-Path $scratch 'parse-probe2.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$app = Join-Path $root 'maikede-backend\apps\backend'
Push-Location $app
$env:B2X_XLSX = Join-Path $scratch 'xlsx-fresh-products.xlsx'
$env:B2X_CSV = Join-Path $scratch 'xlsx-accept-products.csv'
'--- native csvtojson on .xlsx bytes vs BOM CSV (cwd=' + (Get-Location).Path + ') ---' | Add-Content $out -Encoding utf8
(node '.\.b2xlsx-accept\parse-probe.cjs') 2>&1 | Add-Content $out -Encoding utf8
"nodeRC=$LASTEXITCODE" | Add-Content $out -Encoding utf8
Pop-Location

'--- core-flows dist layout (product utils) ---' | Add-Content $out -Encoding utf8
$cfRoot = Join-Path $root 'maikede-backend\node_modules\@medusajs\core-flows'
"exists=$(Test-Path $cfRoot)" | Add-Content $out -Encoding utf8
Get-ChildItem $cfRoot -Directory -ErrorAction SilentlyContinue | ForEach-Object { 'dir: ' + $_.Name } | Add-Content $out -Encoding utf8
$utils = Join-Path $cfRoot 'dist\product\utils'
if (Test-Path $utils) { Get-ChildItem $utils -File | ForEach-Object { 'file: ' + $_.Name } | Add-Content $out -Encoding utf8 } else { 'no dist\product\utils' | Add-Content $out -Encoding utf8 }
'--- grep xlsx / openxml in core-flows dist product ---' | Add-Content $out -Encoding utf8
Get-ChildItem (Join-Path $cfRoot 'dist\product') -Recurse -File -Include *.js -ErrorAction SilentlyContinue | Select-String -Pattern 'xlsx|openxmlformats' -ErrorAction SilentlyContinue | Select-Object -First 8 | ForEach-Object { $_.Path.Replace($root,'') + ':' + $_.LineNumber + ': ' + $_.Line.Trim().Substring(0,[Math]::Min(90,$_.Line.Trim().Length)) } | Add-Content $out -Encoding utf8
'--- csvtojson implementation head ---' | Add-Content $out -Encoding utf8
$c2j = Join-Path $cfRoot 'dist\product\utils\csvtojson.js'
if (Test-Path $c2j) { Get-Content $c2j -TotalCount 25 | Add-Content $out -Encoding utf8 } else { 'csvtojson.js missing' | Add-Content $out -Encoding utf8 }
'=== done ===' | Add-Content $out -Encoding utf8
