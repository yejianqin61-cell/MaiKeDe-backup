$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p15.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
'--- option-select files ---' | Add-Content $out -Encoding utf8
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe\maikede-storefront\src\modules\products\components\product-actions' -Recurse -File | ForEach-Object { $_.FullName } | Add-Content $out -Encoding utf8
'=== option-select/index.tsx ===' | Add-Content $out -Encoding utf8
$f = 'C:\Users\USER\Desktop\MaikeDe\maikede-storefront\src\modules\products\components\product-actions\option-select\index.tsx'
if (Test-Path $f) { Get-Content $f -Raw | Add-Content $out -Encoding utf8 }
'--- docker status ---' | Add-Content $out -Encoding utf8
docker ps --format '{{.Names}} | {{.Status}} | {{.Ports}}' 2>&1 | Add-Content $out -Encoding utf8
'--- done ---' | Add-Content $out -Encoding utf8