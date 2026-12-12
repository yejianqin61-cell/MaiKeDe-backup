$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
$tmp = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\fixtures"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$log = "$out\07-api-import-move.txt"
$base = "http://localhost:9100"
"# run $(Get-Date -Format o)" | Set-Content -Encoding utf8 $log
$auth = Invoke-RestMethod -Method Post -Uri "$base/auth/user/emailpass" -ContentType "application/json" -Body '{"email":"b2xr6-recheck@example.invalid","password":"B2xR6-Recheck-2026"}' -TimeoutSec 20
$tok = $auth.token
$H = @{ Authorization = "Bearer $tok"; "content-type" = "application/json" }
"# token acquired: $([bool]$tok)" | Add-Content -Encoding utf8 $log

function Post-Json($uri, $obj) {
  $json = $obj | ConvertTo-Json -Depth 8 -Compress
  $tmpf = "$env:TEMP\b2xr6-body.json"
  [System.IO.File]::WriteAllText($tmpf, $json, (New-Object System.Text.UTF8Encoding($false)))
  return (& curl.exe -s --max-time 25 -w "|HTTP_STATUS:%{http_code}" -X POST $uri -H "Authorization: Bearer $tok" -H "content-type: application/json" --data "@$tmpf") -join " "
}
$stamp = Get-Date -Format "HHmmss"

$c1 = Invoke-RestMethod -Method Post -Uri "$base/admin/product-categories" -ContentType "application/json" -Headers $H -Body "{`"name`":`"B2X Import Rule $stamp`",`"is_active`":true,`"is_internal`":false}"
$ruleCat = $c1.product_category.id
Post-Json "$base/admin/product-categories/$ruleCat" @{ metadata = @{ required_certifications = @("OEKO-TEX") } } | Out-Null
$cc = Invoke-RestMethod -Method Get -Uri "$base/admin/product-categories/$ruleCat" -Headers $H
$c2 = Invoke-RestMethod -Method Post -Uri "$base/admin/product-categories" -ContentType "application/json" -Headers $H -Body "{`"name`":`"B2X Import Plain $stamp`",`"is_active`":true,`"is_internal`":false}"
$plainCat = $c2.product_category.id
"# rule category $ruleCat metadata=$(($cc.product_category.metadata | ConvertTo-Json -Compress)); plain category $plainCat (no rule)" | Add-Content -Encoding utf8 $log

$hdr = "Product Handle,Product Title,Product Description,Product Status,Product Category 1,Product Category 2,Variant Title,Variant SKU,Variant Option 1 Name,Variant Option 1 Value,Variant Price USD"
function Write-Csv($path, $handle, $cat) {
  $text = "$hdr`n" + "$handle,B2X Import $handle,B2X import $handle.,published,$cat,,B2X Import $handle M,B2XR6-$handle-M,Size,M,10`n"
  [System.IO.File]::WriteAllText($path, $text, (New-Object System.Text.UTF8Encoding($false)))
}
Write-Csv "$tmp\imp-plain.csv" "b2xr6-imp-plain-$stamp" $plainCat
Write-Csv "$tmp\imp-rule.csv" "b2xr6-imp-rule-$stamp" $ruleCat
Copy-Item -Force "$tmp\imp-plain.csv" "$out\fixture-import-published-plain-category.csv"
Copy-Item -Force "$tmp\imp-rule.csv" "$out\fixture-import-published-rule-category.csv"

function Import-File($label, $file, $handle) {
  $r = & curl.exe -s --max-time 30 -w "|HTTP_STATUS:%{http_code}" -X POST "$base/admin/products/import" -H "Authorization: Bearer $tok" -F "file=@$file;type=text/csv"
  $text = $r -join " "
  "# $label import: $text" | Add-Content -Encoding utf8 $log
  if ($text -match '"transaction_id"\s*:\s*"([^"]+)"') {
    $tid = $matches[1]
    $c = & curl.exe -s --max-time 20 -w "|HTTP_STATUS:%{http_code}" -X POST "$base/admin/products/import/$tid/confirm" -H "Authorization: Bearer $tok" -H "content-type: application/json" --data "{}"
    "# $label confirm: $($c -join ' ')" | Add-Content -Encoding utf8 $log
    Start-Sleep -Seconds 12
    $p = Invoke-RestMethod -Method Get -Uri "$base/admin/products?handle=$handle&limit=5" -Headers $H
    $catsNow = ""
    if ($p.products.Count -gt 0) { $catsNow = (Invoke-RestMethod -Method Get -Uri "$base/admin/products/$($p.products[0].id)?fields=id,status,categories.name" -Headers $H).product.categories.name -join "," }
    "# $label products after import: count=$($p.count) status=$($p.products[0].status) categories=$catsNow" | Add-Content -Encoding utf8 $log
  }
}

Import-File "published row / category WITHOUT rule (control)" "$tmp\imp-plain.csv" "b2xr6-imp-plain-$stamp"
Import-File "published row / category WITH required OEKO-TEX" "$tmp\imp-rule.csv" "b2xr6-imp-rule-$stamp"
$notes = Invoke-RestMethod -Method Get -Uri "$base/admin/notifications?limit=2" -Headers $H
"# latest notification: $(($notes.notifications | Select-Object -First 1).data.description)" | Add-Content -Encoding utf8 $log

foreach ($h in @("b2xr6-imp-plain-$stamp", "b2xr6-imp-rule-$stamp")) {
  $p = Invoke-RestMethod -Method Get -Uri "$base/admin/products?handle=$h&limit=5" -Headers $H
  foreach ($prod in $p.products) { & curl.exe -s --max-time 20 -o NUL -X DELETE "$base/admin/products/$($prod.id)" -H "Authorization: Bearer $tok" }
}
foreach ($cid in @($ruleCat, $plainCat)) { Invoke-RestMethod -Method Delete -Uri "$base/admin/product-categories/$cid" -Headers $H | Out-Null }
"# cleanup done" | Add-Content -Encoding utf8 $log
"# done $(Get-Date -Format o)" | Add-Content -Encoding utf8 $log
