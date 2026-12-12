$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p24.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
# read public publishable key from storefront env
$envFile = 'C:\Users\USER\Desktop\MaikeDe\maikede-storefront\.env.local'
$key = (Get-Content $envFile | Where-Object { $_ -match '^\s*NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY\s*=' }) -replace '^\s*NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY\s*=\s*',''
$key = $key.Trim()
"keyLength=$($key.Length) prefix=$($key.Substring(0,[Math]::Min(6,$key.Length)))" | Add-Content $out -Encoding utf8
$h = @{ 'x-publishable-api-key' = $key }
'--- products?handle=maikede-catalog-sample ---' | Add-Content $out -Encoding utf8
try {
  $r = Invoke-RestMethod -Uri 'http://localhost:9100/store/products?handle=maikede-catalog-sample&fields=*categories,*variants' -Headers $h -TimeoutSec 30
  ($r.products | ConvertTo-Json -Depth 8) | Add-Content $out -Encoding utf8
} catch { "ERR: $($_.Exception.Message)" | Add-Content $out -Encoding utf8 }
'--- categories ---' | Add-Content $out -Encoding utf8
try {
  $r = Invoke-RestMethod -Uri 'http://localhost:9100/store/product-categories?handle=workwear&fields=id,name,handle,parent_category_id' -Headers $h -TimeoutSec 30
  ($r.product_categories | ConvertTo-Json -Depth 5) | Add-Content $out -Encoding utf8
  $r = Invoke-RestMethod -Uri 'http://localhost:9100/store/product-categories?handle=jackets&fields=id,name,handle,parent_category_id' -Headers $h -TimeoutSec 30
  ($r.product_categories | ConvertTo-Json -Depth 5) | Add-Content $out -Encoding utf8
} catch { "ERR: $($_.Exception.Message)" | Add-Content $out -Encoding utf8 }
'--- done ---' | Add-Content $out -Encoding utf8