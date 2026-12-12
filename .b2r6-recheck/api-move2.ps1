$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
$log = "$out\07b-api-category-move.txt"
$base = "http://localhost:9100"
"# run $(Get-Date -Format o)" | Set-Content -Encoding utf8 $log
$auth = Invoke-RestMethod -Method Post -Uri "$base/auth/user/emailpass" -ContentType "application/json" -Body '{"email":"b2xr6-recheck@example.invalid","password":"B2xR6-Recheck-2026"}' -TimeoutSec 20
$tok = $auth.token
$H = @{ Authorization = "Bearer $tok" }
"# token acquired: $([bool]$tok)" | Add-Content -Encoding utf8 $log

function Post-Json($uri, $obj) {
  $json = $obj | ConvertTo-Json -Depth 8 -Compress
  $tmpf = "$env:TEMP\b2xr6-body.json"
  [System.IO.File]::WriteAllText($tmpf, $json, (New-Object System.Text.UTF8Encoding($false)))
  $r = & curl.exe -s --max-time 25 -w "|HTTP_STATUS:%{http_code}" -X POST $uri -H "Authorization: Bearer $tok" -H "content-type: application/json" --data "@$tmpf"
  return ($r -join " ")
}

$c1 = Invoke-RestMethod -Method Post -Uri "$base/admin/product-categories" -ContentType "application/json" -Headers $H -Body '{"name":"B2X Move Rule","is_active":true,"is_internal":false}'
$ruleCat = $c1.product_category.id
Post-Json "$base/admin/product-categories/$ruleCat" @{ metadata = @{ required_certifications = @("OEKO-TEX") } } | Out-Null
$cc = Invoke-RestMethod -Method Get -Uri "$base/admin/product-categories/$ruleCat" -Headers $H
$c2 = Invoke-RestMethod -Method Post -Uri "$base/admin/product-categories" -ContentType "application/json" -Headers $H -Body '{"name":"B2X Move Plain","is_active":true,"is_internal":false}'
$plainCat = $c2.product_category.id
"# rule category $ruleCat metadata=$(($cc.product_category.metadata | ConvertTo-Json -Compress)); plain category $plainCat" | Add-Content -Encoding utf8 $log

# remove a leftover product from an earlier attempt, if any
foreach ($j in 1..3) {
  $old = Invoke-RestMethod -Method Get -Uri "$base/admin/products?handle=b2xr6-mv-$j&limit=5" -Headers $H
  foreach ($o in $old.products) { & curl.exe -s --max-time 20 -o NUL -X DELETE "$base/admin/products/$($o.id)" -H "Authorization: Bearer $tok" }
}

$stamp = (Get-Date -Format "HHmmss")
for ($i = 1; $i -le 3; $i++) {
  $h = "b2xr6-mv2-$stamp-$i"
  $create = Post-Json "$base/admin/products" @{
    title = "B2X Move $i"; handle = $h; status = "published"
    categories = @(@{ id = $plainCat })
    options = @(@{ title = "Size"; values = @("M") })
    variants = @(@{ title = "B2X Move $i M"; sku = "B2XR6-MV2-$stamp-$i-M"; options = @{ Size = "M" }; prices = @(@{ amount = 10; currency_code = "usd" }); manage_inventory = $false })
  }
  $pid2 = ""
  if ($create -match '"id":"(prod_[^"]+)"') { $pid2 = $matches[1] }
  "# move $i create $h : $($create.Substring(0, [Math]::Min(90, $create.Length))) pid=$pid2" | Add-Content -Encoding utf8 $log
  if (-not $pid2) { continue }
  $before = (Invoke-RestMethod -Method Get -Uri "$base/admin/products/$pid2?fields=id,status,categories.name" -Headers $H).product
  $resp = Post-Json "$base/admin/products/$pid2" @{ categories = @(@{ id = $ruleCat }) }
  $after = (Invoke-RestMethod -Method Get -Uri "$base/admin/products/$pid2?fields=id,status,categories.name" -Headers $H).product
  "# move $i before: status=$($before.status) categories=$(($before.categories.name) -join ',')" | Add-Content -Encoding utf8 $log
  "# move $i response: $($resp.Substring(0, [Math]::Min(120, $resp.Length)))" | Add-Content -Encoding utf8 $log
  "# move $i after: status=$($after.status) categories=$(($after.categories.name) -join ',')" | Add-Content -Encoding utf8 $log
  & curl.exe -s --max-time 20 -o NUL -X DELETE "$base/admin/products/$pid2" -H "Authorization: Bearer $tok"
}
foreach ($cid in @($ruleCat, $plainCat)) { Invoke-RestMethod -Method Delete -Uri "$base/admin/product-categories/$cid" -Headers $H | Out-Null }
"# cleanup done" | Add-Content -Encoding utf8 $log
"# done $(Get-Date -Format o)" | Add-Content -Encoding utf8 $log
