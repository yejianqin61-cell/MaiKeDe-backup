$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p19.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
'--- cart item components ---' | Add-Content $out -Encoding utf8
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe\maikede-storefront\src\modules\cart' -Recurse -File -Filter '*.tsx' | ForEach-Object { $_.FullName } | Add-Content $out -Encoding utf8
'=== item/index.tsx ===' | Add-Content $out -Encoding utf8
$f = 'C:\Users\USER\Desktop\MaikeDe\maikede-storefront\src\modules\cart\components\item\index.tsx'
if (Test-Path $f) { Get-Content $f -Raw | Add-Content $out -Encoding utf8 } else { 'missing' | Add-Content $out -Encoding utf8 }
'=== line-item-options ===' | Add-Content $out -Encoding utf8
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe\maikede-storefront\src\modules\cart' -Recurse -File -Filter '*option*' | ForEach-Object { $_.FullName; Get-Content $_.FullName -Raw } | Add-Content $out -Encoding utf8
'--- done ---' | Add-Content $out -Encoding utf8